import { bajasInusuales, type BajaInusual } from '@/lib/domain/consistencia';
import { aplicarCorrecciones, avisoCorreccion } from '@/lib/domain/correccionLotes';
import { consolidarFilas, separarNuevos, validarDespacho, type ProductoConsolidado } from '@/lib/domain/consolidado';
import { consumosEnBase } from '@/lib/domain/consumo';
import { alinearLotes, LARGO_LOTE_RECORTADO, lotesDesdeFilas, revisarCarga, type Lote, type LoteGuardado, type RevisionLotes } from '@/lib/domain/lotes';
import type { FechaISO } from '@/lib/domain/types';
import { TABLA_UD_INICIAL } from '@/lib/domain/unidades';
import { parsearConsumos, type ResultadoConsumos } from './consumos';
import { esReporteProductosConsumo, parsearProductosConsumo } from './consumosProductos';
import { parsearExistenciasLote } from './existenciasLote';
import { parsearLotes, type FilaLote, type ResultadoLotes } from './lotes';
import { parsearReporte } from './parser';
import { detectarTipoArchivo, etiquetaArchivo, resolverTipoArchivo, type EleccionArchivo, type TipoArchivo } from './tipoArchivo';
import { ErrorReporte, type ResultadoReporte } from './tipos';

/**
 * Preparación de las importaciones: de lo que dice cada PDF a lo que la persona revisa antes de guardar, para un
 * archivo o para varios a la vez (carga mensual en un paso). Todo es puro: no lee ni escribe en Firestore.
 */

export type Informe =
  | { clase: 'existencias'; resultado: ResultadoReporte }
  | { clase: 'lotes'; resultado: ResultadoLotes }
  | { clase: 'consumos'; resultado: ResultadoConsumos };

/** @throws ErrorReporte si el PDF no se reconoce, no es del tipo elegido o no se puede leer. */
export function leerInforme(lineas: string[], eleccion: EleccionArchivo, unidad: string | null = null): Informe {
  const r = resolverTipoArchivo(eleccion, detectarTipoArchivo(lineas), unidad);
  if (!r.ok) throw new ErrorReporte(r.error);
  if (r.tipo === 'existenciasPorLote') return { clase: 'lotes', resultado: parsearExistenciasLote(lineas) };
  if (r.tipo === 'lotesVencimientos') return { clase: 'lotes', resultado: parsearLotes(lineas) };
  if (r.tipo === 'consumosBodega') return { clase: 'consumos', resultado: esReporteProductosConsumo(lineas) ? parsearProductosConsumo(lineas) : parsearConsumos(lineas) };
  return { clase: 'existencias', resultado: parsearReporte(lineas) };
}

export function tipoDeInforme(i: Informe): TipoArchivo {
  if (i.clase === 'lotes') return i.resultado.fuente === 'existenciasPorLote' ? 'existenciasPorLote' : 'lotesVencimientos';
  return i.resultado.tipo;
}

/** Lo que se necesita de una existencia para revisar lotes y convertir consumos (cantidad en unidades base). */
export interface ExistenciaCarga {
  codigo: string;
  ud: string;
  descripcion: string;
  existencia?: number | undefined;
  /** Fecha del reporte del que salió; sirve para no sobrescribir con uno más antiguo. */
  fecha?: FechaISO | undefined;
}

export interface ContextoCarga {
  unidad: string | null;
  esSuperadmin: boolean;
  hoy: FechaISO;
  /** `null` = no se pudo revisar el catálogo. */
  catalogo: ReadonlySet<string> | null;
  /** `null` = no se pudieron leer las existencias guardadas. */
  existencias: readonly ExistenciaCarga[] | null;
  /** `null` = no se pudieron leer los lotes guardados. */
  lotes: readonly LoteGuardado[] | null;
  /** Consumo mensual por código (unidades base), para revisar la consistencia; ausente o `null` = sin revisar. */
  consumoMensual?: ReadonlyMap<string, number> | null;
}

