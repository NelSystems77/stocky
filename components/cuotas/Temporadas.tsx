'use client';

import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { guardarTemporadas } from '@/lib/db/usuario';
import { coincide } from '@/lib/domain/busqueda';
import { NOMBRES_TEMPORADA, validarTemporada, type Temporada } from '@/lib/domain/cuotas';
import type { ProductoBase } from '@/lib/domain/medicamentos';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];
const MAX_RESULTADOS = 6;

/** Las épocas que la persona conoce: se agregan, se ven y se quitan (con Deshacer). */
export function Temporadas({ temporadas, productos }: { temporadas: readonly Temporada[]; productos: readonly ProductoBase[] }) {
  const { estado } = useAuth();
  const { mostrar } = useToast();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const [nombre, setNombre] = useState('');
  const [meses, setMeses] = useState<number[]>([]);
  const [porcentaje, setPorcentaje] = useState('');
  const [codigos, setCodigos] = useState<string[]>([]);
  const [consulta, setConsulta] = useState('');
  const [error, setError] = useState('');

  const guardar = (lista: readonly Temporada[]) => uid && void guardarTemporadas(uid, lista).catch(() => mostrar('No se pudo guardar la temporada.', { tono: 'error' }));
  const resultados = consulta.trim().length < 2 ? [] : productos.filter((p) => !codigos.includes(p.codigo) && coincide(consulta, p.codigo, p.descripcion)).slice(0, MAX_RESULTADOS);
  const campo = 'min-h-11 rounded-xl bg-surface-2 px-3 text-sm text-text';

  function agregar(e: React.FormEvent) {
    e.preventDefault();
    const r = validarTemporada({ nombre, meses, porcentaje: Number(porcentaje.replace(',', '.')), codigos });
    if (!r.ok) return setError(r.error);
    const previas = temporadas;
    guardar([...temporadas, { id: crypto.randomUUID(), ...r.valor }]);
    mostrar('Temporada agregada.', { tono: 'ok', accion: { etiqueta: 'Deshacer', alPulsar: () => void guardar(previas) } });
    setNombre('');
    setMeses([]);
    setPorcentaje('');
    setCodigos([]);
    setError('');
  }

  function quitar(t: Temporada) {
    const previas = temporadas;
    guardar(temporadas.filter((x) => x.id !== t.id));
    mostrar('Temporada quitada.', { accion: { etiqueta: 'Deshacer', alPulsar: () => void guardar(previas) } });
  }

  return (
    <details className="rounded-2xl bg-surface p-3 text-sm">
      <summary className="min-h-11 cursor-pointer content-center font-semibold">Temporadas ({temporadas.length})</summary>
      <div className="flex flex-col gap-3">
        {temporadas.length > 0 && (
          <ul className="flex flex-col gap-1">
            {temporadas.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-1">
                <span className="min-w-0">
                  <span className="block">
                    {t.nombre} · {t.porcentaje > 0 ? '+' : ''}
                    {t.porcentaje} %
                  </span>
                  <span className="block text-xs text-text-muted">
                    {t.meses.map((m) => MESES[m - 1]).join(', ')} · {t.codigos.length === 0 ? 'todos los productos' : `${t.codigos.length} producto(s)`}
                  </span>
                </span>
                <button type="button" aria-label={`Quitar ${t.nombre}`} onClick={() => quitar(t)} className="grid size-11 shrink-0 place-items-center rounded-xl text-text-muted">
                  <Trash2 aria-hidden className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={agregar} className="flex flex-col gap-3 text-xs text-text-muted">
          <label className="flex flex-col gap-1">
            Nombre
            <input value={nombre} list="nombres-temporada" maxLength={80} onChange={(e) => setNombre(e.target.value)} className={campo} />
            <datalist id="nombres-temporada">
              {NOMBRES_TEMPORADA.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </label>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Meses">
            {MESES.map((m, i) => (
              <button
                key={m}
                type="button"
                aria-pressed={meses.includes(i + 1)}
                onClick={() => setMeses((x) => (x.includes(i + 1) ? x.filter((n) => n !== i + 1) : [...x, i + 1]))}
                className={`min-h-11 min-w-11 rounded-full px-3 text-sm ${meses.includes(i + 1) ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`}
              >
                {m}
              </button>
            ))}
          </div>
          <label className="flex flex-col gap-1">
            Cuánto cambia el consumo, en % (30 sube; -20 baja)
            <input value={porcentaje} inputMode="decimal" onChange={(e) => setPorcentaje(e.target.value)} className={campo} />
          </label>
          <label className="flex flex-col gap-1">
            Solo para estos productos (vacío = todos)
            <input value={consulta} onChange={(e) => setConsulta(e.target.value)} placeholder="Código o nombre" autoComplete="off" className={campo} />
          </label>
          {resultados.length > 0 && (
            <ul className="flex flex-col gap-1">
              {resultados.map((p) => (
                <li key={p.codigo}>
                  <button
                    type="button"
                    onClick={() => {
                      setCodigos((x) => [...x, p.codigo]);
                      setConsulta('');
                    }}
                    className="flex min-h-11 w-full flex-col rounded-xl bg-surface-2 px-3 py-1 text-left"
                  >
                    <span className="font-mono">{p.codigo}</span>
                    <span className="truncate text-sm text-text">{p.descripcion}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {codigos.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {codigos.map((c) => (
                <button key={c} type="button" aria-label={`Quitar ${c}`} onClick={() => setCodigos((x) => x.filter((n) => n !== c))} className="min-h-11 rounded-full bg-surface-2 px-3 font-mono">
                  {c} ×
                </button>
              ))}
            </div>
          )}
          {error && (
            <p role="alert" className="text-critical">
              {error}
            </p>
          )}
          <Button type="submit" variante="secundario">
            Agregar temporada
          </Button>
        </form>
      </div>
    </details>
  );
}
