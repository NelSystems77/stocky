import { compararCodigos } from './codigos';

/**
 * Exceso de existencia (2026-12-20): productos que tienen más de lo que se gasta en N meses, para decidir qué dejar de
 * pedir antes de que se acumule o venza. Se mide en **meses de existencia** = existencia ÷ consumo mensual promedio (el
 * de los últimos 6 meses cargados); así productos de UD distintas se comparan entre sí. Solo cuentan los que tienen
 * consumo: sin consumo no se puede saber si sobra. Es una referencia: Stocky no cambia cuotas ni pedidos.
 */

export const MESES_EXCESO = [3, 6, 12] as const;
export const MESES_EXCESO_INICIAL = 6;

export interface ProductoExceso {
  codigo: string;
  ud: string;
  descripcion: string;
  /** Unidades base. */
  existencia?: number | undefined;
  /** Unidades base en un mes; `null` o ausente = sin consumo conocido. */
  consumoMensual?: number | null | undefined;
}

export interface LineaExceso {
  codigo: string;
  ud: string;
  descripcion: string;
  existencia: number;
  consumoMensual: number;
  /** Meses que alcanza la existencia. */
  meses: number;
  /** Lo que pasa de `mesesMinimos` meses de consumo (unidades base). */
  exceso: number;
}

const redondear = (n: number) => Math.round(n * 1e6) / 1e6;

/** Los de más de `mesesMinimos` meses de existencia, de más a menos. Quedan fuera sin consumo o sin existencia. */
export function productosConExceso(productos: readonly ProductoExceso[], mesesMinimos: number): LineaExceso[] {
  const lineas: LineaExceso[] = [];
  for (const p of productos) {
    const { existencia, consumoMensual } = p;
    if (existencia === undefined || !(existencia > 0) || consumoMensual === undefined || consumoMensual === null || !(consumoMensual > 0)) continue;
    const meses = existencia / consumoMensual;
    if (meses < mesesMinimos) continue;
    lineas.push({ codigo: p.codigo, ud: p.ud, descripcion: p.descripcion, existencia, consumoMensual, meses: redondear(meses), exceso: redondear(existencia - mesesMinimos * consumoMensual) });
  }
  return lineas.sort((a, b) => b.meses - a.meses || compararCodigos(a.codigo, b.codigo));
}

/** Cuántos productos pasan de cada umbral (para los botones). */
export function contarPorUmbral(productos: readonly ProductoExceso[], umbrales: readonly number[] = MESES_EXCESO): Map<number, number> {
  return new Map(umbrales.map((m) => [m, productosConExceso(productos, m).length]));
}
