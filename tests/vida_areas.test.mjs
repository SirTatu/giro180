// Pruebas de js/core/vida_areas.js y de su integración en areas.js / informes.js (hito 4-3). Ejemplos inventados, calculados a mano.
// Semana en curso: lunes 9/3 a miércoles 11/3 de 2026; período anterior: lunes 2/3 a miércoles 4/3. Una «noche del día D» empieza a las 22:00 del día anterior.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agruparPorSerie } from '../js/core/estados.js';
import { calcularSemana, informeGeneralMd, notaEspecialistaMd, comparacionMd, registroDiarioMd, MAX_LINEAS_GENERAL, ESPECIALISTAS } from '../js/core/informes.js';
import { calcularAreas, fragmentosCortos, lineasArea, lineasComparacion, lineasDia, hayDatosArea } from '../js/core/areas.js';
import { vidaArea, hayDatosVida, lineasVida, fragmentosVida, comparacionVida, lineasDiaVida } from '../js/core/vida_areas.js';

const PERIODO = { desde: '2026-03-09', hasta: '2026-03-11', enCurso: true }, ANTERIOR = { desde: '2026-03-02', hasta: '2026-03-04' };
let n = 0;
const noche = (D, ef, estimada = false) => {
  const ini = Date.parse(`${D}T01:00:00Z`), desp = ini + ef * 60000;
  return { id: `s${++n}`, kind: 'night', started_at: new Date(ini).toISOString(), woke_at: new Date(desp).toISOString(), ended_at: new Date(desp + 600000).toISOString(), awake_min: estimada ? null : 0 };
};
const accion = (iso, dur = null) => ({ id: `a${++n}`, happened_at: iso, type_name: 'Conversación', duration_min: dur });
const AJ = { sleep_min_hours: 7, sleep_alert_days: 3 };

// actual: 9/3 6 h, 10/3 8 h, 11/3 6 h 40 min (estimada); anterior: 2/3 7 h, 3/3 sin dato, 4/3 9 h
const sesiones = [noche('2026-03-09', 360), noche('2026-03-10', 480), noche('2026-03-11', 400, true), noche('2026-03-02', 420), noche('2026-03-04', 540)];
const acciones = [accion('2026-03-09T15:00:00Z', 30), accion('2026-03-10T15:00:00Z', 45), accion('2026-03-11T15:00:00Z'), accion('2026-03-03T15:00:00Z', 20), accion('2026-03-20T15:00:00Z', 10)];
const sueno = { sesiones, excepciones: [], ajustes: AJ };

test('vidaArea: promedios sobre días con dato, noches bajas / ok / justificadas, comparación y alerta (sin racha todavía)', () => {
  const v = vidaArea({ sueno, sociales: { acciones } }, PERIODO, ANTERIOR);
  const a = v.sueno.actual, b = v.sueno.anterior;
  assert.equal(a.dias, 3); assert.equal(a.efectivos.n, 3); assert.equal(a.efectivos.valor, 413);        // (360 + 480 + 400) / 3 = 413,3
  assert.equal(a.efectivos.estimadas, 1);
  assert.equal(b.efectivos.n, 2); assert.equal(b.efectivos.valor, 480);                                  // (420 + 540) / 2: el día sin dato no cuenta como 0
  assert.deepEqual([a.bajas, a.ok, a.no_concluyentes, a.justificadas], [2, 1, 0, 0]);                    // 9/3 baja, 10/3 ok, 11/3 estimada por debajo del mínimo = baja
  assert.deepEqual([b.bajas, b.ok, b.no_concluyentes], [0, 2, 0]);
  assert.equal(v.sueno.minHoras, 7);
  assert.equal(v.sueno.alerta.estado, 'sin_alerta'); assert.equal(v.sueno.alerta.racha, 1);              // 11/3 baja y 10/3 ok corta
  assert.deepEqual(v.sociales.actual, { cantidad: 3, con_duracion: 2, minutos: 75 });                    // la del 20/3 queda fuera del período
  assert.deepEqual(v.sociales.anterior, { cantidad: 1, con_duracion: 1, minutos: 20 });
  assert.deepEqual(v.faltantes, []);
});

