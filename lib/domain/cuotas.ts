import { diaDe, DIAS_MES_PROMEDIO, fechaDeDia, armarTramos } from './tramos';
import type { ConsumoImportado } from './riesgo';
import type { FechaISO } from './types';
import { aUnidadesBase, deUnidadesBase, TABLA_UD_INICIAL, type TablaUD } from './unidades';

/**
 * Cuotas sugeridas (decisión del 5-dic-2026): la cuota **que hace falta según el consumo** para cubrir el período que
 * elija la persona; puede ser muy distinta de la de SIFA o la del sistema donde se pide. Stocky solo sugiere.
 *
 *   cuota = consumo esperado del mes × (días del período ÷ 30) × margen
 *           + (si está en 0 o en desabasto) consumo esperado × meses de recetas pendientes
 *
 * El consumo esperado sale de la serie **mes a mes** y se afina según cuánta historia haya:
 * - menos de 3 meses: no se sugiere;
 * - siempre: se recortan los picos (tope: 1,5 veces la mediana) y no se usan los meses en desabasto;
 * - desde 6 meses: si los últimos 3 difieren 20 % o más de los 3 anteriores, manda lo reciente (tendencia);
 * - desde 12 meses: si el mismo mes de años anteriores se sale 20 % o más de su entorno, se ajusta (época del año);
 * - una **temporada** escrita por la persona reemplaza ese ajuste automático.
 */

export { DIAS_MES_PROMEDIO };

export const MESES_MINIMOS = 3;
const MESES_TENDENCIA = 6;
const MESES_ESTACION = 12;
const CAMBIO_NOTABLE = 0.2;
const TOPE_PICO = 1.5;
/** Un mes cuenta si al menos estos días tienen consumo cargado. */
const DIAS_MINIMOS_MES = 20;
/** Con un reporte más largo que esto, sus meses salen parejos: no sirven para ver la época del año. */
const DIAS_MAXIMOS_MENSUAL = 45;
/** Días de un mes en desabasto a partir de los cuales no se usa su consumo. */
const DIAS_DESABASTO_EXCLUYE = 10;

export const MARGENES_CUOTA = [1, 1.25, 1.35, 1.5] as const;
export const MARGEN_CUOTA_INICIAL = 1.35;
export const UMBRALES_CUOTA = [10, 20, 50] as const;
export const PENDIENTES_CUOTA = [0, 0.5, 1] as const;
export const PENDIENTES_INICIAL = 1;
export const PERIODOS_CUOTA = [
  { dias: 30, etiqueta: 'Mensual' },
  { dias: 15, etiqueta: 'Quincenal' },
  { dias: 7, etiqueta: 'Semanal' },
] as const;

/** Redondea hacia arriba en la UD del producto: entero, o un decimal si es menor que 10. Devuelve unidades base. */
export function redondearCuota(base: number, ud: string, tabla: TablaUD = TABLA_UD_INICIAL): number {
  const enUD = deUnidadesBase(base, ud, tabla);
  if (enUD <= 0) return 0;
  const redondeada = enUD < 10 ? Math.ceil(enUD * 10 - 1e-6) / 10 : Math.ceil(enUD - 1e-6);
  return aUnidadesBase(redondeada, ud, tabla);
}

const redondear = (n: number) => Math.round(n * 1e6) / 1e6;
const media = (v: readonly number[]) => v.reduce((s, x) => s + x, 0) / v.length;
const mediana = (v: readonly number[]) => {
  const o = [...v].sort((a, b) => a - b);
  return o.length % 2 ? o[(o.length - 1) / 2]! : (o[o.length / 2 - 1]! + o[o.length / 2]!) / 2;
};

// ───────── Serie mensual ─────────

export interface MesConsumo {
  /** `YYYY-MM`. */
  mes: string;
  /** Unidades base, llevadas a un mes de 30,4 días. */
  consumo: number;
  /** `true` si sale de reportes de un mes o menos (no del reparto de un reporte largo). */
  real: boolean;
}

