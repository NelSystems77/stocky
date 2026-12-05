import { normalizarCodigo } from '@/lib/domain/codigos';
import type { LineaEnviada } from '@/lib/domain/pedidoReal';
import { ErrorReporte } from './tipos';

/**
 * Lector del **pedido que se envió al ALDI** (decisión del 5-dic-2026): «Pedido ordinario» y «Pedido psicotrópicos y
 * estupefacientes». Cada fila trae código, UD, descripción, cuota mensual del sistema de pedido y cantidad solicitada.
 * Es lo **pedido**, no lo que se despachará. La cuota de ese sistema **no se guarda** (varía mucho): solo se anota si la
 * cantidad quedó **topada** por ella. La primera hoja del ordinario («Muestra sin valor») no trae filas.
 */
export interface PedidoEnviadoLeido {
  /** `YYYY-MM`. */
  periodo: string;
  /** Fecha impresa más reciente (`YYYY-MM-DD`), si se lee. */
  fecha: string | null;
  /** Números de pedido que trae el archivo. */
  numeros: string[];
  lineas: LineaEnviada[];
}

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SETIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
// El sistema escribe `.750` sin cero delante.
const NUM = String.raw`([\d,]*\.\d{3})`;
const FILA = new RegExp(String.raw`^(\d-\d{2}-\d{2}-\d{4}|\d{3}-\d{2}-\d{4})\s+(\S{1,4})\s+.*?\s${NUM}\s${NUM}$`);
const EMPIEZA_CON_CODIGO = /^(\d-\d{2}-\d{2}-\d{4}|\d{3}-\d{2}-\d{4})\s/;
const numero = (t: string) => Number.parseFloat(t.replaceAll(',', ''));

const sinAcentos = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();

export function esPedidoEnviado(lineas: readonly string[]): boolean {
  const t = sinAcentos(lineas.join('\n'));
  return /PEDIDO (ORDINARIO|PSICOTROPICOS)/.test(t) && t.includes('SOLICITADA');
}

export function parsearPedidoEnviado(lineas: readonly string[]): PedidoEnviadoLeido {
  if (!esPedidoEnviado(lineas)) throw new ErrorReporte('Este PDF no es un pedido al ALDI (ordinario, psicotrópicos o estupefacientes).');
  const periodos = new Set<string>();
  const numeros = new Set<string>();
  const porCodigo = new Map<string, LineaEnviada>();
  let ilegibles = 0;
  let fecha: string | null = null;
  for (const linea of lineas) {
    const limpia = sinAcentos(linea);
    const p = /PERIODO:\s*([A-Z]+)-(\d{4})/.exec(limpia);
    if (p) {
      const mes = MESES.indexOf(p[1] === 'SEPTIEMBRE' ? 'SETIEMBRE' : p[1]!) + 1;
      if (mes > 0) periodos.add(`${p[2]}-${String(mes).padStart(2, '0')}`);
    }
    const d = /FECHA:?\s*(\d{2})\/(\d{2})\/(\d{4})/.exec(limpia);
    if (d) {
      const iso = `${d[3]}-${d[2]}-${d[1]}`;
      if (!fecha || iso > fecha) fecha = iso;
    }
    const n = /NO\.\s*PEDIDO:\s*(?:\d+\s+)?(\d{6,})/.exec(limpia);
    if (n) numeros.add(n[1]!);
    if (!EMPIEZA_CON_CODIGO.test(linea)) continue;
    const m = FILA.exec(linea);
    if (!m) {
      ilegibles++;
      continue;
    }
    const codigo = normalizarCodigo(m[1]!);
    const cuota = numero(m[3]!);
    const solicitado = numero(m[4]!);
    const previa = porCodigo.get(codigo);
    porCodigo.set(codigo, { codigo, ud: m[2]!.toUpperCase(), cantidad: solicitado + (previa?.cantidad ?? 0), topado: cuota > 0 && solicitado >= cuota - 0.001 });
  }
  // Mejor no guardar nada que comparar contra un pedido incompleto: daría «no pedido» a lo que sí se pidió.
  if (ilegibles > 0) throw new ErrorReporte(`No pude leer ${ilegibles} fila(s) del pedido. No se usa un pedido incompleto.`);
  if (periodos.size !== 1) throw new ErrorReporte('No pude saber de qué mes es el pedido.');
  if (porCodigo.size === 0) throw new ErrorReporte('El pedido no trae ningún producto.');
  return { periodo: [...periodos][0]!, fecha, numeros: [...numeros], lineas: [...porCodigo.values()] };
}
