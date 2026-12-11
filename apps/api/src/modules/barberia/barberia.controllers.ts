// Endpoints de la barbería: /api/barberia/*
import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Headers, HttpCode, Logger, Param, Patch, Post, Query, Req, Res, UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { and, asc, eq, ilike, or, desc, isNull, inArray } from 'drizzle-orm';
import { Public } from '../../common/decorators';
import { zbody } from '../../common/pipes/zod.pipe';
import { loadEnv } from '../../config/env';
import { normalizePhone } from '../../whatsapp/client/whatsapp.client';
import { parseMetaWebhook } from '../whatsapp/webhook-parser';
import type { Inbound } from '../whatsapp/bot/types';
import { BDb, InjectBDb } from './db/barberia-db';
import { avisos, barberos, clientes, negocios, productos, servicios, usuarios } from './db/schema';
import { ConSesion, firmarSesion, Sesion, SesionBarberia } from './auth/barberia-auth';
import { AgendaService } from './agenda.service';
import { CajaService } from './caja.service';
import { CONFIG_DEFAULT, horarioTexto, NegocioService } from './negocio.service';
import { BarberiaBotService } from './whatsapp/barberia-bot.service';
import { BarberiaWa } from './whatsapp/barberia-wa.service';
import { PLANTILLAS, RecordatoriosService } from './whatsapp/recordatorios.service';
import { reiniciarDemo } from './demo/seed';
import { ESTADOS_CITA, tramosDelDia } from './logic/agenda';
import { dateKey, zoned } from './logic/tiempo';

const Dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');
const Hhmm = z.string().regex(/^\d{2}:\d{2}$/, 'Hora inválida (HH:MM)');
const Horario = z.record(z.enum(['0', '1', '2', '3', '4', '5', '6']), z.array(z.object({ de: Hhmm, a: Hhmm })).max(4));
const csv = (s?: string) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : []);

// ============================================================== sesión
@Controller('barberia')
export class BarberiaAuthController {
  constructor(@InjectBDb() private readonly db: BDb, private readonly negocio: NegocioService) {}

  /** Marca, colores y si es demo (pantalla de inicio de sesión). */
  @Public()
  @Get('public/info')
  async info() {
    const n = await this.negocio.porDefecto();
    if (!n) return null;
    return { nombre: n.nombre, logoUrl: n.logoUrl, colorPrimario: n.colorPrimario, colorAcento: n.colorAcento, esDemo: n.esDemo, demo: n.esDemo ? { email: 'recepcion@barberia.demo', password: 'demo1234' } : null };
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('auth/login')
  @HttpCode(200)
  async login(@Body(zbody(z.object({ email: z.string().email('Correo inválido'), password: z.string().min(1) }))) dto: { email: string; password: string }) {
    const u = await this.db.query.usuarios.findFirst({ where: and(eq(usuarios.email, dto.email.toLowerCase().trim()), eq(usuarios.activo, true)) });
    if (!u || !(await bcrypt.compare(dto.password, u.passwordHash))) throw new UnauthorizedException('Correo o contraseña incorrectos');
    const n = await this.negocio.get(u.negocioId);
    return { token: firmarSesion({ sub: u.id, nid: u.negocioId, rol: u.rol, nombre: u.nombre }), usuario: { id: u.id, nombre: u.nombre, rol: u.rol, email: u.email }, negocio: this.vistaNegocio(n) };
  }

  @ConSesion()
  @Get('auth/me')
  async me(@Sesion() s: SesionBarberia) {
    const n = await this.negocio.get(s.nid);
    return { usuario: { id: s.sub, nombre: s.nombre, rol: s.rol }, negocio: this.vistaNegocio(n) };
  }

  private vistaNegocio(n: Awaited<ReturnType<NegocioService['get']>>) {
    return { id: n.id, nombre: n.nombre, slug: n.slug, logoUrl: n.logoUrl, colorPrimario: n.colorPrimario, colorAcento: n.colorAcento, esDemo: n.esDemo, zonaHoraria: n.zonaHoraria, telefono: n.telefono, direccion: n.direccion };
  }
}

// ============================================================== agenda / panel de la recepción
const CrearCitaSchema = z.object({
  telefono: z.string().min(8, 'Teléfono inválido').max(20),
  nombre: z.string().trim().min(1, 'Escribe el nombre').max(80),
  servicioIds: z.array(z.string()).min(1, 'Elige al menos un servicio'),
  barbero: z.string().min(1),
  inicio: z.string().datetime({ offset: true }).optional(),
  /** cliente sin cita: empieza ahora y queda "en curso" */
  ahora: z.boolean().optional(),
  notas: z.string().max(300).optional(),
  notificar: z.boolean().optional(),
});

@Controller('barberia')
export class BarberiaAgendaController {
  constructor(
    @InjectBDb() private readonly db: BDb,
    private readonly negocio: NegocioService,
    private readonly agenda: AgendaService,
    private readonly recordatorios: RecordatoriosService,
  ) {}

