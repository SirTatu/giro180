// Pruebas de la lógica de acciones sociales (hito 4-2c). Datos inventados; las horas están en UTC (Argentina = UTC-3: 15:00Z son las 12:00 locales).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DURACIONES_RAPIDAS, TIPOS_SUGERIDOS, ordenarTipos, validarTipo, tiposSugeridosFaltantes, decidirRapida, validarAccion, formularioDeAccion,
  resumenDia, resumenSemana, limitesSemana, lineasAccion, textoResumen, mensajeRapida
} from '../js/core/sociales.js';
import { traducirError } from '../js/core/gym.js';

const AHORA = '2026-03-11T15:00:00Z';                                          // 11/3 12:00 en Argentina
const tipos = [{ id: 't1', name: 'Conversación', archived: false }, { id: 't2', name: 'Llamada', archived: false }, { id: 't3', name: 'Viejo', archived: true }];
const form = (extra = {}) => ({ tipoId: 't1', cuando: '2026-03-11T09:30', conQuien: '', duracion: '', nota: '', ...extra });
const valida = (extra, opc = {}) => validarAccion(form(extra), { tipos, ahora: AHORA, ...opc });

test('constantes: duraciones rápidas y tipos sugeridos', () => {
  assert.deepEqual(DURACIONES_RAPIDAS, [15, 30, 60, 90]);
  assert.deepEqual(TIPOS_SUGERIDOS, ['Conversación', 'Salida o encuentro', 'Llamada o mensaje', 'Actividad en grupo', 'Otro']);
});

test('validarTipo: vacío, largo, repetido (sin distinguir mayúsculas ni espacios de los bordes) y renombrar', () => {
  assert.equal(validarTipo('   ', tipos).error, 'Escribí el nombre del tipo.');
  assert.equal(validarTipo(null, tipos).error, 'Escribí el nombre del tipo.');
  assert.equal(validarTipo('x'.repeat(60), tipos).error, null);                 // 60 es el máximo
  assert.match(validarTipo('x'.repeat(61), tipos).error, /60 caracteres/);
  assert.equal(validarTipo('  Charla  ', tipos).nombre, 'Charla');              // se guarda sin espacios de los bordes
  assert.equal(validarTipo('  CONVERSACIÓN ', tipos).error, 'Ya existe un tipo con ese nombre.');
  assert.match(validarTipo('viejo', tipos).error, /está archivado/);            // repetido con uno archivado: avisa cómo seguir
  assert.equal(validarTipo('Conversación', tipos, 't1').error, null);           // renombrar a su mismo nombre no es un repetido
  assert.equal(validarTipo('Llamada', tipos, 't1').error, 'Ya existe un tipo con ese nombre.');
  assert.equal(validarTipo('Nuevo', undefined).nombre, 'Nuevo');
});

test('tiposSugeridosFaltantes: solo los que no existen (archivados incluidos)', () => {
  assert.deepEqual(tiposSugeridosFaltantes([]), TIPOS_SUGERIDOS);
  assert.deepEqual(tiposSugeridosFaltantes(undefined), TIPOS_SUGERIDOS);
  assert.deepEqual(tiposSugeridosFaltantes([{ name: ' conversación ' }, { name: 'Otro', archived: true }]), ['Salida o encuentro', 'Llamada o mensaje', 'Actividad en grupo']);
  assert.deepEqual(tiposSugeridosFaltantes(TIPOS_SUGERIDOS.map((name) => ({ name }))), []);
});

test('ordenarTipos: activos primero, después archivados, cada grupo por nombre', () => {
  const lista = [{ id: 'a', name: 'Zeta', archived: true }, { id: 'b', name: 'Salida' }, { id: 'c', name: 'Álamo', archived: true }, { id: 'd', name: 'Charla' }];
  assert.deepEqual(ordenarTipos(lista).map((t) => t.id), ['d', 'b', 'c', 'a']);
  assert.deepEqual(lista.map((t) => t.id), ['a', 'b', 'c', 'd']);              // no modifica la lista original
});