export interface PreviaExistencias {
  /** Reporte «Productos en despacho» antiguo: se guarda su consumo sin tocar las existencias. */
  soloConsumo: boolean;
  archivo: string;
  resultado: ResultadoReporte;
  productos: ProductoConsolidado[];
  nuevos: string[];
  /** Primera carga: el reporte crea el catálogo. */
  sembrar: boolean;
  catalogoDisponible: boolean;
  /** Productos que hay que agregar al catálogo al guardar. */
  aCrear: ProductoConsolidado[];
  bloqueo: string | null;
  /** Productos que bajaron mucho más de lo que explica su consumo desde las existencias guardadas. */
  bajas: BajaInusual[];
}

export interface PreviaLotes {
  archivo: string;
  resultado: ResultadoLotes;
  lotes: Lote[];
  anteriores: LoteGuardado[];
  /** Documentos con el número de lote recortado que se reemplazan al guardar. */
  reemplazados: string[];
  revision: RevisionLotes;
  /** Filas cuyo nombre no se pudo leer bien y que no tienen otra fuente (el reporte de existencias). */
  dudosas: FilaLote[];
  /** Filas con la descripción partida cuyo nombre se tomó del reporte de existencias. */
  conNombreDeExistencias: number;
  bloqueo: string | null;
}

export interface PreviaConsumos {
  archivo: string;
  resultado: ResultadoConsumos;
  /** Consumo de cada producto con existencias, en unidades base. */
  consumos: ReturnType<typeof consumosEnBase>['consumos'];
  /** Filas de productos que no están en las existencias: no se guardan. */
  sinProducto: ResultadoConsumos['filas'];
  bloqueo: string | null;
}

const bloqueoDespacho = (despacho: { codigo: string | null; nombre: string | null }, ctx: ContextoCarga) =>
  validarDespacho(despacho, ctx.unidad, ctx.esSuperadmin)?.motivo ?? null;

/**
 * Un reporte más antiguo que las existencias guardadas no las sobrescribe. El de existencias se rechaza; «Productos en
 * despacho» con consumo se guarda solo como historial de consumo, para no perderlo.
 */
function revisarAntiguedad(resultado: ResultadoReporte, ctx: ContextoCarga): { bloqueo: string | null; soloConsumo: boolean } {
  const ultima = (ctx.existencias ?? []).reduce<FechaISO | null>((m, e) => (e.fecha && (m === null || e.fecha > m) ? e.fecha : m), null);
  const fecha = resultado.fechaReporte;
  if (fecha === null || ultima === null || fecha >= ultima) return { bloqueo: null, soloConsumo: false };
  if (resultado.tipo === 'productosEnDespacho' && resultado.filas.some((f) => f.consumo !== undefined)) return { bloqueo: null, soloConsumo: true };
  return { bloqueo: `Este reporte (${fecha}) es más antiguo que las existencias guardadas (${ultima}). Cargarlo reemplazaría datos nuevos con datos viejos.`, soloConsumo: false };
}

export function prepararExistencias(archivo: string, resultado: ResultadoReporte, ctx: ContextoCarga): PreviaExistencias {
  const productos = consolidarFilas(resultado.filas, TABLA_UD_INICIAL);
  const catalogoDisponible = ctx.catalogo !== null;
  const { nuevos, sembrar } = ctx.catalogo ? separarNuevos(resultado.filas.map((f) => f.codigo), ctx.catalogo) : { nuevos: [], sembrar: false };
  const porCrear = new Set(nuevos);
  const antiguedad = revisarAntiguedad(resultado, ctx);
  const aviso = `Este reporte es más antiguo que las existencias guardadas: se guarda solo su consumo y las existencias no cambian.`;
  return {
    archivo,
    soloConsumo: antiguedad.soloConsumo,
    resultado: antiguedad.soloConsumo ? { ...resultado, advertencias: [aviso, ...resultado.advertencias] } : resultado,
    productos,
    nuevos,
    sembrar,
    catalogoDisponible,
    aCrear: !catalogoDisponible ? [] : sembrar ? productos : productos.filter((p) => porCrear.has(p.codigo)),
    bloqueo: bloqueoDespacho(resultado.despacho, ctx) ?? antiguedad.bloqueo,
    bajas: antiguedad.soloConsumo || !ctx.existencias || !ctx.consumoMensual || !resultado.fechaReporte ? [] : bajasInusuales(ctx.existencias, productos, ctx.consumoMensual, resultado.fechaReporte),
  };
}

