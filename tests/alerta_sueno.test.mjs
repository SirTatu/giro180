// Pruebas de js/core/alerta_sueno.js (hito 4-3): noches, alerta sostenida, noches justificadas y textos. Ejemplos inventados, calculados a mano.
// Marzo de 2026 (Argentina, UTC-3): el 11 es miércoles, el 15 es domingo. Una «noche del día D» empieza a las 22:00 del día anterior (01:00 UTC de D).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parametrosAlerta, MAX_MOTIVO, MAX_DIAS_ADELANTE, MOTIVOS_RAPIDOS, fmtHoras, validarExcepcion, etiquetaNoche, clasificarNoche, evaluarAlerta, lineaAlerta, lineasEstadoAlerta, notasPanelSueno } from '../js/core/alerta_sueno.js';

const MIN = 420;                                           // 7 h
const ms = (f) => Date.parse(`${f}T01:00:00Z`);
const iso = (t) => new Date(t).toISOString();
// Noche que termina el día D con ef minutos de horas efectivas. estimada = sin minutos despierto cargados (solo se conoce el despertar).
let n = 0;
const noche = (D, ef, estimada = false) => {
  const ini = ms(D), desp = ini + ef * 60000;
  return { id: `s${++n}`, kind: 'night', started_at: iso(ini), woke_at: iso(desp), ended_at: iso(desp + 10 * 60000), awake_min: estimada ? null : 0, note: null };
};
const siesta = (D) => ({ id: `n${++n}`, kind: 'nap', started_at: `${D}T17:00:00.000Z`, ended_at: `${D}T17:30:00.000Z` });
const just = (D, motivo = null) => ({ night_date: D, reason: motivo });
const HOY = '2026-03-11', dia = (k) => `2026-03-${String(11 - k).padStart(2, '0')}`;       // dia(0) = hoy, dia(1) = ayer…
const ev = (sesiones, excepciones = [], extra = {}) => evaluarAlerta({ sesiones, excepciones, hoy: HOY, minHoras: 7, dias: 3, ...extra });

test('constantes', () => {
  assert.equal(MAX_MOTIVO, 120); assert.equal(MAX_DIAS_ADELANTE, 60); assert.deepEqual(MOTIVOS_RAPIDOS, ['Fiesta', 'Juntada', 'Viaje', 'Otro']);
  assert.equal(fmtHoras(7), '7 h'); assert.equal(fmtHoras(7.5), '7,5 h');
});

test('clasificarNoche: baja, ok (el mínimo justo no es baja), estimada baja, estimada no concluyente, sin dato, siesta y justificada', () => {
  const c = (ses, D = HOY, exc = [], min = MIN) => clasificarNoche(ses, D, exc, min);
  assert.equal(c([noche(HOY, 419)]).estado, 'baja');
  assert.equal(c([noche(HOY, 420)]).estado, 'ok');                         // exactamente el mínimo: no está por debajo
  assert.equal(c([noche(HOY, 500)]).estado, 'ok');
  assert.deepEqual(c([noche(HOY, 400, true)]), { fecha: HOY, estado: 'baja', efectivos_min: 400, estimado: true, motivo: null });      // lo real es igual o menor
  assert.equal(c([noche(HOY, 430, true)]).estado, 'no_concluyente');
  assert.equal(c([noche(HOY, 420, true)]).estado, 'no_concluyente');
  assert.equal(c([]).estado, 'sin_dato');
  assert.equal(c([noche(dia(1), 300)]).estado, 'sin_dato');                // la noche terminó otro día
  assert.equal(c([siesta(HOY)]).estado, 'sin_dato');                       // las siestas no son noches
  assert.deepEqual(c([noche(HOY, 300)], HOY, [just(HOY, 'fiesta')]), { fecha: HOY, estado: 'justificada', efectivos_min: 300, estimado: false, motivo: 'fiesta' });
  assert.equal(c([], HOY, [just(HOY)]).estado, 'justificada');            // justificada aunque no haya dato
  assert.equal(c([noche(HOY, 600)], HOY, [just(HOY)]).estado, 'justificada');   // y aunque haya dormido bien
  assert.equal(c([noche(HOY, 300)], HOY, [], null).estado, 'con_dato');   // sin mínimo no se juzga
});