  /** Agenda del día por barbero (carriles), con horario, bloqueos y citas. */
  @ConSesion()
  @Get('agenda')
  async dia(@Sesion() s: SesionBarberia, @Query('dia') diaQ?: string) {
    const n = await this.negocio.get(s.nid);
    const dia = diaQ && /^\d{4}-\d{2}-\d{2}$/.test(diaQ) ? diaQ : dateKey(new Date(), n.zonaHoraria);
    const bs = await this.db.query.barberos.findMany({ where: and(eq(barberos.negocioId, s.nid), eq(barberos.activo, true)), orderBy: [asc(barberos.orden), asc(barberos.nombre)] });
    const [citas, bloqueos] = await Promise.all([this.agenda.delDia(s.nid, dia), this.agenda.bloqueosDelDia(s.nid, dia)]);
    return {
      dia,
      hoy: dateKey(new Date(), n.zonaHoraria),
      ahora: new Date().toISOString(),
      barberos: bs.map((b) => ({
        id: b.id, nombre: b.nombre, color: b.color,
        tramos: tramosDelDia(b.horario, dia, n.zonaHoraria).map((t) => ({ inicio: t.inicio.toISOString(), fin: t.fin.toISOString() })),
        bloqueos: bloqueos.filter((x) => x.barberoId === b.id),
      })),
      citas,
    };
  }

  @ConSesion()
  @Get('dias')
  async dias(@Sesion() s: SesionBarberia, @Query('barbero') barbero = 'ANY', @Query('servicios') sv?: string) {
    const n = await this.negocio.get(s.nid);
    return this.agenda.dias(n, { duracionMin: await this.duracion(s.nid, csv(sv)), barbero }, 14);
  }

  @ConSesion()
  @Get('disponibilidad')
  async disponibilidad(@Sesion() s: SesionBarberia, @Query('dia') dia: string, @Query('barbero') barbero = 'ANY', @Query('servicios') sv?: string, @Query('excluir') excluir?: string) {
    if (!dia) throw new BadRequestException('Falta el día');
    const n = await this.negocio.get(s.nid);
    // la recepción puede agendar con 0 min de anticipación
    const now = new Date(Date.now() - this.negocio.config(n).anticipacionMin * 60_000);
    return this.agenda.horarios(n, { dia, duracionMin: await this.duracion(s.nid, csv(sv)), barbero, excluirCita: excluir }, now);
  }

  private async duracion(nid: string, ids: string[]) {
    if (!ids.length) return 30;
    const ss = await this.db.query.servicios.findMany({ where: and(eq(servicios.negocioId, nid), inArray(servicios.id, ids)) });
    return Math.max(15, ss.reduce((s, x) => s + x.duracionMin, 0));
  }

