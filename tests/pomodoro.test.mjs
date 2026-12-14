// Pruebas de js/core/pomodoro.js (hito 4-6). Ejemplos inventados, calculados a mano. Las horas «Z» son UTC; Argentina es UTC-3 (13:00Z = 10:00).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFECTO_POMODORO, avisoFaseManual, estadoPomodoro, formatoMinSeg, formularioConfig, mensajePaso, planDeConfig, planDeSesion, planValido,
  textoConfig, textoFase, transicionesPendientes, validarConfigPomodoro
} from '../js/core/pomodoro.js';

const Z = (hhmm, dia = '10') => `2026-03-${dia}T${hhmm}:00.000Z`;
const seg = (kind, a, b, extra = {}) => ({ kind, started_at: Z(a), ended_at: b ? Z(b) : null, topic_id: null, topic_name: null, subtopic_id: null, subtopic_name: null, ...extra });
const est = (a, b, t = 't1') => seg('study', a, b, { topic_id: t, topic_name: 'Tema ' + t });
const sesion = { id: 'p1', started_at: Z('13:00'), ended_at: null };
const plan = { ...DEFECTO_POMODORO };                      // 25 / 5 / 15 / 4, automático, terminar
const manual = { ...plan, phase_mode: 'manual' };
const bucle = { ...plan, end_mode: 'loop' };

test('plan: por defecto 25 / 5 / 15 / 4, automático y terminar; planValido rechaza lo que no encaja', () => {
  assert.deepEqual(DEFECTO_POMODORO, { focus_min: 25, short_min: 5, long_min: 15, cycles: 4, phase_mode: 'auto', end_mode: 'stop' });
  assert.deepEqual(planDeConfig(null), DEFECTO_POMODORO);
  assert.deepEqual(planDeConfig({ ...plan, focus_min: 50, extra: 1 }), { ...plan, focus_min: 50 });
  assert.deepEqual(planDeConfig({ focus_min: 0 }), DEFECTO_POMODORO, 'datos raros = valores por defecto');
  assert.deepEqual(planDeSesion({ pomodoro: plan }), plan);
  assert.equal(planDeSesion({ pomodoro: null }), null);
  assert.equal(planDeSesion({ pomodoro: { focus_min: 0 } }), null, 'un plan guardado inválido no es pomodoro');
  assert.equal(planDeSesion({ pomodoro: [] }), null);
  assert.equal(planDeSesion({}), null);
  for (const mal of [{ focus_min: 181 }, { focus_min: 0 }, { short_min: 61 }, { short_min: 0 }, { long_min: 121 }, { long_min: 0 }, { cycles: 13 }, { cycles: 0 }, { focus_min: 2.5 }, { focus_min: '25' }, { phase_mode: 'x' }, { end_mode: 'x' }]) {
    assert.equal(planValido({ ...plan, ...mal }), null, JSON.stringify(mal));
  }
  for (const bien of [{ focus_min: 180, short_min: 60, long_min: 120, cycles: 12 }, { focus_min: 1, short_min: 1, long_min: 1, cycles: 1 }]) assert.notEqual(planValido({ ...plan, ...bien }), null);
  assert.equal(planValido([1]), null); assert.equal(planValido('x'), null);
});

