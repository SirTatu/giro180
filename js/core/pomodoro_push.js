// Estudio → Pomodoro con avisos push (hito 4-6b-2). Lógica pura, sin pantalla ni red. Calcula QUÉ avisos tiene que mandar el servidor para que, con el
// celular bloqueado, te avise cuando termina cada fase del pomodoro. Es solo un aviso: la app sigue calculando la fase con las horas guardadas.
// Reglas (decisiones del usuario):
// - Automático: se programan TODOS los fines de fase que vienen (foco, descanso, foco...) hasta el final de la sesión (si termina sola al acabar el
//   descanso largo) o hasta las 12 horas de la sesión, con un máximo de 24 avisos. Manual: solo el próximo fin de fase (el siguiente depende de cuándo lo pases vos).
// - En pausa no se programa nada (el foco está congelado). Si la fase ya se cumplió no hay nada «futuro»: lo atiende la propia app al abrirse.
// - Cada cambio (empezar, pausa, seguir, cambiar de tema, pasar o saltar un descanso, terminar) vuelve a calcular y REEMPLAZA los avisos pendientes.
// - Tocar el aviso solo abre la app (no termina la sesión).
import { MAX_HORAS_SESION } from './cronometro.js';
import { estadoPomodoro } from './pomodoro.js';

export const MAX_AVISOS_POMODORO = 24;                 // la base acepta hasta 30 por vez
const MAX_MS = MAX_HORAS_SESION * 3600000;
const aMs = (iso) => { if (iso == null || iso === '') return null; const ms = Date.parse(iso); return Number.isNaN(ms) ? null : ms; };

const min = (m) => `${m} min`;

// Devuelve [{ at (ISO), title, body }] en orden. Lista vacía = no hay nada que programar (y los pendientes se cancelan).
export function avisosPomodoro(plan, sesion, tramos, ahora) {
  const ahoraMs = aMs(ahora), inicio = aMs(sesion?.started_at);
  if (ahoraMs === null || inicio === null || sesion?.ended_at) return [];
  const est = estadoPomodoro(plan, tramos, ahora);
  if (!est || est.enPausa || est.vencida) return [];
  const tope = inicio + MAX_MS;
  const avisos = [];
  const agregar = (t, title, body) => { avisos.push({ at: new Date(t).toISOString(), title, body }); };
  let fase = est.fase, t = ahoraMs + est.restanteMs;
  // b = cantidad de descansos ya empezados (incluido el actual si estás en uno): se recupera del número de foco/descanso y del ciclo
  let b = fase === 'foco' ? (est.ciclo - 1) * plan.cycles + (est.numero - 1) : (est.ciclo - 1) * plan.cycles + est.numero;
  while (avisos.length < MAX_AVISOS_POMODORO && t <= tope) {
    if (fase === 'foco') {
      const numero = (b % plan.cycles) + 1;
      b += 1;
      const largo = b % plan.cycles === 0, dur = largo ? plan.long_min : plan.short_min;
      agregar(t, plan.phase_mode === 'manual' ? 'El foco terminó' : `Terminó el foco ${numero} de ${plan.cycles}`,
        plan.phase_mode === 'manual' ? `Pasá al descanso ${largo ? 'largo' : 'corto'} de ${min(dur)}.` : `Descanso ${largo ? 'largo' : 'corto'} de ${min(dur)}.`);
      if (plan.phase_mode === 'manual') break;
      fase = largo ? 'largo' : 'corto'; t += dur * 60000;
    } else {
      if (fase === 'largo' && plan.end_mode === 'stop') {
        agregar(t, 'Pomodoro completo', plan.phase_mode === 'manual' ? 'Terminó el descanso largo: ya podés terminar la sesión.' : 'Terminó el descanso largo: la sesión terminó.');
        break;
      }
      const siguiente = (b % plan.cycles) + 1;
      agregar(t, 'Terminó el descanso', `Foco ${siguiente} de ${plan.cycles} (${min(plan.focus_min)}).`);
      if (plan.phase_mode === 'manual') break;
      fase = 'foco'; t += plan.focus_min * 60000;
    }
  }
  return avisos;
}

// Texto que identifica un juego de avisos (para no volver a mandar a la base lo que no cambió).
export const firmaAvisos = (sesionId, avisos) => `${sesionId}|${(avisos ?? []).map((a) => `${a.at}#${a.title}#${a.body}`).join('|')}`;
