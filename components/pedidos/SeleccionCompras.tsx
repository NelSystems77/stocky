'use client';

import { useMemo, useState } from 'react';
import { coincide } from '@/lib/domain/busqueda';
import type { ProductoBase } from '@/lib/domain/medicamentos';

export type GrupoCompras = 'compras' | 'transito' | 'ambos';

const GRUPOS: { id: GrupoCompras; etiqueta: string }[] = [
  { id: 'compras', etiqueta: 'Compras' },
  { id: 'transito', etiqueta: 'Tránsito' },
  { id: 'ambos', etiqueta: 'Compras y Tránsito' },
];
const PAGINA = 30;

interface Props {
  grupo: GrupoCompras;
  alCambiarGrupo: (g: GrupoCompras) => void;
  /** Productos del grupo elegido. */
  productos: readonly ProductoBase[];
  /** `null` = todo el grupo. */
  elegidos: ReadonlySet<string> | null;
  alElegir: (codigos: ReadonlySet<string> | null) => void;
}

/** Qué entra al pedido de Compras: todo el grupo o solo los productos que la persona marque. */
export function SeleccionCompras({ grupo, alCambiarGrupo, productos, elegidos, alElegir }: Props) {
  const [consulta, setConsulta] = useState('');
  const [visibles, setVisibles] = useState(PAGINA);
  const lista = useMemo(() => productos.filter((p) => coincide(consulta, p.codigo, p.descripcion)), [productos, consulta]);
  const cuantos = elegidos ? productos.filter((p) => elegidos.has(p.codigo)).length : productos.length;
  const chip = (activo: boolean) => `min-h-11 rounded-full px-4 text-sm transition duration-200 ${activo ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`;

  function alternar(codigo: string) {
    const nuevo = new Set(elegidos ?? []);
    if (!nuevo.delete(codigo)) nuevo.add(codigo);
    alElegir(nuevo);
  }

  return (
    <section aria-label="Qué entra al pedido" className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Grupo">
        {GRUPOS.map((g) => (
          <button key={g.id} type="button" aria-pressed={grupo === g.id} onClick={() => alCambiarGrupo(g.id)} className={chip(grupo === g.id)}>
            {g.etiqueta}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Productos">
        <button type="button" aria-pressed={elegidos === null} onClick={() => alElegir(null)} className={chip(elegidos === null)}>
          Todo el grupo
        </button>
        <button type="button" aria-pressed={elegidos !== null} onClick={() => alElegir(elegidos ?? new Set())} className={chip(elegidos !== null)}>
          Los que yo elija
        </button>
      </div>
      <p className="text-xs text-text-muted">
        Entran {cuantos} de {productos.length} productos del grupo. La categoría de cada uno se cambia en Inventario.
      </p>

      {elegidos !== null && (
        <div className="flex flex-col gap-2">
          <input
            type="search"
            aria-label="Buscar para elegir"
            placeholder="Código o nombre"
            value={consulta}
            onChange={(e) => {
              setConsulta(e.target.value);
              setVisibles(PAGINA);
            }}
            className="min-h-11 rounded-xl bg-surface-2 px-3 text-sm text-text placeholder:text-text-muted"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => alElegir(new Set([...elegidos, ...lista.map((p) => p.codigo)]))} className="min-h-11 rounded-xl px-3 text-xs font-semibold text-accent">
              Marcar los {lista.length} de la lista
            </button>
            <button type="button" onClick={() => alElegir(new Set())} className="min-h-11 rounded-xl px-3 text-xs text-text-muted">
              Desmarcar todo
            </button>
          </div>
          <ul className="flex flex-col gap-1">
            {lista.slice(0, visibles).map((p) => (
              <li key={p.codigo}>
                <label className="flex min-h-11 items-center gap-3 rounded-xl bg-surface-2 px-3 py-1">
                  <input type="checkbox" className="size-5 accent-[#2DD4BF]" checked={elegidos.has(p.codigo)} onChange={() => alternar(p.codigo)} />
                  <span className="min-w-0">
                    <span className="block font-mono text-xs text-text-muted">{p.codigo}</span>
                    <span className="block truncate text-sm">{p.descripcion}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {lista.length > visibles && (
            <button type="button" onClick={() => setVisibles((v) => v + PAGINA)} className="min-h-11 rounded-xl bg-surface-2 text-sm font-semibold">
              Mostrar más ({lista.length - visibles})
            </button>
          )}
        </div>
      )}
    </section>
  );
}
