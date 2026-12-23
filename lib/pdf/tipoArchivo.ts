import { esReporteConsumos } from './consumos';
import { esReporteProductosConsumo } from './consumosProductos';
import { esReporteExistenciasLote } from './existenciasLote';
import { esReporteLotes } from './lotes';
import { detectarTipoReporte } from './parser';
import type { TipoReporte } from './tipos';

/** Los reportes de SIFA que Stocky sabe leer. */
export type TipoArchivo = TipoReporte | 'lotesVencimientos' | 'consumosBodega' | 'existenciasPorLote';

export const TIPOS_ARCHIVO: readonly TipoArchivo[] = ['existenciasDespacho', 'consumosBodega', 'existenciasPorLote', 'lotesVencimientos', 'productosEnDespacho'];

export const ETIQUETA_ARCHIVO: Record<TipoArchivo, string> = {
  existenciasDespacho: 'Existencias',
  consumosBodega: 'Consumos',
  existenciasPorLote: 'Existencias por lote',
  lotesVencimientos: 'Vencimientos por lote',
  productosEnDespacho: 'Productos en despacho',
};

/**
 * El reporte de existencias de la propia unidad. SIFA lo llama «existencias de despacho», pero en el almacén «despacho»
 * es la farmacia 772: por eso se nombra por la unidad («Existencias 771»).
 */
export function nombreExistencias(unidad: string | null | undefined): string {
  return unidad ? `Existencias ${unidad}` : 'Existencias';
}

/** Nombre de un reporte tal como lo ve la persona de `unidad`. */
export function etiquetaArchivo(tipo: TipoArchivo, unidad: string | null | undefined): string {
  return tipo === 'existenciasDespacho' ? nombreExistencias(unidad) : ETIQUETA_ARCHIVO[tipo];
}

/** Lo que la persona elige en Importar: un tipo concreto o que Stocky lo detecte por el encabezado del PDF. */
export type EleccionArchivo = TipoArchivo | 'auto';

/** Tipo de reporte según el encabezado del PDF; `null` si no se reconoce. */
export function detectarTipoArchivo(lineas: readonly string[]): TipoArchivo | null {
  if (esReporteLotes(lineas)) return 'lotesVencimientos';
  if (esReporteExistenciasLote(lineas)) return 'existenciasPorLote';
  if (esReporteConsumos(lineas) || esReporteProductosConsumo(lineas)) return 'consumosBodega';
  return detectarTipoReporte(lineas.join('\n'));
}

export type ResolucionArchivo = { ok: true; tipo: TipoArchivo } | { ok: false; error: string };

/**
 * Decide con qué lector se procesa el archivo. En automático manda lo detectado; si la persona eligió un tipo, el PDF
 * tiene que ser de ese tipo (así no se guarda un reporte como si fuera otro). Un PDF no reconocido nunca pasa.
 */
export function resolverTipoArchivo(eleccion: EleccionArchivo, detectado: TipoArchivo | null, unidad: string | null = null): ResolucionArchivo {
  if (detectado === null) {
    return {
      ok: false,
      error: `No reconozco este reporte. Sube el PDF de ${nombreExistencias(unidad).toLowerCase()}, de consumos (de bodega o productos por consumo), de existencias por lote, de vencimientos por lote o de productos en despacho.`,
    };
  }
  if (eleccion !== 'auto' && eleccion !== detectado) {
    return {
      ok: false,
      error: `Elegiste «${etiquetaArchivo(eleccion, unidad)}», pero este PDF es de «${etiquetaArchivo(detectado, unidad)}». No se guardó nada: elige el tipo correcto o déjalo en «Detectar solo».`,
    };
  }
  return { ok: true, tipo: detectado };
}
