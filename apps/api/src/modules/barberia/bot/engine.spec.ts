import type { OutgoingWa } from '../../../whatsapp/client/whatsapp.client';
import { slotsDelDia, diasConDisponibilidad, type BarberoAgenda } from '../logic/agenda';
import { dateKey, zoned } from '../logic/tiempo';
import { choice, parseNombre, runBarberBot } from './engine';
import { BContext, BDeps, BState, CitaResumen, Inbound } from './types';

const HOY = '2026-12-14'; // lunes
const NOW = zoned(HOY, '09:00');
const LARGO = { de: '09:00', a: '21:00' };
const semana = (t: { de: string; a: string }) => Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map((d) => [d, d === '0' ? [] : [t]]));

const SERVICIOS = [
  { id: 'corte', nombre: 'Corte clásico', precioCents: 20000, duracionMin: 30 },
  { id: 'barba', nombre: 'Barba', precioCents: 15000, duracionMin: 30 },
];
const EXTRAS = [
  { id: 'lavado', nombre: 'Lavado', precioCents: 5000, duracionMin: 10 },
  { id: 'toalla', nombre: 'Toalla caliente', precioCents: 4000, duracionMin: 5 },
];

function makeDeps(over: Partial<BDeps> = {}) {
  const barberos: BarberoAgenda[] = [
    { id: 'juan', nombre: 'Juan', orden: 0, horario: semana(LARGO), ocupado: [] },
    { id: 'beto', nombre: 'Beto', orden: 1, horario: semana({ de: '12:00', a: '14:00' }), ocupado: [] },
  ];
  const citas: CitaResumen[] = [];
  let cliente: { id: string; nombre: string | null } | null = null;
  const pick = (b: string) => (b === 'ANY' ? barberos : barberos.filter((x) => x.id === b));
  const deps: BDeps = {
    now: NOW,
    tz: 'America/Mexico_City',
    negocio: { nombre: 'Barbería Demo', direccion: 'Av. Siempre Viva 123', mapsUrl: null, telefono: '5555555555', horarioTexto: 'Lun a Sáb 9:00–21:00' },
    textos: { saludo: '¡Qué onda! Bienvenido a *Barbería Demo* 💈', despedida: '¡Nos vemos!', humano: 'Ahorita te atiende alguien 🙋' },
    limiteCancelHoras: 2,
    perfil: 'carlos ramirez',
    catalogo: async () => ({ servicios: SERVICIOS, extras: EXTRAS, barberos: barberos.map((b) => ({ id: b.id, nombre: b.nombre })) }),
    cliente: async () => cliente,
    dias: async ({ duracionMin, barbero }) => diasConDisponibilidad(pick(barbero), HOY, 7, { duracionMin, pasoMin: 15, noAntesDe: NOW }),
    horarios: async ({ dia, duracionMin, barbero }) =>
      slotsDelDia(pick(barbero), dia, { duracionMin, pasoMin: 15, noAntesDe: NOW }).map((s) => ({ inicio: s.inicio.toISOString(), barberoId: s.barberoId })),
    crearCita: async (i) => {
      const b = barberos.find((x) => x.id === i.barbero)!;
      const items = [...SERVICIOS, ...EXTRAS].filter((x) => [...i.servicios, ...i.extras].includes(x.id));
      const dur = items.reduce((s, x) => s + x.duracionMin, 0);
      const inicio = new Date(i.inicio);
      const fin = new Date(inicio.getTime() + dur * 60_000);
      if (b.ocupado.some((o) => o.inicio < fin && inicio < o.fin)) return { ok: false, motivo: 'OCUPADO' };
      b.ocupado.push({ inicio, fin });
      cliente = { id: 'cli1', nombre: i.nombre };
      const c: CitaResumen = { id: `c${citas.length + 1}`, folio: `CITA-00000${citas.length + 1}`, inicio: i.inicio, barberoId: b.id, barbero: b.nombre, servicios: items.map((x) => x.nombre), servicioIds: items.map((x) => x.id), duracionMin: dur, totalCents: items.reduce((s, x) => s + x.precioCents, 0), estado: 'PENDIENTE' };
      citas.push(c);
      return { ok: true, cita: c };
    },
    citas: async () => citas.filter((c) => c.estado !== 'CANCELADA'),
    cancelar: async (id) => {
      const c = citas.find((x) => x.id === id);
      if (!c) return { ok: false, motivo: 'NO_EXISTE' };
      c.estado = 'CANCELADA';
      return { ok: true };
    },
    reagendar: async (id, { inicio, barbero }) => {
      const c = citas.find((x) => x.id === id);
      if (!c) return { ok: false, motivo: 'NO_EXISTE' };
      c.inicio = inicio;
      c.barberoId = barbero;
      return { ok: true, cita: c };
    },
    confirmar: async (id) => {
      const c = citas.find((x) => x.id === id);
      if (c) c.estado = 'CONFIRMADA';
      return { ok: !!c, cita: c };
    },
    ...over,
  };
  return { deps, barberos, citas };
}

