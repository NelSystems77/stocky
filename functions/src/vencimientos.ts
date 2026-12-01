import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { hoyCostaRica } from './dominio/calendario.js';
import { ultimaCargaLotes, type LoteGuardado } from './dominio/lotes.js';
import { promediosDeConsumo } from './dominio/promedioConsumo.js';
import { analizarRiesgo, CARGAS_CONSUMO, IMPORTACIONES_A_REVISAR, TIPOS_CON_CONSUMO, type ConsumoImportado } from './dominio/riesgo.js';
import {
  evaluarVencimientos,
  ingresosSinSumar,
  type EvaluacionVencimientos,
  type ExistenciaReal,
  type UmbralesVencimiento,
} from './dominio/vencimientos.js';

const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const LoteDoc = z.object({
  codigo: z.string(),
  ud: z.string(),
  descripcion: z.string(),
  lote: z.string(),
  vence: Fecha,
  cantidad: z.number().finite(),
  valor: z.number().finite(),
  estado: z.enum(['activo', 'gestionado', 'vencido', 'agotado']),
  cantidadIngresada: z.number().finite(),
  fechaIngreso: Fecha,
  ultimaVez: Fecha,
  gestion: z.object({ motivo: z.string(), fecha: Fecha }).optional(),
});

const ExistenciaDoc = z.object({
  codigo: z.string(),
  ud: z.string().default(''),
  descripcion: z.string().default(''),
  existencia: z.number().finite().optional(),
  actualizadoEn: z.instanceof(Timestamp),
});

export interface DatosCuenta {
  lotes: LoteGuardado[];
  /** Con su `fecha` en Costa Rica. */
  existencias: { codigo: string; ud: string; descripcion: string; existencia?: number; fecha: string }[];
}

/** Lotes y existencias guardados de una cuenta. Los documentos inválidos se omiten. */
export async function leerLotesYExistencias(db: Firestore, uid: string): Promise<DatosCuenta> {
  const base = db.doc(`usuarios/${uid}`);
  const [snapLotes, snapExist] = await Promise.all([base.collection('lotes').get(), base.collection('existencias').get()]);
  const datos: DatosCuenta = { lotes: [], existencias: [] };
  for (const d of snapLotes.docs) {
    const r = LoteDoc.safeParse(d.data());
    if (r.success) datos.lotes.push({ id: d.id, ...r.data });
  }
  for (const d of snapExist.docs) {
    const r = ExistenciaDoc.safeParse(d.data());
    if (!r.success) continue;
    const { actualizadoEn, existencia, ...resto } = r.data;
    datos.existencias.push({ ...resto, ...(existencia === undefined ? {} : { existencia }), fecha: hoyCostaRica(actualizadoEn.toDate()) });
  }
  return datos;
}

/** Consumos de las cargas recientes con consumo, por código (igual que el cliente). */
export async function consumosRecientes(db: Firestore, uid: string): Promise<Map<string, ConsumoImportado[]>> {
  const base = db.doc(`usuarios/${uid}`);
  const imp = await base.collection('importaciones').orderBy('fechaReporte', 'desc').limit(IMPORTACIONES_A_REVISAR).get();
  const ids = imp.docs.filter((d) => TIPOS_CON_CONSUMO.includes(d.get('tipoReporte') as string)).slice(0, CARGAS_CONSUMO).map((d) => d.id);
  const mapa = new Map<string, ConsumoImportado[]>();
  if (ids.length === 0) return mapa;
  const snap = await base.collection('consumos').where('importacionId', 'in', ids).get();
  for (const d of snap.docs) {
    const r = z.object({ codigo: z.string(), periodo: Fecha, desde: Fecha.optional(), cantidad: z.number().finite() }).safeParse(d.data());
    if (!r.success) continue;
    const { codigo, ...consumo } = r.data;
    mapa.set(codigo, [...(mapa.get(codigo) ?? []), consumo]);
  }
  return mapa;
}

export interface CuentaVencimientos extends EvaluacionVencimientos {
  ultimaCarga: string | null;
  ingresosSinSumar: string[];
}

/**
 * Lotes de una cuenta con su proyección y alertas A1/A2, con el mismo código que usa la pantalla
 * (`evaluarVencimientos`). `null` si la cuenta no tiene lotes cargados.
 */
export async function evaluarCuenta(
  db: Firestore,
  uid: string,
  p: { hoy: string; feriados: readonly string[]; margen: number; umbrales: UmbralesVencimiento },
  /** Si ya se leyeron, para no leerlos dos veces. */
  datos?: DatosCuenta,
): Promise<CuentaVencimientos | null> {
  const [{ lotes, existencias: guardadas }, consumosPorCodigo] = await Promise.all([datos ?? leerLotesYExistencias(db, uid), consumosRecientes(db, uid)]);
  if (lotes.length === 0) return null;

  const consumos = new Map<string, number | null>();
  const existencias = new Map<string, ExistenciaReal>();
  const promedios = promediosDeConsumo(consumosPorCodigo, p.feriados);
  for (const e of guardadas) {
    if (e.existencia === undefined) continue;
    existencias.set(e.codigo, { existencia: e.existencia, fecha: e.fecha });
    consumos.set(
      e.codigo,
      analizarRiesgo({ existencia: e.existencia, consumoDiario: promedios.get(e.codigo)?.diario, fechaExistencia: e.fecha, feriados: p.feriados, margen: p.margen }).consumoDiario,
    );
  }

  const evaluacion = evaluarVencimientos({ lotes, consumos, existencias, hoy: p.hoy, feriados: p.feriados, umbrales: p.umbrales });
  const ultimaCarga = ultimaCargaLotes(lotes);
  return { ...evaluacion, ultimaCarga, ingresosSinSumar: ingresosSinSumar(ultimaCarga, p.hoy) };
}
