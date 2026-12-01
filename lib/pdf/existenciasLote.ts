import { parsearCodigo } from '@/lib/domain/codigos';
import type { FechaISO } from '@/lib/domain/types';
import { ResultadoLotesSchema, type FilaLote, type ResultadoLotes } from './lotes';
import { ErrorReporte } from './tipos';

/**
 * Lector del reporte «Existencias por Lotes de vencimiento» de SIFA (`Rpt_SIFA066`). Por cada producto imprime su
 * existencia real, una línea por lote (número completo, vencimiento y cantidad) y el total de sus lotes; al final, la
 * cantidad de productos. No trae valor en colones.
 *
 * Devuelve la misma forma que el reporte de vencimientos, para revisarse y guardarse igual. `cuadra` es `false` si lo
 * leído no coincide con los totales del propio reporte: entonces no se debe guardar (un lote no leído quedaría como
 * agotado).
 */

const sinAcentos = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '');

export function esReporteExistenciasLote(lineas: readonly string[]): boolean {
  const t = sinAcentos(lineas.join('\n')).toLowerCase();
  return t.includes('rpt_sifa066') || t.includes('existencias por lotes de vencimiento');
}

const NUM = String.raw`(-?[\d,]+\.\d{3})`;
const CODIGO = String.raw`(\d-\d{2}-\d{2}-\d{4}|\d{3}-\d{2}-\d{4})`;
const reProducto = new RegExp(String.raw`^${CODIGO}\s([A-Za-z]{1,4})\s(.*?)\s?EXISTENCIA REAL\s${NUM}$`);
// La primera fila de cada producto trae las etiquetas («Lote: … Fecha Venc: … Cant. …»); las demás, solo los datos.
const reLote = new RegExp(String.raw`^(?:Lote:\s*)?(.*?)\s*(?:Fecha Venc:\s*)?(\d{2}/\d{2}/\d{4})\s*(?:Cant\.\s*)?${NUM}$`);
/** Cuando la descripción ocupa dos líneas, su resto puede imprimirse encima de las etiquetas, sin datos. */
const reEtiquetasSolas = /^Lote:.*Fecha Venc:\s*Cant\.$/i;
const reTotal = new RegExp(String.raw`^Total por Lotes\s${NUM}$`, 'i');
const reCantidad = /^Cantidad de Productos:\s*([\d,]+)$/i;

const ENCABEZADOS = [/^CAJA COSTARRICENSE/i, /^Fecha\s/i, /^P.{1,2}g\.?\s*\d+$/i, /^Rpt_/i, /^\d{3,4}\s+\D/, /^Existencias por Lotes/i, /^DESCRIPCION DEL PRODUCTO$/i];

const numero = (t: string) => Number.parseFloat(t.replaceAll(',', ''));
const milesimas = (n: number) => Math.round(n * 1000);

