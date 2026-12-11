import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowLeft, Bot, Hand, Send, Smartphone } from 'lucide-react';
import { timeAgo } from '@/lib/format';
import { Button, EmptyState, PageLoader, toast } from '@/ui';
import { Bubble, WaThemeStyle } from '@/features/whatsapp/Bubble';
import type { OutgoingWa } from '@/features/whatsapp/types';
import { bapi } from './api';
import { useConfig } from './hooks';
import type { Conversacion, Mensaje } from './types';
import { telefono } from './util';

export const ESTADO_BOT: Record<string, string> = {
  IDLE: 'Sin conversación', MENU: 'Menú principal', SERVICIO: 'Eligiendo servicio', MAS_SERVICIOS: '¿Otro servicio?', EXTRAS: 'Eligiendo extras', MAS_EXTRAS: '¿Otro extra?',
  BARBERO: 'Eligiendo barbero', DIA: 'Eligiendo día', FRANJA: 'Eligiendo turno', HORA: 'Eligiendo hora', NOMBRE: 'Pidiendo nombre', RESUMEN: 'Resumen de la cita', EDITAR: 'Editando',
  MIS_CITAS: 'Mis citas', CITA_ACCION: 'Viendo su cita', CANCELAR_CONFIRM: 'Confirmando cancelación', POST_INFO: 'Atendido', HUMANO: 'Con una persona',
};

/** Burbujas de un historial guardado. `comoCliente`: vista del simulador (cliente a la derecha). */
export function Historial({ mensajes, comoCliente, onChoose, busy }: { mensajes: Mensaje[]; comoCliente?: boolean; onChoose?: (kind: 'button' | 'list', id: string, title: string) => void; busy?: boolean }) {
  const interactivo = (m: Mensaje) => m.direccion === 'OUT' && ['buttons', 'list', 'template'].includes(m.tipo);
  const ultimoInteractivo = [...mensajes].reverse().find(interactivo)?.id;
  const ultimoIn = mensajes.map((m) => m.direccion).lastIndexOf('IN');
  return (
    <>
      {mensajes.map((m, i) => {
        const deCliente = m.direccion === 'IN';
        const lado = comoCliente ? (deCliente ? 'OUT' : 'IN') : deCliente ? 'IN' : 'OUT';
        const p = m.payload as { kind?: string } | null;
        if (deCliente) {
          return <Bubble key={m.id} dir={lado} at={m.createdAt} status={comoCliente ? 'read' : null} body={m.cuerpo} replyTo={p?.kind === 'button' || p?.kind === 'list'} />;
        }
        return (
          <Bubble
            key={m.id}
            dir={lado}
            at={m.createdAt}
            status={comoCliente ? null : m.estado}
            out={(m.payload as OutgoingWa) ?? null}
            body={m.cuerpo}
            byHuman={m.porHumano}
            error={m.error}
            onChoose={onChoose}
            spent={!onChoose || busy || m.id !== ultimoInteractivo || i < ultimoIn}
          />
        );
      })}
    </>
  );
}

