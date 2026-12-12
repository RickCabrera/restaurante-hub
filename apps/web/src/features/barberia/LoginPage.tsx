import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { LogIn, Sparkles } from 'lucide-react';
import { applyBrand } from '@/lib/theme';
import { api } from '@/lib/api';
import { useAuth, type PublicUser } from '@/lib/auth-store';
import { Button, Input, toast } from '@/ui';
import { bapi } from './api';
import { Logo } from './BarberiaLayout';

interface Info { nombre: string; slug: string; logoUrl: string | null; colorPrimario: string; colorAcento: string; esDemo: boolean; demo: { email: string; password: string } | null }

export function BarberiaLoginPage() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const slug = params.get('negocio') ?? undefined;
  const setUserSession = useAuth((s) => s.setUserSession);
  const info = useQuery({ queryKey: ['barberia', 'info', slug], queryFn: () => bapi.get<Info | null>('/public/info', { slug }) });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (info.data?.colorPrimario) applyBrand(info.data.colorPrimario);
  }, [info.data?.colorPrimario]);

  const entrar = async (e?: string, p?: string) => {
    setBusy(true);
    try {
      // mismo login del núcleo que el restaurante, indicando la barbería
      const r = await api.post<{ accessToken: string; refreshToken: string; user: PublicUser }>(
        '/auth/login',
        { login: e ?? email, password: p ?? password, business: info.data?.slug ?? slug },
        { anonymous: true },
      );
      setUserSession(r);
      const me = await api.get('/auth/me');
      useAuth.getState().setBusiness(me.business);
      nav('/barberia', { replace: true });
    } catch (err) {
      toast.fromError(err);
    } finally {
      setBusy(false);
    }
  };

  const n = info.data;
  return (
    <div className="grid min-h-dvh place-items-center px-4" style={{ background: n ? `linear-gradient(160deg, ${n.colorPrimario} 0%, ${n.colorPrimario} 45%, rgb(var(--surface)) 45%)` : undefined }}>
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center text-white">
          {n && <Logo negocio={n} size={72} className="shadow-lift ring-2 ring-white/40" />}
          <h1 className="mt-3 text-2xl font-black tracking-tight">{n?.nombre ?? 'Barbería'}</h1>
          <p className="text-sm opacity-80">Agenda, caja y WhatsApp en un solo lugar</p>
        </div>
        <div className="card space-y-4 p-5 shadow-lift">
          {n?.demo && (
            <Button size="lg" block loading={busy} icon={<Sparkles className="h-5 w-5" />} onClick={() => entrar(n.demo!.email, n.demo!.password)}>
              Entrar a la demo
            </Button>
          )}
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void entrar();
            }}
          >
            {n?.demo && <p className="text-center text-xs text-ink-mute">o con tu cuenta</p>}
            <Input label="Correo" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={n?.demo?.email} />
            <Input label="Contraseña" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <Button type="submit" variant={n?.demo ? 'outline' : 'primary'} block loading={busy} disabled={!email || !password} icon={<LogIn className="h-4 w-4" />}>
              Entrar
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
