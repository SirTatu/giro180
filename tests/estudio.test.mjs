// Pruebas de js/core/estudio.js (hito 4-4). Ejemplos inventados, calculados a mano.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ESTADOS_TEMA, MAX_NOMBRE_ESTUDIO, compararTemario, etiquetaEstado, filtrarArchivados, ordenarNatural,
  parsearTemario, resumenMateria, textoResultadoTemario, textoResumenMateria, validarNombreEstudio
} from '../js/core/estudio.js';

test('estados de tema: tres valores con su etiqueta; uno desconocido se muestra como pendiente', () => {
  assert.deepEqual(ESTADOS_TEMA, ['pending', 'studying', 'done']);
  assert.equal(etiquetaEstado('pending'), 'Pendiente');
  assert.equal(etiquetaEstado('studying'), 'En estudio');
  assert.equal(etiquetaEstado('done'), 'Terminado');
  assert.equal(etiquetaEstado('raro'), 'Pendiente');
});

test('orden natural: «Tema 2» antes que «Tema 10», sin distinguir mayúsculas, archivados al final', () => {
  const l = [{ id: 1, name: 'Tema 10' }, { id: 2, name: 'tema 2' }, { id: 3, name: 'Tema 1', archived: true }, { id: 4, name: 'Tema 1b' }];
  assert.deepEqual(ordenarNatural(l).map((x) => x.id), [4, 2, 1, 3]);
  const original = [...l]; ordenarNatural(l); assert.deepEqual(l, original, 'no modifica la lista original');
});

test('validar nombre: vacío, largo, repetido (sin mayúsculas ni espacios de los bordes) y repetido archivado', () => {
  const lista = [{ id: 'a', name: 'Álgebra' }, { id: 'b', name: 'Física', archived: true }];
  assert.match(validarNombreEstudio('  ', lista, null, 'materia').error, /nombre de la materia/);
  assert.match(validarNombreEstudio('', lista, null, 'tema').error, /nombre del tema/);
  assert.match(validarNombreEstudio('', lista, null, 'subtema').error, /nombre del subtema/);
  assert.equal(validarNombreEstudio('x'.repeat(MAX_NOMBRE_ESTUDIO), lista).error, null);
  assert.match(validarNombreEstudio('x'.repeat(MAX_NOMBRE_ESTUDIO + 1), lista).error, /120/);
  assert.equal(validarNombreEstudio('  Álgebra ', lista, null, 'materia').error, 'Ya existe una materia con ese nombre.');
  assert.equal(validarNombreEstudio('ÁLGEBRA', lista, null, 'tema').error, 'Ya existe un tema con ese nombre.');
  assert.match(validarNombreEstudio('física', lista, null, 'materia').error, /archivada: reactivala/);
  assert.match(validarNombreEstudio('física', lista, null, 'tema').error, /archivado: reactivalo/);
  assert.equal(validarNombreEstudio('Álgebra', lista, 'a', 'materia').error, null, 'renombrarse a sí mismo no es repetido');
  assert.equal(validarNombreEstudio('  Nueva ', lista, null, 'materia').nombre, 'Nueva');
});

const datos = {
  materias: [{ id: 'm1', name: 'M1' }, { id: 'm2', name: 'M2', archived: true }],
  temas: [{ id: 't1', subject_id: 'm1', name: 'T1', status: 'done' }, { id: 't2', subject_id: 'm1', name: 'T2', status: 'studying', archived: true },
    { id: 't3', subject_id: 'm2', name: 'T3', status: 'pending' }, { id: 't4', subject_id: 'm1', name: 'T4', status: 'pending' }],
  subtemas: [{ id: 's1', topic_id: 't1', name: 'S1' }, { id: 's2', topic_id: 't1', name: 'S2', archived: true }, { id: 's3', topic_id: 't2', name: 'S3' }, { id: 's4', topic_id: 't3', name: 'S4' }]
};

test('archivados: sin «ver» se oculta lo archivado y todo lo que cuelga de un archivado; con «ver» se ve todo', () => {
  const v = filtrarArchivados(datos, false);
  assert.deepEqual(v.materias.map((x) => x.id), ['m1']);
  assert.deepEqual(v.temas.map((x) => x.id), ['t1', 't4']);        // t2 archivado, t3 cuelga de una materia archivada
  assert.deepEqual(v.subtemas.map((x) => x.id), ['s1']);           // s2 archivado, s3 de un tema archivado, s4 de una materia archivada
  const t = filtrarArchivados(datos, true);
  assert.equal(t.materias.length, 2); assert.equal(t.temas.length, 4); assert.equal(t.subtemas.length, 4);
});

test('resumen de materia: cuenta solo temas y subtemas activos; sin temas lo dice', () => {
  const r = resumenMateria('m1', datos.temas, datos.subtemas);
  assert.deepEqual(r, { temas: 2, subtemas: 1, pending: 1, studying: 0, done: 1 });
  assert.equal(textoResumenMateria(r), '2 temas (1 terminado, 1 pendiente) · 1 subtema');
  assert.equal(textoResumenMateria(resumenMateria('nada', datos.temas, datos.subtemas)), 'Sin temas todavía.');
  assert.equal(textoResumenMateria({ temas: 1, subtemas: 0, pending: 0, studying: 1, done: 0 }), '1 tema (1 en estudio) · 0 subtemas');
});

