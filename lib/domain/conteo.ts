import { compararCodigos } from './codigos';
import { formatearNumero } from './formato';
import { idLote } from './lotes';
import type { FechaISO } from './types';
import { deUnidadesBase, type TablaUD, TABLA_UD_INICIAL } from './unidades';

/**
 * Conteo físico contra SIFA (CLAUDE.md §13). Todo en **unidades base**: la persona escribe unidades sueltas
 * (`20000`) y la pantalla las muestra en la UD del producto (`200 CN`).
 *
 * Se cuenta **por producto** o **por lote**. En un conteo por lote cada renglón es un lote (código, número y vencimiento)
 * y los productos sin ningún lote cargado van en un renglón propio con la existencia total.
 */

export type ModoConteo = 'producto' | 'lote';

export interface ProductoFoto {
  descripcion: string;
  ud: string;
  /** Existencia que decía SIFA al iniciar el conteo (unidades base). */
  sifa: number;
  /** Solo en los renglones de lote: ahí la clave no es el código, así que se guarda aparte. */
  codigo?: string;
  lote?: string;
  vence?: FechaISO;
}

/**
 * Foto de SIFA congelada al iniciar: importar otro reporte después no la cambia. La clave de cada renglón es la de
 * `claveDeLinea`: el código del producto, o el id del lote.
 */
export type FotoSifa = Record<string, ProductoFoto>;

/** Lo contado de un renglón. Solo existe si ya se contó (un renglón sin línea está «sin contar», no en 0). */
export interface LineaConteo {
  codigo: string;
  /** Unidades base. */
  contado: number;
  observacion: string;
  /** Solo si lo contado no estaba en SIFA: su descripción y UD, para poder mostrarlo. */
  fueraDeSifa?: { descripcion: string; ud: string };
  /** Solo si se contó un lote. */
  lote?: string;
  vence?: FechaISO;
}

/** Identifica un renglón del conteo (y el documento donde se guarda lo contado). */
export function claveDeLinea(l: { codigo: string; lote?: string | null; vence?: FechaISO | null }): string {
  return l.lote && l.vence ? idLote(l.codigo, l.lote, l.vence) : l.codigo;
}

export type EstadoLinea = 'sinContar' | 'coincide' | 'falta' | 'sobra';

export interface FilaConteo {
  clave: string;
  codigo: string;
  /** `null` en un renglón sin lote. */
  lote: string | null;
  vence: FechaISO | null;
  descripcion: string;
  ud: string;
  sifa: number;
  /** `null` = sin contar. */
  contado: number | null;
  /** Contado − SIFA en unidades base (negativa si falta producto). `null` si está sin contar. */
  diferencia: number | null;
  estado: EstadoLinea;
  observacion: string;
  fueraDeSifa: boolean;
}

export type Resultado<T> = { ok: true; valor: T } | { ok: false; error: string };

const redondear = (n: number) => Math.round(n * 1e6) / 1e6;

/** Lo que la persona escribió (unidades sueltas) → unidades base. Acepta decimales (`20050`); no negativos. */
export function validarContado(sueltas: number): Resultado<number> {
  if (!Number.isFinite(sueltas) || sueltas < 0) return { ok: false, error: 'La cantidad contada no puede ser negativa.' };
  return { ok: true, valor: redondear(sueltas) };
}

/**
 * Lee lo que la persona escribió en el campo de cantidad. Acepta `20000`, `20 000`, `20.000` (miles) y decimales con
 * coma o punto (`0,5`, `0.5`). `null` si no es una cantidad válida o es negativa. Un punto seguido de exactamente tres
 * dígitos se toma como separador de miles (`20.050` = 20050): para decimales usa coma.
 */
export function leerCantidad(texto: string): number | null {
  const t = texto.trim();
  if (t === '') return null;
  const conMiles = /^\d{1,3}([.\s]\d{3})+(,\d+)?$/.test(t);
  const limpio = conMiles ? t.replace(/[.\s]/g, '').replace(',', '.') : t.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(limpio)) return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

/** Existencia de SIFA que entra a la foto (los reportes sin existencia cuentan como 0). */
export interface ExistenciaFoto {
  codigo: string;
  descripcion: string;
  ud: string;
  existencia?: number;
}