/** Consumo mes a mes de cada producto, del más antiguo al más reciente, desde la primera vez que aparece. */
export function seriesMensuales(consumos: ReadonlyMap<string, readonly ConsumoImportado[]>): Map<string, MesConsumo[]> {
  const { tramos } = armarTramos(consumos, { minDias: 1, repartirCruzados: true });
  const meses = new Map<string, { dias: number; reales: number; consumo: Map<string, number>; inicio: Set<string> }>();
  for (const t of tramos) {
    const porMes = new Map<string, number>();
    for (const d of t.fechas) {
      const mes = fechaDeDia(d).slice(0, 7);
      porMes.set(mes, (porMes.get(mes) ?? 0) + 1);
    }
    for (const [mes, dias] of porMes) {
      let m = meses.get(mes);
      if (!m) meses.set(mes, (m = { dias: 0, reales: 0, consumo: new Map(), inicio: new Set() }));
      m.dias += dias;
      if (t.dias <= DIAS_MAXIMOS_MENSUAL) m.reales += dias;
      for (const [codigo, cantidad] of t.consumo) {
        m.consumo.set(codigo, (m.consumo.get(codigo) ?? 0) + (cantidad * dias) / t.dias);
        m.inicio.add(codigo);
      }
    }
  }
  const validos = [...meses].filter(([, m]) => m.dias >= DIAS_MINIMOS_MES).sort(([a], [b]) => a.localeCompare(b));
  const series = new Map<string, MesConsumo[]>();
  for (const codigo of consumos.keys()) {
    const desde = validos.findIndex(([, m]) => m.inicio.has(codigo));
    if (desde < 0) continue;
    series.set(
      codigo,
      validos.slice(desde).map(([mes, m]) => ({ mes, consumo: redondear(((m.consumo.get(codigo) ?? 0) / m.dias) * DIAS_MES_PROMEDIO), real: m.reales * 2 > m.dias })),
    );
  }
  return series;
}

export interface PeriodoDesabasto {
  codigo: string;
  desde: FechaISO;
  hasta: FechaISO | null;
}

/** Meses (`YYYY-MM`) de un producto que no sirven por haber estado en desabasto. */
export function mesesEnDesabasto(codigo: string, desabastos: readonly PeriodoDesabasto[], hoy: FechaISO): Set<string> {
  const dias = new Map<string, Set<number>>();
  for (const d of desabastos) {
    if (d.codigo !== codigo) continue;
    for (let dia = diaDe(d.desde); dia <= diaDe(d.hasta ?? hoy); dia++) {
      const mes = fechaDeDia(dia).slice(0, 7);
      if (!dias.has(mes)) dias.set(mes, new Set());
      dias.get(mes)!.add(dia);
    }
  }
  return new Set([...dias].filter(([, s]) => s.size >= DIAS_DESABASTO_EXCLUYE).map(([mes]) => mes));
}

// ───────── Temporadas ─────────

/** Época que la persona conoce (invierno y gripes, entrada a clases…): sube o baja el consumo esperado. */
export interface Temporada {
  id: string;
  nombre: string;
  /** 1 a 12. */
  meses: number[];
  /** Cambio en %: 30 = sube 30 %; −20 = baja 20 %. */
  porcentaje: number;
  /** Vacío = todos los productos. */
  codigos: string[];
}

export const NOMBRES_TEMPORADA = ['Invierno: alergias y gripes', 'Entrada a clases', 'Verano', 'Fin de año'] as const;

