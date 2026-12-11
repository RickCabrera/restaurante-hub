// Cliente de la API de la barbería (/api/barberia/*).
// Plataforma unificada: usa la SESIÓN DEL NÚCLEO (mismo login, tokens y renovación que el restaurante).
// Aquí solo se guardan los datos de la barbería para pintar el panel (marca, usuario, rol).
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import type { NegocioInfo, UsuarioInfo } from './types';

interface BState {
  usuario: UsuarioInfo | null;
  negocio: NegocioInfo | null;
  setPerfil: (s: { usuario: UsuarioInfo; negocio: NegocioInfo }) => void;
  setNegocio: (n: NegocioInfo) => void;
  salir: () => void;
}

export const useBarberia = create<BState>()(
  persist(
    (set) => ({
      usuario: null,
      negocio: null,
      setPerfil: (s) => set(s),
      setNegocio: (negocio) => set({ negocio }),
      salir: () => {
        const s = useAuth.getState().session;
        if (s?.kind === 'user') void api.post('/auth/logout', { refreshToken: s.refreshToken }).catch(() => undefined);
        useAuth.getState().logout();
        set({ usuario: null });
      },
    }),
    { name: 'rh.barberia', storage: createJSONStorage(() => localStorage) },
  ),
);

/** ¿Hay sesión del núcleo iniciada? */
export const useSesion = () => useAuth((s) => (s.session?.kind === 'user' ? s.session : null));

type Q = Record<string, string | number | undefined | null>;
export const bapi = {
  get: <T>(p: string, q?: Q) => api.get<T>(`/barberia${p}`, q),
  post: <T>(p: string, b?: unknown) => api.post<T>(`/barberia${p}`, b ?? {}),
  patch: <T>(p: string, b?: unknown) => api.patch<T>(`/barberia${p}`, b ?? {}),
  del: <T>(p: string) => api.del<T>(`/barberia${p}`),
};
