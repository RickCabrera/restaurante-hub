// Módulo BARBERÍA dentro de la plataforma unificada (Fase 2).
// Reutiliza del núcleo: business (negocio), app_user (usuarios), customer (clientes),
// wa_conversation / wa_message (WhatsApp) y cash_session / cash_movement (caja y cortes X/Z).
// Aquí solo viven las tablas propias del giro, todas con business_id.
import { boolean, index, integer, jsonb, pgEnum, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { businesses, createdAt, id, ts } from './core';
import { customers } from './delivery';
import { cashSessions } from './printing-pos';

export const brbEstadoCitaEnum = pgEnum('brb_estado_cita', ['PENDIENTE', 'CONFIRMADA', 'EN_CURSO', 'COMPLETADA', 'CANCELADA', 'NO_SE_PRESENTO']);
export const brbMetodoPagoEnum = pgEnum('brb_metodo_pago', ['EFECTIVO', 'TARJETA', 'TRANSFERENCIA']);
export const brbTipoLineaEnum = pgEnum('brb_tipo_linea', ['SERVICIO', 'EXTRA', 'PRODUCTO']);
export const brbTipoComisionEnum = pgEnum('brb_tipo_comision', ['PORCENTAJE', 'FIJO']);

const negocioId = () => text('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' });

export const brbBarberos = pgTable('brb_barbero', {
  id: id(),
  negocioId: negocioId(),
  nombre: text().notNull(),
  color: text().notNull().default('#2563EB'),
  horario: jsonb().$type<Record<string, { de: string; a: string }[]>>().notNull().default({}),
  comisionTipo: brbTipoComisionEnum().notNull().default('PORCENTAJE'),
  comisionValor: integer().notNull().default(40),
  orden: integer().notNull().default(0),
  activo: boolean().notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index().on(t.negocioId)]);

export const brbServicios = pgTable('brb_servicio', {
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

export const brbProductos = pgTable('brb_producto', {
  id: id(),
  negocioId: negocioId(),
  nombre: text().notNull(),
  precioCents: integer().notNull(),
  activo: boolean().notNull().default(true),
  orden: integer().notNull().default(0),
  createdAt: createdAt(),
}, (t) => [index().on(t.negocioId)]);

export const brbCitas = pgTable('brb_cita', {
  id: id(),
  negocioId: negocioId(),
  folio: text().notNull(),
  clienteId: text().notNull().references(() => customers.id, { onDelete: 'restrict' }),
  barberoId: text().notNull().references(() => brbBarberos.id, { onDelete: 'restrict' }),
  inicio: ts().notNull(),
  fin: ts().notNull(),
  duracionMin: integer().notNull(),
  estado: brbEstadoCitaEnum().notNull().default('PENDIENTE'),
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

export const brbCitaServicios = pgTable('brb_cita_servicio', {
  id: id(),
  negocioId: negocioId(),
  citaId: text().notNull().references(() => brbCitas.id, { onDelete: 'cascade' }),
  servicioId: text().references(() => brbServicios.id, { onDelete: 'set null' }),
  nombre: text().notNull(),
  precioCents: integer().notNull(),
  duracionMin: integer().notNull(),
  esExtra: boolean().notNull().default(false),
}, (t) => [index().on(t.citaId)]);

export const brbBloqueos = pgTable('brb_bloqueo', {
  id: id(),
  negocioId: negocioId(),
  barberoId: text().notNull().references(() => brbBarberos.id, { onDelete: 'cascade' }),
  inicio: ts().notNull(),
  fin: ts().notNull(),
  motivo: text(),
  createdAt: createdAt(),
}, (t) => [index().on(t.barberoId, t.inicio)]);

export const brbAvisos = pgTable('brb_aviso', {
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

export const brbCobros = pgTable('brb_cobro', {
  id: id(),
  negocioId: negocioId(),
  folio: text().notNull(),
  cajaId: text().references(() => cashSessions.id, { onDelete: 'set null' }),
  citaId: text(),
  clienteId: text(),
  subtotalCents: integer().notNull(),
  propinaCents: integer().notNull().default(0),
  propinaBarberoId: text(),
  totalCents: integer().notNull(),
  metodo: brbMetodoPagoEnum().notNull(),
  recibidoCents: integer(),
  cambioCents: integer(),
  cobradoPor: text(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex().on(t.negocioId, t.folio), index().on(t.negocioId, t.createdAt), index().on(t.cajaId)]);

export const brbCobroLineas = pgTable('brb_cobro_linea', {
  id: id(),
  negocioId: negocioId(),
  cobroId: text().notNull().references(() => brbCobros.id, { onDelete: 'cascade' }),
  tipo: brbTipoLineaEnum().notNull(),
  refId: text(),
  nombre: text().notNull(),
  cantidad: integer().notNull().default(1),
  precioCents: integer().notNull(),
  totalCents: integer().notNull(),
  barberoId: text(),
  comisionCents: integer().notNull().default(0),
}, (t) => [index().on(t.cobroId), index().on(t.barberoId)]);
