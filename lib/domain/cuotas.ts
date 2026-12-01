import type { ConsumoImportado } from './riesgo';
import type { FechaISO } from './types';
import { aUnidadesBase, deUnidadesBase, TABLA_UD_INICIAL, type TablaUD } from './unidades';

/**
 * Sugerencia de ajuste de cuotas. La cuota debe cubrir **un mes** (de un ingreso al siguiente):
 *
 *   cuota sugerida = consumo mensual × margen, hacia arriba (entero; con un decimal si es menor que 10 UD)
 *
 * Stocky **solo sugiere**: la cuota se cambia en SIFA. Nunca sugiere bajar la cuota de un producto que está en 0
 * (puede haber consumido poco justo por estar agotado) ni la de uno sin consumo registrado: esos quedan «por revisar».
 */

/** Días de un mes promedio: así seis meses dan el mismo promedio que imprime el reporte de consumos. */
export const DIAS_MES_PROMEDIO = 30.4;
/** Con menos días de consumo que estos (unos 3 meses) la sugerencia es poco confiable. */
export const DIAS_MINIMOS_CONSUMO = 85;
const CARGAS = 4;

export const MARGENES_CUOTA = [1, 1.35, 1.5] as const;
/**
 * Margen por defecto (decisión del 30-nov-2026). El pedido se hace al menos 9 días antes del ingreso y la cuota debe
 * durar hasta el siguiente (28 o 35 días): 37 a 44 días. 1,35 meses son 41 días: cubre los ciclos de 4 semanas.
 */
export const MARGEN_CUOTA_INICIAL = 1.35;
/** Diferencia mínima (en %) entre la cuota y la sugerida para proponer un cambio. */
export const UMBRALES_CUOTA = [10, 20, 50] as const;

const redondear = (n: number) => Math.round(n * 1e6) / 1e6;
const dia = (f: FechaISO) => Date.parse(`${f}T00:00:00Z`) / 86_400_000;
const inicio = (c: ConsumoImportado): FechaISO => c.desde ?? `${c.periodo.slice(0, 7)}-01`;

export interface ConsumoMensual {
  /** Unidades base en un mes promedio. */
  mensual: number;
  /** Días calendario que abarcan las cargas usadas. */
  dias: number;
}

/** Promedio del consumo de las últimas 4 cargas, llevado a un mes. `null` sin cargas. */
export function consumoMensual(consumos: readonly ConsumoImportado[]): ConsumoMensual | null {
  const cargas = [...consumos].sort((a, b) => a.periodo.localeCompare(b.periodo)).slice(-CARGAS);
  const validas = cargas.filter((c) => Number.isFinite(c.cantidad) && inicio(c) <= c.periodo);
  if (validas.length === 0) return null;
  const porDia = validas.reduce((s, c) => s + Math.max(0, c.cantidad) / (dia(c.periodo) - dia(inicio(c)) + 1), 0) / validas.length;
  const primero = validas.reduce((m, c) => (inicio(c) < m ? inicio(c) : m), inicio(validas[0]!));
  return { mensual: redondear(porDia * DIAS_MES_PROMEDIO), dias: dia(validas.at(-1)!.periodo) - dia(primero) + 1 };
}

/** Redondea hacia arriba en la UD del producto: entero, o un decimal si es menor que 10. Devuelve unidades base. */
export function redondearCuota(base: number, ud: string, tabla: TablaUD = TABLA_UD_INICIAL): number {
  const enUD = deUnidadesBase(base, ud, tabla);
  if (enUD <= 0) return 0;
  const redondeada = enUD < 10 ? Math.ceil(enUD * 10 - 1e-6) / 10 : Math.ceil(enUD - 1e-6);
  return aUnidadesBase(redondeada, ud, tabla);
}

export type GrupoCuota = 'corta' | 'sinCuota' | 'excesiva' | 'revisar';

export const ETIQUETA_GRUPO: Record<GrupoCuota, string> = {
  corta: 'Cuota corta',
  sinCuota: 'Sin cuota y se consume',
  excesiva: 'Cuota excesiva',
  revisar: 'Por revisar',
};

export const ORDEN_GRUPOS: readonly GrupoCuota[] = ['corta', 'sinCuota', 'excesiva', 'revisar'];

export interface ProductoCuota {
  codigo: string;
  descripcion: string;
  ud: string;
  /** Unidades base. */
  cuota?: number;
  existencia?: number;
}

