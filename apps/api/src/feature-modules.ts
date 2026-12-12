// Registro de módulos de negocio.
// Giro RESTAURANTE: A (requisiciones) · B (delivery + WhatsApp) · Impresión/KDS · C (POS)
// Giro BARBERÍA: agenda, turnos, caja con comisiones, bot de citas, recordatorios
import type { Type } from '@nestjs/common';
import { RequisitionsModule } from './modules/requisitions/requisitions.module';
import { DeliveryModule } from './modules/delivery/delivery.module';
import { WhatsappModule } from './modules/whatsapp/whatsapp.module';
import { PrintingModule } from './modules/printing/printing.module';
import { PosModule } from './modules/pos/pos.module';
import { BarberiaModule } from './modules/barberia/barberia.module';

export const FEATURE_MODULES: Type<unknown>[] = [RequisitionsModule, DeliveryModule, WhatsappModule, PrintingModule, PosModule, BarberiaModule];
