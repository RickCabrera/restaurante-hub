import { Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { loadEnv } from '../../config/env';
import { BDb, BDbOrTx, InjectBDb } from './db/barberia-db';
import { ConfigNegocio, negocios, Negocio } from './db/schema';
import type { HorarioSemanal } from './logic/agenda';
import { diaNombre } from './logic/tiempo';

export const CONFIG_DEFAULT: Required<Omit<ConfigNegocio, 'textos' | 'whatsappRecepcion'>> & { textos: Required<NonNullable<ConfigNegocio['textos']>>; whatsappRecepcion: string | null } = {
  limiteCancelHoras: 2,
  pasoMin: 15,
  anticipacionMin: 30,
  recordatorioHora: 18,
  textos: {
    saludo: '¡Qué onda! 👋 Bienvenido a *{negocio}* 💈\nSoy el asistente virtual: te agendo tu cita en un minuto, a la hora que sea.',
    despedida: '¡Gracias! ¿Algo más? 🙌',
    humano: 'Va, ya le avisé a la recepción 🙋 En un momento te escriben por aquí. (Mientras, el asistente se pausa).',
  },
  whatsappRecepcion: null,
};

export type ConfigCompleta = typeof CONFIG_DEFAULT;

@Injectable()
export class NegocioService {
  constructor(@InjectBDb() private readonly db: BDb) {}

  async get(nid: string): Promise<Negocio> {
    const n = await this.db.query.negocios.findFirst({ where: eq(negocios.id, nid) });
    if (!n) throw new NotFoundException('El negocio no existe');
    return n;
  }

  /** Barbería por slug; sin slug, la de BARBERIA_SLUG o la primera barbería que exista. */
  async porSlug(slug?: string | null): Promise<Negocio | null> {
    const esBarberia = eq(negocios.tipoNegocio, 'barberia');
    if (slug) return (await this.db.query.negocios.findFirst({ where: and(eq(negocios.slug, slug), esBarberia) })) ?? null;
    return this.porDefecto();
  }

  async porDefecto(): Promise<Negocio | null> {
    const esBarberia = eq(negocios.tipoNegocio, 'barberia');
    const slug = loadEnv().BARBERIA_SLUG;
    return (await this.db.query.negocios.findFirst({ where: and(eq(negocios.slug, slug), esBarberia) })) ?? (await this.db.query.negocios.findFirst({ where: esBarberia })) ?? null;
  }

  config(n: Negocio): ConfigCompleta {
    const c = n.config ?? {};
    const textos = { ...CONFIG_DEFAULT.textos, ...(c.textos ?? {}) };
    for (const k of Object.keys(textos) as (keyof typeof textos)[]) textos[k] = (textos[k] || CONFIG_DEFAULT.textos[k]).replace(/\{negocio\}/g, n.nombre);
    return { ...CONFIG_DEFAULT, ...c, textos, whatsappRecepcion: c.whatsappRecepcion ?? null } as ConfigCompleta;
  }

  /** Siguiente folio: CITA-000001, COB-000001, CAJ-000001 (atómico). */
  async folio(tx: BDbOrTx, nid: string, prefijo: 'CITA' | 'COB' | 'CAJ'): Promise<string> {
    const r = await tx.execute<{ n: number }>(sql`
      update business
         set folio_counters = jsonb_set(folio_counters, ${`{${prefijo}}`}::text[], to_jsonb(coalesce((folio_counters->>${prefijo})::int, 0) + 1))
       where id = ${nid}
   returning (folio_counters->>${prefijo})::int as n`);
    const n = Number(r.rows[0]?.n ?? 1);
    return `${prefijo}-${String(n).padStart(6, '0')}`;
  }
}

/** "Lun a Vie: 10:00–20:00 · Sáb: 9:00–18:00 · Dom: cerrado" */
export function horarioTexto(h: HorarioSemanal): string {
  const orden = [1, 2, 3, 4, 5, 6, 0];
  const txt = (d: number) => (h[String(d)] ?? []).map((t) => `${t.de}–${t.a}`).join(', ') || 'cerrado';
  const grupos: { desde: number; hasta: number; t: string }[] = [];
  for (const d of orden) {
    const t = txt(d);
    const g = grupos[grupos.length - 1];
    if (g && g.t === t) g.hasta = d;
    else grupos.push({ desde: d, hasta: d, t });
  }
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
  return grupos.map((g) => `${cap(diaNombre(g.desde, true))}${g.desde !== g.hasta ? ` a ${diaNombre(g.hasta, true)}` : ''}: ${g.t}`).join('\n');
}
