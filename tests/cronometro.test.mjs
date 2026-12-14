// Pruebas de js/core/cronometro.js y del aviso de estudio (hito 4-5). Ejemplos inventados, calculados a mano.
// Las horas «Z» son UTC; la hora de Argentina es UTC-3 (13:00Z = 10:00).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decidirCambio, decidirInicio, decidirTerminar, decidirToqueEstudio, etiquetaTema, formatoReloj, formularioCorreccion, lineasTramos, ordenarTramos,
  resumenDiaEstudio, sesionVencida, textoDuracionSeg, textoEstado, tiemposSesion, tramoActual, ultimoEstudio, validarCorreccion, validarSesionManual
} from '../js/core/cronometro.js';
import { TAG_ESTUDIO, URL_ESTUDIO, armarAvisoEstudio, esToqueDeEstudio, resumenToques, textoAvisoEstudio } from '../js/core/avisos.js';

const Z = (hhmm, dia = '10') => `2026-03-${dia}T${hhmm}:00.000Z`;
const materias = [{ id: 'm1', name: 'Álgebra' }, { id: 'm2', name: 'Física', archived: true }];
const temas = [{ id: 't1', subject_id: 'm1', name: 'Límites' }, { id: 't2', subject_id: 'm1', name: 'Derivadas' }, { id: 't3', subject_id: 'm2', name: 'Otro' }, { id: 't4', subject_id: 'm1', name: 'Viejo', archived: true }];
const subtemas = [{ id: 's1', topic_id: 't1', name: 'Laterales' }, { id: 's2', topic_id: 't2', name: 'Regla' }, { id: 's3', topic_id: 't1', name: 'Viejo', archived: true }];
const cat = { materias, temas, subtemas };

const seg = (kind, a, b, extra = {}) => ({ kind, started_at: Z(a), ended_at: b ? Z(b) : null, topic_id: null, topic_name: null, subtopic_id: null, subtopic_name: null, ...extra });
const estudio = (a, b, t = 't1', tn = 'Límites', s = null, sn = null) => seg('study', a, b, { topic_id: t, topic_name: tn, subtopic_id: s, subtopic_name: sn });
const cerrada = { id: 'x1', subject_id: 'm1', subject_name: 'Álgebra', started_at: Z('13:00'), ended_at: Z('14:30') };
const tramosCerrada = [estudio('13:00', '13:10'), seg('pause', '13:10', '13:20'), seg('break', '13:20', '13:30'), estudio('13:30', '14:00', 't2', 'Derivadas'), estudio('14:00', '14:30', 't2', 'Derivadas', 's2', 'Regla')];
const abierta = { id: 'x2', subject_id: 'm1', subject_name: 'Álgebra', started_at: Z('13:00'), ended_at: null };

test('tiempos: neto = suma de estudio, bruto = inicio a fin; en curso hasta «ahora»; sin «ahora» no se inventa', () => {
  assert.deepEqual(tiemposSesion(cerrada, tramosCerrada), { bruto_seg: 5400, neto_seg: 4200, pausa_seg: 600, descanso_seg: 600 });
  const tr = [estudio('13:00', '13:10'), seg('pause', '13:10', '13:30'), estudio('13:30', null)];
  assert.deepEqual(tiemposSesion(abierta, tr, Z('13:45')), { bruto_seg: 2700, neto_seg: 1500, pausa_seg: 1200, descanso_seg: 0 });
  assert.equal(tiemposSesion(abierta, tr), null);
  assert.equal(tiemposSesion({ started_at: 'basura', ended_at: Z('14:00') }, []), null);
  assert.equal(tiemposSesion(abierta, tr, Z('12:00')).bruto_seg, 0, 'un reloj atrasado no da tiempos negativos');
});

test('reloj y duraciones en texto', () => {
  assert.equal(formatoReloj(3725), '1:02:05');
  assert.equal(formatoReloj(59), '0:00:59');
  assert.equal(formatoReloj(-5), '0:00:00');
  assert.equal(formatoReloj(NaN), '0:00:00');
  assert.equal(textoDuracionSeg(4200), '1 h 10 min');
  assert.equal(textoDuracionSeg(29), '0 min');
});

