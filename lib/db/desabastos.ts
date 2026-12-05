import { compararCodigos } from '@/lib/domain/codigos';
import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, updateDoc, type Unsubscribe } from 'firebase/firestore';
import { z } from 'zod';
import type { Desabasto } from '@/lib/domain/desabastos';
import type { FechaISO } from '@/lib/domain/types';
import { firestore } from '@/lib/firebase';
import { registrarEscritura } from './sync';

const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const DesabastoSchema = z.object({
  codigo: z.string().min(1),
  desde: Fecha,
  hasta: Fecha.nullable(),
  cuota: z.number().finite().positive().nullable(),
  nota: z.string().max(300),
  revisado: Fecha.nullable(),
});

const coleccion = (uid: string) => `usuarios/${uid}/desabastos`;
const ref = (uid: string, id: string) => doc(firestore(), `${coleccion(uid)}/${id}`);

/** Desabastos en vivo (también sin conexión), el más reciente primero. Los documentos inválidos se omiten. */
export function suscribirDesabastos(uid: string, alCambiar: (lista: Desabasto[]) => void): Unsubscribe {
  return onSnapshot(
    collection(firestore(), coleccion(uid)),
    (snap) => {
      const lista: Desabasto[] = [];
      for (const d of snap.docs) {
        const r = DesabastoSchema.safeParse(d.data());
        if (r.success) lista.push({ id: d.id, ...r.data });
      }
      lista.sort((a, b) => b.desde.localeCompare(a.desde) || compararCodigos(a.codigo, b.codigo));
      alCambiar(lista);
    },
    () => alCambiar([]),
  );
}

/** Guarda (crea o restaura) un desabasto. El ID nace en el cliente: funciona sin conexión. */
export function guardarDesabasto(uid: string, d: Desabasto): Promise<void> {
  const { id, ...datos } = d;
  return registrarEscritura(setDoc(ref(uid, id), { ...datos, actualizadoEn: serverTimestamp() }));
}

export function cambiarDesabasto(uid: string, id: string, cambios: { hasta?: FechaISO | null; cuota?: number | null; revisado?: FechaISO | null }): Promise<void> {
  return registrarEscritura(updateDoc(ref(uid, id), { ...cambios, actualizadoEn: serverTimestamp() }));
}

export function borrarDesabasto(uid: string, id: string): Promise<void> {
  return registrarEscritura(deleteDoc(ref(uid, id)));
}
