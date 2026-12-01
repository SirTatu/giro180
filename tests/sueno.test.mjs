// Pruebas de js/core/sueno.js (ejemplos inventados, calculados a mano en hora de Argentina = UTC-3).
// Ejecutar con:  node --test tests/sueno.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  instanteALocal, localAInstante, fechaDeInstante, horaTexto, etiquetaInstante, limitesDelDia, minutosEntre, formatoDuracion,
  duracionMin, sesionAbierta, validarSesion, formularioDeSesion, decidirInicio, decidirFin, decidirDespertar, tiempoDormido,
  mensajeCierre, detalleNoche, resumenDia, decidirToqueSueno, MAX_HORAS, MAX_NOTA, MAX_CONCILIACION, MAX_DESPERTARES, MAX_DESPIERTO
} from '../js/core/sueno.js';
import { traducirError } from '../js/core/gym.js';

// Registros de ejemplo (hora local de Argentina entre paréntesis):
const noche = { id: 'n1', kind: 'night', started_at: '2026-03-11T02:40:00Z', ended_at: '2026-03-11T10:10:00Z', note: null };   // 10/3 23:40 -> 11/3 07:10 = 450 min
const siesta = { id: 's1', kind: 'nap', started_at: '2026-03-11T18:00:00Z', ended_at: '2026-03-11T18:45:00Z', note: null };     // 11/3 15:00 -> 15:45 = 45 min
const nocheAnterior = { id: 'n0', kind: 'night', started_at: '2026-03-10T02:30:00Z', ended_at: '2026-03-10T09:30:00Z', note: null }; // 9/3 23:30 -> 10/3 06:30 = 420 min
const AHORA = '2026-03-11T20:00:00Z';                                                                                                // 11/3 17:00

test('horas: ida y vuelta entre hora de Argentina e instante', () => {
  assert.equal(localAInstante('2026-03-10T23:40'), '2026-03-11T02:40:00.000Z');
  assert.equal(localAInstante('2026-03-10T23:40:00'), '2026-03-11T02:40:00.000Z');          // acepta segundos
  assert.equal(instanteALocal('2026-03-11T02:40:00.000Z'), '2026-03-10T23:40');
  assert.equal(instanteALocal(localAInstante('2026-12-31T23:59')), '2026-12-31T23:59');
  assert.equal(fechaDeInstante('2026-03-11T02:59:00Z'), '2026-03-10');                      // 23:59 del 10
  assert.equal(fechaDeInstante('2026-03-11T03:00:00Z'), '2026-03-11');                      // 00:00 del 11
  assert.equal(horaTexto('2026-03-11T10:10:00Z'), '07:10');
  assert.equal(etiquetaInstante('2026-03-11T14:00:00Z'), '11/3 11:00');
  for (const malo of ['', null, undefined, 'abc', '2026-02-30T10:00', '2026-03-10T25:00', '2026-03-10 23:40', '2026-03-10']) {
    assert.equal(localAInstante(malo), null, String(malo));
  }
  assert.equal(instanteALocal('basura'), null);
  assert.equal(fechaDeInstante(null), null);
  assert.equal(etiquetaInstante('basura'), '');
});

test('límites de un día de Argentina', () => {
  assert.deepEqual(limitesDelDia('2026-03-10'), { desde: '2026-03-10T03:00:00.000Z', hasta: '2026-03-11T03:00:00.000Z' });
  assert.deepEqual(limitesDelDia('2026-12-31'), { desde: '2026-12-31T03:00:00.000Z', hasta: '2027-01-01T03:00:00.000Z' });
});

test('duraciones y formato', () => {
  assert.equal(minutosEntre(noche.started_at, noche.ended_at), 450);
  assert.equal(minutosEntre(null, noche.ended_at), null);
  assert.equal(minutosEntre('basura', noche.ended_at), null);
  assert.equal(formatoDuracion(450), '7 h 30 min');
  assert.equal(formatoDuracion(480), '8 h');
  assert.equal(formatoDuracion(60), '1 h');
  assert.equal(formatoDuracion(59), '59 min');
  assert.equal(formatoDuracion(45), '45 min');
  assert.equal(formatoDuracion(0), '0 min');
  assert.equal(formatoDuracion(null), 'sin dato');
  assert.equal(formatoDuracion(undefined), 'sin dato');
  assert.equal(duracionMin(noche), 450);
  const abierta = { kind: 'night', started_at: '2026-03-11T14:00:00Z', ended_at: null };
  assert.equal(duracionMin(abierta), null);                                                  // en curso sin «ahora»: no se inventa
  assert.equal(duracionMin(abierta, AHORA), 360);                                            // 11:00 -> 17:00
});

