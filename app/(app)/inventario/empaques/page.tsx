'use client';

import { ArrowLeft, Search, Upload } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useEmpaques } from '@/components/empaques/useEmpaques';
import { Pantalla } from '@/components/layout/Pantalla';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { guardarEmpaques } from '@/lib/db/usuario';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { coincide } from '@/lib/domain/busqueda';
import { leerArchivoEmpaques, textoEmpaque } from '@/lib/domain/empaques';
import { useProductos } from '@/lib/medicamentos/useMedicamentos';

type Filtro = 'pendientes' | 'registrados' | 'todos';
const PAGINA = 50;

export default function Empaques() {
  const { estado } = useAuth();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const [existencias, setExistencias] = useState<Existencia[] | undefined>(undefined);
  const [consulta, setConsulta] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('pendientes');
  const [visibles, setVisibles] = useState(PAGINA);
  const buscar = useDeferredValue(consulta);
  const { empaques, cargando, abrir, hoja } = useEmpaques();

  const { mostrar } = useToast();

  async function importar(archivo: File) {
    if (!uid) return;
    const r = leerArchivoEmpaques(await archivo.text(), empaques);
    if (!r) return mostrar('Ese archivo no es una lista de empaques.', { tono: 'error' });
    const resumen = `${r.yaRegistrados > 0 ? ` ${r.yaRegistrados} ya estaban.` : ''}${r.invalidos > 0 ? ` ${r.invalidos} no se entendieron.` : ''}`;
    if (r.nuevos.length === 0) return mostrar(`No hay empaques nuevos.${resumen}`);
    const fallo = () => mostrar('No se pudieron guardar los empaques.', { tono: 'error' });
    void guardarEmpaques(uid, r.nuevos).catch(fallo);
    mostrar(`${r.nuevos.length} empaques importados.${resumen}`, {
      tono: 'ok',
      accion: { etiqueta: 'Deshacer', alPulsar: () => void guardarEmpaques(uid, r.nuevos.map(([codigo]) => [codigo, null])).catch(fallo) },
    });
  }

  useEffect(() => {
    if (!uid) return;
    return suscribirExistencias(uid, setExistencias);
  }, [uid]);

  const productos = useProductos(useMemo(() => existencias ?? [], [existencias]));
  const registrados = useMemo(() => productos.filter((p) => empaques.has(p.codigo)).length, [productos, empaques]);
  const lista = useMemo(
    () => productos.filter((p) => (filtro === 'todos' || empaques.has(p.codigo) === (filtro === 'registrados')) && coincide(buscar, p.codigo, p.descripcion)),
    [productos, empaques, filtro, buscar],
  );

  if (estado.fase !== 'listo') return null;
  const chips: { id: Filtro; etiqueta: string }[] = [
    { id: 'pendientes', etiqueta: `Pendientes (${productos.length - registrados})` },
    { id: 'registrados', etiqueta: `Registrados (${registrados})` },
    { id: 'todos', etiqueta: `Todos (${productos.length})` },
  ];

  return (
    <Pantalla titulo="Empaques">
      <Link href="/inventario/" className="-mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Inventario
      </Link>
      <p className="text-sm text-text-muted">Cuántas unidades trae cada caja. El Pedido al ALDI lo usa para mostrar las cajas aproximadas.</p>

      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 self-start rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent focus-within:ring-2 focus-within:ring-accent">
        <Upload aria-hidden className="size-4" />
        Importar archivo de empaques
        <input
          type="file"
          accept=".json,application/json"
          disabled={cargando}
          className="sr-only"
          onChange={(e) => {
            const archivo = e.target.files?.[0];
            e.target.value = '';
            if (archivo) void importar(archivo);
          }}
        />
      </label>

      <label className="relative block">
        <span className="sr-only">Buscar por código o nombre</span>
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-text-muted" />
        <input
          type="search"
          value={consulta}
          placeholder="Código o nombre"
          onChange={(e) => {
            setConsulta(e.target.value);
            setVisibles(PAGINA);
          }}
          className="min-h-11 w-full rounded-2xl bg-surface-2 pr-4 pl-10 text-text placeholder:text-text-muted"
        />
      </label>
      <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Filtrar">
        {chips.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={filtro === c.id}
            onClick={() => {
              setFiltro(c.id);
              setVisibles(PAGINA);
            }}
            className={`min-h-11 shrink-0 rounded-full px-4 text-sm transition duration-200 ${filtro === c.id ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`}
          >
            {c.etiqueta}
          </button>
        ))}
      </div>

      {existencias === undefined || cargando ? (
        <Card role="status" className="animate-pulse text-center text-sm text-text-muted">
          Cargando…
        </Card>
      ) : lista.length === 0 ? (
        <Card className="text-center text-sm text-text-muted">No hay productos en esta vista.</Card>
      ) : (
        <ul className="flex flex-col gap-2">
          {lista.slice(0, visibles).map((p) => {
            const e = empaques.get(p.codigo);
            return (
              <li key={p.codigo}>
                <button type="button" onClick={() => abrir(p)} className="flex min-h-11 w-full flex-col rounded-2xl bg-surface p-3 text-left">
                  <span className="font-mono text-xs text-text-muted">
                    {p.codigo} · {p.ud}
                  </span>
                  <span className="text-sm">{p.descripcion}</span>
                  <span className={`text-xs ${e ? 'text-ok' : 'text-text-muted'}`}>{e ? textoEmpaque(e) : 'Pendiente'}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {lista.length > visibles && (
        <button type="button" onClick={() => setVisibles((v) => v + PAGINA)} className="min-h-11 rounded-2xl bg-surface-2 text-sm font-semibold">
          Mostrar más ({lista.length - visibles})
        </button>
      )}
      {hoja}
    </Pantalla>
  );
}
