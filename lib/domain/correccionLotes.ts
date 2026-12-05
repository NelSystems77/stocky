import { idLote, type Lote, type LoteGuardado } from './lotes';
import type { FechaISO } from './types';

/**
 * Corrección a mano del número de lote o de su vencimiento (decisión del 5-dic-2026): **manda la corrección**. Se
 * recuerda lo que decía el reporte (`original`) y, al importar uno nuevo con ese mismo dato, se mantiene lo corregido y
 * se avisa.
 */

/** `YYYY-MM-DD` de un día que existe. */
const esFecha = (f: string) => /^\d{4}-\d{2}-\d{2}$/.test(f) && new Date(`${f}T00:00:00Z`).toISOString().startsWith(f);
export const MAX_LOTE = 60;

export function corregirLote(
  anterior: LoteGuardado,
  entrada: { lote: string; vence: string },
  todos: readonly LoteGuardado[],
  hoy: FechaISO,
): { ok: true; valor: LoteGuardado } | { ok: false; error: string } {
  const lote = entrada.lote.trim();
  if (lote === '' || lote.length > MAX_LOTE) return { ok: false, error: 'Escribe el número de lote.' };
  if (!esFecha(entrada.vence)) return { ok: false, error: 'Elige la fecha de vencimiento.' };
  if (lote === anterior.lote && entrada.vence === anterior.vence) return { ok: false, error: 'No cambiaste nada.' };
  const id = idLote(anterior.codigo, lote, entrada.vence);
  if (id !== anterior.id && todos.some((l) => l.id === id)) return { ok: false, error: 'Ese producto ya tiene un lote con ese número y esa fecha.' };
  // Lo que decía el reporte la primera vez; si se vuelve a ese dato, deja de ser una corrección.
  const original = anterior.original ?? { lote: anterior.lote, vence: anterior.vence };
  const volvio = original.lote === lote && original.vence === entrada.vence;
  const estado = anterior.estado === 'activo' || anterior.estado === 'vencido' ? (entrada.vence <= hoy ? 'vencido' : 'activo') : anterior.estado;
  const resto: LoteGuardado = { ...anterior };
  delete resto.original;
  return { ok: true, valor: { ...resto, id, lote, vence: entrada.vence, estado, ...(volvio ? {} : { original }) } };
}

export interface CorreccionAplicada {
  codigo: string;
  /** Lo que sigue diciendo el reporte. */
  reporte: { lote: string; vence: FechaISO };
  /** Lo que se conserva. */
  tuyo: { lote: string; vence: FechaISO };
}

/** Reemplaza en los lotes leídos de un reporte lo que la persona ya había corregido (sumando si coinciden). */
export function aplicarCorrecciones(nuevos: readonly Lote[], anteriores: readonly LoteGuardado[]): { lotes: Lote[]; aplicadas: CorreccionAplicada[] } {
  const porOriginal = new Map(anteriores.flatMap((l) => (l.original ? [[idLote(l.codigo, l.original.lote, l.original.vence), l] as const] : [])));
  const salida = new Map<string, Lote>();
  const aplicadas: CorreccionAplicada[] = [];
  for (const n of nuevos) {
    const c = porOriginal.get(idLote(n.codigo, n.lote, n.vence));
    const l = c ? { ...n, lote: c.lote, vence: c.vence } : n;
    if (c) aplicadas.push({ codigo: n.codigo, reporte: { lote: n.lote, vence: n.vence }, tuyo: { lote: c.lote, vence: c.vence } });
    const id = idLote(l.codigo, l.lote, l.vence);
    const previo = salida.get(id);
    salida.set(id, previo ? { ...previo, cantidad: Math.round((previo.cantidad + l.cantidad) * 1e6) / 1e6, valor: Math.round((previo.valor + l.valor) * 100) / 100 } : l);
  }
  return { lotes: [...salida.values()], aplicadas };
}

export function avisoCorreccion(a: CorreccionAplicada): string {
  return `${a.codigo}: el reporte dice lote ${a.reporte.lote} que vence el ${a.reporte.vence}; se mantiene tu corrección (lote ${a.tuyo.lote}, ${a.tuyo.vence}).`;
}