test('parsear temario: temas por línea, subtemas con guion, líneas en blanco ignoradas, espacios recortados', () => {
  const r = parsearTemario('Tema 1\n- Sub A\n–  Sub B  \n\n  Tema 2\r\n• Sub C\nTema 3\n');
  assert.deepEqual(r.errores, []); assert.deepEqual(r.avisos, []);
  assert.deepEqual(r.temas, [{ nombre: 'Tema 1', subtemas: ['Sub A', 'Sub B'] }, { nombre: 'Tema 2', subtemas: ['Sub C'] }, { nombre: 'Tema 3', subtemas: [] }]);
});

test('parsear temario: errores (subtema sin tema, tercer nivel, nombre largo, vacío) y avisos (repetidos, subtema vacío)', () => {
  assert.match(parsearTemario('- Suelto\nTema').errores[0], /Línea 1: hay un subtema sin tema arriba/);
  assert.match(parsearTemario('Tema\n- - Hondo').errores[0], /Línea 2: .*dos niveles/);
  assert.match(parsearTemario('x'.repeat(121)).errores[0], /Línea 1: el nombre pasa de 120/);
  assert.match(parsearTemario('Tema\n- ' + 'y'.repeat(121)).errores[0], /Línea 2: el nombre pasa de 120/);
  assert.match(parsearTemario('  \n\n').errores[0], /No hay ningún tema/);
  assert.match(parsearTemario('').errores[0], /No hay ningún tema/);
  const r = parsearTemario('Tema\n-\n- A\n- a\nTEMA\n- B');
  assert.deepEqual(r.errores, []);
  assert.deepEqual(r.temas, [{ nombre: 'Tema', subtemas: ['A', 'B'] }]);
  assert.equal(r.avisos.length, 3);
  assert.match(r.avisos[0], /Línea 2: un subtema vacío/);
  assert.match(r.avisos[1], /Línea 4: .*repetido dentro del tema/);
  assert.match(r.avisos[2], /Línea 5: .*tema «TEMA» está repetido/);
});

test('parsear temario: límites de 300 temas y 100 subtemas por tema', () => {
  const muchos = Array.from({ length: 301 }, (_, i) => `T${i}`).join('\n');
  assert.match(parsearTemario(muchos).errores[0], /301 temas: el máximo por vez es 300/);
  assert.deepEqual(parsearTemario(muchos.split('\n').slice(0, 300).join('\n')).errores, []);
  const subs = (n) => 'T\n' + Array.from({ length: n }, (_, i) => `- s${i}`).join('\n');
  assert.match(parsearTemario(subs(101)).errores[0], /101 subtemas: el máximo por vez es 100/);
  assert.deepEqual(parsearTemario(subs(100)).errores, []);
});

test('vista previa: nuevo, existente y archivado, con las mismas reglas que la función SQL', () => {
  const existentes = [{ id: 'a', name: 'Tema A' }, { id: 'b', name: 'Tema B', archived: true }];
  const subs = [{ id: 'x', topic_id: 'a', name: 'uno' }, { id: 'y', topic_id: 'a', name: 'Dos', archived: true }, { id: 'z', topic_id: 'otro', name: 'tres' }];
  const temas = [
    { nombre: ' tema a'.trim(), subtemas: ['UNO', 'dos', 'tres'] },      // existe: «uno» y «dos» existen (dos archivado); «tres» solo existe en otro tema
    { nombre: 'TEMA B', subtemas: ['b1', 'b2'] },                         // archivado: se omite con todo
    { nombre: 'Tema C', subtemas: ['c1'] }                                // nuevo
  ];
  const c = compararTemario(temas, existentes, subs);
  assert.deepEqual(c.temas.map((t) => t.estado), ['existe', 'archivado', 'nuevo']);
  assert.deepEqual(c.temas[0].subtemas.map((s) => s.estado), ['existe', 'existe', 'nuevo']);
  assert.deepEqual(c.temas[1].subtemas.map((s) => s.estado), ['omitido', 'omitido']);
  assert.deepEqual(c.temas[2].subtemas.map((s) => s.estado), ['nuevo']);
  assert.deepEqual(c.totales, { temasNuevos: 1, temasExistentes: 1, temasArchivados: 1, subtemasNuevos: 2, subtemasOmitidos: 4 });
});

test('texto del resultado: solo menciona lo que pasó', () => {
  assert.equal(textoResultadoTemario({ topics_new: 2, topics_existing: 0, topics_archived: 0, subtopics_new: 1, subtopics_skipped: 0 }), 'Temario cargado: 2 temas nuevos y 1 subtema nuevo.');
  const t = textoResultadoTemario({ topics_new: 1, topics_existing: 2, topics_archived: 1, subtopics_new: 0, subtopics_skipped: 3 });
  assert.match(t, /1 tema nuevo y 0 subtemas nuevos\./);
  assert.match(t, /2 temas ya existían y se reutilizaron\./);
  assert.match(t, /1 tema estaba archivado y se omitió con sus subtemas/);
  assert.match(t, /3 subtemas se omitieron/);
});
