// Siembra / reinicio de la demo de barbería (solo negocios con es_demo = true).
// Genera: catálogo, 3 barberos, agenda de HOY con citas en varios estados y una semana de historial cobrado
// para que el reporte de comisiones tenga datos. Todo relativo a "ahora".
import bcrypt from 'bcryptjs';
import { and, eq, inArray } from 'drizzle-orm';
import type { BDb, BDbOrTx } from '../db/barberia-db';
import {
  avisos, barberos, bloqueos, cajas, citas, citaServicios, clientes, cobroLineas, cobros, conversaciones, mensajes, movimientosCaja, negocios, productos, servicios, usuarios,
  Negocio,
} from '../db/schema';
import { tramosDelDia, traslapa, type EstadoCita } from '../logic/agenda';
import { comisionLinea, type TipoComision } from '../logic/comisiones';
import { addDays, addMin, dateKey, dowOf, zoned } from '../logic/tiempo';
import { DEMO, type DemoConfig } from './demo-config';
import { ROL_NUCLEO } from '../auth/barberia-auth';

/** PRNG determinista (mismos datos en cada reinicio del mismo día). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Crea el negocio demo si no existe. Devuelve el negocio. */
export async function asegurarDemo(db: BDb, cfg: DemoConfig = DEMO, now = new Date()): Promise<Negocio> {
  const prev = await db.query.negocios.findFirst({ where: eq(negocios.slug, cfg.negocio.slug) });
  if (prev) return prev;
  const n = await db.transaction(async (tx) => {
    const [n] = await tx
      .insert(negocios)
      .values({
        nombre: cfg.negocio.nombre, slug: cfg.negocio.slug, logoUrl: cfg.negocio.logoUrl, colorPrimario: cfg.negocio.colorPrimario, colorAcento: cfg.negocio.colorAcento,
        telefono: cfg.negocio.telefono, direccion: cfg.negocio.direccion, mapsUrl: cfg.negocio.mapsUrl, horario: cfg.negocio.horario, config: cfg.negocio.config, esDemo: true,
        tipoNegocio: 'barberia',
        // los módulos del restaurante quedan apagados para este negocio
        settings: { modules: { requisitions: false, delivery: false, pos: false } },
      })
      .returning();
    for (const u of cfg.usuarios) {
      await tx.insert(usuarios).values({ negocioId: n.id, nombre: u.nombre, email: u.email, passwordHash: await bcrypt.hash(u.password, 10), rol: ROL_NUCLEO[u.rol] });
    }
    await sembrarCatalogo(tx, n.id, cfg);
    return n;
  });
  await generarMovimiento(db, n, cfg, now);
  return n;
}

async function sembrarCatalogo(tx: BDbOrTx, nid: string, cfg: DemoConfig) {
  await tx.insert(barberos).values(cfg.barberos.map((b, i) => ({ negocioId: nid, nombre: b.nombre, color: b.color, horario: b.horario, comisionTipo: b.comisionTipo, comisionValor: b.comisionValor, orden: i })));
  await tx.insert(servicios).values([
    ...cfg.servicios.map((s, i) => ({ negocioId: nid, nombre: s.nombre, descripcion: s.descripcion ?? null, precioCents: s.precioCents, duracionMin: s.duracionMin, esExtra: false, orden: i })),
    ...cfg.extras.map((s, i) => ({ negocioId: nid, nombre: s.nombre, descripcion: ('descripcion' in s ? s.descripcion : null) ?? null, precioCents: s.precioCents, duracionMin: s.duracionMin, esExtra: true, orden: 100 + i })),
  ]);
  await tx.insert(productos).values(cfg.productos.map((p, i) => ({ negocioId: nid, nombre: p.nombre, precioCents: p.precioCents, orden: i })));
}

/**
 * Borra la operación (citas, cobros, cajas, conversaciones, clientes, avisos, bloqueos) del negocio DEMO
 * y la vuelve a generar relativa a ahora. Con `catalogo` también restaura negocio, catálogo y barberos desde demo-config.
 */