test('configuración: validar el formulario con los mismos rangos y mensajes que la base', () => {
  const f = { focus: '30', short: '6', long: '20', cycles: '3', phase: 'manual', end: 'loop' };
  assert.deepEqual(validarConfigPomodoro(f).datos, { focus_min: 30, short_min: 6, long_min: 20, cycles: 3, phase_mode: 'manual', end_mode: 'loop' });
  assert.deepEqual(formularioConfig(plan), { focus: '25', short: '5', long: '15', cycles: '4', phase: 'auto', end: 'stop' });
  const err = (cambio, re) => assert.match(validarConfigPomodoro({ ...f, ...cambio }).error, re);
  err({ focus: '0' }, /El foco tiene que ser de 1 a 180 minutos/); err({ focus: '181' }, /El foco/); err({ focus: '' }, /El foco/); err({ focus: '2.5' }, /El foco/); err({ focus: '-3' }, /El foco/);
  err({ short: '0' }, /El descanso corto tiene que ser de 1 a 60 minutos/); err({ short: '61' }, /El descanso corto/);
  err({ long: '0' }, /El descanso largo tiene que ser de 1 a 120 minutos/); err({ long: '121' }, /El descanso largo/);
  err({ cycles: '0' }, /Los focos antes del descanso largo tienen que ser de 1 a 12\./); err({ cycles: '13' }, /Los focos antes/);
  err({ phase: 'x' }, /cambio de fase/); err({ end: '' }, /descanso largo/);
  assert.equal(validarConfigPomodoro({ ...f, focus: '180', short: '60', long: '120', cycles: '12' }).error, null);
  assert.equal(validarConfigPomodoro({ ...f, focus: ' 1 ', short: '1', long: '1', cycles: '1' }).error, null);
  assert.match(textoConfig(plan), /25 min de foco · descanso corto 5 min · largo 15 min cada 4 focos · cambio automático · al final del descanso largo: terminar la sesión/);
  assert.match(textoConfig({ ...manual, cycles: 1, end_mode: 'loop' }), /cada 1 foco · cambio manual · .*seguir con otro ciclo/);
});

test('estado: foco con el estudio acumulado (la pausa no cuenta y cambiar de tema no reinicia)', () => {
  const e1 = estadoPomodoro(plan, [est('13:00', null)], Z('13:20'));
  assert.deepEqual([e1.fase, e1.numero, e1.ciclo, e1.objetivoSeg, e1.transcurridoSeg, e1.restanteSeg, e1.vencida, e1.enPausa], ['foco', 1, 1, 1500, 1200, 300, false, false]);
  assert.equal(textoFase(e1, plan), 'Foco 1 de 4 · faltan 5:00');
  const conPausa = [est('13:00', '13:10'), seg('pause', '13:10', '13:30'), est('13:30', null)];
  assert.equal(estadoPomodoro(plan, conPausa, Z('13:40')).transcurridoSeg, 1200, '10 + 10 de estudio, la pausa no suma');
  const enPausa = estadoPomodoro(plan, [est('13:00', '13:10'), seg('pause', '13:10', null)], Z('13:50'));
  assert.equal(enPausa.enPausa, true); assert.equal(enPausa.transcurridoSeg, 600); assert.equal(textoFase(enPausa, plan), 'Foco 1 de 4 · en pausa · faltan 15:00');
  const cambioTema = [est('13:00', '13:10', 't1'), est('13:10', null, 't2')];
  assert.equal(estadoPomodoro(plan, cambioTema, Z('13:20')).transcurridoSeg, 1200, 'cambiar de tema dentro del foco no reinicia el foco');
  const cumplido = estadoPomodoro(plan, [est('13:00', null)], Z('13:25'));
  assert.equal(cumplido.vencida, true); assert.equal(textoFase(cumplido, plan), 'Foco 1 de 4 · tiempo cumplido');
  assert.equal(estadoPomodoro(plan, [est('13:00', '13:10')], Z('13:20')), null, 'sin tramo en curso no hay estado');
  assert.equal(estadoPomodoro(plan, [est('13:00', null)], 'x'), null);
});

test('estado: descansos cortos y largos, número de foco y ciclo', () => {
  const corto = estadoPomodoro(plan, [est('13:00', '13:25'), seg('break', '13:25', null)], Z('13:27'));
  assert.deepEqual([corto.fase, corto.numero, corto.objetivoSeg, corto.transcurridoSeg, corto.restanteSeg], ['corto', 1, 300, 120, 180]);
  assert.equal(textoFase(corto, plan), 'Descanso corto · faltan 3:00');
  const foco2 = estadoPomodoro(plan, [est('13:00', '13:25'), seg('break', '13:25', '13:30'), est('13:30', null)], Z('13:40'));
  assert.deepEqual([foco2.fase, foco2.numero, foco2.ciclo, foco2.transcurridoSeg], ['foco', 2, 1, 600]);
  assert.equal(textoFase(foco2, plan), 'Foco 2 de 4 · faltan 15:00');
  // tres focos y tres descansos cortos ya pasaron: el cuarto descanso es el largo
  const tres = [est('13:00', '13:25'), seg('break', '13:25', '13:30'), est('13:30', '13:55'), seg('break', '13:55', '14:00'), est('14:00', '14:25'), seg('break', '14:25', '14:30'), est('14:30', '14:55')];
  const largo = estadoPomodoro(plan, [...tres, seg('break', '14:55', null)], Z('15:00'));
  assert.deepEqual([largo.fase, largo.numero, largo.objetivoSeg, largo.restanteSeg], ['largo', 4, 900, 600]);
  assert.equal(textoFase(largo, plan), 'Descanso largo · faltan 10:00');
  const nuevoCiclo = estadoPomodoro(plan, [...tres, seg('break', '14:55', '15:10'), est('15:10', null)], Z('15:15'));
  assert.deepEqual([nuevoCiclo.fase, nuevoCiclo.numero, nuevoCiclo.ciclo, nuevoCiclo.transcurridoSeg], ['foco', 1, 2, 300]);
  assert.equal(estadoPomodoro({ ...plan, cycles: 1 }, [est('13:00', '13:25'), seg('break', '13:25', null)], Z('13:26')).fase, 'largo', 'con 1 foco por ciclo todos los descansos son largos');
});

