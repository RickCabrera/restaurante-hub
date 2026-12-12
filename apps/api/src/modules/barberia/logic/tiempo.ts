// Utilidades de fecha y hora en la zona del negocio (por defecto America/Mexico_City).
// Funciones PURAS: no dependen de la zona del servidor.

export const TZ_DEFAULT = 'America/Mexico_City';

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsFmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export interface LocalParts { y: number; m: number; d: number; hh: number; mm: number; ss: number; dow: number }

export function localParts(date: Date, tz = TZ_DEFAULT): LocalParts {
  const p: Record<string, string> = {};
  for (const x of partsFmt(tz).formatToParts(date)) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour % 24, mm: +p.minute, ss: +p.second, dow: DOW[p.weekday] ?? 0 };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' de la fecha local. */
export function dateKey(date: Date, tz = TZ_DEFAULT): string {
  const p = localParts(date, tz);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

/** 'HH:MM' local. */
export function timeKey(date: Date, tz = TZ_DEFAULT): string {
  const p = localParts(date, tz);
  return `${pad(p.hh)}:${pad(p.mm)}`;
}

export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
}

/** Desfase (ms) de la zona respecto a UTC en un instante. */
function offsetMs(instant: number, tz: string): number {
  const p = localParts(new Date(instant), tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** Instante UTC de una fecha+hora local ('YYYY-MM-DD', 'HH:MM'). */
export function zoned(day: string, hhmm: string, tz = TZ_DEFAULT): Date {
  const [y, m, d] = day.split('-').map(Number);
  const min = minutesOf(hhmm);
  const guess = Date.UTC(y, m - 1, d, Math.floor(min / 60), min % 60);
  let t = guess - offsetMs(guess, tz);
  const o2 = offsetMs(t, tz);
  t = guess - o2;
  return new Date(t);
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Día de la semana (0 = domingo) de una fecha 'YYYY-MM-DD'. */
export function dowOf(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export const addMin = (d: Date, min: number) => new Date(d.getTime() + min * 60_000);

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DIAS_CORTO = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function diaNombre(dow: number, corto = false) {
  return (corto ? DIAS_CORTO : DIAS)[dow];
}

/** "Hoy", "Mañana" o "viernes 12 dic". */
export function diaTexto(day: string, today: string): string {
  if (day === today) return 'Hoy';
  if (day === addDays(today, 1)) return 'Mañana';
  const [, m, d] = day.split('-').map(Number);
  return `${DIAS[dowOf(day)]} ${d} ${MESES[m - 1]}`;
}

/** "viernes 12 de diciembre" */
export function diaLargo(day: string): string {
  const [, m, d] = day.split('-').map(Number);
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  return `${DIAS[dowOf(day)]} ${d} de ${meses[m - 1]}`;
}

/** "4:30 pm" */
export function horaTexto(date: Date, tz = TZ_DEFAULT): string {
  const p = localParts(date, tz);
  const h12 = p.hh % 12 === 0 ? 12 : p.hh % 12;
  return `${h12}:${pad(p.mm)} ${p.hh < 12 ? 'am' : 'pm'}`;
}

export function duracionTexto(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
