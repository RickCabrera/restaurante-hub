// Enrutador de WhatsApp (NÚCLEO multi-giro).
// Cada mensaje entrante se asigna al negocio dueño del número que lo recibió (business.wa_phone_number_id)
// y se manda al flujo de su giro (restaurante → bot de pedidos, barbería → bot de citas, …).
// Sin número registrado se usa el negocio por defecto (DEFAULT_BUSINESS_SLUG), igual que antes.
import { Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { InjectDb, Db } from '../../db/db.module';
import { businesses } from '../../db/schema';
import { SettingsService } from '../../settings/settings.service';
import type { InboundEvent, StatusEvent, WebhookEvent } from '../../modules/whatsapp/webhook-parser';

export type Negocio = typeof businesses.$inferSelect;
export type ManejadorMensaje = (negocio: Negocio, e: InboundEvent) => Promise<void>;
export type ManejadorEstado = (e: StatusEvent) => Promise<void>;

@Injectable()
export class WaRouter {
  private readonly log = new Logger('WaRouter');
  private readonly porGiro = new Map<string, ManejadorMensaje>();
  private readonly estados: ManejadorEstado[] = [];

  constructor(@InjectDb() private readonly db: Db, private readonly settings: SettingsService) {}

  /** Cada módulo de giro registra su flujo al iniciar. */
  registrar(tipoNegocio: string, fn: ManejadorMensaje) {
    this.porGiro.set(tipoNegocio, fn);
  }

  registrarEstados(fn: ManejadorEstado) {
    this.estados.push(fn);
  }

  /** Negocio dueño del número; si no hay, el negocio por defecto. */
  async negocioDe(phoneNumberId: string | null): Promise<Negocio | null> {
    if (phoneNumberId) {
      const b = await this.db.query.businesses.findFirst({ where: eq(businesses.waPhoneNumberId, phoneNumberId) });
      if (b) return b;
    }
    return this.settings.getBySlug().catch(() => null);
  }

  /** Reparte los eventos del webhook. Devuelve cuántos se recibieron. */
  async despachar(events: WebhookEvent[]): Promise<number> {
    let n = 0;
    for (const e of events) {
      try {
        if (e.type === 'status') {
          for (const h of this.estados) await h(e);
          n++;
          continue;
        }
        const negocio = await this.negocioDe(e.phoneNumberId);
        if (!negocio) {
          this.log.warn(`Mensaje para ${e.phoneNumberId ?? 'número desconocido'} sin negocio asignado`);
          continue;
        }
        const h = this.porGiro.get(negocio.tipoNegocio) ?? this.porGiro.get('restaurante');
        if (!h) {
          this.log.warn(`Sin flujo de WhatsApp para el giro "${negocio.tipoNegocio}"`);
          continue;
        }
        await h(negocio, e);
        n++;
      } catch (err) {
        this.log.error(`Enrutando WhatsApp: ${(err as Error).message}`);
      }
    }
    return n;
  }
}
