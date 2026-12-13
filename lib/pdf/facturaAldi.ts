import { normalizarCodigo } from '@/lib/domain/codigos';
import type { LineaFactura } from '@/lib/domain/facturaAldi';
import type { FechaISO } from '@/lib/domain/types';
import { ErrorReporte } from './tipos';

/**
 * Lector de la **factura de despacho del ALDI** (2026-12-13): lo que el ALDI sí envía de un pedido («Pedido ordinario»,
 * psicotrópicos, etc.). Un mismo PDF trae varias facturas (una por bodega). Cada producto trae cuota mensual, lo
 * solicitado, lo despachado, precio y condición de despacho, y debajo sus lotes con cantidad y vencimiento. Las
 * cantidades están en la UD del producto. Un despacho en cero lleva la condición `6-0` (cero abastecimiento) u otra.
 */
export interface FacturaLeida {
  /** Números de factura que trae el archivo (`27-7903984`). */
  facturas: string[];
  /** Tipo impreso en el título: `ORDINARIO`, `PSICOTROPICOS`… */
  tipo: string | null;
  /** Mes de proceso (`DICIEMBRE 2026`). */
  mes: string | null;
  fecha: FechaISO | null;
  lineas: LineaFactura[];
  /** Líneas que parecían de producto y no pude leer (se avisa). */
  ilegibles: string[];
}

const CODIGO = String.raw`(\d-\d{2}-\d{2}-\d{4}|\d{3}-\d{2}-\d{4})`;
const NUM = String.raw`[\d,]*\.\d{3}`;
// Código, UD, descripción recortada y, al final: [cuota] solicitada despachada precio valor [condición]. El sistema
// imprime asteriscos cuando una cifra no cabe en su columna.
const FILA = new RegExp(String.raw`^${CODIGO}\s+(\S+)\s+(.+?)\s+(?:(?:${NUM}|\*+)\s+)?(${NUM})\s+(${NUM})\s+[\d,]*\.\d{2}\s+(?:\*+|[\d,]*\.\d{2})(?:\s+(\S+))?$`);
const INICIO_FILA = new RegExp(String.raw`^${CODIGO}\s`);
const LOTE = new RegExp(String.raw`^(\S+)\s+(${NUM})\s+(\d{2})/(\d{2})/(\d{4})$`);
const numero = (t: string) => Number.parseFloat(t.replaceAll(',', ''));

const sinAcentos = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();

export function esFacturaAldi(lineas: readonly string[]): boolean {
  const t = sinAcentos(lineas.join('\n'));
  return /FACTURA NO/.test(t) && t.includes('DESPACHADA') && t.includes('FEC. VENCE');
}

export function parsearFacturaAldi(lineas: readonly string[]): FacturaLeida {
  if (!esFacturaAldi(lineas)) throw new ErrorReporte('Este PDF no es una factura de despacho del ALDI.');
  const facturas = new Set<string>();
  const ilegibles: string[] = [];
  const porCodigo = new Map<string, LineaFactura>();
  let tipo: string | null = null;
  let mes: string | null = null;
  let fecha: FechaISO | null = null;
  let actual: LineaFactura | null = null;
  for (const bruta of lineas) {
    const l = bruta.trim();
    for (const m of l.matchAll(/FACTURA NO\.?\s*:\s*(\d+-\d+)/gi)) facturas.add(m[1]!);
    if (!tipo) tipo = /PEDIDO\s+([A-ZÁÉÍÓÚ]+(?:\s+Y\s+[A-ZÁÉÍÓÚ]+)?)/i.exec(l)?.[1]?.toUpperCase() ?? null;
    if (!mes) mes = /MES PROCESO:\s*([A-ZÁÉÍÓÚ]+\s+\d{4})/i.exec(l)?.[1]?.toUpperCase() ?? null;
    if (!fecha) {
      const f = /(?:^|\s)(\d{2})\/(\d{2})\/(\d{4})$/.exec(l);
      // La fecha del pedido va sola o junto al título; los vencimientos de los lotes llevan cantidad delante.
      if (f && !LOTE.test(l) && /^(?:PEDIDO\s+\S+\s+)?\d{2}\/\d{2}\/\d{4}$/.test(l)) fecha = `${f[3]}-${f[2]}-${f[1]}`;
    }
    const fila = FILA.exec(l);
    if (fila) {
      const codigo = normalizarCodigo(fila[1]!);
      const solicitada = numero(fila[4]!);
      const despachada = numero(fila[5]!);
      const previa = porCodigo.get(codigo);
      if (previa) {
        previa.solicitada += solicitada;
        previa.despachada += despachada;
        actual = previa;
      } else {
        actual = { codigo, ud: fila[2]!, descripcion: fila[3]!.trim(), solicitada, despachada, condicion: fila[6] ?? '', lotes: [] };
        porCodigo.set(codigo, actual);
      }
      continue;
    }
    if (INICIO_FILA.test(l)) {
      ilegibles.push(l);
      actual = null;
      continue;
    }
    const lote = LOTE.exec(l);
    if (lote && actual) actual.lotes.push({ lote: lote[1]!, cantidad: numero(lote[2]!), vence: `${lote[5]}-${lote[4]}-${lote[3]}` });
  }
  if (porCodigo.size === 0) throw new ErrorReporte('No encontré productos en la factura del ALDI. Verifica que sea el PDF completo.');
  return { facturas: [...facturas], tipo, mes, fecha, lineas: [...porCodigo.values()], ilegibles };
}
