import { compararCodigos } from '@/lib/domain/codigos';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { cajasAprox, type Empaques } from '@/lib/domain/empaques';
import { formatearNumero } from '@/lib/domain/formato';
import { etiquetaPeriodo, resumenPedidoAldi, textoFaltaAntes, type CriterioAldi, type LineaAldi, type OmitidoAldi } from '@/lib/domain/pedidoAldi';
import type { FechaISO } from '@/lib/domain/types';
import { aUnidadesBase, deUnidadesBase } from '@/lib/domain/unidades';
import type { Emisor } from './construir';
import type { DatosReporte } from './tipos';

const NOTA: Record<CriterioAldi, string> = {
  consumo: '',
  cobertura: '',
  desabasto: 'Desabasto: según su cuota',
  limitadaPorCuota: 'Limitada por la cuota',
  sinConsumo: 'Sin consumo: hasta la cuota',
  sinCuota: 'Sin cuota en SIFA',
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
  /** `2` = método del libro; sin dato, un pedido guardado con el método anterior. */
  metodo?: number | undefined;
  /** Solo en pedidos por cobertura (método 3). */
  cobertura?: { diasHastaIngreso: number; colchon: number; doble?: boolean | undefined; diasEntrega?: number | undefined; diasCiclo?: number | undefined } | undefined;
  /** Cambia el título y el nombre del archivo. */
  tipo?: 'aldi' | 'compras' | undefined;
  /** Códigos que no llegan al ingreso y no van en el pedido (cubiertos por su cuota o puestos en 0). */
  urgentesFuera?: readonly string[];
}

/**
 * Pedido al ALDI para PDF y Excel. Cuota, existencia, consumo y objetivo van en la UD del producto (sin repetir la sigla:
 * tiene su columna); «A pedir» es un entero en esa UD. Es una propuesta: el trámite se hace en SIFA/SAP.
 */
