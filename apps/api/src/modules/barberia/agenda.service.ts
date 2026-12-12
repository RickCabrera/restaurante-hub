// Agenda: disponibilidad, alta de citas sin dobles reservas, cancelar/reagendar, estados y bloqueos.
// Concurrencia: toda escritura que ocupa tiempo de un barbero bloquea las filas de los barberos del negocio
// (SELECT … FOR UPDATE) dentro de la transacción y vuelve a validar el hueco. Dos clientes que eligen el
// mismo horario al mismo tiempo se serializan: el segundo recibe OCUPADO.
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, gte, inArray, lt, ne, notInArray, sql } from 'drizzle-orm';
import { BDb, BDbOrTx, BTx, InjectBDb } from './db/barberia-db';
import { barberos, bloqueos, citas, citaServicios, clientes, Negocio, servicios, Cita } from './db/schema';
import { NegocioService } from './negocio.service';
import {
  BarberoAgenda, diasConDisponibilidad, dentroDeLimite, ESTADOS_ACTIVOS, estaLibre, EstadoCita, primerLibre, puedeTransitar, slotsDelDia, traslapa,
} from './logic/agenda';
import { addDays, addMin, dateKey, zoned } from './logic/tiempo';
import type { CitaResumen } from './bot/types';
import { normalizePhone } from '../../whatsapp/client/whatsapp.client';

export interface CrearCitaInput {
  servicioIds: string[];
  /** id del barbero o 'ANY' */
  barbero: string;
  inicio: Date;
  clienteId?: string | null;
  telefono?: string | null;
  nombre?: string | null;
  origen: 'WHATSAPP' | 'RECEPCION' | 'SIN_CITA';
  notas?: string | null;
  estado?: EstadoCita;
  /** recepción: permite agendar fuera del horario del barbero (nunca encima de otra cita) */
  forzarHorario?: boolean;
}

export class HorarioOcupadoError extends ConflictException {
  constructor() {
    super({ message: 'Ese horario ya está ocupado', code: 'OCUPADO' });
  }
}

const ACTIVOS = [...ESTADOS_ACTIVOS] as EstadoCita[];

@Injectable()
export class AgendaService {
  constructor(
    @InjectBDb() private readonly db: BDb,
    private readonly negocio: NegocioService,
  ) {}

  // ---------------------------------------------------------------- disponibilidad
  /** Barberos activos con lo ocupado (citas activas + bloqueos) entre dos instantes. */
  async barberosAgenda(tx: BDbOrTx, nid: string, desde: Date, hasta: Date, opts: { barbero?: string; excluirCita?: string | null } = {}): Promise<BarberoAgenda[]> {
    const bs = await tx.query.barberos.findMany({
      where: and(eq(barberos.negocioId, nid), eq(barberos.activo, true), opts.barbero && opts.barbero !== 'ANY' ? eq(barberos.id, opts.barbero) : undefined),
      orderBy: [asc(barberos.orden), asc(barberos.nombre)],
    });
    if (!bs.length) return [];
    const ids = bs.map((b) => b.id);
    const cs = await tx
      .select({ barberoId: citas.barberoId, inicio: citas.inicio, fin: citas.fin })
      .from(citas)
      .where(and(inArray(citas.barberoId, ids), inArray(citas.estado, ACTIVOS), lt(citas.inicio, hasta), gte(citas.fin, desde), opts.excluirCita ? ne(citas.id, opts.excluirCita) : undefined));
    const bl = await tx
      .select({ barberoId: bloqueos.barberoId, inicio: bloqueos.inicio, fin: bloqueos.fin })
      .from(bloqueos)
      .where(and(inArray(bloqueos.barberoId, ids), lt(bloqueos.inicio, hasta), gte(bloqueos.fin, desde)));
    return bs.map((b) => ({
      id: b.id,
      nombre: b.nombre,
      orden: b.orden,
      horario: b.horario,
      ocupado: [...cs, ...bl].filter((x) => x.barberoId === b.id).map((x) => ({ inicio: x.inicio, fin: x.fin })),
    }));
  }

