import { lazy, Suspense, type ReactNode } from 'react';
import type { RouteObject } from 'react-router-dom';
import { PageLoader } from '@/ui';
import { BarberiaLayout } from './BarberiaLayout';
import { BarberiaLoginPage } from './LoginPage';

const AgendaPage = lazy(() => import('./AgendaPage').then((m) => ({ default: m.AgendaPage })));
const CajaPage = lazy(() => import('./CajaPage').then((m) => ({ default: m.CajaPage })));
const ReportesPage = lazy(() => import('./ReportesPage').then((m) => ({ default: m.ReportesPage })));
const WhatsappPage = lazy(() => import('./WhatsappPage').then((m) => ({ default: m.WhatsappPage })));
const SimuladorPage = lazy(() => import('./SimuladorPage').then((m) => ({ default: m.SimuladorPage })));
const ConfigPage = lazy(() => import('./ConfigPage').then((m) => ({ default: m.ConfigPage })));

const S = ({ children }: { children: ReactNode }) => <Suspense fallback={<PageLoader />}>{children}</Suspense>;

/** Módulo de barbería: /barberia/* (sesión propia de la barbería). */
export const barberiaRoutes: RouteObject[] = [
  { path: '/barberia/login', element: <BarberiaLoginPage /> },
  {
    path: '/barberia',
    element: <BarberiaLayout />,
    children: [
      { index: true, element: <S><AgendaPage /></S> },
      { path: 'caja', element: <S><CajaPage /></S> },
      { path: 'reportes', element: <S><ReportesPage /></S> },
      { path: 'whatsapp', element: <S><WhatsappPage /></S> },
      { path: 'whatsapp/:id', element: <S><WhatsappPage /></S> },
      { path: 'simulador', element: <S><SimuladorPage /></S> },
      { path: 'config', element: <S><ConfigPage /></S> },
    ],
  },
];

/** Este despliegue es el servicio de barbería (VITE_APP_VERTICAL=barberia). */
export const ES_BARBERIA = import.meta.env.VITE_APP_VERTICAL === 'barberia';
