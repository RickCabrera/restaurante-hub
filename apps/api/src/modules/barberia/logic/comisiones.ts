// Cálculo PURO de comisiones, cobros y reporte por barbero.

export type TipoComision = 'PORCENTAJE' | 'FIJO';

/** Comisión de una línea de servicio/extra. PORCENTAJE: valor 0-100. FIJO: centavos por servicio (× cantidad). */
export function comisionLinea(totalCents: number, cantidad: number, tipo: TipoComision, valor: number): number {
  if (tipo === 'FIJO') return Math.max(0, Math.round(valor * cantidad));
  return Math.max(0, Math.round((totalCents * valor) / 100));
}

export interface LineaCobro { tipo: 'SERVICIO' | 'EXTRA' | 'PRODUCTO'; precioCents: number; cantidad: number }

export function totalesCobro(lineas: LineaCobro[], propinaCents: number) {
  const subtotal = lineas.reduce((s, l) => s + l.precioCents * l.cantidad, 0);
  return { subtotalCents: subtotal, propinaCents: Math.max(0, propinaCents), totalCents: subtotal + Math.max(0, propinaCents) };
}

export interface FilaReporte {
  barberoId: string;
  barbero: string;
  servicios: number;
  generadoCents: number;
  comisionCents: number;
  propinasCents: number;
  /** comisión + propinas */
  aPagarCents: number;
}

export interface LineaReporte { barberoId: string | null; tipo: 'SERVICIO' | 'EXTRA' | 'PRODUCTO'; cantidad: number; totalCents: number; comisionCents: number }
export interface PropinaReporte { barberoId: string | null; propinaCents: number }

/** Agrupa líneas cobradas y propinas por barbero. Solo SERVICIO cuenta como "servicio realizado". */
export function reporteComisiones(barberos: { id: string; nombre: string }[], lineas: LineaReporte[], propinas: PropinaReporte[]): FilaReporte[] {
  const filas = new Map<string, FilaReporte>(
    barberos.map((b) => [b.id, { barberoId: b.id, barbero: b.nombre, servicios: 0, generadoCents: 0, comisionCents: 0, propinasCents: 0, aPagarCents: 0 }]),
  );
  for (const l of lineas) {
    if (!l.barberoId || l.tipo === 'PRODUCTO') continue;
    const f = filas.get(l.barberoId);
    if (!f) continue;
    if (l.tipo === 'SERVICIO') f.servicios += l.cantidad;
    f.generadoCents += l.totalCents;
    f.comisionCents += l.comisionCents;
  }
  for (const p of propinas) {
    if (!p.barberoId) continue;
    const f = filas.get(p.barberoId);
    if (f) f.propinasCents += p.propinaCents;
  }
  for (const f of filas.values()) f.aPagarCents = f.comisionCents + f.propinasCents;
  return [...filas.values()];
}