test('lineasVida / fragmentos / comparación con datos', () => {
  const v = vidaArea({ sueno, sociales: { acciones } }, PERIODO, ANTERIOR);
  assert.deepEqual(lineasVida(v), [
    '- Sueño, horas efectivas (promedio): ≈ 6 h 53 min (3 de 3 noches con dato; ≈ 1 estimada) · período anterior: 8 h',
    '- Sueño, detalle: hora de acostarte (promedio) 22:00',
    '- Sueño, noches bajas: 2 de 3 noches con dato por debajo del mínimo (7 h)',
    '- Acciones sociales: 3 acciones · 1 h 15 min (2 de 3 con duración) · período anterior: 1 acción'
  ]);
  assert.deepEqual(fragmentosVida(v), ['sueño ≈ 6 h 53 min efectivas (ant. 8 h)', '3 acciones sociales']);
  assert.deepEqual(comparacionVida(v), ['- Sueño, horas efectivas (promedio): ≈ 6 h 53 min vs 8 h', '- Acciones sociales: 3 vs 1']);
  assert.equal(hayDatosVida(v), true);
});

test('alerta activa en el informe; las justificadas se cuentan aparte y no suman', () => {
  const tres = [noche('2026-03-09', 360), noche('2026-03-10', 300), noche('2026-03-11', 400, true)];
  const v = vidaArea({ sueno: { sesiones: tres, excepciones: [], ajustes: AJ }, sociales: null }, PERIODO, ANTERIOR);
  assert.equal(v.sueno.alerta.estado, 'alerta');
  const l = lineasVida(v);
  assert.equal(l.at(-2), '- **ALERTA DE SUEÑO:** Llevás 3 noches seguidas por debajo de 7 h de horas efectivas (la última, miércoles 11/3: 6 h 40 min ≈).');
  assert.match(fragmentosVida(v).join('|'), /ALERTA de sueño: 3 noches seguidas bajo 7 h/);
  // con la noche del 10/3 justificada: no corta ni suma → solo 2 bajas, no hay alerta, y se cuenta aparte
  const j = vidaArea({ sueno: { sesiones: tres, excepciones: [{ night_date: '2026-03-10', reason: 'fiesta' }], ajustes: AJ }, sociales: null }, PERIODO, ANTERIOR);
  assert.equal(j.sueno.alerta.estado, 'sin_alerta'); assert.equal(j.sueno.alerta.racha, 2);
  assert.deepEqual([j.sueno.actual.bajas, j.sueno.actual.justificadas], [2, 1]);
  assert.ok(lineasVida(j).some((x) => x === '- Sueño, noches bajas: 2 de 2 noches con dato por debajo del mínimo (7 h) · 1 noche justificada (no cuentan para la alerta)'), lineasVida(j).join('\n'));
});

test('sin configurar la alerta no hay línea de mínimo ni de alerta; sin noches en el período se dice como dato faltante; sin datos no se inventa nada', () => {
  const sinCfg = vidaArea({ sueno: { sesiones, excepciones: [], ajustes: {} }, sociales: null }, PERIODO, ANTERIOR);
  assert.equal(sinCfg.sueno.alerta.estado, 'sin_config');
  assert.ok(!lineasVida(sinCfg).some((x) => /noches bajas|ALERTA/.test(x)));
  assert.match(lineasVida(sinCfg)[0], /^- Sueño, horas efectivas/);
  const vacio = vidaArea({ sueno: { sesiones: [noche('2026-03-03', 400)], excepciones: [], ajustes: AJ }, sociales: null }, PERIODO, ANTERIOR);
  assert.equal(lineasVida(vacio)[0], '- Sueño: sin noches registradas en el período (dato faltante, no incumplimiento).');
  assert.deepEqual(comparacionVida(vacio), ['- Sueño, horas efectivas (promedio): sin datos vs 6 h 40 min']);
  const nada = vidaArea({ sueno: null, sociales: null }, PERIODO, ANTERIOR);
  assert.equal(hayDatosVida(nada), false);
  assert.deepEqual(lineasVida(nada), ['- _No se pudieron leer: sueño de Vida, acciones sociales de Vida. No significa que no existan._']);
  assert.deepEqual(fragmentosVida(nada), []); assert.deepEqual(comparacionVida(nada), []);
  assert.deepEqual(lineasVida(null), []); assert.equal(hayDatosVida(null), false);
  const sinAcc = vidaArea({ sueno: null, sociales: { acciones: [] } }, PERIODO, ANTERIOR);
  assert.equal(hayDatosVida(sinAcc), false); assert.ok(!lineasVida(sinAcc).some((x) => /Acciones sociales/.test(x)));       // sin acciones no se escribe 0
});

