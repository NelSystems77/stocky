import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, type Unsubscribe } from 'firebase/firestore';
import { z } from 'zod';
import type { LineaAldi } from '@/lib/domain/pedidoAldi';
import { firestore } from '@/lib/firebase';
import { registrarEscritura } from './sync';

const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const LineaSchema = z.object({
  codigo: z.string().min(1),
  descripcion: z.string(),
  ud: z.string(),
  cuota: z.number().finite().nonnegative(),
  existencia: z.number().finite().nonnegative(),
  objetivo: z.number().finite().nonnegative(),
  /** Consumo esperado del período (unidades base); `null` sin consumo. Ausente en pedidos de la primera versión. */
  consumo: z.number().finite().nonnegative().nullable().optional(),
  criterio: z.enum(['consumo', 'limitadaPorCuota', 'sinConsumo', 'sinCuota', 'agotadoSinConsumo', 'desabasto', 'cobertura']).optional(),
  calculada: z.number().int().positive(),
  cantidad: z.number().int().positive(),
  antesDelIngreso: z.object({ cobertura: z.number().finite().nonnegative(), diasAlIngreso: z.number().int().positive() }).optional(),
  enCamino: z.number().finite().positive().optional(),
  factorPropio: z.number().finite().positive().optional(),
  colchon: z.number().int().nonnegative().optional(),
  pasaCuota: z.boolean().optional(),
  sobreCuota: z.boolean().optional(),
});

export const PedidoAldiSchema = z.object({
  /** Día en que se hizo el pedido. */
  fecha: Fecha,
  fechaReporteSifa: Fecha.nullable(),
  factor: z.number().finite().positive(),
  dias: z.number().int().positive(),
  /** `3` = por cobertura (días hasta el ingreso siguiente + colchón); `2` = método del libro; sin dato, el método anterior. */
  metodo: z.number().int().optional(),
  cobertura: z.object({ diasHastaIngreso: z.number().int().positive(), colchon: z.number().int().nonnegative(), doble: z.boolean().optional(), diasEntrega: z.number().int().positive().optional(), diasCiclo: z.number().int().positive().optional() }).optional(),
  lineas: z.array(LineaSchema),
});

export interface PedidoAldi extends z.infer<typeof PedidoAldiSchema> {
  id: string;
}

export interface NuevoPedidoAldi {
  fecha: string;
  fechaReporteSifa: string | null;
  factor: number;
  dias: number;
  metodo: number;
  cobertura?: { diasHastaIngreso: number; colchon: number; doble?: boolean | undefined; diasEntrega?: number | undefined; diasCiclo?: number | undefined };
  lineas: LineaAldi[];
}

/** Cada tipo de pedido tiene su historial (Chango solo lee el del ALDI). */
export type ColeccionPedidos = 'pedidosAldi' | 'pedidosCompras';
const ruta = (uid: string, c: ColeccionPedidos) => `usuarios/${uid}/${c}`;

/** Pedidos guardados en vivo (también sin conexión), el más reciente primero. Los documentos inválidos se omiten. */
export function suscribirPedidosAldi(uid: string, alCambiar: (lista: PedidoAldi[]) => void, c: ColeccionPedidos = 'pedidosAldi'): Unsubscribe {
  return onSnapshot(
    collection(firestore(), ruta(uid, c)),
    (snap) => {
      const lista: PedidoAldi[] = [];
      for (const d of snap.docs) {
        const r = PedidoAldiSchema.safeParse(d.data());
        if (r.success) lista.push({ id: d.id, ...r.data });
      }
      lista.sort((a, b) => b.fecha.localeCompare(a.fecha));
      alCambiar(lista);
    },
    () => alCambiar([]),
  );
}

/** Guarda el pedido. El ID nace en el cliente: funciona sin conexión. */
export function guardarPedidoAldi(uid: string, p: NuevoPedidoAldi, c: ColeccionPedidos = 'pedidosAldi'): Promise<void> {
  return registrarEscritura(setDoc(doc(firestore(), `${ruta(uid, c)}/${crypto.randomUUID()}`), { ...p, creadoEn: serverTimestamp() }));
}

export function borrarPedidoAldi(uid: string, id: string, c: ColeccionPedidos = 'pedidosAldi'): Promise<void> {
  return registrarEscritura(deleteDoc(doc(firestore(), `${ruta(uid, c)}/${id}`)));
}

/** Restaura un pedido borrado (Deshacer) con el mismo id. */
export function restaurarPedidoAldi(uid: string, p: PedidoAldi, c: ColeccionPedidos = 'pedidosAldi'): Promise<void> {
  const { id, ...datos } = p;
  return registrarEscritura(setDoc(doc(firestore(), `${ruta(uid, c)}/${id}`), { ...datos, creadoEn: serverTimestamp() }));
}
