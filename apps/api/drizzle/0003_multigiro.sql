CREATE TYPE "public"."brb_estado_cita" AS ENUM('PENDIENTE', 'CONFIRMADA', 'EN_CURSO', 'COMPLETADA', 'CANCELADA', 'NO_SE_PRESENTO');--> statement-breakpoint
CREATE TYPE "public"."brb_metodo_pago" AS ENUM('EFECTIVO', 'TARJETA', 'TRANSFERENCIA');--> statement-breakpoint
CREATE TYPE "public"."brb_tipo_comision" AS ENUM('PORCENTAJE', 'FIJO');--> statement-breakpoint
CREATE TYPE "public"."brb_tipo_linea" AS ENUM('SERVICIO', 'EXTRA', 'PRODUCTO');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "brb_aviso" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"tipo" text NOT NULL,
	"titulo" text NOT NULL,
	"cuerpo" text DEFAULT '' NOT NULL,
	"conversacion_id" text,
	"cita_id" text,
	"leido_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "brb_barbero" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"nombre" text NOT NULL,
	"color" text DEFAULT '#2563EB' NOT NULL,
	"horario" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"comision_tipo" "brb_tipo_comision" DEFAULT 'PORCENTAJE' NOT NULL,
	"comision_valor" integer DEFAULT 40 NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "brb_bloqueo" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"barbero_id" text NOT NULL,
	"inicio" timestamp with time zone NOT NULL,
	"fin" timestamp with time zone NOT NULL,
	"motivo" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "brb_cita_servicio" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"cita_id" text NOT NULL,
	"servicio_id" text,
	"nombre" text NOT NULL,
	"precio_cents" integer NOT NULL,
	"duracion_min" integer NOT NULL,
	"es_extra" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "brb_cita" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"folio" text NOT NULL,
	"cliente_id" text NOT NULL,
	"barbero_id" text NOT NULL,
	"inicio" timestamp with time zone NOT NULL,
	"fin" timestamp with time zone NOT NULL,
	"duracion_min" integer NOT NULL,
	"estado" "brb_estado_cita" DEFAULT 'PENDIENTE' NOT NULL,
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
CREATE TABLE IF NOT EXISTS "brb_cobro_linea" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"cobro_id" text NOT NULL,
	"tipo" "brb_tipo_linea" NOT NULL,
	"ref_id" text,
	"nombre" text NOT NULL,
	"cantidad" integer DEFAULT 1 NOT NULL,
	"precio_cents" integer NOT NULL,
	"total_cents" integer NOT NULL,
	"barbero_id" text,
	"comision_cents" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "brb_cobro" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"folio" text NOT NULL,
	"caja_id" text,
	"cita_id" text,
	"cliente_id" text,
	"subtotal_cents" integer NOT NULL,
	"propina_cents" integer DEFAULT 0 NOT NULL,
	"propina_barbero_id" text,
	"total_cents" integer NOT NULL,
	"metodo" "brb_metodo_pago" NOT NULL,
	"recibido_cents" integer,
	"cambio_cents" integer,
	"cobrado_por" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "brb_producto" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"nombre" text NOT NULL,
	"precio_cents" integer NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "brb_servicio" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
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
ALTER TABLE "business" ADD COLUMN "tipo_negocio" text DEFAULT 'restaurante' NOT NULL;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "wa_phone_number_id" text;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "horario" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "maps_url" text;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "config_giro" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "es_demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "push_subscription" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "refresh_token" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "user_area" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "requisition_item" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "supply_area" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "address" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "coupon_use" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "delivery_zone" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "modifier" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "order_item" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "product_branch" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "product_modifier_group" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "wa_message" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "cash_movement" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "dining_table" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "pos_payment" ADD COLUMN "business_id" text;--> statement-breakpoint
ALTER TABLE "pos_ticket_item" ADD COLUMN "business_id" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_aviso" ADD CONSTRAINT "brb_aviso_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_barbero" ADD CONSTRAINT "brb_barbero_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_bloqueo" ADD CONSTRAINT "brb_bloqueo_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_bloqueo" ADD CONSTRAINT "brb_bloqueo_barbero_id_brb_barbero_id_fk" FOREIGN KEY ("barbero_id") REFERENCES "public"."brb_barbero"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_cita_servicio" ADD CONSTRAINT "brb_cita_servicio_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_cita_servicio" ADD CONSTRAINT "brb_cita_servicio_cita_id_brb_cita_id_fk" FOREIGN KEY ("cita_id") REFERENCES "public"."brb_cita"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_cita_servicio" ADD CONSTRAINT "brb_cita_servicio_servicio_id_brb_servicio_id_fk" FOREIGN KEY ("servicio_id") REFERENCES "public"."brb_servicio"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_cita" ADD CONSTRAINT "brb_cita_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_cita" ADD CONSTRAINT "brb_cita_cliente_id_customer_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."customer"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_cita" ADD CONSTRAINT "brb_cita_barbero_id_brb_barbero_id_fk" FOREIGN KEY ("barbero_id") REFERENCES "public"."brb_barbero"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_cobro_linea" ADD CONSTRAINT "brb_cobro_linea_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_cobro_linea" ADD CONSTRAINT "brb_cobro_linea_cobro_id_brb_cobro_id_fk" FOREIGN KEY ("cobro_id") REFERENCES "public"."brb_cobro"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_cobro" ADD CONSTRAINT "brb_cobro_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_cobro" ADD CONSTRAINT "brb_cobro_caja_id_cash_session_id_fk" FOREIGN KEY ("caja_id") REFERENCES "public"."cash_session"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_producto" ADD CONSTRAINT "brb_producto_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "brb_servicio" ADD CONSTRAINT "brb_servicio_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brb_aviso_business_id_created_at_index" ON "brb_aviso" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brb_barbero_business_id_index" ON "brb_barbero" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brb_bloqueo_barbero_id_inicio_index" ON "brb_bloqueo" USING btree ("barbero_id","inicio");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brb_cita_servicio_cita_id_index" ON "brb_cita_servicio" USING btree ("cita_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "brb_cita_business_id_folio_index" ON "brb_cita" USING btree ("business_id","folio");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brb_cita_business_id_inicio_index" ON "brb_cita" USING btree ("business_id","inicio");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brb_cita_barbero_id_inicio_index" ON "brb_cita" USING btree ("barbero_id","inicio");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brb_cita_cliente_id_index" ON "brb_cita" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brb_cobro_linea_cobro_id_index" ON "brb_cobro_linea" USING btree ("cobro_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brb_cobro_linea_barbero_id_index" ON "brb_cobro_linea" USING btree ("barbero_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "brb_cobro_business_id_folio_index" ON "brb_cobro" USING btree ("business_id","folio");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brb_cobro_business_id_created_at_index" ON "brb_cobro" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brb_cobro_caja_id_index" ON "brb_cobro" USING btree ("caja_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brb_producto_business_id_index" ON "brb_producto" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "brb_servicio_business_id_index" ON "brb_servicio" USING btree ("business_id");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "push_subscription" ADD CONSTRAINT "push_subscription_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "refresh_token" ADD CONSTRAINT "refresh_token_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_area" ADD CONSTRAINT "user_area_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "message" ADD CONSTRAINT "message_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "requisition_item" ADD CONSTRAINT "requisition_item_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "supply_area" ADD CONSTRAINT "supply_area_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "address" ADD CONSTRAINT "address_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "coupon_use" ADD CONSTRAINT "coupon_use_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "delivery_zone" ADD CONSTRAINT "delivery_zone_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "modifier" ADD CONSTRAINT "modifier_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "order_item" ADD CONSTRAINT "order_item_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "product_branch" ADD CONSTRAINT "product_branch_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "product_modifier_group" ADD CONSTRAINT "product_modifier_group_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "wa_message" ADD CONSTRAINT "wa_message_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "cash_movement" ADD CONSTRAINT "cash_movement_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "dining_table" ADD CONSTRAINT "dining_table_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pos_payment" ADD CONSTRAINT "pos_payment_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pos_ticket_item" ADD CONSTRAINT "pos_ticket_item_business_id_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
ALTER TABLE "business" ADD CONSTRAINT "business_waPhoneNumberId_unique" UNIQUE("wa_phone_number_id");