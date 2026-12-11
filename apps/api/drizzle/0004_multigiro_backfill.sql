-- Multi-giro (Fase 2): business_id en las tablas hijas, COMPATIBLE HACIA ATRÁS.
-- 1) Se llena con el negocio de la tabla padre (backfill).
-- 2) Un trigger lo llena en cada INSERT/UPDATE si no viene, así el código existente no cambia.
-- No se borra ni se modifica ningún dato existente fuera de esta columna nueva.
CREATE OR REPLACE FUNCTION rh_llenar_business_id() RETURNS trigger AS $$
DECLARE padre_id text;
BEGIN
  IF NEW.business_id IS NULL THEN
    padre_id := to_jsonb(NEW) ->> TG_ARGV[1];
    IF padre_id IS NOT NULL THEN
      EXECUTE format('SELECT business_id FROM %I WHERE id = $1', TG_ARGV[0]) INTO NEW.business_id USING padre_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
UPDATE "push_subscription" h SET "business_id" = p."business_id" FROM "app_user" p WHERE h."user_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "user_id" ON "push_subscription" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('app_user', 'user_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "push_subscription_business_id_idx" ON "push_subscription" ("business_id");
--> statement-breakpoint
UPDATE "refresh_token" h SET "business_id" = p."business_id" FROM "app_user" p WHERE h."user_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "user_id" ON "refresh_token" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('app_user', 'user_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "refresh_token_business_id_idx" ON "refresh_token" ("business_id");
--> statement-breakpoint
UPDATE "user_area" h SET "business_id" = p."business_id" FROM "app_user" p WHERE h."user_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "user_id" ON "user_area" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('app_user', 'user_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_area_business_id_idx" ON "user_area" ("business_id");
--> statement-breakpoint
UPDATE "message" h SET "business_id" = p."business_id" FROM "conversation" p WHERE h."conversation_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "conversation_id" ON "message" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('conversation', 'conversation_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "message_business_id_idx" ON "message" ("business_id");
--> statement-breakpoint
UPDATE "requisition_item" h SET "business_id" = p."business_id" FROM "requisition" p WHERE h."requisition_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "requisition_id" ON "requisition_item" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('requisition', 'requisition_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "requisition_item_business_id_idx" ON "requisition_item" ("business_id");
--> statement-breakpoint
UPDATE "supply_area" h SET "business_id" = p."business_id" FROM "supply" p WHERE h."supply_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "supply_id" ON "supply_area" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('supply', 'supply_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "supply_area_business_id_idx" ON "supply_area" ("business_id");
--> statement-breakpoint
UPDATE "address" h SET "business_id" = p."business_id" FROM "customer" p WHERE h."customer_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "customer_id" ON "address" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('customer', 'customer_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "address_business_id_idx" ON "address" ("business_id");
--> statement-breakpoint
UPDATE "coupon_use" h SET "business_id" = p."business_id" FROM "coupon" p WHERE h."coupon_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "coupon_id" ON "coupon_use" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('coupon', 'coupon_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "coupon_use_business_id_idx" ON "coupon_use" ("business_id");
--> statement-breakpoint
UPDATE "delivery_zone" h SET "business_id" = p."business_id" FROM "branch" p WHERE h."branch_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "branch_id" ON "delivery_zone" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('branch', 'branch_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "delivery_zone_business_id_idx" ON "delivery_zone" ("business_id");
--> statement-breakpoint
UPDATE "modifier" h SET "business_id" = p."business_id" FROM "modifier_group" p WHERE h."group_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "group_id" ON "modifier" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('modifier_group', 'group_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "modifier_business_id_idx" ON "modifier" ("business_id");
--> statement-breakpoint
UPDATE "order_item" h SET "business_id" = p."business_id" FROM "delivery_order" p WHERE h."order_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "order_id" ON "order_item" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('delivery_order', 'order_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_item_business_id_idx" ON "order_item" ("business_id");
--> statement-breakpoint
UPDATE "product_branch" h SET "business_id" = p."business_id" FROM "product" p WHERE h."product_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "product_id" ON "product_branch" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('product', 'product_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "product_branch_business_id_idx" ON "product_branch" ("business_id");
--> statement-breakpoint
UPDATE "product_modifier_group" h SET "business_id" = p."business_id" FROM "product" p WHERE h."product_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "product_id" ON "product_modifier_group" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('product', 'product_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "product_modifier_group_business_id_idx" ON "product_modifier_group" ("business_id");
--> statement-breakpoint
UPDATE "wa_message" h SET "business_id" = p."business_id" FROM "wa_conversation" p WHERE h."conversation_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "conversation_id" ON "wa_message" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('wa_conversation', 'conversation_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wa_message_business_id_idx" ON "wa_message" ("business_id");
--> statement-breakpoint
UPDATE "cash_movement" h SET "business_id" = p."business_id" FROM "cash_session" p WHERE h."cash_session_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "cash_session_id" ON "cash_movement" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('cash_session', 'cash_session_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cash_movement_business_id_idx" ON "cash_movement" ("business_id");
--> statement-breakpoint
UPDATE "dining_table" h SET "business_id" = p."business_id" FROM "dining_area" p WHERE h."dining_area_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "dining_area_id" ON "dining_table" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('dining_area', 'dining_area_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "dining_table_business_id_idx" ON "dining_table" ("business_id");
--> statement-breakpoint
UPDATE "pos_payment" h SET "business_id" = p."business_id" FROM "pos_ticket" p WHERE h."ticket_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "ticket_id" ON "pos_payment" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('pos_ticket', 'ticket_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pos_payment_business_id_idx" ON "pos_payment" ("business_id");
--> statement-breakpoint
UPDATE "pos_ticket_item" h SET "business_id" = p."business_id" FROM "pos_ticket" p WHERE h."ticket_id" = p."id" AND h."business_id" IS NULL;
--> statement-breakpoint
CREATE TRIGGER "rh_business_id" BEFORE INSERT OR UPDATE OF "ticket_id" ON "pos_ticket_item" FOR EACH ROW EXECUTE FUNCTION rh_llenar_business_id('pos_ticket', 'ticket_id');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pos_ticket_item_business_id_idx" ON "pos_ticket_item" ("business_id");
