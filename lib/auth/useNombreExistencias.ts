'use client';

import { nombreExistencias } from '@/lib/pdf/tipoArchivo';
import { useAuth } from './AuthProvider';

/** «existencias 771» (o 772) según quien usa la app, para escribirlo dentro de una frase. */
export function useNombreExistencias(): string {
  const { estado } = useAuth();
  return nombreExistencias(estado.fase === 'listo' ? estado.sesion.unidad : null).toLowerCase();
}