test('tramos: orden por hora y por seq, tramo actual, último estudio, etiquetas', () => {
  const t = [{ ...estudio('13:00', '13:00'), seq: 2, topic_name: 'B' }, { ...estudio('13:00', '13:10'), seq: 1, topic_name: 'A' }, seg('pause', '13:10', null)];
  assert.deepEqual(ordenarTramos(t).map((x) => x.topic_name ?? x.kind), ['A', 'B', 'pause']);
  assert.equal(tramoActual(t).kind, 'pause');
  assert.equal(tramoActual(tramosCerrada), null);
  assert.equal(ultimoEstudio(t).topic_name, 'B');
  assert.equal(ultimoEstudio([seg('pause', '13:00', '13:10')]), null);
  assert.equal(etiquetaTema({ topic_name: 'T', subtopic_name: 'S' }), 'T › S');
  assert.equal(etiquetaTema({ topic_name: 'T' }), 'T');
  assert.equal(etiquetaTema({}), 'Sin tema');
  assert.equal(textoEstado(estudio('13:00', null)), 'Estudiando: Límites');
  assert.equal(textoEstado(seg('pause', '13:00', null)), 'En pausa');
  assert.equal(textoEstado(seg('break', '13:00', null)), 'En descanso');
  assert.equal(textoEstado(null), '');
});

test('sesión vencida: más de 12 horas abierta', () => {
  assert.equal(sesionVencida(abierta, Z('01:00', '11')), false);       // 12 h justas: 13:00 -> 01:00
  assert.equal(sesionVencida(abierta, Z('01:01', '11')), true);
  assert.equal(sesionVencida(cerrada, Z('23:00', '12')), false, 'una sesión cerrada no vence');
  assert.equal(sesionVencida(abierta, null), false);
});

test('empezar: materia obligatoria y activa, tema y subtema coherentes, una sola sesión en curso', () => {
  const base = { ahora: Z('13:00'), abierta: null, ...cat };
  assert.deepEqual(decidirInicio({ ...base, materiaId: 'm1', temaId: 't1', subtemaId: 's1' }).datos, { subject_id: 'm1', topic_id: 't1', subtopic_id: 's1', at: Z('13:00') });
  assert.equal(decidirInicio({ ...base, materiaId: 'm1', temaId: '', subtemaId: '' }).datos.topic_id, null, 'vacío = sin tema');
  assert.equal(decidirInicio({ ...base, materiaId: 'm1' }).mensaje, 'Empezaste a las 10:00.');
  assert.equal(decidirInicio({ ...base, materiaId: '' }).error, 'Elegí una materia.');
  assert.match(decidirInicio({ ...base, materiaId: 'm2' }).error, /no existe o está archivada/);
  assert.match(decidirInicio({ ...base, materiaId: 'nada' }).error, /no existe o está archivada/);
  assert.equal(decidirInicio({ ...base, materiaId: 'm1', subtemaId: 's1' }).error, 'Un subtema necesita su tema.');
  assert.match(decidirInicio({ ...base, materiaId: 'm1', temaId: 't3' }).error, /no es de la materia/);
  assert.match(decidirInicio({ ...base, materiaId: 'm1', temaId: 't4' }).error, /archivado/);
  assert.match(decidirInicio({ ...base, materiaId: 'm1', temaId: 't1', subtemaId: 's2' }).error, /no es del tema/);
  assert.match(decidirInicio({ ...base, materiaId: 'm1', temaId: 't1', subtemaId: 's3' }).error, /archivado/);
  assert.match(decidirInicio({ ...base, materiaId: 'm1', abierta }).error, /Ya hay una sesión en curso desde 10\/3 10:00/);
  assert.match(decidirInicio({ ...base, ahora: 'no', materiaId: 'm1' }).error, /No pude leer la hora/);
});

