import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowDownCircle, ArrowUpCircle, FileText, Lock, Receipt, ShoppingBag, Unlock } from 'lucide-react';
import { Button, EmptyState, ErrorState, Input, Modal, PageLoader, toast } from '@/ui';
import { fmtDateTime } from '@/lib/format';
import { bapi } from './api';
import { CobroModal } from './CobroModal';
import { METODO_LABEL, type Caja, type Cita, type Metodo, type ResumenCaja } from './types';
import { aCentavos, hora, money } from './util';

interface CajaResp { abierta: Caja | null; resumen: ResumenCaja | null; porCobrar: Cita[] }

export function CajaPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['barberia', 'caja'], queryFn: () => bapi.get<CajaResp>('/caja'), refetchInterval: 10_000 });
  const [cobrar, setCobrar] = useState<Cita | 'venta' | null>(null);
  const [mov, setMov] = useState<'ENTRADA' | 'SALIDA' | null>(null);
  const [corte, setCorte] = useState<'X' | 'Z' | null>(null);
  const [fondo, setFondo] = useState('500');
  const refresh = () => qc.invalidateQueries({ queryKey: ['barberia'] });

  if (q.isLoading) return <PageLoader />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { abierta, resumen, porCobrar } = q.data!;

  if (!abierta) {
    return (
      <div className="mx-auto max-w-sm space-y-4 pt-6">
        <EmptyState icon={<Unlock className="h-8 w-8" />} title="La caja está cerrada" description="Ábrela con el fondo inicial para empezar a cobrar." />
        <Input label="Fondo inicial (efectivo)" inputMode="decimal" value={fondo} onChange={(e) => setFondo(e.target.value)} />
        <Button block size="lg" onClick={() => bapi.post('/caja/abrir', { fondoCents: aCentavos(fondo) }).then(() => { toast.success('Caja abierta'); void refresh(); }, (e) => toast.fromError(e))}>Abrir caja</Button>
        <CortesPrevios />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h1 className="text-xl font-bold">Caja</h1>
          <p className="text-xs text-ink-mute">{abierta.folio} · abierta {fmtDateTime(abierta.abiertaAt)} por {abierta.abiertaPorNombre ?? abierta.abiertaPor}</p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" icon={<ShoppingBag className="h-4 w-4" />} onClick={() => setCobrar('venta')}>Venta sin cita</Button>
        </div>
      </div>

      {resumen && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Kpi label="Vendido" value={money(resumen.ventasCents)} hint={`${resumen.cobros} cobros`} />
          <Kpi label="Propinas" value={money(resumen.propinasCents)} />
          <Kpi label="Efectivo esperado" value={money(resumen.esperadoEfectivoCents)} hint={`Fondo ${money(abierta.fondoCents)}`} />
          <Kpi label="Tarjeta + transf." value={money(resumen.porMetodo.TARJETA.totalCents + resumen.porMetodo.TRANSFERENCIA.totalCents)} />
        </div>
      )}

      <section>
        <h2 className="mb-2 font-bold">Por cobrar <span className="text-ink-mute">({porCobrar.length})</span></h2>
        {porCobrar.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line p-4 text-center text-sm text-ink-mute">Nada pendiente. Cuando un barbero termine un servicio aparece aquí.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {porCobrar.map((c) => (
              <button key={c.id} onClick={() => setCobrar(c)} className="card flex items-center gap-3 p-3 text-left active:scale-[0.99]">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ok/15 text-ok"><Receipt className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{c.cliente?.nombre ?? 'Cliente'}</span>
                  <span className="block truncate text-sm text-ink-soft">{c.servicios.map((s) => s.nombre).join(', ')} · {hora(c.inicio)}</span>
                </span>
                <span className="text-right">
                  <span className="block font-bold">{money(c.totalCents)}</span>
                  <span className="text-xs font-semibold text-ok">Cobrar ›</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="grid gap-2 sm:grid-cols-2">
        <Button variant="outline" size="lg" icon={<ArrowDownCircle className="h-5 w-5 text-ok" />} onClick={() => setMov('ENTRADA')}>Entrada de efectivo</Button>
        <Button variant="outline" size="lg" icon={<ArrowUpCircle className="h-5 w-5 text-danger" />} onClick={() => setMov('SALIDA')}>Salida de efectivo</Button>
        <Button variant="secondary" size="lg" icon={<FileText className="h-5 w-5" />} onClick={() => setCorte('X')}>Corte X</Button>
        <Button variant="primary" size="lg" icon={<Lock className="h-5 w-5" />} onClick={() => setCorte('Z')}>Corte Z (cerrar caja)</Button>
      </section>

      {resumen && resumen.movimientos.length > 0 && (
        <section className="card p-3 text-sm">
          <p className="mb-1 font-semibold">Movimientos</p>
          {resumen.movimientos.map((m) => (
            <div key={m.id} className="flex justify-between py-0.5"><span>{m.tipo === 'ENTRADA' ? '↓' : '↑'} {m.motivo}</span><span className={m.tipo === 'ENTRADA' ? 'text-ok' : 'text-danger'}>{m.tipo === 'ENTRADA' ? '+' : '−'}{money(m.montoCents)}</span></div>
          ))}
        </section>
      )}

      <CortesPrevios />

      {cobrar && <CobroModal cita={cobrar === 'venta' ? null : cobrar} onClose={() => setCobrar(null)} onDone={() => { setCobrar(null); void refresh(); }} />}
      {mov && <MovimientoModal tipo={mov} cajaId={abierta.id} onClose={() => setMov(null)} onDone={() => { setMov(null); void refresh(); }} />}
      {corte && <CorteModal tipo={corte} cajaId={abierta.id} onClose={() => setCorte(null)} onDone={() => { setCorte(null); void refresh(); }} />}
    </div>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card px-3 py-2.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-ink-mute">{label}</p>
      <p className="text-lg font-bold">{value}</p>
      {hint && <p className="text-xs text-ink-mute">{hint}</p>}
    </div>
  );
}

