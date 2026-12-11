// Motor conversacional del bot de CITAS de la barbería. Máquina de estados PURA (igual que el bot de pedidos):
//   runBarberBot(state, context, inbound, deps) → { state, context, replies, effects }
// No toca BD ni red: todo pasa por `deps` (fakes en engine.spec.ts).
// Respeta los límites de WhatsApp: ≤3 botones (título ≤20) y ≤10 filas por lista (título ≤24).
import { formatMoney } from '@rh/shared';
import type { OutgoingWa } from '../../../whatsapp/client/whatsapp.client';
import { norm } from '../../whatsapp/bot/engine';
import { FRANJA_NOMBRE, franjaDe, type Franja } from '../logic/agenda';
import { dateKey, diaLargo, diaTexto, duracionTexto, horaTexto } from '../logic/tiempo';
import { BContext, BDeps, BEffects, BResult, BState, CatalogoItem, CitaResumen, Inbound, SlotItem } from './types';

const money = (c: number) => formatMoney(c);
const POR_PAGINA = 9; // + "Más horarios" = 10 filas

const RESTART = new Set(['hola', 'menu', 'inicio', 'empezar', 'reiniciar', 'buenas', 'buen dia', 'buenos dias', 'buenas tardes', 'buenas noches', 'hi', 'hello', 'ola', 'que tal', 'q onda', 'que onda']);
const HUMAN_WORDS = ['humano', 'asesor', 'persona', 'agente', 'hablar con alguien', 'operador', 'recepcion', 'recepcionista'];
const YES = new Set(['si', 'ok', 'va', 'sale', 'dale', 'confirmo', 'confirmar', 'correcto', 'claro', 'esta bien', 'yes', 'simon']);
const NO = new Set(['no', 'nel', 'nop', 'nope']);

class Out {
  readonly replies: OutgoingWa[] = [];
  options: { id: string; title: string }[] | undefined;
  text(body: string) {
    this.replies.push({ kind: 'text', body });
    return this;
  }
  buttons(body: string, buttons: { id: string; title: string }[], footer?: string) {
    const b = buttons.slice(0, 3);
    this.replies.push({ kind: 'buttons', body, buttons: b, ...(footer ? { footer } : {}) });
    this.options = b;
    return this;
  }
  list(body: string, buttonText: string, rows: { id: string; title: string; description?: string }[], sectionTitle = 'Opciones') {
    const r = rows.slice(0, 10);
    this.replies.push({ kind: 'list', body, buttonText, sections: [{ title: sectionTitle, rows: r }] });
    this.options = r.map((x) => ({ id: x.id, title: x.title }));
    return this;
  }
}

/** Opción elegida: id de botón/lista, número de opción, "sí/no" o texto igual al título. */
export function choice(inb: Inbound, ctx: BContext): string | null {
  if (inb.kind === 'button' || inb.kind === 'list') return inb.id;
  if (inb.kind !== 'text') return null;
  const t = norm(inb.text);
  const opts = ctx.lastOptions ?? [];
  if (/^\d{1,2}$/.test(t)) {
    const n = Number(t);
    if (n >= 1 && n <= opts.length) return opts[n - 1].id;
  }
  const exact = opts.find((o) => norm(o.title) === t);
  if (exact) return exact.id;
  if (t.length >= 3) {
    const pre = opts.filter((o) => norm(o.title).startsWith(t) || norm(o.title).includes(t));
    if (pre.length === 1) return pre[0].id;
  }
  if (YES.has(t)) return opts.find((o) => o.id === 'ok' || o.id.endsWith(':si'))?.id ?? null;
  if (NO.has(t)) return opts.find((o) => o.id === 'cancel' || o.id.endsWith(':no'))?.id ?? null;
  return null;
}