class Chat {
  state: BState = BState.IDLE;
  ctx: BContext = {};
  last: OutgoingWa[] = [];
  constructor(public deps: BDeps) {}
  async send(inb: Inbound | string) {
    const i: Inbound = typeof inb === 'string' ? { kind: 'text', text: inb } : inb;
    const r = await runBarberBot(this.state, this.ctx, i, this.deps);
    this.state = r.state;
    this.ctx = r.context;
    this.last = r.replies;
    for (const m of r.replies) checkLimits(m);
    return r;
  }
  tap(id: string) {
    return this.send({ kind: 'list', id });
  }
  /** filas/botones del último mensaje interactivo */
  options() {
    const m = [...this.last].reverse().find((x) => x.kind === 'list' || x.kind === 'buttons');
    if (!m) return [];
    return m.kind === 'list' ? m.sections.flatMap((s) => s.rows) : m.kind === 'buttons' ? m.buttons : [];
  }
}

function checkLimits(m: OutgoingWa) {
  if (m.kind === 'buttons') {
    expect(m.buttons.length).toBeLessThanOrEqual(3);
    for (const b of m.buttons) expect(b.title.length).toBeLessThanOrEqual(20);
  }
  if (m.kind === 'list') {
    expect(m.sections.reduce((s, x) => s + x.rows.length, 0)).toBeLessThanOrEqual(10);
    for (const r of m.sections.flatMap((s) => s.rows)) {
      expect(r.title.length).toBeLessThanOrEqual(24);
      expect(r.id.length).toBeLessThanOrEqual(200);
    }
    expect(m.buttonText.length).toBeLessThanOrEqual(20);
  }
}