  @ConSesion()
  @Post('citas')
  async crear(@Sesion() s: SesionBarberia, @Body(zbody(CrearCitaSchema)) dto: z.infer<typeof CrearCitaSchema>) {
    if (!dto.inicio && !dto.ahora) throw new BadRequestException('Elige la hora');
    const n = await this.negocio.get(s.nid);
    let inicio = dto.ahora ? new Date() : new Date(dto.inicio!);
    if (dto.ahora) inicio = new Date(Math.floor(inicio.getTime() / 60_000) * 60_000);
    const c = await this.agenda.crear(s.nid, {
      servicioIds: dto.servicioIds, barbero: dto.barbero, inicio, telefono: dto.telefono, nombre: dto.nombre, notas: dto.notas ?? null,
      origen: dto.ahora ? 'SIN_CITA' : 'RECEPCION', estado: dto.ahora ? 'EN_CURSO' : 'CONFIRMADA', forzarHorario: true,
    });
    if (dto.notificar && !dto.ahora) await this.recordatorios.enviar(n, c, 'cita_agendada').catch(() => undefined);
    return (await this.agenda.vista([c]))[0];
  }

  @ConSesion()
  @Patch('citas/:id/estado')
  async estado(@Sesion() s: SesionBarberia, @Param('id') id: string, @Body(zbody(z.object({ estado: z.enum(ESTADOS_CITA) }))) dto: { estado: (typeof ESTADOS_CITA)[number] }) {
    const c = dto.estado === 'CANCELADA' ? await this.agenda.cancelar(s.nid, id, { motivo: `Cancelada por ${s.nombre}` }) : await this.agenda.cambiarEstado(s.nid, id, dto.estado);
    return (await this.agenda.vista([c]))[0];
  }

  @ConSesion()
  @Post('citas/:id/reagendar')
  @HttpCode(200)
  async reagendar(@Sesion() s: SesionBarberia, @Param('id') id: string, @Body(zbody(z.object({ inicio: z.string().datetime({ offset: true }), barbero: z.string() }))) dto: { inicio: string; barbero: string }) {
    const c = await this.agenda.reagendar(s.nid, id, { inicio: new Date(dto.inicio), barbero: dto.barbero }, { forzarHorario: true });
    return (await this.agenda.vista([c]))[0];
  }

  @ConSesion()
  @Get('clientes')
  async clientes(@Sesion() s: SesionBarberia, @Query('q') q = '') {
    const t = q.trim();
    if (t.length < 2) return [];
    const digits = t.replace(/\D/g, '');
    return this.db.query.clientes.findMany({
      where: and(eq(clientes.negocioId, s.nid), or(ilike(clientes.nombre, `%${t}%`), digits.length >= 3 ? ilike(clientes.telefono, `%${digits}%`) : undefined)),
      limit: 8,
    });
  }

  @ConSesion()
  @Post('bloqueos')
  async bloquear(
    @Sesion() s: SesionBarberia,
    @Body(zbody(z.object({ barberoId: z.string(), dia: Dia, de: Hhmm, a: Hhmm, motivo: z.string().max(80).optional() }))) dto: { barberoId: string; dia: string; de: string; a: string; motivo?: string },
  ) {
    const n = await this.negocio.get(s.nid);
    return this.agenda.bloquear(s.nid, { barberoId: dto.barberoId, inicio: zoned(dto.dia, dto.de, n.zonaHoraria), fin: zoned(dto.dia, dto.a, n.zonaHoraria), motivo: dto.motivo ?? null });
  }

  @ConSesion()
  @Delete('bloqueos/:id')
  quitarBloqueo(@Sesion() s: SesionBarberia, @Param('id') id: string) {
    return this.agenda.quitarBloqueo(s.nid, id);
  }

  @ConSesion()
  @Get('avisos')
  async avisos(@Sesion() s: SesionBarberia) {
    const rows = await this.db.query.avisos.findMany({ where: eq(avisos.negocioId, s.nid), orderBy: [desc(avisos.createdAt)], limit: 40 });
    return { avisos: rows, sinLeer: rows.filter((a) => !a.leidoAt).length };
  }