/** "juan perez" → "Juan Perez" (null si no parece un nombre). */
export function parseNombre(text: string): string | null {
  const t = text.trim().replace(/\s+/g, ' ');
  if (t.length < 2 || t.length > 60) return null;
  if (!/[a-záéíóúñü]/i.test(t) || /\d{3,}/.test(t)) return null;
  return t
    .toLowerCase()
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export async function runBarberBot(state: BState, context: BContext, inb: Inbound, deps: BDeps): Promise<BResult> {
  const out = new Out();
  const effects: BEffects = {};
  let ctx: BContext = { ...context };
  let st: BState = state;
  const tz = deps.tz;
  const hoy = dateKey(deps.now, tz);
  const cat = await deps.catalogo();
  const byId = new Map<string, CatalogoItem>([...cat.servicios, ...cat.extras].map((x) => [x.id, x]));
  const barberoNombre = (id: string | null | undefined) => cat.barberos.find((b) => b.id === id)?.nombre ?? 'el que esté libre';
  const seleccion = () => [...(ctx.servicios ?? []), ...(ctx.extras ?? [])].map((id) => byId.get(id)).filter(Boolean) as CatalogoItem[];
  const duracion = () => seleccion().reduce((s, x) => s + x.duracionMin, 0);
  const total = () => seleccion().reduce((s, x) => s + x.precioCents, 0);
  const fechaHora = (iso: string) => `${diaTexto(dateKey(new Date(iso), tz), hoy)}, ${horaTexto(new Date(iso), tz)}`;

  // ----------------------------------------------------------------- pantallas
  const menu = (saludo: boolean) => {
    st = BState.MENU;
    ctx = { lastOptions: ctx.lastOptions };
    const body = saludo ? deps.textos.saludo : '¿Qué más te puedo ayudar? 😊';
    out.list(body, 'Ver opciones', [
      { id: 'agendar', title: '📅 Agendar cita', description: 'Elige servicio, barbero y hora' },
      { id: 'precios', title: '💈 Ver precios', description: 'Servicios, extras y duración' },
      { id: 'mis_citas', title: '🗓️ Mis citas', description: 'Ver, cancelar o reagendar' },
      { id: 'info', title: '📍 Horario y ubicación' },
      { id: 'humano', title: '🙋 Hablar con alguien', description: 'Te atiende la recepción' },
    ], deps.negocio.nombre.slice(0, 24));
  };

  const askServicio = (intro?: string) => {
    st = BState.SERVICIO;
    const ya = new Set(ctx.servicios ?? []);
    const rows = cat.servicios.filter((s) => !ya.has(s.id)).slice(0, 9).map((s) => ({ id: `s:${s.id}`, title: short(s.nombre, 24), description: `${money(s.precioCents)} · ${duracionTexto(s.duracionMin)}` }));
    rows.push({ id: 'menu', title: '↩️ Volver al menú', description: '' });
    out.list(intro ?? '¿Qué servicio te quieres hacer? ✂️', 'Ver servicios', rows, 'Servicios');
  };

  const askMasServicios = () => {
    const restantes = cat.servicios.filter((s) => !(ctx.servicios ?? []).includes(s.id));
    if (!restantes.length) return askExtras();
    st = BState.MAS_SERVICIOS;
    const nombres = (ctx.servicios ?? []).map((id) => byId.get(id)?.nombre).filter(Boolean).join(', ');
    out.buttons(`Llevas: *${nombres}*.\n¿Quieres agregar otro servicio?`, [
      { id: 'mas', title: 'Agregar otro' },
      { id: 'seguir', title: 'Continuar' },
    ]);
  };

  const askExtras = (intro?: string) => {
    const restantes = cat.extras.filter((e) => !(ctx.extras ?? []).includes(e.id));
    if (!restantes.length) return ctx.reviewing ? askDia() : askBarbero();
    st = BState.EXTRAS;
    const rows = restantes.slice(0, 9).map((e) => ({ id: `e:${e.id}`, title: short(e.nombre, 24), description: `+${money(e.precioCents)} · +${duracionTexto(e.duracionMin)}` }));
    rows.push({ id: 'e:none', title: (ctx.extras ?? []).length ? 'Listo, continuar' : 'Sin extras', description: '' });
    out.list(intro ?? '¿Le agregamos algún extra? 🧴 (opcional)', 'Ver extras', rows, 'Extras');
  };

  const askMasExtras = () => {
    const restantes = cat.extras.filter((e) => !(ctx.extras ?? []).includes(e.id));
    if (!restantes.length) return ctx.reviewing ? askDia() : askBarbero();
    st = BState.MAS_EXTRAS;
    out.buttons('¡Listo! ¿Otro extra?', [
      { id: 'mas', title: 'Agregar otro' },
      { id: 'seguir', title: 'Continuar' },
    ]);
  };

  const askBarbero = () => {
    if (cat.barberos.length === 1) {
      ctx.barbero = cat.barberos[0].id;
      return askDia();
    }
    st = BState.BARBERO;
    out.list('¿Con quién te quieres atender? 💈', 'Ver barberos', [
      { id: 'b:ANY', title: 'El que esté libre', description: 'Te damos más horarios' },
      ...cat.barberos.slice(0, 9).map((b) => ({ id: `b:${b.id}`, title: short(b.nombre, 24) })),
    ], 'Barberos');
  };

  const reagendando = () => !!ctx.reagendar;

  const askDia = async (intro?: string) => {
    ctx.inicio = null;
    ctx.asignado = null;
    ctx.franja = null;
    ctx.pagina = 0;
    const dias = await deps.dias({ duracionMin: duracion(), barbero: ctx.barbero ?? 'ANY', excluirCita: ctx.reagendar });
    if (!dias.length) {
      st = BState.POST_INFO;
      out.buttons(
        `Uy, ${ctx.barbero && ctx.barbero !== 'ANY' ? `*${barberoNombre(ctx.barbero)}* no tiene` : 'no hay'} horarios en los próximos 7 días para ${duracionTexto(duracion())} 😕`,
        [
          ...(ctx.barbero && ctx.barbero !== 'ANY' && !reagendando() ? [{ id: 'otro_barbero', title: 'Otro barbero' }] : []),
          { id: 'humano', title: 'Hablar con alguien' },
          { id: 'menu', title: 'Menú' },
        ],
      );
      return;
    }
    st = BState.DIA;
    out.list(
      intro ?? `¿Qué día te acomoda? 📅\n_Duración: ${duracionTexto(duracion())}_`,
      'Ver días',
      dias.slice(0, 7).map((d) => ({ id: `d:${d.dia}`, title: short(diaTexto(d.dia, hoy), 24), description: `${d.slots} horario${d.slots === 1 ? '' : 's'} disponible${d.slots === 1 ? '' : 's'}` })),
      'Próximos 7 días',
    );
  };

  const slotRow = (s: SlotItem) => ({
    id: `h:${s.inicio}|${s.barberoId}`,
    title: horaTexto(new Date(s.inicio), tz),
    description: ctx.barbero === 'ANY' ? `con ${barberoNombre(s.barberoId)}` : undefined,
  });

  const askHora = async (intro?: string) => {
    const dia = ctx.dia!;
    const slots = await deps.horarios({ dia, duracionMin: duracion(), barbero: ctx.barbero ?? 'ANY', excluirCita: ctx.reagendar });
    if (!slots.length) return askDia(`Ese día ya no quedan horarios 😕 Elige otro:`);
    const cuando = diaTexto(dia, hoy);
    if (slots.length <= 10) {
      st = BState.HORA;
      out.list(intro ?? `Horarios para *${cuando}* ⏰`, 'Ver horarios', slots.map(slotRow), short(cuando, 24));
      return;
    }
    if (!ctx.franja) {
      const franjas = (['M', 'T', 'N'] as Franja[]).filter((f) => slots.some((s) => franjaDe(new Date(s.inicio), tz) === f));
      if (franjas.length > 1) {
        st = BState.FRANJA;
        out.buttons(
          intro ?? `Hay ${slots.length} horarios para *${cuando}*. ¿En qué turno? ⏰`,
          franjas.map((f) => {
            const n = slots.filter((s) => franjaDe(new Date(s.inicio), tz) === f).length;
            return { id: `f:${f}`, title: `${FRANJA_NOMBRE[f]} (${n})` };
          }),
        );
        return;
      }
      ctx.franja = franjas[0];
    }
    const enFranja = slots.filter((s) => franjaDe(new Date(s.inicio), tz) === ctx.franja);
    const paginas = Math.max(1, Math.ceil(enFranja.length / POR_PAGINA));
    const p = Math.min(ctx.pagina ?? 0, paginas - 1);
    ctx.pagina = p;
    const rows = enFranja.slice(p * POR_PAGINA, (p + 1) * POR_PAGINA).map(slotRow);
    if (paginas > 1) rows.push({ id: 'h:more', title: p < paginas - 1 ? 'Más horarios ›' : '‹ Ver desde el inicio', description: `Página ${p + 1} de ${paginas}` });
    st = BState.HORA;
    out.list(intro ?? `Horarios de la ${FRANJA_NOMBRE[ctx.franja!].toLowerCase()} · *${cuando}* ⏰`, 'Ver horarios', rows, short(`${FRANJA_NOMBRE[ctx.franja!]} · ${cuando}`, 24));
  };

  const askNombre = () => {
    st = BState.NOMBRE;
    const perfil = deps.perfil ? parseNombre(deps.perfil) : null;
    if (perfil) out.buttons('¿A nombre de quién hago la cita? Escríbelo o toca el botón 👇', [{ id: 'n:perfil', title: short(`Soy ${perfil}`, 20) }]);
    else out.text('¿A nombre de quién hago la cita? Escríbeme tu nombre 🙂');
  };

  const resumen = () => {
    st = BState.RESUMEN;
    ctx.reviewing = true;
    const inicio = new Date(ctx.inicio!);
    const lineas = seleccion().map((x) => `• ${x.nombre} — ${money(x.precioCents)}`);
    const barbero = barberoNombre(ctx.asignado ?? ctx.barbero);
    const titulo = reagendando() ? '*Así queda tu cita reagendada* 🔁' : '*Resumen de tu cita* ✂️';
    out.buttons(
      [
        titulo,
        '',
        ...lineas,
        '',
        `💈 Barbero: *${barbero}*`,
        `📅 ${diaLargo(dateKey(inicio, tz))}`,
        `⏰ ${horaTexto(inicio, tz)} · ${duracionTexto(duracion())}`,
        ...(ctx.nombre ? [`🙂 A nombre de: ${ctx.nombre}`] : []),
        `💵 Total: *${money(total())}*`,
        '',
        'Se paga en el local.',
      ].join('\n'),
      [
        { id: 'ok', title: 'Confirmar' },
        { id: 'edit', title: 'Editar' },
        { id: 'cancel', title: 'Cancelar' },
      ],
    );
  };

  const confirmacionTexto = (c: CitaResumen, titulo: string) =>
    [
      titulo,
      '',
      `🎟️ Folio: *${c.folio}*`,
      `✂️ ${c.servicios.join(', ')}`,
      `💈 Con *${c.barbero}*`,
      `📅 ${diaLargo(dateKey(new Date(c.inicio), tz))}, ${horaTexto(new Date(c.inicio), tz)}`,
      `💵 Total: ${money(c.totalCents)}`,
      ...(deps.negocio.direccion ? ['', `📍 ${deps.negocio.direccion}`] : []),
      '',
      'Te mandamos un recordatorio un día antes y 2 horas antes. ¡Te esperamos! 🙌',
    ].join('\n');

  const precios = () => {
    st = BState.POST_INFO;
    const s = cat.servicios.map((x) => `• ${x.nombre}: *${money(x.precioCents)}* _(${duracionTexto(x.duracionMin)})_`);
    const e = cat.extras.map((x) => `• ${x.nombre}: +${money(x.precioCents)} _(+${duracionTexto(x.duracionMin)})_`);
    out.text([`*Precios* 💈`, '', ...s, ...(e.length ? ['', '*Extras*', ...e] : [])].join('\n'));
    out.buttons('¿Te agendo una cita?', [
      { id: 'agendar', title: 'Agendar cita' },
      { id: 'menu', title: 'Menú' },
    ]);
  };

  const info = () => {
    st = BState.POST_INFO;
    const n = deps.negocio;
    out.text(
      [
        `*${n.nombre}*`,
        ...(n.direccion ? ['', `📍 ${n.direccion}`] : []),
        ...(n.mapsUrl ? [n.mapsUrl] : []),
        '',
        `🕐 *Horario*`,
        n.horarioTexto,
        ...(n.telefono ? ['', `📞 ${n.telefono}`] : []),
      ].join('\n'),
    );
    out.buttons('¿Algo más?', [
      { id: 'agendar', title: 'Agendar cita' },
      { id: 'menu', title: 'Menú' },
    ]);
  };

  const handoff = () => {
    st = BState.HUMANO;
    effects.handoff = true;
    out.text(deps.textos.humano);
  };

  const misCitas = async () => {
    const citas = await deps.citas();
    if (!citas.length) {
      st = BState.POST_INFO;
      out.buttons('No tienes citas próximas 🙂', [
        { id: 'agendar', title: 'Agendar cita' },
        { id: 'menu', title: 'Menú' },
      ]);
      return;
    }
    if (citas.length === 1) return citaAcciones(citas[0]);
    st = BState.MIS_CITAS;
    out.list('Estas son tus próximas citas 🗓️', 'Ver citas', [
      ...citas.slice(0, 9).map((c) => ({ id: `c:${c.id}`, title: short(fechaHora(c.inicio), 24), description: short(`${c.servicios.join(', ')} · ${c.barbero}`, 72) })),
      { id: 'menu', title: '↩️ Volver al menú' },
    ], 'Próximas');
  };

  const citaAcciones = (c: CitaResumen) => {
    st = BState.CITA_ACCION;
    ctx.cita = c.id;
    out.buttons(
      [
        `*Tu cita* ${c.estado === 'CONFIRMADA' ? '✅' : ''}`,
        '',
        `🎟️ ${c.folio}`,
        `✂️ ${c.servicios.join(', ')}`,
        `💈 ${c.barbero}`,
        `📅 ${diaLargo(dateKey(new Date(c.inicio), tz))}, ${horaTexto(new Date(c.inicio), tz)}`,
        `💵 ${money(c.totalCents)}`,
      ].join('\n'),
      [
        { id: 'reagendar', title: 'Reagendar' },
        { id: 'cancelar_cita', title: 'Cancelar cita' },
        { id: 'menu', title: 'Menú' },
      ],
    );
  };

  const empezarAgenda = () => {
    ctx = { lastOptions: ctx.lastOptions, servicios: [], extras: [], barbero: null };
    askServicio();
  };

  /** Opciones que funcionan desde el menú y desde cualquier pantalla informativa. */
  const menuChoice = async (id: string | null): Promise<boolean> => {
    switch (id) {
      case 'agendar':
        empezarAgenda();
        return true;
      case 'precios':
        precios();
        return true;
      case 'mis_citas':
        await misCitas();
        return true;
      case 'info':
        info();
        return true;
      case 'humano':
        handoff();
        return true;
      case 'menu':
        menu(false);
        return true;
      default:
        return false;
    }
  };

  const noEntendi = async () => {
    out.text('No te entendí 🙈 Elige una de las opciones, por favor.');
    await reask();
  };

  /** Repite la pregunta del estado actual. */
  const reask = async () => {
    switch (st) {
      case BState.SERVICIO: return askServicio();
      case BState.MAS_SERVICIOS: return askMasServicios();
      case BState.EXTRAS: return askExtras();
      case BState.MAS_EXTRAS: return askMasExtras();
      case BState.BARBERO: return askBarbero();
      case BState.DIA: return askDia();
      case BState.FRANJA:
      case BState.HORA: return askHora();
      case BState.NOMBRE: return askNombre();
      case BState.RESUMEN: return resumen();
      default: return menu(false);
    }
  };

  const despuesDeHora = async () => {
    if (!reagendando() && !ctx.nombre) {
      const cli = await deps.cliente();
      if (cli?.nombre) ctx.nombre = cli.nombre;
      else return askNombre();
    }
    resumen();
  };

  const confirmar = async () => {
    if (!ctx.inicio) return askDia();
    const barbero = ctx.asignado ?? ctx.barbero ?? 'ANY';
    if (reagendando()) {
      const r = await deps.reagendar(ctx.reagendar!, { inicio: ctx.inicio, barbero });
      if (!r.ok) {
        if (r.motivo === 'OCUPADO') return askHora('Uy, ese horario se acaba de ocupar 😅 Elige otro:');
        st = BState.POST_INFO;
        ctx = { lastOptions: ctx.lastOptions };
        out.buttons(
          r.motivo === 'LIMITE'
            ? `Ya no es posible reagendar en línea (faltan menos de ${deps.limiteCancelHoras} h). Escríbele a la recepción 🙏`
            : 'No encontré esa cita 🤔',
          [
            { id: 'humano', title: 'Hablar con alguien' },
            { id: 'menu', title: 'Menú' },
          ],
        );
        return;
      }
      effects.citaReagendada = r.cita;
      st = BState.POST_INFO;
      ctx = { lastOptions: ctx.lastOptions };
      out.text(confirmacionTexto(r.cita, '*¡Listo, cita reagendada!* 🔁'));
      out.buttons('¿Algo más?', [
        { id: 'mis_citas', title: 'Mis citas' },
        { id: 'menu', title: 'Menú' },
      ]);
      return;
    }
    const r = await deps.crearCita({ servicios: ctx.servicios ?? [], extras: ctx.extras ?? [], barbero, inicio: ctx.inicio, nombre: ctx.nombre ?? null });
    if (!r.ok) {
      ctx.inicio = null;
      ctx.asignado = null;
      return askHora('Uy, ese horario se acaba de ocupar 😅 Elige otro:');
    }
    effects.citaCreada = r.cita;
    st = BState.POST_INFO;
    ctx = { lastOptions: ctx.lastOptions };
    out.text(confirmacionTexto(r.cita, '*¡Tu cita quedó agendada!* 🎉'));
    out.buttons(deps.textos.despedida, [
      { id: 'mis_citas', title: 'Mis citas' },
      { id: 'menu', title: 'Menú' },
    ]);
  };

  // ----------------------------------------------------------------- entrada
  const id = choice(inb, ctx);
  const t = inb.kind === 'text' ? norm(inb.text) : '';

  // Botones de los recordatorios (plantillas): funcionan en cualquier estado
  if (id && /^(rc|rx):/.test(id)) {
    const citaId = id.slice(3);
    if (id.startsWith('rc:')) {
      const r = await deps.confirmar(citaId);
      effects.citaConfirmada = citaId;
      st = BState.POST_INFO;
      out.buttons(r.ok ? '¡Gracias por confirmar! ✅ Te esperamos.' : 'No encontré esa cita, puede que ya se haya cancelado 🤔', [
        { id: 'mis_citas', title: 'Mis citas' },
        { id: 'menu', title: 'Menú' },
      ]);
    } else {
      ctx.cita = citaId;
      st = BState.CANCELAR_CONFIRM;
      out.buttons('¿Seguro que quieres cancelar tu cita? Se libera el horario para alguien más.', [
        { id: 'cx:si', title: 'Sí, cancelar' },
        { id: 'cx:no', title: 'No, la mantengo' },
      ]);
    }
    return finish();
  }

  if (st === BState.HUMANO) return finish(); // la recepción atiende; el bot no contesta

  if (t && st !== BState.NOMBRE) {
    if (HUMAN_WORDS.some((w) => t.includes(w))) {
      handoff();
      return finish();
    }
    if (RESTART.has(t) || st === BState.IDLE) {
      // Primer mensaje con intención clara: atajos
      if (st === BState.IDLE && /precio|cuanto cuesta|costo/.test(t)) precios();
      else if (st === BState.IDLE && /horario|ubicacion|direccion|donde estan|donde quedan/.test(t)) info();
      else if (st === BState.IDLE && /mis citas|mi cita/.test(t)) await misCitas();
      else if (st === BState.IDLE && /agendar|cita|turno|corte/.test(t)) {
        out.text(deps.textos.saludo.split('\n')[0]);
        empezarAgenda();
      } else menu(true);
      return finish();
    }
    if (!id) {
      if (/^(precios?|cuanto cuesta)/.test(t)) {
        precios();
        return finish();
      }
      if (/^(horario|ubicacion|direccion)/.test(t)) {
        info();
        return finish();
      }
      if (/^mis citas/.test(t)) {
        await misCitas();
        return finish();
      }
    }
  }
  if (st === BState.IDLE) {
    menu(true);
    return finish();
  }
  if (id === 'menu') {
    menu(false);
    return finish();
  }

  switch (st) {
    case BState.MENU:
    case BState.POST_INFO: {
      if (id === 'otro_barbero') {
        askBarbero();
        break;
      }
      if (!(await menuChoice(id))) {
        if (st === BState.POST_INFO) menu(false);
        else await noEntendi();
      }
      break;
    }

    case BState.SERVICIO: {
      if (id?.startsWith('s:') && byId.has(id.slice(2))) {
        ctx.servicios = [...new Set([...(ctx.servicios ?? []), id.slice(2)])];
        askMasServicios();
      } else await noEntendi();
      break;
    }

    case BState.MAS_SERVICIOS: {
      if (id === 'mas') askServicio('¿Qué otro servicio? ✂️');
      else if (id === 'seguir') askExtras();
      else await noEntendi();
      break;
    }

    case BState.EXTRAS: {
      if (id === 'e:none') {
        if (ctx.reviewing) await askDia();
        else askBarbero();
      } else if (id?.startsWith('e:') && byId.has(id.slice(2))) {
        ctx.extras = [...new Set([...(ctx.extras ?? []), id.slice(2)])];
        askMasExtras();
      } else await noEntendi();
      break;
    }

    case BState.MAS_EXTRAS: {
      if (id === 'mas') askExtras('¿Qué otro extra?');
      else if (id === 'seguir') {
        if (ctx.reviewing) await askDia();
        else askBarbero();
      } else await noEntendi();
      break;
    }

    case BState.BARBERO: {
      const b = id?.startsWith('b:') ? id.slice(2) : null;
      if (b && (b === 'ANY' || cat.barberos.some((x) => x.id === b))) {
        ctx.barbero = b;
        await askDia();
      } else await noEntendi();
      break;
    }

    case BState.DIA: {
      if (id?.startsWith('d:')) {
        ctx.dia = id.slice(2);
        ctx.franja = null;
        ctx.pagina = 0;
        await askHora();
      } else await noEntendi();
      break;
    }

    case BState.FRANJA: {
      const f = id?.startsWith('f:') ? (id.slice(2) as Franja) : null;
      if (f && ['M', 'T', 'N'].includes(f)) {
        ctx.franja = f;
        ctx.pagina = 0;
        await askHora();
      } else await noEntendi();
      break;
    }

    case BState.HORA: {
      if (id === 'h:more') {
        ctx.pagina = (ctx.pagina ?? 0) + 1;
        const slots = await deps.horarios({ dia: ctx.dia!, duracionMin: duracion(), barbero: ctx.barbero ?? 'ANY', excluirCita: ctx.reagendar });
        const enFranja = ctx.franja ? slots.filter((s) => franjaDe(new Date(s.inicio), tz) === ctx.franja) : slots;
        if (ctx.pagina * POR_PAGINA >= enFranja.length) ctx.pagina = 0;
        await askHora();
      } else if (id?.startsWith('h:')) {
        const [iso, barberoId] = id.slice(2).split('|');
        ctx.inicio = iso;
        ctx.asignado = barberoId || null;
        await despuesDeHora();
      } else await noEntendi();
      break;
    }

    case BState.NOMBRE: {
      const perfil = deps.perfil ? parseNombre(deps.perfil) : null;
      const nombre = id === 'n:perfil' && perfil ? perfil : inb.kind === 'text' ? parseNombre(inb.text) : null;
      if (nombre) {
        ctx.nombre = nombre;
        resumen();
      } else {
        out.text('Escríbeme solo tu nombre, porfa 🙂 (ej. *Carlos Ramírez*)');
        askNombre();
      }
      break;
    }

    case BState.RESUMEN: {
      if (id === 'ok') await confirmar();
      else if (id === 'edit') {
        if (reagendando()) {
          await askDia('Va, elige otro día 📅');
          break;
        }
        st = BState.EDITAR;
        out.list('¿Qué quieres cambiar? ✏️', 'Editar', [
          { id: 'x:serv', title: 'Servicios', description: seleccion().filter((x) => (ctx.servicios ?? []).includes(x.id)).map((x) => x.nombre).join(', ') },
          { id: 'x:ext', title: 'Extras', description: seleccion().filter((x) => (ctx.extras ?? []).includes(x.id)).map((x) => x.nombre).join(', ') || 'Sin extras' },
          { id: 'x:barb', title: 'Barbero', description: barberoNombre(ctx.barbero === 'ANY' ? null : ctx.barbero) },
          { id: 'x:hora', title: 'Día y hora', description: ctx.inicio ? fechaHora(ctx.inicio) : '' },
          { id: 'x:back', title: '↩️ Regresar al resumen' },
        ]);
      } else if (id === 'cancel') {
        out.text('Va, no agendé nada 👍');
        menu(false);
      } else await noEntendi();
      break;
    }

    case BState.EDITAR: {
      if (id === 'x:serv') {
        ctx.servicios = [];
        askServicio('Elige de nuevo tu servicio ✂️');
      } else if (id === 'x:ext') {
        ctx.extras = [];
        askExtras();
      } else if (id === 'x:barb') {
        askBarbero();
      } else if (id === 'x:hora') {
        await askDia();
      } else if (id === 'x:back' && ctx.inicio) resumen();
      else await noEntendi();
      break;
    }

    case BState.MIS_CITAS: {
      if (id?.startsWith('c:')) {
        const c = (await deps.citas()).find((x) => x.id === id.slice(2));
        if (c) citaAcciones(c);
        else await misCitas();
      } else await noEntendi();
      break;
    }

    case BState.CITA_ACCION: {
      const c = (await deps.citas()).find((x) => x.id === ctx.cita);
      if (!c) {
        await misCitas();
        break;
      }
      if (id === 'reagendar') {
        ctx = {
          lastOptions: ctx.lastOptions,
          reagendar: c.id,
          servicios: c.servicioIds.filter((x) => cat.servicios.some((s) => s.id === x)),
          extras: c.servicioIds.filter((x) => cat.extras.some((s) => s.id === x)),
          barbero: c.barberoId,
          reviewing: true,
        };
        await askDia(`Va, reagendamos con *${c.barbero}*. ¿Qué día te acomoda? 📅`);
      } else if (id === 'cancelar_cita') {
        st = BState.CANCELAR_CONFIRM;
        out.buttons(`¿Seguro que quieres cancelar tu cita del ${fechaHora(c.inicio)}?`, [
          { id: 'cx:si', title: 'Sí, cancelar' },
          { id: 'cx:no', title: 'No, la mantengo' },
        ]);
      } else if (!(await menuChoice(id))) await noEntendi();
      break;
    }

    case BState.CANCELAR_CONFIRM: {
      if (id === 'cx:si' && ctx.cita) {
        const r = await deps.cancelar(ctx.cita);
        st = BState.POST_INFO;
        if (r.ok) {
          effects.citaCancelada = ctx.cita;
          out.buttons('Listo, tu cita quedó cancelada y el horario se liberó 👍 ¿Quieres agendar otra?', [
            { id: 'agendar', title: 'Agendar cita' },
            { id: 'menu', title: 'Menú' },
          ]);
        } else if (r.motivo === 'LIMITE') {
          out.buttons(`Ya no se puede cancelar en línea (faltan menos de ${deps.limiteCancelHoras} h). Avísale a la recepción, porfa 🙏`, [
            { id: 'humano', title: 'Hablar con alguien' },
            { id: 'menu', title: 'Menú' },
          ]);
        } else {
          out.buttons('No encontré esa cita, puede que ya esté cancelada 🤔', [{ id: 'menu', title: 'Menú' }]);
        }
        ctx = { lastOptions: ctx.lastOptions };
      } else if (id === 'cx:no') {
        st = BState.POST_INFO;
        ctx = { lastOptions: ctx.lastOptions };
        out.buttons('¡Perfecto, te esperamos! 🙌', [
          { id: 'mis_citas', title: 'Mis citas' },
          { id: 'menu', title: 'Menú' },
        ]);
      } else await noEntendi();
      break;
    }

    default:
      menu(true);
  }
  return finish();

  function finish(): BResult {
    if (out.options) ctx.lastOptions = out.options;
    return { state: st, context: ctx, replies: out.replies, effects };
  }
}
