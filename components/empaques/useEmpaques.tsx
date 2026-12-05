'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Hoja } from '@/components/ui/Hoja';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { guardarEmpaque, suscribirUsuario } from '@/lib/db/usuario';
import { textoEmpaque, validarEmpaque, VALORES_MAYOR, VALORES_MENOR, type Empaque, type Empaques } from '@/lib/domain/empaques';

export interface ProductoAEmpacar {
  codigo: string;
  descripcion: string;
}

const NINGUNO: Empaques = new Map();

/** Empaques de la cuenta en vivo, y la hoja para registrar o cambiar el de un producto (se dibuja una vez). */
export function useEmpaques(): { empaques: Empaques; cargando: boolean; abrir: (p: ProductoAEmpacar) => void; hoja: ReactNode } {
  const { estado } = useAuth();
  const { mostrar } = useToast();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const [empaques, setEmpaques] = useState<Empaques | undefined>(undefined);
  const [producto, setProducto] = useState<ProductoAEmpacar | null>(null);

  useEffect(() => {
    if (!uid) return;
    return suscribirUsuario(uid, (d) => setEmpaques(d.empaques));
  }, [uid]);

  function guardar(codigo: string, nuevo: Empaque | null) {
    if (!uid) return;
    const previo = empaques?.get(codigo) ?? null;
    const poner = (e: Empaque | null) => void guardarEmpaque(uid, codigo, e).catch(() => mostrar('No se pudo guardar el empaque.', { tono: 'error' }));
    poner(nuevo);
    mostrar(nuevo ? `Empaque de ${codigo} guardado.` : `Empaque de ${codigo} quitado.`, { tono: 'ok', accion: { etiqueta: 'Deshacer', alPulsar: () => poner(previo) } });
    setProducto(null);
  }

  const hoja = (
    <Hoja abierta={producto !== null} alCerrar={() => setProducto(null)} titulo="Empaque">
      {producto && <Formulario key={producto.codigo} producto={producto} actual={empaques?.get(producto.codigo)} alGuardar={(e) => guardar(producto.codigo, e)} />}
    </Hoja>
  );

  return { empaques: empaques ?? NINGUNO, cargando: empaques === undefined, abrir: setProducto, hoja };
}

function Formulario({ producto, actual, alGuardar }: { producto: ProductoAEmpacar; actual: Empaque | undefined; alGuardar: (e: Empaque | null) => void }) {
  const [usaMenor, setUsaMenor] = useState(actual ? actual.menor !== null : true);
  const [usaMayor, setUsaMayor] = useState(actual ? actual.mayor !== null : false);
  const [menor, setMenor] = useState(actual?.menor ? String(actual.menor) : '');
  const [mayor, setMayor] = useState(actual?.mayor ? String(actual.mayor) : '');
  const [error, setError] = useState('');
  const r = validarEmpaque({ usaMenor, menor, usaMayor, mayor });

  return (
    <form
      className="flex flex-col gap-3 text-xs text-text-muted"
      onSubmit={(e) => {
        e.preventDefault();
        if (!r.ok) return setError(r.error);
        alGuardar(r.valor);
      }}
    >
      <p className="text-sm text-text">
        <span className="font-mono">{producto.codigo}</span> · {producto.descripcion}
      </p>
      <p>Cuenta siempre unidades sueltas (tabletas, tubos, frascos…), no cientos ni cajitas.</p>
      <Caja titulo="Caja pequeña (empaque secundario)" activa={usaMenor} alActivar={setUsaMenor} valor={menor} alCambiar={setMenor} valores={VALORES_MENOR} />
      <Caja titulo="Caja grande (empaque terciario), en total" activa={usaMayor} alActivar={setUsaMayor} valor={mayor} alCambiar={setMayor} valores={VALORES_MAYOR} />
      {r.ok && <p className="rounded-xl bg-surface-2 p-2 text-sm text-text">{textoEmpaque(r.valor)}</p>}
      {error && (
        <p role="alert" className="text-critical">
          {error}
        </p>
      )}
      <Button type="submit">Guardar empaque</Button>
      {actual && (
        <Button type="button" variante="fantasma" onClick={() => alGuardar(null)}>
          Quitar empaque
        </Button>
      )}
    </form>
  );
}

interface PropsCaja {
  titulo: string;
  activa: boolean;
  alActivar: (v: boolean) => void;
  valor: string;
  alCambiar: (v: string) => void;
  valores: readonly number[];
}

function Caja({ titulo, activa, alActivar, valor, alCambiar, valores }: PropsCaja) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-surface-2 p-2">
      <label className="flex min-h-11 items-center gap-3 text-sm text-text">
        <input type="checkbox" className="size-5 accent-[#2DD4BF]" checked={activa} onChange={(e) => alActivar(e.target.checked)} />
        {titulo}
      </label>
      {activa && (
        <>
          <input
            inputMode="numeric"
            aria-label={`Unidades por ${titulo}`}
            placeholder="Unidades que trae"
            value={valor}
            onChange={(e) => alCambiar(e.target.value)}
            autoComplete="off"
            className="min-h-11 rounded-xl bg-surface-2 px-3 text-sm text-text"
          />
          <div className="flex flex-wrap gap-2" role="group" aria-label="Valores frecuentes">
            {valores.map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={valor === String(v)}
                onClick={() => alCambiar(String(v))}
                className={`min-h-11 min-w-11 rounded-full px-3 text-sm ${valor === String(v) ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`}
              >
                {v}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
