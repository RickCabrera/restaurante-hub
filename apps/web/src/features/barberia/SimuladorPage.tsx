// Simulador del WhatsApp de la barbería: mismo pipeline que el webhook de Meta.
// Lo único que falta para producción es conectar el número; todo lo demás es real (crea citas reales).
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { BellRing, Bot, Hand, Inbox, Maximize2, Minimize2, RotateCcw, Send, Smartphone } from 'lucide-react';
import { sounds } from '@/lib/sound';
import { Button, Input, toast } from '@/ui';
import { WaThemeStyle } from '@/features/whatsapp/Bubble';
import { bapi, useBarberia } from './api';
import { ESTADO_BOT, Historial } from './WhatsappPage';
import { Logo } from './BarberiaLayout';
import type { Conversacion, Mensaje } from './types';
import { diaKey, diaTexto, hora } from './util';

interface CitaRes { id: string; folio: string; inicio: string; barbero: string; servicios: string[]; estado: string }
interface SimHist { conversacion: Conversacion | null; mensajes: Mensaje[]; citas: CitaRes[] }

const KEY = 'rh.barberia.sim';
const PRESETS = ['5215500000101', '5215500000102', '5215500000103'];

function load() {
  try {
    return { telefono: PRESETS[0], nombre: 'Cliente de prueba', ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } as { telefono: string; nombre: string };
  } catch {
    return { telefono: PRESETS[0], nombre: 'Cliente de prueba' };
  }
}

