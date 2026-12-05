'use client';

import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { guardarCategoria } from '@/lib/db/usuario';
import { CATEGORIAS, ETIQUETA_CATEGORIA, type Categoria } from '@/lib/domain/medicamentos';

/** Categoría de un medicamento, que se cambia en el sitio (con Deshacer). */
export function SelectorCategoria({ codigo, categoria }: { codigo: string; categoria: Categoria }) {
  const { estado } = useAuth();
  const { mostrar } = useToast();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;

  function cambiar(nueva: Categoria) {
    if (!uid) return;
    const poner = (c: Categoria) => void guardarCategoria(uid, codigo, c).catch(() => mostrar('No se pudo cambiar la categoría.', { tono: 'error' }));
    poner(nueva);
    mostrar(`${codigo}: ${ETIQUETA_CATEGORIA[nueva]}.`, { tono: 'ok', accion: { etiqueta: 'Deshacer', alPulsar: () => poner(categoria) } });
  }

  return (
    <select
      aria-label={`Categoría de ${codigo}`}
      value={categoria}
      onChange={(e) => cambiar(e.target.value as Categoria)}
      className={`min-h-11 rounded-xl bg-surface-2 px-2 text-xs ${categoria === 'almacenable' ? 'text-text-muted' : 'font-semibold text-info'}`}
    >
      {CATEGORIAS.map((c) => (
        <option key={c} value={c}>
          {ETIQUETA_CATEGORIA[c]}
        </option>
      ))}
    </select>
  );
}