test('pausa, descanso, seguir y cambiar de tema', () => {
  const estudiando = [estudio('13:00', null, 't1', 'Límites', 's1', 'Laterales')];
  const base = { sesion: abierta, tramos: estudiando, ahora: Z('13:20'), temas, subtemas };
  const p = decidirCambio({ ...base, accion: 'pausa' });
  assert.deepEqual(p.datos, { kind: 'pause', topic_id: null, subtopic_id: null, at: Z('13:20') });
  assert.equal(p.mensaje, 'Pausa desde las 10:20.');
  assert.equal(decidirCambio({ ...base, accion: 'descanso' }).datos.kind, 'break');
  assert.equal(decidirCambio({ ...base, accion: 'descanso' }).mensaje, 'Descanso desde las 10:20.');
  // cambiar de tema
  assert.deepEqual(decidirCambio({ ...base, accion: 'cambiar', temaId: 't2', subtemaId: 's2' }).datos, { kind: 'study', topic_id: 't2', subtopic_id: 's2', at: Z('13:20') });
  assert.equal(decidirCambio({ ...base, accion: 'cambiar', temaId: 't2' }).mensaje, 'Cambiaste de tema a las 10:20.');
  assert.equal(decidirCambio({ ...base, accion: 'cambiar', temaId: 't1', subtemaId: 's1' }).error, 'Elegiste el mismo tema que ya estás estudiando.');
  assert.equal(decidirCambio({ ...base, accion: 'cambiar', temaId: 't1' }).error, null, 'mismo tema pero sin subtema ya es otro tramo');
  assert.equal(decidirCambio({ ...base, accion: 'cambiar', temaId: '', subtemaId: '' }).error, null, 'pasar a «sin tema» es un cambio');
  assert.match(decidirCambio({ ...base, accion: 'cambiar', temaId: 't3' }).error, /no es de la materia/);
  assert.equal(decidirCambio({ ...base, accion: 'seguir' }).error, 'Ya estás estudiando.');
  // desde pausa o descanso
  const enPausa = { ...base, tramos: [estudio('13:00', '13:10'), seg('pause', '13:10', null)] };
  assert.equal(decidirCambio({ ...enPausa, accion: 'pausa' }).error, 'Ya estás en pausa.');
  assert.equal(decidirCambio({ ...enPausa, accion: 'descanso' }).datos.kind, 'break');
  assert.deepEqual(decidirCambio({ ...enPausa, accion: 'seguir', temaId: 't1', subtemaId: '' }).datos, { kind: 'study', topic_id: 't1', subtopic_id: null, at: Z('13:20') });
  assert.equal(decidirCambio({ ...enPausa, accion: 'seguir', temaId: 't1' }).mensaje, 'Seguís estudiando desde las 10:20.');
  assert.equal(decidirCambio({ ...enPausa, accion: 'cambiar', temaId: 't2' }).error, 'Para cambiar de tema primero tocá «Seguir estudiando».');
  const enDescanso = { ...base, tramos: [estudio('13:00', '13:10'), seg('break', '13:10', null)] };
  assert.equal(decidirCambio({ ...enDescanso, accion: 'descanso' }).error, 'Ya estás en descanso.');
  // errores generales
  assert.equal(decidirCambio({ ...base, sesion: null, accion: 'pausa' }).error, 'No hay una sesión en curso.');
  assert.equal(decidirCambio({ ...base, sesion: cerrada, accion: 'pausa' }).error, 'No hay una sesión en curso.');
  assert.equal(decidirCambio({ ...base, accion: 'volar' }).error, 'Esa acción no existe.');
  assert.match(decidirCambio({ ...base, tramos: [], accion: 'pausa' }).error, /no tiene un tramo en curso/);
  assert.match(decidirCambio({ ...base, ahora: Z('12:59'), accion: 'pausa' }).error, /anterior al inicio del tramo actual/);
  assert.match(decidirCambio({ ...base, ahora: Z('01:01', '11'), accion: 'pausa' }).error, /más de 12 horas/);
  assert.equal(decidirCambio({ ...base, ahora: Z('01:00', '11'), accion: 'pausa' }).error, null, '12 h justas todavía se puede');
  assert.match(decidirCambio({ ...base, ahora: 'x', accion: 'pausa' }).error, /No pude leer la hora/);
});

