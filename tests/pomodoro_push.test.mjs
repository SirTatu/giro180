// Pruebas de js/core/pomodoro_push.js (hito 4-6b-2). Ejemplos inventados, calculados a mano. Horas «Z» = UTC; Argentina es UTC-3.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_AVISOS_POMODORO, avisosPomodoro, firmaAvisos } from '../js/core/pomodoro_push.js';
import { DEFECTO_POMODORO } from '../js/core/pomodoro.js';

const Z = (hhmm, dia = '10') => `2026-03-${dia}T${hhmm}:00.000Z`;
const seg = (kind, a, b, extra = {}) => ({ kind, started_at: Z(a), ended_at: b ? Z(b) : null, topic_id: null, topic_name: null, subtopic_id: null, subtopic_name: null, ...extra });
const est = (a, b) => seg('study', a, b);
const sesion = { id: 'p1', started_at: Z('13:00'), ended_at: null };
const plan = { ...DEFECTO_POMODORO };                         // 25 / 5 / 15 / 4, automático, terminar
const manual = { ...plan, phase_mode: 'manual' };
const bucle = { ...plan, end_mode: 'loop' };
const resumen = (avisos) => avisos.map((a) => `${a.at.slice(11, 16)} ${a.title} | ${a.body}`);

test('automático: se programan todos los fines de fase hasta que la sesión termina sola', () => {
  assert.deepEqual(resumen(avisosPomodoro(plan, sesion, [est('13:00', null)], Z('13:10'))), [
    '13:25 Terminó el foco 1 de 4 | Descanso corto de 5 min.', '13:30 Terminó el descanso | Foco 2 de 4 (25 min).',
    '13:55 Terminó el foco 2 de 4 | Descanso corto de 5 min.', '14:00 Terminó el descanso | Foco 3 de 4 (25 min).',
    '14:25 Terminó el foco 3 de 4 | Descanso corto de 5 min.', '14:30 Terminó el descanso | Foco 4 de 4 (25 min).',
    '14:55 Terminó el foco 4 de 4 | Descanso largo de 15 min.', '15:10 Pomodoro completo | Terminó el descanso largo: la sesión terminó.']);
});

test('automático desde mitad de la sesión: ya no están los fines de fase que pasaron', () => {
  const dos = [est('13:00', '13:25'), seg('break', '13:25', '13:30'), est('13:30', null)];
  const r = resumen(avisosPomodoro(plan, sesion, dos, Z('13:40')));
  assert.equal(r.length, 6); assert.equal(r[0], '13:55 Terminó el foco 2 de 4 | Descanso corto de 5 min.');
  const enDescanso = resumen(avisosPomodoro(plan, sesion, [est('13:00', '13:25'), seg('break', '13:25', null)], Z('13:27')));
  assert.equal(enDescanso[0], '13:30 Terminó el descanso | Foco 2 de 4 (25 min).'); assert.equal(enDescanso.length, 7);
  const tres = [est('13:00', '13:25'), seg('break', '13:25', '13:30'), est('13:30', '13:55'), seg('break', '13:55', '14:00'), est('14:00', '14:25'), seg('break', '14:25', '14:30'), est('14:30', '14:55')];
  assert.deepEqual(resumen(avisosPomodoro(plan, sesion, [...tres, seg('break', '14:55', null)], Z('15:00'))), ['15:10 Pomodoro completo | Terminó el descanso largo: la sesión terminó.']);
  assert.deepEqual(resumen(avisosPomodoro(bucle, sesion, [...tres, seg('break', '14:55', null)], Z('15:00'))).slice(0, 2), ['15:10 Terminó el descanso | Foco 1 de 4 (25 min).', '15:35 Terminó el foco 1 de 4 | Descanso corto de 5 min.']);
});

test('la pausa congela el foco: el fin del foco se corre lo que duró la pausa', () => {
  const conPausa = [est('13:00', '13:10'), seg('pause', '13:10', '13:30'), est('13:30', null)];
  assert.equal(avisosPomodoro(plan, sesion, conPausa, Z('13:40'))[0].at, Z('13:45'));
  assert.deepEqual(avisosPomodoro(plan, sesion, [est('13:00', '13:10'), seg('pause', '13:10', null)], Z('13:40')), [], 'en pausa no se programa nada');
});

