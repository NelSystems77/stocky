import { compararCodigos } from './codigos';
import { esDiaLaborable, segundoSabado, sumarDias } from './calendario';
import { trasladosPendientes, type RegistroTraslado } from './traslados';
import type { FechaISO } from './types';
import { deUnidadesBase, TABLA_UD_INICIAL, type TablaUD } from './unidades';

/**
 * Pedido al ALDI (almacén que abastece al 771): propuesta para reponer las existencias, con el método del libro de Excel
 * «Pedido» (decisión del 5-dic-2026). Todo en **unidades base** salvo `cantidad`, que va en la UD del producto (CN,
 * FC…) y siempre en números enteros.
 *
 *   consumo del período = consumo mensual (últimos 3 meses) × días del período ÷ 30
 *   proyección          = existencia − consumo del período   (lo que quedará al llegar; puede ser negativa)
 *   objetivo            = consumo del período × factor
 *   a pedir             = objetivo − proyección − lo que viene en camino, hacia arriba a la UD entera
 *
 * La cuota **no es tope** (muchas están desactualizadas): solo se marca la línea cuyo objetivo la pasa.
 *
 * Un producto marcado en **desabasto** no se calcula con su consumo (estuvo en 0): objetivo = cuota × factor (la cuota
 * escrita a mano o la de SIFA), menos la existencia y lo que viene en camino. Sin cuota no se calcula.
 *
 * Un producto **en 0, con cuota y sin consumo** entra hasta la cuota y queda marcado **para revisar**. Sin consumo y con
 * existencia no se pide. Cada producto puede tener un **factor propio** que reemplaza al del pedido.
 *
 * Aparte del cálculo, se avisa lo que **no llega al próximo ingreso** (la existencia no cubre el consumo hasta entonces):
 * esta compra no llega a tiempo y hace falta un pedido extraordinario o un traslado (regla A3). El aviso no cambia
 * ninguna cantidad.
 */

/** Factores habituales; cualquier número mayor que 0 hasta `FACTOR_MAXIMO` también vale. */
export const FACTORES_ALDI = [1.25, 1.5, 2] as const;
export const FACTOR_MAXIMO = 10;

/** Períodos habituales en días; cualquier entero de 1 a `DIAS_MAXIMOS` también vale. */
export const DIAS_MES = 30;
export const PERIODOS_ALDI = [
  { dias: DIAS_MES, etiqueta: 'Mensual' },
  { dias: 15, etiqueta: '15 días' },
  { dias: 7, etiqueta: '1 semana' },
] as const;
/** El consumo del pedido es el promedio de los últimos 3 meses cargados (así lo hace el libro: total ÷ 3). */
export const DIAS_VENTANA_PEDIDO = 92;
export const MESES_VENTANA_PEDIDO = 3;
export const DIAS_MAXIMOS = 90;

export interface ParametrosAldi {
  factor: number;
  /** Días calendario que cubre el pedido. */
  dias: number;
}

export type Resultado<T> = { ok: true; valor: T } | { ok: false; error: string };

export function validarParametrosAldi(p: ParametrosAldi): Resultado<ParametrosAldi> {
  if (!Number.isFinite(p.factor) || p.factor <= 0 || p.factor > FACTOR_MAXIMO) {
    return { ok: false, error: `El factor debe ser mayor que 0 y no pasar de ${FACTOR_MAXIMO} (ej. 1.25, 1.5 o 2).` };
  }
  if (!Number.isInteger(p.dias) || p.dias < 1 || p.dias > DIAS_MAXIMOS) {
    return { ok: false, error: `El período debe ser un número entero de días, de 1 a ${DIAS_MAXIMOS}.` };
  }
  return { ok: true, valor: { factor: Math.round(p.factor * 1e6) / 1e6, dias: p.dias } };
}

/** Texto del período: «mensual», «15 días»… */
export function etiquetaPeriodo(dias: number): string {
  return dias === DIAS_MES ? 'mensual' : `${dias} ${dias === 1 ? 'día' : 'días'}`;
}