test('terminar: bruto y neto en el mensaje; hora a mano; errores', () => {
  const tr = [estudio('13:00', '13:10'), seg('pause', '13:10', '13:20'), estudio('13:20', null)];
  const r = decidirTerminar({ sesion: abierta, tramos: tr, ahora: Z('14:00') });
  assert.deepEqual(r.datos, { at: Z('14:00') });
  assert.equal(r.mensaje, 'Sesión terminada: de 10:00 a 11:00 · bruto 1 h, neto 50 min.');
  const manual = decidirTerminar({ sesion: abierta, tramos: tr, ahora: Z('23:00'), fin: Z('15:00') });
  assert.equal(manual.datos.at, Z('15:00'));
  assert.equal(manual.mensaje, 'Sesión terminada: de 10:00 a 12:00 · bruto 2 h, neto 1 h 50 min.');
  assert.equal(decidirTerminar({ sesion: null, tramos: tr, ahora: Z('14:00') }).error, 'No hay una sesión en curso.');
  assert.equal(decidirTerminar({ sesion: cerrada, tramos: tr, ahora: Z('14:00') }).error, 'No hay una sesión en curso.');
  assert.match(decidirTerminar({ sesion: abierta, tramos: tr, ahora: Z('14:00'), fin: Z('13:00') }).error, /posterior al inicio/);
  assert.match(decidirTerminar({ sesion: abierta, tramos: tr, ahora: Z('14:00'), fin: Z('15:00') }).error, /en el futuro/);
  assert.match(decidirTerminar({ sesion: abierta, tramos: tr, ahora: Z('23:00', '11'), fin: Z('01:01', '11') }).error, /más de 12 horas/);
  assert.equal(decidirTerminar({ sesion: abierta, tramos: tr, ahora: Z('23:00', '11'), fin: Z('01:00', '11') }).error, null, '12 h justas se puede');
  assert.match(decidirTerminar({ sesion: abierta, tramos: tr, ahora: Z('14:00'), fin: Z('13:10') }).error, /anterior al inicio del tramo actual \(10:20\)/);
  assert.match(decidirTerminar({ sesion: abierta, tramos: tr, ahora: Z('14:00'), fin: 'basura' }).error, /no es válida/);
  assert.match(decidirTerminar({ sesion: abierta, tramos: tr, ahora: 'x' }).error, /No pude leer la hora/);
});

test('toque sobre el aviso: termina la sesión con la hora exacta del toque', () => {
  const tr = [estudio('13:00', '13:30'), seg('pause', '13:30', null)];
  const toque = (hhmm, extra = {}) => ({ iso: Z(hhmm), tag: TAG_ESTUDIO, datos: { sesionId: 'x2' }, ...extra });
  const base = { sesion: abierta, tramos: tr, ahora: Z('15:00') };
  const ok = decidirToqueEstudio({ ...base, toque: toque('14:00') });
  assert.equal(ok.accion, 'cerrar'); assert.equal(ok.ended_at, Z('14:00'));
  assert.equal(ok.mensaje, 'Registrado desde el aviso: de 10:00 a 11:00 · bruto 1 h, neto 30 min.');
  assert.equal(decidirToqueEstudio({ ...base, toque: toque('14:00', { datos: {} }) }).accion, 'cerrar', 'sin id de sesión en el aviso también cierra');
  const ign = (t, re, b = base) => { const r = decidirToqueEstudio({ ...b, toque: t }); assert.equal(r.accion, 'ignorar'); assert.equal(r.ended_at, null); assert.match(r.mensaje, re); };
  ign({ iso: 'basura', tag: TAG_ESTUDIO }, /hora inválida/);
  ign(toque('14:00'), /ya no corresponde/, { ...base, sesion: null });
  ign(toque('14:00'), /ya no corresponde/, { ...base, sesion: cerrada });
  ign(toque('14:00', { datos: { sesionId: 'otra' } }), /otra sesión de estudio/);
  ign(toque('13:00'), /anterior al inicio de la sesión/);
  ign(toque('13:20'), /anterior al inicio del tramo actual/);
  ign(toque('16:00'), /en el futuro/);
  const v = decidirToqueEstudio({ ...base, ahora: Z('23:00', '11'), toque: { iso: Z('01:01', '11'), tag: TAG_ESTUDIO, datos: { sesionId: 'x2' } } });
  assert.equal(v.accion, 'corregir'); assert.match(v.mensaje, /más de 12 horas/);
  assert.equal(decidirToqueEstudio({ ...base, ahora: Z('23:00', '11'), toque: { iso: Z('01:00', '11'), tag: TAG_ESTUDIO } }).accion, 'cerrar');
});