  @ConSesion()
  @Post('avisos/leer')
  @HttpCode(200)
  async leer(@Sesion() s: SesionBarberia) {
    await this.db.update(avisos).set({ leidoAt: new Date() }).where(and(eq(avisos.negocioId, s.nid), isNull(avisos.leidoAt)));
    return { ok: true };
  }
}

// ============================================================== caja / POS / reportes
const CobrarSchema = z.object({
  citaId: z.string().optional().nullable(),
  extras: z.array(z.object({ tipo: z.enum(['PRODUCTO', 'SERVICIO']), refId: z.string(), cantidad: z.number().int().min(1).max(50), barberoId: z.string().optional().nullable() })).optional(),
  propinaCents: z.number().int().min(0).max(1_000_000).optional(),
  propinaBarberoId: z.string().optional().nullable(),
  metodo: z.enum(['EFECTIVO', 'TARJETA', 'TRANSFERENCIA']),
  recibidoCents: z.number().int().min(0).optional().nullable(),
});

@Controller('barberia')
export class BarberiaCajaController {
  constructor(private readonly caja: CajaService, private readonly agenda: AgendaService, private readonly negocio: NegocioService) {}

  @ConSesion('RECEPCION')
  @Get('caja')
  async actual(@Sesion() s: SesionBarberia) {
    const c = await this.caja.abierta(s.nid);
    return { abierta: c, resumen: c ? await this.caja.resumen(s.nid, c.id) : null, porCobrar: await this.agenda.porCobrar(s.nid) };
  }

  @ConSesion('RECEPCION')
  @Post('caja/abrir')
  abrir(@Sesion() s: SesionBarberia, @Body(zbody(z.object({ fondoCents: z.number().int().min(0) }))) dto: { fondoCents: number }) {
    return this.caja.abrir(s.nid, s, dto.fondoCents);
  }

  @ConSesion('RECEPCION')
  @Post('caja/:id/movimiento')
  movimiento(@Sesion() s: SesionBarberia, @Param('id') id: string, @Body(zbody(z.object({ tipo: z.enum(['ENTRADA', 'SALIDA']), montoCents: z.number().int().min(1), motivo: z.string().trim().min(2).max(120) }))) dto: { tipo: 'ENTRADA' | 'SALIDA'; montoCents: number; motivo: string }) {
    return this.caja.movimiento(s.nid, id, s, dto);
  }

  @ConSesion('RECEPCION')
  @Get('caja/:id/corte-x')
  corteX(@Sesion() s: SesionBarberia, @Param('id') id: string) {
    return this.caja.resumen(s.nid, id);
  }

  @ConSesion('RECEPCION')
  @Post('caja/:id/cerrar')
  @HttpCode(200)
  cerrar(@Sesion() s: SesionBarberia, @Param('id') id: string, @Body(zbody(z.object({ contadoCents: z.number().int().min(0), notas: z.string().max(300).optional() }))) dto: { contadoCents: number; notas?: string }) {
    return this.caja.cerrar(s.nid, id, dto.contadoCents, dto.notas);
  }

  @ConSesion('RECEPCION')
  @Get('caja/cortes')
  cortes(@Sesion() s: SesionBarberia) {
    return this.caja.cortes(s.nid);
  }

  @ConSesion('RECEPCION')
  @Get('caja/:id/cobros')
  cobros(@Sesion() s: SesionBarberia, @Param('id') id: string) {
    return this.caja.cobrosDeCaja(s.nid, id);
  }

  @ConSesion('RECEPCION')
  @Post('cobros')
  cobrar(@Sesion() s: SesionBarberia, @Body(zbody(CobrarSchema)) dto: z.infer<typeof CobrarSchema>) {
    return this.caja.cobrar(s.nid, s, dto);
  }

