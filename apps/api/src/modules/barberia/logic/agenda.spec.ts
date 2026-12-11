import { diasConDisponibilidad, estaLibre, franjaDe, primerLibre, slotsBarbero, slotsDelDia, puedeTransitar, dentroDeLimite, type BarberoAgenda } from './agenda';
import { addDays, dateKey, diaTexto, horaTexto, zoned } from './tiempo';
import { comisionLinea, reporteComisiones, totalesCobro } from './comisiones';

const LV = { de: '10:00', a: '14:00' };
const horario = { '1': [LV], '2': [LV], '3': [LV], '4': [LV], '5': [LV], '6': [LV], '0': [] };
const LUNES = '2026-12-14';

describe('tiempo', () => {
  it('convierte hora local de CDMX a UTC (UTC-6)', () => {
    expect(zoned(LUNES, '10:00').toISOString()).toBe('2026-12-14T16:00:00.000Z');
    expect(dateKey(new Date('2026-12-15T05:59:00Z'))).toBe(LUNES); // 23:59 local
    expect(horaTexto(zoned(LUNES, '16:30'))).toBe('4:30 pm');
    expect(diaTexto(LUNES, LUNES)).toBe('Hoy');
    expect(diaTexto(addDays(LUNES, 1), LUNES)).toBe('Mañana');
  });
});

describe('agenda', () => {
  const b = (id: string, ocupado: { de: string; a: string }[] = [], orden = 0, h = horario): BarberoAgenda => ({
    id, nombre: id, orden, horario: h, ocupado: ocupado.map((o) => ({ inicio: zoned(LUNES, o.de), fin: zoned(LUNES, o.a) })),
  });

  it('solo ofrece horarios donde cabe la duración completa', () => {
    const s = slotsBarbero(b('a'), LUNES, { duracionMin: 60, pasoMin: 30 });
    expect(s.map((x) => horaTexto(x))).toEqual(['10:00 am', '10:30 am', '11:00 am', '11:30 am', '12:00 pm', '12:30 pm', '1:00 pm']);
  });

  it('resta citas y bloqueos', () => {
    const s = slotsBarbero(b('a', [{ de: '11:00', a: '12:00' }, { de: '13:00', a: '14:00' }]), LUNES, { duracionMin: 45, pasoMin: 15 });
    expect(s.map((x) => horaTexto(x))).toEqual(['10:00 am', '10:15 am', '12:00 pm', '12:15 pm']);
  });

  it('día de descanso sin horarios', () => {
    expect(slotsBarbero(b('a'), '2026-12-13', { duracionMin: 30 })).toEqual([]); // domingo
  });

  it('respeta "no antes de"', () => {
    const s = slotsBarbero(b('a'), LUNES, { duracionMin: 30, pasoMin: 60, noAntesDe: zoned(LUNES, '12:10') });
    expect(s.map((x) => horaTexto(x))).toEqual(['1:00 pm']);
  });

  it('"cualquiera" asigna al barbero con menos carga', () => {
    const a = b('a', [{ de: '10:00', a: '10:30' }], 0);
    const c = b('c', [], 1);
    const s = slotsDelDia([a, c], LUNES, { duracionMin: 30, pasoMin: 30 });
    expect(s[0]).toEqual({ inicio: zoned(LUNES, '10:00'), barberoId: 'c' });
    const libre = primerLibre([a, c], { inicio: zoned(LUNES, '10:00'), fin: zoned(LUNES, '10:30') });
    expect(libre?.id).toBe('c');
    expect(primerLibre([a], { inicio: zoned(LUNES, '10:00'), fin: zoned(LUNES, '10:30') })).toBeNull();
  });

  it('estaLibre detecta traslapes y fuera de horario', () => {
    const a = b('a', [{ de: '11:00', a: '11:30' }]);
    expect(estaLibre(a, { inicio: zoned(LUNES, '10:45'), fin: zoned(LUNES, '11:15') })).toBe(false);
    expect(estaLibre(a, { inicio: zoned(LUNES, '11:30'), fin: zoned(LUNES, '12:00') })).toBe(true);
    expect(estaLibre(a, { inicio: zoned(LUNES, '13:45'), fin: zoned(LUNES, '14:15') })).toBe(false);
  });

  it('días con disponibilidad salta descansos', () => {
    const d = diasConDisponibilidad([b('a')], '2026-12-12', 3, { duracionMin: 30, pasoMin: 60 });
    expect(d.map((x) => x.dia)).toEqual(['2026-12-12', LUNES]);
  });

  it('franjas', () => {
    expect(franjaDe(zoned(LUNES, '11:59'))).toBe('M');
    expect(franjaDe(zoned(LUNES, '12:00'))).toBe('T');
    expect(franjaDe(zoned(LUNES, '17:00'))).toBe('N');
  });

  it('estados y límite de cancelación', () => {
    expect(puedeTransitar('PENDIENTE', 'EN_CURSO')).toBe(true);
    expect(puedeTransitar('COMPLETADA', 'CANCELADA')).toBe(false);
    const ahora = zoned(LUNES, '10:00');
    expect(dentroDeLimite(zoned(LUNES, '12:00'), ahora, 2)).toBe(true);
    expect(dentroDeLimite(zoned(LUNES, '11:59'), ahora, 2)).toBe(false);
  });
});

describe('comisiones', () => {
  it('porcentaje y fijo', () => {
    expect(comisionLinea(25000, 1, 'PORCENTAJE', 40)).toBe(10000);
    expect(comisionLinea(25000, 2, 'FIJO', 5000)).toBe(10000);
  });
  it('totales del cobro', () => {
    expect(totalesCobro([{ tipo: 'SERVICIO', precioCents: 20000, cantidad: 1 }, { tipo: 'PRODUCTO', precioCents: 15000, cantidad: 2 }], 5000)).toEqual({ subtotalCents: 50000, propinaCents: 5000, totalCents: 55000 });
  });
  it('reporte agrupa por barbero e ignora productos', () => {
    const r = reporteComisiones(
      [{ id: 'a', nombre: 'Ana' }, { id: 'b', nombre: 'Beto' }],
      [
        { barberoId: 'a', tipo: 'SERVICIO', cantidad: 1, totalCents: 20000, comisionCents: 8000 },
        { barberoId: 'a', tipo: 'EXTRA', cantidad: 1, totalCents: 5000, comisionCents: 2000 },
        { barberoId: 'a', tipo: 'PRODUCTO', cantidad: 1, totalCents: 15000, comisionCents: 0 },
        { barberoId: 'b', tipo: 'SERVICIO', cantidad: 2, totalCents: 30000, comisionCents: 10000 },
      ],
      [{ barberoId: 'a', propinaCents: 3000 }],
    );
    expect(r).toEqual([
      { barberoId: 'a', barbero: 'Ana', servicios: 1, generadoCents: 25000, comisionCents: 10000, propinasCents: 3000, aPagarCents: 13000 },
      { barberoId: 'b', barbero: 'Beto', servicios: 2, generadoCents: 30000, comisionCents: 10000, propinasCents: 0, aPagarCents: 10000 },
    ]);
  });
});
