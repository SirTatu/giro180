// Pruebas de la cola de toques (js/modules/vida/toques.js) con un IndexedDB simulado.
// Ejecutar con:  node --test tests/toques.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { crearIDB } from './ayuda_idb.mjs';
import { leerToques, borrarToque, borrarToques } from '../js/modules/vida/toques.js';

async function conBase(fn) {
  const previo = globalThis.indexedDB; const idb = crearIDB(); globalThis.indexedDB = idb;
  try {
    await leerToques();                                                                 // crea la base y el almacén
    const almacen = idb.bases.get('giro180-avisos').almacenes.get('toques');
    const agregar = (tag, iso = '2026-03-11T10:00:00Z') => { almacen.filas.push({ id: ++almacen.seq, tag, iso, datos: null }); return almacen.seq; };
    await fn({ idb, agregar });
  } finally { globalThis.indexedDB = previo; }
}

test('leerToques devuelve todo y borrarToque saca solo el pedido', () => conBase(async ({ agregar }) => {
  const a = agregar('giro180-prueba'), b = agregar('giro180-sueno'), c = agregar('otro');
  assert.deepEqual((await leerToques()).map((t) => t.id), [a, b, c]);
  await borrarToque(b);
  assert.deepEqual((await leerToques()).map((t) => t.id), [a, c]);
  await borrarToque(9999);                                                              // uno que no existe: no falla
  assert.equal((await leerToques()).length, 2);
}));

test('borrarToques vacía la lista pero conserva los toques del sueño que esperan registrarse', () => conBase(async ({ agregar }) => {
  agregar('giro180-prueba'); const sueno = agregar('giro180-sueno'); agregar('otro'); agregar(null);
  await borrarToques();
  assert.deepEqual((await leerToques()).map((t) => [t.id, t.tag]), [[sueno, 'giro180-sueno']]);
  await borrarToques();                                                                 // otra vez: sigue igual
  assert.equal((await leerToques()).length, 1);
}));

test('borrar con la lista vacía no abre transacciones ni falla', () => conBase(async ({ idb }) => {
  const antes = idb.aperturas;
  await borrarToques();
  assert.equal((await leerToques()).length, 0);
  assert.ok(idb.aperturas - antes <= 2);                                                // solo la lectura (más la de leerToques de arriba)
}));

test('si la base no se puede abrir, lanza un error en lugar de callar', async () => {
  const previo = globalThis.indexedDB; const idb = crearIDB(); idb.falla.abrir = true; globalThis.indexedDB = idb;
  try { await assert.rejects(() => leerToques(), /No se pudo abrir/); await assert.rejects(() => borrarToque(1), /No se pudo abrir/); }
  finally { globalThis.indexedDB = previo; }
  const sin = globalThis.indexedDB; globalThis.indexedDB = undefined;
  try { await assert.rejects(() => leerToques(), /no guarda datos locales/); } finally { globalThis.indexedDB = sin; }
});