  @ConSesion('RECEPCION')
  @Get('reportes/comisiones')
  async comisiones(@Sesion() s: SesionBarberia, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    const n = await this.negocio.get(s.nid);
    const hoy = dateKey(new Date(), n.zonaHoraria);
    const d = desde && /^\d{4}-\d{2}-\d{2}$/.test(desde) ? desde : hoy;
    const h = hasta && /^\d{4}-\d{2}-\d{2}$/.test(hasta) ? hasta : d;
    if (h < d) throw new BadRequestException('El rango de fechas está al revés');
    return this.caja.comisiones(s.nid, d, h);
  }
}

// ============================================================== configuración (un solo lugar)
const NegocioSchema = z.object({
  nombre: z.string().trim().min(2).max(60).optional(),
  logoUrl: z.string().url().max(500).nullable().optional(),
  colorPrimario: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  colorAcento: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  telefono: z.string().max(30).nullable().optional(),
  direccion: z.string().max(200).nullable().optional(),
  mapsUrl: z.string().url().max(500).nullable().optional(),
  horario: Horario.optional(),
  waPhoneNumberId: z.string().max(40).nullable().optional(),
  config: z
    .object({
      limiteCancelHoras: z.number().min(0).max(72).optional(),
      pasoMin: z.number().int().refine((v) => [5, 10, 15, 20, 30].includes(v), 'Usa 5, 10, 15, 20 o 30').optional(),
      anticipacionMin: z.number().int().min(0).max(24 * 60).optional(),
      recordatorioHora: z.number().int().min(0).max(23).optional(),
      textos: z.object({ saludo: z.string().max(500).optional(), despedida: z.string().max(200).optional(), humano: z.string().max(300).optional() }).optional(),
      whatsappRecepcion: z.string().max(20).nullable().optional(),
    })
    .optional(),
});
const ServicioSchema = z.object({
  nombre: z.string().trim().min(2).max(40),
  descripcion: z.string().max(120).nullable().optional(),
  precioCents: z.number().int().min(0).max(10_000_000),
  duracionMin: z.number().int().min(5).max(480),
  esExtra: z.boolean().optional(),
  orden: z.number().int().optional(),
  activo: z.boolean().optional(),
});
const BarberoSchema = z.object({
  nombre: z.string().trim().min(2).max(40),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  horario: Horario.optional(),
  comisionTipo: z.enum(['PORCENTAJE', 'FIJO']).optional(),
  comisionValor: z.number().int().min(0).max(10_000_000).optional(),
  orden: z.number().int().optional(),
  activo: z.boolean().optional(),
});
const ProductoSchema = z.object({ nombre: z.string().trim().min(2).max(40), precioCents: z.number().int().min(0), activo: z.boolean().optional(), orden: z.number().int().optional() });

@Controller('barberia/config')
export class BarberiaConfigController {
  constructor(@InjectBDb() private readonly db: BDb, private readonly negocio: NegocioService, private readonly wa: BarberiaWa) {}

  @ConSesion()
  @Get()
  async get(@Sesion() s: SesionBarberia) {
    const n = await this.negocio.get(s.nid);
    const [bs, ss, ps, us] = await Promise.all([
      this.db.query.barberos.findMany({ where: eq(barberos.negocioId, s.nid), orderBy: [asc(barberos.orden), asc(barberos.nombre)] }),
      this.db.query.servicios.findMany({ where: eq(servicios.negocioId, s.nid), orderBy: [asc(servicios.orden), asc(servicios.nombre)] }),
      this.db.query.productos.findMany({ where: eq(productos.negocioId, s.nid), orderBy: [asc(productos.orden), asc(productos.nombre)] }),
      this.db.query.usuarios.findMany({ where: eq(usuarios.negocioId, s.nid), columns: { passwordHash: false } }),
    ]);
    const env = loadEnv();
    return {
      negocio: n,
      config: this.negocio.config(n),
      defaults: CONFIG_DEFAULT,
      horarioTexto: horarioTexto(n.horario),
      barberos: bs,
      servicios: ss.filter((x) => !x.esExtra),
      extras: ss.filter((x) => x.esExtra),
      productos: ps,
      usuarios: us,
      whatsapp: {
        modo: this.wa.simulado(n) ? 'simulador' : 'conectado',
        phoneNumberId: this.wa.numero(n),
        webhookUrl: `${env.API_URL.replace(/\/$/, '')}/api/barberia/whatsapp/webhook`,
        verifyTokenConfigurado: !!process.env.WHATSAPP_VERIFY_TOKEN && process.env.WHATSAPP_VERIFY_TOKEN !== 'cambia-este-token',
        plantillas: Object.entries(PLANTILLAS).map(([nombre, p]) => ({ nombre, categoria: 'UTILITY', idioma: env.WHATSAPP_TEMPLATE_LANG, cuerpo: p.cuerpo, botones: p.botones, ejemplo: p.ejemplo })),
      },
    };
  }

