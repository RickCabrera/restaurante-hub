/**
 * E2E Barbería dentro de la PLATAFORMA UNIFICADA (Fase 2): mismo AppModule que el restaurante,
 * login del núcleo, tablas unificadas y enrutador de WhatsApp por número.
 * Ejecutar: cd apps/api && npx jest --config test/jest-e2e.json --runInBand barberia
 * Cubre los criterios de la Fase 1: agendar por WhatsApp de principio a fin, sin dobles reservas,
 * cancelar/reagendar liberan y ocupan horarios, panel (estados y alta manual), cobro y comisiones que cuadran.
 */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.E2E_DATABASE_URL ?? 'postgres://postgres@localhost:5432/restaurante_hub_test';
process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'e2e-secret-change-me-1234567890';
process.env.WHATSAPP_VERIFY_TOKEN = 'verify-e2e';
delete process.env.REDIS_URL;
delete process.env.WHATSAPP_TOKEN;
delete process.env.WHATSAPP_APP_SECRET;

import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { and, eq, gt, lt } from 'drizzle-orm';
import { AppModule } from '../src/app.module';
import { SettingsService } from '../src/settings/settings.service';
import { BDB, BDb } from '../src/modules/barberia/db/barberia-db';
import * as b from '../src/modules/barberia/db/schema';
import { asegurarDemo } from '../src/modules/barberia/demo/seed';
import { DEMO } from '../src/modules/barberia/demo/demo-config';
import { RecordatoriosService } from '../src/modules/barberia/whatsapp/recordatorios.service';
import { addDays, dateKey, zoned } from '../src/modules/barberia/logic/tiempo';

jest.setTimeout(90_000);

const RUN = String(Date.now()).slice(-7);
const TZ = 'America/Mexico_City';
// Horario amplio todos los días para que la prueba no dependa del día/hora en que corre
const TODO_EL_DIA = Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map((d) => [d, [{ de: '07:00', a: '22:00' }]]));
const CFG = {
  ...DEMO,
  negocio: { ...DEMO.negocio, slug: `e2e-${RUN}`, nombre: `Barbería E2E ${RUN}`, horario: TODO_EL_DIA },
  usuarios: [
    { nombre: 'Dueño E2E', email: `dueno-${RUN}@e2e.mx`, password: 'demo1234', rol: 'DUENO' as const },
    { nombre: 'Recepción E2E', email: `recepcion-${RUN}@e2e.mx`, password: 'demo1234', rol: 'RECEPCION' as const },
  ],
  barberos: DEMO.barberos.map((x) => ({ ...x, horario: TODO_EL_DIA })),
};

