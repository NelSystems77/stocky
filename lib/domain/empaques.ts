import { esCodigoValido, normalizarCodigo } from './codigos';
import { formatearNumero } from './formato';

/**
 * Empaques (tomado del proyecto «Cajas»): cuántas unidades **sueltas** (las unidades base de Stocky: tabletas, tubos,
 * frascos…) trae la caja pequeña (empaque secundario) y la caja grande (terciario). Pueden existir una o las dos.
 * El pedido no se redondea a cajas: solo muestra cuántas serían, aproximadamente.
 */
export interface Empaque {
  /** Unidades sueltas por caja pequeña; `null` si no hay. */
  menor: number | null;
  /** Unidades sueltas por caja grande, en total; `null` si no hay. */
  mayor: number | null;
}

export type Empaques = ReadonlyMap<string, Empaque>;

export const VALORES_MENOR = [10, 15, 20, 28, 30, 50, 100] as const;
export const VALORES_MAYOR = [48, 100, 144, 200, 500, 1000] as const;

const entero = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 ? v : null);

/** Lee `ajustes.empaques` (código → `{ menor, mayor }`); lo que no se entienda se ignora. */
export function normalizarEmpaques(valor: unknown): Map<string, Empaque> {
  const mapa = new Map<string, Empaque>();
  if (typeof valor !== 'object' || valor === null) return mapa;
  for (const [codigo, dato] of Object.entries(valor as Record<string, unknown>)) {
    if (!esCodigoValido(codigo) || typeof dato !== 'object' || dato === null) continue;
    const d = dato as Record<string, unknown>;
    const e = { menor: entero(d['menor']), mayor: entero(d['mayor']) };
    if (e.menor !== null || e.mayor !== null) mapa.set(codigo, e);
  }
  return mapa;
}

/** `usaMenor` / `usaMayor`: qué cajas tiene el producto; cada una pide su cantidad. */
export function validarEmpaque(entrada: { usaMenor: boolean; menor: string; usaMayor: boolean; mayor: string }): { ok: true; valor: Empaque } | { ok: false; error: string } {
  const leer = (texto: string) => (/^\d+$/.test(texto.trim()) ? entero(Number(texto.trim())) : null);
  if (!entrada.usaMenor && !entrada.usaMayor) return { ok: false, error: 'Elige cómo viene empacado.' };
  const menor = entrada.usaMenor ? leer(entrada.menor) : null;
  const mayor = entrada.usaMayor ? leer(entrada.mayor) : null;
  if (entrada.usaMenor && menor === null) return { ok: false, error: 'Escribe cuántas unidades trae la caja pequeña (entero, 1 o más).' };
  if (entrada.usaMayor && mayor === null) return { ok: false, error: 'Escribe cuántas unidades trae la caja grande (entero, 1 o más).' };
  if (menor !== null && mayor !== null && mayor < menor) return { ok: false, error: 'La caja grande debe tener igual o más que la pequeña.' };
  return { ok: true, valor: { menor, mayor } };
}

/**
 * Archivo de empaques (el que se sacó de «Cajas»): lista de `{ codigo, menor, mayor }`. Lo que ya está registrado no se
 * pisa. `null` si el archivo no tiene ese formato.
 */
export function leerArchivoEmpaques(texto: string, actuales: Empaques): { nuevos: [string, Empaque][]; yaRegistrados: number; invalidos: number } | null {
  let datos: unknown;
  try {
    datos = JSON.parse(texto);
  } catch {
    return null;
  }
  if (!Array.isArray(datos)) return null;
  const nuevos = new Map<string, Empaque>();
  let yaRegistrados = 0;
  let invalidos = 0;
  for (const d of datos as unknown[]) {
    const fila = typeof d === 'object' && d !== null ? (d as Record<string, unknown>) : {};
    const codigo = typeof fila['codigo'] === 'string' ? normalizarCodigo(fila['codigo']) : '';
    const empaque = { menor: entero(fila['menor']), mayor: entero(fila['mayor']) };
    if (!esCodigoValido(codigo) || (empaque.menor === null && empaque.mayor === null)) invalidos++;
    else if (actuales.has(codigo)) yaRegistrados++;
    else nuevos.set(codigo, empaque);
  }
  return { nuevos: [...nuevos], yaRegistrados, invalidos };
}

const unDecimal = (n: number) => formatearNumero(Math.round(n * 10) / 10);

/**
 * Cuántas cajas son, aproximadamente, `base` unidades sueltas (puede ser negativo): en cajas grandes si llena al menos
 * una; si no, en pequeñas. Ej. «77,2 grandes», «12,5 pequeñas». `—` sin empaque registrado.
 */
export function cajasAprox(base: number, empaque: Empaque | undefined): string {
  if (!empaque) return '—';
  const { menor, mayor } = empaque;
  if (mayor !== null && (menor === null || Math.abs(base) >= mayor)) return `${unDecimal(base / mayor)} grandes`;
  return menor === null ? '—' : `${unDecimal(base / menor)} pequeñas`;
}

/** `Caja pequeña: 28 · Caja grande: 144 (5,1 pequeñas)`. */
export function textoEmpaque({ menor, mayor }: Empaque): string {
  return [
    menor === null ? '' : `Caja pequeña: ${formatearNumero(menor)}`,
    mayor === null ? '' : `Caja grande: ${formatearNumero(mayor)}${menor === null ? '' : ` (${unDecimal(mayor / menor)} pequeñas)`}`,
  ]
    .filter(Boolean)
    .join(' · ');
}
