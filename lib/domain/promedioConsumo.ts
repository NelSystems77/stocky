import { esDiaLaborable } from './calendario';
import type { ConsumoImportado } from './riesgo';
import { armarTramos, DIAS_MES_PROMEDIO, fechaDeDia, inicioConsumo } from './tramos';
import type { FechaISO } from './types';

/**
 * Consumo promedio de cada producto (decisión del 1-dic-2026): el de los **últimos 6 meses** cargados, contando cada
 * día una sola vez y pesando todos los días igual. Con solo el reporte de 6 meses es su promedio; cada mes nuevo entra
 * y desplaza a lo más antiguo.
 */

/** Seis meses en días calendario. */
export const DIAS_VENTANA_CONSUMO = 183;

export interface PromedioConsumo {
  /** Unidades base por día hábil; `null` si los días usados no tienen ninguno hábil. */
  diario: number | null;
  /** Unidades base en un mes promedio. */
  mensual: number;
  /** Días calendario en que se basa (hasta la ventana pedida). */
  dias: number;
}

const redondear = (n: number) => Math.round(n * 1e6) / 1e6;

/** Solo aparecen los productos con algún consumo cargado: los demás son «sin dato», no «consumo cero». */
export function promediosDeConsumo(
  consumos: ReadonlyMap<string, readonly ConsumoImportado[]>,
  feriados: readonly FechaISO[] = [],
  /** El riesgo usa 6 meses; el Pedido al ALDI, 3 (con su propio largo de mes para dar «total ÷ 3»). */
  { ventana = DIAS_VENTANA_CONSUMO, diasMes = DIAS_MES_PROMEDIO }: { ventana?: number; diasMes?: number } = {},
): Map<string, PromedioConsumo> {
  // Para el promedio sirve cualquier período, por corto que sea: pesa según sus días.
  const tramos = armarTramos(consumos, { minDias: 1, repartirCruzados: true }).tramos.map((t) => ({
    ...t,
    habiles: t.fechas.filter((d) => esDiaLaborable(fechaDeDia(d), feriados)).length,
  }));
  const recientes = tramos.toReversed();

  const resultado = new Map<string, PromedioConsumo>();
  for (const [codigo, lista] of consumos) {
    const inicios = lista.filter((c) => Number.isFinite(c.cantidad) && inicioConsumo(c) <= c.periodo).map(inicioConsumo);
    if (inicios.length === 0) continue;
    // Antes de la primera vez que aparece no se cuentan ceros: diluiría el consumo de un producto nuevo.
    const primero = inicios.reduce((m, f) => (f < m ? f : m));
    let cantidad = 0;
    let dias = 0;
    let habiles = 0;
    for (const t of recientes) {
      if (dias >= ventana) break;
      if (t.hasta < primero) continue;
      // El tramo más antiguo de la ventana entra solo en la parte que cabe.
      const parte = Math.min(1, (ventana - dias) / t.dias);
      cantidad += parte * (t.consumo.get(codigo) ?? 0);
      dias += parte * t.dias;
      habiles += parte * t.habiles;
    }
    if (dias === 0) continue;
    resultado.set(codigo, {
      diario: habiles > 0 ? redondear(cantidad / habiles) : null,
      mensual: redondear((cantidad / dias) * diasMes),
      dias: Math.round(dias),
    });
  }
  return resultado;
}

/** Con un reporte más largo que esto dentro de la ventana, el «promedio reciente» no es reciente. */
const DIAS_REPORTE_LARGO = 120;

/** Días del reporte largo del que sale parte de la ventana pedida; `null` si sale de reportes recientes. */
export function diasDeReporteLargo(consumos: ReadonlyMap<string, readonly ConsumoImportado[]>, ventana: number): number | null {
  let dias = 0;
  for (const t of armarTramos(consumos, { minDias: 1, repartirCruzados: true }).tramos.toReversed()) {
    if (dias >= ventana) break;
    if (t.dias > DIAS_REPORTE_LARGO) return t.dias;
    dias += t.dias;
  }
  return null;
}