test('decidirRapida: guarda «ahora» sin con quién, duración ni nota; rechaza tipo ausente, archivado u hora ilegible', () => {
  const r = decidirRapida({ tipo: tipos[0], ahora: AHORA });
  assert.equal(r.error, null);
  assert.deepEqual(r.datos, { type_id: 't1', type_name: 'Conversación', happened_at: '2026-03-11T15:00:00.000Z', with_text: null, duration_min: null, note: null });
  assert.equal(decidirRapida({ tipo: null, ahora: AHORA }).error, 'Elegí un tipo.');
  assert.equal(decidirRapida({ tipo: tipos[2], ahora: AHORA }).error, 'Ese tipo está archivado.');
  assert.equal(decidirRapida({ tipo: tipos[0], ahora: 'ayer' }).error, 'No pude leer la hora del dispositivo.');
  assert.equal(decidirRapida({ tipo: tipos[0], ahora: null }).error, 'No pude leer la hora del dispositivo.');
});

test('validarAccion: formulario completo y mínimo', () => {
  const r = valida({ conQuien: '  Ana ', duracion: ' 45 ', nota: ' charla larga ' });
  assert.equal(r.error, null);
  assert.deepEqual(r.datos, { type_id: 't1', type_name: 'Conversación', happened_at: '2026-03-11T12:30:00.000Z', with_text: 'Ana', duration_min: 45, note: 'charla larga', group_id: null, person_ids: [] });
  assert.deepEqual(valida({}).datos, { type_id: 't1', type_name: 'Conversación', happened_at: '2026-03-11T12:30:00.000Z', with_text: null, duration_min: null, note: null, group_id: null, person_ids: [] });
});

test('validarAccion: tipo (ausente, archivado) y foto del nombre al corregir', () => {
  assert.equal(valida({ tipoId: 'nada' }).error, 'Elegí un tipo.');
  assert.equal(valida({ tipoId: '' }).error, 'Elegí un tipo.');
  assert.match(valida({ tipoId: 't3' }).error, /archivado/);
  // corregir una acción cuyo tipo se archivó después: se acepta mientras no se cambie de tipo
  const vieja = { type_id: 't3', type_name: 'Nombre de entonces' };
  const ok = valida({ tipoId: 't3' }, { accionActual: vieja });
  assert.equal(ok.error, null);
  assert.equal(ok.datos.type_name, 'Nombre de entonces');                        // conserva la foto aunque el tipo se haya renombrado
  // si cambia de tipo, la foto es el nombre del tipo nuevo
  assert.equal(valida({ tipoId: 't2' }, { accionActual: vieja }).datos.type_name, 'Llamada');
  // mismo tipo vigente que se renombró: también conserva la foto
  assert.equal(valida({ tipoId: 't1' }, { accionActual: { type_id: 't1', type_name: 'Charla (nombre viejo)' } }).datos.type_name, 'Charla (nombre viejo)');
});

test('validarAccion: fecha y hora (vacía, inválida, futuro con tolerancia de un minuto)', () => {
  assert.equal(valida({ cuando: '' }).error, 'Completá la fecha y la hora.');
  assert.equal(valida({ cuando: '2026-02-30T10:00' }).error, 'La fecha y la hora no son válidas.');
  assert.equal(valida({ cuando: 'ayer' }).error, 'La fecha y la hora no son válidas.');
  assert.equal(valida({ cuando: '2026-03-11T12:01' }).error, null);              // ahora son las 12:00: un minuto de tolerancia
  assert.equal(valida({ cuando: '2026-03-11T12:02' }).error, 'La fecha y la hora no pueden estar en el futuro.');
  assert.equal(valida({ cuando: '2026-03-12T09:00' }).error, 'La fecha y la hora no pueden estar en el futuro.');
  assert.equal(validarAccion(form(), { tipos, ahora: 'nada' }).error, 'No pude leer la hora del dispositivo.');
});

