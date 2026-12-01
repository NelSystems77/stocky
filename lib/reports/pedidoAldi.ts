import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { formatearNumero } from '@/lib/domain/formato';
import { etiquetaPeriodo, resumenPedidoAldi, textoFaltaAntes, type CriterioAldi, type LineaAldi } from '@/lib/domain/pedidoAldi';
import type { FechaISO } from '@/lib/domain/types';
import { deUnidadesBase } from '@/lib/domain/unidades';
import type { Emisor } from './construir';
import type { DatosReporte } from './tipos';

const NOTA: Record<CriterioAldi, string> = {
  consumo: '',
  limitadaPorCuota: 'Limitada por la cuota',
  sinConsumo: 'Sin consumo: hasta la cuota',
  sinCuota: 'Sin cuota en SIFA: según consumo',
  agotadoSinConsumo: 'REVISAR: en 0 y sin consumo',
};

const fechaLarga = (f: FechaISO) => format(parseISO(f), "d 'de' MMMM yyyy", { locale: es });

export interface MetaPedidoAldi {
  /** Día en que se hizo el pedido. */
  fecha: FechaISO;
  /** Fecha del reporte de SIFA del que salen las existencias. */
  fechaReporteSifa: FechaISO | null;
  factor: number;
  dias: number;
  /** Códigos que no llegan al ingreso y no van en el pedido (cubiertos por su cuota o puestos en 0). */
  urgentesFuera?: readonly string[];
}

/**
 * Pedido al ALDI para PDF y Excel. Cuota, existencia, consumo y objetivo van en la UD del producto (sin repetir la sigla:
 * tiene su columna); «A pedir» es un entero en esa UD. Es una propuesta: el trámite se hace en SIFA/SAP.
 */
export function reportePedidoAldi(lineas: readonly LineaAldi[], m: MetaPedidoAldi, e: Emisor): DatosReporte {
  const r = resumenPedidoAldi(lineas);
  const enUD = (base: number, ud: string) => formatearNumero(deUnidadesBase(base, ud));
  return {
    titulo: 'Pedido al ALDI',
    usuario: e.usuario,
    unidad: e.unidad,
    generadoEn: e.generadoEn,
    detalle: [
      `Pedido del ${fechaLarga(m.fecha)} · ${etiquetaPeriodo(m.dias)} · factor ${formatearNumero(m.factor)}`,
      m.fechaReporteSifa ? `Existencias según el reporte de SIFA del ${fechaLarga(m.fechaReporteSifa)}` : 'Existencias según el último reporte de SIFA',
      'A pedir = lo menor entre la cuota y (consumo del período × factor), menos la existencia, redondeado hacia arriba a la UD entera',
      'Productos sin cuota con consumo: consumo del período × factor, menos la existencia',
      'De lo que falta se descuenta lo que viene en camino (traslados de recepción por recibir)',
      'El redondeo no pasa la cuota; un producto en 0 al que no le quepa ni 1 pide 1',
    ],
    columnas: ['Código', 'Descripción', 'UD', 'Cuota', 'Existencia', 'Consumo del período', 'Objetivo', 'A pedir', 'Nota'],
    filas: lineas.map((l) => [
      l.codigo,
      l.descripcion,
      l.ud,
      l.criterio === 'sinCuota' ? '—' : enUD(l.cuota, l.ud),
      enUD(l.existencia, l.ud),
      l.consumo === null || l.consumo === undefined ? '—' : enUD(l.consumo, l.ud),
      enUD(l.objetivo, l.ud),
      l.cantidad,
      [
        l.antesDelIngreso ? `URGENTE. ${textoFaltaAntes(l.antesDelIngreso)}` : '',
        l.criterio ? NOTA[l.criterio] : '',
        l.enCamino ? `En camino: ${enUD(l.enCamino, l.ud)}` : '',
        l.factorPropio ? `Factor propio × ${formatearNumero(l.factorPropio)}` : '',
        l.pasaCuota ? 'En 0: se pide 1 aunque pase la cuota' : '',
      ]
        .filter(Boolean)
        .join(' · '),
    ]),
    columnasNumericas: [3, 4, 5, 6, 7],
    // En gris y con código, cantidad y nota en negrita: las que hay que revisar antes de tramitar.
    filasResaltadas: lineas.flatMap((l, i) => (l.criterio === 'agotadoSinConsumo' ? [i] : [])),
    columnasNegrita: [0, 7, 8],
    resumen: [
      `Productos a pedir: ${r.productos}`,
      ...(r.antesDelIngreso > 0 ? [`URGENTE: ${r.antesDelIngreso} no llegan al próximo ingreso. Esta compra no llega a tiempo: gestiona un pedido extraordinario o un traslado`] : []),
      ...(m.urgentesFuera && m.urgentesFuera.length > 0 ? [`Tampoco llegan al ingreso y NO van en este pedido: ${m.urgentesFuera.join(', ')}`] : []),
      ...(r.limitadasPorCuota > 0 ? [`Limitadas por la cuota: ${r.limitadasPorCuota} (el consumo pide más de lo permitido: revisa si su cuota está actualizada)`] : []),
      ...(r.sinConsumo > 0 ? [`Sin consumo cargado: ${r.sinConsumo} (se repuso hasta la cuota)`] : []),
      ...(r.sinCuota > 0 ? [`Sin cuota en SIFA: ${r.sinCuota} (se calcularon solo con el consumo: revísalos antes de tramitar)`] : []),
      ...(r.porRevisar > 0 ? [`Para revisar: ${r.porRevisar} en 0 y sin consumo (filas en gris; se propone hasta la cuota)`] : []),
      ...(r.enCamino > 0 ? [`Con producto en camino descontado: ${r.enCamino}`] : []),
      ...(r.factorPropio > 0 ? [`Con factor propio: ${r.factorPropio}`] : []),
      ...(r.ajustadas > 0 ? [`Cantidades ajustadas a mano: ${r.ajustadas}`] : []),
      'Es una propuesta: el pedido se tramita en SIFA/SAP.',
    ],
    nombreArchivo: `pedido_aldi_${m.fecha.replaceAll('-', '')}`,
  };
}
