'use client';

import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Ban, CalendarClock, ClipboardCheck, Boxes, PackagePlus, PackageX, Plus, Search, FileCheck, ShoppingCart, SlidersHorizontal, TrendingUp, Truck, Upload, Layers } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { FilaProducto } from '@/components/inventario/FilaProducto';
import { BotonesExportar } from '@/components/reportes/BotonesExportar';
import { Pantalla } from '@/components/layout/Pantalla';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/lib/auth/AuthProvider';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { coincide } from '@/lib/domain/busqueda';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { estadoStock } from '@/lib/domain/stock';
import { reporteBajos } from '@/lib/reports/construir';
import { useRiesgo } from '@/lib/riesgo/useRiesgo';
import { nombreExistencias } from '@/lib/pdf/tipoArchivo';
import { useMarcarCodigo } from '@/components/marcados/useMarcarCodigo';
import { sinMarcados } from '@/lib/domain/marcados';
import { useMarcas } from '@/lib/marcados/useMarcas';
import { MedicamentosAgregados } from '@/components/medicamentos/MedicamentosAgregados';
import { Hoja } from '@/components/ui/Hoja';
import { CATEGORIAS, categoriaDe, ETIQUETA_CATEGORIA, type Categoria } from '@/lib/domain/medicamentos';
import { useMedicamentos } from '@/lib/medicamentos/useMedicamentos';

type Filtro = 'todos' | 'bajos' | 'agotados' | 'riesgo';
const PAGINA = 50;

