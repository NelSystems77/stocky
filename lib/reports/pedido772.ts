import { compararCodigos } from '@/lib/domain/codigos';
import { formatearNumero } from '@/lib/domain/formato';
import { ETIQUETA_GRUPO_772, type GrupoGuardado772 } from '@/lib/domain/pedido772';
import type { FechaISO } from '@/lib/domain/types';
import type { Emisor } from './construir';
import type { DatosReporte } from './tipos';

/** El pedido de la 772 para enviar al 771, en PDF y Excel. */
export function reportePedido772(
  lineas: readonly { codigo: string; descripcion: string; ud: string; cantidad: number }[],
  m: { fecha: FechaISO; grupo: GrupoGuardado772 },
  e: Emisor,
): DatosReporte {
  const ordenadas = [...lineas].sort((a, b) => compararCodigos(a.codigo, b.codigo));
  return {
    titulo: 'Pedido semanal al 771',
    usuario: e.usuario,
    unidad: e.unidad,
    generadoEn: e.generadoEn,
    detalle: [`Pedido del ${m.fecha} · ${ETIQUETA_GRUPO_772[m.grupo]}`],
    columnas: ['Código', 'Descripción', 'UD', 'Cantidad'],
    filas: ordenadas.map((l) => [l.codigo, l.descripcion, l.ud, formatearNumero(l.cantidad)]),
    columnasNumericas: [3],
    resumen: [`Líneas: ${ordenadas.length}`],
    nombreArchivo: `pedido_772_${m.fecha.replaceAll('-', '')}_${m.grupo}`,
  };
}
