import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, type Unsubscribe } from 'firebase/firestore';
import { z } from 'zod';
import { GRUPOS_GUARDADOS_772 } from '@/lib/domain/pedido772';
import { firestore } from '@/lib/firebase';
import { registrarEscritura } from './sync';

const Pedido772Schema = z.object({
  /** Día del pedido. */
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  grupo: z.enum(GRUPOS_GUARDADOS_772),
  /** Días de colchón sobre los 15, de 0 (sin colchón) a 3 (desde 2026-12-13). */
  colchon: z.number().int().min(0).max(3).optional(),
  /** Pedidos anteriores al colchón: el factor con que se calcularon. */
  factor: z.number().finite().positive().optional(),
  /** Cantidades en la UD de cada producto. */
  lineas: z.array(z.object({ codigo: z.string(), descripcion: z.string(), ud: z.string(), cantidad: z.number().finite().positive() })),
});
export type Pedido772 = z.infer<typeof Pedido772Schema> & { id: string };

const coleccion = (uid: string) => `usuarios/${uid}/pedidos772`;

export function suscribirPedidos772(uid: string, alCambiar: (lista: Pedido772[]) => void): Unsubscribe {
  return onSnapshot(
    collection(firestore(), coleccion(uid)),
    (snap) => {
      const lista = snap.docs.flatMap((d) => {
        const r = Pedido772Schema.safeParse(d.data());
        return r.success ? [{ id: d.id, ...r.data }] : [];
      });
      alCambiar(lista.sort((a, b) => b.fecha.localeCompare(a.fecha)));
    },
    () => alCambiar([]),
  );
}

/** Guarda (o restaura) un pedido. El ID nace en el cliente: funciona sin conexión. */
export function guardarPedido772(uid: string, p: Pedido772): Promise<void> {
  const { id, ...datos } = p;
  return registrarEscritura(setDoc(doc(firestore(), `${coleccion(uid)}/${id}`), { ...datos, creadoEn: serverTimestamp() }));
}

export function borrarPedido772(uid: string, id: string): Promise<void> {
  return registrarEscritura(deleteDoc(doc(firestore(), `${coleccion(uid)}/${id}`)));
}