test('validarAccion: duración (vacía = sin dato; 1 a 1440), con quién (120) y nota (500)', () => {
  assert.equal(valida({ duracion: '' }).datos.duration_min, null);              // sin duración: null, nunca 0
  assert.equal(valida({ duracion: '1' }).datos.duration_min, 1);
  assert.equal(valida({ duracion: '1440' }).datos.duration_min, 1440);
  assert.match(valida({ duracion: '0' }).error, /1 minuto o más/);
  assert.match(valida({ duracion: '1441' }).error, /1440 minutos/);
  for (const mal of ['abc', '1.5', '-5', '3 h']) assert.match(valida({ duracion: mal }).error, /número entero/, mal);
  assert.equal(valida({ conQuien: 'x'.repeat(120) }).error, null);
  assert.match(valida({ conQuien: 'x'.repeat(121) }).error, /120 caracteres/);
  assert.equal(valida({ nota: 'x'.repeat(500) }).error, null);
  assert.match(valida({ nota: 'x'.repeat(501) }).error, /500 caracteres/);
  assert.equal(valida({ conQuien: '   ', nota: '   ' }).datos.with_text, null);
});

test('formularioDeAccion: valores del formulario, vacío donde no hay dato', () => {
  const a = { type_id: 't1', type_name: 'Conversación', happened_at: '2026-03-11T12:30:00.000Z', with_text: 'Ana', duration_min: 45, note: 'hola' };
  assert.deepEqual(formularioDeAccion(a), { tipoId: 't1', cuando: '2026-03-11T09:30', conQuien: 'Ana', duracion: '45', nota: 'hola', grupoId: '', personasIds: [] });
  assert.deepEqual(formularioDeAccion({ ...a, with_text: null, duration_min: null, note: null }), { tipoId: 't1', cuando: '2026-03-11T09:30', conQuien: '', duracion: '', nota: '', grupoId: '', personasIds: [] });
  // ida y vuelta: lo que se muestra para corregir se vuelve a guardar igual
  assert.equal(valida(formularioDeAccion(a)).datos.happened_at, a.happened_at);
});

// Semana del lunes 9 al domingo 15 de marzo de 2026 (hora de Argentina):
//  a0 domingo 8 (semana anterior) · a1 lun 9 10:00, 30 min · a2 lun 9 20:00, sin duración · a3 lun 9 23:30 (02:30Z del 10), 45 min
//  a4 mié 11 09:00, 60 min · a5 dom 15 23:59 (02:59Z del 16), sin duración · a6 lun 16 00:00 (03:00Z, semana siguiente)
const acc = (id, iso, dur) => ({ id, type_id: 't1', type_name: 'Conversación', happened_at: iso, with_text: null, duration_min: dur, note: null });
const A = [acc('a6', '2026-03-16T03:00:00Z', 20), acc('a3', '2026-03-10T02:30:00Z', 45), acc('a1', '2026-03-09T13:00:00Z', 30), acc('a5', '2026-03-16T02:59:00Z', null),
  acc('a0', '2026-03-08T20:00:00Z', 10), acc('a4', '2026-03-11T12:00:00Z', 60), acc('a2', '2026-03-09T23:00:00Z', null)];

test('resumenDia: un día con acciones (en orden), con minutos solo de las que tienen duración', () => {
  const d = resumenDia(A, '2026-03-09');
  assert.deepEqual(d.acciones.map((a) => a.id), ['a1', 'a2', 'a3']);              // a3 es de las 23:30 locales del 9 aunque en UTC ya sea el 10
  assert.equal(d.cantidad, 3);
  assert.equal(d.minutos, 75);                                                    // 30 + 45: la acción sin duración no suma ni se inventa
  assert.equal(d.con_duracion, 2);
  assert.equal(d.sin_duracion, 1);
});

test('resumenDia: día sin acciones o sin duraciones = sin dato (null), nunca 0 minutos', () => {
  const vacio = resumenDia(A, '2026-03-10');
  assert.equal(vacio.cantidad, 0);
  assert.equal(vacio.minutos, null);
  assert.deepEqual(vacio.acciones, []);
  const sinDur = resumenDia(A, '2026-03-15');
  assert.equal(sinDur.cantidad, 1);
  assert.equal(sinDur.minutos, null);
  assert.equal(resumenDia(undefined, '2026-03-10').cantidad, 0);
});

