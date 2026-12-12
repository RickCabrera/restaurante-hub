// Envío de WhatsApp de la barbería. Reutiliza el traductor a Meta del cliente de delivery (toMetaPayload).
// Sin WHATSAPP_TOKEN o sin número del negocio → MODO SIMULADOR: el mensaje se guarda y el simulador lo muestra.
import { Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { loadEnv } from '../../../config/env';
import { hmacSha256Hex, safeEqual } from '../../../common/utils/crypto';
import { describeOutgoing, normalizePhone, toMetaPayload, type OutgoingWa } from '../../../whatsapp/client/whatsapp.client';
import { BDb, InjectBDb } from '../db/barberia-db';
import { avisos, Conversacion, conversaciones, mensajes, Negocio } from '../db/schema';

@Injectable()
export class BarberiaWa {
  private readonly log = new Logger('BarberiaWa');
  private readonly env = loadEnv();

  constructor(@InjectBDb() private readonly db: BDb) {}

  /** Número de Meta del negocio (o el global del servicio). */
  numero(n: Negocio): string | null {
    return n.waPhoneNumberId || this.env.WHATSAPP_PHONE_NUMBER_ID || null;
  }

  simulado(n?: Negocio | null): boolean {
    return !this.env.WHATSAPP_TOKEN || !(n ? this.numero(n) : this.env.WHATSAPP_PHONE_NUMBER_ID);
  }

  verifySignature(rawBody: Buffer | undefined, header: string | undefined): boolean {
    const secret = this.env.WHATSAPP_APP_SECRET;
    if (!secret) return !this.env.WHATSAPP_TOKEN;
    if (!rawBody || !header?.startsWith('sha256=')) return false;
    return safeEqual(header.slice(7), hmacSha256Hex(secret, rawBody));
  }

  async upsertConversacion(nid: string, telefono: string, perfil: string | null): Promise<Conversacion> {
    const tel = normalizePhone(telefono);
    const [c] = await this.db
      .insert(conversaciones)
      .values({ negocioId: nid, telefono: tel, nombrePerfil: perfil })
      .onConflictDoUpdate({ target: [conversaciones.negocioId, conversaciones.telefono], set: perfil ? { nombrePerfil: perfil } : { telefono: tel } })
      .returning();
    return c;
  }

  async registrarEntrante(c: Conversacion, i: { tipo: string; cuerpo: string; payload?: unknown; waId?: string | null }) {
    const [m] = await this.db
      .insert(mensajes)
      .values({ negocioId: c.negocioId, conversacionId: c.id, direccion: 'IN', tipo: i.tipo, cuerpo: i.cuerpo, payload: (i.payload ?? null) as never, waId: i.waId ?? null, estado: 'received' })
      .returning();
    await this.db.update(conversaciones).set({ ultimoEntranteAt: new Date(), noLeidos: sql`${conversaciones.noLeidos} + 1` }).where(eq(conversaciones.id, c.id));
    return m;
  }

  /** Envía y guarda en el historial. Nunca lanza: si Meta falla queda como `failed`. */
  /** opts.porHumano = id del usuario que respondió a mano */
  async enviar(n: Negocio, c: Conversacion, msg: OutgoingWa, opts: { porHumano?: string | null } = {}) {
    const simulado = this.simulado(n);
    const [m] = await this.db
      .insert(mensajes)
      .values({
        negocioId: n.id, conversacionId: c.id, direccion: 'OUT', tipo: msg.kind, cuerpo: describeOutgoing(msg), payload: msg as never,
        estado: simulado ? 'simulated' : 'queued', enviadoPor: opts.porHumano ?? null,
      })
      .returning();
    if (simulado) return m;
    try {
      const body = { messaging_product: 'whatsapp', recipient_type: 'individual', to: normalizePhone(c.telefono), ...toMetaPayload(msg, this.env.WHATSAPP_TEMPLATE_LANG) };
      const res = await fetch(`https://graph.facebook.com/${this.env.WHATSAPP_API_VERSION}/${this.numero(n)}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) throw new Error(json?.error?.message ?? `HTTP ${res.status}`);
      const [u] = await this.db.update(mensajes).set({ estado: 'sent', waId: json?.messages?.[0]?.id ?? null }).where(eq(mensajes.id, m.id)).returning();
      return u;
    } catch (e) {
      this.log.warn(`No se pudo enviar a ${c.telefono}: ${(e as Error).message}`);
      const [u] = await this.db.update(mensajes).set({ estado: 'failed', error: (e as Error).message }).where(eq(mensajes.id, m.id)).returning();
      return u;
    }
  }

  async actualizarEstado(waId: string, estado: string, error: string | null) {
    await this.db.update(mensajes).set({ estado, error }).where(eq(mensajes.waId, waId));
  }

  async marcarLeido(waId: string, n: Negocio) {
    if (this.simulado(n) || waId.startsWith('sim_')) return;
    await fetch(`https://graph.facebook.com/${this.env.WHATSAPP_API_VERSION}/${this.numero(n)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', status: 'read', message_id: waId }),
    }).catch(() => undefined);
  }

  // ---------------------------------------------------------------- bandeja
  async conversaciones(nid: string) {
    return this.db.query.conversaciones.findMany({
      where: eq(conversaciones.negocioId, nid),
      orderBy: [desc(conversaciones.modoHumano), desc(conversaciones.updatedAt)],
      limit: 100,
    });
  }

  async conversacion(nid: string, id: string) {
    return this.db.query.conversaciones.findFirst({ where: and(eq(conversaciones.negocioId, nid), eq(conversaciones.id, id)) });
  }

  async conversacionPorTelefono(nid: string, telefono: string) {
    return this.db.query.conversaciones.findFirst({ where: and(eq(conversaciones.negocioId, nid), eq(conversaciones.telefono, normalizePhone(telefono))) });
  }

  async mensajes(convId: string, despuesDe?: Date | null) {
    const rows = await this.db.query.mensajes.findMany({
      where: and(eq(mensajes.conversacionId, convId), despuesDe ? gt(mensajes.createdAt, despuesDe) : undefined),
      orderBy: [desc(mensajes.createdAt)],
      limit: 300,
    });
    return rows.reverse().map((m) => ({ ...m, cuerpo: m.cuerpo ?? '', porHumano: !!m.enviadoPor }));
  }

  async aviso(nid: string, a: { tipo: string; titulo: string; cuerpo?: string; conversacionId?: string | null; citaId?: string | null }) {
    await this.db.insert(avisos).values({ negocioId: nid, tipo: a.tipo, titulo: a.titulo, cuerpo: a.cuerpo ?? '', conversacionId: a.conversacionId ?? null, citaId: a.citaId ?? null });
  }
}