export interface ProductoAldi {
  codigo: string;
  descripcion: string;
  ud: string;
  /** Unidades base: la cuota de SIFA. */
  cuota?: number;
  existencia?: number;
  /** Unidades base en un mes (promedio de los últimos 3 meses). `null` o sin dato = sin consumo cargado. */
  consumoMensual?: number | null;
  /** Presente si está marcado en desabasto; `cuota` es la escrita a mano (unidades base), si la hay. */
  desabasto?: { cuota: number | null } | undefined;
  /** Unidades base por día hábil: solo para el aviso de lo que no llega al ingreso. */
  consumoDiario?: number | null;
  /** Días hábiles desde la fecha de la existencia hasta el próximo ingreso. Sin dato no se evalúa el aviso. */
  diasAlIngreso?: number | undefined;
  /** Unidades base en traslados de recepción por recibir. */
  enCamino?: number | undefined;
  /** Factor propio de este producto; sin él se usa el del pedido. */
  factor?: number | undefined;
}

/** La existencia no alcanza hasta el próximo ingreso. */
export interface FaltaAntesDelIngreso {
  /** Días hábiles que alcanza la existencia (0 = ya está en 0). */
  cobertura: number;
  /** Días hábiles que faltan para el ingreso. */
  diasAlIngreso: number;
}

/** `null` si alcanza, si no hay consumo o si no se sabe cuánto falta para el ingreso. */
export function faltaAntesDelIngreso(existencia: number, consumoDiario: number | null | undefined, diasAlIngreso: number | undefined): FaltaAntesDelIngreso | null {
  if (!consumoDiario || consumoDiario <= 0 || !diasAlIngreso || diasAlIngreso <= 0) return null;
  const cobertura = Math.max(0, existencia) / consumoDiario;
  return cobertura < diasAlIngreso ? { cobertura: redondear(cobertura), diasAlIngreso } : null;
}

/** «En 0…» o «Se acaba antes del ingreso…», para la pantalla y los reportes. */
export function textoFaltaAntes(f: FaltaAntesDelIngreso): string {
  if (f.cobertura <= 0) return 'En 0 hasta el ingreso';
  const dias = Math.floor(f.cobertura);
  const alcanza = dias < 1 ? 'menos de 1 día hábil' : `${dias} ${dias === 1 ? 'día hábil' : 'días hábiles'}`;
  return `Se acaba antes del ingreso: alcanza ${alcanza} y faltan ${f.diasAlIngreso}`;
}

/** En qué se basó el objetivo de una línea. */
export type CriterioAldi =
  /** Consumo del período × factor. */
  | 'consumo'
  /** Igual, en un producto sin cuota en SIFA. */
  | 'sinCuota'
  /** Marcado en desabasto: cuota × factor. */
  | 'desabasto'
  /** En 0, con cuota y sin consumo: se propone hasta la cuota para que la persona lo revise. */
  | 'agotadoSinConsumo'
  /** Solo en pedidos guardados con el método anterior. */
  | 'limitadaPorCuota'
  | 'sinConsumo';

export interface LineaAldi {
  codigo: string;
  descripcion: string;
  ud: string;
  /** Unidades base; `0` si no tiene cuota. En desabasto, la usada para calcular. */
  cuota: number;
  existencia: number;
  /** Consumo esperado del período (unidades base); `null` sin consumo cargado. Ausente en pedidos de la primera versión. */
  consumo?: number | null;
  /** Nivel al que se quiere llegar (unidades base). */
  objetivo: number;
  /** En qué se basó el objetivo. Ausente en pedidos guardados con la primera versión de la fórmula. */
  criterio?: CriterioAldi;
  /** Lo que sugiere el cálculo, en la UD del producto (entero). */
  calculada: number;
  /** Lo que se pide, en la UD del producto (entero): lo calculado, o lo que la persona ajustó a mano. */
  cantidad: number;
  /** Presente si la existencia no alcanza hasta el próximo ingreso. */
  antesDelIngreso?: FaltaAntesDelIngreso;
  /** Unidades base que venían en camino y se descontaron. */
  enCamino?: number;
  /** Factor propio usado en esta línea. */
  factorPropio?: number;
  /** El objetivo pasa la cuota de SIFA (solo avisa). */
  sobreCuota?: boolean;
  /** Solo en pedidos guardados con el método anterior. */
  pasaCuota?: boolean;
}

