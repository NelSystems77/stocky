import { parsearCodigo } from '@/lib/domain/codigos';
import type { FechaISO } from '@/lib/domain/types';
import type { Informe } from './carga';
import { ResultadoConsumosSchema, type FilaConsumo } from './consumos';
import { esReporteProductosConsumo } from './consumosProductos';
import { detectarTipoArchivo, etiquetaArchivo, resolverTipoArchivo, type EleccionArchivo } from './tipoArchivo';
import { ErrorReporte, ResultadoReporteSchema, type FilaReporte } from './tipos';

/**
 * Los reportes de SIFA exportados a **Excel** (decisión del 5-dic-2026): existencias (`Rpt_ExistenciasDespacho`) y
 * consumos de bodega (`Rpt_Bod0001`). Dan el mismo resultado que sus lectores de PDF, así que la revisión y el guardado
 * no cambian. Las columnas se ubican por su encabezado. Si una fila con código no se entiende, no se usa el archivo.
 */

export type Celda = string | number | boolean | null | undefined;

const texto = (c: Celda) => (c === null || c === undefined ? '' : String(c).replace(/\s+/g, ' ').trim());
const sinAcentos = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
const redondear = (n: number) => Math.round(n * 1000) / 1000;
const PARECE_CODIGO = /^(\d-\d{2}-\d{2}-\d{4}|\d{3}-\d{2}-\d{4})$/;

function cantidad(c: Celda): number | null {
  const n = typeof c === 'number' ? c : texto(c) === '' ? Number.NaN : Number(texto(c).replaceAll(',', ''));
  return Number.isFinite(n) ? redondear(n) : null;
}

/** Fecha de Excel (número de días desde 1899-12-30) o `dd/mm/aaaa`. */
function fecha(c: Celda): FechaISO | null {
  if (typeof c === 'number' && c > 20000 && c < 80000) return new Date((Math.floor(c) - 25569) * 86_400_000).toISOString().slice(0, 10);
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto(c));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** La celda que sigue a la que dice «Fecha». */
function fechaDelReporte(filas: readonly Celda[][]): FechaISO | null {
  for (const f of filas.slice(0, 20)) {
    const i = f.findIndex((c) => /^FECHA:?$/.test(sinAcentos(texto(c))));
    if (i < 0) continue;
    for (const c of f.slice(i + 1)) {
      const d = fecha(c);
      if (d) return d;
    }
  }
  return null;
}

const lineaDe = (filas: readonly Celda[][]) => filas.map((f) => f.map(texto).filter(Boolean).join(' ')).filter(Boolean);

function encabezado(filas: readonly Celda[][], buscadas: Record<string, RegExp>): { fila: number; columnas: Record<string, number> } {
  for (const [i, f] of filas.entries()) {
    const columnas: Record<string, number> = {};
    for (const [nombre, patron] of Object.entries(buscadas)) {
      const c = f.findIndex((x) => patron.test(sinAcentos(texto(x))));
      if (c >= 0) columnas[nombre] = c;
    }
    if (Object.keys(columnas).length === Object.keys(buscadas).length) return { fila: i, columnas };
  }
  throw new ErrorReporte('No encontré el encabezado de columnas del reporte en el Excel.');
}

const incompleto = (codigos: readonly string[]) =>
  new ErrorReporte(`No pude leer las cantidades de ${codigos.length} producto(s) (${codigos.slice(0, 3).join(', ')}). No se usa un reporte incompleto.`);

