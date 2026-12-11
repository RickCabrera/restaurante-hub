// Pipeline único de mensajes entrantes de la barbería (webhook de Meta y simulador):
// conversación → historial → motor del bot → respuestas → efectos (avisos a la recepción).
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createId } from '@paralleldrive/cuid2';
import { and, eq } from 'drizzle-orm';
import { BDb, InjectBDb } from '../db/barberia-db';
import { barberos, clientes, Conversacion, conversaciones, mensajes, Negocio, servicios } from '../db/schema';
import { AgendaService, HorarioOcupadoError } from '../agenda.service';
import { horarioTexto, NegocioService } from '../negocio.service';
import { runBarberBot } from '../bot/engine';
import { BContext, BDeps, BState, BSTATE_LABEL, Inbound } from '../bot/types';
import { BarberiaWa } from './barberia-wa.service';
import { normalizePhone, type OutgoingWa } from '../../../whatsapp/client/whatsapp.client';
import { ConflictException } from '@nestjs/common';
import { horaTexto, diaTexto, dateKey } from '../logic/tiempo';

export interface EntranteInput {
  from: string;
  perfil?: string | null;
  waId?: string | null;
  inbound: Inbound;
  tipo: string;
  cuerpo: string;
}

export interface ResultadoBot {
  duplicado?: boolean;
  conversacionId: string;
  estado: string;
  estadoTexto: string;
  modoHumano: boolean;
  replies: OutgoingWa[];
}

@Injectable()
export class BarberiaBotService {
  private readonly log = new Logger('BarberiaBot');
  private locks = new Map<string, Promise<unknown>>();

  constructor(
    @InjectBDb() private readonly db: BDb,
    private readonly negocio: NegocioService,
    private readonly agenda: AgendaService,
    private readonly wa: BarberiaWa,
  ) {}

