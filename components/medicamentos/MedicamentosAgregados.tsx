'use client';

import { Trash2 } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { guardarProductoPropio, quitarProductoPropio } from '@/lib/db/usuario';
import { categoriaDe, type Categorias, type ProductoBase } from '@/lib/domain/medicamentos';
import { FormularioMedicamento } from './FormularioMedicamento';
import { SelectorCategoria } from './SelectorCategoria';

interface Props {
  /** Códigos del último reporte. */
  delReporte: readonly { codigo: string }[];
  propios: readonly ProductoBase[];
  categorias: Categorias;
  /** La 772 no maneja categorías. */
  conCategoria: boolean;
}

/** Contenido de la hoja «Agregar medicamento»: el alta y la lista de lo agregado a mano. */
export function MedicamentosAgregados({ delReporte, propios, categorias, conCategoria }: Props) {
  const { estado } = useAuth();
  const { mostrar } = useToast();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const enReporte = new Set(delReporte.map((p) => p.codigo));

  const error = (m: string) => () => mostrar(m, { tono: 'error' });
  const poner = (p: ProductoBase) => uid && void guardarProductoPropio(uid, p).catch(error('No se pudo guardar el medicamento.'));
  const sacar = (codigo: string) => uid && void quitarProductoPropio(uid, codigo).catch(error('No se pudo quitar el medicamento.'));

  function agregar(p: ProductoBase) {
    poner(p);
    mostrar(`${p.codigo} agregado.`, { tono: 'ok', accion: { etiqueta: 'Deshacer', alPulsar: () => void sacar(p.codigo) } });
  }

  function quitar(p: ProductoBase) {
    sacar(p.codigo);
    mostrar(`${p.codigo} quitado.`, { accion: { etiqueta: 'Deshacer', alPulsar: () => void poner(p) } });
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">
        Para registrar un medicamento que todavía no trae ningún reporte de SIFA. Aparece al buscar en traslados, preconteo, dañados, vencidos y agotados.
      </p>
      <FormularioMedicamento existentes={[...delReporte, ...propios]} alGuardar={agregar} />
      {propios.length > 0 && (
        <section aria-label="Agregados a mano" className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Agregados a mano ({propios.length})</h3>
          <ul className="flex flex-col gap-1">
            {propios.map((p) => (
              <li key={p.codigo} className="flex flex-col gap-1 rounded-xl bg-surface-2 px-3 py-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block font-mono text-xs text-text-muted">
                      {p.codigo} · {p.ud}
                    </span>
                    <span className="block truncate text-sm">{p.descripcion}</span>
                    {enReporte.has(p.codigo) && <span className="block text-xs text-text-muted">Ya viene en el reporte: se usan sus datos.</span>}
                  </span>
                  <button type="button" aria-label={`Quitar ${p.codigo}`} onClick={() => quitar(p)} className="grid size-11 shrink-0 place-items-center rounded-xl text-text-muted">
                    <Trash2 aria-hidden className="size-4" />
                  </button>
                </div>
                {conCategoria && !enReporte.has(p.codigo) && <SelectorCategoria codigo={p.codigo} categoria={categoriaDe(p.codigo, categorias)} />}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