test('resumenSemana: lunes a domingo, fronteras de medianoche y totales solo sobre lo que tiene duración', () => {
  const s = resumenSemana(A, '2026-03-12');                                      // un jueves
  assert.equal(s.desde, '2026-03-09');
  assert.equal(s.hasta, '2026-03-15');
  assert.deepEqual(s.dias.map((d) => d.fecha), ['2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14', '2026-03-15']);
  assert.deepEqual(s.dias.map((d) => d.cantidad), [3, 0, 1, 0, 0, 0, 1]);
  assert.equal(s.cantidad, 5);                                                    // sin a0 (domingo 8) ni a6 (lunes 16 00:00)
  assert.equal(s.minutos, 135);                                                   // 30 + 45 + 60
  assert.equal(s.con_duracion, 3);
  assert.equal(s.sin_duracion, 2);
  assert.equal(s.dias_con_acciones, 3);
  assert.equal(resumenSemana(A, '2026-03-15').desde, '2026-03-09');              // el domingo es de la semana que termina
  assert.equal(resumenSemana(A, '2026-03-16').desde, '2026-03-16');              // el lunes siguiente abre otra semana
  assert.equal(resumenSemana(A, '2026-03-16').cantidad, 1);
});

test('resumenSemana sin acciones: todo sin dato', () => {
  const s = resumenSemana([], '2026-03-12');
  assert.equal(s.cantidad, 0);
  assert.equal(s.minutos, null);
  assert.equal(s.dias_con_acciones, 0);
  assert.equal(s.dias.length, 7);
  assert.equal(textoResumen(s), '—');
});

test('limitesSemana: del lunes 00:00 al lunes siguiente 00:00, hora de Argentina', () => {
  assert.deepEqual(limitesSemana('2026-03-12'), { desde: '2026-03-09T03:00:00.000Z', hasta: '2026-03-16T03:00:00.000Z' });
  assert.deepEqual(limitesSemana('2026-03-09'), limitesSemana('2026-03-15'));
});

test('textos: líneas de una acción y resumen', () => {
  const a1 = { ...acc('x', '2026-03-09T13:00:00Z', 30), with_text: 'Ana', note: 'charla larga' };
  assert.deepEqual(lineasAccion(a1), ['10:00 · Conversación · con Ana · 30 min', 'charla larga']);
  assert.deepEqual(lineasAccion({ ...acc('y', '2026-03-09T23:00:00Z', null), type_name: 'Salida' }), ['20:00 · Salida']);
  assert.deepEqual(lineasAccion(acc('z', '2026-03-09T13:00:00Z', 90)), ['10:00 · Conversación · 1 h 30 min']);
  const s = resumenSemana(A, '2026-03-12');
  assert.equal(textoResumen(s.dias[0]), '3 acciones · 1 h 15 min (2 de 3 con duración)');
  assert.equal(textoResumen(s.dias[1]), '—');
  assert.equal(textoResumen(s.dias[2]), '1 acción · 1 h');
  assert.equal(textoResumen(s.dias[6]), '1 acción · sin duración cargada');
  assert.equal(textoResumen(s), '5 acciones · 2 h 15 min (3 de 5 con duración)');
  assert.equal(textoResumen(null), '—');
  assert.equal(mensajeRapida({ type_name: 'Llamada o mensaje', happened_at: '2026-03-11T15:00:00.000Z' }), 'Guardé «Llamada o mensaje» a las 12:00.');
});

test('traducirError: un tipo repetido en la base se explica con palabras', () => {
  const e = { code: '23505', message: 'duplicate key value violates unique constraint "social_types_nombre_uq"' };
  assert.equal(traducirError(e), 'Ya existe un tipo con ese nombre.');
});

// ---------- hito 4-2d: grupo y personas en la acción ----------
const grupos = [{ id: 'g1', name: 'Amigos', archived: false }, { id: 'g2', name: 'Viejo grupo', archived: true }];
const gente = [{ id: 'ana', name: 'Ana' }, { id: 'beto', name: 'Beto' }, { id: 'carla', name: 'Carla', archived: true }];
const conPG = (extra, opc = {}) => valida(extra, { grupos, personas: gente, ...opc });

