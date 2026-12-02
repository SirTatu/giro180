// Pruebas del historial de sueño (hito 4-2b): promedios del período solo sobre días con dato, noches estimadas contadas, hora de acostarte
// a través de la medianoche y textos de cada día. Datos inventados; las horas están en UTC (Argentina = UTC-3: 10:00Z son las 07:00 locales).
import test from 'node:test';
import assert from 'node:assert/strict';
import { resumenPeriodo, lineasDia, horaDeMinutos, formatoPromedio, PERIODOS, PERIODO_DEFECTO } from '../js/core/sueno.js';

const noche = (id, ini, fin, extra = {}) => ({ id, kind: 'night', started_at: ini, ended_at: fin, woke_at: null, latency_min: null, awakenings: null, awake_min: null, note: null, ...extra });
const siesta = (id, ini, fin) => ({ id, kind: 'nap', started_at: ini, ended_at: fin, woke_at: null, latency_min: null, awakenings: null, awake_min: null, note: null });

// Período de 7 días que termina el 2026-03-11 (desde el 2026-03-05).
//  03-11: se acostó 23:30, despertó 06:40, se levantó 07:00; 30 min despierto, 2 despertares, conciliación 15 -> en cama 450, efectivas 400 (exacta)
//  03-10: se acostó 00:30, se levantó 07:30, sin despertar ni minutos despierto -> en cama 420, efectivas 420 (estimada)
//  03-09: solo una siesta de 30 min (sin noche)
//  03-08: se acostó 23:00 (del 7), despertó 07:30, levantó 08:00; 60 min despierto, 1 despertar, conciliación 25 -> en cama 540, efectivas 450 (exacta); más una siesta de 45 min
//  03-05, 03-06 y 03-07: sin registros. Un registro en curso no cuenta.
const SESIONES = [
  noche('n1', '2026-03-11T02:30:00Z', '2026-03-11T10:00:00Z', { woke_at: '2026-03-11T09:40:00Z', awake_min: 30, awakenings: 2, latency_min: 15 }),
  noche('n2', '2026-03-10T03:30:00Z', '2026-03-10T10:30:00Z'),
  siesta('s1', '2026-03-09T17:00:00Z', '2026-03-09T17:30:00Z'),
  noche('n3', '2026-03-08T02:00:00Z', '2026-03-08T11:00:00Z', { woke_at: '2026-03-08T10:30:00Z', awake_min: 60, awakenings: 1, latency_min: 25 }),
  siesta('s2', '2026-03-08T18:15:00Z', '2026-03-08T19:00:00Z'),
  noche('abierta', '2026-03-11T20:00:00Z', null)
];

test('promedios solo sobre los días con dato, con n y total', () => {
  const r = resumenPeriodo(SESIONES, '2026-03-11', 7);
  assert.equal(r.desde, '2026-03-05');
  assert.equal(r.hasta, '2026-03-11');
  assert.equal(r.total, 7);
  assert.deepEqual(r.dias.map((d) => d.fecha), ['2026-03-11', '2026-03-10', '2026-03-09', '2026-03-08', '2026-03-07', '2026-03-06', '2026-03-05']);
  const p = r.promedios;
  assert.deepEqual(p.efectivos, { n: 3, valor: 423, estimadas: 1 });        // (400 + 420 + 450) / 3 = 423,3
  assert.deepEqual(p.en_cama, { n: 3, valor: 470 });                         // (450 + 420 + 540) / 3
  assert.deepEqual(p.despertares, { n: 2, valor: 1.5 });                     // (2 + 1) / 2: la noche sin dato NO cuenta como 0
  assert.deepEqual(p.conciliacion, { n: 2, valor: 20 });                     // (15 + 25) / 2
  assert.deepEqual(p.acostarse, { n: 3, valor: 1420, texto: '23:40' });      // 23:30 = 1410, 00:30 = 1470 (del día siguiente), 23:00 = 1380 -> 4260 / 3
  assert.equal(r.dias_con_siesta, 2);
});

test('la noche estimada cuenta en el promedio pero se marca; los días sin registros no cuentan', () => {
  const r = resumenPeriodo(SESIONES, '2026-03-11', 7);
  const d10 = r.dias.find((d) => d.fecha === '2026-03-10');
  assert.equal(d10.estimado, true);
  assert.equal(d10.efectivos_min, 420);
  const vacio = r.dias.find((d) => d.fecha === '2026-03-07');
  assert.equal(vacio.cantidad, 0);
  assert.equal(vacio.efectivos_min, null);
  assert.equal(vacio.acostarse_min, null);
  const soloSiesta = r.dias.find((d) => d.fecha === '2026-03-09');
  assert.equal(soloSiesta.noche_min, null);                                  // una siesta no es una noche
  assert.equal(soloSiesta.efectivos_min, null);
  assert.equal(soloSiesta.siesta_min, 30);
});

test('sin ningún dato todo es sin dato (null), nunca 0', () => {
  const r = resumenPeriodo([], '2026-03-11', 14);
  assert.equal(r.dias.length, 14);
  for (const k of ['efectivos', 'en_cama', 'despertares', 'conciliacion', 'acostarse']) {
    assert.equal(r.promedios[k].n, 0, k);
    assert.equal(r.promedios[k].valor, null, k);
  }
  assert.equal(r.promedios.acostarse.texto, null);
  assert.equal(r.promedios.efectivos.estimadas, 0);
  assert.equal(r.dias_con_siesta, 0);
  assert.deepEqual(lineasDia(r.dias[0]), ['Sin registros']);
});