export default function Inventario() {
  const { estado } = useAuth();
  // `undefined` = cargando; `[]` = sin reportes importados.
  const [lista, setLista] = useState<Existencia[] | undefined>(undefined);
  const [consulta, setConsulta] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [visibles, setVisibles] = useState(PAGINA);
  const [categoria, setCategoria] = useState<Categoria | 'todas'>('todas');
  const [agregando, setAgregando] = useState(false);
  const { propios, categorias } = useMedicamentos();
  const buscar = useDeferredValue(consulta);
  const { riesgos, hayConsumos } = useRiesgo(lista);
  const { marcas } = useMarcas();
  const { abrir: marcar, hoja: hojaMarcar } = useMarcarCodigo(marcas);
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;

  useEffect(() => {
    if (!uid) return;
    return suscribirExistencias(uid, setLista);
  }, [uid]);

  const conteos = useMemo(() => {
    let bajos = 0;
    let agotados = 0;
    let enRiesgo = 0;
    for (const p of sinMarcados(lista ?? [], marcas)) {
      const e = estadoStock(p);
      if (e === 'bajo') bajos++;
      else if (e === 'agotado') agotados++;
      const n = riesgos.get(p.codigo)?.nivel;
      if (n === 'critico' || n === 'riesgo') enRiesgo++;
    }
    return { bajos, agotados, enRiesgo };
  }, [lista, riesgos, marcas]);

  const filtrada = useMemo(() => {
    const coincidentes = (lista ?? []).filter((p) => {
      // Lo marcado solo aparece en «Todos»: no es bajo, agotado ni está en riesgo.
      if (filtro !== 'todos' && marcas.has(p.codigo)) return false;
      if (categoria !== 'todas' && categoriaDe(p.codigo, categorias) !== categoria) return false;
      if (filtro === 'riesgo') {
        const n = riesgos.get(p.codigo)?.nivel;
        if (n !== 'critico' && n !== 'riesgo') return false;
      } else if (filtro !== 'todos' && estadoStock(p) !== (filtro === 'bajos' ? 'bajo' : 'agotado')) return false;
      return coincide(buscar, p.codigo, p.descripcion);
    });
    return coincidentes;
  }, [lista, buscar, filtro, riesgos, marcas, categoria, categorias]);

  if (estado.fase !== 'listo') return null;
  const conCategoria = estado.sesion.unidad !== '772';

  const fechaReporte = lista && lista.length > 0 ? new Date(Math.max(...lista.map((p) => p.actualizadoEn.toMillis()))) : undefined;
  const chips: { id: Filtro; etiqueta: string }[] = [
    { id: 'todos', etiqueta: `Todos (${lista?.length ?? 0})` },
    { id: 'riesgo', etiqueta: `En riesgo (${conteos.enRiesgo})` },
    { id: 'bajos', etiqueta: `Bajos (${conteos.bajos})` },
    { id: 'agotados', etiqueta: `Agotados (${conteos.agotados})` },
  ];

  return (
    <Pantalla titulo="Inventario">
      <div className="-mt-2 flex flex-wrap gap-2">
        <Link href="/inventario/vencimientos/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
          <CalendarClock aria-hidden className="size-4" />
          Vencimientos y lotes
        </Link>
        {estado.fase === 'listo' && estado.sesion.unidad !== '772' && (
          <Link href="/inventario/conteo/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
            <ClipboardCheck aria-hidden className="size-4" />
            Conteo físico
          </Link>
        )}
        {estado.fase === 'listo' && estado.sesion.unidad !== '772' && (
          <Link href="/inventario/pedido-aldi/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
            <PackagePlus aria-hidden className="size-4" />
            Pedido al ALDI
          </Link>
        )}
        {estado.fase === 'listo' && estado.sesion.unidad !== '772' && (
          <Link href="/inventario/pedido-compras/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
            <ShoppingCart aria-hidden className="size-4" />
            Pedido de Compras
          </Link>
        )}
        {estado.fase === 'listo' && estado.sesion.unidad !== '772' && (
          <Link href="/inventario/pedido-enviado/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
            <FileCheck aria-hidden className="size-4" />
            Pedido enviado
          </Link>
        )}
        {estado.fase === 'listo' && estado.sesion.unidad !== '772' && (
          <Link href="/inventario/exceso/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
            <Layers aria-hidden className="size-4" />
            Exceso de existencia
          </Link>
        )}
        {estado.fase === 'listo' && estado.sesion.unidad !== '772' && (
          <Link href="/inventario/factura-aldi/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
            <Truck aria-hidden className="size-4" />
            Factura del ALDI
          </Link>
        )}
        {estado.fase === 'listo' && estado.sesion.unidad !== '772' && (
          <Link href="/inventario/cuotas/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
            <SlidersHorizontal aria-hidden className="size-4" />
            Cuotas
          </Link>
        )}
        {estado.fase === 'listo' && estado.sesion.unidad !== '772' && (
          <Link href="/inventario/tendencia/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
            <TrendingUp aria-hidden className="size-4" />
            Tendencia
          </Link>
        )}
        {estado.fase === 'listo' && estado.sesion.unidad !== '772' && (
          <Link href="/inventario/desabastos/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
            <PackageX aria-hidden className="size-4" />
            Desabastos
          </Link>
        )}
        {estado.fase === 'listo' && estado.sesion.unidad !== '772' && (
          <Link href="/inventario/empaques/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
            <Boxes aria-hidden className="size-4" />
            Empaques
          </Link>
        )}
        {estado.fase === 'listo' && estado.sesion.unidad === '772' && (
          <Link href="/inventario/pedido-772/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
            <ShoppingCart aria-hidden className="size-4" />
            Pedido semanal
          </Link>
        )}
        <Link href="/inventario/marcados/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
          <Ban aria-hidden className="size-4" />
          Códigos marcados{marcas.size > 0 ? ` (${marcas.size})` : ''}
        </Link>
        <button type="button" onClick={() => setAgregando(true)} className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
          <Plus aria-hidden className="size-4" />
          Agregar medicamento{propios.length > 0 ? ` (${propios.length})` : ''}
        </button>
      </div>
      {lista === undefined && (
        <Card role="status" className="animate-pulse text-center text-sm text-text-muted">
          Cargando inventario…
        </Card>
      )}

      {lista?.length === 0 && (
        <Card className="flex flex-col items-start gap-3">
          <p className="font-semibold">Aún no hay existencias</p>
          <p className="text-sm text-text-muted">Importa el reporte de {nombreExistencias(estado.fase === 'listo' ? estado.sesion.unidad : null).toLowerCase()} para ver tu inventario.</p>
          <Link href="/importar/" className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-accent px-4 text-sm font-semibold text-bg">
            <Upload aria-hidden className="size-4" />
            Importar reporte
          </Link>
        </Card>
      )}

      {lista && lista.length > 0 && (
        <>
          <div className="sticky top-12 z-10 -mx-4 flex flex-col gap-2 bg-bg/90 px-4 pb-2 backdrop-blur">
            <label className="relative block">
              <span className="sr-only">Buscar por código o nombre</span>
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-text-muted" />
              <input
                type="search"
                inputMode="search"
                value={consulta}
                onChange={(e) => {
                  setConsulta(e.target.value);
                  setVisibles(PAGINA);
                }}
                placeholder="Código o nombre"
                className="min-h-11 w-full rounded-2xl bg-surface-2 pr-4 pl-10 text-text placeholder:text-text-muted"
              />
            </label>
            <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Filtrar por estado">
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
            {conCategoria && (
              <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Filtrar por categoría">
                {(['todas', ...CATEGORIAS] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={categoria === c}
                    onClick={() => {
                      setCategoria(c);
                      setVisibles(PAGINA);
                    }}
                    className={`min-h-11 shrink-0 rounded-full px-4 text-sm transition duration-200 ${categoria === c ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`}
                  >
                    {c === 'todas' ? 'Todas las categorías' : ETIQUETA_CATEGORIA[c]}
                  </button>
                ))}
              </div>
            )}
          </div>

          {filtro === 'bajos' && conteos.bajos > 0 && (
            <section aria-label="Exportar bajos" className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
              <p className="text-sm">Lista de productos bajos ({conteos.bajos})</p>
              <BotonesExportar
                armar={() =>
                  reporteBajos(sinMarcados(lista, marcas), fechaReporte ? hoyCostaRica(fechaReporte) : null, {
                    usuario: estado.sesion.nombre,
                    unidad: estado.sesion.unidad ?? '',
                    generadoEn: new Date(),
                  })
                }
              />
            </section>
          )}

          {filtro === 'riesgo' && (
            <p className="rounded-2xl bg-surface p-3 text-xs text-text-muted">
              {hayConsumos === false
                ? 'Para calcular el riesgo importa el reporte de consumos de bodega.'
                : 'Crítico: la existencia no alcanza hasta el próximo ingreso. En riesgo: alcanza, pero con pocos días de sobra. Se mide al día del último reporte, con el consumo diario promedio de los últimos 6 meses cargados.'}
            </p>
          )}

          <Link href="/inventario/agotados/" className="inline-flex min-h-11 items-center rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
            Registro de agotados
          </Link>

          <p className="text-xs text-text-muted">
            {filtrada.length} de {lista.length} productos
            {fechaReporte && <> · Reporte del {format(fechaReporte, "d 'de' MMM yyyy", { locale: es })}</>}
          </p>

          {filtrada.length === 0 ? (
            <Card className="text-center text-sm text-text-muted">Ningún producto coincide con la búsqueda.</Card>
          ) : (
            <ul className="flex flex-col gap-2">
              {filtrada.slice(0, visibles).map((p) => (
                <FilaProducto key={p.codigo} p={p} riesgo={riesgos.get(p.codigo)} marca={marcas.get(p.codigo)} alMarcar={() => marcar(p)} categoria={conCategoria ? categoriaDe(p.codigo, categorias) : undefined} />
              ))}
            </ul>
          )}

          {filtrada.length > visibles && (
            <button
              type="button"
              onClick={() => setVisibles((v) => v + PAGINA)}
              className="min-h-11 rounded-2xl bg-surface-2 text-sm font-semibold"
            >
              Mostrar más ({filtrada.length - visibles})
            </button>
          )}
        </>
      )}
      {hojaMarcar}
      <Hoja abierta={agregando} alCerrar={() => setAgregando(false)} titulo="Agregar medicamento">
        {agregando && <MedicamentosAgregados delReporte={lista ?? []} propios={propios} categorias={categorias} conCategoria={conCategoria} />}
      </Hoja>
    </Pantalla>
  );
}
