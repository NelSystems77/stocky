import { sumarDias, diaSemana } from './calendario';
import { compararCodigos, normalizarCodigo } from './codigos';
import type { FechaISO } from './types';
import { aUnidadesBase, deUnidadesBase } from './unidades';

/**
 * Pedido semanal de la farmacia 772 al 771 (decisión del 5-dic-2026). Se pide el **miércoles** y ese mismo día, a más
 * tardar a las 9 p. m., queda ordenado y aplicado; los dos grupos se alternan, así que cada uno se pide **cada dos semanas** y lo pedido debe alcanzar
 * **15 días** (hasta que llega el siguiente de ese grupo):
 *
 *   a pedir = consumo diario × (15 días + colchón) − existencia − en camino, hacia arriba a la UD entera
 *
 * El colchón es de **0 (sin colchón), 1, 2 o 3 días** (desde 2026-12-13; antes se multiplicaba por un factor). A diferencia del 771 no se
 * resta un período de consumo previo a la llegada: aquí llega el mismo día y sumarlo pediría de más (vencimientos). La
 * cuota no es tope. Stocky propone; la persona agrega, quita y cambia lo que quiera.
 */

export const GRUPOS_772 = ['solidos', 'liquidos', 'otros'] as const;
export type Grupo772 = (typeof GRUPOS_772)[number];

export const ETIQUETA_GRUPO_772: Record<Grupo772, string> = {
  solidos: 'Comprimidos y cremas',
  liquidos: 'Líquidos e inyectables',
  otros: 'Otros (suministros)',
};

export const DIAS_COBERTURA_772 = 15;
/** Días de más sobre los 15 que se piden. */
export const COLCHONES_772 = [0, 1, 2, 3] as const;
export const COLCHON_772 = 1;
const DIAS_MES = 30.4;
/** Miércoles de referencia: ese día se pidieron líquidos. */
const ANCLA_LIQUIDOS: FechaISO = '2026-12-09';

const sinAcentos = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();

/**
 * Grupo propuesto por la UD y la descripción. Gotas, inhaladores y supositorios van con los líquidos aunque vengan en
 * cientos. Lo que no es medicamento (códigos que no empiezan con 1) queda en «otros». La persona lo corrige.
 */
export function grupoPorDefecto(codigo: string, ud: string, descripcion: string): Grupo772 {
  if (!normalizarCodigo(codigo).startsWith('1')) return 'otros';
  const d = sinAcentos(descripcion);
  if (/SUPOSITORIO|INHAL|AEROSOL|\bGOTAS?\b|GOTERO|OFTALMIC|\bOTIC|ENEMA|NEBULI/.test(d)) return 'liquidos';
  const u = ud.trim().toUpperCase();
  if (u === 'CN' || u === 'TR') return 'solidos';
  if (u === 'TU' || u === 'TB') return 'solidos';
  if (['FC', 'FA', 'AM', 'SO', 'DO', 'LA', 'LT', 'EV'].includes(u)) return /\bCREMA|UNGUENTO|POMADA/.test(d) ? 'solidos' : 'liquidos';
  return /TABLETA|CAPSULA|COMPRIMIDO|\bCREMA|UNGUENTO|POMADA|\bGEL\b|PARCHE|OVULO/.test(d) ? 'solidos' : 'liquidos';
}

export type Grupos772 = ReadonlyMap<string, Grupo772>;

export function grupoDe(p: { codigo: string; ud: string; descripcion: string }, cambiados: Grupos772): Grupo772 {
  return cambiados.get(p.codigo) ?? grupoPorDefecto(p.codigo, p.ud, p.descripcion);
}

export function normalizarGrupos772(valor: unknown): Map<string, Grupo772> {
  const mapa = new Map<string, Grupo772>();
  if (typeof valor !== 'object' || valor === null) return mapa;
  for (const [codigo, dato] of Object.entries(valor as Record<string, unknown>)) {
    const g = GRUPOS_772.find((x) => x === dato);
    if (g) mapa.set(codigo, g);
  }
  return mapa;
}

/** El miércoles de hoy o el siguiente. Si es feriado la persona adelanta o atrasa la fecha. */
export function proximoMiercoles(hoy: FechaISO): FechaISO {
  return sumarDias(hoy, (3 - diaSemana(hoy) + 7) % 7);
}

/** Qué grupo toca en la semana (de lunes a domingo) de `fecha`. Alternan sin saltarse por los feriados. */
export function grupoDeSemana(fecha: FechaISO): 'solidos' | 'liquidos' {
  const lunes = (f: FechaISO) => sumarDias(f, -((diaSemana(f) + 6) % 7));
  const semanas = Math.round((Date.parse(`${lunes(fecha)}T00:00:00Z`) - Date.parse(`${lunes(ANCLA_LIQUIDOS)}T00:00:00Z`)) / (7 * 86_400_000));
  return semanas % 2 === 0 ? 'liquidos' : 'solidos';
}

export interface Producto772 {
  codigo: string;
  descripcion: string;
  ud: string;
  /** Unidades base. */
  cuota?: number | undefined;
  existencia?: number | undefined;
  /** Unidades base en un mes; `null` sin consumo cargado. */
  consumoMensual?: number | null;
  enCamino?: number | undefined;
}

