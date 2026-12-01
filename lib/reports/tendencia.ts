import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { formatearNumero } from '@/lib/domain/formato';
import { enUDAlMes, ETIQUETA_TENDENCIA, notaTendencia, textoCambio, type FilaBase, type FilaTendencia, type Tramo } from '@/lib/domain/tendencia';
import type { FechaISO } from '@/lib/domain/types';
import type { Emisor } from './construir';
import type { DatosReporte } from './tipos';

const corta = (f: FechaISO) => format(parseISO(f), 'd MMM yyyy', { locale: es });

/** `1 nov 2026 al 30 nov 2026`; el resto de un reporte largo dice cuántos días cuenta. */
export function textoTramo(t: Pick<Tramo, 'desde' | 'hasta' | 'dias' | 'resto'>): string {
  return `${corta(t.desde)} al ${corta(t.hasta)}${t.resto ? ` (${t.dias} días, sin los meses ya contados)` : ''}`;
}

export interface MetaTendencia {
  umbral: number;
  /** Del más antiguo al más reciente (al menos dos). */
  tramos: readonly Tramo[];
}

/** Tendencia de consumo para PDF y Excel (cantidades al mes, en la UD del producto). */
export function reporteTendencia(lista: readonly FilaTendencia[], m: MetaTendencia, e: Emisor, hoy: FechaISO): DatosReporte {
  const alMes = (base: number, ud: string) => formatearNumero(enUDAlMes(base, ud));
  const reciente = m.tramos.at(-1);
  const anteriores = m.tramos.slice(0, -1);
  return {
    titulo: 'Tendencia de consumo',
    usuario: e.usuario,
    unidad: e.unidad,
    generadoEn: e.generadoEn,
    detalle: [
      ...(reciente ? [`Reciente: ${textoTramo(reciente)}`] : []),
      `Antes (promedio): ${anteriores.map(textoTramo).join(' · ')}`,
      `Cantidades por mes · sube o baja desde ${m.umbral} % de diferencia`,
    ],
    columnas: ['Código', 'Descripción', 'UD', 'Antes al mes', 'Reciente al mes', 'Cambio', 'Tendencia', 'Nota'],
    filas: lista.map((f) => [
      f.codigo,
      f.descripcion,
      f.ud,
      alMes(f.antes, f.ud),
      alMes(f.reciente, f.ud),
      textoCambio(f.cambio),
      ETIQUETA_TENDENCIA[f.grupo],
      notaTendencia(f),
    ]),
    columnasNumericas: [3, 4, 5],
    resumen: [`Productos en la lista: ${lista.length}`],
    nombreArchivo: `tendencia_consumo_${hoy.replaceAll('-', '')}`,
  };
}

/** Línea base (un solo período): consumo medio mensual de cada producto, contra el que se comparará el próximo. */
export function reporteLineaBase(lista: readonly FilaBase[], tramo: Tramo, e: Emisor, hoy: FechaISO): DatosReporte {
  return {
    titulo: 'Consumo medio mensual (línea base)',
    usuario: e.usuario,
    unidad: e.unidad,
    generadoEn: e.generadoEn,
    detalle: [`Período: ${textoTramo(tramo)}`, 'Cantidades por mes. La tendencia se verá al cargar el consumo de un mes nuevo.'],
    columnas: ['Código', 'Descripción', 'UD', 'Consumo al mes', 'Nota'],
    filas: lista.map((f) => [f.codigo, f.descripcion, f.ud, formatearNumero(enUDAlMes(f.mensual, f.ud)), notaTendencia(f)]),
    columnasNumericas: [3],
    resumen: [`Productos en la lista: ${lista.length}`],
    nombreArchivo: `consumo_mensual_${hoy.replaceAll('-', '')}`,
  };
}
