// Recordatorios automáticos: el día anterior (a la hora configurada) y 2 horas antes, con botones Confirmar / Cancelar.
// Son mensajes iniciados por el negocio → van como PLANTILLAS aprobadas por Meta (fuera de la ventana de 24 h).
// En modo simulador se guardan y se muestran en el simulador con el texto ya llenado.
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { and, eq, gt, inArray, isNull, lt } from 'drizzle-orm';
import { BDb, InjectBDb } from '../db/barberia-db';
import { barberos, Cita, citas, clientes, negocios, Negocio } from '../db/schema';
import { NegocioService } from '../negocio.service';
import { BarberiaWa } from './barberia-wa.service';
import { addDays, dateKey, diaLargo, horaTexto, localParts, zoned } from '../logic/tiempo';
import type { OutgoingWa } from '../../../whatsapp/client/whatsapp.client';

/** Plantillas a registrar en Meta (categoría UTILITY, idioma es_MX). Texto EXACTO. */
export const PLANTILLAS = {
  recordatorio_cita_dia: {
    cuerpo: 'Hola {{1}} 👋 Te recordamos tu cita en {{2}} mañana {{3}} a las {{4}} con {{5}}. ¿Nos confirmas tu asistencia?',
    botones: ['Confirmar', 'Cancelar cita'],
    ejemplo: ['Carlos', 'Barbería Don Chuy', 'viernes 12 de diciembre', '4:30 pm', 'Toño'],
  },
  recordatorio_cita_2h: {
    cuerpo: 'Hola {{1}}, tu cita en {{2}} es hoy a las {{3}} con {{4}} ✂️ ¡Te esperamos! Si no vas a poder llegar, avísanos con un toque.',
    botones: ['Confirmar', 'Cancelar cita'],
    ejemplo: ['Carlos', 'Barbería Don Chuy', '4:30 pm', 'Toño'],
  },
  cita_agendada: {
    cuerpo: 'Hola {{1}} ✂️ Tu cita en {{2}} quedó agendada para el {{3}} a las {{4}} con {{5}}. Folio: {{6}}. Si necesitas cambiarla, escríbenos por aquí.',
    botones: [] as string[],
    ejemplo: ['Carlos', 'Barbería Don Chuy', 'viernes 12 de diciembre', '4:30 pm', 'Toño', 'CITA-000123'],
  },
} as const;

export type NombrePlantilla = keyof typeof PLANTILLAS;

export function plantilla(nombre: NombrePlantilla, params: string[], citaId?: string): OutgoingWa {
  const p = PLANTILLAS[nombre];
  const preview = p.cuerpo.replace(/\{\{(\d+)\}\}/g, (_, i: string) => params[Number(i) - 1] ?? '');
  const quickReplies = citaId && p.botones.length ? [{ id: `rc:${citaId}`, title: p.botones[0] }, { id: `rx:${citaId}`, title: p.botones[1] }] : undefined;
  return { kind: 'template', name: nombre, params, preview, ...(quickReplies ? { quickReplies } : {}) };
}

@Injectable()
export class RecordatoriosService {
  private readonly log = new Logger('Recordatorios');
  private corriendo = false;

  constructor(
    @InjectBDb() private readonly db: BDb,
    private readonly negocio: NegocioService,
    private readonly wa: BarberiaWa,
  ) {}

  @Cron('*/1 * * * *')
  async tick() {
    if (this.corriendo || process.env.NODE_ENV === 'test') return;
    this.corriendo = true;
    try {
      for (const n of await this.db.query.negocios.findMany({ where: eq(negocios.tipoNegocio, 'barberia') })) await this.revisar(n, new Date());
    } catch (e) {
      this.log.warn(`Recordatorios: ${(e as Error).message}`);
    } finally {
      this.corriendo = false;
    }
  }

  /** Envía los recordatorios que tocan en este momento. Devuelve cuántos mandó. */
  async revisar(n: Negocio, now: Date): Promise<{ dia: number; dosHoras: number }> {
    const cfg = this.negocio.config(n);
    const tz = n.zonaHoraria;
    const hoy = dateKey(now, tz);
    let dia = 0;
    let dosHoras = 0;
    // Día anterior: citas de mañana, a partir de la hora configurada
    if (localParts(now, tz).hh >= cfg.recordatorioHora) {
      const manana = addDays(hoy, 1);
      const rows = await this.db.query.citas.findMany({
        where: and(
          eq(citas.negocioId, n.id), inArray(citas.estado, ['PENDIENTE', 'CONFIRMADA']), isNull(citas.recordatorioDiaAt),
          gt(citas.inicio, zoned(manana, '00:00', tz)), lt(citas.inicio, zoned(addDays(manana, 1), '00:00', tz)),
        ),
      });
      for (const c of rows) {
        // si la agendó después de la hora del recordatorio, ya tiene su confirmación fresca
        if (dateKey(c.createdAt, tz) === hoy && localParts(c.createdAt, tz).hh >= cfg.recordatorioHora) {
          await this.db.update(citas).set({ recordatorioDiaAt: now }).where(eq(citas.id, c.id));
          continue;
        }
        if (await this.enviar(n, c, 'recordatorio_cita_dia', now)) dia++;
      }
    }
    // 2 horas antes
    const rows2 = await this.db.query.citas.findMany({
      where: and(eq(citas.negocioId, n.id), inArray(citas.estado, ['PENDIENTE', 'CONFIRMADA']), isNull(citas.recordatorio2hAt), gt(citas.inicio, now), lt(citas.inicio, new Date(now.getTime() + 2 * 3_600_000))),
    });
    for (const c of rows2) {
      if (c.createdAt.getTime() > c.inicio.getTime() - 2 * 3_600_000) {
        await this.db.update(citas).set({ recordatorio2hAt: now }).where(eq(citas.id, c.id));
        continue;
      }
      if (await this.enviar(n, c, 'recordatorio_cita_2h', now)) dosHoras++;
    }
    return { dia, dosHoras };
  }

  async enviar(n: Negocio, c: Cita, cual: NombrePlantilla, now = new Date()): Promise<boolean> {
    const cli = await this.db.query.clientes.findFirst({ where: eq(clientes.id, c.clienteId) });
    const b = await this.db.query.barberos.findFirst({ where: eq(barberos.id, c.barberoId) });
    if (!cli) return false;
    const tz = n.zonaHoraria;
    const nombre = cli.nombre?.split(' ')[0] || 'qué tal';
    const params =
      cual === 'recordatorio_cita_dia'
        ? [nombre, n.nombre, diaLargo(dateKey(c.inicio, tz)), horaTexto(c.inicio, tz), b?.nombre ?? 'tu barbero']
        : cual === 'recordatorio_cita_2h'
          ? [nombre, n.nombre, horaTexto(c.inicio, tz), b?.nombre ?? 'tu barbero']
          : [nombre, n.nombre, diaLargo(dateKey(c.inicio, tz)), horaTexto(c.inicio, tz), b?.nombre ?? 'tu barbero', c.folio];
    const conv = await this.wa.upsertConversacion(n.id, cli.telefono, null);
    const m = await this.wa.enviar(n, conv, plantilla(cual, params, cual === 'cita_agendada' ? undefined : c.id));
    if (cual === 'recordatorio_cita_dia') await this.db.update(citas).set({ recordatorioDiaAt: now }).where(eq(citas.id, c.id));
    if (cual === 'recordatorio_cita_2h') await this.db.update(citas).set({ recordatorio2hAt: now }).where(eq(citas.id, c.id));
    return m.estado !== 'failed';
  }
}

