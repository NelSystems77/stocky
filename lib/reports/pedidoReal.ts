import { cajasAprox, type Empaques } from '@/lib/domain/empaques';
import { formatearNumero } from '@/lib/domain/formato';
import { ETIQUETA_ESTADO, type Comparacion } from '@/lib/domain/pedidoReal';
import type { FechaISO } from '@/lib/domain/types';
import { aUnidadesBase } from '@/lib/domain/unidades';
import type { Emisor } from './construir';
import type { DatosReporte } from './tipos';

/** Comparación del pedido enviado (o solo la lista para valorar un extra pedido), para PDF y Excel. */
export function reportePedidoReal(
  filas: readonly Comparacion[],
  m: { titulo: string; periodo: string; fechaReporteSifa: FechaISO | null; hoy: FechaISO; empaques: Empaques; siguiente?: FechaISO },
  e: Emisor,
): DatosReporte {
  // Lo urgente se ve en gris sin sacarlo del orden de SIFA.
  const urgentes = filas.flatMap((f, i) => (f.antesDelIngreso && f.faltaReal > 0 ? [i] : []));
  return {
    titulo: m.titulo,
    usuario: e.usuario,
    unidad: e.unidad,
    generadoEn: e.generadoEn,
    detalle: [`Pedido al ALDI de ${m.periodo}`, `Propuesta de Stocky con las existencias de SIFA${m.fechaReporteSifa ? ` del ${m.fechaReporteSifa}` : ''}`, 'Es lo pedido, no lo que el ALDI despachará', ...(m.siguiente ? [`«Faltará» = consumo hasta el pedido siguiente (${m.siguiente}) − existencia − en camino − pedido`] : [])],
    columnas: ['Código', 'Descripción', 'UD', 'Estado', 'Meses que alcanza', 'Proponía', 'Se pidió', 'Faltará', 'Cajas aprox.'],
    filas: filas.map((f) => [
      f.codigo,
      f.descripcion,
      f.ud,
      ETIQUETA_ESTADO[f.estado],
      f.abasto === null ? '—' : formatearNumero(f.abasto),
      f.propuesto,
      f.pedido,
      f.faltaReal,
      cajasAprox(aUnidadesBase(f.faltaReal, f.ud), m.empaques.get(f.codigo)),
    ]),
    columnasNumericas: [4, 5, 6, 7, 8],
    ...(urgentes.length > 0 ? { filasResaltadas: urgentes, columnasNegrita: [7] } : {}),
    resumen: [`Productos en la lista: ${filas.length}`, ...(urgentes.length > 0 ? [`En gris (${urgentes.length}): se acaban antes de que llegue este pedido.`] : []), 'Stocky solo avisa: tú decides si va en un extra pedido.'],
    nombreArchivo: `pedido_enviado_${m.periodo}_${m.hoy.replaceAll('-', '')}`,
  };
}