/** Congela la existencia de SIFA. Con `codigos` se cuenta solo esa lista; sin ella, todos los productos. */
export function crearFoto(existencias: readonly ExistenciaFoto[], codigos?: ReadonlySet<string>): FotoSifa {
  const foto: FotoSifa = {};
  for (const e of existencias) {
    if (codigos && !codigos.has(e.codigo)) continue;
    foto[e.codigo] = { descripcion: e.descripcion, ud: e.ud, sifa: e.existencia ?? 0 };
  }
  return foto;
}

/** Lote guardado que puede entrar a la foto de un conteo por lote (cantidad en unidades base). */
export interface LoteFoto {
  codigo: string;
  descripcion: string;
  ud: string;
  lote: string;
  vence: FechaISO;
  cantidad: number;
  estado: string;
}

/**
 * Foto para contar por lote: un renglón por cada lote con existencia en la última carga de lotes (también los vencidos y
 * gestionados: SIFA los sigue teniendo) y, para los productos sin ningún lote, un renglón con su existencia total.
 * El nombre y la UD salen de las existencias cuando el producto está en ellas (el reporte de lotes puede cortarlos).
 */
export function crearFotoLotes(existencias: readonly ExistenciaFoto[], lotes: readonly LoteFoto[], codigos?: ReadonlySet<string>): FotoSifa {
  const porCodigo = new Map(existencias.map((e) => [e.codigo, e]));
  const foto: FotoSifa = {};
  const conLote = new Set<string>();
  for (const l of lotes) {
    if (l.estado === 'agotado' || l.cantidad <= 0) continue;
    if (codigos && !codigos.has(l.codigo)) continue;
    conLote.add(l.codigo);
    const e = porCodigo.get(l.codigo);
    const clave = claveDeLinea(l);
    foto[clave] = {
      codigo: l.codigo,
      descripcion: e?.descripcion ?? l.descripcion,
      ud: e?.ud ?? l.ud,
      lote: l.lote,
      vence: l.vence,
      sifa: redondear((foto[clave]?.sifa ?? 0) + l.cantidad),
    };
  }
  for (const [codigo, p] of Object.entries(crearFoto(existencias, codigos))) {
    if (!conLote.has(codigo)) foto[codigo] = p;
  }
  return foto;
}

/** Contado − SIFA en unidades base. `null` si el producto no se ha contado. */
export function diferenciaConteo(sifa: number, contado: number | null): number | null {
  return contado === null ? null : redondear(contado - sifa);
}

export function estadoDe(diferencia: number | null): EstadoLinea {
  if (diferencia === null) return 'sinContar';
  if (diferencia < 0) return 'falta';
  return diferencia > 0 ? 'sobra' : 'coincide';
}

/**
 * Una fila por renglón de la foto, más lo contado que no estaba en SIFA (con SIFA = 0, todo lo contado sobra).
 * Ordenadas por código; los lotes de un producto, por vencimiento.
 */
export function filasConteo(foto: FotoSifa, lineas: readonly LineaConteo[]): FilaConteo[] {
  const porClave = new Map(lineas.map((l) => [claveDeLinea(l), l]));
  const filas: FilaConteo[] = [];
  for (const [clave, p] of Object.entries(foto)) {
    const linea = porClave.get(clave);
    const contado = linea ? linea.contado : null;
    const diferencia = diferenciaConteo(p.sifa, contado);
    filas.push({
      clave,
      codigo: p.codigo ?? clave,
      lote: p.lote ?? null,
      vence: p.vence ?? null,
      descripcion: p.descripcion,
      ud: p.ud,
      sifa: p.sifa,
      contado,
      diferencia,
      estado: estadoDe(diferencia),
      observacion: linea?.observacion ?? '',
      fueraDeSifa: false,
    });
  }
  for (const [clave, l] of porClave) {
    if (foto[clave] !== undefined) continue;
    const diferencia = diferenciaConteo(0, l.contado);
    filas.push({
      clave,
      codigo: l.codigo,
      lote: l.lote ?? null,
      vence: l.vence ?? null,
      descripcion: l.fueraDeSifa?.descripcion ?? l.codigo,
      ud: l.fueraDeSifa?.ud ?? '',
      sifa: 0,
      contado: l.contado,
      diferencia,
      estado: estadoDe(diferencia),
      observacion: l.observacion,
      fueraDeSifa: true,
    });
  }
  return filas.sort(
    (a, b) => compararCodigos(a.codigo, b.codigo) || (a.vence ?? '').localeCompare(b.vence ?? '') || (a.lote ?? '').localeCompare(b.lote ?? ''),
  );
}