test('sesionAbierta', () => {
  const abierta = { id: 'a', kind: 'night', started_at: '2026-03-11T14:00:00Z', ended_at: null };
  assert.equal(sesionAbierta([noche, abierta, siesta]).id, 'a');
  assert.equal(sesionAbierta([noche, siesta]), null);
  assert.equal(sesionAbierta([]), null);
  assert.equal(sesionAbierta(null), null);
});

test('validarSesion: caso correcto', () => {
  const r = validarSesion({ tipo: 'night', inicio: '2026-03-10T23:40', fin: '2026-03-11T07:10', nota: '  dormí bien  ' }, { ahora: AHORA });
  assert.equal(r.error, null);
  assert.deepEqual(r.datos, { kind: 'night', started_at: '2026-03-11T02:40:00.000Z', ended_at: '2026-03-11T10:10:00.000Z', note: 'dormí bien',
    woke_at: null, latency_min: null, awakenings: null, awake_min: null });        // los datos nuevos vacíos son «sin dato», no 0
  assert.equal(validarSesion({ tipo: 'nap', inicio: '2026-03-11T15:00', fin: '2026-03-11T15:45', nota: '   ' }, { ahora: AHORA }).datos.note, null);
});

test('validarSesion: errores de tipo, formato y orden', () => {
  const v = (o) => validarSesion({ tipo: 'night', inicio: '2026-03-10T23:40', fin: '2026-03-11T07:10', nota: '', ...o }, { ahora: AHORA });
  assert.match(v({ tipo: 'x' }).error, /noche o siesta/);
  assert.match(v({ tipo: '' }).error, /noche o siesta/);
  assert.match(v({ inicio: '' }).error, /Completá la hora de inicio/);
  assert.match(v({ inicio: 'basura' }).error, /inicio no es válida/);
  assert.match(v({ fin: '' }).error, /Completá la hora de fin/);
  assert.match(v({ fin: '2026-02-30T10:00' }).error, /fin no es válida/);
  assert.match(v({ fin: '2026-03-10T23:40' }).error, /posterior/);                           // fin == inicio
  assert.match(v({ fin: '2026-03-10T22:00' }).error, /posterior/);                           // fin antes del inicio
  for (const r of [v({ tipo: 'x' }), v({ inicio: '' })]) assert.equal(r.datos, null);
  assert.match(validarSesion({ tipo: 'night', inicio: '2026-03-10T23:40', fin: '2026-03-11T07:10' }, { ahora: 'basura' }).error, /hora del dispositivo/);
});

test('validarSesion: límite de 24 horas y de la nota', () => {
  const v = (inicio, fin, nota = '') => validarSesion({ tipo: 'night', inicio, fin, nota }, { ahora: AHORA });
  assert.equal(MAX_HORAS, 24);
  assert.equal(v('2026-03-09T10:00', '2026-03-10T10:00').error, null);                       // justo 24 h: se acepta
  assert.match(v('2026-03-09T10:00', '2026-03-10T10:01').error, /más de 24 horas/);          // 24 h 1 min: no
  assert.equal(MAX_NOTA, 500);
  assert.equal(v('2026-03-10T23:40', '2026-03-11T07:10', 'x'.repeat(500)).error, null);
  assert.match(v('2026-03-10T23:40', '2026-03-11T07:10', 'x'.repeat(501)).error, /500 caracteres/);
});

test('validarSesion: nada en el futuro (con un minuto de tolerancia)', () => {
  const v = (inicio, fin) => validarSesion({ tipo: 'nap', inicio, fin, nota: '' }, { ahora: AHORA });   // ahora = 11/3 17:00 local
  assert.equal(v('2026-03-11T16:00', '2026-03-11T17:00').error, null);                       // fin == ahora
  assert.equal(v('2026-03-11T16:00', '2026-03-11T17:01').error, null);                       // ahora + 60 s: tolerado
  assert.match(v('2026-03-11T16:00', '2026-03-11T17:02').error, /fin no puede estar en el futuro/);
  assert.match(v('2026-03-12T01:00', '2026-03-12T02:00').error, /inicio no puede estar en el futuro/);
});

