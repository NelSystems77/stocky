import { cambioPorcentual, ETIQUETA_GRUPO, notaCuota, type SugerenciaCuota } from '@/lib/domain/cuotas';
import { formatearNumero } from '@/lib/domain/formato';
import type { FechaISO } from '@/lib/domain/types';
import { deUnidadesBase } from '@/lib/domain/unidades';
import type { Emisor } from './construir';
import type { DatosReporte } from './tipos';

export interface MetaCuotas {
  margen: number;
  umbral: number;
  diasDeConsumo: number;
}

/** Sugerencia de cuotas para PDF y Excel (cantidades en la UD del producto). La cuota se cambia en SIFA. */
export function reporteCuotas(lista: readonly SugerenciaCuota[], m: MetaCuotas, e: Emisor, hoy: FechaISO): DatosReporte {
  const enUD = (base: number | null, ud: string) => (base === null ? '—' : formatearNumero(deUnidadesBase(base, ud)));
  return {
    titulo: 'Sugerencia de ajuste de cuotas',
    usuario: e.usuario,
    unidad: e.unidad,
    generadoEn: e.generadoEn,
    detalle: [
      `Cuota sugerida = consumo de un mes × ${formatearNumero(m.margen)} · se propone cambiar desde ${m.umbral} % de diferencia`,
      `Consumos que abarcan ${m.diasDeConsumo} días`,
    ],
    columnas: ['Código', 'Descripción', 'UD', 'Cuota actual', 'Consumo mensual', 'Cuota sugerida', 'Cambio', 'Grupo', 'Nota'],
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
        notaCuota(s),
      ];
    }),
    columnasNumericas: [3, 4, 5, 6],
    resumen: [`Productos en la lista: ${lista.length}`, 'Es una sugerencia para revisar: la cuota se cambia en SIFA.'],
    nombreArchivo: `cuotas_sugeridas_${hoy.replaceAll('-', '')}`,
  };
}
