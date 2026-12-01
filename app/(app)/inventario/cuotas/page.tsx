'use client';

import { ArrowLeft, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Pantalla } from '@/components/layout/Pantalla';
import { BotonesExportar } from '@/components/reportes/BotonesExportar';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/lib/auth/AuthProvider';
import { suscribirConsumosRecientes } from '@/lib/db/consumos';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { coincide } from '@/lib/domain/busqueda';
import { hoyCostaRica } from '@/lib/domain/calendario';
import {
  cambioPorcentual,
  DIAS_MINIMOS_CONSUMO,
  ETIQUETA_GRUPO,
  MARGEN_CUOTA_INICIAL,
  MARGENES_CUOTA,
  notaCuota,
  ORDEN_GRUPOS,
  sugerirCuotas,
  UMBRALES_CUOTA,
  type GrupoCuota,
} from '@/lib/domain/cuotas';
import { formatearNumero } from '@/lib/domain/formato';
import { esMedicamento } from '@/lib/domain/lotes';
import type { ConsumoImportado } from '@/lib/domain/riesgo';
import { deUnidadesBase } from '@/lib/domain/unidades';
import { reporteCuotas } from '@/lib/reports/cuotas';
import { sinMarcados } from '@/lib/domain/marcados';
import { useMarcas } from '@/lib/marcados/useMarcas';

const PAGINA = 50;

const EXPLICACION: Record<GrupoCuota, string> = {
  corta: 'Se consume más de lo que permite la cuota: riesgo de quedarse sin producto.',
  sinCuota: 'Se consume pero SIFA no tiene cuota asignada.',
  excesiva: 'La cuota permite bastante más de lo que se consume: riesgo de que se venza.',
  revisar: 'No se sugiere un valor: están en 0 o no registran consumo. Revísalos a mano.',
};

