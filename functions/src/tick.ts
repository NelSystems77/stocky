import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { esDiaLaborable, hoyCostaRica, sumarDias, ZONA } from './dominio/calendario.js';
import { codigosConDiferencia, diferenciasConSifa } from './dominio/lotes.js';
import {
  AJUSTES_NOTIFICACIONES_INICIALES,
  expiraEnAviso,
  franjaDe,
  HORA_RESUMEN_MANANA,
  planificarAvisos,
  type AjustesNotificaciones,
} from './dominio/notificaciones.js';
import type { Programado, Seguimiento } from './dominio/pedidosEnvios.js';
import type { RegistroPreconteo } from './dominio/preconteo.js';
import { normalizarMargen } from './dominio/riesgo.js';
import { normalizarUmbralesVencimiento } from './dominio/vencimientos.js';
import { evaluarCuenta, leerLotesYExistencias } from './vencimientos.js';
import type { Cumplimiento, Tarea } from './dominio/tareas.js';

const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const TareaSchema = z.object({
  titulo: z.string(),
  recurrencia: z.discriminatedUnion('tipo', [
    z.object({ tipo: z.literal('unica'), fecha: Fecha }),
    z.object({ tipo: z.literal('diaria') }),
    z.object({ tipo: z.literal('diasSemana'), dias: z.array(z.number().int().min(0).max(6)) }),
    z.object({ tipo: z.literal('quincenal'), dia: z.number().int().min(0).max(6), ancla: Fecha }),
    z.object({ tipo: z.literal('mensual'), diaMes: z.number().int().min(1).max(31) }),
    z.object({ tipo: z.literal('segundoSabado') }),
    z.object({ tipo: z.literal('tercerJueves') }),
    z.object({ tipo: z.literal('tercerJuevesMas15') }),
  ]),
  hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
  prioridad: z.enum(['alta', 'media', 'baja']),
  notas: z.string(),
  activa: z.boolean(),
  desde: Fecha,
});
export const CumplimientoSchema = z.object({
  tareaId: z.string(),
  fechaOrigen: Fecha,
  estado: z.enum(['hecha', 'pospuesta', 'descartada']),
  fechaProgramada: Fecha.optional(),
  motivo: z.string().optional(),
});

const ProgramacionSchema = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('unica'), fecha: Fecha }),
  z.object({ tipo: z.literal('diaria') }),
  z.object({ tipo: z.literal('diasSemana'), dias: z.array(z.number().int().min(0).max(6)) }),
  z.object({ tipo: z.literal('quincenal'), dia: z.number().int().min(0).max(6), ancla: Fecha }),
  z.object({ tipo: z.literal('mensual'), diaMes: z.number().int().min(1).max(31) }),
  z.object({ tipo: z.literal('segundoSabado') }),
  z.object({ tipo: z.literal('tercerJueves') }),
  z.object({ tipo: z.literal('tercerJuevesMas15') }),
  z.object({ tipo: z.literal('ultimoDiaSemana'), dia: z.number().int().min(0).max(6) }),
  z.object({ tipo: z.literal('antesDelIngreso'), dias: z.number().int().min(0).max(31) }),
]);
/** Pedido o envío programado; la clase la da la colección (`tiposPedido` = pedido, `puestos` = envío). */
export const ProgramadoSchema = z.object({
  nombre: z.string(),
  recurrencias: z.array(ProgramacionSchema),
  anticipacion: z.number().int().min(0),
  activo: z.boolean(),
  desde: Fecha,
  notas: z.string(),
});
export const SeguimientoSchema = z.object({ programadoId: z.string(), fecha: Fecha, estado: z.enum(['en_tramite', 'enviado']) });

/** Entrega de preconteo sin recibir (solo interesan las que tienen `recibida` en null). */
export const PreconteoPendienteSchema = z.object({
  fecha: Fecha,
  codigo: z.string(),
  cantidad: z.number().finite(),
  presentacion: z.number().finite(),
  recibida: z.null(),
  notas: z.string().default(''),
});

export interface Envio {
  tokens: string[];
  titulo: string;
  cuerpo: string;
}
/** Envía un aviso y devuelve los tokens que ya no sirven (para borrarlos). */
export type Enviar = (envio: Envio) => Promise<string[]>;

/** Hora `HH:mm` en Costa Rica. */
function horaCostaRica(ahora: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ahora);
}

const YA_EXISTE = 6; // código gRPC ALREADY_EXISTS

/**
 * Una pasada del programador (cada 5 min): decide y envía los avisos que tocan en esta franja.
 * Cada aviso se reserva con un documento `avisosEnviados/{clave}` creado de forma atómica,
 * así que si la función corre dos veces en la misma franja no hay avisos repetidos.
 * La marca caduca a los 14 días (`expiraEn`, política TTL) para que la colección no crezca sin límite.
 */
