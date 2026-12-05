'use client';

import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Hoja } from '@/components/ui/Hoja';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { borrarDesabasto, cambiarDesabasto, guardarDesabasto } from '@/lib/db/desabastos';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { validarDesabasto, MAX_NOTA_DESABASTO, type Desabasto } from '@/lib/domain/desabastos';
import { formatearNumero } from '@/lib/domain/formato';
import { aUnidadesBase, deUnidadesBase } from '@/lib/domain/unidades';

export interface ProductoDesabasto {
  codigo: string;
  descripcion: string;
  ud: string;
  /** Cuota de SIFA en unidades base. */
  cuota?: number | undefined;
}

/** Marcar y levantar desabastos, con Deshacer. La `hoja` se dibuja una vez en la pantalla. */
export function useAccionesDesabasto(registros: readonly Desabasto[]) {
  const { estado } = useAuth();
  const { mostrar } = useToast();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const [producto, setProducto] = useState<ProductoDesabasto | null>(null);

  const fallo = () => mostrar('No se pudo guardar el desabasto.', { tono: 'error' });

  function marcar(d: Desabasto) {
    if (!uid) return;
    void guardarDesabasto(uid, d).catch(fallo);
    mostrar(`${d.codigo} marcado en desabasto.`, { tono: 'ok', accion: { etiqueta: 'Deshacer', alPulsar: () => void borrarDesabasto(uid, d.id).catch(fallo) } });
    setProducto(null);
  }

  function levantar(d: Desabasto) {
    if (!uid) return;
    void cambiarDesabasto(uid, d.id, { hasta: hoyCostaRica() }).catch(fallo);
    mostrar(`${d.codigo}: desabasto levantado.`, { tono: 'ok', accion: { etiqueta: 'Deshacer', alPulsar: () => void cambiarDesabasto(uid, d.id, { hasta: null }).catch(fallo) } });
  }

  /** «Mantener»: no vuelve a preguntar por esa entrada. */
  function mantener(d: Desabasto, fecha: string) {
    if (!uid) return;
    void cambiarDesabasto(uid, d.id, { revisado: fecha }).catch(fallo);
    mostrar(`${d.codigo} sigue en desabasto.`, { accion: { etiqueta: 'Deshacer', alPulsar: () => void cambiarDesabasto(uid, d.id, { revisado: d.revisado }).catch(fallo) } });
  }

  function cambiarCuota(d: Desabasto, cuota: number | null) {
    if (!uid) return;
    void cambiarDesabasto(uid, d.id, { cuota }).catch(fallo);
    mostrar(`${d.codigo}: cuota actualizada.`, { accion: { etiqueta: 'Deshacer', alPulsar: () => void cambiarDesabasto(uid, d.id, { cuota: d.cuota }).catch(fallo) } });
  }

  const hoja: ReactNode = (
    <Hoja abierta={producto !== null} alCerrar={() => setProducto(null)} titulo="Marcar en desabasto">
      {producto && <Formulario key={producto.codigo} producto={producto} registros={registros} alGuardar={marcar} />}
    </Hoja>
  );

  return { abrir: setProducto, levantar, mantener, cambiarCuota, hoja };
}

function Formulario({ producto, registros, alGuardar }: { producto: ProductoDesabasto; registros: readonly Desabasto[]; alGuardar: (d: Desabasto) => void }) {
  const [cuota, setCuota] = useState('');
  const [nota, setNota] = useState('');
  const [error, setError] = useState('');
  const campo = 'min-h-11 rounded-xl bg-surface-2 px-3 text-sm text-text';
  const deSifa = producto.cuota && producto.cuota > 0 ? formatearNumero(deUnidadesBase(producto.cuota, producto.ud)) : null;

  return (
    <form
      className="flex flex-col gap-3 text-xs text-text-muted"
      onSubmit={(e) => {
        e.preventDefault();
        const n = cuota.trim() === '' ? null : aUnidadesBase(Number(cuota.replace(',', '.')), producto.ud);
        const r = validarDesabasto({ codigo: producto.codigo, cuota: n, nota }, registros);
        if (!r.ok) return setError(r.error);
        alGuardar({ id: crypto.randomUUID(), ...r.valor, desde: hoyCostaRica(), hasta: null, revisado: null });
      }}
    >
      <p className="text-sm text-text">
        <span className="font-mono">{producto.codigo}</span> · {producto.descripcion}
      </p>
      <p>Mientras esté marcado, el Pedido al ALDI pide la cuota por el factor, sin usar su consumo. Cuando entre producto te preguntaré si levantas la marca.</p>
      <label className="flex flex-col gap-1">
        Cuota a mano ({producto.ud}) {deSifa ? `— vacío usa la de SIFA: ${deSifa}` : '— no tiene cuota en SIFA'}
        <input value={cuota} inputMode="decimal" onChange={(e) => setCuota(e.target.value)} autoComplete="off" className={campo} />
      </label>
      <label className="flex flex-col gap-1">
        Nota (opcional)
        <input value={nota} maxLength={MAX_NOTA_DESABASTO} onChange={(e) => setNota(e.target.value)} autoComplete="off" className={campo} />
      </label>
      {error && (
        <p role="alert" className="text-critical">
          {error}
        </p>
      )}
      <Button type="submit">Marcar en desabasto</Button>
    </form>
  );
}