export async function reiniciarDemo(db: BDb, nid: string, opts: { catalogo?: boolean; cfg?: DemoConfig; now?: Date } = {}) {
  const n = await db.query.negocios.findFirst({ where: eq(negocios.id, nid) });
  if (!n) throw new Error('El negocio no existe');
  if (!n.esDemo) throw new Error('Solo se puede reiniciar un negocio de demostración');
  const cfg = opts.cfg ?? DEMO;
  await db.transaction(async (tx) => {
    for (const t of [cobroLineas, cobros, movimientosCaja, cajas, citaServicios, citas, bloqueos, mensajes, conversaciones, avisos, clientes] as const) {
      await tx.delete(t).where(eq(t.negocioId, nid));
    }
    await tx.update(negocios).set({ folios: {} }).where(eq(negocios.id, nid));
    if (opts.catalogo) {
      await tx.delete(productos).where(eq(productos.negocioId, nid));
      await tx.delete(servicios).where(eq(servicios.negocioId, nid));
      await tx.delete(barberos).where(eq(barberos.negocioId, nid));
      await tx
        .update(negocios)
        .set({
          nombre: cfg.negocio.nombre, logoUrl: cfg.negocio.logoUrl, colorPrimario: cfg.negocio.colorPrimario, colorAcento: cfg.negocio.colorAcento, telefono: cfg.negocio.telefono,
          direccion: cfg.negocio.direccion, mapsUrl: cfg.negocio.mapsUrl, horario: cfg.negocio.horario, config: cfg.negocio.config,
        })
        .where(eq(negocios.id, nid));
      await sembrarCatalogo(tx, nid, cfg);
    }
  });
  const fresh = (await db.query.negocios.findFirst({ where: eq(negocios.id, nid) }))!;
  return generarMovimiento(db, fresh, cfg, opts.now ?? new Date());
}

async function folio(tx: BDbOrTx, n: { id: string }, pref: string, cont: Record<string, number>) {
  cont[pref] = (cont[pref] ?? 0) + 1;
  return `${pref}-${String(cont[pref]).padStart(6, '0')}`;
}