  private opciones(n: Negocio, duracionMin: number, now = new Date()) {
    const c = this.negocio.config(n);
    return { duracionMin, pasoMin: c.pasoMin, noAntesDe: addMin(now, c.anticipacionMin), tz: n.zonaHoraria };
  }

  async dias(n: Negocio, i: { duracionMin: number; barbero: string; excluirCita?: string | null }, dias = 7, now = new Date()) {
    const hoy = dateKey(now, n.zonaHoraria);
    const desde = zoned(hoy, '00:00', n.zonaHoraria);
    const hasta = zoned(addDays(hoy, dias), '00:00', n.zonaHoraria);
    const bs = await this.barberosAgenda(this.db, n.id, desde, hasta, i);
    return diasConDisponibilidad(bs, hoy, dias, this.opciones(n, i.duracionMin, now));
  }

  async horarios(n: Negocio, i: { dia: string; duracionMin: number; barbero: string; excluirCita?: string | null }, now = new Date()) {
    const desde = zoned(i.dia, '00:00', n.zonaHoraria);
    const hasta = zoned(addDays(i.dia, 1), '00:00', n.zonaHoraria);
    const bs = await this.barberosAgenda(this.db, n.id, desde, hasta, i);
    return slotsDelDia(bs, i.dia, this.opciones(n, i.duracionMin, now)).map((s) => ({ inicio: s.inicio.toISOString(), barberoId: s.barberoId }));
  }

  // ---------------------------------------------------------------- escrituras
  /** Bloquea las filas de los barberos del negocio (serializa reservas concurrentes). */
  private async lock(tx: BTx, nid: string) {
    await tx.select({ id: barberos.id }).from(barberos).where(eq(barberos.negocioId, nid)).for('update');
  }

  /** Elige y valida el barbero para un intervalo dentro de la transacción (con el candado puesto). */
  private async resolverBarbero(tx: BTx, n: Negocio, barbero: string, inicio: Date, fin: Date, opts: { excluirCita?: string | null; forzarHorario?: boolean } = {}) {
    const dia = dateKey(inicio, n.zonaHoraria);
    const desde = zoned(dia, '00:00', n.zonaHoraria);
    const hasta = zoned(addDays(dia, 1), '00:00', n.zonaHoraria);
    const bs = await this.barberosAgenda(tx, n.id, desde, addMin(hasta, 24 * 60), { barbero, excluirCita: opts.excluirCita });
    const iv = { inicio, fin };
    if (barbero === 'ANY') {
      const b = primerLibre(bs, iv, n.zonaHoraria) ?? (opts.forzarHorario ? bs.find((x) => !x.ocupado.some((o) => traslapa(o, iv))) : null);
      if (!b) throw new HorarioOcupadoError();
      return b;
    }
    const b = bs[0];
    if (!b) throw new BadRequestException('El barbero no existe o está inactivo');
    const libre = opts.forzarHorario ? !b.ocupado.some((o) => traslapa(o, iv)) : estaLibre(b, iv, n.zonaHoraria);
    if (!libre) throw new HorarioOcupadoError();
    return b;
  }

  async upsertCliente(tx: BDbOrTx, nid: string, telefono: string, nombre?: string | null) {
    const tel = normalizePhone(telefono);
    const prev = await tx.query.clientes.findFirst({ where: and(eq(clientes.negocioId, nid), eq(clientes.telefono, tel)) });
    if (prev) {
      if (nombre && nombre !== prev.nombre) await tx.update(clientes).set({ nombre }).where(eq(clientes.id, prev.id));
      return { ...prev, nombre: nombre ?? prev.nombre };
    }
    const [c] = await tx.insert(clientes).values({ negocioId: nid, telefono: tel, nombre: nombre ?? null }).returning();
    return c;
  }

  /** Busca un cliente por teléfono (sin crearlo). */
  async upsertClienteLectura(nid: string, telefono: string) {
    return (await this.db.query.clientes.findFirst({ where: and(eq(clientes.negocioId, nid), eq(clientes.telefono, normalizePhone(telefono))) })) ?? null;
  }

