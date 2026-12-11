// Punto de venta de la barbería: caja (apertura, movimientos, cortes X/Z), cobro de citas con un toque,
// venta de productos, propinas por barbero y comisiones (snapshot en cada línea cobrada).
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNull, lt } from 'drizzle-orm';
import { BDb, InjectBDb } from './db/barberia-db';
import { barberos, cajas, Caja, citas, citaServicios, cobroLineas, cobros, movimientosCaja, productos, servicios, usuarios } from './db/schema';
import { NegocioService } from './negocio.service';
import { comisionLinea, reporteComisiones, totalesCobro, TipoComision } from './logic/comisiones';
import { addDays, zoned } from './logic/tiempo';
import type { SesionBarberia } from './auth/barberia-auth';

export interface CobrarInput {
  citaId?: string | null;
  /** líneas adicionales: productos o servicios sin cita (con barbero) */
  extras?: { tipo: 'PRODUCTO' | 'SERVICIO'; refId: string; cantidad: number; barberoId?: string | null }[];
  propinaCents?: number;
  propinaBarberoId?: string | null;
  metodo: 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA';
  recibidoCents?: number | null;
}

@Injectable()
export class CajaService {
  constructor(
    @InjectBDb() private readonly db: BDb,
    private readonly negocio: NegocioService,
  ) {}

  async abierta(nid: string) {
    const c = await this.db.query.cajas.findFirst({ where: and(eq(cajas.negocioId, nid), isNull(cajas.cerradaAt)), orderBy: [desc(cajas.abiertaAt)] });
    return c ? (await this.conNombre([c]))[0] : null;
  }

  /** La caja guarda el id del usuario (núcleo); la pantalla muestra su nombre. */
  private async conNombre<T extends { abiertaPor: string }>(rows: T[]): Promise<(T & { abiertaPorNombre: string })[]> {
    const ids = [...new Set(rows.map((r) => r.abiertaPor))];
    const us = ids.length ? await this.db.query.usuarios.findMany({ where: inArray(usuarios.id, ids), columns: { id: true, nombre: true } }) : [];
    return rows.map((r) => ({ ...r, abiertaPorNombre: us.find((u) => u.id === r.abiertaPor)?.nombre ?? r.abiertaPor }));
  }

  async abrir(nid: string, s: SesionBarberia, fondoCents: number) {
    if (await this.abierta(nid)) throw new ConflictException('Ya hay una caja abierta');
    return this.db.transaction(async (tx) => {
      const folio = await this.negocio.folio(tx, nid, 'CAJ');
      const [c] = await tx.insert(cajas).values({ negocioId: nid, folio, abiertaPor: s.sub, fondoCents: Math.max(0, fondoCents) }).returning();
      return c;
    });
  }

  private async getCaja(nid: string, id: string): Promise<Caja> {
    const c = await this.db.query.cajas.findFirst({ where: and(eq(cajas.negocioId, nid), eq(cajas.id, id)) });
    if (!c) throw new NotFoundException('La caja no existe');
    return c;
  }

  async movimiento(nid: string, id: string, s: SesionBarberia, m: { tipo: 'ENTRADA' | 'SALIDA'; montoCents: number; motivo: string }) {
    const c = await this.getCaja(nid, id);
    if (c.cerradaAt) throw new ConflictException('La caja ya está cerrada');
    if (m.montoCents <= 0) throw new BadRequestException('El monto debe ser mayor a cero');
    const [r] = await this.db.insert(movimientosCaja).values({ negocioId: nid, cajaId: id, tipo: m.tipo, montoCents: m.montoCents, motivo: m.motivo, usuario: s.sub }).returning();
    return r;
  }