test('validarSesion: no se superpone con otros registros (pero pegados sí)', () => {
  const v = (inicio, fin, ops = {}) => validarSesion({ tipo: 'nap', inicio, fin, nota: '' }, { ahora: AHORA, otras: [noche, siesta], ...ops });
  const r = v('2026-03-11T06:00', '2026-03-11T08:00');                                       // pisa el final de la noche (hasta 07:10)
  assert.match(r.error, /Se superpone con otro registro de sueño \(Noche de 10\/3 23:40 a 11\/3 07:10\)/);
  assert.equal(v('2026-03-11T07:10', '2026-03-11T08:00').error, null);                       // empieza justo cuando termina la noche
  assert.equal(v('2026-03-11T14:00', '2026-03-11T15:00').error, null);                       // termina justo cuando empieza la siesta
  assert.match(v('2026-03-11T14:30', '2026-03-11T15:10').error, /Siesta de 11\/3 15:00 a 11\/3 15:45/);
  assert.equal(v('2026-03-11T06:00', '2026-03-11T08:00', { idActual: 'n1' }).error, null);   // editando la propia noche no choca consigo misma
  // Un registro en curso cuenta hasta ahora
  const abierta = { id: 'a', kind: 'nap', started_at: '2026-03-11T14:00:00Z', ended_at: null };   // desde 11:00
  const r2 = validarSesion({ tipo: 'nap', inicio: '2026-03-11T12:00', fin: '2026-03-11T13:00', nota: '' }, { ahora: AHORA, otras: [abierta] });
  assert.match(r2.error, /en curso/);
});

test('validarSesion: al corregir un registro en curso el fin puede quedar vacío', () => {
  const abierta = { id: 'a', kind: 'night', started_at: '2026-03-11T14:00:00Z', ended_at: null };
  const r = validarSesion({ tipo: 'night', inicio: '2026-03-11T10:30', fin: '', nota: '' }, { ahora: AHORA, otras: [abierta], idActual: 'a', permitirAbierta: true });
  assert.equal(r.error, null);
  assert.equal(r.datos.ended_at, null);
  assert.equal(r.datos.started_at, '2026-03-11T13:30:00.000Z');
  assert.match(validarSesion({ tipo: 'night', inicio: '2026-03-11T10:30', fin: '' }, { ahora: AHORA }).error, /Completá la hora de fin/);   // sin permiso: exige fin
});

test('formularioDeSesion devuelve lo que el formulario necesita', () => {
  const vacio = { despertar: '', conciliacion: '', despertares: '', minDespierto: '' };
  assert.deepEqual(formularioDeSesion({ ...noche, note: 'x' }), { tipo: 'night', inicio: '2026-03-10T23:40', fin: '2026-03-11T07:10', nota: 'x', ...vacio });
  assert.deepEqual(formularioDeSesion({ kind: 'nap', started_at: '2026-03-11T18:00:00Z', ended_at: null, note: null }), { tipo: 'nap', inicio: '2026-03-11T15:00', fin: '', nota: '', ...vacio });
  assert.deepEqual(formularioDeSesion({ ...noche, woke_at: '2026-03-11T09:40:00Z', latency_min: 0, awakenings: 2, awake_min: 30 }),
    { tipo: 'night', inicio: '2026-03-10T23:40', fin: '2026-03-11T07:10', nota: '', despertar: '2026-03-11T06:40', conciliacion: '0', despertares: '2', minDespierto: '30' });   // el 0 es un dato, no un vacío
});

test('decidirInicio: toma la hora de ahora y no deja dos en curso', () => {
  const r = decidirInicio({ tipo: 'night', ahora: '2026-03-11T02:40:12.345Z', sesiones: [noche] });
  assert.equal(r.error, null);
  assert.deepEqual(r.datos, { kind: 'night', started_at: '2026-03-11T02:40:12.345Z' });
  const abierta = { id: 'a', kind: 'night', started_at: '2026-03-11T14:00:00Z', ended_at: null };
  assert.match(decidirInicio({ tipo: 'nap', ahora: AHORA, sesiones: [abierta] }).error, /Ya hay un registro en curso desde 11\/3 11:00/);
  assert.match(decidirInicio({ tipo: 'x', ahora: AHORA, sesiones: [] }).error, /noche o siesta/);
  assert.match(decidirInicio({ tipo: 'night', ahora: 'basura', sesiones: [] }).error, /hora del dispositivo/);
});

