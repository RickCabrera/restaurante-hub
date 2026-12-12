import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Banknote, CreditCard, Landmark, Minus, Plus } from 'lucide-react';
import { Button, Input, Modal, toast } from '@/ui';
import { bapi } from './api';
import { useConfig } from './hooks';
import { METODO_LABEL, type Cita, type Metodo } from './types';
import { aCentavos, money } from './util';

const METODOS: { m: Metodo; icon: typeof Banknote }[] = [
  { m: 'EFECTIVO', icon: Banknote },
  { m: 'TARJETA', icon: CreditCard },
  { m: 'TRANSFERENCIA', icon: Landmark },
];

/** Cobro con un toque: carga servicios y extras de la cita; se pueden sumar productos y propina para el barbero. */
export function CobroModal({ cita, onClose, onDone }: { cita: Cita | null; onClose: () => void; onDone: () => void }) {
  const cfg = useConfig();
  const qc = useQueryClient();
  const [prods, setProds] = useState<Record<string, number>>({});
  const [servSinCita, setServSinCita] = useState<{ id: string; barberoId: string }[]>([]);
  const [propina, setPropina] = useState(0);
  const [propinaTxt, setPropinaTxt] = useState('');
  const [propinaBarbero, setPropinaBarbero] = useState(cita?.barberoId ?? '');
  const [metodo, setMetodo] = useState<Metodo>('EFECTIVO');
  const [recibido, setRecibido] = useState('');
  const [busy, setBusy] = useState(false);

  const productos = cfg.data?.productos.filter((p) => p.activo) ?? [];
  const barberos = cfg.data?.barberos.filter((b) => b.activo) ?? [];
  const catalogo = [...(cfg.data?.servicios ?? []), ...(cfg.data?.extras ?? [])];
  const subtotalCita = cita?.servicios.reduce((s, x) => s + x.precioCents, 0) ?? 0;
  const subtotalProd = Object.entries(prods).reduce((s, [id, n]) => s + (productos.find((p) => p.id === id)?.precioCents ?? 0) * n, 0);
  const subtotalServ = servSinCita.reduce((s, x) => s + (catalogo.find((c) => c.id === x.id)?.precioCents ?? 0), 0);
  const subtotal = subtotalCita + subtotalProd + subtotalServ;
  const total = subtotal + propina;
  const recibidoC = recibido ? aCentavos(recibido) : total;
  const cambio = metodo === 'EFECTIVO' ? recibidoC - total : 0;
  const sugeridos = useMemo(() => {
    const base = [total, Math.ceil(total / 5000) * 5000, Math.ceil(total / 10000) * 10000, Math.ceil(total / 50000) * 50000];
    return [...new Set(base)].filter((x) => x >= total).slice(0, 4);
  }, [total]);

  const go = async () => {
    setBusy(true);
    try {
      await bapi.post('/cobros', {
        citaId: cita?.id ?? null,
        extras: [
          ...Object.entries(prods).filter(([, n]) => n > 0).map(([refId, cantidad]) => ({ tipo: 'PRODUCTO', refId, cantidad })),
          ...servSinCita.map((x) => ({ tipo: 'SERVICIO', refId: x.id, cantidad: 1, barberoId: x.barberoId })),
        ],
        propinaCents: propina,
        propinaBarberoId: propina ? propinaBarbero || cita?.barberoId : null,
        metodo,
        recibidoCents: metodo === 'EFECTIVO' ? recibidoC : null,
      });
      toast.success('¡Cobrado!', metodo === 'EFECTIVO' && cambio > 0 ? `Cambio: ${money(cambio)}` : money(total));
      void qc.invalidateQueries({ queryKey: ['barberia'] });
      onDone();
    } catch (e) {
      toast.fromError(e);
    } finally {
      setBusy(false);
    }
  };

  const nombreBarbero = (id?: string | null) => barberos.find((b) => b.id === id)?.nombre ?? '';

  return (
    <Modal
      open
      onClose={onClose}
      title={cita ? `Cobrar · ${cita.cliente?.nombre ?? 'Cliente'}` : 'Venta sin cita'}
      size="md"
      footer={
        <Button block size="xl" variant="success" loading={busy} disabled={total <= 0 || (metodo === 'EFECTIVO' && cambio < 0)} onClick={go}>
          Cobrar {money(total)}
        </Button>
      }
    >
      <div className="space-y-4">
        {cita && (
          <div className="rounded-xl bg-surface-sunken p-3 text-sm">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-mute">Cita {cita.folio} · {nombreBarbero(cita.barberoId)}</p>
            {cita.servicios.map((s, i) => (
              <div key={i} className="flex justify-between"><span>{s.esExtra ? '+ ' : ''}{s.nombre}</span><span>{money(s.precioCents)}</span></div>
            ))}
          </div>
        )}

        {!cita && (
          <div>
            <p className="label mb-1.5">Servicios</p>
            {servSinCita.map((x, i) => (
              <div key={i} className="mb-1.5 flex items-center gap-2 text-sm">
                <span className="flex-1">{catalogo.find((c) => c.id === x.id)?.nombre}</span>
                <select className="input h-9 w-32" value={x.barberoId} onChange={(e) => setServSinCita((v) => v.map((y, j) => (j === i ? { ...y, barberoId: e.target.value } : y)))}>
                  {barberos.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
                </select>
                <button type="button" className="text-danger" onClick={() => setServSinCita((v) => v.filter((_, j) => j !== i))} aria-label="Quitar"><Minus className="h-4 w-4" /></button>
              </div>
            ))}
            <div className="flex flex-wrap gap-1.5">
              {catalogo.filter((c) => c.activo).map((c) => (
                <button key={c.id} type="button" className="chip h-8 bg-surface-sunken px-2.5 text-sm" onClick={() => setServSinCita((v) => [...v, { id: c.id, barberoId: barberos[0]?.id ?? '' }])}>
                  + {c.nombre}
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <p className="label mb-1.5">Productos</p>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {productos.map((p) => {
              const n = prods[p.id] ?? 0;
              return (
                <div key={p.id} className={clsx('flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-sm', n ? 'border-brand bg-brand-50' : 'border-line')}>
                  <span className="min-w-0 flex-1 truncate">{p.nombre} <span className="text-ink-mute">· {money(p.precioCents)}</span></span>
                  {n > 0 && <button type="button" className="grid h-7 w-7 place-items-center rounded-full bg-surface-raised" onClick={() => setProds((v) => ({ ...v, [p.id]: n - 1 }))} aria-label="Menos"><Minus className="h-3.5 w-3.5" /></button>}
                  {n > 0 && <span className="w-4 text-center font-bold">{n}</span>}
                  <button type="button" className="grid h-7 w-7 place-items-center rounded-full bg-surface-raised" onClick={() => setProds((v) => ({ ...v, [p.id]: n + 1 }))} aria-label="Más"><Plus className="h-3.5 w-3.5" /></button>
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <p className="label mb-1.5">Propina</p>
          <div className="flex flex-wrap gap-1.5">
            {[0, 10, 15, 20].map((pct) => {
              const v = Math.round((subtotal * pct) / 100 / 100) * 100;
              return (
                <button key={pct} type="button" className={clsx('chip h-9 px-3 text-sm', propina === v && !propinaTxt ? 'bg-brand text-white' : 'bg-surface-sunken')} onClick={() => { setPropina(v); setPropinaTxt(''); }}>
                  {pct ? `${pct}% · ${money(v)}` : 'Sin propina'}
                </button>
              );
            })}
            <input className="input h-9 w-28" inputMode="decimal" placeholder="Otra $" value={propinaTxt} onChange={(e) => { setPropinaTxt(e.target.value); setPropina(aCentavos(e.target.value)); }} aria-label="Otra propina" />
          </div>
          {propina > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
              <span className="text-ink-mute">Para:</span>
              {barberos.map((b) => (
                <button key={b.id} type="button" className={clsx('chip h-8 px-3', (propinaBarbero || cita?.barberoId) === b.id ? 'bg-ink text-surface' : 'bg-surface-sunken')} onClick={() => setPropinaBarbero(b.id)}>{b.nombre}</button>
              ))}
            </div>
          )}
        </div>

        <div>
          <p className="label mb-1.5">Forma de pago</p>
          <div className="grid grid-cols-3 gap-1.5">
            {METODOS.map(({ m, icon: I }) => (
              <button key={m} type="button" onClick={() => setMetodo(m)} className={clsx('flex flex-col items-center gap-1 rounded-xl border p-2.5 text-sm font-medium', metodo === m ? 'border-brand bg-brand text-white' : 'border-line')}>
                <I className="h-5 w-5" /> {METODO_LABEL[m]}
              </button>
            ))}
          </div>
          {metodo === 'EFECTIVO' && (
            <div className="mt-2 space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {sugeridos.map((v) => (
                  <button key={v} type="button" className={clsx('chip h-9 px-3 text-sm', recibidoC === v ? 'bg-ink text-surface' : 'bg-surface-sunken')} onClick={() => setRecibido(String(v / 100))}>{v === total ? 'Exacto' : money(v)}</button>
                ))}
              </div>
              <Input label="Recibido" inputMode="decimal" value={recibido} onChange={(e) => setRecibido(e.target.value)} placeholder={String(total / 100)} />
              <p className={clsx('text-sm font-semibold', cambio < 0 ? 'text-danger' : 'text-ok')}>{cambio < 0 ? `Faltan ${money(-cambio)}` : `Cambio: ${money(cambio)}`}</p>
            </div>
          )}
        </div>

        <div className="space-y-0.5 rounded-xl bg-surface-sunken p-3 text-sm">
          <div className="flex justify-between"><span>Subtotal</span><span>{money(subtotal)}</span></div>
          {propina > 0 && <div className="flex justify-between"><span>Propina ({nombreBarbero(propinaBarbero || cita?.barberoId)})</span><span>{money(propina)}</span></div>}
          <div className="flex justify-between text-base font-bold"><span>Total</span><span>{money(total)}</span></div>
        </div>
      </div>
    </Modal>
  );
}
