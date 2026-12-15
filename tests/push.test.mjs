// Pruebas de js/core/push.js y de la página que genera las claves (hito 4-6b-1). Ejemplos inventados, calculados a mano.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { ESPERA_PUSH_PRUEBA_SEG, bytesDeBase64Url, claveValida, estadoPush, etiquetaDispositivo, suscripcionDe, textoPruebaProgramada } from '../js/core/push.js';

const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
const CLAVE = b64url(Uint8Array.from([4, ...Array.from({ length: 64 }, (_, i) => i + 1)]));      // 65 bytes que empiezan con 4

test('base64 para direcciones web: bytes, guiones y barras bajas, sin relleno', () => {
  assert.deepEqual([...bytesDeBase64Url('AQID')], [1, 2, 3]);
  assert.deepEqual([...bytesDeBase64Url('-_8')], [251, 255]);                     // «-_8» = 0xFB 0xFF
  assert.deepEqual([...bytesDeBase64Url('  AQID ')], [1, 2, 3], 'se recortan los espacios de los bordes');
  for (const mal of ['', '   ', null, undefined, 'a+b', 'a/b', 'a=', 'a b', 'ñ', '!!!']) assert.equal(bytesDeBase64Url(mal), null, String(mal));
});

test('clave pública: 65 bytes que empiezan con 4', () => {
  assert.equal(claveValida(CLAVE), true);
  assert.equal(CLAVE.length, 87);
  assert.equal(claveValida(''), false);
  assert.equal(claveValida(b64url(Uint8Array.from([4, ...Array.from({ length: 63 }, (_, i) => i)]))), false, '64 bytes');
  assert.equal(claveValida(b64url(Uint8Array.from([4, ...Array.from({ length: 65 }, (_, i) => i)]))), false, '66 bytes');
  assert.equal(claveValida(b64url(Uint8Array.from([5, ...Array.from({ length: 64 }, (_, i) => i)]))), false, 'no empieza con 4');
  assert.equal(claveValida('abc!'), false);
  assert.equal(claveValida(null), false);
});

test('suscripción del navegador: endpoint https y las dos claves', () => {
  const ok = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'P', auth: 'A' }, expirationTime: null };
  assert.deepEqual(suscripcionDe(ok), { endpoint: 'https://web.push.apple.com/abc', p256dh: 'P', auth: 'A' });
  for (const mal of [null, {}, { endpoint: 'http://x', keys: { p256dh: 'P', auth: 'A' } }, { endpoint: 'https://x', keys: { auth: 'A' } }, { endpoint: 'https://x', keys: { p256dh: 'P' } },
    { endpoint: 'https://x', keys: { p256dh: '', auth: 'A' } }, { endpoint: 'https://x', keys: { p256dh: 'P', auth: 'a'.repeat(257) } }, { endpoint: 'https://x', keys: { p256dh: 'p'.repeat(257), auth: 'A' } }, { endpoint: 'https://' + 'x'.repeat(2041), keys: { p256dh: 'P', auth: 'A' } }, { endpoint: 5, keys: { p256dh: 'P', auth: 'A' } }]) {
    assert.equal(suscripcionDe(mal), null, JSON.stringify(mal)?.slice(0, 60));
  }
  assert.notEqual(suscripcionDe({ endpoint: 'https://' + 'x'.repeat(2040), keys: { p256dh: 'p'.repeat(256), auth: 'a'.repeat(256) } }), null, 'justo en los límites (2048 / 256 / 256)');
});