function fechaIso(anio: string, mes: string, dia: string): FechaISO | null {
  const iso = `${anio}-${mes}-${dia}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null;
}

/** La fecha del encabezado viene como mes/día/año (los vencimientos, en cambio, como día/mes/año). */
function leerFecha(lineas: readonly string[]): FechaISO | null {
  for (const l of lineas) {
    const m = /^Fecha\s(\d{2})\/(\d{2})\/(\d{4})$/.exec(l);
    if (!m) continue;
    const [, a, b, anio] = m as unknown as [string, string, string, string];
    return fechaIso(anio, a, b) ?? fechaIso(anio, b, a);
  }
  return null;
}

function leerDespacho(lineas: readonly string[]): { codigo: string | null; nombre: string | null } {
  for (const l of lineas) {
    const m = /^(\d{3})\s(\D.+)$/.exec(l);
    if (m) return { codigo: m[1] ?? null, nombre: m[2]?.trim() ?? null };
  }
  return { codigo: null, nombre: null };
}

interface Producto {
  codigo: string;
  ud: string;
  descripcion: string;
  real: number;
  suma: number;
  total: number | null;
}

const lista = (items: readonly string[]) => `${items.slice(0, 5).join(', ')}${items.length > 5 ? '…' : ''}`;

/** @throws ErrorReporte si no es el reporte de existencias por lote o no trae lotes. */
export function parsearExistenciasLote(lineas: readonly string[]): ResultadoLotes {
  if (!esReporteExistenciasLote(lineas)) throw new ErrorReporte('No reconozco este reporte de existencias por lote (Rpt_SIFA066).');

  const filas: FilaLote[] = [];
  const productos: Producto[] = [];
  const noReconocidas: string[] = [];
  const sinNumero: string[] = [];
  let actual: Producto | null = null;
  let declarados: number | null = null;

  for (const linea of lineas) {
    const p = reProducto.exec(linea);
    if (p) {
      const codigo = parsearCodigo(p[1]!);
      actual = codigo ? { codigo, ud: p[2]!.toUpperCase(), descripcion: p[3]!.trim(), real: numero(p[4]!), suma: 0, total: null } : null;
      if (actual) productos.push(actual);
      else noReconocidas.push(linea);
      continue;
    }
    const total = reTotal.exec(linea);
    if (total && actual) {
      actual.total = numero(total[1]!);
      actual = null;
      continue;
    }
    const l = reLote.exec(linea);
    if (l && actual) {
      const [dia, mes, anio] = l[2]!.split('/') as [string, string, string];
      const vence = fechaIso(anio, mes, dia);
      const cantidad = numero(l[3]!);
      if (!vence || cantidad < 0) {
        noReconocidas.push(linea);
        continue;
      }
      const lote = l[1]!.trim();
      if (!lote) sinNumero.push(actual.codigo);
      actual.suma += cantidad;
      filas.push({ codigo: actual.codigo, ud: actual.ud, descripcion: actual.descripcion, lote: lote || 'SIN NÚMERO', vence, existencia: cantidad, valor: 0, dudosa: false });
      continue;
    }
    const cuenta = reCantidad.exec(linea);
    if (cuenta) {
      declarados = numero(cuenta[1]!);
      continue;
    }
    // Una línea que empieza con un código y no se entendió: sus lotes no se atribuyen al producto anterior.
    if (new RegExp(`^${CODIGO}\\s`).test(linea)) actual = null;
    if (!reEtiquetasSolas.test(linea) && !ENCABEZADOS.some((re) => re.test(linea))) noReconocidas.push(linea);
  }

  if (filas.length === 0) throw new ErrorReporte('No encontré filas de lotes en el reporte.');

  const advertencias: string[] = [];
  if (noReconocidas.length > 0) {
    advertencias.push(`${noReconocidas.length} línea(s) del PDF no se pudieron leer y NO están en la vista previa: ${lista(noReconocidas.map((x) => `«${x}»`))}.`);
  }
  if (sinNumero.length > 0) advertencias.push(`Lotes sin número en SIFA (se guardan como «SIN NÚMERO»): ${lista(sinNumero)}.`);

  const malLeidos = productos.filter((p) => p.total === null || milesimas(p.total) !== milesimas(p.suma));
  if (malLeidos.length > 0) {
    advertencias.push(`Los lotes leídos no suman el total del reporte en ${malLeidos.length} producto(s): ${lista(malLeidos.map((p) => p.codigo))}.`);
  }
  if (declarados === null) advertencias.push('No encontré la «Cantidad de Productos» del final: el PDF puede estar incompleto.');
  else if (declarados !== productos.length) advertencias.push(`El reporte declara ${declarados} productos pero leí ${productos.length}.`);
  // Esto no es un error de lectura sino un dato de SIFA que conviene revisar: no impide guardar.
  const distintos = productos.filter((p) => p.total !== null && milesimas(p.total) !== milesimas(p.real));
  if (distintos.length > 0) advertencias.push(`En SIFA, los lotes no suman la existencia real de: ${lista(distintos.map((p) => p.codigo))}.`);

  const porLote = new Map<string, { codigo: string; ud: string; lote: string; vence: string; cantidades: number[] }>();
  for (const f of filas) {
    const k = `${f.codigo}|${f.lote}|${f.vence}`;
    const previo = porLote.get(k);
    if (previo) previo.cantidades.push(f.existencia);
    else porLote.set(k, { codigo: f.codigo, ud: f.ud, lote: f.lote, vence: f.vence, cantidades: [f.existencia] });
  }

  return ResultadoLotesSchema.parse({
    tipo: 'lotesVencimientos',
    fuente: 'existenciasPorLote',
    fechaReporte: leerFecha(lineas),
    despacho: leerDespacho(lineas),
    limite: null,
    totalDeclarado: null,
    repetidos: [...porLote.values()].filter((x) => x.cantidades.length > 1),
    sumaValor: 0,
    cuadra: malLeidos.length === 0 && declarados === productos.length,
    productosDeclarados: declarados,
    filas,
    advertencias,
  });
}