const redondear = (n: number) => Math.round(n * 1e6) / 1e6;

/** Un factor propio válido (mayor que 0 y hasta `FACTOR_MAXIMO`); si no, `null`. */
export function factorPropio(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) && valor > 0 && valor <= FACTOR_MAXIMO ? redondear(valor) : null;
}

/** Factores propios guardados (`ajustes.factoresAldi`: código → factor); lo inválido se descarta. */
export function normalizarFactores(valor: unknown): Record<string, number> {
  const salida: Record<string, number> = {};
  if (typeof valor !== 'object' || valor === null) return salida;
  for (const [codigo, f] of Object.entries(valor)) {
    const n = factorPropio(f);
    if (n !== null) salida[codigo] = n;
  }
  return salida;
}

export interface EnCamino {
  /** Unidades base en total. */
  cantidad: number;
  traslados: { ordenSAP: string; unidad: string; fecha: FechaISO; cantidad: number }[];
}

/** Lo que viene en camino por producto: los traslados de **recepción** que siguen pendientes por llegar. */
export function enCaminoPorCodigo(traslados: readonly RegistroTraslado[]): Map<string, EnCamino> {
  const mapa = new Map<string, EnCamino>();
  for (const t of trasladosPendientes(traslados)) {
    if (t.tipo !== 'recepcion') continue;
    for (const i of t.items) {
      const previo = mapa.get(i.codigo) ?? { cantidad: 0, traslados: [] };
      previo.cantidad = redondear(previo.cantidad + i.cantidad);
      previo.traslados.push({ ordenSAP: t.ordenSAP, unidad: t.unidad, fecha: t.fecha, cantidad: i.cantidad });
      mapa.set(i.codigo, previo);
    }
  }
  return mapa;
}

/** El pedido se hace entre 15 y 9 días naturales antes del ingreso (decisión del 30-nov-2026). */
export const DIAS_APERTURA_ALDI = 15;
export const DIAS_LIMITE_ALDI = 9;
/** Id fijo del recordatorio en Agenda → Pedidos, para no duplicarlo. */
export const ID_RECORDATORIO_ALDI = 'sug-pedido-aldi';

export interface VentanaPedidoAldi {
  /** Segundo sábado en que se recibe. */
  ingreso: FechaISO;
  /** Primer día para hacer el pedido. */
  desde: FechaISO;
  /** Último día (si no es hábil, el hábil anterior). */
  limite: FechaISO;
  abierta: boolean;
}

/** La ventana abierta hoy o, si ya pasó, la del ingreso siguiente. */
export function ventanaPedidoAldi(hoy: FechaISO, feriados: readonly FechaISO[] = []): VentanaPedidoAldi {
  let [anio, mes] = hoy.split('-').map(Number) as [number, number];
  for (;;) {
    const ingreso = segundoSabado(anio, mes);
    let limite = sumarDias(ingreso, -DIAS_LIMITE_ALDI);
    while (!esDiaLaborable(limite, feriados)) limite = sumarDias(limite, -1);
    if (limite >= hoy) {
      const desde = sumarDias(ingreso, -DIAS_APERTURA_ALDI);
      return { ingreso, desde, limite, abierta: hoy >= desde };
    }
    [anio, mes] = mes === 12 ? [anio + 1, 1] : [anio, mes + 1];
  }
}

/** Cantidad a pedir en la UD del producto (entero, hacia arriba); `0` si la existencia ya llega al objetivo. */
export function cantidadAPedir(disponible: number, objetivo: number, ud: string, tabla: TablaUD = TABLA_UD_INICIAL): number {
  const falta = redondear(objetivo - disponible);
  if (falta <= 0) return 0;
  return Math.ceil(deUnidadesBase(falta, ud, tabla));
}

/** Por qué un producto no entró al pedido. */
export type MotivoOmitido = 'sinCuota' | 'sinExistencia' | 'sinConsumo' | 'sinMovimiento' | 'yaCubierto' | 'desabastoSinCuota';