export interface GrupoConteo {
  codigo: string;
  descripcion: string;
  ud: string;
  filas: FilaConteo[];
  /** Suma de SIFA de sus renglones (unidades base). */
  sifa: number;
  /** Suma de lo contado hasta ahora; `null` si no se ha contado nada. */
  contado: number | null;
  /** Renglones sin contar. */
  pendientes: number;
  /** Solo cuando está todo contado: con renglones pendientes el total engañaría. */
  diferencia: number | null;
}

/** Agrupa las filas por producto, en el orden en que vienen. */
export function gruposPorProducto(filas: readonly FilaConteo[]): GrupoConteo[] {
  const mapa = new Map<string, GrupoConteo>();
  for (const f of filas) {
    let g = mapa.get(f.codigo);
    if (!g) {
      g = { codigo: f.codigo, descripcion: f.descripcion, ud: f.ud, filas: [], sifa: 0, contado: null, pendientes: 0, diferencia: null };
      mapa.set(f.codigo, g);
    }
    g.filas.push(f);
    g.sifa = redondear(g.sifa + f.sifa);
    if (f.contado === null) g.pendientes++;
    else g.contado = redondear((g.contado ?? 0) + f.contado);
  }
  for (const g of mapa.values()) g.diferencia = g.pendientes === 0 ? diferenciaConteo(g.sifa, g.contado) : null;
  return [...mapa.values()];
}

/** Valida un lote hallado en el estante que no está en el conteo. El número se compara sin distinguir mayúsculas. */
export function validarLoteNuevo(lote: string, vence: string, delProducto: readonly FilaConteo[]): Resultado<{ lote: string; vence: FechaISO }> {
  const numero = lote.trim().toUpperCase();
  if (numero === '') return { ok: false, error: 'Escribe el número de lote.' };
  if (numero.length > 60) return { ok: false, error: 'El número de lote es demasiado largo.' };
  const fecha = new Date(`${vence}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(vence) || Number.isNaN(fecha.getTime()) || !fecha.toISOString().startsWith(vence)) {
    return { ok: false, error: 'Escribe la fecha de vencimiento.' };
  }
  if (delProducto.some((f) => f.lote?.trim().toUpperCase() === numero && f.vence === vence)) {
    return { ok: false, error: 'Ese lote ya está en el conteo: búscalo en la lista.' };
  }
  return { ok: true, valor: { lote: numero, vence } };
}

/** `-50 CN`, `+12 CN`, `0`; `—` si está sin contar. El signo `-` marca lo que falta. */
export function formatearDiferencia(diferencia: number | null, ud: string, tabla: TablaUD = TABLA_UD_INICIAL): string {
  if (diferencia === null) return '—';
  if (diferencia === 0) return '0';
  const n = deUnidadesBase(Math.abs(diferencia), ud, tabla);
  return `${diferencia < 0 ? '-' : '+'}${formatearNumero(n)}${ud ? ` ${ud}` : ''}`;
}

/** Cantidad en la UD del producto: `20000` + `CN` → `200 CN`. */
export function formatearCantidad(base: number | null, ud: string, tabla: TablaUD = TABLA_UD_INICIAL): string {
  if (base === null) return '—';
  return `${formatearNumero(deUnidadesBase(base, ud, tabla))}${ud ? ` ${ud}` : ''}`;
}

export interface ResumenConteo {
  productos: number;
  contados: number;
  sinContar: number;
  conDiferencia: number;
  faltantes: number;
  sobrantes: number;
}

export function resumenConteo(filas: readonly FilaConteo[]): ResumenConteo {
  const r: ResumenConteo = { productos: filas.length, contados: 0, sinContar: 0, conDiferencia: 0, faltantes: 0, sobrantes: 0 };
  for (const f of filas) {
    if (f.estado === 'sinContar') r.sinContar++;
    else r.contados++;
    if (f.estado === 'falta') r.faltantes++;
    if (f.estado === 'sobra') r.sobrantes++;
  }
  r.conDiferencia = r.faltantes + r.sobrantes;
  return r;
}
