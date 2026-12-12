import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { ErrorState, PageLoader } from '@/ui';
import { bapi } from './api';
import type { FilaComision } from './types';
import { addDays, diaCorto, diaKey, dowDe, money } from './util';

interface Reporte {
  desde: string; hasta: string; filas: FilaComision[]; cuadra: boolean;
  totales: { cobros: number; citasCobradas: number; servicios: number; generadoCents: number; comisionCents: number; propinasCents: number; productosCents: number; ventasCents: number };
}

function rango(p: string): [string, string] {
  const hoy = diaKey();
  const lunes = addDays(hoy, -((dowDe(hoy) + 6) % 7));
  switch (p) {
    case 'ayer': return [addDays(hoy, -1), addDays(hoy, -1)];
    case 'semana': return [lunes, hoy];
    case 'pasada': return [addDays(lunes, -7), addDays(lunes, -1)];
    case '7': return [addDays(hoy, -6), hoy];
    default: return [hoy, hoy];
  }
}

const PRESETS = [
  { v: 'hoy', l: 'Hoy' },
  { v: 'ayer', l: 'Ayer' },
  { v: 'semana', l: 'Esta semana' },
  { v: 'pasada', l: 'Semana pasada' },
  { v: '7', l: 'Últimos 7 días' },
];

export function ReportesPage() {
  const [preset, setPreset] = useState('7');
  const [custom, setCustom] = useState<[string, string] | null>(null);
  const [desde, hasta] = custom ?? rango(preset);
  const q = useQuery({ queryKey: ['barberia', 'comisiones', desde, hasta], queryFn: () => bapi.get<Reporte>('/reportes/comisiones', { desde, hasta }) });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Comisiones por barbero</h1>
        <p className="text-sm text-ink-mute">Servicios realizados, lo que generó cada quien, su comisión y propinas. Solo cuenta lo cobrado.</p>
      </div>
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {PRESETS.map((p) => (
          <button key={p.v} onClick={() => { setPreset(p.v); setCustom(null); }} className={clsx('chip h-9 shrink-0 px-3 text-sm', !custom && preset === p.v ? 'bg-brand text-white' : 'bg-surface-sunken')}>{p.l}</button>
        ))}
      </div>
      <div className="flex items-center gap-2 text-sm">
        <input type="date" className="input h-9 w-auto" value={desde} onChange={(e) => e.target.value && setCustom([e.target.value, hasta < e.target.value ? e.target.value : hasta])} aria-label="Desde" />
        <span>a</span>
        <input type="date" className="input h-9 w-auto" value={hasta} onChange={(e) => e.target.value && setCustom([desde > e.target.value ? e.target.value : desde, e.target.value])} aria-label="Hasta" />
      </div>
      {q.isLoading ? <PageLoader /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data && (
        <>
          <p className="text-sm text-ink-soft">{desde === hasta ? diaCorto(desde) : `${diaCorto(desde)} – ${diaCorto(hasta)}`}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {q.data.filas.map((f) => (
              <div key={f.barberoId} className="card overflow-hidden">
                <div className="flex items-center gap-2 px-3 py-2 text-white" style={{ background: f.color }}>
                  <p className="font-bold">{f.barbero}</p>
                  <span className="ml-auto text-xs opacity-90">{f.comisionTipo === 'FIJO' ? `${money(f.comisionValor)} por servicio` : `${f.comisionValor}%`}</span>
                </div>
                <div className="grid grid-cols-2 gap-y-2 p-3 text-sm">
                  <span className="text-ink-mute">Servicios</span><span className="text-right font-semibold">{f.servicios}</span>
                  <span className="text-ink-mute">Generado</span><span className="text-right font-semibold">{money(f.generadoCents)}</span>
                  <span className="text-ink-mute">Comisión</span><span className="text-right font-semibold">{money(f.comisionCents)}</span>
                  <span className="text-ink-mute">Propinas</span><span className="text-right font-semibold">{money(f.propinasCents)}</span>
                  <span className="border-t border-line pt-2 font-bold">A pagar</span><span className="border-t border-line pt-2 text-right text-lg font-black">{money(f.aPagarCents)}</span>
                </div>
              </div>
            ))}
          </div>
          <div className="card grid grid-cols-2 gap-y-1.5 p-3 text-sm sm:grid-cols-4">
            <Tot l="Cobros" v={String(q.data.totales.cobros)} />
            <Tot l="Servicios" v={String(q.data.totales.servicios)} />
            <Tot l="Generado (servicios)" v={money(q.data.totales.generadoCents)} />
            <Tot l="Productos" v={money(q.data.totales.productosCents)} />
            <Tot l="Ventas totales" v={money(q.data.totales.ventasCents)} />
            <Tot l="Comisiones" v={money(q.data.totales.comisionCents)} />
            <Tot l="Propinas" v={money(q.data.totales.propinasCents)} />
            <Tot l="Le queda al negocio" v={money(q.data.totales.ventasCents - q.data.totales.comisionCents)} />
          </div>
          <p className={clsx('flex items-center gap-2 text-sm', q.data.cuadra ? 'text-ok' : 'text-danger')}>
            {q.data.cuadra ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
            {q.data.cuadra ? 'Cuadra: lo generado por los barberos es igual a los servicios cobrados.' : 'No cuadra: revisa cobros sin barbero.'}
          </p>
        </>
      )}
    </div>
  );
}

function Tot({ l, v }: { l: string; v: string }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-ink-mute">{l}</p>
      <p className="font-bold">{v}</p>
    </div>
  );
}