export interface Lote772 {
  codigo: string;
  /** `YYYY-MM-DD`. */
  vence: FechaISO;
  /** Unidades base. */
  cantidad: number;
}

/**
 * Unidades base que vencerían sin gastarse con el consumo actual, gastando primero lo que antes vence.
 * `0` sin consumo conocido: no se puede saber.
 */
export function sobraPorVencer(lotes: readonly Lote772[], consumoMensual: number | null | undefined, hoy: FechaISO): number {
  if (!consumoMensual || consumoMensual <= 0) return 0;
  const diario = consumoMensual / DIAS_MES;
  let gastado = 0;
  let sobra = 0;
  for (const l of [...lotes].sort((a, b) => a.vence.localeCompare(b.vence))) {
    const dias = Math.max(0, (Date.parse(`${l.vence}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 86_400_000);
    const alcanza = Math.max(0, diario * dias - gastado);
    const usa = Math.min(l.cantidad, alcanza);
    gastado += usa;
    sobra += l.cantidad - usa;
  }
  return Math.round(sobra * 1e6) / 1e6;
}

export interface Linea772 {
  codigo: string;
  descripcion: string;
  ud: string;
  /** Unidades base. */
  cuota: number;
  existencia: number;
  /** Consumo de la cobertura (unidades base); `null` sin consumo. */
  consumo: number | null;
  /** Propuesto en la UD (0 si la persona la agregó y no hacía falta). */
  calculada: number;
  /** Lo que se pide, en la UD. */
  cantidad: number;
  /** Días que alcanza lo que hay; `null` sin consumo. */
  alcanza: number | null;
  /** En 0 o sin consumo: revisar. */
  revisar?: boolean;
  /** Agregada a mano. */
  manual?: boolean;
}

/** La línea de un producto, aunque no haga falta pedirlo (para agregarlo a mano). `colchon`: días sobre los 15. */
export function lineaDe(x: Producto772, colchon: number): Linea772 {
  const cuota = x.cuota !== undefined && x.cuota > 0 ? x.cuota : 0;
  const existencia = x.existencia ?? 0;
  const mensual = x.consumoMensual ?? null;
  const consumo = mensual === null ? null : Math.round(((mensual * DIAS_COBERTURA_772) / DIAS_MES) * 1e6) / 1e6;
  let falta = 0;
  let revisar = false;
  if (consumo !== null && consumo > 0) falta = (consumo * (DIAS_COBERTURA_772 + colchon)) / DIAS_COBERTURA_772 - existencia - (x.enCamino ?? 0);
  else if (cuota > 0 && existencia <= 0) {
    falta = cuota - (x.enCamino ?? 0);
    revisar = true;
  }
  const calculada = falta > 1e-6 ? Math.ceil(deUnidadesBase(falta, x.ud) - 1e-6) : 0;
  return {
    codigo: x.codigo,
    descripcion: x.descripcion,
    ud: x.ud,
    cuota,
    existencia,
    consumo,
    calculada,
    cantidad: calculada,
    alcanza: mensual && mensual > 0 ? Math.floor(existencia / (mensual / DIAS_MES)) : null,
    ...(revisar && calculada > 0 ? { revisar } : {}),
  };
}

/** La propuesta de un grupo: solo lo que hay que pedir, en el orden de SIFA. */
export function proponer772(productos: readonly Producto772[], colchon: number): Linea772[] {
  return productos
    .filter((x) => x.existencia !== undefined)
    .map((x) => lineaDe(x, colchon))
    .filter((l) => l.calculada > 0)
    .sort((a, b) => compararCodigos(a.codigo, b.codigo));
}

/**
 * La propuesta con los cambios de la persona: cantidades escritas (0 saca la línea), líneas quitadas y agregadas
 * (de cualquier grupo).
 */
export function armarPedido772(
  propuesta: readonly Linea772[],
  cambios: { cantidades: Readonly<Record<string, string>>; quitadas: ReadonlySet<string>; agregadas: readonly Linea772[] },
): Linea772[] {
  const ya = new Set(propuesta.map((l) => l.codigo));
  const todas = [...cambios.agregadas.filter((l) => !ya.has(l.codigo)).map((l) => ({ ...l, manual: true })), ...propuesta];
  return todas.sort((a, b) => compararCodigos(a.codigo, b.codigo)).flatMap((l) => {
    if (cambios.quitadas.has(l.codigo)) return [];
    const escrito = cambios.cantidades[l.codigo]?.trim().replace(',', '.');
    const n = escrito === undefined || escrito === '' ? null : Number(escrito);
    return [{ ...l, cantidad: n !== null && Number.isFinite(n) && n >= 0 ? n : l.calculada }];
  });
}

/** Lo que de verdad va en el PDF: cantidades mayores que 0. */
export const paraEnviar = (lineas: readonly Linea772[]) => lineas.filter((l) => l.cantidad > 0);

export const enBase = (cantidad: number, ud: string) => aUnidadesBase(cantidad, ud);
