// Giro 180 — Edge Function «enviar-push» (hito 4-6b-1). Manda los avisos push que ya vencieron (tabla push_jobs) a los dispositivos suscriptos
// (tabla push_subscriptions). La llama una tarea programada cada minuto (ver supabase/cron_push.sql). Se pega entera en el panel de Supabase
// (Edge Functions → enviar-push) con «Verify JWT» DESACTIVADO: la protege un secreto propio (CRON_SECRET) que viaja en el encabezado x-cron-secret.
// Secretos que necesita (Edge Functions → Secrets): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:tu-email) y CRON_SECRET.
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya los pone Supabase solo. La clave de servicio NUNCA va en la app.
// Reglas: un aviso vencido hace más de 10 minutos se descarta (llegaría tarde para no servir); cada aviso se «reclama» antes de mandarlo
// (sube su contador de intentos solo si nadie más lo reclamó) para que dos corridas seguidas no lo manden dos veces; hasta 5 intentos;
// una suscripción que el servicio de push da por muerta (404 o 410) se borra.
// La parte que decide qué hacer (procesar) no depende de Deno ni de la red y se prueba aparte (tests/enviar_push.test.mjs).

export const CADUCIDAD_MS = 10 * 60 * 1000;
export const MAX_INTENTOS = 5;
export const LIMITE_POR_CORRIDA = 50;

// deps: { ahora (Date), leerPendientes(), sesionTerminada(sessionId), reclamar(job), leerSuscripciones(userId), enviar(sub, payload), marcarEnviado(id, error),
//         marcarFallo(id, error), borrarSuscripcion(id), tocarSuscripcion(id) }
export async function procesar(deps) {
  const r = { enviados: 0, caducados: 0, sesionesTerminadas: 0, sinSuscripciones: 0, fallidos: 0, omitidos: 0 };
  const ahoraMs = deps.ahora.getTime();
  const pendientes = await deps.leerPendientes();
  for (const job of pendientes) {
    if (ahoraMs - Date.parse(job.fire_at) > CADUCIDAD_MS) {
      await deps.marcarEnviado(job.id, 'caducado: se iba a mandar con más de 10 minutos de demora');
      r.caducados++; continue;
    }
    // un aviso de una sesión de estudio que ya terminó (o se borró) no sirve: por ejemplo, la terminaste tocando el aviso con la app cerrada
    if (job.session_id && (await deps.sesionTerminada(job.session_id))) { await deps.marcarEnviado(job.id, 'la sesión ya terminó'); r.sesionesTerminadas++; continue; }
    if (!(await deps.reclamar(job))) { r.omitidos++; continue; }
    const subs = await deps.leerSuscripciones(job.user_id);
    if (!subs.length) { await deps.marcarEnviado(job.id, 'sin suscripciones'); r.sinSuscripciones++; continue; }
    const payload = JSON.stringify({ title: job.title, body: job.body, tag: job.tag, url: job.url });
    let ok = 0, muertas = 0, ultimoError = '';
    for (const sub of subs) {
      try { await deps.enviar(sub, payload); ok++; await deps.tocarSuscripcion(sub.id); }
      catch (e) {
        const codigo = e && e.statusCode;
        if (codigo === 404 || codigo === 410) { muertas++; await deps.borrarSuscripcion(sub.id); }
        else ultimoError = String((e && e.message) || e).slice(0, 250);
      }
    }
    if (ok > 0) { await deps.marcarEnviado(job.id, null); r.enviados++; }
    else if (muertas === subs.length) { await deps.marcarEnviado(job.id, 'las suscripciones ya no existían y se borraron'); r.sinSuscripciones++; }
    else { await deps.marcarFallo(job.id, ultimoError || 'no se pudo enviar'); r.fallidos++; }
  }
  return r;
}

// Comparación de textos que no se corta en la primera diferencia (para el secreto).
export function iguales(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ---------- servidor (solo corre en Supabase; las pruebas no lo tocan) ----------
if (typeof Deno !== 'undefined' && Deno.serve) {
  Deno.serve(async (req) => {
    const json = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    if (req.method !== 'POST') return json({ error: 'método no permitido' }, 405);
    const secreto = Deno.env.get('CRON_SECRET') || '';
    if (!secreto || !iguales(req.headers.get('x-cron-secret') || '', secreto)) return json({ error: 'no autorizado' }, 401);
    const claves = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
    const faltan = claves.filter((k) => !Deno.env.get(k));
    if (faltan.length) return json({ error: 'faltan secretos: ' + faltan.join(', ') }, 500);
    try {
      const { createClient } = await import('jsr:@supabase/supabase-js@2');
      const webpush = (await import('npm:web-push@3.6.7')).default;
      webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT'), Deno.env.get('VAPID_PUBLIC_KEY'), Deno.env.get('VAPID_PRIVATE_KEY'));
      const db = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
      const ahora = new Date();
      const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
      const resumen = await procesar({
        ahora,
        leerPendientes: () => db.from('push_jobs').select('*').is('sent_at', null).lte('fire_at', ahora.toISOString()).lt('attempts', MAX_INTENTOS)
          .order('fire_at', { ascending: true }).limit(LIMITE_POR_CORRIDA).then(ok),
        reclamar: (job) => db.from('push_jobs').update({ attempts: job.attempts + 1 }).eq('id', job.id).is('sent_at', null).eq('attempts', job.attempts).select('id').then(ok).then((f) => f.length === 1),
        sesionTerminada: (id) => db.from('study_sessions').select('ended_at').eq('id', id).limit(1).then(ok).then((f) => f.length === 0 || f[0].ended_at !== null),
        leerSuscripciones: (userId) => db.from('push_subscriptions').select('*').eq('user_id', userId).then(ok),
        enviar: (sub, payload) => webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: 600, urgency: 'high' }),
        marcarEnviado: (id, error) => db.from('push_jobs').update({ sent_at: new Date().toISOString(), error }).eq('id', id).then(ok),
        marcarFallo: (id, error) => db.from('push_jobs').update({ error }).eq('id', id).then(ok),
        borrarSuscripcion: (id) => db.from('push_subscriptions').delete().eq('id', id).then(ok),
        tocarSuscripcion: (id) => db.from('push_subscriptions').update({ last_ok_at: new Date().toISOString() }).eq('id', id).then(ok)
      });
      return json(resumen);
    } catch (e) {
      return json({ error: String((e && e.message) || e).slice(0, 300) }, 500);
    }
  });
}
