CREATE SCHEMA IF NOT EXISTS "barberia";
--> statement-breakpoint
CREATE TYPE "barberia"."estado_cita" AS ENUM('PENDIENTE', 'CONFIRMADA', 'EN_CURSO', 'COMPLETADA', 'CANCELADA', 'NO_SE_PRESENTO');--> statement-breakpoint
CREATE TYPE "barberia"."metodo_pago" AS ENUM('EFECTIVO', 'TARJETA', 'TRANSFERENCIA');--> statement-breakpoint
CREATE TYPE "barberia"."rol" AS ENUM('DUENO', 'RECEPCION', 'BARBERO');--> statement-breakpoint
CREATE TYPE "barberia"."tipo_comision" AS ENUM('PORCENTAJE', 'FIJO');--> statement-breakpoint
CREATE TYPE "barberia"."tipo_linea" AS ENUM('SERVICIO', 'EXTRA', 'PRODUCTO');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."aviso" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"tipo" text NOT NULL,
	"titulo" text NOT NULL,
	"cuerpo" text DEFAULT '' NOT NULL,
	"conversacion_id" text,
	"cita_id" text,
	"leido_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."barbero" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"nombre" text NOT NULL,
	"color" text DEFAULT '#2563EB' NOT NULL,
	"horario" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"comision_tipo" "barberia"."tipo_comision" DEFAULT 'PORCENTAJE' NOT NULL,
	"comision_valor" integer DEFAULT 40 NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."bloqueo" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"barbero_id" text NOT NULL,
	"inicio" timestamp with time zone NOT NULL,
	"fin" timestamp with time zone NOT NULL,
	"motivo" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."caja" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"folio" text NOT NULL,
	"abierta_por" text NOT NULL,
	"fondo_cents" integer NOT NULL,
	"contado_cents" integer,
	"esperado_cents" integer,
	"diferencia_cents" integer,
	"notas" text,
	"abierta_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cerrada_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."cita_servicio" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"cita_id" text NOT NULL,
	"servicio_id" text,
	"nombre" text NOT NULL,
	"precio_cents" integer NOT NULL,
	"duracion_min" integer NOT NULL,
	"es_extra" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."cita" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"folio" text NOT NULL,
	"cliente_id" text NOT NULL,
	"barbero_id" text NOT NULL,
	"inicio" timestamp with time zone NOT NULL,
	"fin" timestamp with time zone NOT NULL,
	"duracion_min" integer NOT NULL,
	"estado" "barberia"."estado_cita" DEFAULT 'PENDIENTE' NOT NULL,
	"origen" text DEFAULT 'WHATSAPP' NOT NULL,
	"total_cents" integer DEFAULT 0 NOT NULL,
	"notas" text,
	"recordatorio_dia_at" timestamp with time zone,
	"recordatorio2h_at" timestamp with time zone,
	"confirmada_at" timestamp with time zone,
	"llegada_at" timestamp with time zone,
	"terminada_at" timestamp with time zone,
	"cancelada_at" timestamp with time zone,
	"motivo_cancelacion" text,
	"cobro_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."cliente" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"telefono" text NOT NULL,
	"nombre" text,
	"notas" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."cobro_linea" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"cobro_id" text NOT NULL,
	"tipo" "barberia"."tipo_linea" NOT NULL,
	"ref_id" text,
	"nombre" text NOT NULL,
	"cantidad" integer DEFAULT 1 NOT NULL,
	"precio_cents" integer NOT NULL,
	"total_cents" integer NOT NULL,
	"barbero_id" text,
	"comision_cents" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."cobro" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"folio" text NOT NULL,
	"caja_id" text,
	"cita_id" text,
	"cliente_id" text,
	"subtotal_cents" integer NOT NULL,
	"propina_cents" integer DEFAULT 0 NOT NULL,
	"propina_barbero_id" text,
	"total_cents" integer NOT NULL,
	"metodo" "barberia"."metodo_pago" NOT NULL,
	"recibido_cents" integer,
	"cambio_cents" integer,
	"cobrado_por" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."conversacion" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"telefono" text NOT NULL,
	"nombre_perfil" text,
	"estado" text DEFAULT 'IDLE' NOT NULL,
	"contexto" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"modo_humano" boolean DEFAULT false NOT NULL,
	"ultimo_entrante_at" timestamp with time zone,
	"no_leidos" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."mensaje" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"conversacion_id" text NOT NULL,
	"direccion" text NOT NULL,
	"tipo" text NOT NULL,
	"cuerpo" text DEFAULT '' NOT NULL,
	"payload" jsonb,
	"wa_id" text,
	"estado" text DEFAULT 'sent' NOT NULL,
	"error" text,
	"por_humano" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."movimiento_caja" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"caja_id" text NOT NULL,
	"tipo" text NOT NULL,
	"monto_cents" integer NOT NULL,
	"motivo" text NOT NULL,
	"usuario" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."negocio" (
	"id" text PRIMARY KEY NOT NULL,
	"nombre" text NOT NULL,
	"slug" text NOT NULL,
	"logo_url" text,
	"color_primario" text DEFAULT '#111827' NOT NULL,
	"color_acento" text DEFAULT '#D4A373' NOT NULL,
	"telefono" text,
	"direccion" text,
	"maps_url" text,
	"zona_horaria" text DEFAULT 'America/Mexico_City' NOT NULL,
	"horario" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"wa_phone_number_id" text,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"es_demo" boolean DEFAULT false NOT NULL,
	"folios" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "negocio_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."producto" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"nombre" text NOT NULL,
	"precio_cents" integer NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."servicio" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"nombre" text NOT NULL,
	"descripcion" text,
	"precio_cents" integer NOT NULL,
	"duracion_min" integer NOT NULL,
	"es_extra" boolean DEFAULT false NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "barberia"."usuario" (
	"id" text PRIMARY KEY NOT NULL,
	"negocio_id" text NOT NULL,
	"nombre" text NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"rol" "barberia"."rol" NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."aviso" ADD CONSTRAINT "aviso_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."barbero" ADD CONSTRAINT "barbero_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."bloqueo" ADD CONSTRAINT "bloqueo_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."bloqueo" ADD CONSTRAINT "bloqueo_barbero_id_barbero_id_fk" FOREIGN KEY ("barbero_id") REFERENCES "barberia"."barbero"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."caja" ADD CONSTRAINT "caja_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."cita_servicio" ADD CONSTRAINT "cita_servicio_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."cita_servicio" ADD CONSTRAINT "cita_servicio_cita_id_cita_id_fk" FOREIGN KEY ("cita_id") REFERENCES "barberia"."cita"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."cita_servicio" ADD CONSTRAINT "cita_servicio_servicio_id_servicio_id_fk" FOREIGN KEY ("servicio_id") REFERENCES "barberia"."servicio"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."cita" ADD CONSTRAINT "cita_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."cita" ADD CONSTRAINT "cita_cliente_id_cliente_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "barberia"."cliente"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."cita" ADD CONSTRAINT "cita_barbero_id_barbero_id_fk" FOREIGN KEY ("barbero_id") REFERENCES "barberia"."barbero"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."cliente" ADD CONSTRAINT "cliente_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."cobro_linea" ADD CONSTRAINT "cobro_linea_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."cobro_linea" ADD CONSTRAINT "cobro_linea_cobro_id_cobro_id_fk" FOREIGN KEY ("cobro_id") REFERENCES "barberia"."cobro"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."cobro" ADD CONSTRAINT "cobro_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."cobro" ADD CONSTRAINT "cobro_caja_id_caja_id_fk" FOREIGN KEY ("caja_id") REFERENCES "barberia"."caja"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."conversacion" ADD CONSTRAINT "conversacion_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."mensaje" ADD CONSTRAINT "mensaje_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."mensaje" ADD CONSTRAINT "mensaje_conversacion_id_conversacion_id_fk" FOREIGN KEY ("conversacion_id") REFERENCES "barberia"."conversacion"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."movimiento_caja" ADD CONSTRAINT "movimiento_caja_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."movimiento_caja" ADD CONSTRAINT "movimiento_caja_caja_id_caja_id_fk" FOREIGN KEY ("caja_id") REFERENCES "barberia"."caja"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."producto" ADD CONSTRAINT "producto_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."servicio" ADD CONSTRAINT "servicio_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "barberia"."usuario" ADD CONSTRAINT "usuario_negocio_id_negocio_id_fk" FOREIGN KEY ("negocio_id") REFERENCES "barberia"."negocio"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "aviso_negocio_id_created_at_index" ON "barberia"."aviso" USING btree ("negocio_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "barbero_negocio_id_index" ON "barberia"."barbero" USING btree ("negocio_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "bloqueo_barbero_id_inicio_index" ON "barberia"."bloqueo" USING btree ("barbero_id","inicio");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "caja_negocio_id_folio_index" ON "barberia"."caja" USING btree ("negocio_id","folio");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cita_servicio_cita_id_index" ON "barberia"."cita_servicio" USING btree ("cita_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "cita_negocio_id_folio_index" ON "barberia"."cita" USING btree ("negocio_id","folio");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cita_negocio_id_inicio_index" ON "barberia"."cita" USING btree ("negocio_id","inicio");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cita_barbero_id_inicio_index" ON "barberia"."cita" USING btree ("barbero_id","inicio");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cita_cliente_id_index" ON "barberia"."cita" USING btree ("cliente_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "cliente_negocio_id_telefono_index" ON "barberia"."cliente" USING btree ("negocio_id","telefono");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cobro_linea_cobro_id_index" ON "barberia"."cobro_linea" USING btree ("cobro_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cobro_linea_barbero_id_index" ON "barberia"."cobro_linea" USING btree ("barbero_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "cobro_negocio_id_folio_index" ON "barberia"."cobro" USING btree ("negocio_id","folio");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cobro_negocio_id_created_at_index" ON "barberia"."cobro" USING btree ("negocio_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cobro_caja_id_index" ON "barberia"."cobro" USING btree ("caja_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "conversacion_negocio_id_telefono_index" ON "barberia"."conversacion" USING btree ("negocio_id","telefono");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mensaje_conversacion_id_created_at_index" ON "barberia"."mensaje" USING btree ("conversacion_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mensaje_wa_id_index" ON "barberia"."mensaje" USING btree ("wa_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "movimiento_caja_caja_id_index" ON "barberia"."movimiento_caja" USING btree ("caja_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "producto_negocio_id_index" ON "barberia"."producto" USING btree ("negocio_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "servicio_negocio_id_index" ON "barberia"."servicio" USING btree ("negocio_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "usuario_negocio_id_email_index" ON "barberia"."usuario" USING btree ("negocio_id","email");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "usuario_email_index" ON "barberia"."usuario" USING btree ("email");