'use client';

import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Hoja } from '@/components/ui/Hoja';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { guardarMarca, quitarMarca } from '@/lib/db/usuario';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { ETIQUETA_MARCA, MOTIVOS_MARCA, validarMarca, type Marca, type Marcas, type MotivoMarca } from '@/lib/domain/marcados';

export interface ProductoAMarcar {
  codigo: string;
  descripcion: string;
}

/**
 * Marcar o desmarcar un código, con la hoja para elegir el motivo. Devuelve `abrir` (para el botón de cada producto),
 * `quitar` (con Deshacer) y la hoja que hay que dibujar una vez en la pantalla.
 */
export function useMarcarCodigo(marcas: Marcas): { abrir: (p: ProductoAMarcar) => void; quitar: (m: Marca) => void; hoja: ReactNode } {
  const { estado } = useAuth();
  const { mostrar } = useToast();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const [producto, setProducto] = useState<ProductoAMarcar | null>(null);

  const error = (m: string) => mostrar(m, { tono: 'error' });
  const poner = (m: Marca) => uid && void guardarMarca(uid, m).catch(() => error('No se pudo guardar la marca.'));
  const sacar = (codigo: string) => uid && void quitarMarca(uid, codigo).catch(() => error('No se pudo quitar la marca.'));

  function guardar(m: Marca) {
    const previa = marcas.get(m.codigo);
    poner(m);
    mostrar(previa ? 'Marca actualizada.' : `${m.codigo} marcado: ya no cuenta en las alertas.`, {
      tono: 'ok',
      accion: { etiqueta: 'Deshacer', alPulsar: () => void (previa ? poner(previa) : sacar(m.codigo)) },
    });
    setProducto(null);
  }

  function quitar(m: Marca) {
    sacar(m.codigo);
    mostrar(`${m.codigo} vuelve a contar.`, { accion: { etiqueta: 'Deshacer', alPulsar: () => void poner(m) } });
  }

  const hoja = (
    <Hoja abierta={producto !== null} alCerrar={() => setProducto(null)} titulo="Marcar código">
      {producto && <Formulario key={producto.codigo} producto={producto} actual={marcas.get(producto.codigo)} alGuardar={guardar} />}
    </Hoja>
  );

  return { abrir: setProducto, quitar, hoja };
}

function Formulario({ producto, actual, alGuardar }: { producto: ProductoAMarcar; actual: Marca | undefined; alGuardar: (m: Marca) => void }) {
  const [motivo, setMotivo] = useState<MotivoMarca>(actual?.motivo ?? 'reemplazado');
  const [reemplazo, setReemplazo] = useState(actual?.reemplazo ?? '');
  const [nota, setNota] = useState(actual?.nota ?? '');
  const [error, setError] = useState('');
  const campo = 'min-h-11 rounded-xl bg-surface-2 px-3 text-sm text-text';

  return (
    <form
      className="flex flex-col gap-3 text-xs text-text-muted"
      onSubmit={(e) => {
        e.preventDefault();
        const r = validarMarca({ codigo: producto.codigo, motivo, reemplazo, nota }, hoyCostaRica());
        if (!r.ok) return setError(r.error);
        alGuardar(r.valor);
      }}
    >
      <p className="text-sm text-text">
        <span className="font-mono">{producto.codigo}</span> · {producto.descripcion}
      </p>
      <p>Deja de contar en agotados, bajos, riesgo, pedido al ALDI, cuotas y Chango. Sigue en el inventario, en Vencimientos y en el conteo físico.</p>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1">Motivo</legend>
        {MOTIVOS_MARCA.map((m) => (
          <label key={m} className="flex min-h-11 items-center gap-3 rounded-xl bg-surface-2 px-3 text-sm text-text">
            <input type="radio" name="motivo-marca" value={m} checked={motivo === m} onChange={() => setMotivo(m)} className="size-5 accent-[#2DD4BF]" />
            {ETIQUETA_MARCA[m]}
          </label>
        ))}
      </fieldset>
      {motivo === 'reemplazado' && (
        <label className="flex flex-col gap-1">
          Código que se usa en su lugar (opcional)
          <input value={reemplazo} onChange={(e) => setReemplazo(e.target.value)} autoComplete="off" placeholder="110-16-0010" className={`${campo} font-mono`} />
        </label>
      )}
      <label className="flex flex-col gap-1">
        {motivo === 'otro' ? 'Nota (obligatoria)' : 'Nota (opcional)'}
        <input value={nota} maxLength={300} onChange={(e) => setNota(e.target.value)} autoComplete="off" className={campo} />
      </label>
      {error && (
        <p role="alert" className="text-critical">
          {error}
        </p>
      )}
      <Button type="submit">{actual ? 'Guardar cambios' : 'Marcar código'}</Button>
    </form>
  );
}
