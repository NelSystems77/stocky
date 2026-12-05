import { httpsCallable } from 'firebase/functions';
import type { AccionChango } from '@/lib/domain/accionesChango';
import type { TurnoChango } from '@/lib/domain/chango';
import { firebaseFunctions } from '@/lib/firebase';

export type RespuestaChango =
  | { estado: 'ok'; respuesta: string; modelo: string; fechaDatos: string | null; accion?: AccionChango }
  | { estado: 'sin-cuota' | 'limite' | 'error'; respuesta: string };

/** Pregunta a Chango IA. Requiere conexión: la consulta pasa por una Cloud Function y por Gemini. */
export async function preguntarAChango(pregunta: string, historial: readonly TurnoChango[]): Promise<RespuestaChango> {
  const llamar = httpsCallable<{ pregunta: string; historial: readonly TurnoChango[]; aceptaAcciones: boolean }, RespuestaChango>(firebaseFunctions(), 'changoPreguntar', { timeout: 90_000 });
  const r = await llamar({ pregunta, historial, aceptaAcciones: true });
  return r.data;
}

type PeticionClave = { accion: 'estado' } | { accion: 'guardar'; clave: string } | { accion: 'quitar' };

/** Clave de Gemini propia de la 772. Solo vuelven sus 4 últimos caracteres (`null` si no hay). Requiere conexión. */
export async function claveChango(p: PeticionClave): Promise<string | null> {
  const r = await httpsCallable<PeticionClave, { terminacion: string | null }>(firebaseFunctions(), 'claveChango')(p);
  return r.data.terminacion;
}

/** El mensaje del servidor al guardar o quitar la clave. */
export function mensajeErrorClave(e: unknown): string {
  const codigo = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : '';
  const delServidor = ['functions/invalid-argument', 'functions/permission-denied', 'functions/unavailable'].includes(codigo);
  return delServidor && e instanceof Error && e.message ? e.message.replace(/\s*\[\d{3}\]$/, '') : 'No se pudo. Revisa tu conexión e inténtalo de nuevo.';
}

/** Mensaje para la persona cuando la llamada misma falla (no cuando Chango responde «sin cuota»). */
export function mensajeErrorChango(e: unknown): string {
  const codigo = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : '';
  switch (codigo) {
    case 'functions/permission-denied':
      // El SDK a veces agrega el código HTTP al final (« [403]»): no es para la persona.
      return e instanceof Error && e.message ? e.message.replace(/\s*\[\d{3}\]$/, '') : 'No tienes permiso para usar Chango IA.';
    case 'functions/unauthenticated':
      return 'Tu sesión venció. Inicia sesión de nuevo.';
    case 'functions/invalid-argument':
      return 'Escribe una pregunta más corta (máximo 500 caracteres).';
    case 'functions/unavailable':
    case 'functions/deadline-exceeded':
      return 'No hay conexión con Chango. Inténtalo cuando tengas internet.';
    default:
      return 'Chango no pudo responder ahora. Inténtalo de nuevo en unos minutos.';
  }
}