export function validarTemporada(t: Omit<Temporada, 'id'>): { ok: true; valor: Omit<Temporada, 'id'> } | { ok: false; error: string } {
  const nombre = t.nombre.trim().slice(0, 80);
  if (nombre === '') return { ok: false, error: 'Escribe el nombre de la temporada.' };
  const meses = [...new Set(t.meses)].filter((m) => Number.isInteger(m) && m >= 1 && m <= 12).sort((a, b) => a - b);
  if (meses.length === 0) return { ok: false, error: 'Elige al menos un mes.' };
  if (!Number.isFinite(t.porcentaje) || t.porcentaje === 0 || t.porcentaje < -90 || t.porcentaje > 300) return { ok: false, error: 'Escribe cuánto cambia el consumo, entre -90 y 300 % (no 0).' };
  return { ok: true, valor: { nombre, meses, porcentaje: t.porcentaje, codigos: [...new Set(t.codigos)] } };
}

export function normalizarTemporadas(valor: unknown): Temporada[] {
  if (!Array.isArray(valor)) return [];
  return (valor as unknown[]).flatMap((v) => {
    if (typeof v !== 'object' || v === null) return [];
    const t = v as Partial<Temporada>;
    if (typeof t.id !== 'string' || typeof t.nombre !== 'string' || !Array.isArray(t.meses) || typeof t.porcentaje !== 'number') return [];
    const r = validarTemporada({ nombre: t.nombre, meses: t.meses, porcentaje: t.porcentaje, codigos: Array.isArray(t.codigos) ? t.codigos.filter((c) => typeof c === 'string') : [] });
    return r.ok ? [{ id: t.id, ...r.valor }] : [];
  });
}

// ───────── Consumo esperado ─────────

export interface Esperado {
  /** Unidades base en un mes. */
  mensual: number;
  /** Meses usados. */
  meses: number;
  confianza: 'baja' | 'media' | 'alta';
  /** Por qué ese número. */
  razones: string[];
}

const pct = (r: number) => `${r > 1 ? '+' : ''}${Math.round((r - 1) * 100)} %`;

/** `objetivo` = mes (`YYYY-MM`) que se quiere cubrir. `null` con menos de 3 meses útiles. */
export function consumoEsperado(
  codigo: string,
  serie: readonly MesConsumo[],
  objetivo: string,
  { excluidos = new Set<string>(), temporadas = [] as readonly Temporada[] } = {},
): Esperado | null {
  const utiles = serie.filter((m) => !excluidos.has(m.mes));
  if (utiles.length < MESES_MINIMOS) return null;
  const razones: string[] = [];
  const med = mediana(utiles.map((m) => m.consumo));
  const suaves = utiles.map((m) => (med > 0 ? Math.min(m.consumo, med * TOPE_PICO) : m.consumo));
  const picos = utiles.filter((m, i) => suaves[i]! < m.consumo).length;
  if (picos > 0) razones.push(`${picos === 1 ? '1 pico suavizado' : `${picos} picos suavizados`}`);
  if (utiles.length < serie.length) razones.push(`Sin ${serie.length - utiles.length} mes(es) en desabasto`);

  let base = media(suaves.slice(-MESES_TENDENCIA));
  if (suaves.length >= MESES_TENDENCIA) {
    const reciente = media(suaves.slice(-3));
    const antes = media(suaves.slice(-6, -3));
    if (antes > 0 && Math.abs(reciente / antes - 1) >= CAMBIO_NOTABLE - 1e-9) {
      base = reciente;
      razones.push(`${reciente > antes ? 'Sube' : 'Baja'} ${pct(reciente / antes)} en los últimos 3 meses`);
    }
  }

  const mesObjetivo = Number(objetivo.slice(5, 7));
  const manual = temporadas.filter((t) => t.meses.includes(mesObjetivo) && (t.codigos.length === 0 || t.codigos.includes(codigo)));
  let factor = 1;
  if (manual.length > 0) {
    for (const t of manual) {
      factor *= 1 + t.porcentaje / 100;
      razones.push(`Temporada «${t.nombre}» ${pct(1 + t.porcentaje / 100)}`);
    }
  } else {
    const reales = utiles.filter((m) => m.real);
    if (reales.length >= MESES_ESTACION) {
      const indices = reales.flatMap((m) => {
        if (m.mes.slice(5, 7) !== objetivo.slice(5, 7) || m.mes >= objetivo) return [];
        const i = reales.indexOf(m);
        const desde = Math.max(0, Math.min(i - 6, reales.length - MESES_ESTACION));
        const entorno = media(reales.slice(desde, desde + MESES_ESTACION).map((x) => x.consumo));
        return entorno > 0 ? [m.consumo / entorno] : [];
      });
      const indice = indices.length > 0 ? media(indices) : 1;
      if (Math.abs(indice - 1) >= CAMBIO_NOTABLE) {
        factor = Math.min(1.8, Math.max(0.5, indice));
        razones.push(`Época del año ${pct(factor)}`);
      }
    }
  }

  const reales = utiles.filter((m) => m.real).length;
  return {
    mensual: redondear(base * factor),
    meses: utiles.length,
    confianza: reales >= MESES_ESTACION ? 'alta' : reales >= MESES_TENDENCIA ? 'media' : 'baja',
    razones,
  };
}