test('decidirFin: calcula la duración y se protege de casos raros', () => {
  const abierta = { id: 'a', kind: 'night', started_at: '2026-03-11T02:40:00Z', ended_at: null };
  const r = decidirFin({ sesion: abierta, ahora: '2026-03-11T10:10:00Z' });
  assert.equal(r.error, null);
  assert.deepEqual(r.datos, { ended_at: '2026-03-11T10:10:00.000Z' });
  assert.equal(r.mensaje, 'Registrado: te levantaste a las 07:10 (estuviste 7 h 30 min en la cama).');
  assert.match(decidirFin({ sesion: noche, ahora: AHORA }).error, /No hay un registro en curso/);   // ya cerrado
  assert.match(decidirFin({ sesion: null, ahora: AHORA }).error, /No hay un registro en curso/);
  assert.match(decidirFin({ sesion: abierta, ahora: abierta.started_at }).error, /anterior al inicio/);   // mismo instante: la base exigiría fin > inicio
  assert.match(decidirFin({ sesion: abierta, ahora: '2026-03-11T01:00:00Z' }).error, /anterior al inicio/);
  assert.equal(decidirFin({ sesion: abierta, ahora: '2026-03-12T02:40:00Z' }).error, null);          // justo 24 h
  const larga = decidirFin({ sesion: abierta, ahora: '2026-03-12T02:41:00Z' });                       // 24 h 1 min
  assert.match(larga.error, /Pasaron más de 24 horas desde que empezó \(10\/3 23:40\).*Corregir/);
  assert.equal(larga.datos, null);
  assert.match(decidirFin({ sesion: abierta, ahora: 'basura' }).error, /hora del dispositivo/);
});

test('resumenDia: suma noche y siestas por el día en que terminaron; sin registros es null, nunca 0', () => {
  const todo = [noche, siesta, nocheAnterior, { id: 'a', kind: 'nap', started_at: '2026-03-11T19:00:00Z', ended_at: null }];
  const r = resumenDia(todo, '2026-03-11');
  assert.equal(r.cantidad, 2);                                                               // el registro en curso no cuenta
  assert.equal(r.noche_min, 450);
  assert.equal(r.siesta_min, 45);
  assert.deepEqual(r.sesiones.map((s) => s.id), ['n1', 's1']);                               // ordenadas por inicio
  const solo = resumenDia([nocheAnterior], '2026-03-10');
  assert.deepEqual([solo.noche_min, solo.siesta_min], [420, null]);                          // sin siestas: null, no 0
  const vacio = resumenDia(todo, '2026-03-12');
  assert.deepEqual([vacio.cantidad, vacio.noche_min, vacio.siesta_min, vacio.efectivos_min, vacio.estimado, vacio.avisos, vacio.despertares, vacio.despierto_min, vacio.conciliacion_min],
    [0, null, null, null, false, [], null, null, null]);
  assert.deepEqual(resumenDia(null, '2026-03-11').sesiones, []);
  // Dos siestas el mismo día se suman: 45 + 30
  const otra = { id: 's2', kind: 'nap', started_at: '2026-03-11T12:00:00Z', ended_at: '2026-03-11T12:30:00Z' };
  assert.equal(resumenDia([siesta, otra], '2026-03-11').siesta_min, 75);
});

test('traducirError: mensajes de sueño en español, el resto no cambia', () => {
  assert.equal(traducirError({ code: '23505', message: 'duplicate key value violates unique constraint "sleep_sessions_abierta_uq"' }), 'Ya hay un registro de sueño en curso.');
  assert.match(traducirError({ code: '23514', message: 'new row for relation "sleep_sessions" violates check constraint "sleep_sessions_fin_ck"' }), /posterior al inicio.*24 horas/);
  assert.equal(traducirError({ code: '23505', message: 'duplicate key value violates unique constraint "foods_nombre_uq"' }), 'Ya existe un alimento con ese nombre.');
  assert.equal(traducirError({ code: '23514', message: 'violates check constraint "otra_ck"' }), 'violates check constraint "otra_ck"');
});

const nocheConDatos = { ...noche, woke_at: '2026-03-11T09:40:00Z', latency_min: 15, awakenings: 2, awake_min: 30 };   // se despierta 06:40, 30 min despierto

