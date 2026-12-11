// Fechas en la zona del negocio (America/Mexico_City por defecto) y utilidades de la barbería.
import { formatMoney } from '@rh/shared';

export const TZ = 'America/Mexico_City';
export const money = (c: number | null | undefined) => formatMoney(c ?? 0);

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-MX', { timeZone: TZ, ...o });
const horaF = fmt({ hour: 'numeric', minute: '2-digit', hour12: true });
const keyF = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const diaLargoF = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const diaCortoF = fmt({ weekday: 'short', day: 'numeric', month: 'short' });

/** "4:30 p.m." → "4:30 pm" */
export const hora = (d: string | Date) => horaF.format(new Date(d)).replace(/\s?([ap])\.?\s?m\.?/i, ' $1m').replace(/ /g, ' ');
export const diaKey = (d: Date = new Date()) => keyF.format(d);
export const addDays = (dia: string, n: number) => {
  const [y, m, d] = dia.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
};
/** mediodía UTC de ese día local: seguro para formatear la fecha */
const noon = (dia: string) => new Date(`${dia}T18:00:00Z`);
export const diaLargo = (dia: string) => {
  const s = diaLargoF.format(noon(dia));
  return s[0].toUpperCase() + s.slice(1);
};
export const diaCorto = (dia: string) => diaCortoF.format(noon(dia)).replace('.', '');
export function diaTexto(dia: string, hoy = diaKey()) {
  if (dia === hoy) return 'Hoy';
  if (dia === addDays(hoy, 1)) return 'Mañana';
  if (dia === addDays(hoy, -1)) return 'Ayer';
  return diaLargo(dia);
}
export const dur = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`);
export const minsEntre = (a: string | Date, b: string | Date) => Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);

/** Día de la semana local (0 = domingo) */
export const dowDe = (dia: string) => noon(dia).getUTCDay();
export const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** "5215512345678" → "55 1234 5678" */
export function telefono(t: string) {
  const d = t.replace(/\D/g, '').slice(-10);
  return d.length === 10 ? `${d.slice(0, 2)} ${d.slice(2, 6)} ${d.slice(6)}` : t;
}

/** pesos (texto) → centavos */
export const aCentavos = (v: string) => Math.round((Number(String(v).replace(/[^0-9.]/g, '')) || 0) * 100);