// ───────── Sugerencias ─────────

export type GrupoCuota = 'corta' | 'sinCuota' | 'excesiva' | 'igual' | 'revisar';

export const ETIQUETA_GRUPO: Record<GrupoCuota, string> = {
  corta: 'Sube la cuota',
  sinCuota: 'Sin cuota y se consume',
  excesiva: 'Baja la cuota',
  igual: 'Parecida a SIFA',
  revisar: 'Por revisar',
};

export const ORDEN_GRUPOS: readonly GrupoCuota[] = ['corta', 'sinCuota', 'excesiva', 'igual', 'revisar'];

export interface ProductoCuota {
  codigo: string;
  descripcion: string;
  ud: string;
  /** Unidades base: la de SIFA, como referencia. */
  cuota?: number;
  existencia?: number;
  /** Marcado en desabasto hoy. */
  desabasto?: boolean;
}

export interface SugerenciaCuota {
  codigo: string;
  descripcion: string;
  ud: string;
  grupo: GrupoCuota;
  /** Unidades base; 0 = sin cuota. */
  cuota: number;
  /** Consumo esperado del mes (unidades base); `null` si no se pudo calcular. */
  mensual: number | null;
  /** Unidades base; `null` cuando no se sugiere un valor («por revisar»). */
  sugerida: number | null;
  /** Parte de la sugerida que es por recetas pendientes. */
  pendientes: number;
  enCero: boolean;
  confianza?: Esperado['confianza'];
  razones: string[];
  motivo?: 'sinConsumo' | 'pocosDatos' | 'enCero';
}

export interface ResultadoCuotas {
  sugerencias: SugerenciaCuota[];
  /** Meses de la serie más larga. */
  mesesDeConsumo: number;
  /** De esos, cuántos salen de reportes de un mes (los demás, de repartir un reporte largo). */
  mesesReales: number;
}

export interface ParametrosCuota {
  /** Días que debe cubrir la cuota. */
  dias: number;
  margen: number;
  /** Meses de recetas pendientes que se suman a lo que está en 0. */
  pendientes: number;
  /** Porcentaje de diferencia con SIFA a partir del cual se propone el cambio. */
  umbral: number;
  /** Mes (`YYYY-MM`) que se quiere cubrir. */
  mes: string;
  hoy: FechaISO;
}

function comparar(a: SugerenciaCuota, b: SugerenciaCuota): number {
  return ORDEN_GRUPOS.indexOf(a.grupo) - ORDEN_GRUPOS.indexOf(b.grupo) || a.codigo.localeCompare(b.codigo);
}

