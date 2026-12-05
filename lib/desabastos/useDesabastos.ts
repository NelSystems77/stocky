'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth/AuthProvider';
import { suscribirDesabastos } from '@/lib/db/desabastos';
import type { Desabasto } from '@/lib/domain/desabastos';

/** Desabastos de la cuenta (solo 771 y superadmin); `undefined` mientras cargan. */
export function useDesabastos(): Desabasto[] | undefined {
  const { estado } = useAuth();
  const uid = estado.fase === 'listo' && (estado.sesion.unidad === '771' || estado.sesion.rol === 'superadmin') ? estado.sesion.uid : null;
  const [lista, setLista] = useState<Desabasto[] | undefined>(undefined);

  useEffect(() => {
    if (!uid) return;
    return suscribirDesabastos(uid, setLista);
  }, [uid]);

  return lista;
}