export function prepararLotes(archivo: string, resultado: ResultadoLotes, ctx: ContextoCarga): PreviaLotes {
  const existencias = ctx.existencias;
  // El nombre se toma de las existencias (completo); el del reporte de lotes viene cortado o mezclado.
  const nombres = new Map((existencias ?? []).map((e) => [e.codigo, e.descripcion]));
  // El mismo lote con el número recortado o completo es uno solo (el reporte de vencimientos lo recorta).
  // Lo que la persona corrigió manda sobre lo que repita el reporte.
  const corregidos = aplicarCorrecciones(lotesDesdeFilas(resultado.filas, TABLA_UD_INICIAL, nombres), ctx.lotes ?? []);
  const alineados = alinearLotes(corregidos.lotes, ctx.lotes ?? []);
  const partidas = resultado.filas.filter((f) => f.dudosa);
  const dudosas = partidas.filter((f) => !nombres.has(f.codigo));
  const revision = revisarCarga({ nuevos: alineados.nuevos, anteriores: alineados.anteriores, existencias, fechaReporte: resultado.fechaReporte, hoy: ctx.hoy });

  const avisos = [...resultado.advertencias];
  avisos.push(...corregidos.aplicadas.map(avisoCorreccion));
  if (resultado.fuente === 'venceBodega' && alineados.anteriores.some((l) => l.estado !== 'agotado' && l.lote.length > LARGO_LOTE_RECORTADO)) {
    avisos.push('Este reporte recorta los números de lote y puede omitir lotes que el de existencias por lote sí trae: los que falten quedarán como agotados. Es preferible cargar el de existencias por lote.');
  }
  if (alineados.ambiguos > 0) avisos.push(`${alineados.ambiguos} lote(s) recortados corresponden a varios lotes guardados: revísalos en los cambios.`);
  // Sin poder ver lo anterior no se guarda: marcaría como agotado lo que no se pudo comparar.
  const bloqueo =
    bloqueoDespacho(resultado.despacho, ctx) ??
    (ctx.lotes === null ? 'No pude leer los lotes guardados (sin conexión y sin copia local), así que no puedo comparar. Conéctate e inténtalo de nuevo.' : null) ??
    (resultado.cuadra === false ? 'Lo leído no cuadra con los totales del reporte: falta o sobra alguna fila. No se guarda.' : null) ??
    (revision.fecha.nivel === 'bloqueo' ? revision.fecha.mensaje : null);

  return {
    archivo,
    resultado: { ...resultado, advertencias: avisos },
    lotes: alineados.nuevos,
    anteriores: alineados.anteriores,
    reemplazados: alineados.reemplazados,
    revision,
    dudosas,
    conNombreDeExistencias: partidas.length - dudosas.length,
    bloqueo,
  };
}

export function prepararConsumos(archivo: string, resultado: ResultadoConsumos, ctx: ContextoCarga): PreviaConsumos {
  // El reporte de bodega no trae la UD: sin las existencias no se puede convertir ninguna cantidad.
  const { consumos, sinProducto } = consumosEnBase(resultado.filas, ctx.existencias ?? [], TABLA_UD_INICIAL);
  const bloqueo =
    bloqueoDespacho(resultado.despacho, ctx) ??
    (consumos.length === 0
      ? 'Primero importa el reporte de existencias: este reporte no trae la UD de los productos y sin ella no puedo convertir las cantidades.'
      : null);
  return { archivo, resultado, consumos, sinProducto, bloqueo };
}

