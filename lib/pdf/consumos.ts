import { z } from 'zod';
import { parsearCodigo } from '@/lib/domain/codigos';
import type { FechaISO } from '@/lib/domain/types';
import { fechaDeLote } from './lotes';
import { ErrorReporte } from './tipos';

/**
 * Lector del «Reporte de consumos de bodega» de SIFA (`Rpt_Bod0001`): lo despachado de cada producto entre dos fechas.
 * Cada fila trae código, descripción, cantidad despachada y cantidad promedio. **No trae la UD**: se toma del reporte de
 * existencias (ver `consumosEnBase`). El reporte tampoco imprime un total, así que se revisa que todas las filas usen
 * el mismo divisor entre despachado y promedio.
 */

const sinAcentos = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '');

const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const FilaConsumoSchema = z.object({
  codigo: z.string().regex(/^\d{3}-\d{2}-\d{4}$/),
  descripcion: z.string(),
  /** Solo el «Reporte de productos por consumo» la trae. */
  ud: z.string().optional(),
  /** Despachado en todo el período, en la UD del producto. */
  despachado: z.number().finite().nonnegative(),
  /** Promedio que imprime el reporte de bodega (despachado ÷ meses del período). */
  promedio: z.number().finite().optional(),
});
export type FilaConsumo = z.infer<typeof FilaConsumoSchema>;

export const ResultadoConsumosSchema = z.object({
  tipo: z.literal('consumosBodega'),
  /** `productos` si salió de `Rpt_Consumo21`; si no, es el de bodega (`Rpt_Bod0001`). */
  fuente: z.enum(['bodega', 'productos']).optional(),
  /** Fecha en que se generó el reporte. */
  fechaReporte: Fecha.nullable(),
  /** Período que cubre («Desde … hasta …»), ambos días incluidos. */
  desde: Fecha,
  hasta: Fecha,
  despacho: z.object({ codigo: z.string().nullable(), nombre: z.string().nullable() }),
  filas: z.array(FilaConsumoSchema),
  advertencias: z.array(z.string()),
});
export type ResultadoConsumos = z.infer<typeof ResultadoConsumosSchema>;

export function esReporteConsumos(lineas: readonly string[]): boolean {
  const t = sinAcentos(lineas.join('\n')).toLowerCase();
  return t.includes('rpt_bod0001') || t.includes('reporte de consumos de bodega');
}

const NUM = String.raw`(-?[\d,]+\.\d{3})`;
const reFila = new RegExp(String.raw`^(\d-\d{2}-\d{2}-\d{4}|\d{3}-\d{2}-\d{4})\s(.*?)\s?${NUM}\s${NUM}$`);

// «Página» llega con la tilde de varias formas según el PDF.
const ENCABEZADOS = [
  /^P.{1,2}gina\s\d+$/i,
  /^CAJA COSTARRICENSE/i,
  /^Fecha\s/i,
  /^Rpt_/i,
  /^Unidad Ej/i,
  /^Centro (de )?Salud/i,
  /^Despacho\s?:/i,
  /^Reporte de consumos/i,
  /^Desde\s/i,
  /^CODIGO\s+DESCRIPCION/i,
  /^DESPACHADA\s+PROMEDIO$/i,
];

const numero = (t: string) => Number.parseFloat(t.replaceAll(',', ''));

/** `30/11/2026` → `2026-11-30`; `null` si el día no existe. */
function fechaConBarras(texto: string): FechaISO | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null;
}

function leerPeriodo(lineas: readonly string[]): { desde: FechaISO; hasta: FechaISO } | null {
  for (const l of lineas) {
    const m = /^Desde\s+(\S+)\s+hasta\s+(\S+)$/i.exec(l);
    if (!m) continue;
    const desde = fechaConBarras(m[1]!);
    const hasta = fechaConBarras(m[2]!);
    return desde && hasta && desde <= hasta ? { desde, hasta } : null;
  }
  return null;
}

function leerFecha(lineas: readonly string[]): FechaISO | null {
  for (const l of lineas) {
    const m = /^Fecha\s+(\S+)$/i.exec(l);
    if (m) return fechaDeLote(m[1]!);
  }
  return null;
}