test('validarSesion: despertar, conciliación, despertares y minutos despierto (todo opcional, solo en noches)', () => {
  const v = (o, opts = {}) => validarSesion({ tipo: 'night', inicio: '2026-03-10T23:40', fin: '2026-03-11T07:10', nota: '', ...o }, { ahora: AHORA, ...opts });
  const ok = v({ despertar: '2026-03-11T06:40', conciliacion: '15', despertares: '2', minDespierto: '30' });
  assert.equal(ok.error, null);
  assert.deepEqual([ok.datos.woke_at, ok.datos.latency_min, ok.datos.awakenings, ok.datos.awake_min], ['2026-03-11T09:40:00.000Z', 15, 2, 30]);
  assert.deepEqual([v({ conciliacion: '0', despertares: '0', minDespierto: '0' }).datos.latency_min, v({ despertares: '0', minDespierto: '0' }).datos.awake_min], [0, 0]);   // 0 es un dato
  assert.equal(v({ despertar: '2026-03-11T07:10' }).error, null);                                   // despertarse justo al levantarte
  assert.equal(v({ despertares: '2' }).error, null);                                                // despertares sin minutos: se acepta
  assert.match(v({ despertar: '2026-03-10T23:00' }).error, /posterior a la de acostarte/);
  assert.match(v({ despertar: '2026-03-10T23:40' }).error, /posterior a la de acostarte/);
  assert.match(v({ despertar: '2026-03-11T07:11' }).error, /no puede ser posterior a la de levantarte/);
  assert.match(v({ despertar: 'basura' }).error, /hora en que te despertaste no es válida/);
  const abierto = { fin: '', permitirAbierta: true };
  assert.match(validarSesion({ tipo: 'night', inicio: '2026-03-11T10:30', fin: '', despertar: '2026-03-11T17:02' }, { ahora: AHORA, permitirAbierta: true }).error, /no puede estar en el futuro/);
  assert.equal(validarSesion({ tipo: 'night', inicio: '2026-03-11T10:30', fin: '', despertar: '2026-03-11T16:00' }, { ahora: AHORA, permitirAbierta: true }).datos.woke_at, '2026-03-11T19:00:00.000Z');   // despierto en la cama
  assert.ok(abierto);
  for (const mal of ['-1', '1.5', 'abc', '1e2']) assert.match(v({ conciliacion: mal }).error, /«Conciliación \(minutos\)» tiene que ser un número entero, 0 o más/, mal);
  assert.match(v({ despertares: 'x' }).error, /«Despertares» tiene que ser/);
  assert.match(v({ minDespierto: '2,5' }).error, /«Minutos despierto» tiene que ser/);
  assert.equal(v({ conciliacion: String(MAX_CONCILIACION) }).error, null);
  assert.match(v({ conciliacion: String(MAX_CONCILIACION + 1) }).error, /«Conciliación \(minutos\)» no puede pasar de 600/);
  assert.equal(v({ despertares: String(MAX_DESPERTARES) }).error, null);
  assert.match(v({ despertares: String(MAX_DESPERTARES + 1) }).error, /no puede pasar de 50/);
  assert.equal([MAX_CONCILIACION, MAX_DESPERTARES, MAX_DESPIERTO].join(), '600,50,1440');
  assert.match(v({ despertares: '0', minDespierto: '10' }).error, /al menos un despertar/);
  assert.equal(v({ minDespierto: '450' }).error, null);                                             // sin hora de despertar: hasta levantarte (450 min)
  assert.match(v({ minDespierto: '451' }).error, /superar el tiempo entre que te acostaste y te levantaste/);
  assert.equal(v({ despertar: '2026-03-11T06:40', minDespierto: '420' }).error, null);              // con despertar: hasta despertarte (420 min)
  assert.match(v({ despertar: '2026-03-11T06:40', minDespierto: '421' }).error, /y te despertaste/);
});

test('validarSesion: las siestas no llevan despertar ni datos de la noche', () => {
  const v = (o) => validarSesion({ tipo: 'nap', inicio: '2026-03-11T15:00', fin: '2026-03-11T15:45', nota: '', ...o }, { ahora: AHORA });
  for (const campo of [{ despertar: '2026-03-11T15:30' }, { conciliacion: '5' }, { despertares: '1' }, { minDespierto: '5' }, { conciliacion: '0' }]) {
    assert.match(v(campo).error, /Las siestas no llevan hora de despertar, conciliación ni despertares/);
  }
  const ok = v({});
  assert.equal(ok.error, null);
  assert.deepEqual([ok.datos.woke_at, ok.datos.latency_min, ok.datos.awakenings, ok.datos.awake_min], [null, null, null, null]);
});