  @ConSesion('DUENO')
  @Patch('negocio')
  async negocioPatch(@Sesion() s: SesionBarberia, @Body(zbody(NegocioSchema)) dto: z.infer<typeof NegocioSchema>) {
    const n = await this.negocio.get(s.nid);
    const { config, ...rest } = dto;
    const nextConfig = config ? { ...n.config, ...config, textos: { ...(n.config.textos ?? {}), ...(config.textos ?? {}) } } : n.config;
    const [u] = await this.db.update(negocios).set({ ...rest, config: nextConfig }).where(eq(negocios.id, s.nid)).returning();
    return u;
  }

  @ConSesion('DUENO')
  @Post('servicios')
  async crearServicio(@Sesion() s: SesionBarberia, @Body(zbody(ServicioSchema)) dto: z.infer<typeof ServicioSchema>) {
    const [r] = await this.db.insert(servicios).values({ ...dto, negocioId: s.nid, orden: dto.orden ?? (dto.esExtra ? 150 : 50) }).returning();
    return r;
  }

  @ConSesion('DUENO')
  @Patch('servicios/:id')
  async editarServicio(@Sesion() s: SesionBarberia, @Param('id') id: string, @Body(zbody(ServicioSchema.partial())) dto: Partial<z.infer<typeof ServicioSchema>>) {
    const [r] = await this.db.update(servicios).set(dto).where(and(eq(servicios.negocioId, s.nid), eq(servicios.id, id))).returning();
    if (!r) throw new BadRequestException('El servicio no existe');
    return r;
  }

  @ConSesion('DUENO')
  @Post('barberos')
  async crearBarbero(@Sesion() s: SesionBarberia, @Body(zbody(BarberoSchema)) dto: z.infer<typeof BarberoSchema>) {
    const [r] = await this.db.insert(barberos).values({ ...dto, negocioId: s.nid }).returning();
    return r;
  }

  @ConSesion('DUENO')
  @Patch('barberos/:id')
  async editarBarbero(@Sesion() s: SesionBarberia, @Param('id') id: string, @Body(zbody(BarberoSchema.partial())) dto: Partial<z.infer<typeof BarberoSchema>>) {
    if (dto.comisionTipo === 'PORCENTAJE' && dto.comisionValor != null && dto.comisionValor > 100) throw new BadRequestException('El porcentaje va de 0 a 100');
    const [r] = await this.db.update(barberos).set(dto).where(and(eq(barberos.negocioId, s.nid), eq(barberos.id, id))).returning();
    if (!r) throw new BadRequestException('El barbero no existe');
    return r;
  }

  @ConSesion('DUENO')
  @Post('productos')
  async crearProducto(@Sesion() s: SesionBarberia, @Body(zbody(ProductoSchema)) dto: z.infer<typeof ProductoSchema>) {
    const [r] = await this.db.insert(productos).values({ ...dto, negocioId: s.nid }).returning();
    return r;
  }

  @ConSesion('DUENO')
  @Patch('productos/:id')
  async editarProducto(@Sesion() s: SesionBarberia, @Param('id') id: string, @Body(zbody(ProductoSchema.partial())) dto: Partial<z.infer<typeof ProductoSchema>>) {
    const [r] = await this.db.update(productos).set(dto).where(and(eq(productos.negocioId, s.nid), eq(productos.id, id))).returning();
    if (!r) throw new BadRequestException('El producto no existe');
    return r;
  }