describe('bot de citas', () => {
  it('saludo con menú de 5 opciones', async () => {
    const chat = new Chat(makeDeps().deps);
    await chat.send('hola');
    expect(chat.state).toBe(BState.MENU);
    expect(chat.options().map((o) => o.id)).toEqual(['agendar', 'precios', 'mis_citas', 'info', 'humano']);
  });

  it('agenda de principio a fin con extras, barbero "cualquiera", franja y nombre', async () => {
    const { deps, citas } = makeDeps();
    const chat = new Chat(deps);
    await chat.send('hola');
    await chat.tap('agendar');
    expect(chat.state).toBe(BState.SERVICIO);
    await chat.tap('s:corte');
    await chat.send({ kind: 'button', id: 'mas' });
    await chat.tap('s:barba');
    expect(chat.state).toBe(BState.EXTRAS); // ya no quedan servicios
    await chat.tap('e:lavado');
    await chat.send({ kind: 'button', id: 'seguir' });
    expect(chat.state).toBe(BState.BARBERO);
    await chat.tap('b:ANY');
    expect(chat.state).toBe(BState.DIA);
    expect(chat.options()[0].id).toBe(`d:${HOY}`);
    await chat.tap(`d:${HOY}`);
    // 9:00–21:00 con 70 min de duración: muchos horarios → elegir turno
    expect(chat.state).toBe(BState.FRANJA);
    await chat.send({ kind: 'button', id: 'f:T' });
    expect(chat.state).toBe(BState.HORA);
    const opts = chat.options();
    expect(opts.at(-1)?.id).toBe('h:more');
    await chat.tap('h:more');
    expect(chat.ctx.pagina).toBe(1);
    const h = chat.options().find((o) => o.id.startsWith('h:') && o.id !== 'h:more')!;
    await chat.tap(h.id);
    expect(chat.state).toBe(BState.NOMBRE);
    await chat.send({ kind: 'button', id: 'n:perfil' });
    expect(chat.ctx.nombre).toBe('Carlos Ramirez');
    expect(chat.state).toBe(BState.RESUMEN);
    const resumen = chat.last.find((m) => m.kind === 'buttons');
    expect(resumen && resumen.kind === 'buttons' && resumen.body).toContain('$400.00');
    expect(resumen && resumen.kind === 'buttons' && resumen.body).toContain('1 h 10 min');
    const r = await chat.send({ kind: 'button', id: 'ok' });
    expect(r.effects.citaCreada?.folio).toBe('CITA-000001');
    expect(citas).toHaveLength(1);
    expect(chat.state).toBe(BState.POST_INFO);
  });

  it('si el horario se ocupó al confirmar, vuelve a ofrecer horas', async () => {
    const { deps, barberos } = makeDeps();
    const chat = new Chat(deps);
    await chat.send('hola');
    await chat.tap('agendar');
    await chat.tap('s:corte');
    await chat.send({ kind: 'button', id: 'seguir' });
    await chat.tap('e:none');
    await chat.tap('b:beto');
    await chat.tap(`d:${HOY}`);
    expect(chat.state).toBe(BState.HORA); // 12–14 → 7 horarios caben en una lista
    const h = chat.options()[0].id;
    await chat.tap(h);
    await chat.send('Pedro');
    expect(chat.state).toBe(BState.RESUMEN);
    // otro cliente gana el hueco
    barberos[1].ocupado.push({ inicio: zoned(HOY, '12:00'), fin: zoned(HOY, '12:30') });
    await chat.send('si');
    expect(chat.state).toBe(BState.HORA);
    expect(chat.last[0].kind === 'list' && chat.last[0].body).toContain('se acaba de ocupar');
    expect(chat.options().some((o) => o.id === h)).toBe(false);
  });

  it('mis citas: cancelar libera y reagendar', async () => {
    const { deps, citas } = makeDeps();
    const chat = new Chat(deps);
    await chat.send('hola');
    await chat.tap('agendar');
    await chat.tap('s:corte');
    await chat.send({ kind: 'button', id: 'seguir' });
    await chat.tap('e:none');
    await chat.tap('b:juan');
    await chat.tap(`d:${HOY}`);
    await chat.send({ kind: 'button', id: chat.options()[0].id });
    await chat.tap(chat.options()[0].id);
    await chat.send('Pedro Pérez');
    await chat.send({ kind: 'button', id: 'ok' });
    // reagendar
    await chat.tap('mis_citas');
    expect(chat.state).toBe(BState.CITA_ACCION);
    await chat.send({ kind: 'button', id: 'reagendar' });
    expect(chat.state).toBe(BState.DIA);
    const manana = chat.options()[1].id;
    await chat.tap(manana);
    await chat.send({ kind: 'button', id: chat.options()[0].id });
    await chat.tap(chat.options()[0].id);
    expect(chat.state).toBe(BState.RESUMEN);
    const r = await chat.send({ kind: 'button', id: 'ok' });
    expect(r.effects.citaReagendada).toBeTruthy();
    expect(dateKey(new Date(citas[0].inicio))).toBe(manana.slice(2));
    // cancelar
    await chat.send('mis citas');
    await chat.send({ kind: 'button', id: 'cancelar_cita' });
    expect(chat.state).toBe(BState.CANCELAR_CONFIRM);
    const c = await chat.send({ kind: 'button', id: 'cx:si' });
    expect(c.effects.citaCancelada).toBe(citas[0].id);
    expect(citas[0].estado).toBe('CANCELADA');
  });

  it('cancelación fuera del límite', async () => {
    const { deps } = makeDeps({
      citas: async () => [{ id: 'c9', folio: 'CITA-9', inicio: zoned(HOY, '10:00').toISOString(), barberoId: 'juan', barbero: 'Juan', servicios: ['Corte'], servicioIds: ['corte'], duracionMin: 30, totalCents: 20000, estado: 'PENDIENTE' }],
      cancelar: async () => ({ ok: false, motivo: 'LIMITE' }),
    });
    const chat = new Chat(deps);
    await chat.send('mis citas');
    await chat.send({ kind: 'button', id: 'cancelar_cita' });
    await chat.send({ kind: 'button', id: 'cx:si' });
    expect(chat.last[0].kind === 'buttons' && chat.last[0].body).toContain('menos de 2 h');
  });

  it('botones del recordatorio confirman o cancelan desde cualquier estado', async () => {
    const { deps, citas } = makeDeps();
    citas.push({ id: 'c7', folio: 'CITA-7', inicio: zoned(HOY, '18:00').toISOString(), barberoId: 'juan', barbero: 'Juan', servicios: ['Corte'], servicioIds: ['corte'], duracionMin: 30, totalCents: 20000, estado: 'PENDIENTE' });
    const chat = new Chat(deps);
    const r = await chat.send({ kind: 'button', id: 'rc:c7' });
    expect(r.effects.citaConfirmada).toBe('c7');
    expect(citas[0].estado).toBe('CONFIRMADA');
    await chat.send({ kind: 'button', id: 'rx:c7' });
    expect(chat.state).toBe(BState.CANCELAR_CONFIRM);
    await chat.send('si');
    expect(citas[0].estado).toBe('CANCELADA');
  });

  it('hablar con alguien pausa el bot', async () => {
    const chat = new Chat(makeDeps().deps);
    await chat.send('hola');
    const r = await chat.send('quiero hablar con alguien');
    expect(r.effects.handoff).toBe(true);
    expect(chat.state).toBe(BState.HUMANO);
    const r2 = await chat.send('hola?');
    expect(r2.replies).toHaveLength(0);
  });

  it('precios, horario y atajos de texto', async () => {
    const chat = new Chat(makeDeps().deps);
    await chat.send('cuanto cuesta el corte?');
    expect(chat.last[0].kind === 'text' && chat.last[0].body).toContain('Corte clásico');
    await chat.send('menu');
    await chat.send('4');
    expect(chat.last[0].kind === 'text' && chat.last[0].body).toContain('Av. Siempre Viva');
  });

  it('texto no reconocido repite la pregunta', async () => {
    const chat = new Chat(makeDeps().deps);
    await chat.send('hola');
    await chat.tap('agendar');
    await chat.send('asdf qwer');
    expect(chat.state).toBe(BState.SERVICIO);
    expect(chat.last[0].kind === 'text' && chat.last[0].body).toContain('No te entendí');
  });

  it('editar desde el resumen', async () => {
    const chat = new Chat(makeDeps().deps);
    await chat.send('hola');
    await chat.tap('agendar');
    await chat.tap('s:corte');
    await chat.send({ kind: 'button', id: 'seguir' });
    await chat.tap('e:none');
    await chat.tap('b:beto');
    await chat.tap(`d:${HOY}`);
    await chat.tap(chat.options()[0].id);
    await chat.send('Luis');
    await chat.send({ kind: 'button', id: 'edit' });
    expect(chat.state).toBe(BState.EDITAR);
    await chat.tap('x:barb');
    await chat.tap('b:juan');
    expect(chat.state).toBe(BState.DIA);
    await chat.tap(`d:${HOY}`);
    await chat.send({ kind: 'button', id: chat.options()[0].id });
    await chat.tap(chat.options()[0].id);
    expect(chat.state).toBe(BState.RESUMEN); // ya tenía nombre
    const m = chat.last.find((x) => x.kind === 'buttons');
    expect(m && m.kind === 'buttons' && m.body).toContain('Juan');
  });

  it('utilidades', () => {
    expect(parseNombre('  juan  pérez ')).toBe('Juan Pérez');
    expect(parseNombre('123456')).toBeNull();
    expect(choice({ kind: 'text', text: '2' }, { lastOptions: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] })).toBe('b');
  });
});