test('validarAccion: grupo y personas válidos (sin repetidos, el orden no importa) y vacíos por defecto', () => {
  const r = conPG({ grupoId: 'g1', personasIds: ['beto', 'ana', 'beto'] });
  assert.equal(r.error, null);
  assert.equal(r.datos.group_id, 'g1');
  assert.deepEqual(r.datos.person_ids, ['beto', 'ana']);
  const sin = conPG({});
  assert.equal(sin.datos.group_id, null); assert.deepEqual(sin.datos.person_ids, []);
  const soloPersonas = conPG({ personasIds: ['ana'] });                          // personas sueltas, sin grupo
  assert.equal(soloPersonas.datos.group_id, null); assert.deepEqual(soloPersonas.datos.person_ids, ['ana']);
  const soloGrupo = conPG({ grupoId: 'g1' });                                      // grupo sin ninguna persona tildada: es válido
  assert.equal(soloGrupo.error, null); assert.deepEqual(soloGrupo.datos.person_ids, []);
});

test('validarAccion: grupo o persona inexistente o archivado (solo se aceptan si ya estaban en la acción)', () => {
  assert.equal(conPG({ grupoId: 'nada' }).error, 'El grupo elegido ya no existe. Actualizá la pantalla.');
  assert.equal(conPG({ personasIds: ['nadie'] }).error, 'Una de las personas elegidas ya no existe. Actualizá la pantalla.');
  assert.equal(conPG({ grupoId: 'g2' }).error, 'El grupo «Viejo grupo» está archivado: elegí otro o reactivalo.');
  assert.equal(conPG({ personasIds: ['carla'] }).error, '«Carla» está archivada: sacala de la selección o reactivala.');
  // corregir una acción que ya tenía ese grupo / esa persona: se acepta
  assert.equal(conPG({ grupoId: 'g2' }, { accionActual: { type_id: 't1', type_name: 'X', group_id: 'g2' } }).error, null);
  assert.equal(conPG({ personasIds: ['carla'] }, { personasActuales: ['carla'] }).error, null);
  // pero otra persona archivada, no
  assert.match(conPG({ personasIds: ['carla', 'ana'] }, { personasActuales: ['ana'] }).error, /Carla/);
  // sin las listas (pantalla sin personas y grupos disponibles) y sin elegir nada: como antes
  assert.equal(validarAccion(form(), { tipos, ahora: AHORA }).error, null);
});

test('formularioDeAccion con personas y grupo; ida y vuelta por validarAccion', () => {
  const a = { type_id: 't1', type_name: 'Conversación', happened_at: '2026-03-11T12:30:00.000Z', with_text: null, duration_min: null, note: null, group_id: 'g1', group_name: 'Amigos' };
  const f = formularioDeAccion(a, [{ person_id: 'ana', person_name: 'Ana' }, { person_id: 'beto', person_name: 'Beto' }]);
  assert.equal(f.grupoId, 'g1'); assert.deepEqual(f.personasIds, ['ana', 'beto']);
  const r = conPG(f);
  assert.equal(r.error, null); assert.equal(r.datos.group_id, 'g1'); assert.deepEqual(r.datos.person_ids, ['ana', 'beto']);
});

test('lineasAccion con grupo y personas (nombres de la foto, en orden) y con texto libre', () => {
  const a = { ...acc('z', '2026-03-09T13:00:00Z', 30), group_name: 'Amigos' };
  assert.deepEqual(lineasAccion(a, [{ person_name: 'Beto' }, { person_name: 'Ana' }]), ['10:00 · Conversación · grupo Amigos · con Ana, Beto · 30 min']);
  assert.deepEqual(lineasAccion({ ...acc('y', '2026-03-09T13:00:00Z', null), group_name: 'Amigos' }), ['10:00 · Conversación · grupo Amigos']);      // grupo sin ninguna persona
  assert.deepEqual(lineasAccion(acc('x', '2026-03-09T13:00:00Z', null), [{ person_name: 'Ana' }]), ['10:00 · Conversación · con Ana']);
  assert.deepEqual(lineasAccion({ ...acc('w', '2026-03-09T13:00:00Z', null), with_text: 'y otros' }, [{ person_name: 'Ana' }]), ['10:00 · Conversación · con Ana · texto: y otros']);
  assert.deepEqual(lineasAccion({ ...acc('v', '2026-03-09T13:00:00Z', null), with_text: 'Dani' }), ['10:00 · Conversación · con Dani']);          // como en el 4-2c
});