  /** Regenera la agenda de hoy y el historial (solo negocios demo). Con catalogo=true restaura también demo-config. */
  @ConSesion('DUENO')
  @Post('reiniciar-demo')
  @HttpCode(200)
  async reiniciar(@Sesion() s: SesionBarberia, @Body(zbody(z.object({ catalogo: z.boolean().optional() }))) dto: { catalogo?: boolean }) {
    const n = await this.negocio.get(s.nid);
    if (!n.esDemo) throw new ForbiddenException('Solo se puede reiniciar un negocio de demostración');
    return reiniciarDemo(this.db, s.nid, { catalogo: dto.catalogo });
  }
}

// ============================================================== WhatsApp: webhook, bandeja y simulador
const SimSchema = z.object({
  telefono: z.string().min(8).max(20),
  nombre: z.string().max(60).optional(),
  text: z.string().max(1000).optional(),
  buttonId: z.string().max(200).optional(),
  listId: z.string().max(200).optional(),
  title: z.string().max(100).optional(),
});

@Controller('barberia/whatsapp')
export class BarberiaWhatsappController {
  private readonly log = new Logger('BarberiaWebhook');
  constructor(
    private readonly wa: BarberiaWa,
    private readonly bot: BarberiaBotService,
    private readonly negocio: NegocioService,
    private readonly recordatorios: RecordatoriosService,
    private readonly agenda: AgendaService,
  ) {}

  /** Verificación del webhook (Meta → GET con hub.challenge). */
  @Public()
  @SkipThrottle()
  @Get('webhook')
  verify(@Query('hub.mode') mode: string, @Query('hub.verify_token') token: string, @Query('hub.challenge') challenge: string, @Res() res: Response) {
    if (mode === 'subscribe' && token === loadEnv().WHATSAPP_VERIFY_TOKEN) {
      res.status(200).type('text/plain').send(challenge ?? '');
      return;
    }
    res.status(403).send('Token de verificación inválido');
  }

  /** Mensajes entrantes de Meta: cada mensaje va al negocio dueño del número que lo recibió. */
  @Public()
  @SkipThrottle()
  @Post('webhook')
  @HttpCode(200)
  async receive(@Req() req: Request & { rawBody?: Buffer }, @Headers('x-hub-signature-256') sig: string | undefined, @Body() body: unknown) {
    if (!this.wa.verifySignature(req.rawBody, sig)) throw new ForbiddenException('Firma inválida');
    const events = parseMetaWebhook(body);
    for (const e of events) {
      try {
        if (e.type === 'status') {
          await this.wa.actualizarEstado(e.waMessageId, e.status, e.error);
          continue;
        }
        const n = await this.negocio.porNumero(e.phoneNumberId);
        if (!n) continue;
        const inbound: Inbound = e.buttonPayload ? { kind: 'button', id: e.buttonPayload, title: e.body } : e.inbound;
        await this.bot.procesar(n, { from: e.from, perfil: e.profileName, waId: e.waMessageId, inbound, tipo: e.metaType, cuerpo: e.body });
      } catch (err) {
        this.log.error(`Webhook: ${(err as Error).message}`);
      }
    }
    return { ok: true, received: events.length };
  }

  @ConSesion()
  @Get('conversaciones')
  conversaciones(@Sesion() s: SesionBarberia) {
    return this.wa.conversaciones(s.nid);
  }

  @ConSesion()
  @Get('conversaciones/:id/mensajes')
  async mensajes(@Sesion() s: SesionBarberia, @Param('id') id: string) {
    const c = await this.wa.conversacion(s.nid, id);
    if (!c) throw new BadRequestException('La conversación no existe');
    return { conversacion: c, mensajes: await this.wa.mensajes(c.id) };
  }

  @ConSesion()
  @Post('conversaciones/:id/responder')
  responder(@Sesion() s: SesionBarberia, @Param('id') id: string, @Body(zbody(z.object({ texto: z.string().trim().min(1).max(1000) }))) dto: { texto: string }) {
    return this.bot.responder(s.nid, id, dto.texto);
  }

  /** on=false → reactivar el bot en esa conversación. */
  @ConSesion()
  @Post('conversaciones/:id/humano')
  @HttpCode(200)
  humano(@Sesion() s: SesionBarberia, @Param('id') id: string, @Body(zbody(z.object({ on: z.boolean() }))) dto: { on: boolean }) {
    return this.bot.setHumano(s.nid, id, dto.on);
  }

