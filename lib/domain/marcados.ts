import { compararCodigos, esCodigoValido, normalizarCodigo } from './codigos';
import type { ConsumoImportado } from './riesgo';
import type { FechaISO } from './types';

/**
 * Códigos marcados (decisión del 1-dic-2026): los que ya no rotan porque se usa otro en su lugar, o no deberían tener
 * existencia. Mientras estén marcados **no cuentan en ninguna alerta ni sugerencia** (agotados, bajos, riesgo, pedido
 * al ALDI, cuotas, Chango y sus reportes); siguen en el inventario, en Vencimientos y en el conteo físico, porque lo que
 * haya en el estante no debe pasar desapercibido. La marca es de cada cuenta y se puede quitar.
 */

export const MOTIVOS_MARCA = ['reemplazado', 'sinRotacion', 'otro'] as const;
export type MotivoMarca = (typeof MOTIVOS_MARCA)[number];

export const ETIQUETA_MARCA: Record<MotivoMarca, string> = {
  reemplazado: 'Reemplazado por otro código',
  sinRotacion: 'Sin rotación',
  otro: 'Otro motivo',
};

export interface Marca {
  codigo: string;
  motivo: MotivoMarca;
  /** Código que se usa en su lugar; solo se anota, no mezcla cifras. */
  reemplazo: string | null;
  nota: string;
  /** Día en que se marcó. */
  fecha: FechaISO;
}

export type Marcas = ReadonlyMap<string, Marca>;

const MAX_NOTA = 300;
/** Un período más largo que esto puede traer consumo anterior a la marca: no sirve para saber si volvió a moverse. */
const MAX_DIAS_PERIODO_RECIENTE = 45;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Lee `ajustes.codigosMarcados` (código → datos); lo que no se entienda se ignora. */
export function normalizarMarcas(valor: unknown): Map<string, Marca> {
  const marcas = new Map<string, Marca>();
  if (typeof valor !== 'object' || valor === null) return marcas;
  for (const [codigo, dato] of Object.entries(valor as Record<string, unknown>)) {
    if (!esCodigoValido(codigo) || typeof dato !== 'object' || dato === null) continue;
    const d = dato as Record<string, unknown>;
    const motivo = MOTIVOS_MARCA.find((m) => m === d['motivo']);
    const fecha = d['fecha'];
    if (!motivo || typeof fecha !== 'string' || !FECHA.test(fecha)) continue;
    const reemplazo = typeof d['reemplazo'] === 'string' && esCodigoValido(d['reemplazo']) ? d['reemplazo'] : null;
    marcas.set(codigo, { codigo, motivo, reemplazo, nota: typeof d['nota'] === 'string' ? d['nota'].slice(0, MAX_NOTA) : '', fecha });
  }
  return marcas;
}

export interface EntradaMarca {
  codigo: string;
  motivo: MotivoMarca;
  reemplazo: string;
  nota: string;
}

export function validarMarca(entrada: EntradaMarca, hoy: FechaISO): { ok: true; valor: Marca } | { ok: false; error: string } {
  const codigo = normalizarCodigo(entrada.codigo);
  if (!esCodigoValido(codigo)) return { ok: false, error: 'Elige un producto o escribe un código válido (ej. 110-16-0010).' };
  if (!MOTIVOS_MARCA.includes(entrada.motivo)) return { ok: false, error: 'Elige el motivo.' };
  let reemplazo: string | null = null;
  if (entrada.motivo === 'reemplazado' && entrada.reemplazo.trim() !== '') {
    reemplazo = normalizarCodigo(entrada.reemplazo);
    if (!esCodigoValido(reemplazo)) return { ok: false, error: 'El código que lo reemplaza no es válido (ej. 110-16-0010).' };
    if (reemplazo === codigo) return { ok: false, error: 'Un código no puede reemplazarse a sí mismo.' };
  }
  const nota = entrada.nota.trim().slice(0, MAX_NOTA);
  if (entrada.motivo === 'otro' && nota === '') return { ok: false, error: 'Escribe el motivo en la nota.' };
  return { ok: true, valor: { codigo, motivo: entrada.motivo, reemplazo, nota, fecha: hoy } };
}

/** Quita lo marcado de una lista de cualquier cosa que tenga código. */
export function sinMarcados<T extends { codigo: string }>(lista: readonly T[], marcas: Marcas): T[] {
  return lista.filter((x) => !marcas.has(x.codigo));
}

/** `Reemplazado por 110-16-0020`, `Sin rotación`, o la nota cuando es otro motivo. */
export function textoMarca(m: Pick<Marca, 'motivo' | 'reemplazo' | 'nota'>): string {
  if (m.motivo === 'reemplazado') return m.reemplazo ? `Reemplazado por ${m.reemplazo}` : 'Reemplazado por otro código';
  if (m.motivo === 'sinRotacion') return 'Sin rotación';
  return m.nota || ETIQUETA_MARCA.otro;
}

export interface AvisoMarca {
  marca: Marca;
  /** Existencia actual en unidades base, si es mayor que 0. */
  existencia: number | null;
  /** `true` si un reporte de un período corto, posterior a la marca, registra consumo. */
  consumo: boolean;
}

const dias = (desde: FechaISO, hasta: FechaISO) => (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000 + 1;

/** Marcados que volvieron a aparecer con existencia o con consumo: se avisa y la persona decide (no se desmarcan solos). */
export function avisosDeMarcas(
  marcas: Marcas,
  existencias: readonly { codigo: string; existencia?: number | undefined }[],
  consumos: ReadonlyMap<string, readonly ConsumoImportado[]> = new Map(),
): AvisoMarca[] {
  const hay = new Map(existencias.map((e) => [e.codigo, e.existencia ?? 0]));
  const avisos: AvisoMarca[] = [];
  for (const marca of marcas.values()) {
    const existencia = (hay.get(marca.codigo) ?? 0) > 0 ? hay.get(marca.codigo)! : null;
    const consumo = (consumos.get(marca.codigo) ?? []).some((c) => {
      const desde = c.desde ?? `${c.periodo.slice(0, 7)}-01`;
      return c.cantidad > 0 && c.periodo > marca.fecha && (desde >= marca.fecha || dias(desde, c.periodo) <= MAX_DIAS_PERIODO_RECIENTE);
    });
    if (existencia !== null || consumo) avisos.push({ marca, existencia, consumo });
  }
  return avisos.sort((a, b) => compararCodigos(a.marca.codigo, b.marca.codigo));
}
