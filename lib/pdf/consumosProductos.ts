import { parsearCodigo } from '@/lib/domain/codigos';
import { ResultadoConsumosSchema, type FilaConsumo, type ResultadoConsumos } from './consumos';
import { ErrorReporte } from './tipos';

/**
 * Lector del «Reporte de Productos por Consumo» de SIFA (`Rpt_Consumo21`): unidades, recetas y costo de cada producto
 * entre dos fechas. A diferencia del de consumos de bodega **sí trae la UD** y no trae promedio. La receta y el costo
 * no se guardan.
 */

const sinAcentos = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function esReporteProductosConsumo(lineas: readonly string[]): boolean {
  const t = sinAcentos(lineas.join('\n'));
  return t.includes('rpt_consumo21') || t.includes('reporte de productos por consumo');
}

const CODIGO = String.raw`\d-\d{2}-\d{2}-\d{4}|\d{3}-\d{2}-\d{4}`;
const UNIDADES = String.raw`(-?[\d,]+\.\d{3})`;
const IMPORTE = String.raw`-?[\d,]+\.\d{2}`;
const reFila = new RegExp(String.raw`^(${CODIGO})\s+([A-Za-z]{1,4})\s+(.*?)\s*${UNIDADES}\s+${IMPORTE}\s+${IMPORTE}$`);
const reEmpiezaConCodigo = new RegExp(String.raw`^(${CODIGO})\b`);
/** Tres cantidades al final: es una fila de producto aunque no se le haya leído el código. */
const reCantidades = new RegExp(String.raw`${UNIDADES}\s+${IMPORTE}\s+${IMPORTE}$`);

const reSoloCantidades = new RegExp(String.raw`^${UNIDADES}\s+${IMPORTE}\s+${IMPORTE}$`);

/** En varias filas el PDF deja las cantidades un poco más abajo: salen como una línea aparte y se vuelven a unir. */
function unirCantidades(lineas: readonly string[]): string[] {
  const unidas: string[] = [];
  for (const linea of lineas) {
    const previa = unidas.at(-1);
    if (previa && reSoloCantidades.test(linea) && reEmpiezaConCodigo.test(previa) && !reCantidades.test(previa)) unidas[unidas.length - 1] = `${previa} ${linea}`;
    else unidas.push(linea);
  }
  return unidas;
}

const numero = (t: string) => Number.parseFloat(t.replaceAll(',', ''));
const iso = (d: string, m: string, a: string) => `${a}-${m}-${d}`;
const lista = (items: readonly string[]) => `${items.slice(0, 5).join(', ')}${items.length > 5 ? '…' : ''}`;

/**
 * @throws ErrorReporte si no es este reporte, no dice su período, no trae filas o alguna fila no se puede leer entera
 * (no hay total impreso con qué comprobar, así que no se usa un reporte incompleto).
 */
export function parsearProductosConsumo(lineas: readonly string[]): ResultadoConsumos {
  if (!esReporteProductosConsumo(lineas)) throw new ErrorReporte('No reconozco este reporte de productos por consumo (Rpt_Consumo21).');
  const periodo = lineas.map((l) => /^Fecha desde\s+(\d{2})\/(\d{2})\/(\d{4})\s+hasta(?: el)?\s+(\d{2})\/(\d{2})\/(\d{4})$/i.exec(l)).find(Boolean);
  const desde = periodo ? iso(periodo[1]!, periodo[2]!, periodo[3]!) : null;
  const hasta = periodo ? iso(periodo[4]!, periodo[5]!, periodo[6]!) : null;
  if (!desde || !hasta || desde > hasta) throw new ErrorReporte('No pude leer el período del reporte («Fecha desde … hasta el …»). Sin él no se puede calcular el consumo.');
  const emitido = lineas.map((l) => /^Fecha:\s*(\d{2})\/(\d{2})\/(\d{4})/i.exec(l)).find(Boolean);

  const porCodigo = new Map<string, FilaConsumo>();
  const malas: string[] = [];
  const repetidos: string[] = [];
  const negativos: string[] = [];
  for (const linea of unirCantidades(lineas)) {
    const m = reFila.exec(linea);
    const codigo = m ? parsearCodigo(m[1]!) : null;
    if (!m || !codigo) {
      // Lo demás son encabezados y el resto de las descripciones largas.
      if (reEmpiezaConCodigo.test(linea) || reCantidades.test(linea)) malas.push(linea);
      continue;
    }
    let despachado = numero(m[4]!);
    if (despachado < 0) {
      negativos.push(codigo);
      despachado = 0;
    }
    const previo = porCodigo.get(codigo);
    if (previo) {
      repetidos.push(codigo);
      previo.despachado = Math.round((previo.despachado + despachado) * 1000) / 1000;
    } else porCodigo.set(codigo, { codigo, ud: m[2]!.toUpperCase(), descripcion: m[3]!.trim(), despachado });
  }
  if (malas.length > 0) throw new ErrorReporte(`No pude leer ${malas.length} fila(s) del reporte (${lista(malas.map((l) => `«${l}»`))}). No se usa un reporte incompleto.`);
  if (porCodigo.size === 0) throw new ErrorReporte('No encontré filas de consumo en el reporte.');

  // «Todos los despachos y Todos los Servicios Contables»: el filtro con el que se sacó el reporte.
  const filtro = lineas.map((l) => /^(.*\S)\s+y\s+.*Servicios Contables$/i.exec(l)?.[1]).find(Boolean) ?? null;
  const advertencias = [
    filtro && !/^todos los despachos$/i.test(filtro)
      ? `Revisa que el filtro «${filtro}» sea el consumo de tu unidad.`
      : 'Este reporte suma todos los despachos del área, no solo el de tu unidad: el consumo puede salir mayor que el tuyo.',
  ];
  if (repetidos.length > 0) advertencias.push(`Códigos repetidos en el reporte (se sumaron): ${lista(repetidos)}.`);
  if (negativos.length > 0) advertencias.push(`Productos con consumo negativo (se toman como 0): ${lista(negativos)}.`);

  return ResultadoConsumosSchema.parse({
    tipo: 'consumosBodega',
    fuente: 'productos',
    fechaReporte: emitido ? iso(emitido[1]!, emitido[2]!, emitido[3]!) : null,
    desde,
    hasta,
    despacho: { codigo: null, nombre: filtro },
    filas: [...porCodigo.values()],
    advertencias,
  });
}
