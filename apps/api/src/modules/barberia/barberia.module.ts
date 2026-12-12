import { Inject, Injectable, Logger, Module, OnApplicationBootstrap, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { and, eq } from 'drizzle-orm';
import { loadEnv } from '../../config/env';
import { WaRouter } from '../../whatsapp/router/wa-router.service';
import type { Inbound } from '../whatsapp/bot/types';
import { BDB, BDb, barberiaDbProvider } from './db/barberia-db';
import { negocios } from './db/schema';
import { NegocioService } from './negocio.service';
import { AgendaService } from './agenda.service';
import { CajaService } from './caja.service';
import { BarberiaWa } from './whatsapp/barberia-wa.service';
import { BarberiaBotService } from './whatsapp/barberia-bot.service';
import { RecordatoriosService } from './whatsapp/recordatorios.service';
import { BarberiaGuard } from './auth/barberia-auth';
import { BarberiaAgendaController, BarberiaAuthController, BarberiaCajaController, BarberiaConfigController, BarberiaWhatsappController } from './barberia.controllers';
import { asegurarDemo, reiniciarDemo } from './demo/seed';

/** Conecta el giro barbería al enrutador de WhatsApp del núcleo y prepara la demo si se pide. */
@Injectable()
export class BarberiaArranque implements OnModuleInit, OnApplicationBootstrap {
  private readonly log = new Logger('Barberia');
  constructor(
    @Inject(BDB) private readonly db: BDb,
    private readonly router: WaRouter,
    private readonly negocio: NegocioService,
    private readonly bot: BarberiaBotService,
  ) {}

  onModuleInit() {
    this.router.registrar('barberia', async (b, e) => {
      const n = await this.negocio.get(b.id);
      const inbound: Inbound = e.buttonPayload ? { kind: 'button', id: e.buttonPayload, title: e.body } : e.inbound;
      await this.bot.procesar(n, { from: e.from, perfil: e.profileName, waId: e.waMessageId, inbound, tipo: e.metaType, cuerpo: e.body });
    });
  }

  /** BARBERIA_DEMO=true: crea la barbería demo si no existe (instalaciones nuevas). */
  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test' || !loadEnv().BARBERIA_DEMO) return;
    try {
      const n = await asegurarDemo(this.db);
      this.log.log(`Barbería demo lista: ${n.nombre} (${n.slug})`);
    } catch (e) {
      this.log.error(`No se pudo preparar la demo: ${(e as Error).message}`);
    }
  }
}

/** Cada mañana regenera la agenda de las barberías DEMO para que siempre tengan citas "de hoy" (los negocios reales no se tocan). */
@Injectable()
export class DemoDiaria {
  private readonly log = new Logger('DemoDiaria');
  constructor(@Inject(BDB) private readonly db: BDb) {}
  @Cron('0 6 * * *', { timeZone: 'America/Mexico_City' })
  async refrescar() {
    if (process.env.NODE_ENV === 'test') return;
    for (const n of await this.db.query.negocios.findMany({ where: and(eq(negocios.esDemo, true), eq(negocios.tipoNegocio, 'barberia')) })) {
      try {
        const r = await reiniciarDemo(this.db, n.id);
        this.log.log(`Demo ${n.slug} regenerada: ${r.citas} citas, ${r.cobros} cobros`);
      } catch (e) {
        this.log.warn(`Demo ${n.slug}: ${(e as Error).message}`);
      }
    }
  }
}

/** Giro BARBERÍA: agenda, panel de turnos, caja con comisiones, bot de citas y recordatorios. */
@Module({
  providers: [barberiaDbProvider, NegocioService, AgendaService, CajaService, BarberiaWa, BarberiaBotService, RecordatoriosService, BarberiaGuard, BarberiaArranque, DemoDiaria],
  controllers: [BarberiaAuthController, BarberiaAgendaController, BarberiaCajaController, BarberiaConfigController, BarberiaWhatsappController],
  exports: [BDB, NegocioService, AgendaService, BarberiaWa],
})
export class BarberiaModule {}
