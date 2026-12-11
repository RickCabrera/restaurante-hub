// Esquema de la barbería en el schema "barberia" del MISMO Postgres que delivery.
// Nada aquí toca el schema public del restaurante. Todas las tablas llevan negocio_id.
import { boolean, index, integer, jsonb, pgSchema, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { createId } from '@paralleldrive/cuid2';
import type { HorarioSemanal } from '../logic/agenda';

export const barberia = pgSchema('barberia');

const id = () => text().primaryKey().$defaultFn(() => createId());
const ts = () => timestamp({ withTimezone: true, mode: 'date' });
const createdAt = () => ts().notNull().defaultNow();
const negocioId = () => text().notNull().references(() => negocios.id, { onDelete: 'cascade' });

export const estadoCitaEnum = barberia.enum('estado_cita', ['PENDIENTE', 'CONFIRMADA', 'EN_CURSO', 'COMPLETADA', 'CANCELADA', 'NO_SE_PRESENTO']);
export const rolEnum = barberia.enum('rol', ['DUENO', 'RECEPCION', 'BARBERO']);
export const metodoPagoEnum = barberia.enum('metodo_pago', ['EFECTIVO', 'TARJETA', 'TRANSFERENCIA']);
export const tipoLineaEnum = barberia.enum('tipo_linea', ['SERVICIO', 'EXTRA', 'PRODUCTO']);
export const tipoComisionEnum = barberia.enum('tipo_comision', ['PORCENTAJE', 'FIJO']);

/** Configuración del negocio (columna negocio.config). */
export interface ConfigNegocio {
  /** horas mínimas para cancelar/reagendar por WhatsApp */
  limiteCancelHoras?: number;
  /** cada cuántos minutos se ofrecen horarios */
  pasoMin?: number;
  /** anticipación mínima para agendar (minutos) */
  anticipacionMin?: number;
  /** hora local (0-23) del recordatorio del día anterior */
  recordatorioHora?: number;
  textos?: { saludo?: string; despedida?: string; humano?: string };
  /** WhatsApp de la recepción para avisos (opcional) */
  whatsappRecepcion?: string | null;
}

export const negocios = barberia.table('negocio', {
  id: id(),
  nombre: text().notNull(),
  slug: text().notNull().unique(),
  logoUrl: text(),
  colorPrimario: text().notNull().default('#111827'),
  colorAcento: text().notNull().default('#D4A373'),
  telefono: text(),
  direccion: text(),
  mapsUrl: text(),
  zonaHoraria: text().notNull().default('America/Mexico_City'),
  /** horario del local (informativo) */
  horario: jsonb().$type<HorarioSemanal>().notNull().default({}),
  /** phone_number_id de Meta asociado a este negocio */
  waPhoneNumberId: text(),
  config: jsonb().$type<ConfigNegocio>().notNull().default({}),
  /** datos de demostración (se pueden reiniciar) */
  esDemo: boolean().notNull().default(false),
  folios: jsonb().$type<Record<string, number>>().notNull().default({}),
  createdAt: createdAt(),
});

export const usuarios = barberia.table('usuario', {
  id: id(),
  negocioId: negocioId(),
  nombre: text().notNull(),
  email: text().notNull(),
  passwordHash: text().notNull(),
  rol: rolEnum().notNull(),
  activo: boolean().notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex().on(t.negocioId, t.email), index().on(t.email)]);

export const barberos = barberia.table('barbero', {
  id: id(),
  negocioId: negocioId(),
  nombre: text().notNull(),
  color: text().notNull().default('#2563EB'),
  horario: jsonb().$type<HorarioSemanal>().notNull().default({}),
  comisionTipo: tipoComisionEnum().notNull().default('PORCENTAJE'),
  /** PORCENTAJE: 0-100 · FIJO: centavos por servicio */
  comisionValor: integer().notNull().default(40),
  orden: integer().notNull().default(0),
  activo: boolean().notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index().on(t.negocioId)]);

/** Servicios y extras (esExtra). Los extras suman precio y tiempo. */
export const servicios = barberia.table('servicio', {
  id: id(),
  negocioId: negocioId(),
  nombre: text().notNull(),
  descripcion: text(),
  precioCents: integer().notNull(),
  duracionMin: integer().notNull(),
  esExtra: boolean().notNull().default(false),
  orden: integer().notNull().default(0),
  activo: boolean().notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index().on(t.negocioId)]);

/** Productos de venta (cera, shampoo…) */
export const productos = barberia.table('producto', {
  id: id(),
  negocioId: negocioId(),
  nombre: text().notNull(),
  precioCents: integer().notNull(),
  activo: boolean().notNull().default(true),
  orden: integer().notNull().default(0),
  createdAt: createdAt(),
}, (t) => [index().on(t.negocioId)]);

export const clientes = barberia.table('cliente', {
  id: id(),
  negocioId: negocioId(),
  telefono: text().notNull(),
  nombre: text(),
  notas: text(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex().on(t.negocioId, t.telefono)]);

export const citas = barberia.table('cita', {
  id: id(),
  negocioId: negocioId(),
  folio: text().notNull(),
  clienteId: text().notNull().references(() => clientes.id, { onDelete: 'restrict' }),
  barberoId: text().notNull().references(() => barberos.id, { onDelete: 'restrict' }),
  inicio: ts().notNull(),
  fin: ts().notNull(),
  duracionMin: integer().notNull(),
  estado: estadoCitaEnum().notNull().default('PENDIENTE'),
  /** WHATSAPP | RECEPCION | SIN_CITA */
  origen: text().notNull().default('WHATSAPP'),
  totalCents: integer().notNull().default(0),
  notas: text(),
  recordatorioDiaAt: ts(),
  recordatorio2hAt: ts(),
  confirmadaAt: ts(),
  llegadaAt: ts(),
  terminadaAt: ts(),
  canceladaAt: ts(),
  motivoCancelacion: text(),
  cobroId: text(),
  createdAt: createdAt(),
  updatedAt: ts().notNull().defaultNow().$onUpdate(() => new Date()),
}, (t) => [
  uniqueIndex().on(t.negocioId, t.folio),
  index().on(t.negocioId, t.inicio),
  index().on(t.barberoId, t.inicio),
  index().on(t.clienteId),
]);

export const citaServicios = barberia.table('cita_servicio', {
  id: id(),
  negocioId: negocioId(),
  citaId: text().notNull().references(() => citas.id, { onDelete: 'cascade' }),
  servicioId: text().references(() => servicios.id, { onDelete: 'set null' }),
  nombre: text().notNull(),
  precioCents: integer().notNull(),
  duracionMin: integer().notNull(),
  esExtra: boolean().notNull().default(false),
}, (t) => [index().on(t.citaId)]);

/** Bloqueos de horario (comida, permisos…) */
export const bloqueos = barberia.table('bloqueo', {
  id: id(),
  negocioId: negocioId(),
  barberoId: text().notNull().references(() => barberos.id, { onDelete: 'cascade' }),
  inicio: ts().notNull(),
  fin: ts().notNull(),
  motivo: text(),
  createdAt: createdAt(),
}, (t) => [index().on(t.barberoId, t.inicio)]);

export const conversaciones = barberia.table('conversacion', {
  id: id(),
  negocioId: negocioId(),
  telefono: text().notNull(),
  nombrePerfil: text(),
  estado: text().notNull().default('IDLE'),
  contexto: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  modoHumano: boolean().notNull().default(false),
  ultimoEntranteAt: ts(),
  noLeidos: integer().notNull().default(0),
  updatedAt: ts().notNull().defaultNow().$onUpdate(() => new Date()),
  createdAt: createdAt(),
}, (t) => [uniqueIndex().on(t.negocioId, t.telefono)]);

export const mensajes = barberia.table('mensaje', {
  id: id(),
  negocioId: negocioId(),
  conversacionId: text().notNull().references(() => conversaciones.id, { onDelete: 'cascade' }),
  /** IN | OUT */
  direccion: text().notNull(),
  tipo: text().notNull(),
  cuerpo: text().notNull().default(''),
  payload: jsonb(),
  waId: text(),
  /** queued | sent | delivered | read | failed | simulated | received */
  estado: text().notNull().default('sent'),
  error: text(),
  porHumano: boolean().notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index().on(t.conversacionId, t.createdAt), index().on(t.waId)]);

/** Avisos para la recepción (alguien pidió hablar, cita nueva, cancelación…) */
export const avisos = barberia.table('aviso', {
  id: id(),
  negocioId: negocioId(),
  tipo: text().notNull(),
  titulo: text().notNull(),
  cuerpo: text().notNull().default(''),
  conversacionId: text(),
  citaId: text(),
  leidoAt: ts(),
  createdAt: createdAt(),
}, (t) => [index().on(t.negocioId, t.createdAt)]);

export const cajas = barberia.table('caja', {
  id: id(),
  negocioId: negocioId(),
  folio: text().notNull(),
  abiertaPor: text().notNull(),
  fondoCents: integer().notNull(),
  contadoCents: integer(),
  esperadoCents: integer(),
  diferenciaCents: integer(),
  notas: text(),
  abiertaAt: createdAt(),
  cerradaAt: ts(),
}, (t) => [uniqueIndex().on(t.negocioId, t.folio)]);

export const movimientosCaja = barberia.table('movimiento_caja', {
  id: id(),
  negocioId: negocioId(),
  cajaId: text().notNull().references(() => cajas.id, { onDelete: 'cascade' }),
  /** ENTRADA | SALIDA */
  tipo: text().notNull(),
  montoCents: integer().notNull(),
  motivo: text().notNull(),
  usuario: text(),
  createdAt: createdAt(),
}, (t) => [index().on(t.cajaId)]);

export const cobros = barberia.table('cobro', {
  id: id(),
  negocioId: negocioId(),
  folio: text().notNull(),
  cajaId: text().references(() => cajas.id, { onDelete: 'set null' }),
  citaId: text(),
  clienteId: text(),
  subtotalCents: integer().notNull(),
  propinaCents: integer().notNull().default(0),
  propinaBarberoId: text(),
  totalCents: integer().notNull(),
  metodo: metodoPagoEnum().notNull(),
  recibidoCents: integer(),
  cambioCents: integer(),
  cobradoPor: text(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex().on(t.negocioId, t.folio), index().on(t.negocioId, t.createdAt), index().on(t.cajaId)]);

export const cobroLineas = barberia.table('cobro_linea', {
  id: id(),
  negocioId: negocioId(),
  cobroId: text().notNull().references(() => cobros.id, { onDelete: 'cascade' }),
  tipo: tipoLineaEnum().notNull(),
  refId: text(),
  nombre: text().notNull(),
  cantidad: integer().notNull().default(1),
  precioCents: integer().notNull(),
  totalCents: integer().notNull(),
  barberoId: text(),
  comisionCents: integer().notNull().default(0),
}, (t) => [index().on(t.cobroId), index().on(t.barberoId)]);

export type Negocio = typeof negocios.$inferSelect;
export type Barbero = typeof barberos.$inferSelect;
export type Servicio = typeof servicios.$inferSelect;
export type Cita = typeof citas.$inferSelect;
export type Conversacion = typeof conversaciones.$inferSelect;
export type Mensaje = typeof mensajes.$inferSelect;
export type Caja = typeof cajas.$inferSelect;