const ahoraM = Z('20:00');
const dMan = (extra = {}) => ({ materiaId: 'm1', temaId: 't1', subtemaId: '', inicio: '2026-03-10T09:00', fin: '2026-03-10T11:00', pausa: '10', descanso: '20', ...extra });
test('cargar a mano: reglas y datos listos para guardar', () => {
  const r = validarSesionManual(dMan(), ahoraM, [], cat);
  assert.deepEqual(r.datos, { subject_id: 'm1', topic_id: 't1', subtopic_id: null, started_at: Z('12:00'), ended_at: Z('14:00'), pause_min: 10, break_min: 20 });
  assert.deepEqual(validarSesionManual(dMan({ temaId: '', pausa: '', descanso: '' }), ahoraM, [], cat).datos.pause_min, 0);
  const err = (f, re, otras = []) => assert.match(validarSesionManual(dMan(f), ahoraM, otras, cat).error, re);
  err({ materiaId: '' }, /Elegí una materia/);
  err({ materiaId: 'm2' }, /no existe o está archivada/);
  err({ subtemaId: 's2' }, /no es del tema/);
  err({ temaId: '', subtemaId: 's1' }, /necesita su tema/);
  err({ inicio: '' }, /hora de inicio válida/);
  err({ fin: '2026-02-30T10:00' }, /hora de fin válida/);
  err({ fin: '2026-03-10T09:00' }, /posterior al inicio/);
  err({ inicio: '2026-03-10T04:59', fin: '2026-03-10T17:00', pausa: '0', descanso: '0' }, /más de 12 horas/);
  err({ inicio: '2026-03-10T17:30', fin: '2026-03-10T18:30' }, /en el futuro/);
  err({ pausa: '-1' }, /número entero/);
  err({ pausa: '1.5' }, /número entero/);
  err({ descanso: '721' }, /no puede pasar de 720/);
  err({ pausa: '60', descanso: '60' }, /al menos 1 minuto/);
  assert.equal(validarSesionManual(dMan({ pausa: '60', descanso: '59' }), ahoraM, [], cat).error, null, '1 minuto de neto justo alcanza');
  assert.equal(validarSesionManual(dMan({ inicio: '2026-03-10T05:00', fin: '2026-03-10T17:00' }), ahoraM, [], cat).error, null, '12 h justas se puede');
  const otra = { id: 'o', started_at: Z('13:00'), ended_at: Z('15:00') };
  err({}, /Se superpone con otra sesión \(10\/3 10:00 a 12:00\)/, [otra]);
  assert.equal(validarSesionManual(dMan({ fin: '2026-03-10T10:00', pausa: '', descanso: '' }), ahoraM, [otra], cat).error, null, 'pegadas no se superponen');
  assert.match(validarSesionManual(dMan(), ahoraM, [{ id: 'q', started_at: Z('11:00'), ended_at: null }], cat).error, /en curso/);
  assert.match(validarSesionManual(dMan(), 'x', [], cat).error, /No pude leer la hora/);
});

test('corregir inicio y fin: respeta el primer y el último tramo y las demás sesiones', () => {
  const f = formularioCorreccion(cerrada);
  assert.deepEqual(f, { inicio: '2026-03-10T10:00', fin: '2026-03-10T11:30' });
  assert.deepEqual(validarCorreccion({ inicio: '2026-03-10T09:55', fin: '2026-03-10T11:35' }, cerrada, tramosCerrada, ahoraM, []).datos, { started_at: Z('12:55'), ended_at: Z('14:35') });
  const err = (form, re, otras = []) => assert.match(validarCorreccion(form, cerrada, tramosCerrada, ahoraM, otras).error, re);
  err({ inicio: '2026-03-10T10:15', fin: '2026-03-10T11:30' }, /posterior al final del primer tramo \(10:10\)/);
  err({ inicio: '2026-03-10T10:00', fin: '2026-03-10T10:59' }, /anterior al comienzo del último tramo \(11:00\)/);
  assert.equal(validarCorreccion({ inicio: '2026-03-10T10:10', fin: '2026-03-10T11:00' }, cerrada, tramosCerrada, ahoraM, []).error, null, 'justo en los bordes se puede');
  err({ inicio: '2026-03-10T10:00', fin: '2026-03-10T10:00' }, /posterior al inicio/);
  err({ inicio: '2026-03-09T21:00', fin: '2026-03-10T10:00' }, /más de 12 horas/);
  err({ inicio: '2026-03-10T17:00', fin: '2026-03-10T18:00' }, /en el futuro/);
  err({ inicio: 'x', fin: '2026-03-10T11:30' }, /hora de inicio válida/);
  err({ inicio: '2026-03-10T10:00', fin: '' }, /hora de fin válida/);
  err({ inicio: '2026-03-10T10:00', fin: '2026-03-10T11:30' }, /Se superpone/, [{ id: 'o', started_at: Z('14:00'), ended_at: Z('15:00') }, { id: 'p', started_at: Z('14:20'), ended_at: Z('16:00') }]);
  assert.equal(validarCorreccion({ inicio: '2026-03-10T10:00', fin: '2026-03-10T11:30' }, cerrada, tramosCerrada, ahoraM, [{ id: 'x1', started_at: Z('13:00'), ended_at: Z('14:30') }]).error, null, 'no se superpone consigo misma');
  assert.match(validarCorreccion({ inicio: '2026-03-10T10:00', fin: '2026-03-10T11:30' }, abierta, [], ahoraM, []).error, /sesión terminada/);
});