test('evaluarAlerta: sin configurar (falta el mínimo o los días)', () => {
  const s = [noche(dia(0), 300)];
  for (const extra of [{ minHoras: null }, { minHoras: 0 }, { minHoras: undefined }, { dias: null }, { dias: 0 }, { dias: 2.5 }, { minHoras: '7' }]) assert.equal(ev(s, [], extra).estado, 'sin_config', JSON.stringify(extra));
  assert.deepEqual(lineasEstadoAlerta(ev(s, [], { minHoras: null })), ['Alerta de sueño sin configurar: cargá las horas efectivas mínimas y los días en Ajustes.']);
  assert.equal(lineaAlerta(ev(s, [], { minHoras: null })), null);
});

test('evaluarAlerta: salta con N noches seguidas bajas (hoy incluido); con menos, solo informa la racha', () => {
  const tres = [noche(dia(0), 360), noche(dia(1), 300), noche(dia(2), 400)];
  const a = ev(tres);
  assert.equal(a.estado, 'alerta'); assert.equal(a.racha, 3); assert.equal(a.justificadas, 0); assert.equal(a.ultima.fecha, HOY);
  assert.deepEqual(a.noches.map((x) => x.fecha), [dia(0), dia(1), dia(2)]);
  assert.equal(lineaAlerta(a), 'Llevás 3 noches seguidas por debajo de 7 h de horas efectivas (la última, miércoles 11/3: 6 h).');
  const dos = ev(tres.slice(0, 2));
  assert.equal(dos.estado, 'sin_alerta'); assert.equal(dos.racha, 2);
  assert.equal(lineaAlerta(dos), null);
  assert.deepEqual(lineasEstadoAlerta(dos), ['Van 2 noches seguidas por debajo de 7 h de horas efectivas; la alerta salta a las 3.']);
  assert.deepEqual(lineasEstadoAlerta(ev([noche(dia(0), 360)])), ['Van 1 noche seguida por debajo de 7 h de horas efectivas; la alerta salta a las 3.']);
  assert.deepEqual(lineasEstadoAlerta(ev([noche(dia(0), 500)])), ['Sin alerta: ninguna racha de noches por debajo de 7 h de horas efectivas.']);
  assert.equal(ev(tres, [], { dias: 1 }).estado, 'alerta');
  assert.equal(ev(tres, [], { dias: 4 }).estado, 'sin_alerta');
  assert.equal(ev(tres, [], { minHoras: 6 }).racha, 0);                      // con mínimo 6 h, la de hoy (6 h justas) no está por debajo y corta
  assert.equal(ev(tres, [], { minHoras: 6.5 }).racha, 2);                    // con 6 h 30 min (390): 360 y 300 son bajas y 400 no
});

test('evaluarAlerta: hoy sin registrar todavía no corta la racha; ayer sin registrar sí', () => {
  const sinHoy = [noche(dia(1), 360), noche(dia(2), 300), noche(dia(3), 400)];
  const a = ev(sinHoy);
  assert.equal(a.estado, 'alerta'); assert.equal(a.racha, 3); assert.equal(a.hoyPendiente, true); assert.equal(a.ultima.fecha, dia(1));
  const huecoAyer = [noche(dia(0), 360), noche(dia(2), 300), noche(dia(3), 400)];     // ayer sin dato: corta
  const b = ev(huecoAyer);
  assert.equal(b.racha, 1); assert.equal(b.estado, 'sin_alerta'); assert.equal(b.hoyPendiente, false);
  assert.equal(ev([]).racha, 0);
});

test('evaluarAlerta: una noche buena o no concluyente corta la racha; una estimada por debajo del mínimo cuenta', () => {
  assert.equal(ev([noche(dia(0), 360), noche(dia(1), 480), noche(dia(2), 300), noche(dia(3), 300)]).racha, 1);
  assert.equal(ev([noche(dia(0), 360), noche(dia(1), 430, true), noche(dia(2), 300), noche(dia(3), 300)]).racha, 1);      // no concluyente corta
  const c = ev([noche(dia(0), 360, true), noche(dia(1), 300, true), noche(dia(2), 400, true)]);                           // las tres estimadas pero bajas
  assert.equal(c.estado, 'alerta');
  assert.equal(lineaAlerta(c), 'Llevás 3 noches seguidas por debajo de 7 h de horas efectivas (la última, miércoles 11/3: 6 h ≈).');
  const d = ev([noche(dia(0), 360), noche(dia(1), 300)]);
  assert.equal(d.racha, 2);
});