  async crear(nid: string, i: CrearCitaInput): Promise<Cita> {
    if (!i.servicioIds.length) throw new BadRequestException('Elige al menos un servicio');
    const n = await this.negocio.get(nid);
    const items = await this.db.query.servicios.findMany({ where: and(eq(servicios.negocioId, nid), inArray(servicios.id, i.servicioIds), eq(servicios.activo, true)) });
    if (items.length !== new Set(i.servicioIds).size) throw new BadRequestException('Algún servicio no existe o está inactivo');
    if (!items.some((x) => !x.esExtra)) throw new BadRequestException('Elige al menos un servicio (los extras van con un servicio)');
    const ordenados = [...items].sort((a, b) => Number(a.esExtra) - Number(b.esExtra) || a.orden - b.orden);
    const duracion = ordenados.reduce((s, x) => s + x.duracionMin, 0);
    const total = ordenados.reduce((s, x) => s + x.precioCents, 0);
    const inicio = i.inicio;
    const fin = addMin(inicio, duracion);
    return this.db.transaction(async (tx) => {
      await this.lock(tx, nid);
      const b = await this.resolverBarbero(tx, n, i.barbero, inicio, fin, { forzarHorario: i.forzarHorario });
      let clienteId = i.clienteId ?? null;
      if (!clienteId) {
        if (!i.telefono) throw new BadRequestException('Falta el teléfono del cliente');
        clienteId = (await this.upsertCliente(tx, nid, i.telefono, i.nombre)).id;
      }
      const folio = await this.negocio.folio(tx, nid, 'CITA');
      const estado = i.estado ?? 'PENDIENTE';
      const now = new Date();
      const [c] = await tx
        .insert(citas)
        .values({
          negocioId: nid, folio, clienteId, barberoId: b.id, inicio, fin, duracionMin: duracion, estado, origen: i.origen, totalCents: total, notas: i.notas ?? null,
          confirmadaAt: estado === 'CONFIRMADA' ? now : null, llegadaAt: estado === 'EN_CURSO' ? now : null,
        })
        .returning();
      await tx.insert(citaServicios).values(ordenados.map((x) => ({ negocioId: nid, citaId: c.id, servicioId: x.id, nombre: x.nombre, precioCents: x.precioCents, duracionMin: x.duracionMin, esExtra: x.esExtra })));
      return c;
    });
  }

  async get(nid: string, id: string): Promise<Cita> {
    const c = await this.db.query.citas.findFirst({ where: and(eq(citas.negocioId, nid), eq(citas.id, id)) });
    if (!c) throw new NotFoundException('La cita no existe');
    return c;
  }

  /** Cambia fecha/hora (y barbero). Libera el horario anterior y ocupa el nuevo en la misma transacción. */
  async reagendar(nid: string, id: string, i: { inicio: Date; barbero: string }, opts: { checkLimite?: boolean; forzarHorario?: boolean } = {}) {
    const n = await this.negocio.get(nid);
    const prev = await this.get(nid, id);
    if (!ACTIVOS.includes(prev.estado) || prev.estado === 'EN_CURSO') throw new ConflictException('Esta cita ya no se puede reagendar');
    if (opts.checkLimite && !dentroDeLimite(prev.inicio, new Date(), this.negocio.config(n).limiteCancelHoras)) throw new ConflictException({ message: 'Fuera del límite para reagendar', code: 'LIMITE' });
    const fin = addMin(i.inicio, prev.duracionMin);
    return this.db.transaction(async (tx) => {
      await this.lock(tx, nid);
      const b = await this.resolverBarbero(tx, n, i.barbero, i.inicio, fin, { excluirCita: id, forzarHorario: opts.forzarHorario });
      const [c] = await tx
        .update(citas)
        .set({ inicio: i.inicio, fin, barberoId: b.id, estado: 'PENDIENTE', confirmadaAt: null, recordatorioDiaAt: null, recordatorio2hAt: null })
        .where(eq(citas.id, id))
        .returning();
      return c;
    });
  }