test('formato de minutos y segundos', () => {
  assert.equal(formatoMinSeg(125), '2:05'); assert.equal(formatoMinSeg(0), '0:00'); assert.equal(formatoMinSeg(3600), '60:00'); assert.equal(formatoMinSeg(-4), '0:00'); assert.equal(formatoMinSeg(NaN), '0:00');
});

test('automático: el cambio de fase se registra a la hora exacta del plan, no a la de «ahora»', () => {
  const un = (t, a) => transicionesPendientes(plan, sesion, t, Z(a));
  assert.deepEqual(un([est('13:00', null)], '13:20'), [], 'todavía faltan 5 minutos');
  assert.deepEqual(un([est('13:00', null)], '13:25'), [{ accion: 'descanso', at: Z('13:25'), tipo: 'corto' }]);
  assert.deepEqual(un([est('13:00', null)], '13:28'), [{ accion: 'descanso', at: Z('13:25'), tipo: 'corto' }], 'la app estuvo cerrada: se registra a las 13:25, no a las 13:28');
  const conPausa = [est('13:00', '13:10'), seg('pause', '13:10', '13:30'), est('13:30', null)];
  assert.deepEqual(un(conPausa, '13:49'), [{ accion: 'descanso', at: Z('13:45'), tipo: 'corto' }], 'la pausa congeló el foco: terminó a las 13:45');
  assert.deepEqual(un(conPausa, '13:50').map((x) => x.accion), ['descanso', 'foco'], 'a las 13:50 también terminó el descanso corto');
  assert.deepEqual(un([est('13:00', '13:10'), seg('pause', '13:10', null)], '16:00'), [], 'en pausa no hay cambios');
  assert.deepEqual(un([est('13:00', '13:25'), seg('break', '13:25', null)], '13:29'), [], 'al descanso corto le faltan 1 minuto');
  assert.deepEqual(un([est('13:00', '13:25'), seg('break', '13:25', null)], '13:31'), [{ accion: 'foco', at: Z('13:30'), topic_id: 't1', subtopic_id: null }], 'vuelve al último tema estudiado');
  assert.deepEqual(un([est('13:00', '13:10', 't1'), est('13:10', '13:25', 't2'), seg('break', '13:25', null)], '13:31')[0].topic_id, 't2', 'el último tema, no el primero');
  assert.deepEqual(un([est('13:00', '13:25')], '13:40'), [], 'sin tramo en curso no hay cambios');
  assert.deepEqual(un([est('13:00', '13:25'), seg('pause', '13:25', null)], '14:00'), [], 'en pausa no cambia de fase ni con el foco ya cumplido');
});