test('evaluarAlerta: las noches justificadas ni cortan ni suman, tengan dato o no, y las de alrededor se encadenan', () => {
  // hoy baja, ayer justificada SIN dato, anteayer baja, 3 días atrás baja → 3 noches bajas seguidas, 1 justificada
  const a = ev([noche(dia(0), 360), noche(dia(2), 300), noche(dia(3), 400)], [just(dia(1), 'fiesta')]);
  assert.equal(a.estado, 'alerta'); assert.equal(a.racha, 3); assert.equal(a.justificadas, 1);
  assert.equal(lineaAlerta(a), 'Llevás 3 noches seguidas por debajo de 7 h de horas efectivas (la última, miércoles 11/3: 6 h). No cuento 1 noche justificada.');
  // justificada con muy buen sueño: tampoco corta
  const b = ev([noche(dia(0), 360), noche(dia(1), 600), noche(dia(2), 300), noche(dia(3), 400)], [just(dia(1))]);
  assert.equal(b.racha, 3); assert.equal(b.justificadas, 1);
  // dos justificadas seguidas
  const c = ev([noche(dia(0), 360), noche(dia(3), 300), noche(dia(4), 400)], [just(dia(1)), just(dia(2))]);
  assert.equal(c.racha, 3); assert.equal(c.justificadas, 2);
  assert.match(lineaAlerta(c), /No cuento 2 noches justificadas\.$/);
  // justificada de HOY (aún sin dato o con él): se salta
  const d = ev([noche(dia(1), 360), noche(dia(2), 300), noche(dia(3), 400)], [just(dia(0))]);
  assert.equal(d.racha, 3); assert.equal(d.justificadas, 1);
  // la justificada que queda al final (antes de una noche buena) no se cuenta ni cambia nada
  const e = ev([noche(dia(0), 360), noche(dia(1), 300), noche(dia(3), 480)], [just(dia(2))]);
  assert.equal(e.racha, 2); assert.equal(e.justificadas, 0); assert.equal(e.estado, 'sin_alerta');
  // una justificada no completa sola una alerta
  assert.equal(ev([], [just(dia(0)), just(dia(1)), just(dia(2))]).racha, 0);
  // y una noche baja no justificada de otro día sigue contando
  assert.equal(ev([noche(dia(0), 360), noche(dia(1), 300), noche(dia(2), 400)], [just(dia(6))]).estado, 'alerta');
});

test('evaluarAlerta: una justificada tapa que la noche sea mala (no suma) y no inventa noches', () => {
  const a = ev([noche(dia(0), 360), noche(dia(1), 200), noche(dia(2), 300)], [just(dia(1))]);
  assert.equal(a.racha, 2); assert.equal(a.estado, 'sin_alerta');
  assert.deepEqual(a.noches.map((x) => x.fecha), [dia(0), dia(2)]);
});

test('validarExcepcion: día válido, hasta 60 días adelante, sin repetir, motivo opcional de hasta 120', () => {
  const v = (fecha, motivo, ex = []) => validarExcepcion({ fecha, motivo }, { hoy: HOY, existentes: ex });
  assert.deepEqual(v('2026-03-15', '  fiesta  '), { error: null, datos: { night_date: '2026-03-15', reason: 'fiesta' } });
  assert.deepEqual(v('2026-03-15', '   '), { error: null, datos: { night_date: '2026-03-15', reason: null } });
  assert.deepEqual(v('2026-03-15', undefined), { error: null, datos: { night_date: '2026-03-15', reason: null } });
  assert.equal(v('2026-03-01', 'x').error, null);                          // se puede justificar el pasado
  assert.equal(v('2026-05-10', 'x').error, null);                          // 60 días justos (11/3 + 60 = 10/5)
  assert.equal(v('2026-05-11', 'x').error, 'Solo se puede justificar una noche hasta 60 días hacia adelante.');
  assert.equal(v('2026-03-15', 'x'.repeat(120)).error, null);
  assert.equal(v('2026-03-15', 'x'.repeat(121)).error, 'El motivo no puede pasar de 120 caracteres.');
  assert.equal(v('2026-03-15', 'x', [just('2026-03-15')]).error, 'Esa noche ya está justificada.');
  for (const malo of ['', null, undefined, '2026-3-5', '2026-02-30', '2026-13-01', 'hola']) assert.equal(v(malo, 'x').error, 'Elegí el día en que termina la noche.', String(malo));
  assert.equal(v('2026-03-15', 'x', [just('2026-03-14')]).error, null);    // otro día no molesta
});

