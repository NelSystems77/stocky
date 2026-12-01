import { collection, limit, onSnapshot, orderBy, query, where, type Unsubscribe } from 'firebase/firestore';
import { z } from 'zod';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { IMPORTACIONES_A_REVISAR, TIPOS_CON_CONSUMO, type ConsumoImportado } from '@/lib/domain/riesgo';
import { firestore } from '@/lib/firebase';

/** Cuántas cargas de consumo se leen (la media móvil usa las últimas 4). */
const CARGAS = 4;

const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const ConsumoSchema = z.object({
  codigo: z.string(),
  periodo: Fecha,
  desde: Fecha.optional(),
  cantidad: z.number().finite(),
});

/**
 * Consumos de las últimas 4 cargas con consumo (consumos de bodega o «Productos en despacho»), agrupados por código.
 * Solo se leen esas cargas (no todo el historial) para cuidar las lecturas de Firestore.
 */
export function suscribirConsumosRecientes(uid: string, alCambiar: (porCodigo: Map<string, ConsumoImportado[]>) => void): Unsubscribe {
  const base = `usuarios/${uid}`;
  let bajaConsumos: Unsubscribe | undefined;
  // `null` = todavía no se avisó nunca: así, sin ninguna carga de consumos (clave vacía) también se avisa la primera vez.
  let clave: string | null = null;

  const bajaImportaciones = onSnapshot(
    query(collection(firestore(), `${base}/importaciones`), orderBy('fechaReporte', 'desc'), limit(IMPORTACIONES_A_REVISAR)),
    (snap) => {
      const ids = snap.docs
        .filter((d) => TIPOS_CON_CONSUMO.includes(d.get('tipoReporte') as string))
        .slice(0, CARGAS)
        .map((d) => d.id);
      if (ids.join(',') === clave) return;
      clave = ids.join(',');
      bajaConsumos?.();
      bajaConsumos = undefined;
      if (ids.length === 0) return alCambiar(new Map());
      bajaConsumos = onSnapshot(
        query(collection(firestore(), `${base}/consumos`), where('importacionId', 'in', ids)),
        (s) => {
          const mapa = new Map<string, ConsumoImportado[]>();
          for (const d of s.docs) {
            const r = ConsumoSchema.safeParse(d.data());
            if (!r.success) continue;
            const { codigo, ...consumo } = r.data;
            mapa.set(codigo, [...(mapa.get(codigo) ?? []), consumo]);
          }
          alCambiar(mapa);
        },
        () => alCambiar(new Map()),
      );
    },
    () => alCambiar(new Map()),
  );

  return () => {
    bajaImportaciones();
    bajaConsumos?.();
  };
}

/**
 * Fecha del reporte con consumo más reciente (`null` si nunca se cargó), para la alerta A8.
 * Usa la misma consulta que las cargas de consumo (sin índice nuevo): importaciones recientes filtradas aquí.
 */
export function suscribirUltimaCargaConsumos(uid: string, alCambiar: (fecha: string | null) => void): Unsubscribe {
  return onSnapshot(
    query(collection(firestore(), `usuarios/${uid}/importaciones`), orderBy('fechaReporte', 'desc'), limit(IMPORTACIONES_A_REVISAR)),
    (snap) => {
      const d = snap.docs.find((x) => TIPOS_CON_CONSUMO.includes(x.get('tipoReporte') as string));
      const f = d?.get('fechaReporte') as { toDate?: () => Date } | undefined;
      alCambiar(f?.toDate ? hoyCostaRica(f.toDate()) : null);
    },
    () => alCambiar(null),
  );
}