/** Agenda de hoy + historial de 7 días con cobros. */
async function generarMovimiento(db: BDb, n: Negocio, cfg: DemoConfig, now: Date) {
  const tz = n.zonaHoraria;
  const hoy = dateKey(now, tz);
  const rand = rng(Number(hoy.replace(/-/g, '')));
  const pick = <T>(a: T[]) => a[Math.floor(rand() * a.length)];
  const bs = await db.query.barberos.findMany({ where: and(eq(barberos.negocioId, n.id), eq(barberos.activo, true)), orderBy: [barberos.orden] });
  const ss = await db.query.servicios.findMany({ where: and(eq(servicios.negocioId, n.id), eq(servicios.activo, true)) });
  const ps = await db.query.productos.findMany({ where: eq(productos.negocioId, n.id) });
  const base = ss.filter((s) => !s.esExtra);
  const extras = ss.filter((s) => s.esExtra);
  if (!bs.length || !base.length) return { citas: 0, cobros: 0 };
  const cont: Record<string, number> = {};
  let nCitas = 0;
  let nCobros = 0;

  const cajero = (await db.query.usuarios.findFirst({ where: and(eq(usuarios.negocioId, n.id), eq(usuarios.rol, 'CASHIER')) })) ?? (await db.query.usuarios.findFirst({ where: eq(usuarios.negocioId, n.id) }));
  const cajeroId = cajero?.id ?? 'sistema';
  await db.transaction(async (tx) => {
    // Clientes
    const cls = await tx
      .insert(clientes)
      .values(cfg.clientes.map((nombre, i) => ({ negocioId: n.id, nombre, telefono: `52155${String(10000001 + i).padStart(8, '0')}` })))
      .returning();

    const nuevaCita = async (b: (typeof bs)[number], inicio: Date, estado: EstadoCita, origen: string) => {
      const sv = [pick(base)];
      if (rand() < 0.35) sv.push(pick(extras));
      if (rand() < 0.12) sv.push(pick(extras.filter((e) => !sv.includes(e))));
      const dur = sv.reduce((s, x) => s + x.duracionMin, 0);
      const fin = addMin(inicio, dur);
      const cli = pick(cls);
      const [c] = await tx
        .insert(citas)
        .values({
          negocioId: n.id, folio: await folio(tx, n, 'CITA', cont), clienteId: cli.id, barberoId: b.id, inicio, fin, duracionMin: dur, estado, origen,
          totalCents: sv.reduce((s, x) => s + x.precioCents, 0), createdAt: addMin(inicio, -60 * 24 * (1 + Math.floor(rand() * 3))),
          confirmadaAt: ['CONFIRMADA', 'EN_CURSO', 'COMPLETADA'].includes(estado) ? addMin(inicio, -120) : null,
          llegadaAt: ['EN_CURSO', 'COMPLETADA'].includes(estado) ? inicio : null,
          terminadaAt: estado === 'COMPLETADA' ? fin : null,
          canceladaAt: estado === 'CANCELADA' ? addMin(inicio, -180) : null,
          motivoCancelacion: estado === 'CANCELADA' ? 'Cancelada por el cliente (WhatsApp)' : null,
        })
        .returning();
      await tx.insert(citaServicios).values(sv.map((x) => ({ negocioId: n.id, citaId: c.id, servicioId: x.id, nombre: x.nombre, precioCents: x.precioCents, duracionMin: x.duracionMin, esExtra: x.esExtra })));
      nCitas++;
      return { c, sv };
    };

    const cobrar = async (cajaId: string, cita: { c: typeof citas.$inferSelect; sv: typeof ss }, b: (typeof bs)[number], cuando: Date) => {
      const lineas = cita.sv.map((x) => ({ tipo: (x.esExtra ? 'EXTRA' : 'SERVICIO') as 'EXTRA' | 'SERVICIO' | 'PRODUCTO', refId: x.id, nombre: x.nombre, precioCents: x.precioCents, barberoId: b.id as string | null }));
      if (rand() < 0.18) {
        const p = pick(ps);
        lineas.push({ tipo: 'PRODUCTO', refId: p.id, nombre: p.nombre, precioCents: p.precioCents, barberoId: null });
      }
      const subtotal = lineas.reduce((s, l) => s + l.precioCents, 0);
      const propina = rand() < 0.55 ? pick([2000, 3000, 4000, 5000, 5000]) : 0;
      const metodo = pick(['EFECTIVO', 'EFECTIVO', 'TARJETA', 'TRANSFERENCIA'] as const);
      const [cb] = await tx
        .insert(cobros)
        .values({
          negocioId: n.id, folio: await folio(tx, n, 'COB', cont), cajaId, citaId: cita.c.id, clienteId: cita.c.clienteId, subtotalCents: subtotal, propinaCents: propina,
          propinaBarberoId: propina ? b.id : null, totalCents: subtotal + propina, metodo, recibidoCents: metodo === 'EFECTIVO' ? subtotal + propina : null, cambioCents: metodo === 'EFECTIVO' ? 0 : null,
          cobradoPor: cajero?.nombre ?? 'Recepción', createdAt: cuando,
        })
        .returning();
      await tx.insert(cobroLineas).values(
        lineas.map((l) => {
          const tipo = b.comisionTipo as TipoComision;
          const com = l.tipo === 'PRODUCTO' ? 0 : tipo === 'FIJO' ? (l.tipo === 'SERVICIO' ? comisionLinea(l.precioCents, 1, tipo, b.comisionValor) : 0) : comisionLinea(l.precioCents, 1, tipo, b.comisionValor);
          return { negocioId: n.id, cobroId: cb.id, tipo: l.tipo, refId: l.refId, nombre: l.nombre, cantidad: 1, precioCents: l.precioCents, totalCents: l.precioCents, barberoId: l.barberoId, comisionCents: com };
        }),
      );
      await tx.update(citas).set({ cobroId: cb.id }).where(eq(citas.id, cita.c.id));
      nCobros++;
      return cb;
    };

    /** Recorre el horario del barbero colocando citas con huecos aleatorios. */
    const llenarDia = async (dia: string, b: (typeof bs)[number], decidir: (inicio: Date) => EstadoCita | null, alCrear?: (x: Awaited<ReturnType<typeof nuevaCita>>, inicio: Date) => Promise<void>) => {
      const ocupado: { inicio: Date; fin: Date }[] = [];
      for (const tramo of tramosDelDia(b.horario, dia, tz)) {
        let t = tramo.inicio;
        while (addMin(t, 75) <= tramo.fin) {
          t = addMin(t, pick([0, 0, 15, 30, 45, 60]));
          if (addMin(t, 75) > tramo.fin) break;
          const estado = decidir(t);
          if (estado) {
            const x = await nuevaCita(b, t, estado, rand() < 0.7 ? 'WHATSAPP' : 'RECEPCION');
            ocupado.push({ inicio: x.c.inicio, fin: x.c.fin });
            if (alCrear) await alCrear(x, t);
            t = x.c.fin;
          } else t = addMin(t, 30);
        }
      }
      return ocupado;
    };

    // Historial: 7 días anteriores, una caja por día con corte Z
    for (let d = 7; d >= 1; d--) {
      const dia = addDays(hoy, -d);
      if (!bs.some((b) => tramosDelDia(b.horario, dia, tz).length)) continue;
      const apertura = zoned(dia, '09:30', tz);
      const [caja] = await tx.insert(cajas).values({ negocioId: n.id, folio: await folio(tx, n, 'CAJ', cont), abiertaPor: cajeroId, fondoCents: 50000, abiertaAt: apertura }).returning();
      let efectivo = 0;
      for (const b of bs) {
        await llenarDia(dia, b, () => (rand() < 0.72 ? (rand() < 0.08 ? 'NO_SE_PRESENTO' : rand() < 0.06 ? 'CANCELADA' : 'COMPLETADA') : null), async (x) => {
          if (x.c.estado !== 'COMPLETADA') return;
          const cb = await cobrar(caja.id, x, b, x.c.fin);
          if (cb.metodo === 'EFECTIVO') efectivo += cb.totalCents;
        });
      }
      const esperado = 50000 + efectivo;
      const dif = pick([0, 0, 0, -2000, 1000]);
      await tx.update(cajas).set({ cerradaAt: zoned(dia, '20:30', tz), esperadoCents: esperado, contadoCents: esperado + dif, diferenciaCents: dif }).where(eq(cajas.id, caja.id));
    }

    // Hoy: caja abierta y agenda viva
    const [cajaHoy] = await tx.insert(cajas).values({ negocioId: n.id, folio: await folio(tx, n, 'CAJ', cont), abiertaPor: cajeroId, fondoCents: 50000, abiertaAt: zoned(hoy, '09:30', tz) }).returning();
    let sinCobrar = 0;
    for (const b of bs) {
      let enCurso = false;
      await llenarDia(
        hoy,
        b,
        (inicio) => {
          const finAprox = addMin(inicio, 45);
          if (finAprox <= now) return rand() < 0.75 ? (rand() < 0.1 ? 'NO_SE_PRESENTO' : 'COMPLETADA') : null;
          if (inicio <= now && !enCurso) {
            enCurso = true;
            return 'EN_CURSO';
          }
          if (inicio <= now) return null;
          if (rand() < 0.3) return null;
          return rand() < 0.08 ? 'CANCELADA' : rand() < 0.5 ? 'CONFIRMADA' : 'PENDIENTE';
        },
        async (x) => {
          if (x.c.estado !== 'COMPLETADA') return;
          // deja 1 cita terminada sin cobrar por barbero para mostrar "cobrar con un toque"
          if (sinCobrar < bs.length && x.c.fin > addMin(now, -120)) {
            sinCobrar++;
            return;
          }
          await cobrar(cajaHoy.id, x, b, x.c.fin);
        },
      );
    }
    // Comida de Memo como bloqueo de ejemplo (si trabaja hoy)
    const memo = bs[1];
    if (memo && tramosDelDia(memo.horario, hoy, tz).length) {
      const ini = zoned(hoy, '15:00', tz);
      const fin = zoned(hoy, '16:00', tz);
      const choca = (await tx.query.citas.findMany({ where: and(eq(citas.barberoId, memo.id), inArray(citas.estado, ['PENDIENTE', 'CONFIRMADA', 'EN_CURSO'])) })).some((c) => traslapa(c, { inicio: ini, fin }));
      if (!choca) await tx.insert(bloqueos).values({ negocioId: n.id, barberoId: memo.id, inicio: ini, fin, motivo: 'Comida' });
    }
    await tx.update(negocios).set({ folios: cont }).where(eq(negocios.id, n.id));
  });
  void dowOf;
  return { citas: nCitas, cobros: nCobros };
}