test('resumen del día: sesiones que terminaron ese día; sin sesiones todo es null; líneas por tramo', () => {
  const otra = { id: 'x3', subject_id: 'm1', subject_name: 'Álgebra', started_at: Z('05:00'), ended_at: Z('06:00') };   // 02:00 a 03:00 locales del 10/3
  const tramosDe = (id) => ({ x1: tramosCerrada, x3: [estudio('05:00', '06:00')] }[id]);
  const r = resumenDiaEstudio([otra, cerrada, abierta], tramosDe, '2026-03-10');
  assert.equal(r.sesiones.length, 2);                      // las dos cerradas del 10/3 (por hora de inicio); la abierta no cuenta
  assert.deepEqual(r.sesiones.map((f) => f.sesion.id), ['x3', 'x1']);
  assert.equal(r.bruto_seg, 5400 + 3600);
  assert.equal(r.neto_seg, 4200 + 3600);
  // una sesión que cruza la medianoche cuenta para el día en que TERMINÓ (empezó a las 23:30 del 9/3 y terminó a las 00:30 del 10/3)
  const noche = { id: 'x4', subject_id: 'm1', subject_name: 'Álgebra', started_at: Z('02:30'), ended_at: Z('03:30') };
  const tramosNoche = () => [estudio('02:30', '03:30')];
  assert.deepEqual(resumenDiaEstudio([noche], tramosNoche, '2026-03-10').sesiones.map((f) => f.sesion.id), ['x4']);
  assert.deepEqual(resumenDiaEstudio([noche], tramosNoche, '2026-03-09'), { sesiones: [], bruto_seg: null, neto_seg: null });
  const vacio = resumenDiaEstudio([cerrada], tramosDe, '2026-03-12');
  assert.deepEqual(vacio, { sesiones: [], bruto_seg: null, neto_seg: null });
  assert.deepEqual(resumenDiaEstudio(null, tramosDe, '2026-03-10'), { sesiones: [], bruto_seg: null, neto_seg: null });
  assert.deepEqual(lineasTramos(tramosCerrada), [
    '10:00–10:10 · Estudio: Límites (10 min)', '10:10–10:20 · Pausa (10 min)', '10:20–10:30 · Descanso (10 min)',
    '10:30–11:00 · Estudio: Derivadas (30 min)', '11:00–11:30 · Estudio: Derivadas › Regla (30 min)'
  ]);
});

test('aviso de estudio: título según el tramo, id de sesión y toque', () => {
  const a = armarAvisoEstudio(abierta, estudio('13:00', null));
  assert.equal(a.titulo, 'Estudiando Álgebra desde 10:00');
  assert.equal(a.opciones.tag, TAG_ESTUDIO);
  assert.equal(a.opciones.requireInteraction, true);
  assert.deepEqual(a.opciones.data, { tipo: 'estudio-fin', url: URL_ESTUDIO, sesionId: 'x2', desde: Z('13:00') });
  assert.equal(URL_ESTUDIO, './#/estudio/cronometro');
  assert.equal(armarAvisoEstudio(abierta, seg('pause', '13:30', null)).titulo, 'En pausa desde 10:30 · Álgebra');
  assert.equal(armarAvisoEstudio(abierta, seg('break', '13:45', null)).titulo, 'En descanso desde 10:45 · Álgebra');
  assert.equal(armarAvisoEstudio(abierta).titulo, 'Estudiando Álgebra desde 10:00');
  assert.equal(esToqueDeEstudio({ tag: TAG_ESTUDIO }), true);
  assert.equal(esToqueDeEstudio({ tag: 'giro180-sueno' }), false);
  assert.match(textoAvisoEstudio('mostrado'), /tocalo cuando termines/);
  assert.match(textoAvisoEstudio('sin-permiso'), /Vida → Avisos/);
  assert.equal(textoAvisoEstudio('error'), '');
  assert.match(resumenToques([{ iso: Z('13:00'), tag: TAG_ESTUDIO }], Z('13:01'))[0], /aviso de estudio \(pendiente de registrar\)/);
});
