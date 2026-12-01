import type { ConsumoImportado } from './riesgo';
import type { FechaISO } from './types';

/**
 * Convierte las cargas de consumo, que pueden traslaparse, en tramos de tiempo donde **cada día cuenta una sola vez**.
 * Es la base del consumo promedio y de la tendencia.
 */

/** Días de un mes promedio: así seis meses dan el mismo promedio que imprime el reporte de consumos. */
export const DIAS_MES_PROMEDIO = 30.4;
/** Un período más corto que esto varía demasiado para compararlo en la tendencia. */
export const DIAS_MINIMOS_PERIODO = 14;

/** Días contados desde 1970: permiten operar con conjuntos de fechas. */
export const diaDe = (f: FechaISO) => Date.parse(`${f}T00:00:00Z`) / 86_400_000;
export const fechaDeDia = (d: number): FechaISO => new Date(d * 86_400_000).toISOString().slice(0, 10);
/** Sin «desde» (reporte «Productos en despacho»): el día 1 del mes de `periodo`. */
export const inicioConsumo = (c: Pick<ConsumoImportado, 'desde' | 'periodo'>): FechaISO => c.desde ?? `${c.periodo.slice(0, 7)}-01`;
const redondear = (n: number) => Math.round(n * 1e6) / 1e6;

/** Un tramo de tiempo, sin días repetidos con ningún otro. */
export interface Tramo {
  /** Primer y último día que cubre. */
  desde: FechaISO;
  hasta: FechaISO;
  /** Días calendario que cuentan (menos que `desde`–`hasta` si es el resto de un reporte más largo). */
  dias: number;
  /** Esos días (ver `diaDe`). */
  fechas: readonly number[];
  /** `true` si es lo que queda de un reporte largo al quitarle los períodos que ya estaban contados. */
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
  /** Del más antiguo al más reciente (por su último día). */
  tramos: Tramo[];
  descartados: PeriodoDescartado[];
}

export interface OpcionesTramos {
  /** Períodos (o restos) con menos días que estos no se usan. */
  minDias?: number;
  /**
   * Qué hacer con un período que se cruza a medias con otro (no se puede separar con exactitud): `false` lo descarta;
   * `true` usa sus días libres, suponiendo que su consumo se repartió parejo.
   */
  repartirCruzados?: boolean;
}

/**
 * Se toman primero los períodos cortos (los mensuales); de un reporte largo que los contiene se usa **lo que sobra**
 * (su consumo menos el de los contenidos, nunca negativo). Así el de 6 meses sigue sirviendo de base aunque se suban
 * meses incluidos en él.
 */
export function armarTramos(consumos: ReadonlyMap<string, readonly ConsumoImportado[]>, opciones: OpcionesTramos = {}): Tramos {
  const { minDias = DIAS_MINIMOS_PERIODO, repartirCruzados = false } = opciones;
  const periodos = new Map<string, { desde: number; hasta: number; consumo: Map<string, number> }>();
  for (const [codigo, lista] of consumos) {
    for (const c of lista) {
      const desde = diaDe(inicioConsumo(c));
      const hasta = diaDe(c.periodo);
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
    const largo = p.hasta - p.desde + 1;
    const descartar = (motivo: PeriodoDescartado['motivo']) => descartados.push({ desde: fechaDeDia(p.desde), hasta: fechaDeDia(p.hasta), motivo });
    if (largo < minDias) {
      descartar('corto');
      continue;
    }
    const tocados = elegidos.filter((e) => [...e.dias].some((d) => d >= p.desde && d <= p.hasta));
    const cruzado = tocados.some((e) => [...e.dias].some((d) => d < p.desde || d > p.hasta));
    if (cruzado && !repartirCruzados) {
      descartar('traslapado');
      continue;
    }
    const libres = new Set<number>();
    for (let d = p.desde; d <= p.hasta; d++) if (!tocados.some((e) => e.dias.has(d))) libres.add(d);
    if (libres.size === 0 || libres.size < minDias) {
      descartar(libres.size === 0 ? 'repetido' : 'traslapado');
      continue;
    }
    const consumo = new Map<string, number>();
    for (const codigo of new Set([...p.consumo.keys(), ...tocados.flatMap((e) => [...e.consumo.keys()])])) {
      const propio = p.consumo.get(codigo) ?? 0;
      const queda = cruzado ? (propio * libres.size) / largo : propio - tocados.reduce((s, e) => s + (e.consumo.get(codigo) ?? 0), 0);
      consumo.set(codigo, redondear(Math.max(0, queda)));
    }
    elegidos.push({ dias: libres, resto: tocados.length > 0, consumo });
  }

  const tramos = elegidos
    .map((e) => {
      const fechas = [...e.dias].sort((a, b) => a - b);
      return { desde: fechaDeDia(fechas[0]!), hasta: fechaDeDia(fechas.at(-1)!), dias: fechas.length, fechas, resto: e.resto, consumo: e.consumo };
    })
    .sort((a, b) => a.hasta.localeCompare(b.hasta) || a.desde.localeCompare(b.desde));
  return { tramos, descartados: descartados.sort((a, b) => a.desde.localeCompare(b.desde)) };
}
