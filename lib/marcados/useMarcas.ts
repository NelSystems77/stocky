'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth/AuthProvider';
import { suscribirUsuario } from '@/lib/db/usuario';
import type { Marcas } from '@/lib/domain/marcados';

const NINGUNA: Marcas = new Map();

/** Códigos marcados de la cuenta, en vivo (también sin conexión). `cargando` hasta conocerlos. */
export function useMarcas(): { marcas: Marcas; cargando: boolean } {
  const { estado } = useAuth();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const [marcas, setMarcas] = useState<Marcas | undefined>(undefined);

  useEffect(() => {
    if (!uid) return;
    return suscribirUsuario(uid, (d) => setMarcas(d.codigosMarcados));
  }, [uid]);

  return { marcas: marcas ?? NINGUNA, cargando: marcas === undefined };
}
