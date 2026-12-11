// Cliente de la API de la barbería (/api/barberia/*) con su propia sesión (no se mezcla con la del restaurante).
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { apiUrl } from '@/lib/config';
import { ApiError } from '@/lib/api';
import type { NegocioInfo, UsuarioInfo } from './types';

interface BState {
  token: string | null;
  usuario: UsuarioInfo | null;
  negocio: NegocioInfo | null;
  setSesion: (s: { token: string; usuario: UsuarioInfo; negocio: NegocioInfo }) => void;
  setNegocio: (n: NegocioInfo) => void;
  salir: () => void;
}

export const useBarberia = create<BState>()(
  persist(
    (set) => ({
      token: null,
      usuario: null,
      negocio: null,
      setSesion: (s) => set(s),
      setNegocio: (negocio) => set({ negocio }),
      salir: () => set({ token: null, usuario: null }),
    }),
    { name: 'rh.barberia', storage: createJSONStorage(() => localStorage) },
  ),
);

async function req<T>(method: string, path: string, body?: unknown, query?: Record<string, string | number | undefined | null>): Promise<T> {
  const qs = query
    ? Object.entries(query)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&')
    : '';
  const url = apiUrl(`/barberia${path}`) + (qs ? `?${qs}` : '');
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = useBarberia.getState().token;
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'Sin conexión con el servidor');
  }
  if (res.status === 401 && token) {
    useBarberia.getState().salir();
    if (!location.pathname.startsWith('/barberia/login')) location.assign('/barberia/login');
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = Array.isArray(data?.message) ? data.message.join(', ') : data?.message ?? `Error ${res.status}`;
    throw new ApiError(res.status, data?.errors?.[0]?.message ? `${msg}: ${data.errors[0].message}` : msg, data);
  }
  return data as T;
}

export const bapi = {
  get: <T>(p: string, q?: Record<string, string | number | undefined | null>) => req<T>('GET', p, undefined, q),
  post: <T>(p: string, b?: unknown) => req<T>('POST', p, b ?? {}),
  patch: <T>(p: string, b?: unknown) => req<T>('PATCH', p, b ?? {}),
  del: <T>(p: string) => req<T>('DELETE', p),
};
