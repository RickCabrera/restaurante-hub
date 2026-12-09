import React from 'react';
import ReactDOM from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import '@/styles/index.css';
import { App } from './App';
import { reloadOnceForNewVersion } from './app/RouteError';

// Vite avisa cuando un archivo de la versión anterior ya no existe en el servidor.
window.addEventListener('vite:preloadError', (e) => {
  if (reloadOnceForNewVersion()) e.preventDefault();
});

// Toma la versión nueva en cuanto se publica (tablets y pantallas que se quedan abiertas días).
if ('serviceWorker' in navigator) {
  const check = () => navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => undefined);
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // el SW hace skipWaiting + clientsClaim: al cambiar de versión recargamos una vez
    if (hadController) window.location.reload();
    hadController = true;
  });
  setInterval(check, 15 * 60 * 1000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void check());
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