/** Un PDF ya leído, o el motivo por el que no se pudo leer. */
export type ArchivoLeido = { archivo: string; informe: Informe } | { archivo: string; error: string };

export type Preparado =
  | { clase: 'existencias'; previa: PreviaExistencias }
  | { clase: 'lotes'; previa: PreviaLotes }
  | { clase: 'consumos'; previa: PreviaConsumos }
  | { clase: 'ilegible' };

export type ElementoCarga = Preparado & {
  /** Posición del archivo en lo que eligió la persona. */
  indice: number;
  archivo: string;
  tipo: TipoArchivo | null;
  /** Por qué no se puede guardar; `null` si se puede. */
  bloqueo: string | null;
  /** `false` si la persona lo dejó fuera. */
  incluido: boolean;
  seGuarda: boolean;
};

type Leido<C extends Informe['clase']> = { indice: number; archivo: string; informe: Extract<Informe, { clase: C }> };

/** Agrega a las existencias conocidas lo que trae un reporte (como el `merge` al guardar: lo que no trae se conserva). */
function combinar(base: Map<string, ExistenciaCarga>, productos: readonly ProductoConsolidado[]): void {
  for (const p of productos) {
    const previo = base.get(p.codigo);
    base.set(p.codigo, {
      codigo: p.codigo,
      ud: p.ud,
      descripcion: p.descripcion,
      existencia: p.existencia ?? previo?.existencia,
    });
  }
}

/**
 * Prepara varios reportes como una sola carga y los devuelve **en el orden en que se deben guardar**: existencias (de la
 * más antigua a la más nueva), lotes, consumos y al final lo que no se pudo leer. Los lotes y los consumos se revisan
 * contra las existencias que quedarán después de guardar las de esta misma carga. Un problema en un archivo no impide
 * guardar los demás.
 *
 * - De cada tipo de existencias se guarda solo el más reciente.
 * - De lotes se guarda **un solo** reporte: el de existencias por lote antes que el de vencimientos.
 * - De consumos se guarda uno por período.
 */
