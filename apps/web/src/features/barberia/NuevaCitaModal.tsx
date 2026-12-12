import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Footprints, MessageCircle, Search } from 'lucide-react';
import { Button, Input, Modal, Toggle, toast } from '@/ui';
import { bapi } from './api';
import { useConfig } from './hooks';
import type { Cita } from './types';
import { addDays, diaKey, diaTexto, dur, hora, money, telefono } from './util';

interface Slot { inicio: string; barberoId: string }

/** Selector de día + horarios realmente disponibles para la duración elegida. */
function Horarios({ dia, setDia, barbero, servicioIds, value, onChange, excluir }: { dia: string; setDia: (d: string) => void; barbero: string; servicioIds: string[]; value: Slot | null; onChange: (s: Slot) => void; excluir?: string }) {
  const cfg = useConfig();
  const nombre = (id: string) => cfg.data?.barberos.find((b) => b.id === id)?.nombre ?? '';
  const q = useQuery({
    queryKey: ['barberia', 'disp', dia, barbero, servicioIds.join(','), excluir],
    queryFn: () => bapi.get<Slot[]>('/disponibilidad', { dia, barbero, servicios: servicioIds.join(','), excluir }),
    enabled: servicioIds.length > 0,
  });
  const hoy = diaKey();
  const dias = Array.from({ length: 8 }, (_, i) => addDays(hoy, i));
  return (
    <div className="space-y-2">
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 scroll-thin">
        {dias.map((d) => (
          <button key={d} type="button" onClick={() => setDia(d)} className={clsx('chip h-9 shrink-0 px-3 text-sm', d === dia ? 'bg-brand text-white' : 'bg-surface-sunken text-ink-soft')}>
            {diaTexto(d, hoy).replace(/ de \w+$/, '')}
          </button>
        ))}
        <input type="date" className="input h-9 w-36 shrink-0" value={dia} onChange={(e) => e.target.value && setDia(e.target.value)} aria-label="Otra fecha" />
      </div>
      {!servicioIds.length ? (
        <p className="text-sm text-ink-mute">Elige primero el servicio para ver horarios.</p>
      ) : q.isLoading ? (
        <p className="text-sm text-ink-mute">Buscando horarios…</p>
      ) : !q.data?.length ? (
        <p className="rounded-xl bg-surface-sunken p-3 text-sm text-ink-soft">No hay horarios libres ese día para {barbero === 'ANY' ? 'ningún barbero' : nombre(barbero)}.</p>
      ) : (
        <div className="grid max-h-56 grid-cols-3 gap-1.5 overflow-y-auto sm:grid-cols-4">
          {q.data.map((s) => (
            <button
              key={s.inicio + s.barberoId}
              type="button"
              onClick={() => onChange(s)}
              className={clsx('rounded-xl border px-2 py-2 text-center text-sm', value?.inicio === s.inicio ? 'border-brand bg-brand text-white' : 'border-line bg-surface-raised hover:bg-surface-sunken')}
            >
              <span className="block font-semibold">{hora(s.inicio)}</span>
              {barbero === 'ANY' && <span className="block text-[11px] opacity-80">{nombre(s.barberoId)}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function NuevaCitaModal({ dia: diaInicial, barberoId, onClose, onCreated }: { dia: string; barberoId?: string; onClose: () => void; onCreated: (c: Cita) => void }) {
  const cfg = useConfig();
  const [tel, setTel] = useState('');
  const [nombre, setNombre] = useState('');
  const [sv, setSv] = useState<string[]>([]);
  const [ex, setEx] = useState<string[]>([]);
  const [barbero, setBarbero] = useState(barberoId ?? 'ANY');
  const [ahora, setAhora] = useState(false);
  const [dia, setDia] = useState(diaInicial < diaKey() ? diaKey() : diaInicial);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [avisar, setAvisar] = useState(true);
  const [notas, setNotas] = useState('');
  const [busy, setBusy] = useState(false);

  const buscar = useQuery({
    queryKey: ['barberia', 'clientes', tel.length >= 3 ? tel : nombre],
    queryFn: () => bapi.get<{ id: string; nombre: string | null; telefono: string }[]>('/clientes', { q: tel.length >= 3 ? tel : nombre }),
    enabled: (tel.replace(/\D/g, '').length >= 3 || nombre.length >= 2) && !nombre.includes(' ') ,
  });
  useEffect(() => setSlot(null), [dia, barbero, sv.join(), ex.join()]);

  const items = useMemo(() => [...(cfg.data?.servicios ?? []), ...(cfg.data?.extras ?? [])].filter((x) => [...sv, ...ex].includes(x.id)), [cfg.data, sv, ex]);
  const total = items.reduce((s, x) => s + x.precioCents, 0);
  const minutos = items.reduce((s, x) => s + x.duracionMin, 0);
  const telOk = tel.replace(/\D/g, '').length >= 10;
  const listo = telOk && nombre.trim() && sv.length > 0 && (ahora ? barbero !== 'ANY' || true : !!slot);

  const guardar = async () => {
    setBusy(true);
    try {
      const c = await bapi.post<Cita>('/citas', {
        telefono: tel.replace(/\D/g, '').length === 10 ? `52${tel.replace(/\D/g, '')}` : tel.replace(/\D/g, ''),
        nombre: nombre.trim(),
        servicioIds: [...sv, ...ex],
        barbero: ahora ? barbero : slot!.barberoId,
        ...(ahora ? { ahora: true } : { inicio: slot!.inicio }),
        notas: notas.trim() || undefined,
        notificar: !ahora && avisar,
      });
      toast.success(ahora ? 'Cliente en la silla' : 'Cita agendada', `${c.folio} · ${hora(c.inicio)}`);
      onCreated(c);
    } catch (e) {
      toast.fromError(e);
    } finally {
      setBusy(false);
    }
  };

  const chip = (on: boolean) => clsx('chip h-auto min-h-9 px-3 py-1.5 text-left text-sm', on ? 'bg-brand text-white' : 'bg-surface-sunken text-ink');
  const sugerencias = (buscar.data ?? []).filter((c) => c.telefono.slice(-10) !== tel.replace(/\D/g, '').slice(-10) || c.nombre !== nombre);

  return (
    <Modal
      open
      onClose={onClose}
      title="Nueva cita"
      size="md"
      footer={
        <div className="flex w-full items-center gap-3">
          <div className="text-sm">
            <p className="font-bold">{money(total)}</p>
            <p className="text-ink-mute">{minutos ? dur(minutos) : '—'}</p>
          </div>
          <Button className="ml-auto" size="lg" loading={busy} disabled={!listo} onClick={guardar}>{ahora ? 'Pasar a la silla' : 'Agendar'}</Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-2">
          <Input label="WhatsApp del cliente" inputMode="tel" placeholder="55 1234 5678" value={tel} onChange={(e) => setTel(e.target.value)} />
          <Input label="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Juan Pérez" />
        </div>
        {sugerencias.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <Search className="h-4 w-4 text-ink-mute" />
            {sugerencias.slice(0, 5).map((c) => (
              <button key={c.id} type="button" className="chip h-7 bg-info/10 px-2 text-xs text-info" onClick={() => { setTel(telefono(c.telefono)); setNombre(c.nombre ?? ''); }}>
                {c.nombre ?? 'Sin nombre'} · {telefono(c.telefono)}
              </button>
            ))}
          </div>
        )}

        <div>
          <p className="label mb-1.5">Servicio</p>
          <div className="flex flex-wrap gap-1.5">
            {cfg.data?.servicios.filter((s) => s.activo).map((s) => (
              <button key={s.id} type="button" className={chip(sv.includes(s.id))} onClick={() => setSv((v) => (v.includes(s.id) ? v.filter((x) => x !== s.id) : [...v, s.id]))}>
                {s.nombre} <span className="opacity-70">· {money(s.precioCents)}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="label mb-1.5">Extras <span className="font-normal text-ink-mute">(opcional)</span></p>
          <div className="flex flex-wrap gap-1.5">
            {cfg.data?.extras.filter((s) => s.activo).map((s) => (
              <button key={s.id} type="button" className={chip(ex.includes(s.id))} onClick={() => setEx((v) => (v.includes(s.id) ? v.filter((x) => x !== s.id) : [...v, s.id]))}>
                + {s.nombre} <span className="opacity-70">· {money(s.precioCents)}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="label mb-1.5">Barbero</p>
          <div className="flex flex-wrap gap-1.5">
            {!ahora && <button type="button" className={chip(barbero === 'ANY')} onClick={() => setBarbero('ANY')}>El que esté libre</button>}
            {cfg.data?.barberos.filter((b) => b.activo).map((b) => (
              <button key={b.id} type="button" className={chip(barbero === b.id)} onClick={() => setBarbero(b.id)}>
                <span className="mr-1 inline-block h-2.5 w-2.5 rounded-full" style={{ background: b.color }} /> {b.nombre}
              </button>
            ))}
          </div>
        </div>

        <div className="flex gap-2">
          <button type="button" onClick={() => setAhora(false)} className={clsx('flex-1 rounded-xl border p-2.5 text-sm font-semibold', !ahora ? 'border-brand bg-brand-50 text-brand' : 'border-line')}>Agendar horario</button>
          <button type="button" onClick={() => { setAhora(true); if (barbero === 'ANY' && cfg.data?.barberos[0]) setBarbero(cfg.data.barberos[0].id); }} className={clsx('flex flex-1 items-center justify-center gap-1.5 rounded-xl border p-2.5 text-sm font-semibold', ahora ? 'border-brand bg-brand-50 text-brand' : 'border-line')}>
            <Footprints className="h-4 w-4" /> Llegó sin cita
          </button>
        </div>
        {!ahora && <Horarios dia={dia} setDia={setDia} barbero={barbero} servicioIds={[...sv, ...ex]} value={slot} onChange={setSlot} />}
        {!ahora && (
          <Toggle checked={avisar} onChange={setAvisar} label={<span className="inline-flex items-center gap-1.5"><MessageCircle className="h-4 w-4" /> Avisarle por WhatsApp</span>} description="Le llega la confirmación con fecha, hora y folio." />
        )}
        <Input label="Notas (opcional)" value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Ej. trae foto del corte" />
      </div>
    </Modal>
  );
}

export function ReagendarModal({ cita, onClose, onDone }: { cita: Cita; onClose: () => void; onDone: () => void }) {
  const cfg = useConfig();
  const [barbero, setBarbero] = useState(cita.barberoId);
  const [dia, setDia] = useState(diaKey(new Date(cita.inicio)) < diaKey() ? diaKey() : diaKey(new Date(cita.inicio)));
  const [slot, setSlot] = useState<Slot | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = cita.servicios.map((s) => s.id).filter(Boolean) as string[];
  const go = async () => {
    setBusy(true);
    try {
      await bapi.post(`/citas/${cita.id}/reagendar`, { inicio: slot!.inicio, barbero: slot!.barberoId });
      toast.success('Cita reagendada', `${diaTexto(diaKey(new Date(slot!.inicio)))} · ${hora(slot!.inicio)}`);
      onDone();
    } catch (e) {
      toast.fromError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={`Reagendar · ${cita.cliente?.nombre ?? ''}`} footer={<Button block size="lg" disabled={!slot} loading={busy} onClick={go}>Guardar nuevo horario</Button>}>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={clsx('chip h-9 px-3 text-sm', barbero === 'ANY' ? 'bg-brand text-white' : 'bg-surface-sunken')} onClick={() => setBarbero('ANY')}>Cualquiera</button>
          {cfg.data?.barberos.filter((b) => b.activo).map((b) => (
            <button key={b.id} type="button" className={clsx('chip h-9 px-3 text-sm', barbero === b.id ? 'bg-brand text-white' : 'bg-surface-sunken')} onClick={() => { setBarbero(b.id); setSlot(null); }}>{b.nombre}</button>
          ))}
        </div>
        <Horarios dia={dia} setDia={(d) => { setDia(d); setSlot(null); }} barbero={barbero} servicioIds={ids} value={slot} onChange={setSlot} excluir={cita.id} />
      </div>
    </Modal>
  );
}
