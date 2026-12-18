// Pruebas de la Edge Function «enviar-push» (hito 4-6b-1): se prueba la parte que decide (procesar) con dependencias simuladas, sin Deno ni red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fuente = readFileSync(new URL('../supabase/functions/enviar-push/index.ts', import.meta.url), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'enviar-push-'));
writeFileSync(join(dir, 'f.mjs'), fuente);                                     // el .ts no usa tipos: es JavaScript válido
const { procesar, iguales, CADUCIDAD_MS, MAX_INTENTOS } = await import(join(dir, 'f.mjs'));

const AHORA = new Date('2026-03-10T13:00:00.000Z');
const job = (id, minutosAtras, extra = {}) => ({ id, user_id: 'u1', title: 'T' + id, body: 'B', tag: 'g', url: './#/estudio/cronometro', fire_at: new Date(AHORA.getTime() - minutosAtras * 60000).toISOString(), attempts: 0, ...extra });
function armar({ jobs, terminadas = [], subs = { u1: [{ id: 's1', endpoint: 'https://e/1', p256dh: 'p', auth: 'a' }] }, reclamos = {}, envio = () => {} }) {
  const log = [];
  const deps = {
    ahora: AHORA,
    leerPendientes: async () => jobs,
    sesionTerminada: async (id) => { log.push(['sesion', id]); return terminadas.includes(id); },
    reclamar: async (j) => { log.push(['reclamar', j.id]); return reclamos[j.id] ?? true; },
    leerSuscripciones: async (u) => { log.push(['subs', u]); return subs[u] ?? []; },
    enviar: async (s, payload) => { log.push(['enviar', s.id, JSON.parse(payload)]); return envio(s); },
    marcarEnviado: async (id, error) => { log.push(['enviado', id, error]); },
    marcarFallo: async (id, error) => { log.push(['fallo', id, error]); },
    borrarSuscripcion: async (id) => { log.push(['borrar', id]); },
    tocarSuscripcion: async (id) => { log.push(['ok', id]); }
  };
  return { deps, log };
}
const acciones = (log) => log.map((x) => x.slice(0, 2).join(':'));

test('constantes: caduca a los 10 minutos y se intenta hasta 5 veces', () => { assert.equal(CADUCIDAD_MS, 600000); assert.equal(MAX_INTENTOS, 5); });

test('un aviso vencido se manda con su contenido, se marca enviado y se anota que la suscripción funciona', async () => {
  const { deps, log } = armar({ jobs: [job('j1', 1)] });
  assert.deepEqual(await procesar(deps), { enviados: 1, caducados: 0, sesionesTerminadas: 0, sinSuscripciones: 0, fallidos: 0, omitidos: 0 });
  assert.deepEqual(acciones(log), ['reclamar:j1', 'subs:u1', 'enviar:s1', 'ok:s1', 'enviado:j1']);
  assert.deepEqual(log[2][2], { title: 'Tj1', body: 'B', tag: 'g', url: './#/estudio/cronometro' });
  assert.equal(log.at(-1)[2], null);
});

test('un aviso con más de 10 minutos de demora se descarta sin mandarlo; justo a los 10 todavía se manda', async () => {
  const { deps, log } = armar({ jobs: [job('viejo', 10.01), job('justo', 10)] });
  const r = await procesar(deps);
  assert.deepEqual([r.caducados, r.enviados], [1, 1]);
  assert.deepEqual(acciones(log).slice(0, 1), ['enviado:viejo']); assert.match(log[0][2], /caducado/);
  assert.ok(!log.some((x) => x[0] === 'reclamar' && x[1] === 'viejo'), 'un aviso caducado ni se reclama');
  assert.ok(log.some((x) => x[0] === 'enviar'), 'el de justo 10 minutos sí se manda');
});

test('si otra corrida ya reclamó el aviso, no se manda dos veces', async () => {
  const { deps, log } = armar({ jobs: [job('j1', 1)], reclamos: { j1: false } });
  assert.deepEqual(await procesar(deps), { enviados: 0, caducados: 0, sesionesTerminadas: 0, sinSuscripciones: 0, fallidos: 0, omitidos: 1 });
  assert.deepEqual(acciones(log), ['reclamar:j1']);
});