export function WhatsappPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const cfg = useConfig();
  const convs = useQuery({ queryKey: ['barberia', 'convs'], queryFn: () => bapi.get<Conversacion[]>('/whatsapp/conversaciones'), refetchInterval: 5000 });
  const lista = convs.data ?? [];
  return (
    <div className="wa-theme">
      <WaThemeStyle />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div>
          <h1 className="text-xl font-bold">WhatsApp</h1>
          <p className="text-xs text-ink-mute">
            {cfg.data?.whatsapp.modo === 'conectado' ? 'Conectado a Meta' : 'Modo simulador: falta conectar el número de WhatsApp Business'}
          </p>
        </div>
        <Link to="/barberia/simulador" className="ml-auto inline-flex h-10 items-center gap-2 rounded-xl bg-[#25D366] px-4 text-sm font-semibold text-white"><Smartphone className="h-4 w-4" /> Probar como cliente</Link>
      </div>
      <div className="grid gap-3 lg:grid-cols-[340px_1fr]">
        <div className={clsx('card divide-y divide-line overflow-hidden', id && 'hidden lg:block')}>
          {convs.isLoading && <PageLoader />}
          {!convs.isLoading && !lista.length && <EmptyState title="Sin conversaciones" description="Escribe al bot desde el simulador para ver cómo llegan aquí." />}
          {lista.map((c) => (
            <button key={c.id} onClick={() => nav(`/barberia/whatsapp/${c.id}`)} className={clsx('flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-sunken', c.id === id && 'bg-surface-sunken')}>
              <span className={clsx('grid h-10 w-10 shrink-0 place-items-center rounded-full', c.modoHumano ? 'bg-warn/20 text-warn' : 'bg-[#25D366]/15 text-[#128C7E]')}>
                {c.modoHumano ? <Hand className="h-5 w-5" /> : <Bot className="h-5 w-5" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{c.nombrePerfil || telefono(c.telefono)}</span>
                <span className="block truncate text-xs text-ink-mute">{c.modoHumano ? '🙋 Quiere hablar con alguien' : ESTADO_BOT[c.estado] ?? c.estado}</span>
              </span>
              <span className="text-right text-[11px] text-ink-mute">
                {timeAgo(c.updatedAt)}
                {c.noLeidos > 0 && <span className="mt-0.5 block"><span className="inline-grid h-5 min-w-5 place-items-center rounded-full bg-[#25D366] px-1 text-[11px] font-bold text-white">{c.noLeidos}</span></span>}
              </span>
            </button>
          ))}
        </div>
        {id ? <Chat id={id} /> : <div className="hidden items-center justify-center rounded-2xl border border-dashed border-line p-10 text-sm text-ink-mute lg:flex">Elige una conversación</div>}
      </div>
    </div>
  );
}

function Chat({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['barberia', 'chat', id], queryFn: () => bapi.get<{ conversacion: Conversacion; mensajes: Mensaje[] }>(`/whatsapp/conversaciones/${id}/mensajes`), refetchInterval: 3000 });
  const [texto, setTexto] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView({ block: 'end' }), [q.data?.mensajes.length]);
  if (!q.data) return <PageLoader />;
  const c = q.data.conversacion;
  const humano = async (on: boolean) => {
    await bapi.post(`/whatsapp/conversaciones/${id}/humano`, { on }).then(() => { toast.success(on ? 'Tomaste la conversación' : 'El bot volvió a responder'); void qc.invalidateQueries({ queryKey: ['barberia'] }); }, (e) => toast.fromError(e));
  };
  const enviar = async () => {
    if (!texto.trim()) return;
    setBusy(true);
    try {
      await bapi.post(`/whatsapp/conversaciones/${id}/responder`, { texto: texto.trim() });
      setTexto('');
      void q.refetch();
    } catch (e) {
      toast.fromError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card flex h-[calc(100dvh-210px)] flex-col overflow-hidden lg:h-[calc(100dvh-150px)]">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <Link to="/barberia/whatsapp" className="grid h-9 w-9 place-items-center rounded-full hover:bg-surface-sunken lg:hidden" aria-label="Regresar"><ArrowLeft className="h-5 w-5" /></Link>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{c.nombrePerfil || telefono(c.telefono)}</p>
          <p className="truncate text-xs text-ink-mute">{telefono(c.telefono)} · {c.modoHumano ? 'Bot en pausa' : ESTADO_BOT[c.estado] ?? c.estado}</p>
        </div>
        {c.modoHumano ? (
          <Button size="sm" icon={<Bot className="h-4 w-4" />} onClick={() => humano(false)}>Reactivar bot</Button>
        ) : (
          <Button size="sm" variant="outline" icon={<Hand className="h-4 w-4" />} onClick={() => humano(true)}>Tomar</Button>
        )}
      </div>
      <div className="wa-wall flex-1 space-y-1.5 overflow-y-auto px-3 py-3 scroll-thin">
        <Historial mensajes={q.data.mensajes} />
        <div ref={end} />
      </div>
      {c.modoHumano && <p className="bg-warn/10 px-3 py-1.5 text-center text-xs text-warn">El bot está en pausa en esta conversación. Contesta tú y toca “Reactivar bot” al terminar.</p>}
      <form className="flex items-center gap-2 border-t border-line p-2" onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
        <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escribe una respuesta…" className="h-11 min-w-0 flex-1 rounded-full bg-surface-sunken px-4 focus:outline-none" aria-label="Respuesta" />
        <button type="submit" disabled={busy || !texto.trim()} className="grid h-11 w-11 place-items-center rounded-full bg-[#25D366] text-white disabled:opacity-50" aria-label="Enviar"><Send className="h-5 w-5" /></button>
      </form>
    </div>
  );
}