export function SimuladorPage() {
  const init = load();
  const qc = useQueryClient();
  const negocio = useBarberia((s) => s.negocio);
  const [tel, setTel] = useState(init.telefono);
  const [nombre, setNombre] = useState(init.nombre);
  const [texto, setTexto] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendiente, setPendiente] = useState<string | null>(null);
  const [desde, setDesde] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const digits = tel.replace(/\D/g, '');
  const valido = /^\d{12,13}$/.test(digits);
  const [params, setParams] = useSearchParams();
  const present = params.get('presentacion') === '1';

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ telefono: tel, nombre }));
    } catch {
      /* nada */
    }
  }, [tel, nombre]);

  const q = useQuery({
    queryKey: ['barberia', 'sim', digits],
    queryFn: () => bapi.get<SimHist>('/whatsapp/simulador/mensajes', { telefono: digits }),
    enabled: valido,
    refetchInterval: 2500,
  });
  const mensajes = (q.data?.mensajes ?? []).filter((m) => !desde || m.createdAt > desde);
  const n = mensajes.length;
  const prevN = useRef(0);
  useEffect(() => {
    if (n > prevN.current && prevN.current > 0 && mensajes[n - 1]?.direccion === 'OUT') sounds.message?.();
    prevN.current = n;
    end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [n, mensajes]);

  const send = async (body: Record<string, unknown>, mostrar: string) => {
    if (!valido) return toast.error('Teléfono inválido', 'Usa 12–13 dígitos con lada de país, ej. 5215512345678');
    setBusy(true);
    setPendiente(mostrar);
    try {
      await bapi.post('/whatsapp/simulador', { telefono: digits, nombre: nombre.trim() || undefined, ...body });
      await q.refetch();
      void qc.invalidateQueries({ queryKey: ['barberia', 'agenda'] });
    } catch (e) {
      toast.fromError(e);
    } finally {
      setBusy(false);
      setPendiente(null);
    }
  };
  const elegir = (kind: 'button' | 'list', id: string, title: string) => void send(kind === 'button' ? { buttonId: id, title } : { listId: id, title }, title);
  const enviarTexto = () => {
    const t = texto.trim();
    if (!t) return;
    setTexto('');
    void send({ text: t }, t);
  };
  const nueva = async () => {
    await bapi.post('/whatsapp/simulador/reiniciar', { telefono: digits }).catch(() => undefined);
    setDesde(new Date().toISOString());
    void send({ text: 'hola' }, 'hola');
  };
  const recordatorio = async (citaId: string, cual: 'recordatorio_cita_dia' | 'recordatorio_cita_2h') => {
    await bapi.post('/whatsapp/simulador/recordatorio', { citaId, cual }).then(() => q.refetch(), (e) => toast.fromError(e));
  };

  const conv = q.data?.conversacion;
  const nombreNeg = negocio?.nombre ?? 'Barbería';

  const telefonoEl = (
    <div className="rounded-[44px] border-[10px] border-ink bg-ink shadow-lift">
      <div className="relative overflow-hidden rounded-[34px]">
        <div className="flex items-center gap-3 bg-[var(--wa-head)] px-3 pb-2.5 pt-5 text-white">
          <Logo negocio={negocio} size={36} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold leading-tight">{nombreNeg}</p>
            <p className="truncate text-xs text-white/80">{busy ? 'escribiendo…' : 'Cuenta de empresa'}</p>
          </div>
        </div>
        <div className={clsx('wa-wall space-y-1.5 overflow-y-auto px-2.5 py-3 scroll-thin', present ? 'h-[calc(100dvh-190px)] max-h-[780px]' : 'h-[min(64dvh,580px)]')}>
          {mensajes.length === 0 && !pendiente && (
            <div className="mx-auto mt-8 max-w-[260px] rounded-xl bg-surface-raised/95 p-4 text-center text-sm text-ink-soft shadow-sm">
              Escribe <b>hola</b> como si fueras un cliente. El asistente agenda la cita solito, a cualquier hora.
            </div>
          )}
          <Historial mensajes={mensajes} comoCliente onChoose={elegir} busy={busy} />
          {pendiente && (
            <div className="flex justify-end">
              <span className="max-w-[80%] rounded-xl bg-[var(--wa-bubble-in)] px-3 py-1.5 text-[15px] opacity-70 shadow-sm">{pendiente}</span>
            </div>
          )}
          {busy && (
            <div className="flex">
              <span className="rounded-xl bg-[var(--wa-bubble-out)] px-3 py-2 shadow-sm">
                <span className="inline-flex gap-1">{[0, 1, 2].map((d) => <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-mute" style={{ animationDelay: `${d * 120}ms` }} />)}</span>
              </span>
            </div>
          )}
          <div ref={end} />
        </div>
        <form className="flex items-center gap-1.5 bg-surface-sunken px-2 py-2" onSubmit={(e) => { e.preventDefault(); enviarTexto(); }}>
          <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Mensaje" aria-label="Mensaje" className="h-10 min-w-0 flex-1 rounded-full bg-surface-raised px-4 text-[15px] focus:outline-none" />
          <button type="submit" disabled={!texto.trim() || busy} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--wa-accent)] text-white disabled:opacity-50" aria-label="Enviar"><Send className="h-5 w-5" /></button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="wa-theme">
      <WaThemeStyle />
      {present && (
        <div className="wa-theme fixed inset-0 z-[60] flex flex-col items-center overflow-y-auto bg-[#0b141a] px-3 py-3">
          <div className="mb-2 flex w-full max-w-[440px] items-center justify-between gap-2 text-white">
            <p className="truncate text-sm font-semibold">Así lo ve tu cliente</p>
            <div className="flex shrink-0 gap-2">
              <button onClick={nueva} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-sm"><RotateCcw className="h-4 w-4" /> Nueva</button>
              <button onClick={() => setParams({}, { replace: true })} className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-sm"><Minimize2 className="h-4 w-4" /> Salir</button>
            </div>
          </div>
          <div className="w-full max-w-[440px]">{telefonoEl}</div>
        </div>
      )}

      <div className="mb-3">
        <h1 className="text-xl font-bold">Simulador de WhatsApp</h1>
        <p className="text-sm text-ink-mute">El mismo asistente que contestará en tu número: crea citas reales en la agenda. Solo falta conectar el número de WhatsApp Business.</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_400px] lg:items-start">
        <div className="mx-auto w-full max-w-[400px] lg:order-2 lg:sticky lg:top-16">
          <button onClick={() => setParams({ presentacion: '1' }, { replace: true })} className="mb-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-surface-raised px-3 py-2 text-sm font-medium">
            <Maximize2 className="h-4 w-4" /> Pantalla completa (para enseñar)
          </button>
          {!present && telefonoEl}
        </div>

        <div className="space-y-3 lg:order-1">
          <div className="card space-y-3 p-4">
            <p className="font-semibold">Cliente de prueba</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="WhatsApp (con lada de país)" value={tel} onChange={(e) => { setTel(e.target.value); setDesde(null); }} inputMode="tel" error={valido ? undefined : 'Ej. 5215512345678'} />
              <Input label="Nombre de perfil" value={nombre} onChange={(e) => setNombre(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <button key={p} onClick={() => { setTel(p); setDesde(null); }} className={clsx('chip h-7 px-3 font-mono', digits === p ? 'bg-ink text-surface' : 'bg-surface-sunken text-ink-soft')}>…{p.slice(-4)}</button>
              ))}
            </div>
          </div>

          <div className="card space-y-3 p-4">
            <p className="font-semibold">Estado</p>
            <span className={clsx('chip h-7 px-3', conv?.modoHumano ? 'bg-warn/15 text-warn' : 'bg-info/15 text-info')}>
              {conv?.modoHumano ? <Hand className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
              {conv ? (conv.modoHumano ? 'Con la recepción (bot en pausa)' : ESTADO_BOT[conv.estado] ?? conv.estado) : 'Sin conversación'}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={nueva} disabled={busy}>Nueva conversación</Button>
              {conv && <Link to={`/barberia/whatsapp/${conv.id}`} className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface-raised px-4 text-sm font-medium"><Inbox className="h-4 w-4" /> Ver en la bandeja</Link>}
            </div>
          </div>

          <div className="card space-y-2 p-4">
            <p className="flex items-center gap-2 font-semibold"><BellRing className="h-4 w-4" /> Recordatorios automáticos</p>
            <p className="text-sm text-ink-soft">Se mandan solos el día anterior y 2 horas antes, con botones Confirmar / Cancelar. Para la demo puedes dispararlos ya:</p>
            {(q.data?.citas ?? []).length === 0 && <p className="text-sm text-ink-mute">Este cliente no tiene citas próximas. Agenda una desde el teléfono.</p>}
            {(q.data?.citas ?? []).map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-sunken p-2.5 text-sm">
                <span className="min-w-0 flex-1"><b>{diaTexto(diaKey(new Date(c.inicio)))} {hora(c.inicio)}</b> · {c.servicios.join(', ')} · {c.barbero}</span>
                <Button size="sm" variant="outline" onClick={() => recordatorio(c.id, 'recordatorio_cita_dia')}>Día antes</Button>
                <Button size="sm" variant="outline" onClick={() => recordatorio(c.id, 'recordatorio_cita_2h')}>2 h antes</Button>
              </div>
            ))}
          </div>

          <div className="card p-4 text-sm text-ink-soft">
            <p className="flex items-center gap-2 font-semibold text-ink"><Smartphone className="h-4 w-4" /> Guion rápido</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>“hola” → Agendar cita → servicio → extra → “El que esté libre” → día → hora → confirmar.</li>
              <li>Ve a <b>Agenda</b>: la cita ya aparece con el barbero asignado.</li>
              <li>“Mis citas” → Reagendar o Cancelar: el horario se libera al instante.</li>
              <li>“hablar con alguien” → suena el aviso en el panel; la recepción contesta y reactiva el bot.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