  /** Cobro con un toque: si viene citaId se cargan sus servicios y extras con el barbero de la cita. */
  async cobrar(nid: string, s: SesionBarberia, i: CobrarInput) {
    const caja = await this.abierta(nid);
    if (!caja) throw new ConflictException('Abre la caja antes de cobrar');
    const bs = await this.db.query.barberos.findMany({ where: eq(barberos.negocioId, nid) });
    const barbero = (id: string | null | undefined) => (id ? bs.find((b) => b.id === id) : undefined);
    const lineas: { tipo: 'SERVICIO' | 'EXTRA' | 'PRODUCTO'; refId: string | null; nombre: string; cantidad: number; precioCents: number; barberoId: string | null }[] = [];
    let cita: typeof citas.$inferSelect | undefined;
    if (i.citaId) {
      cita = await this.db.query.citas.findFirst({ where: and(eq(citas.negocioId, nid), eq(citas.id, i.citaId)) });
      if (!cita) throw new NotFoundException('La cita no existe');
      if (cita.cobroId) throw new ConflictException('Esta cita ya se cobró');
      if (!['EN_CURSO', 'COMPLETADA'].includes(cita.estado)) throw new ConflictException('Solo se cobran citas en curso o terminadas');
      const items = await this.db.query.citaServicios.findMany({ where: eq(citaServicios.citaId, cita.id) });
      for (const x of items) lineas.push({ tipo: x.esExtra ? 'EXTRA' : 'SERVICIO', refId: x.servicioId, nombre: x.nombre, cantidad: 1, precioCents: x.precioCents, barberoId: cita.barberoId });
    }
    for (const x of i.extras ?? []) {
      const cantidad = Math.max(1, Math.floor(x.cantidad || 1));
      if (x.tipo === 'PRODUCTO') {
        const p = await this.db.query.productos.findFirst({ where: and(eq(productos.negocioId, nid), eq(productos.id, x.refId)) });
        if (!p) throw new BadRequestException('Producto no encontrado');
        lineas.push({ tipo: 'PRODUCTO', refId: p.id, nombre: p.nombre, cantidad, precioCents: p.precioCents, barberoId: x.barberoId ?? null });
      } else {
        const sv = await this.db.query.servicios.findFirst({ where: and(eq(servicios.negocioId, nid), eq(servicios.id, x.refId)) });
        if (!sv) throw new BadRequestException('Servicio no encontrado');
        const bid = x.barberoId ?? cita?.barberoId ?? null;
        if (!barbero(bid)) throw new BadRequestException(`Indica qué barbero hizo "${sv.nombre}"`);
        lineas.push({ tipo: sv.esExtra ? 'EXTRA' : 'SERVICIO', refId: sv.id, nombre: sv.nombre, cantidad, precioCents: sv.precioCents, barberoId: bid });
      }
    }
    if (!lineas.length) throw new BadRequestException('No hay nada que cobrar');
    const propina = Math.max(0, Math.round(i.propinaCents ?? 0));
    const propinaBarberoId = propina > 0 ? (i.propinaBarberoId ?? cita?.barberoId ?? null) : null;
    if (propina > 0 && !barbero(propinaBarberoId)) throw new BadRequestException('Elige a qué barbero va la propina');
    const t = totalesCobro(lineas, propina);
    let cambio: number | null = null;
    if (i.metodo === 'EFECTIVO') {
      const recibido = i.recibidoCents ?? t.totalCents;
      if (recibido < t.totalCents) throw new BadRequestException('El efectivo recibido no alcanza');
      cambio = recibido - t.totalCents;
    }
    return this.db.transaction(async (tx) => {
      const folio = await this.negocio.folio(tx, nid, 'COB');
      const [cobro] = await tx
        .insert(cobros)
        .values({
          negocioId: nid, folio, cajaId: caja.id, citaId: cita?.id ?? null, clienteId: cita?.clienteId ?? null, subtotalCents: t.subtotalCents, propinaCents: t.propinaCents,
          propinaBarberoId, totalCents: t.totalCents, metodo: i.metodo, recibidoCents: i.metodo === 'EFECTIVO' ? (i.recibidoCents ?? t.totalCents) : null, cambioCents: cambio, cobradoPor: s.nombre,
        })
        .returning();
      await tx.insert(cobroLineas).values(
        lineas.map((l) => {
          const b = barbero(l.barberoId);
          const total = l.precioCents * l.cantidad;
          let comision = 0;
          if (b && l.tipo !== 'PRODUCTO') {
            const tipo = b.comisionTipo as TipoComision;
            // FIJO: monto por servicio (los extras no suman fijo); PORCENTAJE: sobre servicios y extras
            comision = tipo === 'FIJO' ? (l.tipo === 'SERVICIO' ? comisionLinea(total, l.cantidad, tipo, b.comisionValor) : 0) : comisionLinea(total, l.cantidad, tipo, b.comisionValor);
          }
          return { negocioId: nid, cobroId: cobro.id, tipo: l.tipo, refId: l.refId, nombre: l.nombre, cantidad: l.cantidad, precioCents: l.precioCents, totalCents: total, barberoId: l.barberoId, comisionCents: comision };
        }),
      );
      if (cita) {
        const r = await tx
          .update(citas)
          .set({ cobroId: cobro.id, estado: 'COMPLETADA', terminadaAt: cita.terminadaAt ?? new Date() })
          .where(and(eq(citas.id, cita.id), isNull(citas.cobroId)))
          .returning();
        if (!r.length) throw new ConflictException('Esta cita ya se cobró');
      }
      return { ...cobro, lineas };
    });
  }

