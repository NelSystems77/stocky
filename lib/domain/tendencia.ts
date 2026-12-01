import { DIAS_MES_PROMEDIO } from './cuotas';
import type { ConsumoImportado } from './riesgo';
import type { FechaISO } from './types';
import { deUnidadesBase, TABLA_UD_INICIAL, type TablaUD } from './unidades';

/**
 * Tendencia de consumo: el período **más reciente** contra el **promedio de todos los anteriores** (decisión del
 * 1-dic-2026), siempre llevado a un mes para comparar períodos de distinta duración. Pensada para un reporte de consumos
 * por mes; solo informa, no cambia ningún cálculo.
 */

/** Un período más corto que esto varía demasiado para comparar. */
export const DIAS_MINIMOS_PERIODO = 14;
export const UMBRALES_TENDENCIA = [20, 50] as const;
export const UMBRAL_TENDENCIA_INICIAL = 20;

const dia = (f: FechaISO) => Date.parse(`${f}T00:00:00Z`) / 86_400_000;
const fechaDe = (d: number): FechaISO => new Date(d * 86_400_000).toISOString().slice(0, 10);
const inicio = (c: ConsumoImportado): FechaISO => c.desde ?? `${c.periodo.slice(0, 7)}-01`;
const redondear = (n: number) => Math.round(n * 1e6) / 1e6;

/** Un tramo de tiempo usado en la comparación, sin días repetidos con ningún otro. */
export interface Tramo {
  /** Primer y último día que cubre. */
  desde: FechaISO;
  hasta: FechaISO;
  /** Días calendario que cuentan (menos que `desde`–`hasta` si es el resto de un reporte más largo). */
  dias: number;
  /** `true` si es lo que queda de un reporte largo al quitarle los períodos más cortos que contiene. */
  resto: boolean;
  /** Consumo de cada producto en el tramo, en unidades base. */
  consumo: Map<string, number>;
}

export interface PeriodoDescartado {
  desde: FechaISO;
  hasta: FechaISO;
  motivo: 'corto' | 'traslapado' | 'repetido';
}

export interface Tramos {
  /** Del más antiguo al más reciente. */
  tramos: Tramo[];
  descartados: PeriodoDescartado[];
}

/**
 * Convierte las cargas en tramos que no se pisan. Se toman primero los períodos cortos (los mensuales); de un reporte
 * largo que los contiene se usa **lo que sobra** (su consumo menos el de los contenidos). Así el de 6 meses sigue
 * sirviendo de base aunque se suban meses incluidos en él. Los que se cruzan a medias no se pueden separar y se descartan.
 */
export function armarTramos(consumos: ReadonlyMap<string, readonly ConsumoImportado[]>): Tramos {
  const periodos = new Map<string, { desde: number; hasta: number; consumo: Map<string, number> }>();
  for (const [codigo, lista] of consumos) {
    for (const c of lista) {
      const desde = dia(inicio(c));
      const hasta = dia(c.periodo);
      if (!Number.isFinite(c.cantidad) || !(desde <= hasta)) continue;
      const clave = `${desde}_${hasta}`;
      let p = periodos.get(clave);
      if (!p) periodos.set(clave, (p = { desde, hasta, consumo: new Map() }));
      // Dos reportes del mismo período (de distinto tipo) no se suman: se queda el mayor.
      p.consumo.set(codigo, Math.max(p.consumo.get(codigo) ?? 0, c.cantidad));
    }
  }

  const ordenados = [...periodos.values()].sort((a, b) => a.hasta - a.desde - (b.hasta - b.desde) || b.hasta - a.hasta);
  const elegidos: { dias: Set<number>; resto: boolean; consumo: Map<string, number> }[] = [];
  const descartados: PeriodoDescartado[] = [];
  for (const p of ordenados) {
    const descartar = (motivo: PeriodoDescartado['motivo']) => descartados.push({ desde: fechaDe(p.desde), hasta: fechaDe(p.hasta), motivo });
    if (p.hasta - p.desde + 1 < DIAS_MINIMOS_PERIODO) {
      descartar('corto');
      continue;
    }
    const cruzados = elegidos.filter((e) => [...e.dias].some((d) => d >= p.desde && d <= p.hasta));
    if (cruzados.some((e) => [...e.dias].some((d) => d < p.desde || d > p.hasta))) {
      descartar('traslapado');
      continue;
    }
    const libres = new Set<number>();
    for (let d = p.desde; d <= p.hasta; d++) if (!cruzados.some((e) => e.dias.has(d))) libres.add(d);
    if (libres.size < DIAS_MINIMOS_PERIODO) {
      descartar(libres.size === 0 ? 'repetido' : 'traslapado');
      continue;
    }
    const consumo = new Map<string, number>();
    for (const codigo of new Set([...p.consumo.keys(), ...cruzados.flatMap((e) => [...e.consumo.keys()])])) {
      const yaContado = cruzados.reduce((s, e) => s + (e.consumo.get(codigo) ?? 0), 0);
      consumo.set(codigo, redondear(Math.max(0, (p.consumo.get(codigo) ?? 0) - yaContado)));
    }
    elegidos.push({ dias: libres, resto: cruzados.length > 0, consumo });
  }

  const tramos = elegidos
    .map((e) => ({ desde: fechaDe(Math.min(...e.dias)), hasta: fechaDe(Math.max(...e.dias)), dias: e.dias.size, resto: e.resto, consumo: e.consumo }))
    .sort((a, b) => a.hasta.localeCompare(b.hasta) || a.desde.localeCompare(b.desde));
  return { tramos, descartados: descartados.sort((a, b) => a.desde.localeCompare(b.desde)) };
}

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

export interface ResultadoTendencia extends Tramos {
  /** Vacío si no hay al menos dos tramos. */
  filas: FilaTendencia[];
}

function comparar(a: FilaTendencia, b: FilaTendencia): number {
  const grupo = ORDEN_TENDENCIA.indexOf(a.grupo) - ORDEN_TENDENCIA.indexOf(b.grupo);
  if (grupo !== 0) return grupo;
  if (a.grupo === 'sube') return b.cambio! - a.cambio! || a.codigo.localeCompare(b.codigo);
  if (a.grupo === 'baja') return a.cambio! - b.cambio! || a.codigo.localeCompare(b.codigo);
  return a.codigo.localeCompare(b.codigo);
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
  if (!reciente || anteriores.length === 0) return { ...armados, filas: [] };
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
  return { ...armados, filas: filas.sort(comparar) };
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
