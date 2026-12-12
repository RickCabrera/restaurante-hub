// Motor de agenda (PURO). Disponibilidad = horario del barbero − citas − bloqueos,
// calculada para la duración total de la cita.
import { addDays, addMin, dateKey, dowOf, localParts, minutesOf, zoned, TZ_DEFAULT } from './tiempo';

/** Horario semanal: "0".."6" (0 = domingo) → tramos. Día sin tramos = descanso. */
export type HorarioSemanal = Record<string, { de: string; a: string }[]>;

export interface Intervalo { inicio: Date; fin: Date }

export interface BarberoAgenda {
  id: string;
  nombre: string;
  orden: number;
  horario: HorarioSemanal;
  /** citas activas y bloqueos del barbero (cualquier día; se filtran por traslape) */
  ocupado: Intervalo[];
}

export interface OpcionesSlots {
  duracionMin: number;
  /** cada cuántos minutos se ofrece un horario (default 15) */
  pasoMin?: number;
  /** no ofrecer antes de este instante (ahora + anticipación mínima) */
  noAntesDe?: Date;
  tz?: string;
}

export interface Slot { inicio: Date; barberoId: string }

export const traslapa = (a: Intervalo, b: Intervalo) => a.inicio < b.fin && b.inicio < a.fin;

/** Tramos laborales del barbero en un día local. */
export function tramosDelDia(horario: HorarioSemanal, dia: string, tz = TZ_DEFAULT): Intervalo[] {
  const tramos = horario[String(dowOf(dia))] ?? [];
  return tramos
    .filter((t) => minutesOf(t.a) > minutesOf(t.de))
    .map((t) => ({ inicio: zoned(dia, t.de, tz), fin: zoned(dia, t.a, tz) }));
}

export function trabajaEseDia(horario: HorarioSemanal, dia: string): boolean {
  return (horario[String(dowOf(dia))] ?? []).length > 0;
}

/** ¿El intervalo cabe completo en el horario y no choca con nada ocupado? */
export function estaLibre(b: Pick<BarberoAgenda, 'horario' | 'ocupado'>, intervalo: Intervalo, tz = TZ_DEFAULT): boolean {
  const dia = dateKey(intervalo.inicio, tz);
  const dentro = tramosDelDia(b.horario, dia, tz).some((t) => intervalo.inicio >= t.inicio && intervalo.fin <= t.fin);
  if (!dentro) return false;
  return !b.ocupado.some((o) => traslapa(o, intervalo));
}

/** Horarios de inicio disponibles de UN barbero en un día. */
export function slotsBarbero(b: BarberoAgenda, dia: string, o: OpcionesSlots): Date[] {
  const tz = o.tz ?? TZ_DEFAULT;
  const paso = o.pasoMin ?? 15;
  const out: Date[] = [];
  for (const t of tramosDelDia(b.horario, dia, tz)) {
    for (let s = t.inicio; addMin(s, o.duracionMin) <= t.fin; s = addMin(s, paso)) {
      if (o.noAntesDe && s < o.noAntesDe) continue;
      const iv = { inicio: s, fin: addMin(s, o.duracionMin) };
      if (!b.ocupado.some((x) => traslapa(x, iv))) out.push(s);
    }
  }
  return out;
}

/**
 * Horarios del día para un barbero concreto o para "cualquiera".
 * Con "cualquiera" cada hora se asigna al primer barbero libre: el de menos citas ese día
 * y, si empatan, el de menor `orden` (reparto parejo).
 */
export function slotsDelDia(barberos: BarberoAgenda[], dia: string, o: OpcionesSlots): Slot[] {
  const tz = o.tz ?? TZ_DEFAULT;
  const porInicio = new Map<number, Slot>();
  const carga = (b: BarberoAgenda) => b.ocupado.filter((x) => dateKey(x.inicio, tz) === dia).length;
  const orden = [...barberos].sort((a, b) => carga(a) - carga(b) || a.orden - b.orden);
  for (const b of orden) {
    for (const s of slotsBarbero(b, dia, o)) {
      if (!porInicio.has(s.getTime())) porInicio.set(s.getTime(), { inicio: s, barberoId: b.id });
    }
  }
  return [...porInicio.values()].sort((a, b) => a.inicio.getTime() - b.inicio.getTime());
}

