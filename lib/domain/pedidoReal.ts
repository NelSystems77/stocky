import { deUnidadesBase } from './unidades';

/**
 * El pedido **realmente enviado** al ALDI contra lo que propone Stocky (decisión del 5-dic-2026). Cantidades en la UD
 * del producto. Lo que no se pidió, lo topado por el sistema de pedido y lo pedido de menos son la lista para **valorar
 * un extra pedido**, primero lo que antes se acaba. Stocky solo avisa: la persona decide.
 */
export interface LineaEnviada {
  codigo: string;
  ud: string;
  cantidad: number;
  /** La cantidad llegó al máximo que dejaba pedir el sistema. */
  topado: boolean;
}

/** Lo que Stocky proponía, congelado al importar. */
export interface LineaPropuesta {
  codigo: string;
  descripcion: string;
  ud: string;
  cantidad: number;
  /** Unidades base. */
  existencia: number;
  /** Consumo mensual en unidades base; `null` sin consumo. */
  consumo: number | null;
  /** En 0 y sin consumo: Stocky solo la proponía para revisarla. */
  revisar?: boolean;
}

export type EstadoLinea = 'noPedido' | 'topado' | 'menos' | 'similar' | 'mas' | 'noPropuesto' | 'revisar';

export const ETIQUETA_ESTADO: Record<EstadoLinea, string> = {
  noPedido: 'No se pidió',
  topado: 'Topado por el sistema',
  menos: 'Pedido de menos',
  similar: 'Parecido',
  mas: 'Pedido de más',
  noPropuesto: 'Stocky no lo proponía',
  revisar: 'En 0 sin consumo: revisar',
};

export const ORDEN_ESTADOS: readonly EstadoLinea[] = ['noPedido', 'topado', 'menos', 'mas', 'similar', 'noPropuesto', 'revisar'];
/** Los que conviene valorar para un extra pedido. */
export const ESTADOS_EXTRA: readonly EstadoLinea[] = ['noPedido', 'topado', 'menos'];
/** Diferencia que se considera «parecido» (redondeos a caja). */
const TOLERANCIA = 0.05;

export interface Comparacion {
  codigo: string;
  descripcion: string;
  ud: string;
  estado: EstadoLinea;
  propuesto: number;
  pedido: number;
  /** Lo que faltó para llegar a lo propuesto (0 si no faltó). */
  falta: number;
  /** Meses que alcanza la existencia; `null` sin consumo. */
  abasto: number | null;
  existencia: number | null;
}

/** `descripciones`: para lo pedido que Stocky no proponía. */
export function compararPedido(
  propuestas: readonly LineaPropuesta[],
  enviadas: readonly LineaEnviada[],
  descripciones: ReadonlyMap<string, string> = new Map(),
): Comparacion[] {
  const enviado = new Map(enviadas.map((l) => [l.codigo, l]));
  const salida: Comparacion[] = propuestas.map((p) => {
    const e = enviado.get(p.codigo);
    enviado.delete(p.codigo);
    const pedido = e?.cantidad ?? 0;
    const estado: EstadoLinea = !e || pedido <= 0 ? (p.revisar ? 'revisar' : 'noPedido') : pedido < p.cantidad * (1 - TOLERANCIA) ? (e.topado ? 'topado' : 'menos') : pedido > p.cantidad * (1 + TOLERANCIA) ? 'mas' : 'similar';
    return {
      codigo: p.codigo,
      descripcion: p.descripcion,
      ud: p.ud,
      estado,
      propuesto: p.cantidad,
      pedido,
      falta: Math.max(0, Math.ceil(p.cantidad - pedido - 1e-9)),
      abasto: p.consumo && p.consumo > 0 ? Math.round((p.existencia / p.consumo) * 100) / 100 : null,
      existencia: deUnidadesBase(p.existencia, p.ud),
    };
  });
  for (const e of enviado.values()) {
    salida.push({ codigo: e.codigo, descripcion: descripciones.get(e.codigo) ?? '', ud: e.ud, estado: 'noPropuesto', propuesto: 0, pedido: e.cantidad, falta: 0, abasto: null, existencia: null });
  }
  // Primero lo que antes se acaba; sin consumo al final.
  return salida.sort((a, b) => ORDEN_ESTADOS.indexOf(a.estado) - ORDEN_ESTADOS.indexOf(b.estado) || (a.abasto ?? Infinity) - (b.abasto ?? Infinity) || a.codigo.localeCompare(b.codigo));
}

/** La lista del extra pedido: lo que faltó, todo junto y por urgencia. */
export function paraExtraPedido(filas: readonly Comparacion[]): Comparacion[] {
  return filas
    .filter((f) => ESTADOS_EXTRA.includes(f.estado))
    .toSorted((a, b) => (a.abasto ?? Infinity) - (b.abasto ?? Infinity) || a.codigo.localeCompare(b.codigo));
}

/** Une varios archivos del mismo mes: un producto que venga de nuevo reemplaza al anterior (se reimportó). */
export function unirEnviadas(anteriores: readonly LineaEnviada[], nuevas: readonly LineaEnviada[]): LineaEnviada[] {
  const mapa = new Map(anteriores.map((l) => [l.codigo, l]));
  for (const l of nuevas) mapa.set(l.codigo, l);
  return [...mapa.values()].sort((a, b) => a.codigo.localeCompare(b.codigo));
}
