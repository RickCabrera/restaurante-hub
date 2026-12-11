import { Inject, Injectable, Logger, Module, OnApplicationBootstrap } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { LoggerModule } from 'nestjs-pino';
import { DbModule } from '../../db/db.module';
import { loadEnv } from '../../config/env';
import { BDB, BDb, barberiaDbProvider } from './db/barberia-db';
import { NegocioService } from './negocio.service';
import { AgendaService } from './agenda.service';
import { CajaService } from './caja.service';
import { BarberiaWa } from './whatsapp/barberia-wa.service';
import { BarberiaBotService } from './whatsapp/barberia-bot.service';
import { RecordatoriosService } from './whatsapp/recordatorios.service';
import { BarberiaGuard } from './auth/barberia-auth';
import {
  BarberiaAgendaController, BarberiaAuthController, BarberiaCajaController, BarberiaConfigController, BarberiaHealthController, BarberiaWhatsappController,
} from './barberia.controllers';
import { asegurarDemo, reiniciarDemo } from './demo/seed';
import { Cron } from '@nestjs/schedule';
import { eq } from 'drizzle-orm';
import { negocios } from './db/schema';

/** Cada mañana regenera la agenda del negocio DEMO para que siempre tenga citas "de hoy" (los negocios reales no se tocan). */
@Injectable()
export class DemoDiaria {
  private readonly log = new Logger('DemoDiaria');
  constructor(@Inject(BDB) private readonly db: BDb) {}
  @Cron('0 6 * * *', { timeZone: 'America/Mexico_City' })
  async refrescar() {
    if (process.env.NODE_ENV === 'test') return;
    for (const n of await this.db.query.negocios.findMany({ where: eq(negocios.esDemo, true) })) {
      try {
        const r = await reiniciarDemo(this.db, n.id);
        this.log.log(`Demo ${n.slug} regenerada: ${r.citas} citas, ${r.cobros} cobros`);
      } catch (e) {
        this.log.warn(`Demo ${n.slug}: ${(e as Error).message}`);
      }
    }
  }
}

/** Módulo de la barbería: agenda, panel de turnos, caja/comisiones, bot de citas y recordatorios. */
@Module({
  providers: [barberiaDbProvider, NegocioService, AgendaService, CajaService, BarberiaWa, BarberiaBotService, RecordatoriosService, BarberiaGuard, DemoDiaria],
  controllers: [BarberiaAuthController, BarberiaAgendaController, BarberiaCajaController, BarberiaConfigController, BarberiaWhatsappController],
  exports: [BDB, NegocioService, AgendaService, BarberiaWa],
})
export class BarberiaModule {}

/** Al arrancar el servicio de barbería: crea el negocio demo si no existe. */
@Injectable()
class BarberiaArranque implements OnApplicationBootstrap {
  private readonly log = new Logger('Barberia');
  constructor(@Inject(BDB) private readonly db: BDb) {}
  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      const n = await asegurarDemo(this.db);
      this.log.log(`Negocio listo: ${n.nombre} (${n.slug})${n.esDemo ? ' · demo' : ''}`);
    } catch (e) {
      this.log.error(`No se pudo preparar la demo: ${(e as Error).message}`);
    }
  }
}

const env = loadEnv();

/**
 * App del SERVICIO de barbería (APP_VERTICAL=barberia, Fase 1). Separado a propósito:
 * no carga los módulos del restaurante (cron, colas de Redis, impresión), así no duplica ni roba trabajos
 * del servicio de delivery aunque compartan Postgres.
 */
@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
        redact: ['req.headers.authorization', 'req.headers.cookie'],
        autoLogging: { ignore: (req) => req.url === '/api/health' },
        customProps: () => ({ app: 'barberia-api' }),
      },
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    ScheduleModule.forRoot(),
    DbModule,
    BarberiaModule,
  ],
  controllers: [BarberiaHealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }, BarberiaArranque],
})
export class BarberiaAppModule {}
