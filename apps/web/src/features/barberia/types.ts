import type { OutgoingWa } from '@/features/whatsapp/types';

export type Rol = 'DUENO' | 'RECEPCION' | 'BARBERO';
export type EstadoCita = 'PENDIENTE' | 'CONFIRMADA' | 'EN_CURSO' | 'COMPLETADA' | 'CANCELADA' | 'NO_SE_PRESENTO';
export type Metodo = 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA';
export type HorarioSemanal = Record<string, { de: string; a: string }[]>;

export interface UsuarioInfo { id: string; nombre: string; rol: Rol; email?: string }
export interface NegocioInfo {
  id: string; nombre: string; slug: string; logoUrl: string | null; colorPrimario: string; colorAcento: string; esDemo: boolean; zonaHoraria: string;
  telefono: string | null; direccion: string | null;
}

export interface Barbero {
  id: string; nombre: string; color: string; horario: HorarioSemanal; comisionTipo: 'PORCENTAJE' | 'FIJO'; comisionValor: number; orden: number; activo: boolean;
}
export interface Servicio { id: string; nombre: string; descripcion: string | null; precioCents: number; duracionMin: number; esExtra: boolean; orden: number; activo: boolean }
export interface Producto { id: string; nombre: string; precioCents: number; activo: boolean; orden: number }

export interface Cita {
  id: string; folio: string; clienteId: string; barberoId: string; inicio: string; fin: string; duracionMin: number; estado: EstadoCita; origen: 'WHATSAPP' | 'RECEPCION' | 'SIN_CITA';
  totalCents: number; notas: string | null; cobroId: string | null; llegadaAt: string | null; confirmadaAt: string | null; recordatorioDiaAt: string | null; recordatorio2hAt: string | null;
  cliente: { id: string; nombre: string | null; telefono: string } | null;
  servicios: { id: string | null; nombre: string; precioCents: number; duracionMin: number; esExtra: boolean }[];
}

export interface Bloqueo { id: string; barberoId: string; inicio: string; fin: string; motivo: string | null }

export interface AgendaDia {
  dia: string; hoy: string; ahora: string;
  barberos: { id: string; nombre: string; color: string; tramos: { inicio: string; fin: string }[]; bloqueos: Bloqueo[] }[];
  citas: Cita[];
}

export interface Aviso { id: string; tipo: string; titulo: string; cuerpo: string; conversacionId: string | null; citaId: string | null; leidoAt: string | null; createdAt: string }

export interface Conversacion {
  id: string; telefono: string; nombrePerfil: string | null; estado: string; modoHumano: boolean; noLeidos: number; ultimoEntranteAt: string | null; updatedAt: string;
}
export interface Mensaje {
  id: string; direccion: 'IN' | 'OUT'; tipo: string; cuerpo: string; payload: unknown; estado: string; porHumano: boolean; createdAt: string; error: string | null;
}
export type { OutgoingWa };

export interface Caja { id: string; folio: string; abiertaPor: string; abiertaPorNombre?: string; fondoCents: number; contadoCents: number | null; esperadoCents: number | null; diferenciaCents: number | null; abiertaAt: string; cerradaAt: string | null }
export interface FilaComision { barberoId: string; barbero: string; color: string; servicios: number; generadoCents: number; comisionCents: number; propinasCents: number; aPagarCents: number; comisionTipo: string; comisionValor: number }
export interface ResumenCaja {
  caja: Caja; cobros: number; ventasCents: number; propinasCents: number; totalCents: number; serviciosCents: number; productosCents: number;
  porMetodo: Record<Metodo, { cobros: number; totalCents: number }>; entradasCents: number; salidasCents: number; esperadoEfectivoCents: number;
  movimientos: { id: string; tipo: 'ENTRADA' | 'SALIDA'; montoCents: number; motivo: string; createdAt: string }[];
  comisiones: Omit<FilaComision, 'color' | 'comisionTipo' | 'comisionValor'>[];
}

export const ESTADO: Record<EstadoCita, { label: string; cls: string; dot: string }> = {
  PENDIENTE: { label: 'Pendiente', cls: 'bg-surface-sunken text-ink-soft', dot: 'bg-ink-mute' },
  CONFIRMADA: { label: 'Confirmada', cls: 'bg-info/15 text-info', dot: 'bg-info' },
  EN_CURSO: { label: 'En curso', cls: 'bg-warn/15 text-warn', dot: 'bg-warn' },
  COMPLETADA: { label: 'Terminada', cls: 'bg-ok/15 text-ok', dot: 'bg-ok' },
  CANCELADA: { label: 'Cancelada', cls: 'bg-danger/10 text-danger line-through', dot: 'bg-danger' },
  NO_SE_PRESENTO: { label: 'No se presentó', cls: 'bg-danger/10 text-danger', dot: 'bg-danger' },
};

export const METODO_LABEL: Record<Metodo, string> = { EFECTIVO: 'Efectivo', TARJETA: 'Tarjeta', TRANSFERENCIA: 'Transferencia' };