test('sin suscripciones: se marca como terminado con el motivo (no se reintenta eternamente)', async () => {
  const { deps, log } = armar({ jobs: [job('j1', 1)], subs: {} });
  const r = await procesar(deps);
  assert.equal(r.sinSuscripciones, 1); assert.deepEqual(log.at(-1), ['enviado', 'j1', 'sin suscripciones']);
});

test('una suscripción muerta (404 o 410) se borra; si era la única el aviso se da por terminado', async () => {
  for (const codigo of [404, 410]) {
    const { deps, log } = armar({ jobs: [job('j1', 1)], envio: () => { const e = new Error('gone'); e.statusCode = codigo; throw e; } });
    const r = await procesar(deps);
    assert.deepEqual([r.sinSuscripciones, r.fallidos, r.enviados], [1, 0, 0], String(codigo));
    assert.deepEqual(acciones(log), ['reclamar:j1', 'subs:u1', 'enviar:s1', 'borrar:s1', 'enviado:j1']); assert.match(log.at(-1)[2], /ya no existían/);
  }
});

test('con dos dispositivos, uno muerto y otro vivo: se borra el muerto y el aviso cuenta como enviado', async () => {
  const subs = { u1: [{ id: 'viva', endpoint: 'https://e/1', p256dh: 'p', auth: 'a' }, { id: 'muerta', endpoint: 'https://e/2', p256dh: 'p', auth: 'a' }] };
  const { deps, log } = armar({ jobs: [job('j1', 1)], subs, envio: (s) => { if (s.id === 'muerta') { const e = new Error('x'); e.statusCode = 410; throw e; } } });
  const r = await procesar(deps);
  assert.deepEqual([r.enviados, r.fallidos], [1, 0]);
  assert.ok(log.some((x) => x[0] === 'borrar' && x[1] === 'muerta')); assert.ok(!log.some((x) => x[0] === 'borrar' && x[1] === 'viva'));
  assert.ok(log.some((x) => x[0] === 'ok' && x[1] === 'viva')); assert.deepEqual(log.at(-1), ['enviado', 'j1', null]);
});

test('un error pasajero (por ejemplo 500) NO borra la suscripción ni da el aviso por enviado: queda para reintentar con el motivo', async () => {
  const { deps, log } = armar({ jobs: [job('j1', 1)], envio: () => { const e = new Error('x'.repeat(400)); e.statusCode = 500; throw e; } });
  const r = await procesar(deps);
  assert.deepEqual([r.fallidos, r.enviados, r.sinSuscripciones], [1, 0, 0]);
  assert.ok(!log.some((x) => x[0] === 'borrar' || x[0] === 'enviado'));
  assert.equal(log.at(-1)[0], 'fallo'); assert.equal(log.at(-1)[2].length, 250, 'el motivo se recorta');
  const sinMensaje = armar({ jobs: [job('j2', 1)], envio: () => { throw undefined; } });
  await procesar(sinMensaje.deps); assert.equal(sinMensaje.log.at(-1)[0], 'fallo');
});

test('varios avisos en orden; uno que falla no frena a los demás', async () => {
  const { deps, log } = armar({ jobs: [job('a', 3), job('b', 2), job('c', 1)], envio: (s) => { if (log.filter((x) => x[0] === 'enviar').length === 2) throw new Error('falla el segundo'); } });
  const r = await procesar(deps);
  assert.deepEqual([r.enviados, r.fallidos], [2, 1]);
  assert.deepEqual(log.filter((x) => x[0] === 'reclamar').map((x) => x[1]), ['a', 'b', 'c']);
  assert.deepEqual(await procesar(armar({ jobs: [] }).deps), { enviados: 0, caducados: 0, sesionesTerminadas: 0, sinSuscripciones: 0, fallidos: 0, omitidos: 0 });
});

