import { useEffect } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';

const CHUNK_RE = /dynamically imported module|Importing a module script failed|Failed to fetch module|Loading chunk|error loading dynamically/i;
const KEY = 'rh.chunkReloadAt';

/** Tras un despliegue, una pestaña abierta con la versión vieja pide archivos que ya no existen: recargamos una vez. */
export function reloadOnceForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < 30_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* sin storage: recargamos igual */
  }
  window.location.reload();
  return true;
}

export function isChunkError(e: unknown) {
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  return CHUNK_RE.test(msg);
}

export function RouteError() {
  const error = useRouteError();
  const chunk = isChunkError(error);
  useEffect(() => {
    if (chunk) reloadOnceForNewVersion();
  }, [chunk]);
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : 'Error desconocido';
  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface p-6 text-ink">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold">{chunk ? 'Actualizando a la versión nueva…' : 'Algo salió mal'}</h1>
        <p className="mt-2 text-sm text-ink-soft">{chunk ? 'Se publicó una versión nueva de la app. Si no se recarga sola, toca el botón.' : message}</p>
        <button className="mt-5 rounded-xl bg-brand px-4 py-2 font-medium text-white" onClick={() => window.location.reload()}>Recargar</button>
      </div>
    </div>
  );
}
