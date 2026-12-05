import { FieldValue, Timestamp, type DocumentData, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { describirAccion, herramientasChango, interpretarLlamada, type AccionChango, type PermisosAcciones } from './dominio/accionesChango.js';
import type { RegistroAgotado } from './dominio/agotados.js';
import { hoyCostaRica, sumarDias } from './dominio/calendario.js';
import {
  armarContexto,
  construirPeticionGemini,
  consultarGemini,
  LIMITE_DIARIO_CHANGO,
  limitarHistorial,
  limpiarPregunta,
  MENSAJE_LIMITE_USUARIO,
  MENSAJE_SIN_CUOTA,
  type DatosChango,
  type LoteChango,
  type Fetcher,
  type ProductoChango,
  type TurnoChango,
  type PedidoAldiChango,
} from './dominio/chango.js';
import type { RegistroDanado } from './dominio/danados.js';
import { normalizarFeriados } from './dominio/feriados.js';
import { normalizarMarcas } from './dominio/marcados.js';
import { normalizarUmbralesVencimiento } from './dominio/vencimientos.js';
import { ventanaPedidoAldi } from './dominio/pedidoAldi.js';
import type { Programado, Seguimiento } from './dominio/pedidosEnvios.js';
import type { RegistroPreconteo } from './dominio/preconteo.js';
import { promediosDeConsumo } from './dominio/promedioConsumo.js';
import { analizarRiesgo, normalizarMargen } from './dominio/riesgo.js';
import { vistaHoy, type Cumplimiento, type Tarea } from './dominio/tareas.js';
import type { RegistroTraslado } from './dominio/traslados.js';
import type { RegistroVencido } from './dominio/vencidos.js';
import { CumplimientoSchema, ProgramadoSchema, SeguimientoSchema, TareaSchema } from './tick.js';
import { consumosRecientes, evaluarCuenta } from './vencimientos.js';

export const PeticionChango = z.object({
  pregunta: z.string().min(1).max(4000),
  historial: z
    .array(z.object({ rol: z.enum(['usuario', 'chango']), texto: z.string().max(4000) }))
    .max(30)
    .optional(),
  /** La app sabe mostrar propuestas para confirmar; una versión anterior no lo manda y Chango solo consulta. */
  aceptaAcciones: z.boolean().optional(),
});

export type RespuestaChango =
  | { estado: 'ok'; respuesta: string; modelo: string; fechaDatos: string | null; accion?: AccionChango }
  | { estado: 'sin-cuota' | 'limite' | 'error'; respuesta: string };

const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ProductoDoc = z.object({
  codigo: z.string(),
  ud: z.string(),
  descripcion: z.string(),
  cuota: z.number().finite().optional(),
  cuotaMinima: z.number().finite().optional(),
  existencia: z.number().finite().optional(),
  actualizadoEn: z.instanceof(Timestamp),
});
const AgotadoDoc = z.object({ codigo: z.string(), fechaAgotado: Fecha, fechaIngreso: Fecha.nullable(), origen: z.enum(['detectado', 'manual']), notas: z.string() });
const DanadoDoc = z.object({
  fecha: Fecha,
  codigo: z.string(),
  lote: z.string(),
  cantidad: z.number().finite().positive(),
  motivo: z.enum(['quebrado', 'derramado', 'otro']),
  notas: z.string(),
  fotoRuta: z.string().nullable(),
});
const PreconteoDoc = z.object({ fecha: Fecha, codigo: z.string(), cantidad: z.number().finite().positive(), presentacion: z.number().int().positive(), recibida: z.number().finite().nonnegative().nullable(), notas: z.string() });
const TrasladoDoc = z.object({
  fecha: Fecha,
  ordenSAP: z.string(),
  tipo: z.enum(['envio', 'recepcion']),
  unidad: z.string(),
  items: z.array(z.object({ codigo: z.string(), cantidad: z.number().finite().positive() })),
  estado: z.enum(['pendiente', 'recibido', 'enviado']),
  fechaCierre: Fecha.nullable(),
  enSAP: z.boolean(),
  enSIFA: z.boolean(),
  notas: z.string(),
});
const VencidoDoc = z.object({ fecha: Fecha, codigo: z.string(), lote: z.string(), fechaVencimiento: Fecha, cantidad: z.number().finite().positive(), origen: z.enum(['manual', 'reporte']), notas: z.string() });

const PedidoAldiDoc = z.object({
  fecha: Fecha,
  fechaReporteSifa: Fecha.nullable(),
  factor: z.number().finite().positive(),
  dias: z.number().int().positive(),
  lineas: z.array(
    z.object({
      codigo: z.string(),
      descripcion: z.string(),
      ud: z.string(),
      cuota: z.number().finite(),
      existencia: z.number().finite(),
      objetivo: z.number().finite(),
      consumo: z.number().finite().nullable().optional(),
      criterio: z.enum(['consumo', 'limitadaPorCuota', 'sinConsumo', 'sinCuota', 'agotadoSinConsumo', 'desabasto']).optional(),
      calculada: z.number(),
      cantidad: z.number(),
      antesDelIngreso: z.object({ cobertura: z.number(), diasAlIngreso: z.number() }).optional(),
      enCamino: z.number().optional(),
      factorPropio: z.number().optional(),
      pasaCuota: z.boolean().optional(),
      sobreCuota: z.boolean().optional(),
    }),
  ),
});

function leer<T extends z.ZodType>(docs: { id: string; data: () => DocumentData }[], esquema: T): (z.infer<T> & { id: string })[] {
  const lista: (z.infer<T> & { id: string })[] = [];
  for (const d of docs) {
    const r = esquema.safeParse(d.data());
    if (r.success) lista.push({ id: d.id, ...(r.data as object) } as z.infer<T> & { id: string });
  }
  return lista;
}

/**
 * Arma lo que Chango puede saber. Lee SOLO las colecciones de `uid` (quien pregunta) y solo de los módulos
 * que su cuenta tiene habilitados. Nunca datos de pacientes: Stocky no los guarda.
 */
export async function cargarDatos(db: Firestore, uid: string, unidad: string, modulos: ReadonlySet<string>, hoy: string): Promise<DatosChango> {
  const base = db.doc(`usuarios/${uid}`);
  const inicioMes = `${hoy.slice(0, 7)}-01`;
  const puede = (m: string) => unidad === '771' || modulos.has(m);

  const [userDoc, snapExist, snapAgot, snapTareas, snapCumpl, consumos] = await Promise.all([
    base.get(),
    base.collection('existencias').get(),
    base.collection('agotados').get(),
    base.collection('tareas').get(),
    base.collection('cumplimientos').where('fechaOrigen', '>=', sumarDias(hoy, -60)).get(),
    consumosRecientes(db, uid),
  ]);
  const ajustes = (userDoc.get('ajustes') ?? {}) as { codigosMarcados?: unknown; feriados?: unknown; umbrales?: { margenRiesgo?: unknown; vencimiento?: unknown } };
  const feriados = normalizarFeriados(ajustes.feriados);
  const margen = normalizarMargen(ajustes.umbrales?.margenRiesgo);
  const umbrales = normalizarUmbralesVencimiento(ajustes.umbrales?.vencimiento);

  const productos: ProductoChango[] = [];
  const promedios = promediosDeConsumo(consumos, feriados);
  for (const d of snapExist.docs) {
    const r = ProductoDoc.safeParse(d.data());
    if (!r.success) continue;
    const { actualizadoEn, ...p } = r.data;
    const fechaReporte = hoyCostaRica(actualizadoEn.toDate());
    productos.push({
      ...p,
      fechaReporte,
      ...(p.existencia === undefined ? {} : { riesgo: riesgoDe(p.existencia, promedios.get(p.codigo)?.diario, fechaReporte, feriados, margen) }),
    });
  }

  const tareas = leer(snapTareas.docs, TareaSchema) as unknown as Tarea[];
  const cumplimientos = leer(snapCumpl.docs, CumplimientoSchema) as unknown as Cumplimiento[];
  const vista = vistaHoy(tareas, cumplimientos, hoy, feriados);

  // Lotes y vencimientos: mismo cálculo que la pantalla (proyección + A1/A2).
  const cuenta = await evaluarCuenta(db, uid, { hoy, feriados, margen, umbrales });
  const lotesChango: LoteChango[] = (cuenta?.alertas ?? []).map((a) => ({
    codigo: a.lote.codigo,
    descripcion: a.lote.descripcion,
    ud: a.lote.ud,
    lote: a.lote.lote,
    vence: a.lote.vence,
    cantidad: a.lote.cantidad,
    proyectado: a.lote.proyectado,
    dias: a.diasParaVencer,
    nivel: a.nivel,
    ...(a.a1 ? { excedente: a.a1.excedente } : {}),
  }));

  const vacio = { docs: [] as { id: string; data: () => DocumentData }[] };
  const [snapTras, snapPre, snapDan, snapVen] = await Promise.all([
    puede('traslados') ? base.collection('traslados').orderBy('fecha', 'desc').limit(200).get() : vacio,
    puede('preconteo') ? base.collection('preconteos').orderBy('fecha', 'desc').limit(200).get() : vacio,
    puede('danados') ? base.collection('danados').where('fecha', '>=', inicioMes).get() : vacio,
    base.collection('vencidos').where('fecha', '>=', inicioMes).get(),
  ]);

  // El pedido al ALDI es solo del 771: su ventana y el último guardado.
  let pedidoAldi: PedidoAldiChango | undefined;
  if (unidad === '771') {
    const snapPedido = await base.collection('pedidosAldi').orderBy('creadoEn', 'desc').limit(1).get();
    const doc = snapPedido.docs[0];
    const r = doc ? PedidoAldiDoc.safeParse(doc.data()) : null;
    pedidoAldi = { ventana: ventanaPedidoAldi(hoy, feriados), ultimo: r?.success ? (r.data as PedidoAldiChango['ultimo']) : null };
  }

  // Agenda de pedidos y envíos: cada clase solo si la cuenta tiene su módulo.
  let agenda: DatosChango['agenda'];
  if (puede('pedidos') || puede('envios')) {
    const [snapPedidos, snapEnvios, snapSeg] = await Promise.all([
      puede('pedidos') ? base.collection('tiposPedido').get() : vacio,
      puede('envios') ? base.collection('puestos').get() : vacio,
      // Con el mismo margen que los avisos: cubre lo atrasado y lo cerrado por adelantado.
      base.collection('seguimientos').where('fecha', '>=', sumarDias(hoy, -14)).get(),
    ]);
    const programados = (
      [
        [snapPedidos, 'pedido'],
        [snapEnvios, 'envio'],
      ] as const
    ).flatMap(([snap, clase]) => leer(snap.docs, ProgramadoSchema).map((p) => ({ ...p, clase }) as unknown as Programado));
    agenda = { programados, seguimientos: leer(snapSeg.docs, SeguimientoSchema) as unknown as Seguimiento[], feriados };
  }

  return {
    hoy,
    unidad,
    productos,
    ...(agenda ? { agenda } : {}),
    marcados: normalizarMarcas(ajustes.codigosMarcados),
    ...(pedidoAldi ? { pedidoAldi } : {}),
    agotados: leer(snapAgot.docs, AgotadoDoc) as unknown as RegistroAgotado[],
    tareasHoy: vista.hoy.map((o) => ({ titulo: o.titulo, hora: o.hora, fecha: o.fechaVence })),
    tareasAtrasadas: vista.atrasadas.map((o) => ({ titulo: o.titulo, hora: o.hora, fecha: o.fechaVence })),
    traslados: leer(snapTras.docs, TrasladoDoc) as unknown as RegistroTraslado[],
    preconteos: leer(snapPre.docs, PreconteoDoc) as unknown as RegistroPreconteo[],
    danados: leer(snapDan.docs, DanadoDoc) as unknown as RegistroDanado[],
    vencidos: leer(snapVen.docs, VencidoDoc) as unknown as RegistroVencido[],
    ...(cuenta
      ? { vencimientos: { resumen: cuenta.resumen, umbrales, ultimaCarga: cuenta.ultimaCarga, lotes: lotesChango, ingresosSinSumar: cuenta.ingresosSinSumar } }
      : {}),
  };
}

function riesgoDe(existencia: number, consumoDiario: number | null | undefined, fechaExistencia: string, feriados: readonly string[], margen: number) {
  const a = analizarRiesgo({ existencia, consumoDiario, fechaExistencia, feriados, margen });
  return { nivel: a.nivel, cobertura: a.cobertura, diasAlIngreso: a.diasAlIngreso };
}

/** Cuenta una pregunta del día; `false` si la persona ya llegó al tope diario (protege la cuota gratuita compartida). */
export async function contarUso(db: Firestore, uid: string, hoy: string): Promise<boolean> {
  const ref = db.doc(`usuarios/${uid}/changoUso/${hoy}`);
  return db.runTransaction(async (t) => {
    const n = ((await t.get(ref)).get('n') as number | undefined) ?? 0;
    if (n >= LIMITE_DIARIO_CHANGO) return false;
    t.set(ref, { n: n + 1, expiraEn: Timestamp.fromMillis(Date.now() + 3 * 86_400_000) });
    return true;
  });
}

export interface Dependencias {
  db: Firestore;
  fetcher: Fetcher;
  clave: string;
  /** Modelos en orden de preferencia; si falta, la cascada por defecto. */
  modelos?: readonly string[];
  ahora?: Date;
}

/** Una pregunta a Chango: cuota diaria → contexto de la persona → Gemini (cascada) → se guarda el intercambio. */
export async function preguntarAChango(
  dep: Dependencias,
  quien: { uid: string; unidad: string; modulos: ReadonlySet<string> },
  entrada: z.infer<typeof PeticionChango>,
): Promise<RespuestaChango> {
  const ahora = dep.ahora ?? new Date();
  const hoy = hoyCostaRica(ahora);
  const pregunta = limpiarPregunta(entrada.pregunta);
  if (pregunta === '') throw new HttpsError('invalid-argument', 'Escribe una pregunta.');

  if (!(await contarUso(dep.db, quien.uid, hoy))) return { estado: 'limite', respuesta: MENSAJE_LIMITE_USUARIO };

  const datos = await cargarDatos(dep.db, quien.uid, quien.unidad, quien.modulos, hoy);
  const historial: TurnoChango[] = limitarHistorial(entrada.historial);
  const puede = (m: string) => quien.unidad === '771' || quien.modulos.has(m);
  const permisos: PermisosAcciones = { tareas: puede('tareas') || quien.unidad === '772', danados: puede('danados'), preconteo: puede('preconteo') };
  const herramientas = entrada.aceptaAcciones ? herramientasChango(permisos) : undefined;
  const peticion = construirPeticionGemini(armarContexto(datos, pregunta), historial, pregunta, herramientas ? { hoy, herramientas } : undefined);
  const r = await consultarGemini(dep.fetcher, dep.clave, peticion, dep.modelos?.length ? dep.modelos : undefined, (i) => logger.info('chango: intento con Gemini', i));

  if (r.estado === 'sin-cuota') return { estado: 'sin-cuota', respuesta: MENSAJE_SIN_CUOTA };
  if (r.estado === 'error') return { estado: 'error', respuesta: 'Chango no pudo responder ahora. Inténtalo de nuevo en unos minutos.' };

  // Chango no guarda nada: devuelve la propuesta (o la pregunta por lo que falta) para que la persona la confirme.
  const interpretada = r.llamada ? interpretarLlamada(r.llamada.nombre, r.llamada.args, hoy, permisos) : null;
  const accion = interpretada?.ok ? interpretada.accion : undefined;
  const respuesta = interpretada ? (interpretada.ok ? describirAccion(interpretada.accion) : interpretada.error) : r.texto;

  await dep.db.collection(`usuarios/${quien.uid}/changoIA`).add({
    pregunta,
    respuesta,
    modelo: r.modelo,
    fecha: FieldValue.serverTimestamp(),
    expiraEn: Timestamp.fromMillis(ahora.getTime() + 90 * 86_400_000),
  });
  const fechas = datos.productos.map((p) => p.fechaReporte).sort();
  return { estado: 'ok', respuesta, modelo: r.modelo, fechaDatos: fechas.at(-1) ?? null, ...(accion ? { accion } : {}) };
}
