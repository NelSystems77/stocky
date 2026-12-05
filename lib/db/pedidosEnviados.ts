import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, type Unsubscribe } from 'firebase/firestore';
import { z } from 'zod';
import { firestore } from '@/lib/firebase';
import { registrarEscritura } from './sync';

const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const PedidoEnviadoSchema = z.object({
  periodo: z.string().regex(/^\d{4}-\d{2}$/),
  /** Día en que se importó (y se congeló la propuesta). */
  fecha: Fecha,
  fechaReporteSifa: Fecha.nullable(),
  /** Fecha impresa en los PDF del pedido. */
  fechaPedido: Fecha.nullable().optional(),
  numeros: z.array(z.string()),
  /** Cantidades en la UD del producto. La cuota del sistema de pedido no se guarda. */
  lineas: z.array(z.object({ codigo: z.string(), ud: z.string(), cantidad: z.number().finite().nonnegative(), topado: z.boolean() })),
  propuestas: z.array(
    z.object({
      codigo: z.string(),
      descripcion: z.string(),
      ud: z.string(),
      cantidad: z.number().finite().nonnegative(),
      existencia: z.number().finite(),
      consumo: z.number().finite().nullable(),
      revisar: z.boolean().optional(),
      enCamino: z.number().finite().nonnegative().optional(),
    }),
  ),
});
export type PedidoEnviado = z.infer<typeof PedidoEnviadoSchema>;

const coleccion = (uid: string) => `usuarios/${uid}/pedidosEnviados`;
// Un documento por mes: reimportar o sumar archivos lo reemplaza.
const ref = (uid: string, periodo: string) => doc(firestore(), `${coleccion(uid)}/${periodo}`);

/** Pedidos enviados en vivo (también sin conexión), el mes más reciente primero. Los documentos inválidos se omiten. */
export function suscribirPedidosEnviados(uid: string, alCambiar: (lista: PedidoEnviado[]) => void): Unsubscribe {
  return onSnapshot(
    collection(firestore(), coleccion(uid)),
    (snap) => {
      const lista = snap.docs.flatMap((d) => {
        const r = PedidoEnviadoSchema.safeParse(d.data());
        return r.success ? [r.data] : [];
      });
      alCambiar(lista.sort((a, b) => b.periodo.localeCompare(a.periodo)));
    },
    () => alCambiar([]),
  );
}

export function guardarPedidoEnviado(uid: string, p: PedidoEnviado): Promise<void> {
  return registrarEscritura(setDoc(ref(uid, p.periodo), { ...p, actualizadoEn: serverTimestamp() }));
}

export function borrarPedidoEnviado(uid: string, periodo: string): Promise<void> {
  return registrarEscritura(deleteDoc(ref(uid, periodo)));
}
