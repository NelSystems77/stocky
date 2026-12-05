'use client';

import { Plus, X } from 'lucide-react';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { FormularioMedicamento } from '@/components/medicamentos/FormularioMedicamento';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { guardarProductoPropio, quitarProductoPropio } from '@/lib/db/usuario';
import { parsearCodigo } from '@/lib/domain/codigos';
import { coincide } from '@/lib/domain/busqueda';
import type { ProductoBase } from '@/lib/domain/medicamentos';

interface Props {
  existencias: readonly ProductoBase[];
  producto: ProductoBase | null;
  alElegir: (p: ProductoBase | null) => void;
  /** Texto del buscador; también sirve para escribir un código que no está en la lista. */
  consulta: string;
  alCambiarConsulta: (texto: string) => void;
}

const MAX_RESULTADOS = 6;

/** Busca por código o nombre entre el último reporte y lo agregado a mano; permite elegir uno o agregar uno nuevo. */
export function BuscadorProducto({ existencias, producto, alElegir, consulta, alCambiarConsulta }: Props) {
  const id = useId();
  const buscar = useDeferredValue(consulta);
  const { estado } = useAuth();
  const { mostrar } = useToast();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const [agregando, setAgregando] = useState(false);

  function agregar(p: ProductoBase) {
    if (!uid) return;
    const error = () => mostrar('No se pudo guardar el medicamento.', { tono: 'error' });
    void guardarProductoPropio(uid, p).catch(error);
    alElegir(p);
    alCambiarConsulta('');
    setAgregando(false);
    mostrar(`${p.codigo} agregado.`, {
      tono: 'ok',
      accion: {
        etiqueta: 'Deshacer',
        alPulsar: () => {
          alElegir(null);
          void quitarProductoPropio(uid, p.codigo).catch(error);
        },
      },
    });
  }
  const resultados = useMemo(() => {
    if (producto || buscar.trim().length < 2) return [];
    return existencias.filter((p) => coincide(buscar, p.codigo, p.descripcion)).slice(0, MAX_RESULTADOS);
  }, [existencias, buscar, producto]);

  return (
    <div className="flex flex-col gap-1 text-xs text-text-muted">
      <label htmlFor={id}>Producto (código o nombre)</label>
      {producto ? (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 p-2 text-text">
          <span className="min-w-0">
            <span className="block font-mono text-xs">{producto.codigo}</span>
            <span className="block truncate text-sm">{producto.descripcion}</span>
          </span>
          <button type="button" aria-label="Quitar producto" onClick={() => alElegir(null)} className="grid size-11 shrink-0 place-items-center rounded-xl">
            <X aria-hidden className="size-4" />
          </button>
        </div>
      ) : (
        <>
          <input
            id={id}
            value={consulta}
            onChange={(e) => alCambiarConsulta(e.target.value)}
            autoComplete="off"
            className="min-h-11 rounded-xl border border-text-muted/30 bg-surface px-3 text-sm text-text"
          />
          {resultados.length > 0 && (
            <ul className="flex flex-col gap-1">
              {resultados.map((p) => (
                <li key={p.codigo}>
                  <button
                    type="button"
                    onClick={() => {
                      alElegir(p);
                      alCambiarConsulta('');
                    }}
                    className="flex min-h-11 w-full flex-col rounded-xl bg-surface-2 px-3 py-1 text-left"
                  >
                    <span className="font-mono text-xs text-text-muted">
                      {p.codigo} · {p.ud}
                    </span>
                    <span className="truncate text-sm text-text">{p.descripcion}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            aria-expanded={agregando}
            onClick={() => setAgregando((a) => !a)}
            className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-semibold text-accent"
          >
            <Plus aria-hidden className="size-4" />
            {agregando ? 'No agregar' : 'Agregar un medicamento que no aparece'}
          </button>
          {agregando && <FormularioMedicamento codigoInicial={parsearCodigo(consulta) ?? ''} existentes={existencias} alGuardar={agregar} />}
        </>
      )}
    </div>
  );
}
