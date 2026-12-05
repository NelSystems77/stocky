import { cambioPorcentual, ETIQUETA_CONFIANZA, ETIQUETA_GRUPO, notaCuota, type SugerenciaCuota } from '@/lib/domain/cuotas';
import { formatearNumero } from '@/lib/domain/formato';
import type { FechaISO } from '@/lib/domain/types';
import { deUnidadesBase } from '@/lib/domain/unidades';
import type { Emisor } from './construir';
import type { DatosReporte } from './tipos';

export interface MetaCuotas {
  dias: number;
  margen: number;
  pendientes: number;
  umbral: number;
  /** Mes (`YYYY-MM`) que se quiere cubrir. */
  mes: string;
  mesesDeConsumo: number;
}

/** Cuotas sugeridas para PDF y Excel (cantidades en la UD del producto). */
export function reporteCuotas(lista: readonly SugerenciaCuota[], m: MetaCuotas, e: Emisor, hoy: FechaISO): DatosReporte {
  const enUD = (base: number | null, ud: string) => (base === null ? '—' : formatearNumero(deUnidadesBase(base, ud)));
  return {
    titulo: 'Cuotas sugeridas',
    usuario: e.usuario,
    unidad: e.unidad,
    generadoEn: e.generadoEn,
    detalle: [
      `Para ${m.mes} · cubre ${m.dias} días · margen × ${formatearNumero(m.margen)} · en 0 suma ${formatearNumero(m.pendientes)} mes(es) de recetas pendientes`,
      `Historia usada: hasta ${m.mesesDeConsumo} meses · se marca el cambio desde ${m.umbral} % de diferencia con SIFA`,
    ],
    columnas: ['Código', 'Descripción', 'UD', 'Cuota SIFA', 'Consumo esperado al mes', 'Cuota sugerida', 'Cambio', 'Grupo', 'Confianza', 'Por qué'],
    filas: lista.map((s) => {
      const cambio = cambioPorcentual(s);
      return [
        s.codigo,
        s.descripcion,
        s.ud,
        enUD(s.cuota, s.ud),
        enUD(s.mensual, s.ud),
        enUD(s.sugerida, s.ud),
        cambio === null ? '—' : `${cambio > 0 ? '+' : ''}${cambio} %`,
        ETIQUETA_GRUPO[s.grupo],
        s.confianza ? ETIQUETA_CONFIANZA[s.confianza].replace('Confianza ', '') : '—',
        notaCuota(s),
      ];
    }),
    columnasNumericas: [3, 4, 5, 6],
    resumen: [`Productos en la lista: ${lista.length}`, 'Es una sugerencia para revisar: Stocky no cambia ninguna cuota.'],
    nombreArchivo: `cuotas_sugeridas_${hoy.replaceAll('-', '')}`,
  };
}
