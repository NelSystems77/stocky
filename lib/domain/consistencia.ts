import { compararCodigos } from './codigos';
import type { FechaISO } from './types';

/**
 * Consistencia entre reportes (2026-12-20): al importar existencias nuevas se compara con las guardadas. Si un producto
 * bajó **mucho más** de lo que su consumo explica en esos días, se avisa para revisar (¿otra UD? ¿una salida sin
 * registrar? ¿un traslado, un daño, un error de lectura?). Es solo un aviso: no cambia ni bloquea la importación.
 */

/** Cuántas veces el consumo esperado debe superar la baja para avisar. */
export const FACTOR_BAJA = 3;
/** Días de un mes promedio (el mismo del consumo mensual de las cuotas). */
const DIAS_MES = 30.4;

export interface ExistenciaAnterior {
  codigo: string;
  ud: string;
  descripcion: string;
  /** Unidades base. */
  existencia?: number | undefined;
  /** Fecha del reporte del que salió. */
  fecha?: FechaISO | undefined;
}

export interface ExistenciaNueva {
  codigo: string;
  existencia?: number | undefined;
}

export interface BajaInusual {
  codigo: string;
  ud: string;
  descripcion: string;
  /** Unidades base. */
  antes: number;
  ahora: number;
  baja: number;
  /** Lo que se esperaba gastar en esos días (unidades base). */
  esperado: number;
  dias: number;
  /** Cuántas veces la baja supera lo esperado. */
  veces: number;
}

const redondear = (n: number) => Math.round(n * 1e6) / 1e6;
const diasEntre = (a: FechaISO, b: FechaISO) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/**
 * Productos cuya existencia bajó más de `FACTOR_BAJA` veces lo esperado por su consumo mensual en los días entre ambos
 * reportes. Solo se evalúan los que tienen consumo y existencia en los dos reportes; las subidas (ingresos) no cuentan.
 * `consumoMensual` en unidades base. Ordenados por cuántas veces se pasa, de mayor a menor.
 */
export function bajasInusuales(
  anteriores: readonly ExistenciaAnterior[],
  nuevas: readonly ExistenciaNueva[],
  consumoMensual: ReadonlyMap<string, number>,
  fechaNueva: FechaISO,
): BajaInusual[] {
  const ahoraDe = new Map(nuevas.map((n) => [n.codigo, n.existencia]));
  const lista: BajaInusual[] = [];
  for (const a of anteriores) {
    const antes = a.existencia;
    const ahora = ahoraDe.get(a.codigo);
    const mensual = consumoMensual.get(a.codigo);
    if (antes === undefined || ahora === undefined || !a.fecha || mensual === undefined || !(mensual > 0)) continue;
    const dias = diasEntre(a.fecha, fechaNueva);
    if (dias <= 0) continue;
    const baja = antes - ahora;
    if (!(baja > 0)) continue;
    const esperado = (mensual * dias) / DIAS_MES;
    if (baja <= esperado * FACTOR_BAJA) continue;
    lista.push({ codigo: a.codigo, ud: a.ud, descripcion: a.descripcion, antes, ahora, baja: redondear(baja), esperado: redondear(esperado), dias, veces: redondear(baja / esperado) });
  }
  return lista.sort((x, y) => y.veces - x.veces || compararCodigos(x.codigo, y.codigo));
}
