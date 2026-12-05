import { arrayRemove, arrayUnion, doc, onSnapshot, updateDoc, type Unsubscribe, deleteField, FieldPath } from 'firebase/firestore';
import { normalizarFactores } from '@/lib/domain/pedidoAldi';
import type { FechaISO } from '@/lib/domain/types';
import { normalizarFeriados } from '@/lib/domain/feriados';
import { MARGEN_RIESGO_INICIAL, normalizarMargen } from '@/lib/domain/riesgo';
import { normalizarUmbralesVencimiento, UMBRALES_VENCIMIENTO_INICIALES, validarUmbralesVencimiento, type UmbralesVencimiento } from '@/lib/domain/vencimientos';
import { AJUSTES_NOTIFICACIONES_INICIALES, type AjustesNotificaciones } from '@/lib/domain/notificaciones';
import { firestore } from '@/lib/firebase';
import { registrarEscritura } from './sync';
import { normalizarGrupos772, type Grupo772, type Grupos772 } from '@/lib/domain/pedido772';
import { normalizarTemporadas, type Temporada } from '@/lib/domain/cuotas';
import { normalizarEmpaques, type Empaque, type Empaques } from '@/lib/domain/empaques';
import { normalizarMarcas, type Marca, type Marcas } from '@/lib/domain/marcados';
import { categoriaPorDefecto, normalizarCategorias, normalizarPropios, type Categoria, type Categorias, type ProductoBase } from '@/lib/domain/medicamentos';

export interface DatosUsuario {
  /** `false` si el documento de la cuenta aún no existe (lo crea el superadmin con la cuenta). */
  existe: boolean;
  notificaciones: AjustesNotificaciones;
  /** Feriados del usuario (`YYYY-MM-DD`, ordenados): no hay avisos ni recurrencias en esos días. */
  feriados: FechaISO[];
  /** Días hábiles de margen sobre el próximo ingreso para marcar «riesgo» (regla A4). */
  margenRiesgo: number;
  /** Días para la prioridad alta y media de las alertas de vencimiento (A2). */
  umbralesVencimiento: UmbralesVencimiento;
  tokens: string[];
  /** Módulos que el 771 habilitó al 772 (`modulosHabilitados`). */
  modulosHabilitados: string[];
  /** Secciones elegidas para el resumen mensual (`ajustes.resumenSecciones`); `undefined` = nunca eligió. */
  resumenSecciones: unknown;
  /** Factores propios del Pedido al ALDI (`ajustes.factoresAldi`: código → factor). */
  factoresAldi: Record<string, number>;
  /** Códigos que no cuentan en las alertas (`ajustes.codigosMarcados`). */
  codigosMarcados: Marcas;
  /** Categorías cambiadas a mano (`ajustes.categorias`). */
  categorias: Categorias;
  /** Medicamentos agregados a mano (`ajustes.productosPropios`). */
  productosPropios: ProductoBase[];
  /** Unidades por caja de cada producto (`ajustes.empaques`). */
  empaques: Empaques;
  /** Temporadas para las cuotas sugeridas (`ajustes.temporadas`). */
  temporadas: Temporada[];
  /** Grupo del pedido de la 772 corregido a mano (`ajustes.grupos772`). */
  grupos772: Grupos772;
}

const ref = (uid: string) => doc(firestore(), `usuarios/${uid}`);

export function suscribirUsuario(uid: string, alCambiar: (d: DatosUsuario) => void): Unsubscribe {
  return onSnapshot(
    ref(uid),
    (snap) => {
      const datos = snap.data() as { ajustes?: { notificaciones?: Partial<AjustesNotificaciones>; feriados?: unknown; resumenSecciones?: unknown; umbrales?: { margenRiesgo?: unknown; vencimiento?: unknown }; factoresAldi?: unknown; codigosMarcados?: unknown; categorias?: unknown; productosPropios?: unknown; empaques?: unknown; temporadas?: unknown; grupos772?: unknown }; tokensFCM?: unknown; modulosHabilitados?: unknown } | undefined;
      alCambiar({
        existe: snap.exists(),
        notificaciones: { ...AJUSTES_NOTIFICACIONES_INICIALES, ...datos?.ajustes?.notificaciones },
        feriados: normalizarFeriados(datos?.ajustes?.feriados),
        margenRiesgo: normalizarMargen(datos?.ajustes?.umbrales?.margenRiesgo),
        umbralesVencimiento: normalizarUmbralesVencimiento(datos?.ajustes?.umbrales?.vencimiento),
        tokens: Array.isArray(datos?.tokensFCM) ? datos.tokensFCM.filter((t): t is string => typeof t === 'string') : [],
        modulosHabilitados: Array.isArray(datos?.modulosHabilitados) ? datos.modulosHabilitados.filter((m): m is string => typeof m === 'string') : [],
        resumenSecciones: datos?.ajustes?.resumenSecciones,
        factoresAldi: normalizarFactores(datos?.ajustes?.factoresAldi),
        codigosMarcados: normalizarMarcas(datos?.ajustes?.codigosMarcados),
        categorias: normalizarCategorias(datos?.ajustes?.categorias),
        productosPropios: normalizarPropios(datos?.ajustes?.productosPropios),
        empaques: normalizarEmpaques(datos?.ajustes?.empaques),
        temporadas: normalizarTemporadas(datos?.ajustes?.temporadas),
        grupos772: normalizarGrupos772(datos?.ajustes?.grupos772),
      });
    },
    () => alCambiar({ existe: false, notificaciones: AJUSTES_NOTIFICACIONES_INICIALES, feriados: [], margenRiesgo: MARGEN_RIESGO_INICIAL, umbralesVencimiento: { ...UMBRALES_VENCIMIENTO_INICIALES }, tokens: [], modulosHabilitados: [], resumenSecciones: undefined, factoresAldi: {}, codigosMarcados: new Map(), categorias: new Map(), productosPropios: [], empaques: new Map(), temporadas: [], grupos772: new Map() }),
  );
}

