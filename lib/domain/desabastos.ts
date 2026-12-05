import { compararCodigos, esCodigoValido, normalizarCodigo } from './codigos';
import type { RegistroTraslado } from './traslados';
import type { FechaISO } from './types';

/**
 * Control de desabastos (decisión del 5-dic-2026). La persona marca el producto que está en 0 porque no se lo surten:
 * mientras esté marcado, el Pedido al ALDI pide cuota × factor. La marca **no se quita sola**: cuando aparece una
 * entrada (existencia en un reporte posterior o un traslado recibido) se pregunta si se levanta. Queda el historial.
 */
export interface Desabasto {
  id: string;
  codigo: string;
  /** Día en que se marcó. */
  desde: FechaISO;
  /** Día en que se levantó; `null` mientras siga marcado. */
  hasta: FechaISO | null;
  /** Cuota escrita a mano, en unidades base; `null` usa la de SIFA. */
  cuota: number | null;
  nota: string;
  /** Hasta qué entrada ya respondió «mantener»: no se vuelve a preguntar por ella. */
  revisado: FechaISO | null;
}

export const MAX_NOTA_DESABASTO = 300;

/** Los que siguen marcados, por código. */
export function desabastosAbiertos(registros: readonly Desabasto[]): Map<string, Desabasto> {
  return new Map(registros.filter((d) => d.hasta === null).map((d) => [d.codigo, d]));
}

export function validarDesabasto(
  entrada: { codigo: string; cuota: number | null; nota: string },
  registros: readonly Desabasto[],
): { ok: true; valor: { codigo: string; cuota: number | null; nota: string } } | { ok: false; error: string } {
  const codigo = normalizarCodigo(entrada.codigo);
  if (!esCodigoValido(codigo)) return { ok: false, error: 'Elige un producto o escribe un código válido (ej. 110-16-0010).' };
  if (desabastosAbiertos(registros).has(codigo)) return { ok: false, error: `El ${codigo} ya está marcado en desabasto.` };
  if (entrada.cuota !== null && !(Number.isFinite(entrada.cuota) && entrada.cuota > 0)) return { ok: false, error: 'La cuota debe ser mayor que 0.' };
  return { ok: true, valor: { codigo, cuota: entrada.cuota, nota: entrada.nota.trim().slice(0, MAX_NOTA_DESABASTO) } };
}

export interface EntradaDetectada {
  desabasto: Desabasto;
  /** Día de la entrada más reciente. */
  fecha: FechaISO;
  /** Existencia del reporte (unidades base), si la entrada se ve ahí. */
  existencia: number | null;
}

/** Marcados que ya tienen una entrada posterior a la marca (y a la última vez que se respondió «mantener»). */
export function entradasPorRevisar(
  registros: readonly Desabasto[],
  existencias: readonly { codigo: string; existencia?: number | undefined; fecha: FechaISO }[],
  traslados: readonly RegistroTraslado[] = [],
): EntradaDetectada[] {
  const porCodigo = new Map(existencias.map((e) => [e.codigo, e]));
  const salida: EntradaDetectada[] = [];
  for (const d of desabastosAbiertos(registros).values()) {
    const corte = d.revisado && d.revisado > d.desde ? d.revisado : d.desde;
    const e = porCodigo.get(d.codigo);
    const enReporte = e && (e.existencia ?? 0) > 0 && e.fecha > corte ? e : null;
    const fechas = traslados
      .filter((t) => t.tipo === 'recepcion' && t.estado === 'recibido' && t.fechaCierre !== null && t.fechaCierre > corte)
      .filter((t) => t.items.some((i) => i.codigo === d.codigo && (i.recibida ?? i.cantidad) > 0))
      .map((t) => t.fechaCierre!);
    if (enReporte) fechas.push(enReporte.fecha);
    if (fechas.length === 0) continue;
    salida.push({ desabasto: d, fecha: fechas.sort().at(-1)!, existencia: enReporte?.existencia ?? null });
  }
  return salida.sort((a, b) => compararCodigos(a.desabasto.codigo, b.desabasto.codigo));
}
