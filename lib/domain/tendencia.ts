import { compararCodigos } from './codigos';
import type { ConsumoImportado } from './riesgo';
import { armarTramos, DIAS_MES_PROMEDIO, type Tramos } from './tramos';
import { deUnidadesBase, TABLA_UD_INICIAL, type TablaUD } from './unidades';

export { armarTramos, DIAS_MINIMOS_PERIODO, type PeriodoDescartado, type Tramo, type Tramos } from './tramos';

/**
 * Tendencia de consumo: el período **más reciente** contra el **promedio de todos los anteriores** (decisión del
 * 1-dic-2026), siempre llevado a un mes para comparar períodos de distinta duración. Con un solo período muestra la
 * **línea base**: el consumo medio mensual de cada producto. Pensada para un reporte de consumos por mes; solo informa.
 */

export const UMBRALES_TENDENCIA = [20, 50] as const;
export const UMBRAL_TENDENCIA_INICIAL = 20;

const redondear = (n: number) => Math.round(n * 1e6) / 1e6;

export type GrupoTendencia = 'sube' | 'baja' | 'nuevo' | 'sinMovimiento' | 'estable';

export const ORDEN_TENDENCIA: readonly GrupoTendencia[] = ['sube', 'baja', 'nuevo', 'sinMovimiento', 'estable'];

export const ETIQUETA_TENDENCIA: Record<GrupoTendencia, string> = {
  sube: 'Sube',
  baja: 'Baja',
  nuevo: 'Nuevo consumo',
  sinMovimiento: 'Sin movimiento',
  estable: 'Estable',
};

export interface ProductoTendencia {
  codigo: string;
  descripcion: string;
  ud: string;
  /** Unidades base. */
  existencia?: number;
}

export interface FilaTendencia {
  codigo: string;
  descripcion: string;
  ud: string;
  grupo: GrupoTendencia;
  /** Unidades base en un mes promedio. */
  antes: number;
  reciente: number;
  /** Cambio en %; `null` si antes no había consumo. */
  cambio: number | null;
  /** Está en 0: su consumo reciente puede verse menor de lo real. */
  enCero: boolean;
  /** Menos de 1 UD al mes en ambos: los porcentajes engañan. */
  muyBajo: boolean;
}

/** Consumo medio mensual de un producto cuando aún no hay con qué compararlo. */
export interface FilaBase {
  codigo: string;
  descripcion: string;
  ud: string;
  /** Unidades base en un mes promedio. */
  mensual: number;
  enCero: boolean;
  muyBajo: boolean;
}

export interface ResultadoTendencia extends Tramos {
  /** Vacío si no hay al menos dos tramos. */
  filas: FilaTendencia[];
  /** Solo con exactamente un tramo: la referencia contra la que se comparará el próximo. */
  base: FilaBase[];
}

function comparar(a: FilaTendencia, b: FilaTendencia): number {
  const grupo = ORDEN_TENDENCIA.indexOf(a.grupo) - ORDEN_TENDENCIA.indexOf(b.grupo);
  if (grupo !== 0) return grupo;
  if (a.grupo === 'sube') return b.cambio! - a.cambio! || compararCodigos(a.codigo, b.codigo);
  if (a.grupo === 'baja') return a.cambio! - b.cambio! || compararCodigos(a.codigo, b.codigo);
  return compararCodigos(a.codigo, b.codigo);
}

export function calcularTendencia(
  productos: readonly ProductoTendencia[],
  consumos: ReadonlyMap<string, readonly ConsumoImportado[]>,
  umbral: number,
  tabla: TablaUD = TABLA_UD_INICIAL,
): ResultadoTendencia {
  const armados = armarTramos(consumos);
  const reciente = armados.tramos.at(-1);
  const anteriores = armados.tramos.slice(0, -1);
  if (!reciente) return { ...armados, filas: [], base: [] };
  if (anteriores.length === 0) return { ...armados, filas: [], base: lineaBase(productos, reciente, tabla) };
  const diasAntes = anteriores.reduce((s, t) => s + t.dias, 0);

  const filas: FilaTendencia[] = [];
  for (const p of productos) {
    const antes = redondear((anteriores.reduce((s, t) => s + (t.consumo.get(p.codigo) ?? 0), 0) / diasAntes) * DIAS_MES_PROMEDIO);
    const ahora = redondear(((reciente.consumo.get(p.codigo) ?? 0) / reciente.dias) * DIAS_MES_PROMEDIO);
    if (antes <= 0 && ahora <= 0) continue;
    const cambio = antes > 0 ? Math.round(((ahora - antes) / antes) * 100) : null;
    const grupo: GrupoTendencia = cambio === null ? 'nuevo' : ahora <= 0 ? 'sinMovimiento' : cambio > umbral ? 'sube' : cambio < -umbral ? 'baja' : 'estable';
    filas.push({
      codigo: p.codigo,
      descripcion: p.descripcion,
      ud: p.ud,
      grupo,
      antes,
      reciente: ahora,
      cambio,
      enCero: p.existencia !== undefined && p.existencia <= 0,
      muyBajo: deUnidadesBase(Math.max(antes, ahora), p.ud, tabla) < 1,
    });
  }
  return { ...armados, filas: filas.sort(comparar), base: [] };
}

function lineaBase(productos: readonly ProductoTendencia[], tramo: Tramos['tramos'][number], tabla: TablaUD): FilaBase[] {
  const base: FilaBase[] = [];
  for (const p of productos) {
    const mensual = redondear(((tramo.consumo.get(p.codigo) ?? 0) / tramo.dias) * DIAS_MES_PROMEDIO);
    if (mensual <= 0) continue;
    base.push({
      codigo: p.codigo,
      descripcion: p.descripcion,
      ud: p.ud,
      mensual,
      enCero: p.existencia !== undefined && p.existencia <= 0,
      muyBajo: deUnidadesBase(mensual, p.ud, tabla) < 1,
    });
  }
  return base.sort((a, b) => compararCodigos(a.codigo, b.codigo));
}

export function notaTendencia(f: Pick<FilaTendencia, 'enCero' | 'muyBajo'>): string {
  return [f.enCero ? 'En 0: el consumo reciente puede ser mayor' : '', f.muyBajo ? 'Consumo muy bajo' : ''].filter(Boolean).join('. ');
}

/** Un promedio mensual en la UD del producto, con un decimal: más cifras no dicen nada. */
export function enUDAlMes(base: number, ud: string, tabla: TablaUD = TABLA_UD_INICIAL): number {
  return Math.round(deUnidadesBase(base, ud, tabla) * 10) / 10;
}

/** `+35 %`, `-20 %`; `—` cuando antes no había consumo. */
export function textoCambio(cambio: number | null): string {
  return cambio === null ? '—' : `${cambio > 0 ? '+' : ''}${cambio} %`;
}
