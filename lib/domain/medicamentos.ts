import { compararCodigos, esCodigoValido, normalizarCodigo } from './codigos';
import { normalizarUD } from './unidades';

/**
 * Medicamentos agregados a mano y categorías (decisión del 5-dic-2026). Ambas cosas son de cada cuenta.
 *
 * - **Agregado a mano:** código, nombre y UD de un medicamento que todavía no trae ningún reporte de SIFA, para poder
 *   registrarlo (traslados, preconteo, dañados…). Cuando un reporte lo trae, mandan los datos del reporte.
 * - **Categoría:** Compras, Tránsito (era compra y está pasando a almacenable) o Almacenable. Solo lo almacenable
 *   entra en el Pedido al ALDI y en las sugerencias de cuotas; las alertas valen para las tres.
 */

export const CATEGORIAS = ['almacenable', 'transito', 'compras'] as const;
export type Categoria = (typeof CATEGORIAS)[number];

export const ETIQUETA_CATEGORIA: Record<Categoria, string> = {
  almacenable: 'Almacenable',
  transito: 'Tránsito',
  compras: 'Compras',
};

/** Solo las categorías que la persona cambió (código → categoría). */
export type Categorias = ReadonlyMap<string, Categoria>;

/** Los `111-…` (1-11) son compra mientras la persona no diga otra cosa; el resto, almacenable. */
export function categoriaPorDefecto(codigo: string): Categoria {
  return normalizarCodigo(codigo).startsWith('111-') ? 'compras' : 'almacenable';
}

export function categoriaDe(codigo: string, categorias: Categorias): Categoria {
  return categorias.get(codigo) ?? categoriaPorDefecto(codigo);
}

/** Lo que entra en el Pedido al ALDI y en las sugerencias de cuotas. */
export function soloAlmacenables<T extends { codigo: string }>(lista: readonly T[], categorias: Categorias): T[] {
  return lista.filter((p) => categoriaDe(p.codigo, categorias) === 'almacenable');
}

/** Cuántos de la lista quedan fuera del pedido por ser compra o estar en tránsito. */
export function contarFueraDelPedido(lista: readonly { codigo: string }[], categorias: Categorias): { compras: number; transito: number } {
  const n = { almacenable: 0, transito: 0, compras: 0 };
  for (const p of lista) n[categoriaDe(p.codigo, categorias)]++;
  return { compras: n.compras, transito: n.transito };
}

/** Lee `ajustes.categorias` (código → categoría); lo que no se entienda se ignora. */
export function normalizarCategorias(valor: unknown): Map<string, Categoria> {
  const mapa = new Map<string, Categoria>();
  if (typeof valor !== 'object' || valor === null) return mapa;
  for (const [codigo, dato] of Object.entries(valor as Record<string, unknown>)) {
    const categoria = CATEGORIAS.find((c) => c === dato);
    if (categoria && esCodigoValido(codigo)) mapa.set(codigo, categoria);
  }
  return mapa;
}

/** Lo mínimo para elegir y nombrar un producto. */
export interface ProductoBase {
  codigo: string;
  descripcion: string;
  ud: string;
}

export const MAX_DESCRIPCION = 200;
export const MAX_UD = 20;

/** Lee `ajustes.productosPropios` (código → `{ descripcion, ud }`), ordenados por código. */
export function normalizarPropios(valor: unknown): ProductoBase[] {
  if (typeof valor !== 'object' || valor === null) return [];
  const lista: ProductoBase[] = [];
  for (const [codigo, dato] of Object.entries(valor as Record<string, unknown>)) {
    if (!esCodigoValido(codigo) || typeof dato !== 'object' || dato === null) continue;
    const { descripcion, ud } = dato as Record<string, unknown>;
    if (typeof descripcion !== 'string' || descripcion.trim() === '' || typeof ud !== 'string' || ud.trim() === '') continue;
    lista.push({ codigo, descripcion: descripcion.slice(0, MAX_DESCRIPCION), ud: ud.slice(0, MAX_UD) });
  }
  return lista.sort((a, b) => compararCodigos(a.codigo, b.codigo));
}

/** `existentes` = lo que ya se puede elegir (reporte y agregados): no se duplica un código. */
export function validarPropio(
  entrada: { codigo: string; descripcion: string; ud: string },
  existentes: readonly { codigo: string }[],
): { ok: true; valor: ProductoBase } | { ok: false; error: string } {
  const codigo = normalizarCodigo(entrada.codigo);
  if (!esCodigoValido(codigo)) return { ok: false, error: 'Escribe un código válido (ej. 110-16-0010 o 1-10-16-0010).' };
  if (existentes.some((p) => p.codigo === codigo)) return { ok: false, error: `El ${codigo} ya existe: búscalo por su código.` };
  const descripcion = entrada.descripcion.trim().slice(0, MAX_DESCRIPCION);
  if (descripcion === '') return { ok: false, error: 'Escribe el nombre del medicamento.' };
  const ud = normalizarUD(entrada.ud).slice(0, MAX_UD);
  if (ud === '') return { ok: false, error: 'Escribe la UD (CN, FC, TR…).' };
  return { ok: true, valor: { codigo, descripcion, ud } };
}

/** Productos del reporte más los agregados a mano que ningún reporte trae todavía. */
export function conPropios<T extends ProductoBase>(delReporte: readonly T[], propios: readonly ProductoBase[]): (T | ProductoBase)[] {
  const ya = new Set(delReporte.map((p) => p.codigo));
  return [...delReporte, ...propios.filter((p) => !ya.has(p.codigo))];
}
