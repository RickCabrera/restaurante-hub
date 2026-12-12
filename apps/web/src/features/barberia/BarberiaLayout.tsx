import { useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Bell, CalendarDays, LogOut, MessageCircle, Receipt, Settings, Smartphone, BarChart3, Hand } from 'lucide-react';
import { applyBrand } from '@/lib/theme';
import { sounds } from '@/lib/sound';
import { timeAgo } from '@/lib/format';
import { Modal } from '@/ui';
import { bapi, useBarberia, useSesion } from './api';
import type { Aviso, NegocioInfo, UsuarioInfo } from './types';

const NAV = [
  { to: '/barberia', label: 'Agenda', icon: CalendarDays, end: true },
  { to: '/barberia/caja', label: 'Caja', icon: Receipt, roles: ['DUENO', 'RECEPCION'] },
  { to: '/barberia/whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { to: '/barberia/reportes', label: 'Reportes', icon: BarChart3, roles: ['DUENO', 'RECEPCION'] },
  { to: '/barberia/config', label: 'Ajustes', icon: Settings },
];

export function Logo({ negocio, size = 36, className }: { negocio: Pick<NegocioInfo, 'nombre' | 'logoUrl' | 'colorPrimario' | 'colorAcento'> | null; size?: number; className?: string }) {
  if (!negocio) return null;
  if (negocio.logoUrl) return <img src={negocio.logoUrl} alt={negocio.nombre} className={clsx('rounded-xl object-cover', className)} style={{ width: size, height: size }} />;
  const ini = negocio.nombre.replace(/^barber[ií]a\s+/i, '').split(/\s+/).filter((w) => w.length > 2).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'B';
  return (
    <span className={clsx('grid shrink-0 place-items-center rounded-xl font-black tracking-tight', className)} style={{ width: size, height: size, background: negocio.colorPrimario, color: negocio.colorAcento, fontSize: size * 0.4 }}>
      {ini}
    </span>
  );
}

/** Layout del panel de la barbería: pensado para el celular de la recepcionista (barra inferior) y tablet. */
export function BarberiaLayout() {
  const { usuario, negocio, setPerfil, salir } = useBarberia();
  const sesion = useSesion();
  const token = sesion?.accessToken ?? null;
  const nav = useNavigate();
  const loc = useLocation();
  const qc = useQueryClient();
  const [avisosOpen, setAvisosOpen] = useState(false);

  const me = useQuery({
    queryKey: ['barberia', 'me'],
    queryFn: () => bapi.get<{ usuario: UsuarioInfo; negocio: NegocioInfo }>('/auth/me'),
    enabled: !!token,
    staleTime: 60_000,
    retry: false,
  });
  useEffect(() => {
    if (me.data) setPerfil({ usuario: me.data.usuario, negocio: me.data.negocio });
  }, [me.data, setPerfil]);
  // un negocio de otro giro (p. ej. restaurante) no tiene agenda: regresa a su inicio
  const otroGiro = (me.error as { status?: number } | null)?.status === 403;
  useEffect(() => {
    if (negocio?.colorPrimario) applyBrand(negocio.colorPrimario);
    if (negocio?.nombre) document.title = `${negocio.nombre} · Panel`;
  }, [negocio?.colorPrimario, negocio?.nombre]);

  const avisos = useQuery({
    queryKey: ['barberia', 'avisos'],
    queryFn: () => bapi.get<{ avisos: Aviso[]; sinLeer: number }>('/avisos'),
    enabled: !!token && !!me.data,
    refetchInterval: 6000,
  });
  // sonido cuando llega un aviso nuevo (alguien pidió hablar, cita nueva…)
  const last = useRef<string | null>(null);
  useEffect(() => {
    const top = avisos.data?.avisos[0];
    if (!top) return;
    if (last.current && last.current !== top.id && !top.leidoAt) {
      sounds.message?.();
      void qc.invalidateQueries({ queryKey: ['barberia', 'agenda'] });
      void qc.invalidateQueries({ queryKey: ['barberia', 'convs'] });
    }
    last.current = top.id;
  }, [avisos.data, qc]);

  if (!token) return <Navigate to="/barberia/login" replace state={{ from: loc.pathname }} />;
  if (otroGiro) return <Navigate to="/" replace />;
  const visibles = NAV.filter((n) => !n.roles || (usuario && (usuario.rol === 'DUENO' || n.roles.includes(usuario.rol))));
  const sinLeer = avisos.data?.sinLeer ?? 0;
  const humanos = (avisos.data?.avisos ?? []).filter((a) => a.tipo === 'HUMANO' && !a.leidoAt);

  const abrirAvisos = async () => {
    setAvisosOpen(true);
    if (sinLeer) {
      await bapi.post('/avisos/leer').catch(() => undefined);
      void avisos.refetch();
    }
  };

  return (
    <div className="min-h-dvh bg-surface pb-[calc(64px+env(safe-area-inset-bottom))] lg:pb-0 lg:pl-60">
      {/* Barra lateral (tablet / escritorio) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-surface-raised p-3 lg:flex">
        <div className="mb-4 flex items-center gap-2.5 px-2 pt-1">
          <Logo negocio={negocio} />
          <div className="min-w-0">
            <p className="truncate font-bold leading-tight">{negocio?.nombre ?? 'Barbería'}</p>
            <p className="truncate text-xs text-ink-mute">{usuario?.nombre}</p>
          </div>
        </div>
        <nav className="flex-1 space-y-1">
          {visibles.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => clsx('flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium', isActive ? 'bg-brand text-white' : 'text-ink-soft hover:bg-surface-sunken')}>
              <n.icon className="h-5 w-5" /> {n.label}
            </NavLink>
          ))}
          <NavLink to="/barberia/simulador" className={({ isActive }) => clsx('flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium', isActive ? 'bg-brand text-white' : 'text-ink-soft hover:bg-surface-sunken')}>
            <Smartphone className="h-5 w-5" /> Simulador WhatsApp
          </NavLink>
        </nav>
        <button onClick={() => { salir(); nav('/barberia/login'); }} className="flex h-10 items-center gap-2 rounded-xl px-3 text-sm text-ink-mute hover:bg-surface-sunken">
          <LogOut className="h-4 w-4" /> Salir
        </button>
      </aside>

      {/* Barra superior */}
      <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-surface/90 px-3 py-2 backdrop-blur pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="flex min-w-0 flex-1 items-center gap-2 lg:hidden">
          <Logo negocio={negocio} size={32} />
          <p className="truncate font-bold">{negocio?.nombre ?? 'Barbería'}</p>
        </div>
        <div className="hidden flex-1 lg:block" />
        {humanos.length > 0 && (
          <button onClick={() => nav(`/barberia/whatsapp/${humanos[0].conversacionId}`)} className="inline-flex h-9 animate-pulse items-center gap-1.5 rounded-full bg-warn px-3 text-xs font-bold text-white">
            <Hand className="h-4 w-4" /> {humanos.length === 1 ? 'Te buscan' : `${humanos.length} te buscan`}
          </button>
        )}
        <NavLink to="/barberia/simulador" className="grid h-10 w-10 place-items-center rounded-full text-ink-soft hover:bg-surface-sunken lg:hidden" aria-label="Simulador de WhatsApp">
          <Smartphone className="h-5 w-5" />
        </NavLink>
        <button onClick={abrirAvisos} className="relative grid h-10 w-10 place-items-center rounded-full text-ink-soft hover:bg-surface-sunken" aria-label="Avisos">
          <Bell className="h-5 w-5" />
          {sinLeer > 0 && <span className="absolute right-1 top-1 grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1 text-[11px] font-bold text-white">{sinLeer}</span>}
        </button>
      </header>

      <main className="mx-auto max-w-6xl px-3 py-3 sm:px-4">
        <Outlet />
      </main>

      {/* Barra inferior (celular) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid border-t border-line bg-surface-raised pb-[env(safe-area-inset-bottom)] lg:hidden" style={{ gridTemplateColumns: `repeat(${visibles.length}, 1fr)` }}>
        {visibles.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => clsx('flex h-16 flex-col items-center justify-center gap-0.5 text-[11px] font-medium', isActive ? 'text-brand' : 'text-ink-mute')}>
            <n.icon className="h-6 w-6" /> {n.label}
          </NavLink>
        ))}
      </nav>

      <Modal open={avisosOpen} onClose={() => setAvisosOpen(false)} title="Avisos" size="sm">
        <div className="-mx-1 max-h-[60dvh] space-y-1 overflow-y-auto">
          {(avisos.data?.avisos ?? []).length === 0 && <p className="py-6 text-center text-sm text-ink-mute">Sin avisos por ahora.</p>}
          {(avisos.data?.avisos ?? []).map((a) => (
            <button
              key={a.id}
              onClick={() => {
                setAvisosOpen(false);
                if (a.conversacionId) nav(`/barberia/whatsapp/${a.conversacionId}`);
              }}
              className="flex w-full gap-3 rounded-xl p-2.5 text-left hover:bg-surface-sunken"
            >
              <span className={clsx('mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full', a.tipo === 'HUMANO' ? 'bg-warn' : a.tipo === 'CITA_CANCELADA' ? 'bg-danger' : 'bg-ok')} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{a.titulo}</span>
                {a.cuerpo && <span className="block text-sm text-ink-soft">{a.cuerpo}</span>}
                <span className="block text-xs text-ink-mute">{timeAgo(a.createdAt)}</span>
              </span>
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}