  /** Simulador: mismo pipeline que el webhook. */
  @ConSesion()
  @Post('simulador')
  @HttpCode(200)
  async simular(@Sesion() s: SesionBarberia, @Body(zbody(SimSchema)) dto: z.infer<typeof SimSchema>) {
    const n = await this.negocio.get(s.nid);
    let inbound: Inbound;
    let tipo = 'text';
    if (dto.buttonId) {
      inbound = { kind: 'button', id: dto.buttonId, title: dto.title };
      tipo = 'button_reply';
    } else if (dto.listId) {
      inbound = { kind: 'list', id: dto.listId, title: dto.title };
      tipo = 'list_reply';
    } else inbound = { kind: 'text', text: dto.text ?? '' };
    const cuerpo = inbound.kind === 'text' ? inbound.text : (dto.title ?? (inbound as { id: string }).id);
    const r = await this.bot.procesar(n, { from: dto.telefono, perfil: dto.nombre ?? null, waId: this.bot.nuevoIdSimulado(), inbound, tipo, cuerpo });
    return { ...r, telefono: normalizePhone(dto.telefono) };
  }

  /** Simulador: historial de un teléfono (incluye recordatorios y respuestas de la recepción). */
  @ConSesion()
  @Get('simulador/mensajes')
  async simMensajes(@Sesion() s: SesionBarberia, @Query('telefono') telefono: string) {
    if (!telefono) throw new BadRequestException('Falta el teléfono');
    const c = await this.wa.conversacionPorTelefono(s.nid, telefono);
    if (!c) return { conversacion: null, mensajes: [], citas: [] };
    const cli = await this.agenda.upsertClienteLectura(s.nid, telefono);
    return { conversacion: c, mensajes: await this.wa.mensajes(c.id), citas: cli ? await this.agenda.proximasDeCliente(s.nid, cli.id) : [] };
  }

  /** Simulador: mandar ya el recordatorio (día anterior o 2 h) de una cita, para enseñarlo en la demo. */
  @ConSesion()
  @Post('simulador/recordatorio')
  @HttpCode(200)
  async simRecordatorio(@Sesion() s: SesionBarberia, @Body(zbody(z.object({ citaId: z.string(), cual: z.enum(['recordatorio_cita_dia', 'recordatorio_cita_2h']) }))) dto: { citaId: string; cual: 'recordatorio_cita_dia' | 'recordatorio_cita_2h' }) {
    const n = await this.negocio.get(s.nid);
    const c = await this.agenda.get(s.nid, dto.citaId);
    return { ok: await this.recordatorios.enviar(n, c, dto.cual) };
  }

  /** Simulador: empezar de cero con ese teléfono (estado del bot, sin borrar historial). */
  @ConSesion()
  @Post('simulador/reiniciar')
  @HttpCode(200)
  async simReiniciar(@Sesion() s: SesionBarberia, @Body(zbody(z.object({ telefono: z.string() }))) dto: { telefono: string }) {
    const c = await this.wa.conversacionPorTelefono(s.nid, dto.telefono);
    if (c) await this.bot.setHumanoSilencioso(s.nid, c.id);
    return { ok: true };
  }
}

// ============================================================== salud (solo servicio de barbería)
@Controller('health')
export class BarberiaHealthController {
  constructor(@InjectBDb() private readonly db: BDb, private readonly wa: BarberiaWa, private readonly negocio: NegocioService) {}

  @Public()
  @Get()
  async health() {
    let database = 'ok';
    let negocio: string | null = null;
    try {
      negocio = (await this.negocio.porDefecto())?.nombre ?? null;
    } catch {
      database = 'error';
    }
    return {
      status: database === 'ok' ? 'ok' : 'degraded',
      vertical: 'barberia',
      time: new Date().toISOString(),
      database,
      negocio,
      whatsapp: this.wa.simulado() ? 'simulador' : 'conectado',
      version: process.env.npm_package_version ?? '1.0.0',
    };
  }
}