export async function ejecutarTick(db: Firestore, enviar: Enviar, ahora: Date = new Date()): Promise<{ enviados: number }> {
  const hoy = hoyCostaRica(ahora);
  const franja = franjaDe(horaCostaRica(ahora));
  let enviados = 0;

  const usuarios = await db.collection('usuarios').where('activo', '==', true).get();
  for (const u of usuarios.docs) {
    const datos = u.data();
    const tokens: string[] = Array.isArray(datos['tokensFCM']) ? datos['tokensFCM'].filter((t): t is string => typeof t === 'string') : [];
    if (tokens.length === 0) continue;

    const ajustesGuardados = (datos['ajustes'] ?? {}) as { notificaciones?: Partial<AjustesNotificaciones>; feriados?: unknown; umbrales?: { margenRiesgo?: unknown; vencimiento?: unknown } };
    const ajustes = { ...AJUSTES_NOTIFICACIONES_INICIALES, ...ajustesGuardados.notificaciones };
    const feriados = Array.isArray(ajustesGuardados.feriados) ? ajustesGuardados.feriados.filter((f): f is string => typeof f === 'string') : [];

    const [snapTareas, snapCumpl] = await Promise.all([
      u.ref.collection('tareas').get(),
      u.ref.collection('cumplimientos').where('fechaOrigen', '>=', sumarDias(hoy, -60)).get(),
    ]);
    const tareas: Tarea[] = [];
    for (const d of snapTareas.docs) {
      const r = TareaSchema.safeParse(d.data());
      if (r.success) tareas.push({ id: d.id, ...r.data } as Tarea);
    }
    const cumplimientos: Cumplimiento[] = [];
    for (const d of snapCumpl.docs) {
      const r = CumplimientoSchema.safeParse(d.data());
      if (r.success) cumplimientos.push(r.data);
    }

    // Los pedidos y envíos solo existen en el 771; una cuenta sin ellos no tiene nada que avisar.
    const programados: Programado[] = [];
    const seguimientos: Seguimiento[] = [];
    if (franja === HORA_RESUMEN_MANANA) {
      const [snapPedidos, snapEnvios, snapSeg] = await Promise.all([
        u.ref.collection('tiposPedido').get(),
        u.ref.collection('puestos').get(),
        u.ref.collection('seguimientos').where('fecha', '>=', sumarDias(hoy, -14)).get(),
      ]);
      for (const [snap, clase] of [[snapPedidos, 'pedido'], [snapEnvios, 'envio']] as const) {
        for (const d of snap.docs) {
          const r = ProgramadoSchema.safeParse(d.data());
          if (r.success) programados.push({ id: d.id, clase, ...r.data } as Programado);
        }
      }
      for (const d of snapSeg.docs) {
        const r = SeguimientoSchema.safeParse(d.data());
        if (r.success) seguimientos.push(r.data);
      }
    }

    // Lo que se calcula sobre lotes y preconteo solo se lee a las 7:00 de un día laborable y si no se silenció.
    const manana = franja === HORA_RESUMEN_MANANA && esDiaLaborable(hoy, feriados);
    const es771 = datos['unidad'] === '771';
    const avisarDiferencias = manana && es771 && ajustes.diferenciasLotes;
    const datosLotes = (manana && ajustes.vencimientos) || avisarDiferencias ? await leerLotesYExistencias(db, u.id) : undefined;

    // Lotes por vencer: calcula lo mismo que la pantalla de Vencimientos.
    const vencimientos =
      manana && ajustes.vencimientos
        ? ((
            await evaluarCuenta(
              db,
              u.id,
              {
                hoy,
                feriados,
                margen: normalizarMargen(ajustesGuardados.umbrales?.margenRiesgo),
                umbrales: normalizarUmbralesVencimiento(ajustesGuardados.umbrales?.vencimiento),
              },
              datosLotes,
            )
          )?.resumen)
        : undefined;

    // Diferencias lotes vs existencias: se recuerda qué productos ya no cuadraban para avisar solo los nuevos.
    // Si los reportes no son comparables, no se sabe: no se avisa ni se cambia lo recordado.
    const estadoDiferencias = u.ref.collection('avisosEstado').doc('diferenciasLotes');
    let diferenciasLotes: { codigos: string[]; avisados: string[] } | undefined;
    if (avisarDiferencias && datosLotes) {
      const codigos = codigosConDiferencia(diferenciasConSifa(datosLotes.lotes, datosLotes.existencias));
      if (codigos) {
        const guardados: unknown = (await estadoDiferencias.get()).get('codigos');
        diferenciasLotes = { codigos, avisados: Array.isArray(guardados) ? guardados.filter((c): c is string => typeof c === 'string') : [] };
      }
    }

    let preconteos: RegistroPreconteo[] | undefined;
    if (manana && es771 && ajustes.entregas) {
      const snap = await u.ref.collection('preconteos').where('recibida', '==', null).get();
      preconteos = [];
      for (const d of snap.docs) {
        const r = PreconteoPendienteSchema.safeParse(d.data());
        if (r.success) preconteos.push({ id: d.id, ...r.data });
      }
    }

    for (const aviso of planificarAvisos({ tareas, cumplimientos, hoy, franja, ajustes, feriados, programados, seguimientos, vencimientos, preconteos, diferenciasLotes })) {
      const marca = u.ref.collection('avisosEnviados').doc(aviso.clave);
      try {
        // `expiraEn` es el campo de la política TTL de Firestore (colección avisosEnviados).
        await marca.create({ enviadoEn: FieldValue.serverTimestamp(), expiraEn: expiraEnAviso(ahora) });
      } catch (e) {
        if ((e as { code?: number }).code === YA_EXISTE) continue;
        throw e;
      }
      try {
        const invalidos = await enviar({ tokens, titulo: aviso.titulo, cuerpo: aviso.cuerpo });
        enviados++;
        if (invalidos.length > 0) await u.ref.update({ tokensFCM: FieldValue.arrayRemove(...invalidos) });
      } catch (e) {
        await marca.delete(); // que el próximo intento pueda reenviarlo
        throw e;
      }
    }

    // Solo después de enviar: si el envío falló, mañana siguen contando como nuevos. También se guarda cuando bajan,
    // para que un producto que vuelve a no cuadrar se avise otra vez.
    if (diferenciasLotes && diferenciasLotes.codigos.join() !== diferenciasLotes.avisados.join()) {
      await estadoDiferencias.set({ codigos: diferenciasLotes.codigos, actualizadoEn: FieldValue.serverTimestamp() });
    }
  }
  return { enviados };
}