test('automático: varios cambios seguidos, descanso largo, terminar o seguir con otro ciclo', () => {
  const abierto = [est('13:00', null)];
  const p = transicionesPendientes(plan, sesion, abierto, Z('15:00'));
  assert.deepEqual(p.map((x) => [x.accion, x.at, x.tipo ?? '']), [
    ['descanso', Z('13:25'), 'corto'], ['foco', Z('13:30'), ''], ['descanso', Z('13:55'), 'corto'], ['foco', Z('14:00'), ''],
    ['descanso', Z('14:25'), 'corto'], ['foco', Z('14:30'), ''], ['descanso', Z('14:55'), 'largo']]);
  const fin = transicionesPendientes(plan, sesion, abierto, Z('15:30'));
  assert.deepEqual(fin.slice(-2).map((x) => [x.accion, x.at]), [['descanso', Z('14:55')], ['terminar', Z('15:10')]], 'termina sola al acabar el descanso largo');
  assert.equal(fin.length, 8);
  const sigue = transicionesPendientes(bucle, sesion, abierto, Z('15:30'));
  assert.deepEqual(sigue.slice(-2).map((x) => [x.accion, x.at]), [['descanso', Z('14:55')], ['foco', Z('15:10')]], 'sigue con otro ciclo');
  assert.equal(sigue.length, 8, 'el foco 5 termina a las 15:35, todavía no');
  assert.equal(transicionesPendientes(bucle, sesion, abierto, Z('15:39')).length, 9);
  assert.deepEqual(transicionesPendientes(manual, sesion, abierto, Z('15:30')), [], 'manual: nunca cambia solo');
  assert.deepEqual(transicionesPendientes(plan, sesion, abierto, 'x'), []);
  // nunca más allá de las 12 horas de la sesión: 44 cambios (el foco 18 terminaría a los 735 minutos)
  const larga = transicionesPendientes(bucle, sesion, abierto, Z('20:00', '11'));
  assert.equal(larga.length, 44);
  assert.equal(larga.at(-1).at, Z('00:50', '11').replace('00:50', '00:50'), 'el último cambio cae a los 710 minutos (00:50 UTC)');
  assert.ok(larga.every((x) => Date.parse(x.at) - Date.parse(sesion.started_at) <= 12 * 3600000));
  // con 1 foco por ciclo: foco, descanso largo, foco, ...
  assert.deepEqual(transicionesPendientes({ ...plan, cycles: 1, end_mode: 'loop' }, sesion, abierto, Z('13:41')).map((x) => [x.accion, x.tipo ?? '']), [['descanso', 'largo'], ['foco', '']]);
});

test('manual: avisos cuando la fase se cumplió', () => {
  const v = (tramos, a, p = manual) => avisoFaseManual(estadoPomodoro(p, tramos, Z(a)), p);
  assert.equal(v([est('13:00', null)], '13:24'), null);
  assert.equal(v([est('13:00', null)], '13:25'), 'El foco terminó: pasá al descanso.');
  assert.equal(v([est('13:00', '13:10'), seg('pause', '13:10', null)], '14:25'), null, 'en pausa no avisa');
  assert.equal(v([est('13:00', '13:25'), seg('pause', '13:25', null)], '14:25'), null, 'en pausa no avisa ni con el foco ya cumplido');
  assert.equal(v([est('13:00', '13:25'), seg('break', '13:25', null)], '13:30'), 'El descanso terminó: seguí con el foco.');
  assert.equal(v([est('13:00', null)], '13:25', plan), null, 'en automático no hay aviso manual');
  const tres = [est('13:00', '13:25'), seg('break', '13:25', '13:30'), est('13:30', '13:55'), seg('break', '13:55', '14:00'), est('14:00', '14:25'), seg('break', '14:25', '14:30'), est('14:30', '14:55'), seg('break', '14:55', null)];
  assert.equal(v(tres, '15:10'), 'El descanso largo terminó: ya podés terminar la sesión.');
  assert.equal(v(tres, '15:10', { ...manual, end_mode: 'loop' }), 'El descanso terminó: seguí con el foco.');
});

test('mensajes de cada cambio', () => {
  assert.equal(mensajePaso({ accion: 'descanso', at: Z('13:25'), tipo: 'corto' }), 'Terminó el foco: descanso corto desde las 10:25.');
  assert.equal(mensajePaso({ accion: 'descanso', at: Z('13:25'), tipo: 'largo' }), 'Terminó el foco: descanso largo desde las 10:25.');
  assert.equal(mensajePaso({ accion: 'foco', at: Z('13:30') }), 'Terminó el descanso: foco desde las 10:30.');
  assert.equal(mensajePaso({ accion: 'terminar', at: Z('15:10') }), 'Terminó el descanso largo: sesión terminada a las 12:10.');
});
