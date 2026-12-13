import { compararCodigos } from '@/lib/domain/codigos';
import { textoCondicion, type ResumenFactura } from '@/lib/domain/facturaAldi';
import { formatearNumero } from '@/lib/domain/formato';
import type { FechaISO } from '@/lib/domain/types';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import type { Emisor } from './construir';
import type { DatosReporte } from './tipos';

export interface MetaMemorando {
  /** Números de factura leídos. */
  facturas: readonly string[];
  tipo: string | null;
  mes: string | null;
  /** Fecha de la factura. */
  fecha: FechaISO | null;
  /** Día en que se genera el memorando. */
  hoy: FechaISO;
}

const fechaLarga = (f: FechaISO) => format(parseISO(f), "d 'de' MMMM yyyy", { locale: es });

/**
 * Memorando de lo detectado al recibir un pedido del ALDI: cuántos productos se pidieron, cuántos se recibieron y cuántos
 * ingresaron en 0, y el detalle **solo** de los que ingresaron en 0. `descripciones` trae el nombre completo del producto
 * (la factura lo imprime recortado).
 */
export function reporteMemorandoAldi(resumen: ResumenFactura, descripciones: ReadonlyMap<string, string>, m: MetaMemorando, e: Emisor): DatosReporte {
  const enCero = [...resumen.enCero].sort((a, b) => compararCodigos(a.codigo, b.codigo));
  const pedido = [m.tipo ? `Pedido ${m.tipo.toLowerCase()}` : 'Pedido al ALDI', m.mes?.toLowerCase()].filter(Boolean).join(' · ');
  return {
    titulo: 'Memorando por inconsistencias en el pedido',
    usuario: e.usuario,
    unidad: e.unidad,
    generadoEn: e.generadoEn,
    detalle: [
      pedido,
      ...(m.facturas.length > 0 ? [`Facturas del ALDI: ${m.facturas.join(', ')}`] : []),
      ...(m.fecha ? [`Fecha de las facturas: ${fechaLarga(m.fecha)}`] : []),
      'Productos que ingresaron en 0',
    ],
    columnas: ['Código', 'Descripción', 'UD', 'Solicitada', 'Despachada', 'Observación'],
    filas: enCero.map((l) => [l.codigo, descripciones.get(l.codigo) ?? l.descripcion, l.ud, formatearNumero(l.solicitada), formatearNumero(l.despachada), [l.condicion, textoCondicion(l.condicion)].filter(Boolean).join(' · ') || 'Despachado en cero']),
    columnasNumericas: [3, 4],
    resumen: [
      `Productos pedidos: ${resumen.pedidos}`,
      `Productos recibidos: ${resumen.recibidos}`,
      `Productos que ingresaron en 0: ${enCero.length}`,
      ...(enCero.length === 0 ? ['Todos los productos pedidos ingresaron con cantidad.'] : []),
      'Memorando elaborado por Stocky con las facturas del ALDI; verifícalo contra el reporte de SIFA.',
    ],
    nombreArchivo: `memorando_pedido_${m.hoy.replaceAll('-', '')}`,
  };
}