  /** Corte X (sin cerrar) / datos para el corte Z. */
  async resumen(nid: string, id: string) {
    const c = await this.getCaja(nid, id);
    const cs = await this.db.query.cobros.findMany({ where: eq(cobros.cajaId, id), orderBy: [asc(cobros.createdAt)] });
    const movs = await this.db.query.movimientosCaja.findMany({ where: eq(movimientosCaja.cajaId, id), orderBy: [asc(movimientosCaja.createdAt)] });
    const porMetodo: Record<string, { cobros: number; totalCents: number }> = { EFECTIVO: { cobros: 0, totalCents: 0 }, TARJETA: { cobros: 0, totalCents: 0 }, TRANSFERENCIA: { cobros: 0, totalCents: 0 } };
    for (const x of cs) {
      porMetodo[x.metodo].cobros++;
      porMetodo[x.metodo].totalCents += x.totalCents;
    }
    const entradas = movs.filter((m) => m.tipo === 'ENTRADA').reduce((s, m) => s + m.montoCents, 0);
    const salidas = movs.filter((m) => m.tipo === 'SALIDA').reduce((s, m) => s + m.montoCents, 0);
    const lineas = cs.length ? await this.db.query.cobroLineas.findMany({ where: inArray(cobroLineas.cobroId, cs.map((x) => x.id)) }) : [];
    const bs = await this.db.query.barberos.findMany({ where: eq(barberos.negocioId, nid), orderBy: [asc(barberos.orden)] });
    return {
      caja: c,
      cobros: cs.length,
      ventasCents: cs.reduce((s, x) => s + x.subtotalCents, 0),
      propinasCents: cs.reduce((s, x) => s + x.propinaCents, 0),
      totalCents: cs.reduce((s, x) => s + x.totalCents, 0),
      serviciosCents: lineas.filter((l) => l.tipo !== 'PRODUCTO').reduce((s, l) => s + l.totalCents, 0),
      productosCents: lineas.filter((l) => l.tipo === 'PRODUCTO').reduce((s, l) => s + l.totalCents, 0),
      porMetodo,
      entradasCents: entradas,
      salidasCents: salidas,
      movimientos: movs,
      esperadoEfectivoCents: c.fondoCents + porMetodo.EFECTIVO.totalCents + entradas - salidas,
      comisiones: reporteComisiones(bs, lineas.map((l) => ({ barberoId: l.barberoId, tipo: l.tipo, cantidad: l.cantidad, totalCents: l.totalCents, comisionCents: l.comisionCents })), cs.map((x) => ({ barberoId: x.propinaBarberoId, propinaCents: x.propinaCents }))),
    };
  }