export function prepararCarga(archivos: readonly ArchivoLeido[], ctx: ContextoCarga, excluidos: ReadonlySet<number> = new Set()): ElementoCarga[] {
  const leidos = archivos.map((a, indice) => ({ indice, ...a }));
  const de = <C extends Informe['clase']>(clase: C) => leidos.filter((a): a is Leido<C> & typeof a => 'informe' in a && a.informe.clase === clase);
  const fechaDe = (f: FechaISO | null) => f ?? ctx.hoy;
  const elemento = (a: { indice: number; archivo: string; informe: Informe }, p: Preparado, bloqueo: string | null): ElementoCarga => {
    const incluido = !excluidos.has(a.indice);
    return { ...p, indice: a.indice, archivo: a.archivo, tipo: tipoDeInforme(a.informe), bloqueo, incluido, seGuarda: incluido && bloqueo === null };
  };

  // 1. Existencias. El más nuevo de cada tipo gana; se procesan del más antiguo al más nuevo.
  const existencias = de('existencias').sort((a, b) => fechaDe(a.informe.resultado.fechaReporte).localeCompare(fechaDe(b.informe.resultado.fechaReporte)) || a.indice - b.indice);
  const ganador = new Map<string, number>();
  for (const a of existencias) {
    if (!excluidos.has(a.indice) && bloqueoDespacho(a.informe.resultado.despacho, ctx) === null && revisarAntiguedad(a.informe.resultado, ctx).bloqueo === null) ganador.set(a.informe.resultado.tipo, a.indice);
  }
  const conocidas = new Map((ctx.existencias ?? []).map((e) => [e.codigo, e]));
  const catalogo = ctx.catalogo ? new Set(ctx.catalogo) : null;
  const catalogoVacio = ctx.catalogo?.size === 0;
  const resultado: ElementoCarga[] = [];
  let guardaExistencias = false;
  for (const a of existencias) {
    const base = prepararExistencias(a.archivo, a.informe.resultado, { ...ctx, catalogo });
    // En una primera carga todos siembran, pero cada código se crea una sola vez y ninguno se marca como nuevo.
    const previa: PreviaExistencias = catalogoVacio
      ? { ...base, nuevos: [], sembrar: true, aCrear: base.productos.filter((p) => !catalogo?.has(p.codigo)) }
      : base;
    const elegido = ganador.get(a.informe.resultado.tipo);
    const repetido =
      elegido !== undefined && elegido !== a.indice && !excluidos.has(a.indice)
        ? `En esta carga hay otro reporte de «${etiquetaArchivo(a.informe.resultado.tipo, ctx.unidad)}» más reciente: se guarda ese.`
        : null;
    const e = elemento(a, { clase: 'existencias', previa }, previa.bloqueo ?? repetido);
    resultado.push(e);
    if (e.seGuarda) {
      guardaExistencias = true;
      if (!previa.soloConsumo) combinar(conocidas, previa.productos);
      for (const p of previa.aCrear) catalogo?.add(p.codigo);
    }
  }
  const despues: ContextoCarga = { ...ctx, existencias: ctx.existencias === null && !guardaExistencias ? null : [...conocidas.values()] };

  // 2. Lotes: solo uno, porque cada reporte reemplaza la foto completa de lotes.
  const lotes = de('lotes').map((a) => ({ a, previa: prepararLotes(a.archivo, a.informe.resultado, despues) }));
  const preferido = lotes
    .filter((x) => !excluidos.has(x.a.indice) && x.previa.bloqueo === null)
    .sort(
      (x, y) =>
        Number(y.previa.resultado.fuente === 'existenciasPorLote') - Number(x.previa.resultado.fuente === 'existenciasPorLote') ||
        fechaDe(y.previa.resultado.fechaReporte).localeCompare(fechaDe(x.previa.resultado.fechaReporte)) ||
        x.a.indice - y.a.indice,
    )[0];
  for (const { a, previa } of lotes) {
    const sobra =
      preferido && preferido.a.indice !== a.indice && !excluidos.has(a.indice)
        ? `Solo se guarda un reporte de lotes por carga: se usa «${preferido.a.archivo}».`
        : null;
    resultado.push(elemento(a, { clase: 'lotes', previa }, previa.bloqueo ?? sobra));
  }

  // 3. Consumos: uno por período (cargar dos veces el mismo contaría doble o se pisaría).
  const consumos = de('consumos')
    .map((a) => ({ a, previa: prepararConsumos(a.archivo, a.informe.resultado, despues) }))
    .sort((x, y) => x.previa.resultado.desde.localeCompare(y.previa.resultado.desde) || x.a.indice - y.a.indice);
  const periodos = new Set<string>();
  for (const { a, previa } of consumos) {
    const periodo = `${previa.resultado.desde}_${previa.resultado.hasta}`;
    const incluible = !excluidos.has(a.indice) && previa.bloqueo === null;
    const repetido = incluible && periodos.has(periodo) ? 'En esta carga hay otro reporte de consumos del mismo período: se guarda uno solo.' : null;
    if (incluible) periodos.add(periodo);
    resultado.push(elemento(a, { clase: 'consumos', previa }, previa.bloqueo ?? repetido));
  }

  // 4. Lo que no se pudo leer.
  for (const a of leidos) {
    if ('error' in a) {
      resultado.push({ clase: 'ilegible', indice: a.indice, archivo: a.archivo, tipo: null, bloqueo: a.error, incluido: false, seGuarda: false });
    }
  }
  return resultado;
}