describe('Barbería (e2e)', () => {
  let app: INestApplication;
  let db: BDb;
  let http: ReturnType<typeof request>;
  let token: string;
  let nid: string;
  let corte: string;
  let combo: string;
  let lavado: string;
  let cera: string;
  let bar: { id: string; nombre: string; comisionTipo: string; comisionValor: number }[];
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const manana = () => addDays(dateKey(new Date(), TZ), 1);

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api');
    await app.init();
    http = request(app.getHttpServer());
    db = app.get(BDB);
    const n = await asegurarDemo(db, CFG as typeof DEMO, zoned(dateKey(new Date(), TZ), '06:00', TZ));
    nid = n.id;
    // login del NÚCLEO (el mismo del restaurante) indicando el negocio
    const login = await http.post('/api/auth/login').send({ login: CFG.usuarios[1].email, password: 'demo1234', business: CFG.negocio.slug }).expect(200);
    token = login.body.accessToken;
    const cfg = await http.get('/api/barberia/config').set(auth()).expect(200);
    corte = cfg.body.servicios.find((x: { nombre: string }) => x.nombre === 'Corte clásico').id;
    combo = cfg.body.servicios.find((x: { nombre: string }) => x.nombre === 'Corte + barba').id;
    lavado = cfg.body.extras.find((x: { nombre: string }) => x.nombre === 'Lavado').id;
    cera = cfg.body.productos[0].id;
    bar = cfg.body.barberos;
  });

  afterAll(async () => {
    await app?.close();
  });

  const sim = (telefono: string, body: Record<string, unknown>) => http.post('/api/barberia/whatsapp/simulador').set(auth()).send({ telefono, nombre: 'Cliente Prueba', ...body }).expect(200);
  const opciones = (r: request.Response): { id: string; title: string }[] => {
    const m = [...r.body.replies].reverse().find((x: { kind: string }) => x.kind === 'list' || x.kind === 'buttons');
    return m.kind === 'list' ? m.sections.flatMap((s: { rows: unknown[] }) => s.rows) : m.buttons;
  };

  it('salud y aislamiento por giro: la barbería no ve módulos del restaurante', async () => {
    const h = await http.get('/api/health').expect(200);
    expect(h.body).toMatchObject({ status: 'ok' });
    const me = await http.get('/api/auth/me').set(auth()).expect(200);
    expect(me.body.business).toMatchObject({ tipoNegocio: 'barberia', modules: { requisitions: false, delivery: false, pos: false } });
    // módulos del restaurante apagados para este negocio
    expect((await http.get('/api/kds/items').set(auth())).status).toBe(404);
    expect((await http.get('/api/orders').set(auth())).status).toBe(404);
    expect(await app.get(SettingsService).isModuleEnabled(nid, 'delivery')).toBe(false);
    const agenda = await http.get(`/api/barberia/agenda?dia=${dateKey(new Date(), TZ)}`).set(auth()).expect(200);
    expect(agenda.body.barberos).toHaveLength(3);
    const hist = await http.get(`/api/barberia/reportes/comisiones?desde=${addDays(dateKey(new Date(), TZ), -7)}&hasta=${addDays(dateKey(new Date(), TZ), -1)}`).set(auth()).expect(200);
    expect(hist.body.totales.cobros).toBeGreaterThan(10);
    expect(hist.body.cuadra).toBe(true);
    const sinSesion = await http.get('/api/barberia/agenda');
    expect(sinSesion.status).toBe(401);
    // un usuario del restaurante (negocio demo del seed) no ve la agenda
    const resto = await http.post('/api/auth/login').send({ login: 'duena@demo.mx', password: 'demo1234' });
    if (resto.status === 200) {
      const r = await http.get('/api/barberia/agenda').set({ Authorization: `Bearer ${resto.body.accessToken}` });
      expect(r.status).toBe(403);
    }
  });

  it('un cliente agenda por WhatsApp de principio a fin', async () => {
    const tel = `52155${RUN}01`;
    let r = await sim(tel, { text: 'hola' });
    expect(r.body.estado).toBe('MENU');
    r = await sim(tel, { listId: 'agendar' });
    r = await sim(tel, { listId: `s:${corte}` });
    r = await sim(tel, { buttonId: 'seguir' });
    expect(r.body.estado).toBe('EXTRAS');
    r = await sim(tel, { listId: `e:${lavado}` });
    r = await sim(tel, { buttonId: 'seguir' });
    expect(r.body.estado).toBe('BARBERO');
    r = await sim(tel, { listId: `b:${bar[0].id}` });
    expect(r.body.estado).toBe('DIA');
    r = await sim(tel, { listId: `d:${manana()}` });
    if (r.body.estado === 'FRANJA') r = await sim(tel, { buttonId: opciones(r)[0].id });
    expect(r.body.estado).toBe('HORA');
    const hora = opciones(r)[0];
    r = await sim(tel, { listId: hora.id, title: hora.title });
    expect(r.body.estado).toBe('NOMBRE');
    r = await sim(tel, { text: 'juan pérez' });
    expect(r.body.estado).toBe('RESUMEN');
    r = await sim(tel, { buttonId: 'ok' });
    expect(r.body.replies[0].body).toContain('¡Tu cita quedó agendada!');
    const cita = await db.query.citas.findFirst({ where: eq(b.citas.negocioId, nid), orderBy: (c, { desc }) => [desc(c.createdAt)] });
    expect(cita).toMatchObject({ barberoId: bar[0].id, estado: 'PENDIENTE', origen: 'WHATSAPP', duracionMin: 40, totalCents: 23000 });
    expect(cita!.inicio.toISOString()).toBe(hora.id.slice(2).split('|')[0]);
    const avisos = await http.get('/api/barberia/avisos').set(auth()).expect(200);
    expect(avisos.body.avisos[0].tipo).toBe('CITA_NUEVA');
    const hist = await http.get(`/api/barberia/whatsapp/simulador/mensajes?telefono=${tel}`).set(auth()).expect(200);
    expect(hist.body.mensajes.length).toBeGreaterThan(10);
    expect(hist.body.citas).toHaveLength(1);
  });

  it('no se puede reservar el mismo hueco dos veces (concurrencia)', async () => {
    const dia = addDays(dateKey(new Date(), TZ), 2);
    const slots = await http.get(`/api/barberia/disponibilidad?dia=${dia}&barbero=${bar[1].id}&servicios=${combo}`).set(auth()).expect(200);
    const inicio = slots.body[0].inicio;
    const rs = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        http.post('/api/barberia/citas').set(auth()).send({ telefono: `52155${RUN}2${i}`, nombre: `C${i}`, servicioIds: [combo], barbero: bar[1].id, inicio }),
      ),
    );
    expect(rs.filter((x) => x.status === 201)).toHaveLength(1);
    expect(rs.filter((x) => x.status === 409)).toHaveLength(7);
    // un hueco que se traslapa parcialmente también se rechaza
    const medio = new Date(new Date(inicio).getTime() + 30 * 60_000).toISOString();
    await http.post('/api/barberia/citas').set(auth()).send({ telefono: `52155${RUN}29`, nombre: 'X', servicioIds: [corte], barbero: bar[1].id, inicio: medio }).expect(409);
    // "cualquiera": a lo más un cliente por barbero libre
    const rs2 = await Promise.all(
      Array.from({ length: 5 }, (_, i) => http.post('/api/barberia/citas').set(auth()).send({ telefono: `52155${RUN}3${i}`, nombre: `D${i}`, servicioIds: [corte], barbero: 'ANY', inicio: zoned(addDays(dia, 1), '08:00', TZ).toISOString() })),
    );
    expect(rs2.filter((x) => x.status === 201)).toHaveLength(3);
    const ok = rs2.filter((x) => x.status === 201).map((x) => x.body.barberoId);
    expect(new Set(ok).size).toBe(3);
  });

  it('cancelar y reagendar liberan y ocupan horarios', async () => {
    const dia = addDays(dateKey(new Date(), TZ), 4);
    const libres = async () => (await http.get(`/api/barberia/disponibilidad?dia=${dia}&barbero=${bar[2].id}&servicios=${corte}`).set(auth()).expect(200)).body.map((x: { inicio: string }) => x.inicio) as string[];
    const antes = await libres();
    const [h1, h2] = [antes[0], antes[8]];
    const c = await http.post('/api/barberia/citas').set(auth()).send({ telefono: `52155${RUN}41`, nombre: 'Reagenda', servicioIds: [corte], barbero: bar[2].id, inicio: h1 }).expect(201);
    expect(await libres()).not.toContain(h1);
    // reagendar desde el panel
    await http.post(`/api/barberia/citas/${c.body.id}/reagendar`).set(auth()).send({ inicio: h2, barbero: bar[2].id }).expect(200);
    const tras = await libres();
    expect(tras).toContain(h1);
    expect(tras).not.toContain(h2);
    // cancelar por WhatsApp (Mis citas)
    const tel = `52155${RUN}41`;
    let r = await sim(tel, { text: 'hola' });
    r = await sim(tel, { listId: 'mis_citas' });
    expect(r.body.estado).toBe('CITA_ACCION');
    r = await sim(tel, { buttonId: 'cancelar_cita' });
    r = await sim(tel, { buttonId: 'cx:si' });
    expect(r.body.replies[0].body).toContain('cancelada');
    expect(await libres()).toContain(h2);
    const cita = await db.query.citas.findFirst({ where: eq(b.citas.id, c.body.id) });
    expect(cita!.estado).toBe('CANCELADA');
  });

  it('reagendar por WhatsApp', async () => {
    const tel = `52155${RUN}51`;
    const dia = addDays(dateKey(new Date(), TZ), 5);
    const libres = (await http.get(`/api/barberia/disponibilidad?dia=${dia}&barbero=${bar[0].id}&servicios=${corte}`).set(auth())).body;
    const c = await http.post('/api/barberia/citas').set(auth()).send({ telefono: tel, nombre: 'Rea WA', servicioIds: [corte], barbero: bar[0].id, inicio: libres[0].inicio }).expect(201);
    let r = await sim(tel, { text: 'mis citas' });
    r = await sim(tel, { buttonId: 'reagendar' });
    expect(r.body.estado).toBe('DIA');
    r = await sim(tel, { listId: `d:${addDays(dia, 1)}` });
    if (r.body.estado === 'FRANJA') r = await sim(tel, { buttonId: opciones(r).at(-1)!.id });
    const h = opciones(r)[0];
    r = await sim(tel, { listId: h.id });
    expect(r.body.estado).toBe('RESUMEN');
    r = await sim(tel, { buttonId: 'ok' });
    expect(r.body.replies[0].body).toContain('reagendada');
    const u = await db.query.citas.findFirst({ where: eq(b.citas.id, c.body.id) });
    expect(dateKey(u!.inicio, TZ)).toBe(addDays(dia, 1));
  });

  it('recordatorios con botones Confirmar / Cancelar', async () => {
    const tel = `52155${RUN}61`;
    const dia = addDays(dateKey(new Date(), TZ), 1);
    const libres = (await http.get(`/api/barberia/disponibilidad?dia=${dia}&barbero=${bar[1].id}&servicios=${corte}`).set(auth())).body;
    const c = await http.post('/api/barberia/citas').set(auth()).send({ telefono: tel, nombre: 'Recordar', servicioIds: [corte], barbero: bar[1].id, inicio: libres[3].inicio }).expect(201);
    // el automático: a la hora configurada del día anterior
    // la cita se agendó "ayer": así aplica el recordatorio del día anterior sin importar a qué hora corra la prueba
    await db.update(b.citas).set({ createdAt: new Date(Date.now() - 36 * 3_600_000) }).where(eq(b.citas.id, c.body.id));
    const rec = app.get(RecordatoriosService);
    const n = (await db.query.negocios.findFirst({ where: eq(b.negocios.id, nid) }))!;
    const r1 = await rec.revisar(n, zoned(dateKey(new Date(), TZ), '23:00', TZ));
    expect(r1.dia).toBeGreaterThanOrEqual(1);
    const msgs = (await http.get(`/api/barberia/whatsapp/simulador/mensajes?telefono=${tel}`).set(auth())).body.mensajes;
    const tpl = msgs.find((m: { tipo: string }) => m.tipo === 'template');
    expect(tpl.payload.name).toBe('recordatorio_cita_dia');
    expect(tpl.payload.quickReplies.map((q: { id: string }) => q.id)).toEqual([`rc:${c.body.id}`, `rx:${c.body.id}`]);
    expect(tpl.cuerpo).toContain('Recordar'.split(' ')[0]);
    // segunda revisión no duplica
    expect((await rec.revisar(n, zoned(dateKey(new Date(), TZ), '23:01', TZ))).dia).toBe(0);
    // el cliente toca "Confirmar"
    await sim(tel, { buttonId: `rc:${c.body.id}`, title: 'Confirmar' });
    expect((await db.query.citas.findFirst({ where: eq(b.citas.id, c.body.id) }))!.estado).toBe('CONFIRMADA');
    // webhook real de Meta (la MISMA URL que usa el restaurante) con payload del botón de plantilla:
    // el enrutador del núcleo lo manda a esta barbería por el número que lo recibió
    await db.update(b.negocios).set({ waPhoneNumberId: `pnid-${RUN}` }).where(eq(b.negocios.id, nid));
    await http.post('/api/whatsapp/webhook').send({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ value: { metadata: { phone_number_id: `pnid-${RUN}` }, contacts: [{ wa_id: tel, profile: { name: 'Recordar' } }], messages: [{ from: tel, id: `wamid.${RUN}`, timestamp: '1', type: 'button', button: { text: 'Cancelar cita', payload: `rx:${c.body.id}` } }] } }] }],
    }).expect(200);
    const conv = (await http.get(`/api/barberia/whatsapp/simulador/mensajes?telefono=${tel}`).set(auth())).body.conversacion;
    expect(conv.estado).toBe('CANCELAR_CONFIRM');
  });

  it('hablar con alguien: avisa, pausa el bot y la recepción lo reactiva', async () => {
    const tel = `52155${RUN}71`;
    await sim(tel, { text: 'hola' });
    let r = await sim(tel, { listId: 'humano' });
    expect(r.body.modoHumano).toBe(true);
    r = await sim(tel, { text: '¿hay lugar hoy?' });
    expect(r.body.replies).toHaveLength(0);
    const av = (await http.get('/api/barberia/avisos').set(auth())).body.avisos;
    expect(av[0]).toMatchObject({ tipo: 'HUMANO', conversacionId: r.body.conversacionId });
    await http.post(`/api/barberia/whatsapp/conversaciones/${r.body.conversacionId}/responder`).set(auth()).send({ texto: 'Sí, a las 5 con Memo' }).expect(201);
    await http.post(`/api/barberia/whatsapp/conversaciones/${r.body.conversacionId}/humano`).set(auth()).send({ on: false }).expect(200);
    r = await sim(tel, { text: 'hola' });
    expect(r.body.estado).toBe('MENU');
  });

  it('panel: estados con un toque, cita sin cita, cobro y comisiones que cuadran', async () => {
    const hoy = dateKey(new Date(), TZ);
    // cliente sin cita: empieza ahora con Iván (comisión fija). Se le libera "ahora" para que no dependa de la hora de la prueba
    await db.update(b.citas).set({ estado: 'CANCELADA' }).where(and(eq(b.citas.barberoId, bar[2].id), lt(b.citas.inicio, new Date(Date.now() + 3 * 3_600_000)), gt(b.citas.fin, new Date())));
    await db.delete(b.bloqueos).where(eq(b.bloqueos.barberoId, bar[2].id));
    const walk = await http.post('/api/barberia/citas').set(auth()).send({ telefono: `52155${RUN}81`, nombre: 'Sin cita', servicioIds: [combo, lavado], barbero: bar[2].id, ahora: true }).expect(201);
    expect(walk.body.estado).toBe('EN_CURSO');
    // cita manual con Toño (porcentaje) → llega → en curso → terminada
    const libres = (await http.get(`/api/barberia/disponibilidad?dia=${addDays(hoy, 3)}&barbero=${bar[0].id}&servicios=${corte}`).set(auth())).body;
    const man = await http.post('/api/barberia/citas').set(auth()).send({ telefono: `52155${RUN}82`, nombre: 'Manual', servicioIds: [corte], barbero: bar[0].id, inicio: libres[0].inicio, notificar: true }).expect(201);
    expect(man.body.estado).toBe('CONFIRMADA');
    await http.patch(`/api/barberia/citas/${man.body.id}/estado`).set(auth()).send({ estado: 'EN_CURSO' }).expect(200);
    await http.patch(`/api/barberia/citas/${man.body.id}/estado`).set(auth()).send({ estado: 'COMPLETADA' }).expect(200);
    await http.patch(`/api/barberia/citas/${man.body.id}/estado`).set(auth()).send({ estado: 'CANCELADA' }).expect(409);
    await http.patch(`/api/barberia/citas/${walk.body.id}/estado`).set(auth()).send({ estado: 'COMPLETADA' }).expect(200);
    // bloquear horario
    const bl = await http.post('/api/barberia/bloqueos').set(auth()).send({ barberoId: bar[1].id, dia: addDays(hoy, 6), de: '14:00', a: '15:00', motivo: 'Comida' }).expect(201);
    const disp = (await http.get(`/api/barberia/disponibilidad?dia=${addDays(hoy, 6)}&barbero=${bar[1].id}&servicios=${corte}`).set(auth())).body.map((x: { inicio: string }) => x.inicio);
    expect(disp).not.toContain(zoned(addDays(hoy, 6), '14:00', TZ).toISOString());
    await http.delete(`/api/barberia/bloqueos/${bl.body.bloqueo.id}`).set(auth()).expect(200);

    // caja: la demo trae una abierta; si no, se abre
    let caja = (await http.get('/api/barberia/caja').set(auth()).expect(200)).body;
    if (!caja.abierta) await http.post('/api/barberia/caja/abrir').set(auth()).send({ fondoCents: 50000 }).expect(201);
    caja = (await http.get('/api/barberia/caja').set(auth()).expect(200)).body;
    expect(caja.porCobrar.map((c: { id: string }) => c.id)).toEqual(expect.arrayContaining([man.body.id, walk.body.id]));
    const antes = (await http.get(`/api/barberia/reportes/comisiones?desde=${hoy}&hasta=${hoy}`).set(auth())).body;

    // cobro con un toque + producto + propina en efectivo
    const c1 = await http.post('/api/barberia/cobros').set(auth()).send({ citaId: man.body.id, extras: [{ tipo: 'PRODUCTO', refId: cera, cantidad: 1 }], propinaCents: 5000, metodo: 'EFECTIVO', recibidoCents: 50000 }).expect(201);
    expect(c1.body).toMatchObject({ subtotalCents: 18000 + 22000, propinaCents: 5000, totalCents: 45000, cambioCents: 5000, propinaBarberoId: bar[0].id });
    await http.post('/api/barberia/cobros').set(auth()).send({ citaId: man.body.id, metodo: 'TARJETA' }).expect(409); // no se cobra dos veces
    await http.post('/api/barberia/cobros').set(auth()).send({ citaId: walk.body.id, metodo: 'TARJETA' }).expect(201);

    const desp = (await http.get(`/api/barberia/reportes/comisiones?desde=${hoy}&hasta=${hoy}`).set(auth())).body;
    const fila = (r: typeof desp, id: string) => r.filas.find((f: { barberoId: string }) => f.barberoId === id);
    // Toño 40% de $180 = $72 + propina $50
    expect(fila(desp, bar[0].id).comisionCents - fila(antes, bar[0].id).comisionCents).toBe(7200);
    expect(fila(desp, bar[0].id).propinasCents - fila(antes, bar[0].id).propinasCents).toBe(5000);
    expect(fila(desp, bar[0].id).servicios - fila(antes, bar[0].id).servicios).toBe(1);
    // Iván fijo $80 por servicio (el lavado no suma fijo), generado $320 + $50
    expect(fila(desp, bar[2].id).comisionCents - fila(antes, bar[2].id).comisionCents).toBe(8000);
    expect(fila(desp, bar[2].id).generadoCents - fila(antes, bar[2].id).generadoCents).toBe(37000);
    expect(desp.totales.productosCents - antes.totales.productosCents).toBe(22000);
    expect(desp.cuadra).toBe(true);

    // corte X y Z
    const abierta = (await http.get('/api/barberia/caja').set(auth())).body;
    const x = await http.get(`/api/barberia/caja/${abierta.abierta.id}/corte-x`).set(auth()).expect(200);
    expect(x.body.totalCents).toBe(x.body.porMetodo.EFECTIVO.totalCents + x.body.porMetodo.TARJETA.totalCents + x.body.porMetodo.TRANSFERENCIA.totalCents);
    const z = await http.post(`/api/barberia/caja/${abierta.abierta.id}/cerrar`).set(auth()).send({ contadoCents: x.body.esperadoEfectivoCents }).expect(200);
    expect(z.body.caja.diferenciaCents).toBe(0);
    await http.post('/api/barberia/cobros').set(auth()).send({ extras: [{ tipo: 'PRODUCTO', refId: cera, cantidad: 1 }], metodo: 'EFECTIVO' }).expect(409); // caja cerrada
  });

  it('reiniciar demo regenera solo el negocio demo', async () => {
    const owner = await http.post('/api/auth/login').send({ login: CFG.usuarios[0].email, password: 'demo1234', business: CFG.negocio.slug }).expect(200);
    const r = await http.post('/api/barberia/config/reiniciar-demo').set({ Authorization: `Bearer ${owner.body.accessToken}` }).send({}).expect(200);
    expect(r.body.citas).toBeGreaterThan(0);
    await http.post('/api/barberia/config/reiniciar-demo').set(auth()).send({}).expect(403); // recepción no puede
  });
});
