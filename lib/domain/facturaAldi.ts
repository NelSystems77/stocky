import { compararCodigos } from './codigos';
import type { FechaISO } from './types';

/** Facturas de despacho del ALDI (2026-12-13): lo que sí se envió de un pedido. Ver `lib/pdf/facturaAldi.ts`. */
export interface LoteFactura {
  lote: string;
  cantidad: number;
  vence: FechaISO;
}

export interface LineaFactura {
  /** Código canónico `XXX-XX-XXXX`. */
  codigo: string;
  ud: string;
  /** La factura la imprime recortada (≈ 30 letras). */
  descripcion: string;
  solicitada: number;
  despachada: number;
  /** Condición de despacho (`2`, `6-0`…); vacía si no trae. */
  condicion: string;
  lotes: LoteFactura[];
}

/** Lo que significa cada condición, tal como viene en la leyenda al pie de la factura. */
export const CONDICIONES_DESPACHO: Record<string, string> = {
  '1': 'Cantidad ajustada por poca existencia en el almacén',
  '2': 'Cantidad ajustada por concepto de empaque del fabricante',
  '3': 'Producto con distribución equitativa',
  '4': 'Artículo restringido',
  '5': 'No despachado por estar excluido de existencia',
  '6-0': 'Cero abastecimiento',
  '6-1': 'Cero en control de calidad',
  '6-2': 'Hay existencia no disponible',
  '6-3': 'Producto disponible con menos de 90 días para su vencimiento',
  '7': 'Cantidad ajustada por concepto de presupuesto de despacho',
  '8': 'No se despacha por tener más de 3 meses en inventario local',
  '9': 'No corresponde a esta bodega',
  '10': 'Despachado en tarima completa',
};


const redondear = (n: number) => Math.round(n * 1e6) / 1e6;

/** Lo que significa una condición de despacho; «6-0» → «Cero abastecimiento». Vacío si no se conoce. */
export function textoCondicion(condicion: string): string {
  return CONDICIONES_DESPACHO[condicion] ?? '';
}

/** Une las líneas de varios archivos por código (el mismo producto en dos facturas suma sus cantidades). */
export function unirLineasFactura(...grupos: readonly (readonly LineaFactura[])[]): LineaFactura[] {
  const porCodigo = new Map<string, LineaFactura>();
  for (const l of grupos.flat()) {
    const previa = porCodigo.get(l.codigo);
    if (!previa) {
      porCodigo.set(l.codigo, { ...l, lotes: [...l.lotes] });
      continue;
    }
    previa.solicitada = redondear(previa.solicitada + l.solicitada);
    previa.despachada = redondear(previa.despachada + l.despachada);
    previa.condicion ||= l.condicion;
    previa.lotes.push(...l.lotes);
  }
  return [...porCodigo.values()].sort((a, b) => compararCodigos(a.codigo, b.codigo));
}

export interface ResumenFactura {
  /** Productos que traía la factura (lo pedido). */
  pedidos: number;
  /** Productos que llegaron con cantidad. */
  recibidos: number;
  /** Productos que ingresaron en 0 (despachada = 0). */
  enCero: LineaFactura[];
}

/** Totales del memorando: pedidos = recibidos + en cero. */
export function resumirFactura(lineas: readonly LineaFactura[]): ResumenFactura {
  const enCero = lineas.filter((l) => l.despachada <= 0);
  return { pedidos: lineas.length, recibidos: lineas.length - enCero.length, enCero };
}

export interface RevisionLotes {
  /** Llegó cantidad pero la factura no trae lotes. */
  sinLotes: LineaFactura[];
  /** Los lotes no suman lo despachado. */
  noSuman: LineaFactura[];
}

/** Revisa que cada producto con cantidad traiga lotes que sumen lo despachado. */
export function revisarLotes(lineas: readonly LineaFactura[]): RevisionLotes {
  const conCantidad = lineas.filter((l) => l.despachada > 0);
  return {
    sinLotes: conCantidad.filter((l) => l.lotes.length === 0),
    noSuman: conCantidad.filter((l) => l.lotes.length > 0 && Math.abs(l.lotes.reduce((s, x) => s + x.cantidad, 0) - l.despachada) > 0.0005),
  };
}

/** El vencimiento más próximo de lo que ingresó, o `null` sin lotes. */
export function vencimientoMasProximo(l: LineaFactura): FechaISO | null {
  return l.lotes.length === 0 ? null : l.lotes.map((x) => x.vence).sort()[0]!;
}