  async cerrar(nid: string, id: string, contadoCents: number, notas?: string | null) {
    const c = await this.getCaja(nid, id);
    if (c.cerradaAt) throw new ConflictException('La caja ya está cerrada');
    const r = await this.resumen(nid, id);
    const [u] = await this.db
      .update(cajas)
      .set({ cerradaAt: new Date(), contadoCents, esperadoCents: r.esperadoEfectivoCents, diferenciaCents: contadoCents - r.esperadoEfectivoCents, notas: notas ?? null })
      .where(and(eq(cajas.id, id), isNull(cajas.cerradaAt)))
      .returning();
    if (!u) throw new ConflictException('La caja ya está cerrada');
    return { ...r, caja: u };
  }

  async cortes(nid: string) {
    return this.conNombre(await this.db.query.cajas.findMany({ where: eq(cajas.negocioId, nid), orderBy: [desc(cajas.abiertaAt)], limit: 30 }));
  }

  async cobrosDeCaja(nid: string, id: string) {
    await this.getCaja(nid, id);
    const cs = await this.db.query.cobros.findMany({ where: eq(cobros.cajaId, id), orderBy: [desc(cobros.createdAt)] });
    const ls = cs.length ? await this.db.query.cobroLineas.findMany({ where: inArray(cobroLineas.cobroId, cs.map((x) => x.id)) }) : [];
    return cs.map((x) => ({ ...x, lineas: ls.filter((l) => l.cobroId === x.id) }));
  }

  /** Reporte de comisiones por barbero entre dos días locales (inclusive). */
  async comisiones(nid: string, desde: string, hasta: string) {
    const n = await this.negocio.get(nid);
    const ini = zoned(desde, '00:00', n.zonaHoraria);
    const fin = zoned(addDays(hasta, 1), '00:00', n.zonaHoraria);
    const cs = await this.db.query.cobros.findMany({ where: and(eq(cobros.negocioId, nid), gte(cobros.createdAt, ini), lt(cobros.createdAt, fin)) });
    const ls = cs.length ? await this.db.query.cobroLineas.findMany({ where: inArray(cobroLineas.cobroId, cs.map((x) => x.id)) }) : [];
    const bs = await this.db.query.barberos.findMany({ where: eq(barberos.negocioId, nid), orderBy: [asc(barberos.orden)] });
    const filas = reporteComisiones(
      bs.map((b) => ({ id: b.id, nombre: b.nombre })),
      ls.map((l) => ({ barberoId: l.barberoId, tipo: l.tipo, cantidad: l.cantidad, totalCents: l.totalCents, comisionCents: l.comisionCents })),
      cs.map((x) => ({ barberoId: x.propinaBarberoId, propinaCents: x.propinaCents })),
    ).map((f) => {
      const b = bs.find((x) => x.id === f.barberoId)!;
      return { ...f, color: b.color, comisionTipo: b.comisionTipo, comisionValor: b.comisionValor };
    });
    const servicioCents = ls.filter((l) => l.tipo !== 'PRODUCTO').reduce((s, l) => s + l.totalCents, 0);
    return {
      desde, hasta,
      filas,
      totales: {
        cobros: cs.length,
        citasCobradas: cs.filter((x) => x.citaId).length,
        servicios: filas.reduce((s, f) => s + f.servicios, 0),
        generadoCents: filas.reduce((s, f) => s + f.generadoCents, 0),
        comisionCents: filas.reduce((s, f) => s + f.comisionCents, 0),
        propinasCents: filas.reduce((s, f) => s + f.propinasCents, 0),
        productosCents: ls.filter((l) => l.tipo === 'PRODUCTO').reduce((s, l) => s + l.totalCents, 0),
        ventasCents: cs.reduce((s, x) => s + x.subtotalCents, 0),
      },
      /** cuadre: lo generado por barberos = servicios y extras cobrados en el periodo */
      cuadra: filas.reduce((s, f) => s + f.generadoCents, 0) === servicioCents,
    };
  }
}