  async cancelar(nid: string, id: string, opts: { motivo?: string | null; checkLimite?: boolean } = {}) {
    const n = await this.negocio.get(nid);
    const c = await this.get(nid, id);
    if (!['PENDIENTE', 'CONFIRMADA'].includes(c.estado)) throw new ConflictException('Esta cita ya no se puede cancelar');
    if (opts.checkLimite && !dentroDeLimite(c.inicio, new Date(), this.negocio.config(n).limiteCancelHoras)) throw new ConflictException({ message: 'Fuera del límite para cancelar', code: 'LIMITE' });
    const [u] = await this.db.update(citas).set({ estado: 'CANCELADA', canceladaAt: new Date(), motivoCancelacion: opts.motivo ?? null }).where(eq(citas.id, id)).returning();
    return u;
  }

  async cambiarEstado(nid: string, id: string, estado: EstadoCita) {
    const c = await this.get(nid, id);
    if (c.estado === estado) return c;
    if (!puedeTransitar(c.estado, estado)) throw new ConflictException(`No se puede pasar de ${c.estado} a ${estado}`);
    if (c.cobroId && estado !== 'COMPLETADA') throw new ConflictException('La cita ya está cobrada');
    const now = new Date();
    const set: Partial<Cita> = { estado };
    if (estado === 'CONFIRMADA') set.confirmadaAt = now;
    if (estado === 'EN_CURSO') set.llegadaAt = c.llegadaAt ?? now;
    if (estado === 'COMPLETADA') set.terminadaAt = now;
    if (estado === 'CANCELADA') set.canceladaAt = now;
    // Volver a activar una cita cancelada/no-show: el hueco debe seguir libre
    if (!ACTIVOS.includes(c.estado) && ACTIVOS.includes(estado)) {
      const n = await this.negocio.get(nid);
      return this.db.transaction(async (tx) => {
        await this.lock(tx, nid);
        await this.resolverBarbero(tx, n, c.barberoId, c.inicio, c.fin, { excluirCita: id, forzarHorario: true });
        const [u] = await tx.update(citas).set(set).where(eq(citas.id, id)).returning();
        return u;
      });
    }
    const [u] = await this.db.update(citas).set(set).where(eq(citas.id, id)).returning();
    return u;
  }

  // ---------------------------------------------------------------- lectura
  async resumen(ids: string[] | Cita[]): Promise<CitaResumen[]> {
    const rows = typeof ids[0] === 'string'
      ? await this.db.query.citas.findMany({ where: inArray(citas.id, ids as string[]) })
      : (ids as Cita[]);
    if (!rows.length) return [];
    const bs = await this.db.query.barberos.findMany({ where: inArray(barberos.id, [...new Set(rows.map((r) => r.barberoId))]) });
    const ss = await this.db.query.citaServicios.findMany({ where: inArray(citaServicios.citaId, rows.map((r) => r.id)) });
    return rows.map((c) => {
      const lines = ss.filter((s) => s.citaId === c.id).sort((a, b) => Number(a.esExtra) - Number(b.esExtra));
      return {
        id: c.id, folio: c.folio, inicio: c.inicio.toISOString(), barberoId: c.barberoId, barbero: bs.find((b) => b.id === c.barberoId)?.nombre ?? '',
        servicios: lines.map((l) => l.nombre), servicioIds: lines.map((l) => l.servicioId ?? ''), duracionMin: c.duracionMin, totalCents: c.totalCents, estado: c.estado,
      };
    });
  }

  /** Próximas citas activas de un cliente. */
  async proximasDeCliente(nid: string, clienteId: string, now = new Date()) {
    const rows = await this.db.query.citas.findMany({
      where: and(eq(citas.negocioId, nid), eq(citas.clienteId, clienteId), inArray(citas.estado, ['PENDIENTE', 'CONFIRMADA']), gte(citas.inicio, addMin(now, -30))),
      orderBy: [asc(citas.inicio)],
      limit: 9,
    });
    return this.resumen(rows);
  }

