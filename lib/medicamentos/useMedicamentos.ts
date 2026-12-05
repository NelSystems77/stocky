'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth/AuthProvider';
import { suscribirUsuario } from '@/lib/db/usuario';
import { conPropios, type Categorias, type ProductoBase } from '@/lib/domain/medicamentos';

interface Datos {
  propios: ProductoBase[];
  categorias: Categorias;
}

const NADA: Datos = { propios: [], categorias: new Map() };

/** Medicamentos agregados a mano y categorías de la cuenta, en vivo (también sin conexión). */
export function useMedicamentos(): Datos & { cargando: boolean } {
  const { estado } = useAuth();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const [datos, setDatos] = useState<Datos | undefined>(undefined);

  useEffect(() => {
    if (!uid) return;
    return suscribirUsuario(uid, (d) => setDatos({ propios: d.productosPropios, categorias: d.categorias }));
  }, [uid]);

  return { ...(datos ?? NADA), cargando: datos === undefined };
}

/** Lo que se puede elegir en un registro: el último reporte más lo agregado a mano. */
export function useProductos<T extends ProductoBase>(delReporte: readonly T[]): (T | ProductoBase)[] {
  const { propios } = useMedicamentos();
  return useMemo(() => conPropios(delReporte, propios), [delReporte, propios]);
}
