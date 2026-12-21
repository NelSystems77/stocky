'use client';

import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft, Plus, Search, Trash2 } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { BotonesExportar } from '@/components/reportes/BotonesExportar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Hoja } from '@/components/ui/Hoja';
import { useToast } from '@/components/ui/Toast';
import { borrarConteo, guardarLinea, quitarLinea, restaurarConteo, suscribirLineas, type Conteo } from '@/lib/db/conteos';
import { coincide } from '@/lib/domain/busqueda';
import {
  claveDeLinea,
  filasConteo,
  formatearCantidad,
  formatearDiferencia,
  gruposPorProducto,
  leerCantidad,
  resumenConteo,
  validarLoteNuevo,
  type FilaConteo,
  type GrupoConteo,
  type LineaConteo,
} from '@/lib/domain/conteo';
import { parsearCodigo } from '@/lib/domain/codigos';
import { normalizarUD } from '@/lib/domain/unidades';
import { guardarProductoPropio } from '@/lib/db/usuario';
import { useMedicamentos } from '@/lib/medicamentos/useMedicamentos';
import { reporteConteo } from '@/lib/reports/conteo';
import { FilaContar } from './FilaContar';
import { useEmpaques } from '@/components/empaques/useEmpaques';
import { textoEmpaque } from '@/lib/domain/empaques';

type Filtro = 'todos' | 'diferencias' | 'sinContar';
const PAGINA = 50;

interface Props {
  uid: string;
  conteo: Conteo;
  usuario: string;
  unidad: string;
  alVolver: () => void;
}

const fecha = (f: string) => format(parseISO(f), "d 'de' MMMM yyyy", { locale: es });