  /** Serializa los mensajes de un mismo teléfono (llegan en ráfaga). */
  private async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(fn);
    const tail = run.catch(() => undefined);
    this.locks.set(key, tail);
    void tail.then(() => {
      if (this.locks.get(key) === tail) this.locks.delete(key);
    });
    return run;
  }

  nuevoIdSimulado() {
    return `sim_${createId()}`;
  }

  async procesar(n: Negocio, i: EntranteInput): Promise<ResultadoBot> {
    const tel = normalizePhone(i.from);
    return this.withLock(`${n.id}:${tel}`, async () => {
      if (i.waId) {
        const dup = await this.db.query.mensajes.findFirst({ where: and(eq(mensajes.negocioId, n.id), eq(mensajes.waId, i.waId)) });
        if (dup) {
          const c = (await this.wa.conversacionPorTelefono(n.id, tel))!;
          return { duplicado: true, conversacionId: c.id, estado: c.estado, estadoTexto: BSTATE_LABEL[c.estado as BState] ?? c.estado, modoHumano: c.modoHumano, replies: [] };
        }
      }
      let conv = await this.wa.upsertConversacion(n.id, tel, i.perfil ?? null);
      await this.wa.registrarEntrante(conv, { tipo: i.tipo, cuerpo: i.cuerpo, payload: i.inbound, waId: i.waId });
      if (i.waId) void this.wa.marcarLeido(i.waId, n);
      if (conv.modoHumano) {
        return { conversacionId: conv.id, estado: conv.estado, estadoTexto: BSTATE_LABEL.HUMANO, modoHumano: true, replies: [] };
      }
      const deps = this.deps(n, conv);
      let r;
      try {
        r = await runBarberBot(conv.estado as BState, conv.contexto as BContext, i.inbound, deps);
      } catch (e) {
        this.log.error(`Bot falló (${conv.telefono}): ${(e as Error).message}`);
        r = {
          state: BState.MENU, context: {}, effects: {},
          replies: [{ kind: 'text', body: 'Uy, algo falló de nuestro lado 😅 Escribe *menú* para empezar de nuevo o *hablar con alguien*.' } as OutgoingWa],
        };
      }
      const humano = !!r.effects.handoff;
      [conv] = await this.db
        .update(conversaciones)
        .set({ estado: r.state, contexto: r.context as Record<string, unknown>, modoHumano: humano || conv.modoHumano })
        .where(eq(conversaciones.id, conv.id))
        .returning();
      for (const m of r.replies) await this.wa.enviar(n, conv, m);
      await this.efectos(n, conv, r.effects);
      return { conversacionId: conv.id, estado: conv.estado, estadoTexto: BSTATE_LABEL[conv.estado as BState] ?? conv.estado, modoHumano: conv.modoHumano, replies: r.replies };
    });
  }

  private async efectos(n: Negocio, conv: Conversacion, e: Awaited<ReturnType<typeof runBarberBot>>['effects']) {
    const quien = conv.nombrePerfil || conv.telefono;
    const cuando = (iso: string) => `${diaTexto(dateKey(new Date(iso), n.zonaHoraria), dateKey(new Date(), n.zonaHoraria))} ${horaTexto(new Date(iso), n.zonaHoraria)}`;
    if (e.handoff) await this.wa.aviso(n.id, { tipo: 'HUMANO', titulo: `${quien} quiere hablar con alguien`, cuerpo: 'El asistente está en pausa en esta conversación hasta que lo reactives.', conversacionId: conv.id });
    if (e.citaCreada) await this.wa.aviso(n.id, { tipo: 'CITA_NUEVA', titulo: `Cita nueva por WhatsApp · ${e.citaCreada.folio}`, cuerpo: `${quien} · ${e.citaCreada.servicios.join(', ')} · ${cuando(e.citaCreada.inicio)} con ${e.citaCreada.barbero}`, conversacionId: conv.id, citaId: e.citaCreada.id });
    if (e.citaReagendada) await this.wa.aviso(n.id, { tipo: 'CITA_REAGENDADA', titulo: `Cita reagendada · ${e.citaReagendada.folio}`, cuerpo: `${quien} · ahora ${cuando(e.citaReagendada.inicio)} con ${e.citaReagendada.barbero}`, conversacionId: conv.id, citaId: e.citaReagendada.id });
    if (e.citaCancelada) await this.wa.aviso(n.id, { tipo: 'CITA_CANCELADA', titulo: `${quien} canceló su cita`, cuerpo: 'El horario quedó libre.', conversacionId: conv.id, citaId: e.citaCancelada });
    if (e.citaConfirmada) await this.wa.aviso(n.id, { tipo: 'CITA_CONFIRMADA', titulo: `${quien} confirmó su cita`, conversacionId: conv.id, citaId: e.citaConfirmada });
  }

  /** Dependencias reales del motor (BD + agenda). */
  private deps(n: Negocio, conv: Conversacion): BDeps {
    const cfg = this.negocio.config(n);
    const nid = n.id;
    const tel = conv.telefono;
    const cliente = () => this.db.query.clientes.findFirst({ where: and(eq(clientes.negocioId, nid), eq(clientes.telefono, tel)) });
    const ok = async (id: string) => (await this.agenda.resumen([id]))[0];
    return {
      now: new Date(),
      tz: n.zonaHoraria,
      negocio: { nombre: n.nombre, direccion: n.direccion, mapsUrl: n.mapsUrl, telefono: n.telefono, horarioTexto: horarioTexto(n.horario) },
      textos: cfg.textos,
      limiteCancelHoras: cfg.limiteCancelHoras,
      perfil: conv.nombrePerfil,
      catalogo: async () => {
        const ss = await this.db.query.servicios.findMany({ where: and(eq(servicios.negocioId, nid), eq(servicios.activo, true)), orderBy: [servicios.orden, servicios.nombre] });
        const bs = await this.db.query.barberos.findMany({ where: and(eq(barberos.negocioId, nid), eq(barberos.activo, true)), orderBy: [barberos.orden, barberos.nombre] });
        const map = (x: (typeof ss)[number]) => ({ id: x.id, nombre: x.nombre, precioCents: x.precioCents, duracionMin: x.duracionMin, descripcion: x.descripcion });
        return { servicios: ss.filter((x) => !x.esExtra).map(map), extras: ss.filter((x) => x.esExtra).map(map), barberos: bs.map((b) => ({ id: b.id, nombre: b.nombre })) };
      },
      cliente: async () => {
        const c = await cliente();
        return c ? { id: c.id, nombre: c.nombre } : null;
      },
      dias: (i) => this.agenda.dias(n, i),
      horarios: (i) => this.agenda.horarios(n, i),
      crearCita: async (i) => {
        try {
          const c = await this.agenda.crear(nid, { servicioIds: [...i.servicios, ...i.extras], barbero: i.barbero, inicio: new Date(i.inicio), telefono: tel, nombre: i.nombre, origen: 'WHATSAPP' });
          return { ok: true, cita: await ok(c.id) };
        } catch (e) {
          if (e instanceof HorarioOcupadoError) return { ok: false, motivo: 'OCUPADO' };
          throw e;
        }
      },
      citas: async () => {
        const c = await cliente();
        return c ? this.agenda.proximasDeCliente(nid, c.id) : [];
      },
      cancelar: async (id) => {
        const c = await cliente();
        const cita = c ? (await this.agenda.proximasDeCliente(nid, c.id)).find((x) => x.id === id) : null;
        if (!cita) return { ok: false, motivo: 'NO_EXISTE' };
        try {
          await this.agenda.cancelar(nid, id, { checkLimite: true, motivo: 'Cancelada por el cliente (WhatsApp)' });
          return { ok: true };
        } catch (e) {
          if (e instanceof ConflictException && (e.getResponse() as { code?: string })?.code === 'LIMITE') return { ok: false, motivo: 'LIMITE' };
          return { ok: false, motivo: 'NO_EXISTE' };
        }
      },
      reagendar: async (id, i) => {
        const c = await cliente();
        const cita = c ? (await this.agenda.proximasDeCliente(nid, c.id)).find((x) => x.id === id) : null;
        if (!cita) return { ok: false, motivo: 'NO_EXISTE' };
        try {
          await this.agenda.reagendar(nid, id, { inicio: new Date(i.inicio), barbero: i.barbero }, { checkLimite: true });
          return { ok: true, cita: await ok(id) };
        } catch (e) {
          if (e instanceof HorarioOcupadoError) return { ok: false, motivo: 'OCUPADO' };
          if (e instanceof ConflictException && (e.getResponse() as { code?: string })?.code === 'LIMITE') return { ok: false, motivo: 'LIMITE' };
          throw e;
        }
      },
      confirmar: async (id) => {
        const c = await cliente();
        const cita = c ? (await this.agenda.proximasDeCliente(nid, c.id)).find((x) => x.id === id) : null;
        if (!cita) return { ok: false };
        if (cita.estado === 'PENDIENTE') await this.agenda.cambiarEstado(nid, id, 'CONFIRMADA');
        return { ok: true, cita: await ok(id) };
      },
    };
  }

  /** La recepción toma o regresa la conversación al bot. */
  async setHumano(nid: string, convId: string, on: boolean) {
    const c = await this.wa.conversacion(nid, convId);
    if (!c) throw new NotFoundException('La conversación no existe');
    const [u] = await this.db
      .update(conversaciones)
      .set(on ? { modoHumano: true, estado: BState.HUMANO, desdeHumano: new Date() } : { modoHumano: false, estado: BState.IDLE, contexto: {}, desdeHumano: null })
      .where(eq(conversaciones.id, c.id))
      .returning();
    if (!on) {
      const n = await this.negocio.get(nid);
      await this.wa.enviar(n, u, { kind: 'text', body: '¡Listo! 🙌 El asistente está de vuelta. Escribe *menú* cuando quieras agendar o ver tus citas.' });
    }
    return u;
  }

  /** Simulador: reinicia el estado del bot de esa conversación (sin mensaje). */
  async setHumanoSilencioso(nid: string, convId: string) {
    await this.db.update(conversaciones).set({ modoHumano: false, estado: BState.IDLE, contexto: {}, noLeidos: 0 }).where(and(eq(conversaciones.negocioId, nid), eq(conversaciones.id, convId)));
  }

  async responder(nid: string, convId: string, texto: string, usuarioId: string) {
    const c = await this.wa.conversacion(nid, convId);
    if (!c) throw new NotFoundException('La conversación no existe');
    const n = await this.negocio.get(nid);
    const m = await this.wa.enviar(n, c, { kind: 'text', body: texto }, { porHumano: usuarioId });
    await this.db.update(conversaciones).set({ noLeidos: 0 }).where(eq(conversaciones.id, c.id));
    return m;
  }
}