test('etiquetaNoche: la noche que termina el domingo es la del sábado al domingo', () => {
  assert.equal(etiquetaNoche('2026-03-15'), 'Noche del sábado 14/3 al domingo 15/3');
  assert.equal(etiquetaNoche('2026-03-01'), 'Noche del sábado 28/2 al domingo 1/3');
});

test('notasPanelSueno: alerta + nota de anoche solo si hay noche que terminó hoy; justificada se aclara', () => {
  const evA = ev([noche(dia(0), 360), noche(dia(1), 300), noche(dia(2), 400)]);
  const p = notasPanelSueno({ sesiones: [noche(dia(0), 360), noche(dia(1), 300), noche(dia(2), 400)], excepciones: [], hoy: HOY, evaluacion: evA });
  assert.equal(p.alerta, lineaAlerta(evA));
  assert.deepEqual(p.notas, ['Sueño de anoche: 6 h de horas efectivas (mínimo 7 h).']);
  const sin = notasPanelSueno({ sesiones: [noche(dia(1), 300)], excepciones: [], hoy: HOY, evaluacion: ev([noche(dia(1), 300)]) });
  assert.equal(sin.alerta, null); assert.deepEqual(sin.notas, []);          // hoy sin noche: no se inventa nada
  const est = notasPanelSueno({ sesiones: [noche(dia(0), 400, true)], excepciones: [just(dia(0), 'fiesta')], hoy: HOY, evaluacion: ev([noche(dia(0), 400, true)], [just(dia(0), 'fiesta')]) });
  assert.deepEqual(est.notas, ['Sueño de anoche: 6 h 40 min ≈ de horas efectivas (mínimo 7 h) · noche justificada: fiesta.']);
  const soloJust = notasPanelSueno({ sesiones: [], excepciones: [just(dia(0))], hoy: HOY, evaluacion: ev([], [just(dia(0))]) });
  assert.deepEqual(soloJust.notas, ['Anoche justificada (no cuenta para la alerta).']);
  const sinCfg = notasPanelSueno({ sesiones: [noche(dia(0), 360)], excepciones: [], hoy: HOY, evaluacion: ev([noche(dia(0), 360)], [], { minHoras: null }) });
  assert.deepEqual(sinCfg.notas, ['Sueño de anoche: 6 h de horas efectivas.']);
});

test('parametrosAlerta: lee el mínimo y los días de Ajustes; lo que no sirve queda sin configurar', () => {
  assert.deepEqual(parametrosAlerta({ sleep_min_hours: 7, sleep_alert_days: 3 }), { minHoras: 7, dias: 3 });
  assert.deepEqual(parametrosAlerta({ sleep_min_hours: 6.5, sleep_alert_days: 1 }), { minHoras: 6.5, dias: 1 });
  assert.deepEqual(parametrosAlerta({}), { minHoras: null, dias: null });
  assert.deepEqual(parametrosAlerta(undefined), { minHoras: null, dias: null });
  assert.deepEqual(parametrosAlerta({ sleep_min_hours: null, sleep_alert_days: null }), { minHoras: null, dias: null });
  assert.deepEqual(parametrosAlerta({ sleep_min_hours: 0, sleep_alert_days: 0 }), { minHoras: null, dias: null });
  assert.deepEqual(parametrosAlerta({ sleep_min_hours: -1, sleep_alert_days: -2 }), { minHoras: null, dias: null });
  assert.deepEqual(parametrosAlerta({ sleep_min_hours: '7', sleep_alert_days: '3' }), { minHoras: null, dias: null });       // texto: no se acepta
  assert.deepEqual(parametrosAlerta({ sleep_min_hours: 7, sleep_alert_days: 2.5 }), { minHoras: 7, dias: null });
});