function MovimientoModal({ tipo, cajaId, onClose, onDone }: { tipo: 'ENTRADA' | 'SALIDA'; cajaId: string; onClose: () => void; onDone: () => void }) {
  const [monto, setMonto] = useState('');
  const [motivo, setMotivo] = useState(tipo === 'SALIDA' ? 'Pago de comisiones' : 'Cambio');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={tipo === 'ENTRADA' ? 'Entrada de efectivo' : 'Salida de efectivo'} size="sm" footer={
      <Button block size="lg" loading={busy} disabled={!aCentavos(monto) || motivo.trim().length < 2} onClick={async () => {
        setBusy(true);
        try {
          await bapi.post(`/caja/${cajaId}/movimiento`, { tipo, montoCents: aCentavos(monto), motivo: motivo.trim() });
          toast.success('Movimiento registrado');
          onDone();
        } catch (e) {
          toast.fromError(e);
        } finally {
          setBusy(false);
        }
      }}>Registrar</Button>
    }>
      <div className="space-y-3">
        <Input label="Monto" inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} autoFocus />
        <Input label="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      </div>
    </Modal>
  );
}

function ResumenCorte({ r }: { r: ResumenCaja }) {
  return (
    <div className="space-y-3 text-sm">
      <div className="rounded-xl bg-surface-sunken p-3">
        {(Object.keys(r.porMetodo) as Metodo[]).map((m) => (
          <div key={m} className="flex justify-between"><span>{METODO_LABEL[m]} ({r.porMetodo[m].cobros})</span><span>{money(r.porMetodo[m].totalCents)}</span></div>
        ))}
        <div className="mt-1 flex justify-between border-t border-line pt-1 font-bold"><span>Total cobrado</span><span>{money(r.totalCents)}</span></div>
        <div className="flex justify-between text-ink-soft"><span>Servicios</span><span>{money(r.serviciosCents)}</span></div>
        <div className="flex justify-between text-ink-soft"><span>Productos</span><span>{money(r.productosCents)}</span></div>
        <div className="flex justify-between text-ink-soft"><span>Propinas</span><span>{money(r.propinasCents)}</span></div>
      </div>
      <div className="rounded-xl bg-surface-sunken p-3">
        <div className="flex justify-between"><span>Fondo</span><span>{money(r.caja.fondoCents)}</span></div>
        <div className="flex justify-between"><span>+ Efectivo cobrado</span><span>{money(r.porMetodo.EFECTIVO.totalCents)}</span></div>
        <div className="flex justify-between"><span>+ Entradas</span><span>{money(r.entradasCents)}</span></div>
        <div className="flex justify-between"><span>− Salidas</span><span>{money(r.salidasCents)}</span></div>
        <div className="mt-1 flex justify-between border-t border-line pt-1 font-bold"><span>Efectivo esperado</span><span>{money(r.esperadoEfectivoCents)}</span></div>
      </div>
      <div>
        <p className="mb-1 font-semibold">Por barbero</p>
        <div className="overflow-hidden rounded-xl border border-line">
          <table className="w-full text-sm">
            <thead className="bg-surface-sunken text-left text-xs text-ink-mute">
              <tr><th className="px-2 py-1.5">Barbero</th><th className="px-2 py-1.5 text-right">Serv.</th><th className="px-2 py-1.5 text-right">Comisión</th><th className="px-2 py-1.5 text-right">Propinas</th></tr>
            </thead>
            <tbody>
              {r.comisiones.map((f) => (
                <tr key={f.barberoId} className="border-t border-line"><td className="px-2 py-1.5">{f.barbero}</td><td className="px-2 py-1.5 text-right">{f.servicios}</td><td className="px-2 py-1.5 text-right">{money(f.comisionCents)}</td><td className="px-2 py-1.5 text-right">{money(f.propinasCents)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function CorteModal({ tipo, cajaId, onClose, onDone }: { tipo: 'X' | 'Z'; cajaId: string; onClose: () => void; onDone: () => void }) {
  const q = useQuery({ queryKey: ['barberia', 'corte', cajaId], queryFn: () => bapi.get<ResumenCaja>(`/caja/${cajaId}/corte-x`) });
  const [contado, setContado] = useState('');
  const [busy, setBusy] = useState(false);
  const [cerrado, setCerrado] = useState<ResumenCaja | null>(null);
  const r = cerrado ?? q.data;
  const dif = r && contado ? aCentavos(contado) - r.esperadoEfectivoCents : null;
  return (
    <Modal open onClose={cerrado ? onDone : onClose} title={cerrado ? 'Corte Z · caja cerrada' : tipo === 'X' ? 'Corte X (parcial)' : 'Corte Z · cerrar caja'} size="md" footer={
      tipo === 'Z' && !cerrado ? (
        <Button block size="lg" loading={busy} disabled={!contado} onClick={async () => {
          setBusy(true);
          try {
            setCerrado(await bapi.post<ResumenCaja>(`/caja/${cajaId}/cerrar`, { contadoCents: aCentavos(contado) }));
            toast.success('Caja cerrada');
          } catch (e) {
            toast.fromError(e);
          } finally {
            setBusy(false);
          }
        }}>Cerrar caja</Button>
      ) : <Button block variant="outline" onClick={cerrado ? onDone : onClose}>Listo</Button>
    }>
      {!r ? <PageLoader /> : (
        <div className="space-y-3">
          <ResumenCorte r={r} />
          {tipo === 'Z' && !cerrado && (
            <div>
              <Input label="Efectivo contado en caja" inputMode="decimal" value={contado} onChange={(e) => setContado(e.target.value)} />
              {dif !== null && <p className={clsx('mt-1 text-sm font-semibold', dif === 0 ? 'text-ok' : 'text-danger')}>{dif === 0 ? 'Cuadra exacto ✓' : dif > 0 ? `Sobran ${money(dif)}` : `Faltan ${money(-dif)}`}</p>}
            </div>
          )}
          {cerrado && <p className={clsx('rounded-xl p-3 text-center font-semibold', cerrado.caja.diferenciaCents === 0 ? 'bg-ok/15 text-ok' : 'bg-danger/10 text-danger')}>Diferencia: {money(cerrado.caja.diferenciaCents ?? 0)}</p>}
        </div>
      )}
    </Modal>
  );
}

function CortesPrevios() {
  const q = useQuery({ queryKey: ['barberia', 'cortes'], queryFn: () => bapi.get<Caja[]>('/caja/cortes') });
  const cerradas = (q.data ?? []).filter((c) => c.cerradaAt).slice(0, 7);
  if (!cerradas.length) return null;
  return (
    <section className="card p-3">
      <p className="mb-2 font-semibold">Cortes Z anteriores</p>
      <div className="divide-y divide-line text-sm">
        {cerradas.map((c) => (
          <div key={c.id} className="flex items-center gap-2 py-1.5">
            <span className="font-mono text-xs text-ink-mute">{c.folio}</span>
            <span className="flex-1">{fmtDateTime(c.cerradaAt)}</span>
            <span>{money(c.contadoCents)}</span>
            <span className={clsx('w-20 text-right text-xs font-semibold', c.diferenciaCents === 0 ? 'text-ok' : 'text-danger')}>{c.diferenciaCents === 0 ? 'Cuadró' : money(c.diferenciaCents)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