function existencias(filas: readonly Celda[][], lineas: readonly string[]): Informe {
  const { fila, columnas } = encabezado(filas, {
    codigo: /^CODIGO$/,
    ud: /^UD$/,
    descripcion: /^DESCRIPCION/,
    cuota: /^CUOTA$/,
    cuotaMinima: /^CUOTA MINIMA$/,
    existencia: /^EXISTENCIA$/,
  });
  // En el reporte real los datos no caen justo bajo su título (celdas combinadas): se toman en el orden de los títulos.
  const orden = (['cuota', 'cuotaMinima', 'existencia'] as const).toSorted((a, b) => columnas[a]! - columnas[b]!);
  const porCodigo = new Map<string, FilaReporte>();
  const malas: string[] = [];
  const repetidos: string[] = [];
  let totalDeclarado: number | null = null;
  for (const f of filas.slice(fila + 1)) {
    const crudo = texto(f[columnas['codigo']!]);
    if (!PARECE_CODIGO.test(crudo)) {
      // Al final el reporte imprime el total de productos como un número suelto.
      const sueltas = f.filter((c) => texto(c) !== '');
      if (sueltas.length === 1 && Number.isInteger(sueltas[0])) totalDeclarado = sueltas[0] as number;
      continue;
    }
    const codigo = parsearCodigo(crudo);
    const ud = texto(f[columnas['ud']!]).toUpperCase();
    const numeros = f.slice(columnas['descripcion']! + 1).filter((c) => texto(c) !== '').map(cantidad);
    const { cuota, cuotaMinima, existencia } = numeros.length === orden.length ? Object.fromEntries(orden.map((k, i) => [k, numeros[i]])) : ({} as Record<string, number | null>);
    if (!codigo || ud === '' || cuota == null || cuotaMinima == null || existencia == null) {
      malas.push(crudo);
      continue;
    }
    if (porCodigo.has(codigo)) repetidos.push(codigo);
    porCodigo.set(codigo, { codigo, ud, descripcion: texto(f[columnas['descripcion']!]), cuota, cuotaMinima, existencia, dudosa: false });
  }
  if (malas.length > 0) throw incompleto(malas);
  if (porCodigo.size === 0) throw new ErrorReporte('No encontré filas de productos en el reporte.');
  const advertencias: string[] = [];
  if (repetidos.length > 0) advertencias.push(`Códigos repetidos en el reporte (se conserva la última fila): ${repetidos.slice(0, 5).join(', ')}.`);
  if (totalDeclarado !== null && totalDeclarado !== porCodigo.size) advertencias.push(`El reporte declara ${totalDeclarado} productos pero leí ${porCodigo.size}. Revisa antes de guardar.`);
  const despacho = lineas.map((l) => /Reporte de existencias de Despacho\s+(\d+)/i.exec(l)?.[1]).find(Boolean) ?? null;
  const centro = lineas.map((l) => /^Centro (?:de Salud|M[eé]dico)\s?:\s*(.+)$/i.exec(l)?.[1]).find(Boolean) ?? null;
  return {
    clase: 'existencias',
    resultado: ResultadoReporteSchema.parse({
      tipo: 'existenciasDespacho',
      fechaReporte: fechaDelReporte(filas),
      despacho: { codigo: despacho, nombre: null },
      centro,
      totalDeclarado,
      columnas: ['cuota', 'cuotaMinima', 'existencia'],
      filas: [...porCodigo.values()],
      advertencias,
    }),
  };
}