  /** Vista del panel: citas de un día con cliente, barbero y servicios. */
  async delDia(nid: string, dia: string) {
    const n = await this.negocio.get(nid);
    const desde = zoned(dia, '00:00', n.zonaHoraria);
    const hasta = zoned(addDays(dia, 1), '00:00', n.zonaHoraria);
    const rows = await this.db.query.citas.findMany({
      where: and(eq(citas.negocioId, nid), gte(citas.inicio, desde), lt(citas.inicio, hasta)),
      orderBy: [asc(citas.inicio)],
    });
    return this.vista(rows);
  }

  async vista(rows: Cita[]) {
    if (!rows.length) return [];
    const cs = await this.db.query.clientes.findMany({ where: inArray(clientes.id, [...new Set(rows.map((r) => r.clienteId))]) });
    const ss = await this.db.query.citaServicios.findMany({ where: inArray(citaServicios.citaId, rows.map((r) => r.id)) });
    return rows.map((c) => {
      const cli = cs.find((x) => x.id === c.clienteId);
      return {
        ...c,
        cliente: cli ? { id: cli.id, nombre: cli.nombre, telefono: cli.telefono } : null,
        servicios: ss.filter((s) => s.citaId === c.id).sort((a, b) => Number(a.esExtra) - Number(b.esExtra)).map((s) => ({ id: s.servicioId, nombre: s.nombre, precioCents: s.precioCents, duracionMin: s.duracionMin, esExtra: s.esExtra })),
      };
    });
  }

  // ---------------------------------------------------------------- bloqueos
  async bloquear(nid: string, i: { barberoId: string; inicio: Date; fin: Date; motivo?: string | null }) {
    if (i.fin <= i.inicio) throw new BadRequestException('La hora final debe ser después de la inicial');
    const b = await this.db.query.barberos.findFirst({ where: and(eq(barberos.negocioId, nid), eq(barberos.id, i.barberoId)) });
    if (!b) throw new NotFoundException('El barbero no existe');
    return this.db.transaction(async (tx) => {
      await this.lock(tx, nid);
      const choques = await tx.query.citas.findMany({
        where: and(eq(citas.barberoId, i.barberoId), inArray(citas.estado, ACTIVOS), lt(citas.inicio, i.fin), sql`${citas.fin} > ${i.inicio}`),
      });
      const [bl] = await tx.insert(bloqueos).values({ negocioId: nid, barberoId: i.barberoId, inicio: i.inicio, fin: i.fin, motivo: i.motivo ?? null }).returning();
      return { bloqueo: bl, citasEnConflicto: choques.map((c) => c.folio) };
    });
  }

  async bloqueosDelDia(nid: string, dia: string) {
    const n = await this.negocio.get(nid);
    const desde = zoned(dia, '00:00', n.zonaHoraria);
    const hasta = zoned(addDays(dia, 1), '00:00', n.zonaHoraria);
    return this.db.query.bloqueos.findMany({ where: and(eq(bloqueos.negocioId, nid), lt(bloqueos.inicio, hasta), gte(bloqueos.fin, desde)), orderBy: [asc(bloqueos.inicio)] });
  }

  async quitarBloqueo(nid: string, id: string) {
    const r = await this.db.delete(bloqueos).where(and(eq(bloqueos.negocioId, nid), eq(bloqueos.id, id))).returning();
    if (!r.length) throw new NotFoundException('El bloqueo no existe');
    return { ok: true };
  }

  /** Citas sin cobrar ya terminadas (para la caja). */
  async porCobrar(nid: string) {
    const rows = await this.db.query.citas.findMany({
      where: and(eq(citas.negocioId, nid), eq(citas.estado, 'COMPLETADA'), sql`${citas.cobroId} is null`),
      orderBy: [asc(citas.inicio)],
      limit: 50,
    });
    return this.vista(rows);
  }

  /** Citas activas que no deberían estar ya en "pendiente" (usado por pruebas). */
  async activasDeBarbero(barberoId: string) {
    return this.db.query.citas.findMany({ where: and(eq(citas.barberoId, barberoId), notInArray(citas.estado, ['CANCELADA', 'NO_SE_PRESENTO'])) });
  }
}