test('un 0 cargado de verdad sí es dato y entra al promedio', () => {
  const s = [noche('a', '2026-03-11T02:30:00Z', '2026-03-11T10:00:00Z', { woke_at: '2026-03-11T09:40:00Z', awake_min: 0, awakenings: 0, latency_min: 0 }),
    noche('b', '2026-03-10T02:30:00Z', '2026-03-10T10:00:00Z', { woke_at: '2026-03-10T09:40:00Z', awake_min: 30, awakenings: 3, latency_min: 30 })];
  const p = resumenPeriodo(s, '2026-03-11', 2).promedios;
  assert.deepEqual(p.despertares, { n: 2, valor: 1.5 });                     // (0 + 3) / 2
  assert.deepEqual(p.conciliacion, { n: 2, valor: 15 });
});

test('hora de acostarte: las horas antes de las 12:00 cuentan como del día siguiente (12:00 todavía es del mismo día)', () => {
  // 15:00Z = 12:00 local y 02:00Z = 23:00 local. Con «< 12:00» da (720 + 1380) / 2 = 1050 = 17:30; con «<= 12:00» daría 05:30.
  const s = [noche('a', '2026-03-10T15:00:00Z', '2026-03-10T22:00:00Z'), noche('b', '2026-03-11T02:00:00Z', '2026-03-11T09:00:00Z')];
  const p = resumenPeriodo(s, '2026-03-11', 2).promedios;
  assert.equal(p.acostarse.texto, '17:30');
  // 11:59 local (14:59Z) pasa al día siguiente: (2159 + 1380) / 2 = 1769,5 -> 329,5 -> «05:30»
  const q = [noche('a', '2026-03-10T14:59:00Z', '2026-03-10T22:00:00Z'), noche('b', '2026-03-11T02:00:00Z', '2026-03-11T09:00:00Z')];
  assert.equal(resumenPeriodo(q, '2026-03-11', 2).promedios.acostarse.texto, '05:30');
});

test('un registro cuenta para el día en que terminó, también en la frontera de medianoche', () => {
  // Se acostó 23:50 local del 10 (02:50Z del 11) y se levantó 00:10 local del 11 (03:10Z): cuenta para el 11, no para el 10.
  const s = [noche('a', '2026-03-11T02:50:00Z', '2026-03-11T03:10:00Z')];
  const r = resumenPeriodo(s, '2026-03-11', 2);
  assert.equal(r.dias[0].noche_min, 20);
  assert.equal(r.dias[1].noche_min, null);
  assert.equal(r.dias[0].acostarse_texto, '23:50');
});

test('períodos: opciones y validación', () => {
  assert.deepEqual(PERIODOS, [7, 14, 30]);
  assert.equal(PERIODO_DEFECTO, 14);
  assert.equal(resumenPeriodo([], '2026-03-11', 30).desde, '2026-02-10');
  for (const mal of [0, -3, 1.5, '7', null, undefined, NaN]) assert.throws(() => resumenPeriodo([], '2026-03-11', mal), RangeError);
});

test('textos de cada día: solo lo que hay, con «≈» y el motivo si es estimado', () => {
  const r = resumenPeriodo(SESIONES, '2026-03-11', 7);
  const por = (f) => r.dias.find((d) => d.fecha === f);
  assert.deepEqual(lineasDia(por('2026-03-11')), ['Te acostaste 23:30 · En cama 7 h 30 min · Efectivas 6 h 40 min · 2 despertares · 30 min despierto · Conciliación 15 min']);
  assert.deepEqual(lineasDia(por('2026-03-10')), ['Te acostaste 00:30 · En cama 7 h · Efectivas ≈ 7 h',
    '≈ Horas efectivas estimadas: sin hora de despertar: se tomó la de levantarte; sin minutos despierto cargados.']);
  assert.deepEqual(lineasDia(por('2026-03-09')), ['Siestas 30 min']);
  assert.deepEqual(lineasDia(por('2026-03-08')), ['Te acostaste 23:00 · En cama 9 h · Efectivas 7 h 30 min · 1 despertar · 1 h despierto · Conciliación 25 min · Siestas 45 min']);
  assert.deepEqual(lineasDia(por('2026-03-07')), ['Sin registros']);
});

test('un 0 cargado se escribe; lo que falta no', () => {
  const s = [noche('a', '2026-03-11T02:30:00Z', '2026-03-11T10:00:00Z', { woke_at: '2026-03-11T09:40:00Z', awake_min: 0, awakenings: 0, latency_min: 0 })];
  assert.deepEqual(lineasDia(resumenPeriodo(s, '2026-03-11', 1).dias[0]),
    ['Te acostaste 23:30 · En cama 7 h 30 min · Efectivas 7 h 10 min · 0 despertares · 0 min despierto · Conciliación 0 min']);
});

test('ayudas de formato', () => {
  assert.equal(horaDeMinutos(1420), '23:40');
  assert.equal(horaDeMinutos(1470), '00:30');
  assert.equal(horaDeMinutos(0), '00:00');
  assert.equal(horaDeMinutos(1439.6), '00:00');
  assert.equal(horaDeMinutos(-30), '23:30');
  assert.equal(horaDeMinutos(null), null);
  assert.equal(horaDeMinutos(NaN), null);
  assert.equal(formatoPromedio(2), '2');
  assert.equal(formatoPromedio(1.5), '1,5');
  assert.equal(formatoPromedio(1.04), '1');
  assert.equal(formatoPromedio(0), '0');
  assert.equal(formatoPromedio(null), '—');
  assert.equal(formatoPromedio(undefined), '—');
});