function consumos(filas: readonly Celda[][], lineas: readonly string[]): Informe {
  const periodo = lineas.map((l) => /^Desde\s+(\S+)\s+hasta\s+(\S+)$/i.exec(l)).find(Boolean);
  const desde = periodo ? fecha(periodo[1]) : null;
  const hasta = periodo ? fecha(periodo[2]) : null;
  if (!desde || !hasta || desde > hasta) throw new ErrorReporte('No pude leer el período del reporte («Desde … hasta …»). Sin él no se puede calcular el consumo.');
  const { fila, columnas } = encabezado(filas, { codigo: /^CODIGO$/, descripcion: /^DESCRIPCION$/ });
  // Las dos columnas «CANTIDAD» (despachada y promedio) van en ese orden.
  const cantidades = filas[fila]!.flatMap((c, i) => (sinAcentos(texto(c)) === 'CANTIDAD' ? [i] : []));
  if (cantidades.length !== 2) throw new ErrorReporte('No encontré las columnas de cantidad despachada y promedio.');
  const porCodigo = new Map<string, FilaConsumo>();
  const malas: string[] = [];
  const negativos: string[] = [];
  const repetidos: string[] = [];
  for (const f of filas.slice(fila + 1)) {
    const crudo = texto(f[columnas['codigo']!]);
    if (!PARECE_CODIGO.test(crudo)) continue;
    const codigo = parsearCodigo(crudo);
    let despachado = cantidad(f[cantidades[0]!]);
    const promedio = cantidad(f[cantidades[1]!]);
    if (!codigo || despachado === null || promedio === null) {
      malas.push(crudo);
      continue;
    }
    if (despachado < 0) {
      negativos.push(codigo);
      despachado = 0;
    }
    const previo = porCodigo.get(codigo);
    if (previo) {
      repetidos.push(codigo);
      previo.despachado = redondear(previo.despachado + despachado);
      previo.promedio = redondear((previo.promedio ?? 0) + promedio);
    } else porCodigo.set(codigo, { codigo, descripcion: texto(f[columnas['descripcion']!]), despachado, promedio });
  }
  if (malas.length > 0) throw incompleto(malas);
  if (porCodigo.size === 0) throw new ErrorReporte('No encontré filas de consumo en el reporte.');
  const advertencias: string[] = [];
  if (repetidos.length > 0) advertencias.push(`Códigos repetidos en el reporte (se sumaron): ${repetidos.slice(0, 5).join(', ')}.`);
  if (negativos.length > 0) advertencias.push(`Productos con despacho negativo (se toman como 0): ${negativos.slice(0, 5).join(', ')}.`);
  const despacho = lineas.map((l) => /^Despacho\s?:\s*(\d+)\s+(.+)$/i.exec(l)).find(Boolean);
  return {
    clase: 'consumos',
    resultado: ResultadoConsumosSchema.parse({
      tipo: 'consumosBodega',
      fechaReporte: fechaDelReporte(filas),
      desde,
      hasta,
      despacho: { codigo: despacho?.[1] ?? null, nombre: despacho?.[2] ?? null },
      filas: [...porCodigo.values()],
      advertencias,
    }),
  };
}

/** @throws ErrorReporte si el Excel no es de un reporte admitido, no es del tipo elegido o está incompleto. */
export function leerInformeExcel(filas: readonly Celda[][], eleccion: EleccionArchivo, unidad: string | null = null): Informe {
  const lineas = lineaDe(filas);
  const detectado = detectarTipoArchivo(lineas);
  const r = resolverTipoArchivo(eleccion, detectado, unidad);
  if (!r.ok) throw new ErrorReporte(r.error);
  if (r.tipo === 'existenciasDespacho') return existencias(filas, lineas);
  if (esReporteProductosConsumo(lineas)) throw new ErrorReporte('El «Reporte de productos por consumo» solo se puede importar en PDF.');
  if (r.tipo === 'consumosBodega') return consumos(filas, lineas);
  throw new ErrorReporte(`«${etiquetaArchivo(r.tipo, unidad)}» solo se puede importar en PDF. En Excel se admiten existencias y consumos de bodega.`);
}

export const esExcel = (nombre: string) => /\.xlsx?$/i.test(nombre);

/** Lee la primera hoja en el navegador; la biblioteca se carga solo cuando hace falta. El archivo no sale del equipo. */
export async function leerCeldasEnNavegador(archivo: { arrayBuffer: () => Promise<ArrayBuffer> }): Promise<Celda[][]> {
  const XLSX = await import('xlsx');
  const libro = XLSX.read(new Uint8Array(await archivo.arrayBuffer()), { type: 'array' });
  const hoja = libro.Sheets[libro.SheetNames[0] ?? ''];
  return hoja ? XLSX.utils.sheet_to_json<Celda[]>(hoja, { header: 1, raw: true, defval: null }) : [];
}