test('tiempoDormido: horas efectivas = (despertar − acostarte) − minutos despierto; lo que falta se marca como estimado', () => {
  const exacta = tiempoDormido(nocheConDatos);                                                      // 02:40 → 09:40 = 420 min, menos 30 despierto
  assert.deepEqual(exacta, { en_cama_min: 450, efectivos_min: 390, estimado: false, avisos: [] });
  const sinDespertar = tiempoDormido({ ...noche, awake_min: 30 });                                  // se usa la hora de levantarte: 450 − 30
  assert.deepEqual([sinDespertar.efectivos_min, sinDespertar.estimado, sinDespertar.avisos], [420, true, ['sin hora de despertar: se tomó la de levantarte']]);
  const sinMinutos = tiempoDormido({ ...noche, woke_at: '2026-03-11T09:40:00Z' });
  assert.deepEqual([sinMinutos.efectivos_min, sinMinutos.estimado, sinMinutos.avisos], [420, true, ['sin minutos despierto cargados']]);
  const nada = tiempoDormido(noche);
  assert.deepEqual([nada.efectivos_min, nada.estimado, nada.avisos.length], [450, true, 2]);
  assert.equal(tiempoDormido({ ...noche, awake_min: 0, woke_at: '2026-03-11T09:40:00Z' }).estimado, false);   // 0 minutos despierto es un dato
  assert.equal(tiempoDormido({ ...noche, woke_at: '2026-03-11T02:50:00Z', awake_min: 60 }).efectivos_min, 0); // nunca negativo
  assert.equal(tiempoDormido(siesta), null);                                                        // las siestas no tienen horas efectivas
  assert.equal(tiempoDormido({ kind: 'night', started_at: noche.started_at, ended_at: null }), null);   // en curso
  assert.equal(tiempoDormido(null), null);
});

test('resumenDia con los datos nuevos: efectivas, despertares, minutos despierto y conciliación (null si no se cargó nada)', () => {
  const r = resumenDia([nocheConDatos, siesta], '2026-03-11');
  assert.deepEqual([r.noche_min, r.efectivos_min, r.estimado, r.avisos, r.siesta_min], [450, 390, false, [], 45]);
  assert.deepEqual([r.despertares, r.despierto_min, r.conciliacion_min], [2, 30, 15]);
  const sin = resumenDia([noche], '2026-03-11');                                                    // una noche como las de antes
  assert.deepEqual([sin.efectivos_min, sin.estimado, sin.avisos.length], [450, true, 2]);
  assert.deepEqual([sin.despertares, sin.despierto_min, sin.conciliacion_min], [null, null, null]);   // sin dato, no 0
  const soloSiesta = resumenDia([siesta], '2026-03-11');
  assert.deepEqual([soloSiesta.noche_min, soloSiesta.efectivos_min, soloSiesta.estimado, soloSiesta.despertares], [null, null, false, null]);
  const cero = resumenDia([{ ...nocheConDatos, awakenings: 0, awake_min: 0, latency_min: 0 }], '2026-03-11');
  assert.deepEqual([cero.despertares, cero.despierto_min, cero.conciliacion_min], [0, 0, 0]);       // un 0 cargado sí es un dato
});

test('decidirDespertar: marca la hora de despertar de una noche en curso, una sola vez', () => {
  const abierta = { id: 'a1', kind: 'night', started_at: '2026-03-11T02:40:00Z', ended_at: null, woke_at: null };
  const r = decidirDespertar({ sesion: abierta, ahora: '2026-03-11T09:40:00Z' });
  assert.equal(r.error, null);
  assert.deepEqual(r.datos, { woke_at: '2026-03-11T09:40:00.000Z' });
  assert.equal(r.mensaje, 'Registrado: te despertaste a las 06:40 (7 h desde que te acostaste). Cuando te levantes, tocá «Me levanté».');
  const e = (sesion, ahora = '2026-03-11T09:40:00Z') => decidirDespertar({ sesion, ahora });
  assert.match(e(null).error, /No hay un registro en curso/);
  assert.match(e(noche).error, /No hay un registro en curso/);                                      // ya cerrado
  assert.match(e({ ...abierta, kind: 'nap' }).error, /Las siestas no llevan hora de despertar/);
  assert.match(e({ ...abierta, woke_at: '2026-03-11T09:00:00Z' }).error, /Ya marcaste que te despertaste a las 06:00/);
  assert.match(e(abierta, abierta.started_at).error, /anterior al inicio/);
  assert.equal(e(abierta, '2026-03-12T02:40:00Z').error, null);                                      // justo 24 h
  assert.match(e(abierta, '2026-03-12T02:41:00Z').error, /Pasaron más de 24 horas.*Corregir/);
  assert.match(e(abierta, 'basura').error, /hora del dispositivo/);
  assert.equal(e(null).datos, null);
});

