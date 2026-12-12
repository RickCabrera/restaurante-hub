import type { OutgoingWa } from '../../../whatsapp/client/whatsapp.client';
import type { Inbound } from '../../whatsapp/bot/types';
import type { Franja } from '../logic/agenda';

export type { Inbound };

/** Estados del bot de citas (conversacion.estado). */
export const BState = {
  IDLE: 'IDLE',
  MENU: 'MENU',
  SERVICIO: 'SERVICIO',
  MAS_SERVICIOS: 'MAS_SERVICIOS',
  EXTRAS: 'EXTRAS',
  MAS_EXTRAS: 'MAS_EXTRAS',
  BARBERO: 'BARBERO',
  DIA: 'DIA',
  FRANJA: 'FRANJA',
  HORA: 'HORA',
  NOMBRE: 'NOMBRE',
  RESUMEN: 'RESUMEN',
  EDITAR: 'EDITAR',
  MIS_CITAS: 'MIS_CITAS',
  CITA_ACCION: 'CITA_ACCION',
  CANCELAR_CONFIRM: 'CANCELAR_CONFIRM',
  POST_INFO: 'POST_INFO',
  HUMANO: 'HUMANO',
} as const;
export type BState = (typeof BState)[keyof typeof BState];

export const BSTATE_LABEL: Record<BState, string> = {
  IDLE: 'Sin conversación', MENU: 'Menú principal', SERVICIO: 'Eligiendo servicio', MAS_SERVICIOS: '¿Otro servicio?', EXTRAS: 'Eligiendo extras',
  MAS_EXTRAS: '¿Otro extra?', BARBERO: 'Eligiendo barbero', DIA: 'Eligiendo día', FRANJA: 'Eligiendo turno', HORA: 'Eligiendo hora', NOMBRE: 'Pidiendo nombre',
  RESUMEN: 'Resumen de la cita', EDITAR: 'Editando la cita', MIS_CITAS: 'Mis citas', CITA_ACCION: 'Acciones de cita', CANCELAR_CONFIRM: 'Confirmando cancelación',
  POST_INFO: 'Información', HUMANO: 'Con una persona',
};

export interface BContext {
  servicios?: string[];
  extras?: string[];
  /** id del barbero o 'ANY' */
  barbero?: string | null;
  dia?: string | null;
  franja?: Franja | null;
  pagina?: number;
  /** horario elegido */
  inicio?: string | null;
  /** barbero asignado al elegir hora (si fue "cualquiera") */
  asignado?: string | null;
  nombre?: string | null;
  /** se llegó al resumen: tras editar se regresa ahí */
  reviewing?: boolean;
  /** reagendando esta cita */
  reagendar?: string | null;
  /** cita elegida en "Mis citas" */
  cita?: string | null;
  lastOptions?: { id: string; title: string }[];
}

export interface CatalogoItem { id: string; nombre: string; precioCents: number; duracionMin: number; descripcion?: string | null }
export interface BarberoItem { id: string; nombre: string }

export interface CitaResumen {
  id: string;
  folio: string;
  inicio: string; // ISO
  barberoId: string;
  barbero: string;
  servicios: string[];
  servicioIds: string[];
  duracionMin: number;
  totalCents: number;
  estado: string;
}

export interface SlotItem { inicio: string; barberoId: string }

export interface BDeps {
  now: Date;
  tz: string;
  negocio: { nombre: string; direccion: string | null; mapsUrl: string | null; telefono: string | null; horarioTexto: string };
  textos: { saludo: string; despedida: string; humano: string };
  limiteCancelHoras: number;
  perfil: string | null;
  catalogo(): Promise<{ servicios: CatalogoItem[]; extras: CatalogoItem[]; barberos: BarberoItem[] }>;
  cliente(): Promise<{ id: string; nombre: string | null } | null>;
  dias(input: { duracionMin: number; barbero: string; excluirCita?: string | null }): Promise<{ dia: string; slots: number }[]>;
  horarios(input: { dia: string; duracionMin: number; barbero: string; excluirCita?: string | null }): Promise<SlotItem[]>;
  crearCita(input: { servicios: string[]; extras: string[]; barbero: string; inicio: string; nombre: string | null }): Promise<{ ok: true; cita: CitaResumen } | { ok: false; motivo: 'OCUPADO' }>;
  citas(): Promise<CitaResumen[]>;
  cancelar(id: string): Promise<{ ok: true } | { ok: false; motivo: 'LIMITE' | 'NO_EXISTE' }>;
  reagendar(id: string, input: { inicio: string; barbero: string }): Promise<{ ok: true; cita: CitaResumen } | { ok: false; motivo: 'OCUPADO' | 'LIMITE' | 'NO_EXISTE' }>;
  confirmar(id: string): Promise<{ ok: boolean; cita?: CitaResumen }>;
}

export interface BEffects {
  handoff?: boolean;
  citaCreada?: CitaResumen;
  citaCancelada?: string;
  citaReagendada?: CitaResumen;
  citaConfirmada?: string;
}

export interface BResult { state: BState; context: BContext; replies: OutgoingWa[]; effects: BEffects }