test('noche no concluyente (estimada sin poder asegurar) y sin base de comparación', () => {
  const s = { sesiones: [noche('2026-03-09', 430, true), noche('2026-03-10', 500)], excepciones: [], ajustes: AJ };
  const v = vidaArea({ sueno: s, sociales: null }, PERIODO, ANTERIOR);
  assert.deepEqual([v.sueno.actual.bajas, v.sueno.actual.ok, v.sueno.actual.no_concluyentes], [0, 1, 1]);
  const l = lineasVida(v);
  assert.match(l[0], /período anterior: sin base de comparación$/);
  assert.ok(l.some((x) => x === '- Sueño, noches bajas: 0 de 2 noches con dato por debajo del mínimo (7 h) · 1 no concluyente (horas estimadas sin poder asegurar)'), l.join('\n'));
});

test('lineasDiaVida: lo de ese día; la noche justificada se aclara; sin dato no se dice nada', () => {
  const ex = [{ night_date: '2026-03-10', reason: 'fiesta' }, { night_date: '2026-03-12', reason: null }];
  const d = (fecha) => lineasDiaVida({ fecha, sueno: { sesiones, excepciones: ex }, sociales: { acciones } });
  assert.deepEqual(d('2026-03-10'), ['- Sueño: En cama 8 h 10 min · Efectivas 8 h · 0 min despierto · noche justificada: fiesta', '- Sociales: 1 acción · 45 min (1 de 1 con duración)']);
  assert.deepEqual(d('2026-03-11'), ['- Sueño: En cama 6 h 50 min · Efectivas ≈ 6 h 40 min', '- Sociales: 1 acción']);
  assert.deepEqual(d('2026-03-12'), ['- Sueño: noche justificada (sin registro)']);
  assert.deepEqual(d('2026-03-07'), []);
  assert.deepEqual(lineasDiaVida({ fecha: '2026-03-10', sueno: null, sociales: null }), []);
});

test('integración: calcularAreas + textos de areas.js + informes (INFORME GENERAL sigue en 15 líneas o menos)', () => {
  const series = agruparPorSerie([]);
  const ar = calcularAreas({ series, logs: [], datos: { sueno, sociales: { acciones } }, periodo: PERIODO, anterior: ANTERIOR });
  assert.equal(hayDatosArea(ar, 'vida'), true); assert.equal(hayDatosArea(ar, 'gym'), false);
  assert.deepEqual(lineasArea(ar, 'vida'), lineasVida(ar.vida));
  assert.deepEqual(fragmentosCortos(ar, 'vida'), fragmentosVida(ar.vida));
  assert.deepEqual(lineasComparacion(ar).filter((x) => /Sueño|sociales/.test(x)), comparacionVida(ar.vida));
  assert.ok(lineasDia({ fecha: '2026-03-10', datos: { sueno, sociales: { acciones } } }).some((x) => x.startsWith('- Sueño:')));
  const sem = calcularSemana({ series, logs: [], lunes: '2026-03-09', hoy: '2026-03-11' });
  const g = informeGeneralMd(sem, { areas: ar });
  assert.ok(g.split('\n').length <= MAX_LINEAS_GENERAL);
  assert.match(g, /Vida: sin hábitos programados · sueño ≈ 6 h 53 min efectivas \(ant\. 8 h\) · 3 acciones sociales/);
  const esp = ESPECIALISTAS.find((e) => e.id === 'vida');
  const nota = notaEspecialistaMd(esp, sem, series, [], { areas: ar });
  assert.match(nota, /Sueño, horas efectivas \(promedio\): ≈ 6 h 53 min/);
  assert.match(nota, /Lo que no figura no fue registrado o no se pudo leer/);
  assert.ok(!/por ahora son solo hábitos/.test(nota));
  assert.match(comparacionMd(sem, ar), /Sueño, horas efectivas \(promedio\): ≈ 6 h 53 min vs 8 h/);
  assert.match(registroDiarioMd({ fecha: '2026-03-10', filas: [], entrada: null, extras: lineasDia({ fecha: '2026-03-10', datos: { sueno, sociales: { acciones } } }) }), /- Sueño: En cama 8 h 10 min · Efectivas 8 h · 0 min despierto/);
  // con alerta activa el general sigue en 15 líneas o menos y la alerta aparece en la línea de Vida
  const tres = [noche('2026-03-09', 360), noche('2026-03-10', 300), noche('2026-03-11', 400, true)];
  const ar2 = calcularAreas({ series, logs: [], datos: { sueno: { sesiones: tres, excepciones: [], ajustes: AJ }, sociales: null }, periodo: PERIODO, anterior: ANTERIOR });
  const g2 = informeGeneralMd(sem, { areas: ar2, prioridades: ['a', 'b', 'c'], revision: { decisions: 'una decisión' } });
  assert.ok(g2.split('\n').length <= MAX_LINEAS_GENERAL);
  assert.match(g2, /Vida: .*ALERTA de sueño: 3 noches seguidas bajo 7 h/);
});
