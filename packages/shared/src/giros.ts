// Registro de GIROS (tipos de negocio) de la plataforma multi-giro.
// Cada negocio tiene un tipo_negocio; el sistema activa solo los módulos de su giro.
// Para agregar un giro nuevo (taller, consultorio, estética…) se agrega una entrada aquí y su módulo:
// la estructura de la base no cambia (business.tipo_negocio es texto).

export const TipoNegocio = {
  RESTAURANTE: 'restaurante',
  BARBERIA: 'barberia',
  TALLER: 'taller',
  CONSULTORIO: 'consultorio',
  ESTETICA: 'estetica',
} as const;
export type TipoNegocio = (typeof TipoNegocio)[keyof typeof TipoNegocio];

/** Módulos por giro. Los del núcleo (auth, negocios, usuarios, clientes, WhatsApp, reportes) siempre están. */
export type ModuloGiro =
  // restaurante
  | 'requisitions' | 'delivery' | 'pos' | 'kds'
  // barbería
  | 'agenda' | 'turnos' | 'caja-servicios' | 'comisiones' | 'recordatorios';

export interface DefGiro {
  nombre: string;
  /** a dónde entra el usuario al iniciar sesión */
  inicio: string;
  modulos: ModuloGiro[];
  /** el giro ya tiene módulos construidos */
  disponible: boolean;
}

export const GIROS: Record<TipoNegocio, DefGiro> = {
  restaurante: { nombre: 'Restaurante', inicio: '/admin', modulos: ['requisitions', 'delivery', 'pos', 'kds'], disponible: true },
  barberia: { nombre: 'Barbería', inicio: '/barberia', modulos: ['agenda', 'turnos', 'caja-servicios', 'comisiones', 'recordatorios'], disponible: true },
  taller: { nombre: 'Taller', inicio: '/admin', modulos: [], disponible: false },
  consultorio: { nombre: 'Consultorio', inicio: '/admin', modulos: [], disponible: false },
  estetica: { nombre: 'Estética', inicio: '/admin', modulos: [], disponible: false },
};

export function esTipoNegocio(v: unknown): v is TipoNegocio {
  return typeof v === 'string' && v in GIROS;
}

/** ¿El giro incluye este módulo? Un tipo desconocido se trata como restaurante (compatibilidad). */
export function giroTieneModulo(tipo: string | null | undefined, m: ModuloGiro): boolean {
  const g = esTipoNegocio(tipo) ? GIROS[tipo] : GIROS.restaurante;
  return g.modulos.includes(m);
}