export function reportePedidoAldi(
  lineas: readonly LineaAldi[],
  m: MetaPedidoAldi,
  e: Emisor,
  extra: { empaques?: Empaques; cubiertos?: readonly OmitidoAldi[] } = {},
): DatosReporte {
  const r = resumenPedidoAldi(lineas);
  const enUD = (base: number, ud: string) => formatearNumero(deUnidadesBase(base, ud));
  const cajas = (cantidad: number, ud: string, codigo: string) => cajasAprox(aUnidadesBase(cantidad, ud), extra.empaques?.get(codigo));
  const deLinea = (l: LineaAldi) => [
    l.codigo,
    l.descripcion,
    l.ud,
    l.criterio === 'sinCuota' ? '—' : enUD(l.cuota, l.ud),
    enUD(l.existencia, l.ud),
    l.consumo === null || l.consumo === undefined ? '—' : enUD(l.consumo, l.ud),
    m.metodo === 2 && l.consumo && (l.criterio === 'consumo' || l.criterio === 'sinCuota') ? enUD(l.existencia - l.consumo, l.ud) : '—',
    enUD(l.objetivo, l.ud),
    l.cantidad,
    cajas(l.cantidad, l.ud, l.codigo),
    [
      l.antesDelIngreso ? `URGENTE. ${textoFaltaAntes(l.antesDelIngreso)}` : '',
      l.criterio ? NOTA[l.criterio] : '',
      l.enCamino ? `En camino: ${enUD(l.enCamino, l.ud)}` : '',
      l.factorPropio ? `Factor propio × ${formatearNumero(l.factorPropio)}` : '',
      l.sobreCuota ? 'Pasa la cuota' : '',
      l.pasaCuota ? 'En 0: se pide 1 aunque pase la cuota' : '',
    ]
      .filter(Boolean)
      .join(' · '),
  ];
  // Como en el libro: lo que no hay que pedir también sale, con 0 o en negativo.
  const deCubierto = (o: OmitidoAldi) => [
    o.codigo,
    o.descripcion,
    o.ud,
    o.cuota ? enUD(o.cuota, o.ud) : '—',
    o.existencia === undefined ? '—' : enUD(o.existencia, o.ud),
    o.consumo ? enUD(o.consumo, o.ud) : '—',
    o.consumo && o.existencia !== undefined ? enUD(o.existencia - o.consumo, o.ud) : '—',
    o.objetivo === undefined ? '—' : enUD(o.objetivo, o.ud),
    o.aPedir ?? 0,
    cajas(o.aPedir ?? 0, o.ud, o.codigo),
    'No hay que pedir',
  ];
  const todas = [
    ...lineas.map((l) => ({ fila: deLinea(l), revisar: l.criterio === 'agotadoSinConsumo' })),
    ...(extra.cubiertos ?? []).map((o) => ({ fila: deCubierto(o), revisar: false })),
  ].sort((a, b) => compararCodigos(String(a.fila[0]), String(b.fila[0])));
  return {
    titulo: m.tipo === 'compras' ? 'Pedido de Compras y Tránsito' : 'Pedido al ALDI',
    usuario: e.usuario,
    unidad: e.unidad,
    generadoEn: e.generadoEn,
    detalle: [
      m.metodo === 3 && m.cobertura
        ? `Pedido del ${fechaLarga(m.fecha)} · ${m.cobertura.doble ? 'PEDIDO DOBLE · ' : ''}cobertura de ${m.cobertura.diasHastaIngreso} días ${m.cobertura.diasEntrega ? `(llega en ${m.cobertura.diasEntrega} días y cubre ${m.cobertura.diasCiclo ?? 30} días más)` : `hasta el ingreso ${m.cobertura.doble ? 'de dos meses adelante' : 'del mes siguiente'}`} + colchón de ${m.cobertura.colchon} días`
        : `Pedido del ${fechaLarga(m.fecha)} · ${etiquetaPeriodo(m.dias)} · factor ${formatearNumero(m.factor)}`,
      m.fechaReporteSifa ? `Existencias según el reporte de SIFA del ${fechaLarga(m.fechaReporteSifa)}` : 'Existencias según el último reporte de SIFA',
      ...(m.metodo === 3
        ? [
            'A pedir = consumo diario × (días hasta el ingreso + colchón) − existencia − en camino, en la UD entera (sin redondear a empaque)',
            'Consumo diario: promedio mensual de los últimos 3 meses ÷ 30. La cuota no es tope',
            'Desabasto: la cuota hace de consumo mensual, con la misma fórmula',
            ...(m.cobertura?.doble ? ['Pedido doble: lo pedido queda casi dos meses en el almacén; revisa los productos de vida corta'] : []),
          ]
        : m.metodo === 2
        ? [
            'A pedir = consumo del período × factor − (existencia − consumo del período) − en camino, hacia arriba a la UD entera',
            'Consumo mensual: promedio de los últimos 3 meses cargados. La cuota no es tope',
            'Desabasto: cuota × factor − existencia − en camino',
          ]
        : ['Calculado con el método anterior (la cuota como tope)']),
    ],
    columnas: ['Código', 'Descripción', 'UD', 'Cuota', 'Existencia', 'Consumo del período', 'Proyección', 'Objetivo', 'A pedir', 'Cajas aprox.', 'Nota'],
    filas: todas.map((t) => t.fila),
    columnasNumericas: [3, 4, 5, 6, 7, 8, 9],
    // En gris y con código, cantidad y nota en negrita: las que hay que revisar antes de tramitar.
    filasResaltadas: todas.flatMap((t, i) => (t.revisar ? [i] : [])),
    columnasNegrita: [0, 8, 10],
    resumen: [
      `Productos a pedir: ${r.productos}`,
      ...(r.antesDelIngreso > 0 ? [`URGENTE: ${r.antesDelIngreso} no llegan al próximo ingreso. Esta compra no llega a tiempo: gestiona un pedido extraordinario o un traslado`] : []),
      ...(m.urgentesFuera && m.urgentesFuera.length > 0 ? [`Tampoco llegan al ingreso y NO van en este pedido: ${m.urgentesFuera.join(', ')}`] : []),
      ...(r.desabasto > 0 ? [`En desabasto: ${r.desabasto} (según su cuota)`] : []),
      ...(r.sobreCuota > 0 ? [`Pasan la cuota: ${r.sobreCuota} (revisa si su cuota está actualizada)`] : []),
      ...(r.sinCuota > 0 ? [`Sin cuota en SIFA: ${r.sinCuota}`] : []),
      ...(r.porRevisar > 0 ? [`Para revisar: ${r.porRevisar} en 0 y sin consumo (filas en gris; se propone hasta la cuota)`] : []),
      ...(r.enCamino > 0 ? [`Con producto en camino descontado: ${r.enCamino}`] : []),
      ...(r.factorPropio > 0 ? [`Con factor propio: ${r.factorPropio}`] : []),
      ...(r.ajustadas > 0 ? [`Cantidades ajustadas a mano: ${r.ajustadas}`] : []),
      ...(extra.cubiertos && extra.cubiertos.length > 0 ? [`No hay que pedir (en 0 o negativo): ${extra.cubiertos.length}`] : []),
      'Es una propuesta: el pedido se tramita en SIFA/SAP.',
    ],
    nombreArchivo: `pedido_${m.tipo === 'compras' ? 'compras' : 'aldi'}_${m.fecha.replaceAll('-', '')}`,
  };
}