/** Primer barbero libre para un intervalo (mismo criterio que slotsDelDia). */
export function primerLibre(barberos: BarberoAgenda[], intervalo: Intervalo, tz = TZ_DEFAULT): BarberoAgenda | null {
  const dia = dateKey(intervalo.inicio, tz);
  const carga = (b: BarberoAgenda) => b.ocupado.filter((x) => dateKey(x.inicio, tz) === dia).length;
  return [...barberos].sort((a, b) => carga(a) - carga(b) || a.orden - b.orden).find((b) => estaLibre(b, intervalo, tz)) ?? null;
}

/** Próximos `n` días (desde hoy) con al menos un horario. */
export function diasConDisponibilidad(barberos: BarberoAgenda[], hoy: string, n: number, o: OpcionesSlots): { dia: string; slots: number }[] {
  const out: { dia: string; slots: number }[] = [];
  for (let i = 0; i < n; i++) {
    const dia = addDays(hoy, i);
    const c = slotsDelDia(barberos, dia, o).length;
    if (c > 0) out.push({ dia, slots: c });
  }
  return out;
}

export type Franja = 'M' | 'T' | 'N';
export const FRANJA_NOMBRE: Record<Franja, string> = { M: 'Mañana', T: 'Tarde', N: 'Noche' };

/** Mañana < 12:00 ≤ Tarde < 17:00 ≤ Noche */
export function franjaDe(d: Date, tz = TZ_DEFAULT): Franja {
  const h = localParts(d, tz).hh;
  return h < 12 ? 'M' : h < 17 ? 'T' : 'N';
}

/** Duración total = servicios + extras. */
export function duracionTotal(items: { duracionMin: number }[]): number {
  return items.reduce((s, x) => s + x.duracionMin, 0);
}

export const ESTADOS_ACTIVOS = ['PENDIENTE', 'CONFIRMADA', 'EN_CURSO'] as const;
export const ESTADOS_CITA = ['PENDIENTE', 'CONFIRMADA', 'EN_CURSO', 'COMPLETADA', 'CANCELADA', 'NO_SE_PRESENTO'] as const;
export type EstadoCita = (typeof ESTADOS_CITA)[number];

export const ESTADO_LABEL: Record<EstadoCita, string> = {
  PENDIENTE: 'Pendiente',
  CONFIRMADA: 'Confirmada',
  EN_CURSO: 'En curso',
  COMPLETADA: 'Completada',
  CANCELADA: 'Cancelada',
  NO_SE_PRESENTO: 'No se presentó',
};

/** Transiciones válidas de estado. */
export const TRANSICIONES: Record<EstadoCita, EstadoCita[]> = {
  PENDIENTE: ['CONFIRMADA', 'EN_CURSO', 'CANCELADA', 'NO_SE_PRESENTO'],
  CONFIRMADA: ['PENDIENTE', 'EN_CURSO', 'CANCELADA', 'NO_SE_PRESENTO'],
  EN_CURSO: ['COMPLETADA', 'CONFIRMADA'],
  COMPLETADA: ['EN_CURSO'],
  CANCELADA: ['PENDIENTE'],
  NO_SE_PRESENTO: ['PENDIENTE', 'EN_CURSO'],
};

export function puedeTransitar(de: EstadoCita, a: EstadoCita) {
  return TRANSICIONES[de]?.includes(a) ?? false;
}

/** ¿Se puede cancelar/reagendar todavía? (límite en horas antes de la cita) */
export function dentroDeLimite(inicio: Date, ahora: Date, limiteHoras: number): boolean {
  return inicio.getTime() - ahora.getTime() >= limiteHoras * 3_600_000;
}
