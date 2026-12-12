// Esquema que usa el módulo de barbería en la plataforma UNIFICADA (Fase 2).
// - Tablas propias del giro (brb_*): definidas en src/db/schema/barberia.ts (migraciones del núcleo).
// - Tablas del NÚCLEO que se reutilizan: business, app_user, customer, wa_conversation, wa_message,
//   cash_session y cash_movement. Aquí se "ven" con nombres en español sobre las MISMAS columnas,
//   para no duplicar datos ni código. Estas vistas no generan migraciones.
import { boolean, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { cashMovementTypeEnum, roleEnum, waDirectionEnum } from '../../../db/schema/enums';
import {
  brbAvisos, brbBarberos, brbBloqueos, brbCitas, brbCitaServicios, brbCobroLineas, brbCobros, brbProductos, brbServicios,
} from '../../../db/schema/barberia';
import { createId } from '@paralleldrive/cuid2';
import type { HorarioSemanal } from '../logic/agenda';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/** Configuración propia del giro barbería (business.config_giro). */
export interface ConfigNegocio {
  limiteCancelHoras?: number;
  pasoMin?: number;
  anticipacionMin?: number;
  recordatorioHora?: number;
  textos?: { saludo?: string; despedida?: string; humano?: string };
  whatsappRecepcion?: string | null;
}

// ---------------------------------------------------------------- núcleo (mismas tablas)
export const negocios = pgTable('business', {
  id: text('id').primaryKey().$defaultFn(() => createId()),
  nombre: text('name').notNull(),
  slug: text('slug').notNull(),
  logoUrl: text('logo_url'),
  colorPrimario: text('primary_color').notNull().default('#111827'),
  colorAcento: text('accent_color').notNull().default('#C8A165'),
  telefono: text('phone'),
  direccion: text('address'),
  mapsUrl: text('maps_url'),
  zonaHoraria: text('timezone').notNull().default('America/Mexico_City'),
  horario: jsonb('horario').$type<HorarioSemanal>().notNull().default({}),
  waPhoneNumberId: text('wa_phone_number_id'),
  config: jsonb('config_giro').$type<ConfigNegocio>().notNull().default({}),
  esDemo: boolean('es_demo').notNull().default(false),
  folios: jsonb('folio_counters').$type<Record<string, number>>().notNull().default({}),
  tipoNegocio: text('tipo_negocio').notNull().default('restaurante'),
  settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const usuarios = pgTable('app_user', {
  id: text('id').primaryKey().$defaultFn(() => createId()),
  negocioId: text('business_id').notNull(),
  nombre: text('name').notNull(),
  email: text('email'),
  passwordHash: text('password_hash'),
  rol: roleEnum('role').notNull(),
  avatarColor: text('avatar_color').notNull().default('#264653'),
  activo: boolean('active').notNull().default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const clientes = pgTable('customer', {
  id: text('id').primaryKey().$defaultFn(() => createId()),
  negocioId: text('business_id').notNull(),
  telefono: text('phone').notNull(),
  nombre: text('name'),
  notas: text('notes'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const conversaciones = pgTable('wa_conversation', {
  id: text('id').primaryKey().$defaultFn(() => createId()),
  negocioId: text('business_id').notNull(),
  telefono: text('phone').notNull(),
  nombrePerfil: text('profile_name'),
  estado: text('state').notNull().default('IDLE'),
  contexto: jsonb('context').$type<Record<string, unknown>>().notNull().default({}),
  modoHumano: boolean('human_mode').notNull().default(false),
  desdeHumano: ts('human_since'),
  ultimoEntranteAt: ts('last_inbound_at'),
  noLeidos: integer('unread_count').notNull().default(0),
  updatedAt: ts('last_message_at').$onUpdate(() => new Date()),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const mensajes = pgTable('wa_message', {
  id: text('id').primaryKey().$defaultFn(() => createId()),
  negocioId: text('business_id'),
  conversacionId: text('conversation_id').notNull(),
  direccion: waDirectionEnum('direction').notNull(),
  tipo: text('kind').notNull(),
  cuerpo: text('body'),
  payload: jsonb('payload'),
  waId: text('wa_message_id'),
  estado: text('status'),
  error: text('error'),
  /** usuario que respondió a mano (null = bot) */
  enviadoPor: text('sent_by_user_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const cajas = pgTable('cash_session', {
  id: text('id').primaryKey().$defaultFn(() => createId()),
  negocioId: text('business_id').notNull(),
  folio: text('folio').notNull(),
  /** id del usuario que abrió la caja */
  abiertaPor: text('cashier_id').notNull(),
  fondoCents: integer('opening_cents').notNull(),
  contadoCents: integer('counted_cents'),
  esperadoCents: integer('expected_cents'),
  diferenciaCents: integer('difference_cents'),
  notas: text('notes'),
  abiertaAt: ts('opened_at').notNull().defaultNow(),
  cerradaAt: ts('closed_at'),
});

export const movimientosCaja = pgTable('cash_movement', {
  id: text('id').primaryKey().$defaultFn(() => createId()),
  negocioId: text('business_id'),
  cajaId: text('cash_session_id').notNull(),
  tipo: cashMovementTypeEnum('type').notNull(),
  montoCents: integer('amount_cents').notNull(),
  motivo: text('reason').notNull(),
  fuente: text('source').notNull().default('MANUAL'),
  usuario: text('created_by_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------- tablas del giro
export const barberos = brbBarberos;
export const servicios = brbServicios;
export const productos = brbProductos;
export const citas = brbCitas;
export const citaServicios = brbCitaServicios;
export const bloqueos = brbBloqueos;
export const avisos = brbAvisos;
export const cobros = brbCobros;
export const cobroLineas = brbCobroLineas;

export type Negocio = typeof negocios.$inferSelect;
export type Barbero = typeof barberos.$inferSelect;
export type Servicio = typeof servicios.$inferSelect;
export type Cita = typeof citas.$inferSelect;
export type Conversacion = typeof conversaciones.$inferSelect;
export type Mensaje = typeof mensajes.$inferSelect;
export type Caja = typeof cajas.$inferSelect;
