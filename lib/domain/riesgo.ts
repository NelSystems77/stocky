import { diasHabilesAlIngreso } from './calendario';
import { cobertura } from './consumo';
import type { FechaISO } from './types';

/** Días de margen sobre el próximo ingreso para considerar un producto «en riesgo» (regla A4). Editable en Ajustes. */
export const MARGEN_RIESGO_INICIAL = 7;

export const MARGEN_RIESGO_MAXIMO = 30;

/** Margen válido: entero de 0 a 30 días; cualquier otra cosa vuelve al valor inicial. */
export function normalizarMargen(valor: unknown): number {
  return typeof valor === 'number' && Number.isInteger(valor) && valor >= 0 && valor <= MARGEN_RIESGO_MAXIMO ? valor : MARGEN_RIESGO_INICIAL;
}

export type NivelRiesgo = 'agotado' | 'critico' | 'riesgo' | 'ok' | 'sinConsumo';

/** Tipos de importación que traen consumo: «Productos en despacho» y «Reporte de consumos de bodega». */
export const TIPOS_CON_CONSUMO: readonly string[] = ['productosEnDespacho', 'consumosBodega'];

/** Importaciones recientes que se revisan para encontrar las cargas de consumo (entre ellas hay existencias y lotes). */
export const IMPORTACIONES_A_REVISAR = 120;

/** Cargas de consumo que se leen: de sobra para cubrir los 6 meses del promedio (mensuales más el reporte de base). */
export const CARGAS_CONSUMO = 12;

export interface ConsumoImportado {
  /** Último día que cubre el consumo. */
  periodo: FechaISO;
  /** Primer día que cubre. Sin dato (reporte «Productos en despacho»): el día 1 del mes de `periodo`. */
  desde?: FechaISO | undefined;
  /** Consumo entre `desde` y `periodo`, en unidades base. */
  cantidad: number;
}

/**
 * Nivel de riesgo (reglas A3 y A4 del PRD §6), con la cobertura medida en días hábiles:
 * - Crítico (A3): la cobertura no llega al próximo ingreso.
 * - Riesgo (A4): llega al ingreso pero con menos de `margen` días de sobra.
 * Sin consumo no se calcula riesgo (`sinConsumo`); con existencia 0 el estado es «agotado» (regla A6).
 */
export function nivelRiesgo(existencia: number, coberturaDias: number | null, diasAlIngreso: number, margen: number = MARGEN_RIESGO_INICIAL): NivelRiesgo {
  if (existencia <= 0) return 'agotado';
  if (coberturaDias === null) return 'sinConsumo';
  if (coberturaDias < diasAlIngreso) return 'critico';
  if (coberturaDias < diasAlIngreso + margen) return 'riesgo';
  return 'ok';
}

export interface AnalisisRiesgo {
  /** Unidades base por día hábil (promedio de los últimos 6 meses, ver `promediosDeConsumo`). `null` sin consumo. */
  consumoDiario: number | null;
  /** Días hábiles que alcanza la existencia. `null` sin consumo. */
  cobertura: number | null;
  /** Días hábiles desde la fecha de la existencia hasta el próximo ingreso. */
  diasAlIngreso: number;
  nivel: NivelRiesgo;
}

/**
 * Riesgo de un producto medido al día del reporte de existencias (`fechaExistencia`): la cobertura se compara
 * con los días hábiles que faltaban entonces para el segundo sábado, no con los de hoy.
 */
export function analizarRiesgo(p: {
  existencia: number;
  /** Promedio de `promediosDeConsumo`; `null` o sin dato = sin consumo cargado. */
  consumoDiario: number | null | undefined;
  fechaExistencia: FechaISO;
  feriados?: readonly FechaISO[];
  margen?: number;
}): AnalisisRiesgo {
  const feriados = p.feriados ?? [];
  const consumoDiario = p.consumoDiario ?? null;
  const cob = cobertura(p.existencia, consumoDiario);
  const diasAlIngreso = diasHabilesAlIngreso(p.fechaExistencia, feriados);
  return { consumoDiario, cobertura: cob, diasAlIngreso, nivel: nivelRiesgo(p.existencia, cob, diasAlIngreso, p.margen) };
}