/** Solo toca `ajustes.notificaciones.<clave>`: las reglas permiten escribir `ajustes` pero no el rol ni la unidad. */
export function guardarAjusteNotificacion(uid: string, clave: keyof AjustesNotificaciones, valor: boolean): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid), { [`ajustes.notificaciones.${clave}`]: valor }));
}

/** Reemplaza la lista de feriados (`ajustes.feriados`). Siempre se guarda normalizada. */
export function guardarFeriados(uid: string, feriados: readonly FechaISO[]): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid), { 'ajustes.feriados': normalizarFeriados([...feriados]) }));
}

/** Guarda el margen de riesgo (`ajustes.umbrales.margenRiesgo`), siempre normalizado. */
export function guardarMargenRiesgo(uid: string, dias: number): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid), { 'ajustes.umbrales.margenRiesgo': normalizarMargen(dias) }));
}

/** Guarda los umbrales de vencimiento (`ajustes.umbrales.vencimiento`). Solo se guardan si son válidos. */
export function guardarUmbralesVencimiento(uid: string, u: UmbralesVencimiento): Promise<void> {
  if (!validarUmbralesVencimiento(u.alta, u.media).ok) return Promise.reject(new Error('Umbrales de vencimiento inválidos.'));
  return registrarEscritura(updateDoc(ref(uid), { 'ajustes.umbrales.vencimiento': { alta: u.alta, media: u.media } }));
}

/** Guarda (o quita, con `null`) el factor propio de un producto en el Pedido al ALDI. */
export function guardarFactorAldi(uid: string, codigo: string, factor: number | null): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid), new FieldPath('ajustes', 'factoresAldi', codigo), factor ?? deleteField()));
}

/** Marca un código (o actualiza su marca). Escribe en local y sigue. */
export function guardarMarca(uid: string, m: Marca): Promise<void> {
  const { codigo, ...datos } = m;
  return registrarEscritura(updateDoc(ref(uid), new FieldPath('ajustes', 'codigosMarcados', codigo), datos));
}

/** Quita la marca: el código vuelve a contar. */
export function quitarMarca(uid: string, codigo: string): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid), new FieldPath('ajustes', 'codigosMarcados', codigo), deleteField()));
}

/** Cambia la categoría de un medicamento; la que ya le toca por su código no se guarda. */
export function guardarCategoria(uid: string, codigo: string, categoria: Categoria): Promise<void> {
  const valor = categoria === categoriaPorDefecto(codigo) ? deleteField() : categoria;
  return registrarEscritura(updateDoc(ref(uid), new FieldPath('ajustes', 'categorias', codigo), valor));
}

/** Agrega (o actualiza) un medicamento a mano. Escribe en local y sigue. */
export function guardarProductoPropio(uid: string, p: ProductoBase): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid), new FieldPath('ajustes', 'productosPropios', p.codigo), { descripcion: p.descripcion, ud: p.ud }));
}

export function quitarProductoPropio(uid: string, codigo: string): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid), new FieldPath('ajustes', 'productosPropios', codigo), deleteField()));
}

/** Guarda (o quita, con `null`) el empaque de un producto. */
export function guardarEmpaque(uid: string, codigo: string, e: Empaque | null): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid), new FieldPath('ajustes', 'empaques', codigo), e ? { menor: e.menor, mayor: e.mayor } : deleteField()));
}

/** Guarda (o quita, con `null`) varios empaques de una sola vez. */
export function guardarEmpaques(uid: string, lista: readonly [string, Empaque | null][]): Promise<void> {
  const [primero, ...resto] = lista.map(([codigo, e]) => [new FieldPath('ajustes', 'empaques', codigo), e ? { menor: e.menor, mayor: e.mayor } : deleteField()] as const);
  if (!primero) return Promise.resolve();
  return registrarEscritura(updateDoc(ref(uid), primero[0], primero[1], ...resto.flat()));
}

export function guardarTemporadas(uid: string, temporadas: readonly Temporada[]): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid), { 'ajustes.temporadas': temporadas.map((t) => ({ ...t })) }));
}

/** Cambia (o, con `null`, vuelve al propuesto) el grupo de un producto en el pedido de la 772. */
export function guardarGrupo772(uid: string, codigo: string, grupo: Grupo772 | null): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid), new FieldPath('ajustes', 'grupos772', codigo), grupo ?? deleteField()));
}

/** Recuerda las secciones elegidas para el resumen mensual (`ajustes.resumenSecciones`). */
export function guardarResumenSecciones(uid: string, secciones: readonly string[]): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid), { 'ajustes.resumenSecciones': [...secciones] }));
}

export function agregarToken(uid: string, token: string): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid), { tokensFCM: arrayUnion(token) }));
}

export function quitarToken(uid: string, token: string): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid), { tokensFCM: arrayRemove(token) }));
}
