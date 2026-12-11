import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Ban, CalendarClock, Check, ChevronLeft, ChevronRight, Clock, MessageCircle, Play, Plus, Receipt, Scissors, Trash2, UserX, X, CalendarPlus, Lock } from 'lucide-react';
import { Button, EmptyState, ErrorState, Modal, PageLoader, toast, confirm } from '@/ui';
import { bapi } from './api';
import { useEstadoCita } from './hooks';
import { NuevaCitaModal, ReagendarModal } from './NuevaCitaModal';
import { BloqueoModal } from './BloqueoModal';
import { CobroModal } from './CobroModal';
import { ESTADO, type AgendaDia, type Bloqueo, type Cita } from './types';
import { addDays, diaTexto, dur, hora, minsEntre, money, telefono } from './util';

type Item = { tipo: 'cita'; c: Cita } | { tipo: 'bloqueo'; b: Bloqueo };

export function AgendaPage() {
  const qc = useQueryClient();
  const [dia, setDia] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['barberia', 'agenda', dia],
    queryFn: () => bapi.get<AgendaDia>('/agenda', { dia }),
    refetchInterval: 8000,
  });
  const [sel, setSel] = useState<Cita | null>(null);
  const [nueva, setNueva] = useState<{ barberoId?: string } | null>(null);
  const [bloqueo, setBloqueo] = useState(false);
  const [cobrar, setCobrar] = useState<Cita | null>(null);
  const [verCanceladas, setVerCanceladas] = useState(false);
  const estado = useEstadoCita();

  const data = q.data;
  const hoy = data?.hoy;
  const actual = dia ?? hoy;
  const ahora = new Date();

  const porBarbero = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const b of data?.barberos ?? []) {
      const items: Item[] = [
        ...data!.citas.filter((c) => c.barberoId === b.id && (verCanceladas || !['CANCELADA'].includes(c.estado))).map((c) => ({ tipo: 'cita' as const, c })),
        ...b.bloqueos.map((x) => ({ tipo: 'bloqueo' as const, b: x })),
      ].sort((x, y) => new Date(x.tipo === 'cita' ? x.c.inicio : x.b.inicio).getTime() - new Date(y.tipo === 'cita' ? y.c.inicio : y.b.inicio).getTime());
      m.set(b.id, items);
    }
    return m;
  }, [data, verCanceladas]);

  if (q.isLoading) return <PageLoader />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!data) return null;

  const esHoy = actual === hoy;
  const activas = data.citas.filter((c) => !['CANCELADA', 'NO_SE_PRESENTO'].includes(c.estado));
  const cobradoHoy = data.citas.filter((c) => c.cobroId).reduce((s, c) => s + c.totalCents, 0);

  const cambiar = (c: Cita, e: Cita['estado'], msg: string) =>
    estado.mutate({ id: c.id, estado: e }, {
      onSuccess: (u) => {
        toast.success(msg);
        setSel(null);
        if (e === 'COMPLETADA' && !u.cobroId) setCobrar(u);
      },
    });

  return (
    <div className="space-y-3">
      {/* Encabezado con día */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-xl border border-line bg-surface-raised">
          <button className="grid h-10 w-10 place-items-center text-ink-soft" onClick={() => setDia(addDays(actual!, -1))} aria-label="Día anterior"><ChevronLeft className="h-5 w-5" /></button>
          <button className="h-10 min-w-[7.5rem] px-2 text-sm font-semibold" onClick={() => setDia(null)}>{diaTexto(actual!, hoy)}</button>
          <button className="grid h-10 w-10 place-items-center text-ink-soft" onClick={() => setDia(addDays(actual!, 1))} aria-label="Día siguiente"><ChevronRight className="h-5 w-5" /></button>
        </div>
        <input type="date" className="input h-10 w-auto" value={actual} onChange={(e) => e.target.value && setDia(e.target.value)} aria-label="Elegir día" />
        <div className="ml-auto flex gap-2">
          <Button variant="outline" icon={<Lock className="h-4 w-4" />} onClick={() => setBloqueo(true)}>Bloquear</Button>
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setNueva({})} className="hidden sm:inline-flex">Nueva cita</Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Stat label="Citas" value={String(activas.length)} />
        <Stat label="Por atender" value={String(activas.filter((c) => ['PENDIENTE', 'CONFIRMADA'].includes(c.estado)).length)} />
        <Stat label="Cobrado" value={money(cobradoHoy)} />
      </div>

      {/* Ahora: quién está atendiendo y quién sigue */}
      {esHoy && (
        <section className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {data.barberos.map((b) => {
            const suyas = data.citas.filter((c) => c.barberoId === b.id);
            const atiende = suyas.find((c) => c.estado === 'EN_CURSO');
            const sigue = suyas.filter((c) => ['PENDIENTE', 'CONFIRMADA'].includes(c.estado) && new Date(c.fin) > ahora).sort((x, y) => x.inicio.localeCompare(y.inicio))[0];
            const trabaja = b.tramos.length > 0;
            return (
              <div key={b.id} className="card overflow-hidden">
                <div className="flex items-center gap-2 px-3 py-2" style={{ background: `${b.color}18` }}>
                  <span className="h-3 w-3 rounded-full" style={{ background: b.color }} />
                  <p className="font-bold">{b.nombre}</p>
                  <span className="ml-auto text-xs text-ink-mute">{trabaja ? `${hora(b.tramos[0].inicio)} – ${hora(b.tramos[b.tramos.length - 1].fin)}` : 'Descansa hoy'}</span>
                </div>
                <div className="space-y-2 p-3">
                  {atiende ? (
                    <div className="flex items-center gap-2">
                      <span className="chip h-6 bg-warn/15 px-2 text-warn"><Scissors className="h-3.5 w-3.5" /> Atendiendo</span>
                      <button className="min-w-0 flex-1 truncate text-left text-sm font-semibold" onClick={() => setSel(atiende)}>{atiende.cliente?.nombre ?? 'Cliente'}</button>
                      <span className="text-xs text-ink-mute">{Math.max(0, minsEntre(atiende.llegadaAt ?? atiende.inicio, ahora))} min</span>
                      <Button size="sm" variant="success" icon={<Check className="h-4 w-4" />} onClick={() => cambiar(atiende, 'COMPLETADA', 'Servicio terminado')}>Terminar</Button>
                    </div>
                  ) : (
                    <p className="text-sm text-ink-mute">{trabaja ? 'Libre ahorita' : '—'}</p>
                  )}
                  {sigue && (
                    <div className="flex items-center gap-2">
                      <span className="chip h-6 bg-surface-sunken px-2 text-ink-soft"><Clock className="h-3.5 w-3.5" /> Sigue</span>
                      <button className="min-w-0 flex-1 truncate text-left text-sm" onClick={() => setSel(sigue)}>
                        <b>{hora(sigue.inicio)}</b> · {sigue.cliente?.nombre ?? 'Cliente'}
                      </button>
                      <Button size="sm" variant="outline" icon={<Play className="h-4 w-4" />} onClick={() => cambiar(sigue, 'EN_CURSO', `${sigue.cliente?.nombre ?? 'El cliente'} ya está en la silla`)}>Llegó</Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Carriles por barbero */}
      <div className="flex items-center justify-between">
        <h2 className="font-bold">Agenda · {diaTexto(actual!, hoy)}</h2>
        <button className="text-xs text-ink-mute underline" onClick={() => setVerCanceladas((v) => !v)}>{verCanceladas ? 'Ocultar canceladas' : 'Ver canceladas'}</button>
      </div>
      <div className="-mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-2 scroll-thin sm:mx-0 sm:grid sm:overflow-visible sm:px-0" style={{ gridTemplateColumns: `repeat(${data.barberos.length}, minmax(0, 1fr))` }}>
        {data.barberos.map((b) => {
          const items = porBarbero.get(b.id) ?? [];
          return (
            <section key={b.id} className="w-[84vw] max-w-[380px] shrink-0 snap-start sm:w-auto sm:max-w-none">
              <div className="sticky top-14 z-10 mb-2 flex items-center gap-2 rounded-xl px-3 py-2 text-white" style={{ background: b.color }}>
                <p className="font-bold">{b.nombre}</p>
                <span className="text-xs opacity-80">{items.filter((x) => x.tipo === 'cita' && !['CANCELADA', 'NO_SE_PRESENTO'].includes(x.c.estado)).length} citas</span>
                <button className="ml-auto grid h-7 w-7 place-items-center rounded-full bg-white/20" onClick={() => setNueva({ barberoId: b.id })} aria-label={`Nueva cita con ${b.nombre}`}><Plus className="h-4 w-4" /></button>
              </div>
              {b.tramos.length === 0 && <p className="rounded-xl border border-dashed border-line p-4 text-center text-sm text-ink-mute">Descansa este día</p>}
              <div className="space-y-2">
                {items.length === 0 && b.tramos.length > 0 && <p className="rounded-xl border border-dashed border-line p-4 text-center text-sm text-ink-mute">Sin citas · todo libre</p>}
                {items.map((it) =>
                  it.tipo === 'bloqueo' ? (
                    <BloqueoCard key={it.b.id} b={it.b} onDelete={async () => {
                      if (!(await confirm({ title: '¿Quitar este bloqueo?', confirmText: 'Quitar' }))) return;
                      await bapi.del(`/bloqueos/${it.b.id}`).then(() => qc.invalidateQueries({ queryKey: ['barberia', 'agenda'] }), (e) => toast.fromError(e));
                    }} />
                  ) : (
                    <CitaCard key={it.c.id} c={it.c} pasada={new Date(it.c.fin) < ahora} onClick={() => setSel(it.c)} />
                  ),
                )}
              </div>
            </section>
          );
        })}
      </div>
      {data.barberos.length === 0 && <EmptyState title="No hay barberos activos" description="Agrégalos en Ajustes." />}

      {/* Botón flotante (celular) */}
      <button onClick={() => setNueva({})} className="fixed bottom-[calc(76px+env(safe-area-inset-bottom))] right-4 z-30 grid h-14 w-14 place-items-center rounded-full bg-brand text-white shadow-lift sm:hidden" aria-label="Nueva cita">
        <CalendarPlus className="h-6 w-6" />
      </button>

      {sel && <CitaSheet c={sel} barbero={data.barberos.find((b) => b.id === sel.barberoId)?.nombre ?? ''} onClose={() => setSel(null)} onEstado={cambiar} onCobrar={() => { setCobrar(sel); setSel(null); }} />}
      {nueva && <NuevaCitaModal dia={actual!} barberoId={nueva.barberoId} onClose={() => setNueva(null)} onCreated={() => { setNueva(null); void qc.invalidateQueries({ queryKey: ['barberia', 'agenda'] }); }} />}
      {bloqueo && <BloqueoModal dia={actual!} barberos={data.barberos} onClose={() => setBloqueo(false)} onDone={() => { setBloqueo(false); void qc.invalidateQueries({ queryKey: ['barberia', 'agenda'] }); }} />}
      {cobrar && <CobroModal cita={cobrar} onClose={() => setCobrar(null)} onDone={() => { setCobrar(null); void qc.invalidateQueries({ queryKey: ['barberia'] }); }} />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card px-3 py-2">
      <p className="text-[11px] font-medium uppercase tracking-wide text-ink-mute">{label}</p>
      <p className="text-lg font-bold">{value}</p>
    </div>
  );
}

function CitaCard({ c, pasada, onClick }: { c: Cita; pasada: boolean; onClick: () => void }) {
  const e = ESTADO[c.estado];
  const servicios = c.servicios.filter((s) => !s.esExtra).map((s) => s.nombre).join(' + ');
  const extras = c.servicios.filter((s) => s.esExtra).map((s) => s.nombre);
  return (
    <button onClick={onClick} className={clsx('card block w-full p-3 text-left transition active:scale-[0.99]', pasada && c.estado !== 'EN_CURSO' && 'opacity-60', c.estado === 'EN_CURSO' && 'ring-2 ring-warn')}>
      <div className="flex items-center gap-2">
        <span className="font-mono text-sm font-bold">{hora(c.inicio)}</span>
        <span className="text-xs text-ink-mute">{dur(c.duracionMin)}</span>
        <span className={clsx('chip ml-auto h-6 px-2 text-[11px]', e.cls)}>{e.label}</span>
      </div>
      <p className="mt-1 truncate font-semibold">{c.cliente?.nombre ?? 'Cliente'}</p>
      <p className="truncate text-sm text-ink-soft">{servicios}{extras.length ? ` · +${extras.join(', ')}` : ''}</p>
      <div className="mt-1 flex items-center gap-2 text-xs text-ink-mute">
        {c.origen === 'WHATSAPP' && <span className="inline-flex items-center gap-1"><MessageCircle className="h-3 w-3" /> WhatsApp</span>}
        {c.origen === 'SIN_CITA' && <span>Sin cita</span>}
        {c.cobroId && <span className="inline-flex items-center gap-1 text-ok"><Receipt className="h-3 w-3" /> Cobrada</span>}
        <span className="ml-auto font-semibold text-ink">{money(c.totalCents)}</span>
      </div>
    </button>
  );
}

function BloqueoCard({ b, onDelete }: { b: Bloqueo; onDelete: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-dashed border-line bg-surface-sunken/60 p-3 text-sm text-ink-soft">
      <Ban className="h-4 w-4" />
      <span className="font-mono font-semibold">{hora(b.inicio)}–{hora(b.fin)}</span>
      <span className="truncate">{b.motivo || 'Bloqueado'}</span>
      <button onClick={onDelete} className="ml-auto grid h-8 w-8 place-items-center rounded-full hover:bg-surface-raised" aria-label="Quitar bloqueo"><Trash2 className="h-4 w-4" /></button>
    </div>
  );
}

function CitaSheet({ c, barbero, onClose, onEstado, onCobrar }: { c: Cita; barbero: string; onClose: () => void; onEstado: (c: Cita, e: Cita['estado'], msg: string) => void; onCobrar: () => void }) {
  const [reagendar, setReagendar] = useState(false);
  const qc = useQueryClient();
  const e = ESTADO[c.estado];
  const wa = c.cliente ? `https://wa.me/${c.cliente.telefono.replace(/\D/g, '')}` : null;
  const activa = ['PENDIENTE', 'CONFIRMADA'].includes(c.estado);
  return (
    <Modal open onClose={onClose} title={<span className="flex items-center gap-2">{c.cliente?.nombre ?? 'Cliente'} <span className={clsx('chip h-6 px-2 text-xs', e.cls)}>{e.label}</span></span>} size="sm">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 text-sm">
          <Info label="Hora">{hora(c.inicio)} – {hora(c.fin)}</Info>
          <Info label="Barbero">{barbero}</Info>
          <Info label="Teléfono">{c.cliente ? telefono(c.cliente.telefono) : '—'}</Info>
          <Info label="Folio">{c.folio}</Info>
        </div>
        <div className="rounded-xl bg-surface-sunken p-3 text-sm">
          {c.servicios.map((s, i) => (
            <div key={i} className="flex justify-between"><span>{s.esExtra ? '+ ' : ''}{s.nombre} <span className="text-ink-mute">· {dur(s.duracionMin)}</span></span><span>{money(s.precioCents)}</span></div>
          ))}
          <div className="mt-1 flex justify-between border-t border-line pt-1 font-bold"><span>Total</span><span>{money(c.totalCents)}</span></div>
        </div>
        {c.notas && <p className="text-sm text-ink-soft">📝 {c.notas}</p>}
        <div className="grid grid-cols-2 gap-2">
          {c.estado === 'PENDIENTE' && <Button variant="outline" icon={<Check className="h-4 w-4" />} onClick={() => onEstado(c, 'CONFIRMADA', 'Cita confirmada')}>Confirmar</Button>}
          {activa && <Button variant="primary" icon={<Play className="h-4 w-4" />} onClick={() => onEstado(c, 'EN_CURSO', 'Ya está en la silla')}>Llegó</Button>}
          {c.estado === 'EN_CURSO' && <Button variant="success" icon={<Check className="h-4 w-4" />} onClick={() => onEstado(c, 'COMPLETADA', 'Servicio terminado')} className="col-span-2" size="lg">Terminar servicio</Button>}
          {['EN_CURSO', 'COMPLETADA'].includes(c.estado) && !c.cobroId && <Button variant="success" icon={<Receipt className="h-4 w-4" />} onClick={onCobrar} className="col-span-2" size="lg">Cobrar {money(c.totalCents)}</Button>}
          {activa && <Button variant="outline" icon={<CalendarClock className="h-4 w-4" />} onClick={() => setReagendar(true)}>Reagendar</Button>}
          {activa && <Button variant="outline" icon={<UserX className="h-4 w-4" />} onClick={() => onEstado(c, 'NO_SE_PRESENTO', 'Marcada como no se presentó')}>No vino</Button>}
          {activa && (
            <Button variant="ghost" className="text-danger" icon={<X className="h-4 w-4" />} onClick={async () => {
              if (await confirm({ title: '¿Cancelar la cita?', description: 'El horario queda libre para alguien más.', confirmText: 'Cancelar cita', danger: true })) onEstado(c, 'CANCELADA', 'Cita cancelada');
            }}>Cancelar</Button>
          )}
          {['CANCELADA', 'NO_SE_PRESENTO'].includes(c.estado) && <Button variant="outline" onClick={() => onEstado(c, 'PENDIENTE', 'Cita reactivada')} className="col-span-2">Reactivar cita</Button>}
          {wa && <a href={wa} target="_blank" rel="noreferrer" className="col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line text-sm font-medium hover:bg-surface-sunken"><MessageCircle className="h-4 w-4" /> Escribirle por WhatsApp</a>}
        </div>
      </div>
      {reagendar && <ReagendarModal cita={c} onClose={() => setReagendar(false)} onDone={() => { setReagendar(false); onClose(); void qc.invalidateQueries({ queryKey: ['barberia', 'agenda'] }); }} />}
    </Modal>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-ink-mute">{label}</p>
      <p className="font-medium">{children}</p>
    </div>
  );
}