test('nombre del dispositivo', () => {
  assert.equal(etiquetaDispositivo('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), 'iPhone');
  assert.equal(etiquetaDispositivo('Mozilla/5.0 (iPad; CPU OS 17_0)'), 'iPad');
  assert.equal(etiquetaDispositivo('Mozilla/5.0 (Linux; Android 14; Pixel)'), 'Android');
  assert.equal(etiquetaDispositivo('Mozilla/5.0 (Windows NT 10.0)'), 'Computadora');
  assert.equal(etiquetaDispositivo(undefined), 'Computadora');
});

test('estado de los avisos push: cada situación con su texto y lo que se puede hacer', () => {
  const base = { clave: CLAVE, tienePush: true, tieneNotification: true, permiso: 'granted', esIOS: true, instalada: true, local: false, guardada: false };
  const e = (c) => estadoPush({ ...base, ...c });
  assert.equal(e({ clave: '' }).estado, 'sin-clave'); assert.match(e({ clave: '' }).texto, /js\/push_config\.js/);
  assert.equal(e({ clave: '' }).puedeActivar, false);
  assert.equal(e({ tienePush: false }).estado, 'no-disponible');
  assert.match(e({ tienePush: false, instalada: false }).texto, /instalada en la pantalla de inicio/);
  assert.match(e({ tienePush: false, instalada: true }).texto, /no ofrece avisos push/);
  assert.match(e({ tieneNotification: false, esIOS: false }).texto, /no ofrece avisos push/);
  assert.equal(e({ permiso: 'denied' }).estado, 'denegado'); assert.equal(e({ permiso: 'denied' }).puedeActivar, false);
  const inactivo = e({ permiso: 'default' });
  assert.deepEqual([inactivo.estado, inactivo.puedeActivar, inactivo.puedeProbar, inactivo.puedeDesactivar], ['inactivo', true, false, false]);
  const activo = e({ local: true, guardada: true });
  assert.deepEqual([activo.estado, activo.puedeActivar, activo.puedeProbar, activo.puedeDesactivar], ['activo', false, true, true]);
  const desinc = e({ local: true, guardada: false });
  assert.deepEqual([desinc.estado, desinc.puedeActivar, desinc.puedeProbar, desinc.puedeDesactivar], ['desincronizado', true, false, true]);
  assert.equal(e({ local: true, guardada: true, permiso: 'denied' }).estado, 'denegado', 'sin permiso no se prueba aunque haya suscripción');
  assert.equal(e({ local: true, guardada: true, permiso: 'denied' }).puedeDesactivar, true, 'pero sí se puede desactivar');
});

test('textos de la prueba', () => {
  assert.equal(ESPERA_PUSH_PRUEBA_SEG, 10);
  assert.match(textoPruebaProgramada(10), /dentro de 10 segundos.*bloqueá el celular.*hasta 2 minutos/);
});

// ---------- la página que genera las claves ----------
test('generar_claves_vapid.html: genera un par P-256 que se corresponde, y un secreto; cada vez distintos', async () => {
  const html = readFileSync(new URL('../supabase/generar_claves_vapid.html', import.meta.url), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const corrida = async () => {
    const els = {}; const manejadores = {};
    const el = (id) => (els[id] ??= { id, value: '', textContent: '', hidden: true, addEventListener: (ev, fn) => { manejadores[id] = fn; }, dataset: {} });
    const documento = { getElementById: el, querySelectorAll: () => [] };
    vm.runInContext(script, vm.createContext({ document: documento, crypto: globalThis.crypto, navigator: {}, btoa, String, Uint8Array, globalThis: { crypto: globalThis.crypto }, Error }));
    await manejadores.generar();
    return { publica: els.publica.value, privada: els.privada.value, secreto: els.secreto.value, visible: els.salida.hidden === false, error: els.error.textContent };
  };
  const a = await corrida(), b = await corrida();
  assert.equal(a.error, ''); assert.equal(a.visible, true);
  assert.equal(claveValida(a.publica), true);
  assert.equal(bytesDeBase64Url(a.privada).length, 32); assert.equal(bytesDeBase64Url(a.secreto).length, 32);
  assert.notEqual(a.publica, b.publica); assert.notEqual(a.privada, b.privada); assert.notEqual(a.secreto, b.secreto);
  // la privada y la pública son un par: lo que firma una lo verifica la otra
  const pub = bytesDeBase64Url(a.publica);
  const privada = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: a.privada, x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33)) }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const publica = await crypto.subtle.importKey('raw', pub, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const firma = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privada, new TextEncoder().encode('hola'));
  assert.equal(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publica, firma, new TextEncoder().encode('hola')), true);
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|<script src|https?:\/\//.test(script), 'la página no manda nada a ningún lado');
});