test('decidirFin con despertar: el mensaje habla del tiempo hasta despertarte y no deja levantarse antes de despertar', () => {
  const abierta = { id: 'a1', kind: 'night', started_at: '2026-03-11T02:40:00Z', ended_at: null, woke_at: '2026-03-11T09:40:00Z' };
  const r = decidirFin({ sesion: abierta, ahora: '2026-03-11T10:10:00Z' });
  assert.equal(r.error, null);
  assert.equal(r.mensaje, 'Registrado: te levantaste a las 07:10 (dormiste 7 h hasta despertarte).');
  assert.equal(decidirFin({ sesion: abierta, ahora: '2026-03-11T09:40:00Z' }).error, null);          // levantarse justo al despertar
  assert.match(decidirFin({ sesion: abierta, ahora: '2026-03-11T09:30:00Z' }).error, /anterior a la de tu despertar/);
  const siestaAbierta = { id: 's1', kind: 'nap', started_at: '2026-03-11T18:00:00Z', ended_at: null };
  assert.equal(decidirFin({ sesion: siestaAbierta, ahora: '2026-03-11T18:45:00Z' }).mensaje, 'Registrado: la siesta duró 45 min.');
  assert.equal(decidirFin({ sesion: null, ahora: 'x' }).mensaje, null);
  assert.equal(mensajeCierre(siestaAbierta, '2026-03-11T18:45:00Z', true), 'Registrado desde el aviso: terminaste la siesta a las 15:45 (la siesta duró 45 min).');
});

test('decidirToqueSueno: en una noche sin despertar el primer toque es el DESPERTAR y el segundo es el fin', () => {
  const abierta = { id: 'a1', kind: 'night', started_at: '2026-03-11T02:40:00Z', ended_at: null, woke_at: null };
  const primer = decidirToqueSueno({ sesion: abierta, toque: { iso: '2026-03-11T09:40:30.456Z', datos: { sesionId: 'a1' } }, ahora: '2026-03-11T15:00:00Z' });
  assert.equal(primer.accion, 'despertar');
  assert.equal(primer.woke_at, '2026-03-11T09:40:30.456Z'); assert.equal(primer.ended_at, null);   // la hora del toque, no la de «ahora»
  assert.equal(primer.mensaje, 'Registrado desde el aviso: te despertaste a las 06:40 (7 h 1 min desde que te acostaste). Cuando te levantes, tocá el aviso de nuevo.');
  const despierta = { ...abierta, woke_at: primer.woke_at };
  const segundo = decidirToqueSueno({ sesion: despierta, toque: { iso: '2026-03-11T10:12:30.456Z', datos: { sesionId: 'a1' } }, ahora: '2026-03-11T15:00:00Z' });
  assert.equal(segundo.accion, 'cerrar');
  assert.equal(segundo.ended_at, '2026-03-11T10:12:30.456Z'); assert.equal(segundo.woke_at, null);
  assert.equal(segundo.mensaje, 'Registrado desde el aviso: te levantaste a las 07:12 (dormiste 7 h 1 min hasta despertarte).');   // el despertar fue 7 h 0 min 30 s después de acostarte
  // el mismo toque que ya se registró como despertar (queda en la cola si falló limpiarla) NO cierra el registro
  const repetido = decidirToqueSueno({ sesion: despierta, toque: { iso: despierta.woke_at, datos: { sesionId: 'a1' } }, ahora: '2026-03-11T15:00:00Z' });
  assert.equal(repetido.accion, 'ignorar'); assert.match(repetido.mensaje, /ya estaba registrado como tu despertar/);
  assert.equal(decidirToqueSueno({ sesion: despierta, toque: { iso: '2026-03-11T09:40:31.456Z' }, ahora: '2026-03-11T15:00:00Z' }).accion, 'cerrar');   // un segundo después: es otro toque
  const siesta1 = { id: 's1', kind: 'nap', started_at: '2026-03-11T18:00:00Z', ended_at: null };
  const rs = decidirToqueSueno({ sesion: siesta1, toque: { iso: '2026-03-11T18:45:00Z', datos: { sesionId: 's1' } }, ahora: '2026-03-11T19:00:00Z' });
  assert.deepEqual([rs.accion, rs.ended_at], ['cerrar', '2026-03-11T18:45:00.000Z']);              // una siesta no tiene despertar: el toque la termina
  assert.equal(rs.mensaje, 'Registrado desde el aviso: terminaste la siesta a las 15:45 (la siesta duró 45 min).');
  assert.equal(decidirToqueSueno({ sesion: abierta, toque: { iso: '2026-03-11T09:40:00Z' }, ahora: '2026-03-11T15:00:00Z' }).accion, 'despertar');   // sin id en el aviso: se acepta
});