export default function CuotasPantalla() {
  const { estado } = useAuth();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const es771 = estado.fase === 'listo' && (estado.sesion.unidad === '771' || estado.sesion.rol === 'superadmin');
  // `undefined` = cargando.
  const [existencias, setExistencias] = useState<Existencia[] | undefined>(undefined);
  const [consumos, setConsumos] = useState<Map<string, ConsumoImportado[]> | undefined>(undefined);
  const [margen, setMargen] = useState<number>(MARGEN_CUOTA_INICIAL);
  const [umbral, setUmbral] = useState<number>(20);
  const [grupo, setGrupo] = useState<GrupoCuota>('corta');
  const [consulta, setConsulta] = useState('');
  const [soloMedicamentos, setSoloMedicamentos] = useState(false);
  const [visibles, setVisibles] = useState(PAGINA);

  useEffect(() => {
    if (!uid || !es771) return;
    const bajas = [suscribirExistencias(uid, setExistencias), suscribirConsumosRecientes(uid, setConsumos)];
    return () => bajas.forEach((b) => b());
  }, [uid, es771]);

  const { marcas, cargando: cargandoMarcas } = useMarcas();
  const calculado = useMemo(
    () => (existencias && consumos && !cargandoMarcas ? sugerirCuotas(sinMarcados(existencias, marcas), consumos, { margen, umbral }) : null),
    [existencias, consumos, margen, umbral, marcas, cargandoMarcas],
  );
  const filtradas = useMemo(
    () => (calculado?.sugerencias ?? []).filter((s) => (!soloMedicamentos || esMedicamento(s.codigo)) && coincide(consulta, s.codigo, s.descripcion)),
    [calculado, consulta, soloMedicamentos],
  );
  const cuentas = useMemo(() => {
    const c: Record<GrupoCuota, number> = { corta: 0, sinCuota: 0, excesiva: 0, revisar: 0 };
    for (const s of filtradas) c[s.grupo]++;
    return c;
  }, [filtradas]);
  const lista = useMemo(() => filtradas.filter((s) => s.grupo === grupo), [filtradas, grupo]);

  if (estado.fase !== 'listo' || !uid) return null;
  if (!es771) {
    return (
      <Pantalla titulo="Cuotas">
        <Card className="text-sm text-text-muted">La sugerencia de cuotas es del Almacén Local 771.</Card>
      </Pantalla>
    );
  }
  const sesion = estado.sesion;
  const emisor = () => ({ usuario: sesion.nombre, unidad: sesion.unidad ?? '', generadoEn: new Date() });
  const armar = (items: typeof filtradas) => () => reporteCuotas(items, { margen, umbral, diasDeConsumo: calculado?.diasDeConsumo ?? 0 }, emisor(), hoyCostaRica());
  const reiniciar = () => setVisibles(PAGINA);
  const chip = (activo: boolean) =>
    `min-h-11 shrink-0 rounded-full px-4 text-sm transition duration-200 ${activo ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`;
  const enUD = (base: number | null, ud: string) => (base === null ? '—' : formatearNumero(deUnidadesBase(base, ud)));

  return (
    <Pantalla titulo="Cuotas">
      <Link href="/inventario/" className="-mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Inventario
      </Link>
      <p className="text-sm text-text-muted">
        La cuota debe cubrir el mes que pasa entre un ingreso y otro. Stocky compara cada cuota con el consumo de un mes y sugiere un valor; el cambio se hace en SIFA.
      </p>

      <section aria-label="Parámetros" className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Cuánto debe cubrir la cuota</h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Margen sobre el consumo de un mes">
            {MARGENES_CUOTA.map((m) => (
              <button key={m} type="button" aria-pressed={margen === m} onClick={() => { setMargen(m); reiniciar(); }} className={chip(margen === m)}>
                {m === 1 ? '1 mes' : `${formatearNumero(m)} meses`}
              </button>
            ))}
          </div>
          <p className="text-xs text-text-muted">
            El pedido se hace al menos 9 días antes del ingreso y la cuota debe durar hasta el siguiente: 37 a 44 días. Con 1,35 meses (41 días) alcanza cuando los ingresos están a 4 semanas; si están a 5, quedan unos 3 días sin cubrir (1,5 los cubre).
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Sugerir cambios desde una diferencia de</h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Diferencia mínima">
            {UMBRALES_CUOTA.map((u) => (
              <button key={u} type="button" aria-pressed={umbral === u} onClick={() => { setUmbral(u); reiniciar(); }} className={chip(umbral === u)}>
                {u} %
              </button>
            ))}
          </div>
        </div>
      </section>

      {!calculado ? (
        <Card role="status" className="animate-pulse text-center text-sm text-text-muted">
          Cargando…
        </Card>
      ) : existencias?.length === 0 || calculado.diasDeConsumo === 0 ? (
        <Card className="text-sm text-text-muted">
          Para sugerir cuotas necesitas las existencias y un reporte de consumos.{' '}
          <Link href="/importar/" className="font-semibold text-accent">
            Importar reportes
          </Link>
          .
        </Card>
      ) : (
        <>
          {calculado.diasDeConsumo < DIAS_MINIMOS_CONSUMO && (
            <p role="alert" className="rounded-2xl bg-warning/10 p-3 text-sm text-warning">
              Los consumos cargados abarcan {calculado.diasDeConsumo} días: con menos de 3 meses la sugerencia es poco confiable.
            </p>
          )}

          <label className="flex items-center gap-2 rounded-2xl bg-surface-2 px-3">
            <Search aria-hidden className="size-4 text-text-muted" />
            <input
              type="search"
              aria-label="Buscar por código o nombre"
              placeholder="Buscar por código o nombre"
              value={consulta}
              onChange={(e) => { setConsulta(e.target.value); reiniciar(); }}
              className="min-h-11 w-full bg-transparent text-text placeholder:text-text-muted"
            />
          </label>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" className="size-5 accent-[#2DD4BF]" checked={soloMedicamentos} onChange={(e) => { setSoloMedicamentos(e.target.checked); reiniciar(); }} />
            Solo medicamentos
          </label>

          <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Grupo">
            {ORDEN_GRUPOS.map((g) => (
              <button key={g} type="button" aria-pressed={grupo === g} onClick={() => { setGrupo(g); reiniciar(); }} className={chip(grupo === g)}>
                {ETIQUETA_GRUPO[g]} ({cuentas[g]})
              </button>
            ))}
          </div>
          <p className="text-xs text-text-muted">
            {EXPLICACION[grupo]} Consumos de {calculado.diasDeConsumo} días · {calculado.bien} productos con la cuota dentro de la diferencia.
          </p>

          <section aria-label="Exportar" className="flex flex-col gap-3 rounded-2xl bg-surface p-3">
            <div className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">Este grupo ({lista.length})</h2>
              <BotonesExportar deshabilitado={lista.length === 0} armar={armar(lista)} />
            </div>
            <div className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">Todos los grupos ({filtradas.length})</h2>
              <BotonesExportar deshabilitado={filtradas.length === 0} armar={armar(filtradas)} />
            </div>
          </section>

          {lista.length === 0 ? (
            <Card className="text-center text-sm text-text-muted">No hay productos en este grupo.</Card>
          ) : (
            <ul className="flex flex-col gap-2">
              {lista.slice(0, visibles).map((s) => {
                const cambio = cambioPorcentual(s);
                const nota = notaCuota(s);
                return (
                  <li key={s.codigo} className="flex flex-col gap-1 rounded-2xl bg-surface p-3">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm">{s.codigo}</span>
                      <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-text-muted">{s.ud}</span>
                      {cambio !== null && (
                        <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold">
                          {cambio > 0 ? '+' : ''}
                          {cambio} %
                        </span>
                      )}
                    </p>
                    <p className="truncate text-sm">{s.descripcion}</p>
                    <p className="text-sm tabular-nums">
                      Cuota {s.cuota > 0 ? enUD(s.cuota, s.ud) : '—'}
                      {s.sugerida !== null && (
                        <>
                          {' → '}
                          <strong>
                            {enUD(s.sugerida, s.ud)} {s.ud}
                          </strong>
                        </>
                      )}
                    </p>
                    <p className="text-xs text-text-muted">Consumo mensual {enUD(s.mensual, s.ud)}</p>
                    {nota && <p className="text-xs text-warning">{nota}</p>}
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
        </>
      )}
    </Pantalla>
  );
}
