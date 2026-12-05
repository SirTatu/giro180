// Que el Service Worker liste exactamente los archivos de la app: un .js nuevo que falte en ARCHIVOS no se cachea (la app no abre sin
// conexión o falla al actualizar) y un archivo listado que no exista hace fallar la instalación del Service Worker.
// Excepción: js/config.js (la clave pública) está listado pero NO viaja en el ZIP de trabajo ni en las entregas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const raiz = new URL('../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const sw = readFileSync(join(raiz, 'sw.js'), 'utf8');
const bloque = /ARCHIVOS\s*=\s*\[([\s\S]*?)\]/.exec(sw);
const listados = bloque ? [...bloque[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
const enDisco = (dir) => readdirSync(join(raiz, dir)).flatMap((f) => (statSync(join(raiz, dir, f)).isDirectory() ? enDisco(`${dir}/${f}`) : [`${dir}/${f}`]));

test('sw.js: ARCHIVOS se pudo leer y no tiene entradas repetidas', () => {
  assert.ok(listados.length > 50, `se leyeron ${listados.length} entradas`);
  assert.deepEqual(listados.filter((e, i) => listados.indexOf(e) !== i), []);
});

test('sw.js: todo .js de js/ que existe está listado', () => {
  const faltan = enDisco('js').filter((f) => f.endsWith('.js') && !listados.includes(f));
  assert.deepEqual(faltan, [], `archivos .js que faltan en ARCHIVOS de sw.js: ${faltan.join(', ')}`);
});

test('sw.js: todo archivo listado existe (salvo js/config.js)', () => {
  const sobran = listados.filter((e) => e !== 'js/config.js' && e !== './' && !existsSync(join(raiz, e)));
  assert.deepEqual(sobran, [], `listados en sw.js pero inexistentes: ${sobran.join(', ')}`);
});