export function DetalleConteo({ uid, conteo, usuario, unidad, alVolver }: Props) {
  const { mostrar } = useToast();
  // `undefined` = cargando lo contado.
  const [lineas, setLineas] = useState<LineaConteo[] | undefined>(undefined);
  const [consulta, setConsulta] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [visibles, setVisibles] = useState(PAGINA);
  // `grupo` = lote hallado de un producto del conteo; `null` = producto que no está en SIFA.
  const [agregando, setAgregando] = useState<{ grupo: GrupoConteo | null } | null>(null);
  const porLote = conteo.modo === 'lote';
  const { empaques, abrir: editarEmpaque, hoja: hojaEmpaque } = useEmpaques();
  const buscar = useDeferredValue(consulta);
  const buscador = useRef<HTMLInputElement>(null);

  useEffect(() => suscribirLineas(uid, conteo.id, setLineas), [uid, conteo.id]);

  const filas = useMemo(() => filasConteo(conteo.foto, lineas ?? []), [conteo.foto, lineas]);
  const resumen = useMemo(() => resumenConteo(filas), [filas]);
  const filtradas = useMemo(
    () =>
      filas.filter((f) => {
        if (filtro === 'diferencias' && f.estado !== 'falta' && f.estado !== 'sobra') return false;
        if (filtro === 'sinContar' && f.estado !== 'sinContar') return false;
        return coincide(buscar, f.codigo, f.descripcion);
      }),
    [filas, filtro, buscar],
  );

  // Por lote se pagina por producto, para no partir sus lotes; los totales salen de todos sus renglones.
  const totales = useMemo(() => new Map(gruposPorProducto(filas).map((g) => [g.codigo, g])), [filas]);
  const grupos = useMemo(() => (porLote ? gruposPorProducto(filtradas) : []), [porLote, filtradas]);
  const cantidadVisible = porLote ? grupos.length : filtradas.length;

  const error = (m: string) => mostrar(m, { tono: 'error' });

  function guardar(fila: FilaConteo, contado: number, observacion: string) {
    const previa = lineas?.find((l) => claveDeLinea(l) === fila.clave);
    const linea: LineaConteo = {
      codigo: fila.codigo,
      contado,
      observacion,
      ...(fila.lote && fila.vence ? { lote: fila.lote, vence: fila.vence } : {}),
      ...(fila.fueraDeSifa ? { fueraDeSifa: { descripcion: fila.descripcion, ud: fila.ud } } : {}),
    };
    void guardarLinea(uid, conteo.id, linea).catch(() => error('No se pudo guardar lo contado.'));
    if (!previa || previa.contado !== contado) {
      // Listo para el siguiente producto: se limpia la búsqueda y el cursor vuelve al buscador. Si la persona pasó a
      // otro campo (no quedó nada enfocado), no se le quita el foco.
      if (consulta !== '') {
        setConsulta('');
        setVisibles(PAGINA);
        if (document.activeElement === document.body || document.activeElement === null) setTimeout(() => buscador.current?.focus(), 0);
      }
      mostrar('Contado guardado.', {
        tono: 'ok',
        accion: {
          etiqueta: 'Deshacer',
          alPulsar: () => void (previa ? guardarLinea(uid, conteo.id, previa) : quitarLinea(uid, conteo.id, fila.clave)).catch(() => error('No se pudo deshacer.')),
        },
      });
    }
  }

  function quitar(clave: string) {
    const previa = lineas?.find((l) => claveDeLinea(l) === clave);
    void quitarLinea(uid, conteo.id, clave).catch(() => error('No se pudo quitar lo contado.'));
    mostrar('Vuelve a «sin contar».', {
      accion: previa ? { etiqueta: 'Deshacer', alPulsar: () => void guardarLinea(uid, conteo.id, previa).catch(() => error('No se pudo deshacer.')) } : undefined,
    });
  }

  function borrar() {
    const contado = lineas ?? [];
    void borrarConteo(uid, conteo.id, contado.map(claveDeLinea)).catch(() => error('No se pudo borrar el conteo.'));
    mostrar('Conteo borrado.', {
      accion: { etiqueta: 'Deshacer', alPulsar: () => void restaurarConteo(uid, conteo, contado).catch(() => error('No se pudo restaurar.')) },
    });
    alVolver();
  }

  const chips: { id: Filtro; etiqueta: string }[] = [
    { id: 'todos', etiqueta: `Todos (${resumen.productos})` },
    { id: 'diferencias', etiqueta: `Con diferencias (${resumen.conDiferencia})` },
    { id: 'sinContar', etiqueta: `Sin contar (${resumen.sinContar})` },
  ];

  const fila = (f: FilaConteo) => (
    <FilaContar
      key={`${f.clave}-${f.contado}`}
      fila={f}
      enGrupo={porLote}
      alGuardar={(contado, obs) => guardar(f, contado, obs)}
      alQuitar={() => quitar(f.clave)}
      alRechazar={() => error('Escribe solo números (ej. 20000).')}
      {...(porLote ? {} : { alEmpaque: () => editarEmpaque({ codigo: f.codigo, descripcion: f.descripcion }), empaque: empaques.get(f.codigo) && textoEmpaque(empaques.get(f.codigo)!) })}
    />
  );

  return (
    <>
      <button type="button" onClick={alVolver} className="-mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Conteos
      </button>

      <Card className="flex flex-col gap-1">
        <p className="font-semibold">
          Conteo {porLote ? 'por lote ' : ''}del {fecha(conteo.fecha)}
        </p>
        <p className="text-xs text-text-muted">
          {conteo.fechaReporteSifa ? `SIFA según el reporte del ${fecha(conteo.fechaReporteSifa)}` : 'SIFA según el último reporte importado'} ·{' '}
          {conteo.alcance === 'todos' ? 'todos los productos' : 'lista elegida'}
          {porLote && conteo.fechaReporteLotes ? ` · lotes del ${fecha(conteo.fechaReporteLotes)}` : ''}
        </p>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
          <p>
            <span className="block text-lg font-semibold tabular-nums">
              {resumen.contados}/{resumen.productos}
            </span>
            <span className="text-xs text-text-muted">{porLote ? 'Renglones contados' : 'Contados'}</span>
          </p>
          <p>
            <span className="block text-lg font-semibold tabular-nums">-{resumen.faltantes}</span>
            <span className="text-xs text-text-muted">Faltantes</span>
          </p>
          <p>
            <span className="block text-lg font-semibold tabular-nums">+{resumen.sobrantes}</span>
            <span className="text-xs text-text-muted">Sobrantes</span>
          </p>
        </div>
      </Card>

      <section aria-label="Exportar conteo" className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
        <p className="text-sm">{filtro === 'diferencias' ? 'Exportar solo las diferencias' : 'Exportar el conteo'}</p>
        <BotonesExportar
          deshabilitado={lineas === undefined}
          armar={() => reporteConteo(filas, conteo, { usuario, unidad, generadoEn: new Date() }, filtro === 'diferencias')}
        />
      </section>

      <div className="sticky top-12 z-10 -mx-4 flex flex-col gap-2 bg-bg/90 px-4 pb-2 backdrop-blur">
        <label className="relative block">
          <span className="sr-only">Buscar por código o nombre</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-text-muted" />
          <input
            ref={buscador}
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
        <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Filtrar el conteo">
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
      </div>

      {lineas === undefined ? (
        <Card role="status" className="animate-pulse text-center text-sm text-text-muted">
          Cargando lo contado…
        </Card>
      ) : filtradas.length === 0 ? (
        <Card className="text-center text-sm text-text-muted">
          {filtro === 'diferencias' ? 'Aún no hay diferencias.' : filtro === 'sinContar' ? 'No queda nada sin contar.' : 'Ningún producto coincide con la búsqueda.'}
        </Card>
      ) : porLote ? (
        <ul className="flex flex-col gap-3">
          {grupos.slice(0, visibles).map((g) => {
            const total = totales.get(g.codigo) ?? g;
            return (
              <li key={g.codigo} className="flex flex-col gap-2 rounded-2xl bg-surface-2 p-2">
                <div className="flex items-start justify-between gap-3 px-1">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2">
                      <span className="font-mono text-sm">{g.codigo}</span>
                      {g.ud && <span className="rounded-md bg-surface px-1.5 py-0.5 text-[10px] text-text-muted">{g.ud}</span>}
                    </p>
                    <p className="truncate text-sm">{g.descripcion}</p>
                    <p className="text-xs text-text-muted">
                      Total SIFA: {formatearCantidad(total.sifa, g.ud)}
                      {total.contado !== null && ` · contado: ${formatearCantidad(total.contado, g.ud)}`}
                    </p>
                  </div>
                  <p className="shrink-0 text-right text-sm tabular-nums">
                    {total.diferencia !== null ? (
                      <span className={total.diferencia === 0 ? 'text-text-muted' : 'font-bold'}>Total {formatearDiferencia(total.diferencia, g.ud)}</span>
                    ) : (
                      <span className="text-text-muted">
                        {total.pendientes === 1 ? 'Falta 1' : `Faltan ${total.pendientes}`} por contar
                      </span>
                    )}
                  </p>
                </div>
                <button type="button" onClick={() => editarEmpaque({ codigo: g.codigo, descripcion: g.descripcion })} className="min-h-11 self-start px-1 text-left text-xs font-semibold text-accent">
                  {empaques.get(g.codigo) ? textoEmpaque(empaques.get(g.codigo)!) : 'Registrar empaque'}
                </button>
                <ul className="flex flex-col gap-1">{g.filas.map(fila)}</ul>
                <button
                  type="button"
                  onClick={() => setAgregando({ grupo: total })}
                  className="inline-flex min-h-11 items-center gap-2 self-start px-1 text-sm text-text-muted"
                >
                  <Plus aria-hidden className="size-4" />
                  Agregar un lote que no aparece
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="flex flex-col gap-2">{filtradas.slice(0, visibles).map(fila)}</ul>
      )}

      {cantidadVisible > visibles && (
        <button type="button" onClick={() => setVisibles((v) => v + PAGINA)} className="min-h-11 rounded-2xl bg-surface-2 text-sm font-semibold">
          Mostrar más ({cantidadVisible - visibles})
        </button>
      )}

      <div className="flex flex-wrap gap-2">
        <Button variante="secundario" onClick={() => setAgregando({ grupo: null })}>
          <Plus aria-hidden className="size-4" />
          Producto que no está en SIFA
        </Button>
        <Button variante="fantasma" onClick={borrar}>
          <Trash2 aria-hidden className="size-4" />
          Borrar conteo
        </Button>
      </div>

      <Hoja abierta={agregando !== null} alCerrar={() => setAgregando(null)} titulo={agregando?.grupo ? 'Lote que no aparece' : 'Producto que no está en SIFA'}>
        {agregando && (
          <FormularioFueraDeSifa
            key={agregando.grupo?.codigo ?? 'nuevo'}
            porLote={porLote}
            grupo={agregando.grupo}
            existentes={new Set(filas.map((f) => f.codigo))}
            alAgregarMedicamento={(p) => void guardarProductoPropio(uid, p).catch(() => error('No se pudo guardar el medicamento.'))}
            alGuardar={(l) => {
              void guardarLinea(uid, conteo.id, l).catch(() => error('No se pudo guardar lo contado.'));
              mostrar(agregando.grupo ? 'Lote agregado al conteo.' : 'Producto agregado al conteo.', { tono: 'ok' });
              setAgregando(null);
            }}
          />
        )}
      </Hoja>
      {hojaEmpaque}
    </>
  );
}

interface PropsFormulario {
  porLote: boolean;
  /** Producto del conteo al que se le agrega un lote; `null` si el producto no está en el conteo. */
  grupo: GrupoConteo | null;
  existentes: ReadonlySet<string>;
  alGuardar: (l: LineaConteo) => void;
  alAgregarMedicamento: (p: { codigo: string; descripcion: string; ud: string }) => void;
}

function FormularioFueraDeSifa({ porLote, grupo, existentes, alGuardar, alAgregarMedicamento }: PropsFormulario) {
  const [codigo, setCodigo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [ud, setUd] = useState('');
  const [lote, setLote] = useState('');
  const [vence, setVence] = useState('');
  const [contado, setContado] = useState('');
  const [error, setError] = useState('');
  const { propios } = useMedicamentos();

  // Si el código ya se agregó a mano, se completan su nombre y su UD.
  function cambiarCodigo(texto: string) {
    setCodigo(texto);
    const propio = propios.find((p) => p.codigo === parsearCodigo(texto));
    if (!propio) return;
    setDescripcion(propio.descripcion);
    setUd(propio.ud);
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    const c = grupo ? grupo.codigo : parsearCodigo(codigo);
    const n = leerCantidad(contado);
    if (!c) return setError('Escribe un código válido (ej. 110-16-0010).');
    if (!grupo && existentes.has(c)) return setError('Ese producto ya está en el conteo: búscalo en la lista.');
    if (!grupo && descripcion.trim() === '') return setError('Escribe el nombre del producto.');
    const datosLote = porLote ? validarLoteNuevo(lote, vence, grupo?.filas ?? []) : null;
    if (datosLote && !datosLote.ok) return setError(datosLote.error);
    if (n === null) return setError('Escribe la cantidad contada, en unidades sueltas.');
    // Un producto nuevo con su UD queda guardado para los demás registros.
    if (!grupo && ud.trim() !== '' && !propios.some((p) => p.codigo === c)) alAgregarMedicamento({ codigo: c, descripcion: descripcion.trim().slice(0, 200), ud: normalizarUD(ud).slice(0, 20) });
    alGuardar({
      codigo: c,
      contado: n,
      observacion: '',
      ...(datosLote?.ok ? datosLote.valor : {}),
      fueraDeSifa: grupo
        ? { descripcion: grupo.descripcion.slice(0, 200), ud: grupo.ud.slice(0, 20) }
        : { descripcion: descripcion.trim().slice(0, 200), ud: normalizarUD(ud).slice(0, 20) },
    });
  }

  const campo = 'min-h-11 rounded-xl bg-surface-2 px-3 text-sm text-text';
  return (
    <form onSubmit={enviar} className="flex flex-col gap-3 text-xs text-text-muted">
      <p>La existencia de SIFA se toma como 0: todo lo contado cuenta como sobrante y queda marcado «No está en SIFA».</p>
      {grupo ? (
        <p className="text-sm text-text">
          <span className="font-mono">{grupo.codigo}</span> · {grupo.descripcion}
        </p>
      ) : (
        <>
          <label className="flex flex-col gap-1">
            Código
            <input value={codigo} onChange={(e) => cambiarCodigo(e.target.value)} autoComplete="off" className={`${campo} font-mono`} />
          </label>
          <label className="flex flex-col gap-1">
            Nombre del producto
            <input value={descripcion} maxLength={200} onChange={(e) => setDescripcion(e.target.value)} autoComplete="off" className={campo} />
          </label>
          <label className="flex flex-col gap-1">
            UD (CN, FC, TR…; vacío si no la sabes)
            <input value={ud} maxLength={20} onChange={(e) => setUd(e.target.value)} autoComplete="off" className={campo} />
          </label>
        </>
      )}
      {porLote && (
        <>
          <label className="flex flex-col gap-1">
            Número de lote
            <input value={lote} maxLength={60} onChange={(e) => setLote(e.target.value)} autoComplete="off" className={`${campo} font-mono`} />
          </label>
          <label className="flex flex-col gap-1">
            Vencimiento
            <input type="date" value={vence} onChange={(e) => setVence(e.target.value)} className={campo} />
          </label>
        </>
      )}
      <label className="flex flex-col gap-1">
        Contado (unidades sueltas)
        <input value={contado} inputMode="decimal" onChange={(e) => setContado(e.target.value)} autoComplete="off" className={campo} />
      </label>
      {error && (
        <p role="alert" className="text-critical">
          {error}
        </p>
      )}
      <Button type="submit">Agregar al conteo</Button>
    </form>
  );
}