test('comparar el secreto: iguales, de otra longitud, distintos o que no son texto', () => {
  assert.equal(iguales('abc123', 'abc123'), true);
  assert.equal(iguales('abc123', 'abc124'), false);
  assert.equal(iguales('abc123', 'abc12'), false);
  assert.equal(iguales('abc12', 'abc123'), false, 'de otra longitud en cualquiera de los dos sentidos');
  assert.equal(iguales('xbc123', 'abc123'), false, 'una diferencia en el medio también cuenta');
  assert.equal(iguales('', ''), true);
  for (const x of [null, undefined, 5, {}]) { assert.equal(iguales(x, 'a'), false); assert.equal(iguales('a', x), false); }
});

test('el servidor exige el secreto antes de hacer nada, usa la clave de servicio solo del lado del servidor y no se carga en las pruebas', () => {
  assert.ok(fuente.indexOf("'x-cron-secret'") < fuente.indexOf("createClient("), 'el secreto se revisa antes de crear el cliente');
  assert.match(fuente, /if \(!secreto \|\| !iguales\(/);
  assert.match(fuente, /status: 401|, 401\)/);
  assert.match(fuente, /req\.method !== 'POST'/);
  assert.match(fuente, /typeof Deno !== 'undefined' && Deno\.serve/, 'solo arranca dentro de Supabase');
  assert.match(fuente, /\.is\('sent_at', null\)[\s\S]*\.lt\('attempts', MAX_INTENTOS\)/);
  assert.match(fuente, /update\(\{ attempts: job\.attempts \+ 1 \}\)\.eq\('id', job\.id\)\.is\('sent_at', null\)\.eq\('attempts', job\.attempts\)/, 'reclamar es una actualización condicional');
  assert.match(fuente, /TTL: 600/);
  // la clave de servicio y la clave privada no aparecen en ningún archivo de la app (js/, sw.js, index.html)
  const raiz = new URL('../', import.meta.url);
  const archivos = (d) => readdirSync(new URL(d, raiz), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? archivos(`${d}${f.name}/`) : [`${d}${f.name}`]));
  for (const f of [...archivos('js/'), 'sw.js', 'index.html']) {
    const t = readFileSync(new URL(f, raiz), 'utf8');
    assert.ok(!/SERVICE_ROLE|service_role|VAPID_PRIVATE|CRON_SECRET/.test(t.replace(/\/\/.*$/gm, '')), `${f}: no debe nombrar claves privadas`);
  }
});

test('cron_push.sql: llama a la función cada minuto solo si hay avisos vencidos y no trae secretos reales', () => {
  const sql = readFileSync(new URL('../supabase/cron_push.sql', import.meta.url), 'utf8');
  assert.match(sql, /cron\.schedule\(\s*'enviar-push',\s*'\* \* \* \* \*'/);
  assert.match(sql, /net\.http_post\(/);
  assert.match(sql, /where exists \(select 1 from public\.push_jobs where sent_at is null and fire_at <= now\(\) and attempts < 5\)/);
  assert.match(sql, /PEGAR-AQUI-LA-URL-DE-LA-FUNCION/); assert.match(sql, /PEGAR-AQUI-EL-CRON_SECRET/);
  assert.match(sql, /'x-cron-secret'/);
});

test('un aviso de una sesión que ya terminó no se manda (por ejemplo, la terminaste tocando el aviso con la app cerrada)', async () => {
  const { deps, log } = armar({ jobs: [job('j1', 1, { session_id: 's9' }), job('j2', 1, { session_id: 's8' }), job('j3', 1)], terminadas: ['s9'] });
  const r = await procesar(deps);
  assert.deepEqual([r.sesionesTerminadas, r.enviados], [1, 2]);
  assert.deepEqual(log.find((x) => x[0] === 'enviado' && x[1] === 'j1'), ['enviado', 'j1', 'la sesión ya terminó']);
  assert.ok(!log.some((x) => x[0] === 'reclamar' && x[1] === 'j1'), 'ni siquiera se reclama');
  assert.deepEqual(log.filter((x) => x[0] === 'sesion').map((x) => x[1]), ['s9', 's8'], 'los avisos sin sesión (la prueba) no consultan ninguna sesión');
  assert.ok(log.some((x) => x[0] === 'enviar' && x[1] === 's1'));
  assert.match(fuente, /f\.length === 0 \|\| f\[0\]\.ended_at !== null/, 'una sesión borrada también cuenta como terminada');
});