export function sugerirCuotas(
  productos: readonly ProductoCuota[],
  consumos: ReadonlyMap<string, readonly ConsumoImportado[]>,
  p: ParametrosCuota,
  extra: { desabastos?: readonly PeriodoDesabasto[]; temporadas?: readonly Temporada[] } = {},
  tabla: TablaUD = TABLA_UD_INICIAL,
): ResultadoCuotas {
  const r: ResultadoCuotas = { sugerencias: [], mesesDeConsumo: 0, mesesReales: 0 };
  const series = seriesMensuales(consumos);
  for (const x of productos) {
    const serie = series.get(x.codigo) ?? [];
    r.mesesDeConsumo = Math.max(r.mesesDeConsumo, serie.length);
    r.mesesReales = Math.max(r.mesesReales, serie.filter((m) => m.real).length);
    const cuota = x.cuota !== undefined && x.cuota > 0 ? x.cuota : 0;
    const enCero = x.existencia !== undefined && x.existencia <= 0;
    const base = { codigo: x.codigo, descripcion: x.descripcion, ud: x.ud, cuota, enCero, pendientes: 0 };
    const excluidos = mesesEnDesabasto(x.codigo, extra.desabastos ?? [], p.hoy);
    const e = consumoEsperado(x.codigo, serie, p.mes, { excluidos, temporadas: extra.temporadas ?? [] });

    if (!e || e.mensual <= 0) {
      // Sin consumo no hay con qué proponer: solo importa si se consume algo o tiene una cuota asignada.
      if (cuota > 0 || serie.some((m) => m.consumo > 0)) {
        r.sugerencias.push({ ...base, grupo: 'revisar', mensual: null, sugerida: null, razones: [], motivo: !e && serie.length > 0 ? 'pocosDatos' : 'sinConsumo' });
      }
      continue;
    }
    const pendientes = enCero || x.desabasto ? e.mensual * p.pendientes : 0;
    const sugerida = redondearCuota((e.mensual * p.dias * p.margen) / 30 + pendientes, x.ud, tabla);
    const fila = { ...base, mensual: e.mensual, pendientes: redondear(pendientes), confianza: e.confianza, razones: e.razones };
    const cambio = cuota > 0 ? ((sugerida - cuota) / cuota) * 100 : 0;
    if (cuota === 0) r.sugerencias.push({ ...fila, grupo: 'sinCuota', sugerida });
    else if (cambio > p.umbral) r.sugerencias.push({ ...fila, grupo: 'corta', sugerida });
    else if (cambio < -p.umbral) {
      // En 0 no se sugiere bajar: puede haber consumido poco justo por estar agotado.
      r.sugerencias.push(enCero ? { ...fila, grupo: 'revisar', sugerida: null, motivo: 'enCero' } : { ...fila, grupo: 'excesiva', sugerida });
    } else r.sugerencias.push({ ...fila, grupo: 'igual', sugerida });
  }
  r.sugerencias.sort(comparar);
  return r;
}

/** Cambio en % respecto de la cuota de SIFA; `null` si no hay cuota o no hay sugerencia. */
export function cambioPorcentual(s: Pick<SugerenciaCuota, 'cuota' | 'sugerida'>): number | null {
  return s.cuota > 0 && s.sugerida !== null ? Math.round(((s.sugerida - s.cuota) / s.cuota) * 100) : null;
}

export const ETIQUETA_CONFIANZA = { baja: 'Confianza baja', media: 'Confianza media', alta: 'Confianza alta' } as const;

export function notaCuota(s: Pick<SugerenciaCuota, 'motivo' | 'enCero' | 'razones'>): string {
  if (s.motivo === 'sinConsumo') return s.enCero ? 'Sin consumo y en 0: puede estar agotado' : 'Sin consumo registrado';
  if (s.motivo === 'pocosDatos') return `Menos de ${MESES_MINIMOS} meses útiles de consumo`;
  if (s.motivo === 'enCero') return 'En 0: no conviene bajarla sin revisar';
  return [...s.razones, s.enCero ? 'En 0: incluye recetas pendientes' : ''].filter(Boolean).join('. ');
}
