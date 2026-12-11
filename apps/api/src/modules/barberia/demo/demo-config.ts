// ─────────────────────────────────────────────────────────────────────────────
//  DATOS DE LA DEMO DE BARBERÍA — un solo lugar.
//  Antes de una visita puedes cambiar todo desde el panel (Configuración → Negocio / Catálogo / Barberos)
//  o editar este archivo y tocar "Reiniciar demo". Precios en centavos MXN, duraciones en minutos.
// ─────────────────────────────────────────────────────────────────────────────
import type { HorarioSemanal } from '../logic/agenda';

const t = (de: string, a: string) => [{ de, a }];

export const DEMO = {
  negocio: {
    nombre: 'Barbería La Navaja',
    slug: 'barberia-demo',
    logoUrl: null as string | null,
    colorPrimario: '#111827',
    colorAcento: '#C8A165',
    telefono: '55 1234 5678',
    direccion: 'Av. Álvaro Obregón 120, Roma Norte, CDMX',
    mapsUrl: 'https://maps.google.com/?q=Av.+%C3%81lvaro+Obreg%C3%B3n+120+Roma+Norte+CDMX',
    // Horario del local (informativo para el bot). "0" = domingo.
    horario: { '1': t('10:00', '20:00'), '2': t('10:00', '20:00'), '3': t('10:00', '20:00'), '4': t('10:00', '20:00'), '5': t('10:00', '20:00'), '6': t('09:00', '20:00'), '0': [] } as HorarioSemanal,
    config: { limiteCancelHoras: 2, pasoMin: 15, anticipacionMin: 30, recordatorioHora: 18 },
  },
  usuarios: [
    { nombre: 'Dueño', email: 'dueno@barberia.demo', password: 'demo1234', rol: 'DUENO' as const },
    { nombre: 'Recepción', email: 'recepcion@barberia.demo', password: 'demo1234', rol: 'RECEPCION' as const },
  ],
  // Cada barbero con horario distinto y un día de descanso (día sin tramos).
  barberos: [
    {
      nombre: 'Toño', color: '#2563EB', comisionTipo: 'PORCENTAJE' as const, comisionValor: 40,
      // descansa lunes; come de 14 a 15
      horario: { '1': [], '2': [{ de: '10:00', a: '14:00' }, { de: '15:00', a: '20:00' }], '3': [{ de: '10:00', a: '14:00' }, { de: '15:00', a: '20:00' }], '4': [{ de: '10:00', a: '14:00' }, { de: '15:00', a: '20:00' }], '5': [{ de: '10:00', a: '14:00' }, { de: '15:00', a: '20:00' }], '6': t('09:00', '18:00'), '0': [] } as HorarioSemanal,
    },
    {
      nombre: 'Memo', color: '#DB2777', comisionTipo: 'PORCENTAJE' as const, comisionValor: 45,
      // descansa martes
      horario: { '1': t('11:00', '20:00'), '2': [], '3': t('11:00', '20:00'), '4': t('11:00', '20:00'), '5': t('11:00', '20:00'), '6': t('10:00', '20:00'), '0': [] } as HorarioSemanal,
    },
    {
      nombre: 'Iván', color: '#059669', comisionTipo: 'FIJO' as const, comisionValor: 8000, // $80 por servicio
      // descansa miércoles
      horario: { '1': t('10:00', '19:00'), '2': t('10:00', '19:00'), '3': [], '4': t('10:00', '19:00'), '5': t('10:00', '19:00'), '6': t('09:00', '15:00'), '0': [] } as HorarioSemanal,
    },
  ],
  servicios: [
    { nombre: 'Corte clásico', descripcion: 'Tijera y máquina, con lavado rápido', precioCents: 18000, duracionMin: 30 },
    { nombre: 'Fade / degradado', descripcion: 'Low, mid o high fade', precioCents: 22000, duracionMin: 45 },
    { nombre: 'Barba', descripcion: 'Perfilado y arreglo de barba', precioCents: 15000, duracionMin: 30 },
    { nombre: 'Corte + barba', descripcion: 'El combo completo', precioCents: 32000, duracionMin: 60 },
    { nombre: 'Cejas', descripcion: 'Diseño con navaja', precioCents: 6000, duracionMin: 15 },
    { nombre: 'Corte infantil', descripcion: 'Hasta 12 años', precioCents: 15000, duracionMin: 30 },
  ],
  extras: [
    { nombre: 'Lavado', precioCents: 5000, duracionMin: 10 },
    { nombre: 'Toalla caliente', precioCents: 4000, duracionMin: 5 },
    { nombre: 'Navaja', descripcion: 'Perfilado con navaja', precioCents: 6000, duracionMin: 10 },
    { nombre: 'Mascarilla', precioCents: 9000, duracionMin: 15 },
  ],
  productos: [
    { nombre: 'Cera mate', precioCents: 22000 },
    { nombre: 'Pomada brillo', precioCents: 20000 },
    { nombre: 'Shampoo para barba', precioCents: 18000 },
    { nombre: 'Aceite para barba', precioCents: 25000 },
  ],
  clientes: [
    'Carlos Ramírez', 'Luis Hernández', 'Jorge Martínez', 'Miguel Ángel López', 'Ricardo Torres', 'Fernando Gómez', 'Alejandro Díaz', 'Daniel Flores',
    'Eduardo Morales', 'Roberto Castillo', 'Andrés Vargas', 'Héctor Jiménez', 'Sergio Ruiz', 'Pablo Mendoza', 'Óscar Navarro', 'Javier Ortiz',
    'Diego Romero', 'Arturo Medina', 'Raúl Aguilar', 'Iván Salazar', 'Mauricio Cruz', 'Emiliano Reyes', 'Santiago Rojas', 'Mateo Guerrero',
  ],
};

export type DemoConfig = typeof DEMO;