function leerDespacho(lineas: readonly string[]): { codigo: string | null; nombre: string | null } {
  for (const l of lineas) {
    const m = /^Despacho\s?:\s*(\d+)\s+(.+)$/i.exec(l);
    if (m) return { codigo: m[1] ?? null, nombre: m[2]?.trim() ?? null };
  }
  return { codigo: null, nombre: null };
}

const lista = (items: readonly string[]) => `${items.slice(0, 5).join(', ')}${items.length > 5 ? '…' : ''}`;

/** Filas cuyo promedio no sale del mismo divisor que las demás: señal de que alguna cantidad se leyó mal. */
function filasQueNoCuadran(filas: readonly FilaConsumo[]): string[] {
  const conPromedio = filas.flatMap((f) => (f.promedio === undefined ? [] : [{ ...f, promedio: f.promedio }]));
  const razones = conPromedio.filter((f) => f.promedio >= 1).map((f) => f.despachado / f.promedio).sort((a, b) => a - b);
  const divisor = razones[Math.floor(razones.length / 2)];
  if (divisor === undefined || divisor <= 0) return [];
  // El promedio viene redondeado, así que el divisor estimado no es exacto: se tolera 0.1 % (un dígito mal leído se
  // aparta muchísimo más).
  return conPromedio.filter((f) => Math.abs(f.despachado / divisor - f.promedio) > Math.max(0.011, Math.abs(f.promedio) * 0.001)).map((f) => f.codigo);
}

/**
 * Convierte las líneas del PDF en consumos por producto. Todo lo que no se pueda leer queda como advertencia.
 * @throws ErrorReporte si no es el reporte de consumos, no dice su período o no trae filas.
 */
export function parsearConsumos(lineas: readonly string[]): ResultadoConsumos {
  if (!esReporteConsumos(lineas)) throw new ErrorReporte('No reconozco este reporte de consumos de bodega (Rpt_Bod0001).');
  const periodo = leerPeriodo(lineas);
  if (!periodo) throw new ErrorReporte('No pude leer el período del reporte («Desde … hasta …»). Sin él no se puede calcular el consumo.');

  const porCodigo = new Map<string, FilaConsumo>();
  const repetidos: string[] = [];
  const negativos: string[] = [];
  const noReconocidas: string[] = [];

  for (const linea of lineas) {
    const m = reFila.exec(linea);
    const codigo = m ? parsearCodigo(m[1]!) : null;
    if (!m || !codigo) {
      if (!ENCABEZADOS.some((re) => re.test(linea))) noReconocidas.push(linea);
      continue;
    }
    let despachado = numero(m[3]!);
    if (despachado < 0) {
      negativos.push(codigo);
      despachado = 0;
    }
    const previo = porCodigo.get(codigo);
    if (previo) {
      repetidos.push(codigo);
      previo.despachado = Math.round((previo.despachado + despachado) * 1000) / 1000;
      previo.promedio = Math.round(((previo.promedio ?? 0) + numero(m[4]!)) * 1000) / 1000;
    } else {
      porCodigo.set(codigo, { codigo, descripcion: m[2]!.trim(), despachado, promedio: numero(m[4]!) });
    }
  }

  const filas = [...porCodigo.values()];
  if (filas.length === 0) throw new ErrorReporte('No encontré filas de consumo en el reporte.');

  const advertencias: string[] = [];
  if (noReconocidas.length > 0) {
    advertencias.push(`${noReconocidas.length} línea(s) del PDF no se pudieron leer y NO están en la vista previa: ${lista(noReconocidas.map((l) => `«${l}»`))}.`);
  }
  if (repetidos.length > 0) advertencias.push(`Códigos repetidos en el reporte (se sumaron): ${lista(repetidos)}.`);
  if (negativos.length > 0) advertencias.push(`Productos con despacho negativo (se toman como 0): ${lista(negativos)}.`);
  const dudosos = filasQueNoCuadran(filas.filter((f) => !negativos.includes(f.codigo)));
  if (dudosos.length > 0) advertencias.push(`${dudosos.length} producto(s) con un promedio que no corresponde a lo despachado, revísalos en el PDF: ${lista(dudosos)}.`);

  return ResultadoConsumosSchema.parse({
    tipo: 'consumosBodega',
    fechaReporte: leerFecha(lineas),
    ...periodo,
    despacho: leerDespacho(lineas),
    filas,
    advertencias,
  });
}
