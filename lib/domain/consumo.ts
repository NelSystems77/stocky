import type { CargaConsumo } from './types';
import { aUnidadesBase, TABLA_UD_INICIAL, type TablaUD } from './unidades';

const VENTANA = 4;

/**
 * El reporte de consumos de bodega no trae la UD: la cantidad viene en la UD del producto, que se toma de las
 * existencias. Convierte a unidades base; lo que no esté en las existencias se devuelve aparte (no se adivina su UD).
 */
export function consumosEnBase<F extends { codigo: string; despachado: number }>(
  filas: readonly F[],
  productos: readonly { codigo: string; ud: string; descripcion: string }[],
  tabla: TablaUD = TABLA_UD_INICIAL,
): { consumos: { codigo: string; ud: string; descripcion: string; cantidad: number }[]; sinProducto: F[] } {
  const porCodigo = new Map(productos.map((p) => [p.codigo, p]));
  const consumos: { codigo: string; ud: string; descripcion: string; cantidad: number }[] = [];
  const sinProducto: F[] = [];
  for (const f of filas) {
    const p = porCodigo.get(f.codigo);
    if (!p) sinProducto.push(f);
    else consumos.push({ codigo: f.codigo, ud: p.ud, descripcion: p.descripcion, cantidad: aUnidadesBase(f.despachado, p.ud, tabla) });
  }
  return { consumos, sinProducto };
}

/** Consumo diario = consumo del período ÷ días hábiles. `null` si el período no tiene días hábiles. */
export function consumoDiario(cantidad: number, diasHabiles: number): number | null {
  if (!Number.isFinite(cantidad) || !(diasHabiles > 0)) return null;
  return cantidad / diasHabiles;
}

/**
 * Media móvil del consumo diario de las últimas 4 cargas (las cargas vienen de más antigua a más reciente).
 * `null` si ninguna carga es utilizable.
 */
export function consumoDiarioPromedio(cargas: readonly CargaConsumo[]): number | null {
  const diarios = cargas
    .slice(-VENTANA)
    .map((c) => consumoDiario(c.cantidad, c.diasHabiles))
    .filter((v): v is number => v !== null);
  if (diarios.length === 0) return null;
  return diarios.reduce((a, b) => a + b, 0) / diarios.length;
}

/** Cobertura (días hábiles) = existencia en unidades ÷ consumo diario. `null` sin consumo: nunca se divide entre cero. */
export function cobertura(existencia: number, consumoDiarioProm: number | null): number | null {
  if (consumoDiarioProm === null || !(consumoDiarioProm > 0)) return null;
  return existencia / consumoDiarioProm;
}