export const ETIQUETA_OMITIDO: Record<MotivoOmitido, string> = {
  desabastoSinCuota: 'Desabasto sin cuota',
  sinCuota: 'Sin cuota ni consumo',
  sinExistencia: 'Sin existencia en el reporte',
  sinConsumo: 'Sin consumo cargado',
  sinMovimiento: 'Sin movimiento (consumo 0)',
  yaCubierto: 'Ya cubierto',
};

/** Un producto que no entró al pedido, para que la persona pueda comprobar que debe quedar fuera. */
export interface OmitidoAldi {
  codigo: string;
  descripcion: string;
  ud: string;
  motivo: MotivoOmitido;
  /** Unidades base; ausentes si el reporte no las trae. */
  cuota?: number;
  existencia?: number;
  /** Presente si, aun sin entrar al pedido, no alcanza hasta el próximo ingreso. */
  antesDelIngreso?: FaltaAntesDelIngreso;
  /** Unidades base en camino (puede ser la razón de que ya esté cubierto). */
  enCamino?: number;
  /** Solo en «ya cubierto»: lo que daría el cálculo, en la UD del producto (0 o negativo), como en el libro. */
  aPedir?: number;
  consumo?: number | null;
  objetivo?: number;
}

export interface PedidoCalculado {
  lineas: LineaAldi[];
  /** Todo lo que no entró y por qué. */
  omitidos: OmitidoAldi[];
  /** Cuántos omitidos hay por motivo. */
  cuentas: Record<MotivoOmitido, number>;
}

/** Arma la propuesta de pedido, ordenada por código. Las líneas en 0 no aparecen. */
export function calcularPedidoAldi(productos: readonly ProductoAldi[], p: ParametrosAldi, tabla: TablaUD = TABLA_UD_INICIAL): PedidoCalculado {
  const r: PedidoCalculado = { lineas: [], omitidos: [], cuentas: { desabastoSinCuota: 0, sinCuota: 0, sinExistencia: 0, sinConsumo: 0, sinMovimiento: 0, yaCubierto: 0 } };
  const meses = p.dias / DIAS_MES;
  const aviso = (x: ProductoAldi) => {
    const f = x.existencia === undefined ? null : faltaAntesDelIngreso(x.existencia, x.consumoDiario, x.diasAlIngreso);
    return f ? { antesDelIngreso: f } : {};
  };
  const camino = (x: ProductoAldi) => (x.enCamino && x.enCamino > 0 ? { enCamino: redondear(x.enCamino) } : {});
  const omitir = (x: ProductoAldi, motivo: MotivoOmitido, extra: Pick<OmitidoAldi, 'aPedir' | 'consumo' | 'objetivo'> = {}) => {
    r.cuentas[motivo]++;
    r.omitidos.push({ codigo: x.codigo, descripcion: x.descripcion, ud: x.ud, motivo, ...(x.cuota === undefined ? {} : { cuota: x.cuota }), ...(x.existencia === undefined ? {} : { existencia: x.existencia }), ...aviso(x), ...camino(x), ...extra });
  };
  for (const x of productos) {
    const mensual = x.consumoMensual ?? null;
    const cuota = x.cuota !== undefined && x.cuota > 0 ? x.cuota : null;
    const cuotaDesabasto = x.desabasto ? (x.desabasto.cuota ?? cuota) : null;
    if (x.existencia === undefined) {
      omitir(x, 'sinExistencia');
      continue;
    }
    const propio = factorPropio(x.factor);
    const factor = propio ?? p.factor;
    const consumo = mensual === null ? null : redondear(mensual * meses);
    let objetivo: number;
    /** Lo que habrá cuando llegue el pedido, sin contar lo que viene en camino. */
    let disponible = x.existencia;
    let criterio: CriterioAldi;
    if (x.desabasto) {
      if (cuotaDesabasto === null) {
        omitir(x, 'desabastoSinCuota');
        continue;
      }
      objetivo = cuotaDesabasto * factor * meses;
      criterio = 'desabasto';
    } else if (consumo !== null && consumo > 0) {
      objetivo = consumo * factor;
      disponible = x.existencia - consumo;
      criterio = cuota === null ? 'sinCuota' : 'consumo';
    } else if (cuota !== null && x.existencia <= 0) {
      objetivo = cuota;
      criterio = 'agotadoSinConsumo';
    } else {
      omitir(x, cuota === null && consumo === null ? 'sinCuota' : consumo === null ? 'sinConsumo' : 'sinMovimiento');
      continue;
    }
    objetivo = redondear(objetivo);
    const calculada = cantidadAPedir(disponible + (camino(x).enCamino ?? 0), objetivo, x.ud, tabla);
    if (calculada === 0) {
      const sobra = Math.ceil(deUnidadesBase(redondear(objetivo - disponible - (camino(x).enCamino ?? 0)), x.ud, tabla)) || 0;
      omitir(x, 'yaCubierto', { aPedir: sobra, consumo, objetivo });
      continue;
    }
    const sobreCuota = criterio === 'consumo' && cuota !== null && objetivo > cuota;
    r.lineas.push({
      codigo: x.codigo,
      descripcion: x.descripcion,
      ud: x.ud,
      cuota: (criterio === 'desabasto' ? cuotaDesabasto : cuota) ?? 0,
      existencia: x.existencia,
      consumo,
      objetivo,
      criterio,
      calculada,
      cantidad: calculada,
      ...aviso(x),
      ...camino(x),
      ...(sobreCuota ? { sobreCuota } : {}),
      ...(propio === null || criterio === 'agotadoSinConsumo' ? {} : { factorPropio: propio }),
    });
  }
  r.lineas.sort((a, b) => compararCodigos(a.codigo, b.codigo));
  r.omitidos.sort((a, b) => compararCodigos(a.codigo, b.codigo));
  return r;
}