test('decidirToqueSueno: descarta lo que no corresponde y no inventa horas', () => {
  const abierta = { id: 'a1', kind: 'night', started_at: '2026-03-11T02:40:00Z', ended_at: null, woke_at: null };
  const ahora = '2026-03-11T15:00:00Z';
  const d = (toque, sesion = abierta) => decidirToqueSueno({ sesion, toque, ahora });
  const buenIso = '2026-03-11T10:00:00Z';
  assert.match(d({ iso: 'basura' }).mensaje, /hora inválida/);
  assert.match(d(null).mensaje, /hora inválida/);
  assert.match(d({ iso: buenIso }, null).mensaje, /ya no corresponde a un registro en curso/);
  assert.match(d({ iso: buenIso }, { ...abierta, ended_at: '2026-03-11T09:00:00Z' }).mensaje, /ya no corresponde/);   // ya cerrado a mano
  assert.match(d({ iso: buenIso, datos: { sesionId: 'otro' } }).mensaje, /era de otro registro/);
  assert.match(d({ iso: '2026-03-11T02:40:00Z' }).mensaje, /anterior al inicio/);                    // justo al inicio: no
  assert.match(d({ iso: '2026-03-11T01:00:00Z' }).mensaje, /anterior al inicio/);
  assert.match(d({ iso: '2026-03-11T15:02:00Z' }).mensaje, /en el futuro/);                          // más de un minuto adelantado
  assert.equal(d({ iso: '2026-03-11T15:00:50Z' }).accion, 'despertar');                              // un minuto de tolerancia
  const despierta = { ...abierta, woke_at: '2026-03-11T09:40:00Z' };
  assert.match(d({ iso: '2026-03-11T09:30:00Z' }, despierta).mensaje, /anterior a tu despertar/);    // el toque de levantarse no puede ser anterior al despertar
  for (const x of [d({ iso: 'basura' }), d({ iso: buenIso }, null), d({ iso: buenIso, datos: { sesionId: 'otro' } })]) {
    assert.equal(x.accion, 'ignorar'); assert.equal(x.ended_at, null); assert.equal(x.woke_at, null);
  }
});

test('decidirToqueSueno: más de 24 horas desde el inicio pide corregir a mano (la base no lo aceptaría)', () => {
  const abierta = { id: 'a1', kind: 'night', started_at: '2026-03-10T02:40:00Z', ended_at: null, woke_at: null };   // 9/3 23:40
  const justo = decidirToqueSueno({ sesion: abierta, toque: { iso: '2026-03-11T02:40:00Z' }, ahora: '2026-03-11T03:00:00Z' });
  assert.equal(justo.accion, 'despertar');                                                          // 24 h justas se aceptan
  const largo = decidirToqueSueno({ sesion: abierta, toque: { iso: '2026-03-11T02:41:00Z' }, ahora: '2026-03-11T03:00:00Z' });
  assert.equal(largo.accion, 'corregir');
  assert.deepEqual([largo.ended_at, largo.woke_at], [null, null]);
  assert.match(largo.mensaje, /Tocaste el aviso \(10\/3 23:41\), pero pasaron más de 24 horas desde que empezó \(9\/3 23:40\)\. Usá «Corregir»/);
});

test('detalleNoche: solo muestra lo que hay (un 0 cargado sí; lo que falta no)', () => {
  assert.equal(detalleNoche(nocheConDatos), 'Despertaste 06:40 · Efectivas 6 h 30 min · Conciliación 15 min · 2 despertares · 30 min despierto');
  assert.equal(detalleNoche(noche), 'Efectivas ≈ 7 h 30 min');                                      // una noche como las de antes: estimada
  assert.equal(detalleNoche({ ...nocheConDatos, awakenings: 1 }).includes('1 despertar ·'), true);   // singular
  assert.equal(detalleNoche({ ...nocheConDatos, latency_min: 0, awakenings: 0, awake_min: 0 }),
    'Despertaste 06:40 · Efectivas 7 h · Conciliación 0 min · 0 despertares · 0 min despierto');   // los 0 son datos
  assert.equal(detalleNoche(siesta), ''); assert.equal(detalleNoche(null), '');
});