test('manual: solo el próximo fin de fase, con texto de «pasá…»', () => {
  assert.deepEqual(resumen(avisosPomodoro(manual, sesion, [est('13:00', null)], Z('13:10'))), ['13:25 El foco terminó | Pasá al descanso corto de 5 min.']);
  assert.deepEqual(resumen(avisosPomodoro(manual, sesion, [est('13:00', '13:25'), seg('break', '13:25', null)], Z('13:27'))), ['13:30 Terminó el descanso | Foco 2 de 4 (25 min).']);
  const tres = [est('13:00', '13:25'), seg('break', '13:25', '13:30'), est('13:30', '13:55'), seg('break', '13:55', '14:00'), est('14:00', '14:25'), seg('break', '14:25', '14:30'), est('14:30', null)];
  assert.deepEqual(resumen(avisosPomodoro(manual, sesion, tres, Z('14:40'))), ['14:55 El foco terminó | Pasá al descanso largo de 15 min.']);
  assert.deepEqual(resumen(avisosPomodoro(manual, sesion, [...tres.slice(0, 6), est('14:30', '14:55'), seg('break', '14:55', null)], Z('15:00'))), ['15:10 Pomodoro completo | Terminó el descanso largo: ya podés terminar la sesión.']);
});

test('nada que programar: sin tramo en curso, sesión cerrada, fase ya cumplida o hora ilegible', () => {
  assert.deepEqual(avisosPomodoro(plan, sesion, [est('13:00', '13:10')], Z('13:20')), []);
  assert.deepEqual(avisosPomodoro(plan, { ...sesion, ended_at: Z('14:00') }, [est('13:00', null)], Z('13:20')), []);
  assert.deepEqual(avisosPomodoro(plan, sesion, [est('13:00', null)], Z('13:25')), [], 'el foco ya terminó: lo atiende la app al abrirse');
  assert.deepEqual(avisosPomodoro(plan, sesion, [est('13:00', null)], 'x'), []);
  assert.deepEqual(avisosPomodoro(plan, { id: 'p', started_at: 'x' }, [est('13:00', null)], Z('13:10')), []);
});

test('límites: nunca pasa de las 12 horas de la sesión ni de 24 avisos', () => {
  assert.equal(MAX_AVISOS_POMODORO, 24);
  const largo = avisosPomodoro(bucle, sesion, [est('13:00', null)], Z('13:01'));
  assert.equal(largo.length, 24);
  const corto = avisosPomodoro({ ...bucle, focus_min: 1, short_min: 1, long_min: 1 }, sesion, [est('13:00', null)], Z('13:00'));
  assert.equal(corto.length, 24);
  // la sesión empezó hace casi 12 horas: solo entran los avisos que caen antes de las 12 horas (a las 01:00 UTC del día siguiente)
  const tarde = avisosPomodoro(bucle, sesion, [{ ...est('00:40', null), started_at: Z('00:40', '11') }], Z('00:45', '11'));
  assert.ok(tarde.every((a) => Date.parse(a.at) <= Date.parse(sesion.started_at) + 12 * 3600000));
  assert.equal(tarde.length, 0, 'el foco terminaría a las 01:05, después del tope de las 12 horas (01:00)');
  assert.ok(avisosPomodoro(plan, sesion, [est('13:00', null)], Z('13:10')).every((a) => a.title.length <= 120 && a.body.length <= 300));
});

test('un descanso largo en cada foco cuando hay 1 foco por ciclo', () => {
  assert.deepEqual(resumen(avisosPomodoro({ ...plan, cycles: 1, end_mode: 'loop' }, sesion, [est('13:00', null)], Z('13:10'))).slice(0, 3),
    ['13:25 Terminó el foco 1 de 1 | Descanso largo de 15 min.', '13:40 Terminó el descanso | Foco 1 de 1 (25 min).', '14:05 Terminó el foco 1 de 1 | Descanso largo de 15 min.']);
});

test('firma: igual para los mismos avisos y distinta si cambia la hora, el texto o la sesión', () => {
  const a = avisosPomodoro(plan, sesion, [est('13:00', null)], Z('13:10'));
  assert.equal(firmaAvisos('p1', a), firmaAvisos('p1', avisosPomodoro(plan, sesion, [est('13:00', null)], Z('13:12'))), 'recalcular más tarde da la misma firma');
  assert.notEqual(firmaAvisos('p1', a), firmaAvisos('p2', a));
  assert.notEqual(firmaAvisos('p1', a), firmaAvisos('p1', a.slice(1)));
  assert.notEqual(firmaAvisos('p1', a), firmaAvisos('p1', avisosPomodoro(plan, sesion, [est('13:00', '13:10'), seg('pause', '13:10', '13:20'), est('13:20', null)], Z('13:30'))));
  assert.equal(firmaAvisos('p1', []), 'p1|'); assert.equal(firmaAvisos('p1', null), 'p1|');
});