/** Cantidad que la persona escribió a mano: entero de 0 en adelante. `null` si no es válida (se ignora). */
export function leerCantidadAjustada(texto: string): number | null {
  const t = texto.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) ? n : null;
}

/** Aplica los ajustes a mano (código → texto) a las líneas calculadas. Una cantidad en 0 saca la línea del pedido. */
export function aplicarAjustes(lineas: readonly LineaAldi[], ajustes: Readonly<Record<string, string>>): LineaAldi[] {
  const salida: LineaAldi[] = [];
  for (const l of lineas) {
    const n = ajustes[l.codigo] === undefined ? null : leerCantidadAjustada(ajustes[l.codigo] ?? '');
    const cantidad = n ?? l.calculada;
    if (cantidad > 0) salida.push({ ...l, cantidad });
  }
  return salida;
}

export interface ResumenAldi {
  productos: number;
  /** Líneas cuya cantidad la persona cambió respecto de lo calculado. */
  ajustadas: number;
  /** Líneas cuyo objetivo pasa la cuota (posible cuota desactualizada). */
  sobreCuota: number;
  /** Líneas de productos marcados en desabasto. */
  desabasto: number;
  /** Líneas de productos sin cuota en SIFA. */
  sinCuota: number;
  /** Líneas en 0 y sin consumo, propuestas hasta la cuota: hay que revisarlas. */
  porRevisar: number;
  /** Líneas cuya existencia no alcanza hasta el próximo ingreso. */
  antesDelIngreso: number;
  /** Líneas a las que se les descontó producto en camino. */
  enCamino: number;
  /** Líneas calculadas con un factor propio. */
  factorPropio: number;
}

export function resumenPedidoAldi(lineas: readonly LineaAldi[]): ResumenAldi {
  return {
    productos: lineas.length,
    ajustadas: lineas.filter((l) => l.cantidad !== l.calculada).length,
    sobreCuota: lineas.filter((l) => l.sobreCuota).length,
    desabasto: lineas.filter((l) => l.criterio === 'desabasto').length,
    sinCuota: lineas.filter((l) => l.criterio === 'sinCuota').length,
    porRevisar: lineas.filter((l) => l.criterio === 'agotadoSinConsumo').length,
    antesDelIngreso: lineas.filter((l) => l.antesDelIngreso).length,
    enCamino: lineas.filter((l) => l.enCamino).length,
    factorPropio: lineas.filter((l) => l.factorPropio).length,
  };
}