export interface SugerenciaCuota {
  codigo: string;
  descripcion: string;
  ud: string;
  grupo: GrupoCuota;
  /** Unidades base; 0 = sin cuota. */
  cuota: number;
  /** Unidades base; `null` sin consumo registrado. */
  mensual: number | null;
  /** Unidades base; `null` cuando no se sugiere un valor («por revisar»). */
  sugerida: number | null;
  /** Está en 0: su consumo puede estar subestimado. */
  enCero: boolean;
  /** Por qué queda «por revisar». */
  motivo?: 'sinConsumo' | 'enCero';
}

export interface ResultadoCuotas {
  sugerencias: SugerenciaCuota[];
  /** Productos cuya cuota está dentro de la diferencia tolerada. */
  bien: number;
  /** Días que abarca el consumo más largo usado (0 sin datos). */
  diasDeConsumo: number;
}

export interface ParametrosCuota {
  margen: number;
  /** Porcentaje (20 = 20 %). */
  umbral: number;
}

/** Ordena cada grupo con lo más desajustado primero; los sin cuota y por revisar, por código. */
function comparar(a: SugerenciaCuota, b: SugerenciaCuota): number {
  const grupo = ORDEN_GRUPOS.indexOf(a.grupo) - ORDEN_GRUPOS.indexOf(b.grupo);
  if (grupo !== 0) return grupo;
  if (a.grupo === 'corta') return b.sugerida! / b.cuota - a.sugerida! / a.cuota || a.codigo.localeCompare(b.codigo);
  if (a.grupo === 'excesiva') return b.cuota / b.sugerida! - a.cuota / a.sugerida! || a.codigo.localeCompare(b.codigo);
  return a.codigo.localeCompare(b.codigo);
}

export function sugerirCuotas(
  productos: readonly ProductoCuota[],
  consumos: ReadonlyMap<string, readonly ConsumoImportado[]>,
  p: ParametrosCuota,
  tabla: TablaUD = TABLA_UD_INICIAL,
): ResultadoCuotas {
  const r: ResultadoCuotas = { sugerencias: [], bien: 0, diasDeConsumo: 0 };
  for (const x of productos) {
    const dato = consumoMensual(consumos.get(x.codigo) ?? []);
    if (dato) r.diasDeConsumo = Math.max(r.diasDeConsumo, dato.dias);
    const cuota = x.cuota !== undefined && x.cuota > 0 ? x.cuota : 0;
    const enCero = x.existencia !== undefined && x.existencia <= 0;
    const base = { codigo: x.codigo, descripcion: x.descripcion, ud: x.ud, cuota, mensual: dato?.mensual ?? null, enCero };

    if (!dato || dato.mensual <= 0) {
      // Sin consumo no hay con qué proponer: solo importa si tiene una cuota asignada.
      if (cuota > 0) r.sugerencias.push({ ...base, grupo: 'revisar', sugerida: null, motivo: 'sinConsumo' });
      continue;
    }
    const sugerida = redondearCuota(dato.mensual * p.margen, x.ud, tabla);
    if (cuota === 0) {
      r.sugerencias.push({ ...base, grupo: 'sinCuota', sugerida });
      continue;
    }
    const cambio = ((sugerida - cuota) / cuota) * 100;
    if (cambio > p.umbral) r.sugerencias.push({ ...base, grupo: 'corta', sugerida });
    else if (cambio < -p.umbral) {
      r.sugerencias.push(enCero ? { ...base, grupo: 'revisar', sugerida: null, motivo: 'enCero' } : { ...base, grupo: 'excesiva', sugerida });
    } else r.bien++;
  }
  r.sugerencias.sort(comparar);
  return r;
}

/** Cambio en % respecto de la cuota actual; `null` si no hay cuota o no hay sugerencia. */
export function cambioPorcentual(s: Pick<SugerenciaCuota, 'cuota' | 'sugerida'>): number | null {
  return s.cuota > 0 && s.sugerida !== null ? Math.round(((s.sugerida - s.cuota) / s.cuota) * 100) : null;
}

export function notaCuota(s: Pick<SugerenciaCuota, 'motivo' | 'enCero' | 'grupo'>): string {
  if (s.motivo === 'sinConsumo') return s.enCero ? 'Sin consumo y en 0: puede estar agotado' : 'Sin consumo registrado';
  if (s.motivo === 'enCero') return 'En 0: no conviene bajarla sin revisar';
  return s.enCero ? 'En 0: el consumo real puede ser mayor' : '';
}
