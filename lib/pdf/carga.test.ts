import { describe, expect, it } from 'vitest';
import { leerInforme, prepararCarga, type ArchivoLeido, type ContextoCarga, type ElementoCarga, prepararExistencias } from './carga';
import type { ResultadoConsumos } from './consumos';
import type { ResultadoLotes } from './lotes';
import type { ResultadoReporte } from './tipos';

const PARA = '110-16-0010';
const AMOXI = '110-05-0003';
const D771 = { codigo: '771', nombre: 'ALMACEN' };

const existencias = (archivo: string, fechaReporte: string, filas: [string, number][], extra: Partial<ResultadoReporte> = {}): ArchivoLeido => ({
  archivo,
  informe: {
    clase: 'existencias',
    resultado: {
      tipo: 'existenciasDespacho',
      fechaReporte,
      despacho: D771,
      centro: null,
      totalDeclarado: null,
      columnas: ['existencia'],
      filas: filas.map(([codigo, existencia]) => ({ codigo, ud: 'CN', descripcion: `PRODUCTO ${codigo}`, existencia, dudosa: false })),
      advertencias: [],
      ...extra,
    },
  },
});

const lotes = (archivo: string, fuente: ResultadoLotes['fuente'], fechaReporte: string, extra: Partial<ResultadoLotes> = {}): ArchivoLeido => ({
  archivo,
  informe: {
    clase: 'lotes',
    resultado: {
      tipo: 'lotesVencimientos',
      fuente,
      fechaReporte,
      despacho: D771,
      limite: null,
      totalDeclarado: null,
      repetidos: [],
      sumaValor: 0,
      cuadra: true,
      filas: [{ codigo: PARA, ud: 'CN', descripcion: 'CORTADO', lote: 'A1', vence: '2027-06-30', existencia: 5, valor: 0, dudosa: false }],
      advertencias: [],
      ...extra,
    },
  },
});

const consumos = (archivo: string, desde: string, hasta: string, codigos: string[] = [PARA]): ArchivoLeido => ({
  archivo,
  informe: {
    clase: 'consumos',
    resultado: {
      tipo: 'consumosBodega',
      fechaReporte: hasta,
      desde,
      hasta,
      despacho: D771,
      filas: codigos.map((codigo) => ({ codigo, descripcion: 'X', despachado: 2, promedio: 2 })),
      advertencias: [],
    } satisfies ResultadoConsumos,
  },
});

const ctx = (extra: Partial<ContextoCarga> = {}): ContextoCarga => ({
  unidad: '771',
  esSuperadmin: false,
  hoy: '2026-12-01',
  catalogo: new Set([PARA]),
  existencias: [],
  lotes: [],
  ...extra,
});

const resumen = (lista: ElementoCarga[]) => lista.map((e) => [e.archivo, e.seGuarda]);
const buscar = (lista: ElementoCarga[], archivo: string) => {
  const e = lista.find((x) => x.archivo === archivo);
  if (!e) throw new Error(`no está ${archivo}`);
  return e;
};

describe('prepararCarga', () => {
  it('ordena para guardar: existencias, lotes, consumos y al final lo ilegible', () => {
    const r = prepararCarga(
      [consumos('c.pdf', '2026-11-01', '2026-11-30'), { archivo: 'roto.pdf', error: 'No pude leer el PDF.' }, lotes('l.pdf', 'existenciasPorLote', '2026-12-01'), existencias('e.pdf', '2026-12-01', [[PARA, 5]])],
      ctx(),
    );
    expect(resumen(r)).toEqual([['e.pdf', true], ['l.pdf', true], ['c.pdf', true], ['roto.pdf', false]]);
    expect(buscar(r, 'roto.pdf').bloqueo).toBe('No pude leer el PDF.');
  });

  it('los consumos y los lotes usan las existencias que llegan en la misma carga', () => {
    const r = prepararCarga([consumos('c.pdf', '2026-11-01', '2026-11-30'), lotes('l.pdf', 'existenciasPorLote', '2026-12-01'), existencias('e.pdf', '2026-12-01', [[PARA, 5]])], ctx({ existencias: null }));
    const c = buscar(r, 'c.pdf');
    expect(c.clase === 'consumos' && c.previa.consumos).toEqual([{ codigo: PARA, ud: 'CN', descripcion: `PRODUCTO ${PARA}`, cantidad: 200 }]);
    const l = buscar(r, 'l.pdf');
    expect(l.clase === 'lotes' && l.previa.lotes[0]?.descripcion).toBe(`PRODUCTO ${PARA}`);
    expect(l.clase === 'lotes' && l.previa.revision.cuadre?.coinciden).toBe(1);
  });

  it('si se deja fuera el de existencias, los consumos que dependían de él no se pueden guardar', () => {
    const archivos = [existencias('e.pdf', '2026-12-01', [[PARA, 5]]), consumos('c.pdf', '2026-11-01', '2026-11-30')];
    const r = prepararCarga(archivos, ctx(), new Set([0]));
    expect(buscar(r, 'e.pdf')).toMatchObject({ incluido: false, seGuarda: false, bloqueo: null });
    expect(buscar(r, 'c.pdf').bloqueo).toContain('Primero importa el reporte de existencias');
  });

  it('un archivo con problema no impide guardar los demás', () => {
    const r = prepararCarga(
      [existencias('e.pdf', '2026-12-01', [[PARA, 5]]), lotes('malo.pdf', 'existenciasPorLote', '2026-12-01', { cuadra: false }), consumos('otro.pdf', '2026-11-01', '2026-11-30', [AMOXI])],
      ctx(),
    );
    expect(resumen(r)).toEqual([['e.pdf', true], ['malo.pdf', false], ['otro.pdf', false]]);
  });

  it('un reporte de otro despacho no se guarda ni aporta sus existencias', () => {
    const ajeno = existencias('ajeno.pdf', '2026-12-01', [[PARA, 5]], { despacho: { codigo: '780', nombre: 'EBAIS' } });
    const r = prepararCarga([ajeno, consumos('c.pdf', '2026-11-01', '2026-11-30')], ctx());
    expect(buscar(r, 'ajeno.pdf').bloqueo).toContain('despacho 780');
    expect(buscar(r, 'c.pdf').seGuarda).toBe(false);
  });

  it('de existencias del mismo tipo se guarda solo el más reciente', () => {
    const r = prepararCarga([existencias('nuevo.pdf', '2026-12-01', [[PARA, 9]]), existencias('viejo.pdf', '2026-11-01', [[PARA, 5]])], ctx());
    expect(resumen(r)).toEqual([['viejo.pdf', false], ['nuevo.pdf', true]]);
    expect(buscar(r, 'viejo.pdf').bloqueo).toContain('más reciente');
    // Si se deja fuera el nuevo, se puede guardar el viejo.
    expect(buscar(prepararCarga([existencias('nuevo.pdf', '2026-12-01', [[PARA, 9]]), existencias('viejo.pdf', '2026-11-01', [[PARA, 5]])], ctx(), new Set([0])), 'viejo.pdf').seGuarda).toBe(true);
  });

  it('de lotes se guarda uno solo: el de existencias por lote antes que el de vencimientos', () => {
    const archivos = [lotes('vence.pdf', 'venceBodega', '2026-12-01'), lotes('porlote.pdf', 'existenciasPorLote', '2026-12-01')];
    const r = prepararCarga(archivos, ctx());
    expect(buscar(r, 'porlote.pdf').seGuarda).toBe(true);
    expect(buscar(r, 'vence.pdf').bloqueo).toContain('porlote.pdf');
    expect(buscar(prepararCarga(archivos, ctx(), new Set([1])), 'vence.pdf').seGuarda).toBe(true);
  });

  it('si el preferido de lotes tiene un problema se usa el otro', () => {
    const r = prepararCarga([lotes('porlote.pdf', 'existenciasPorLote', '2026-12-01', { cuadra: false }), lotes('vence.pdf', 'venceBodega', '2026-12-01')], ctx());
    expect(resumen(r)).toEqual([['porlote.pdf', false], ['vence.pdf', true]]);
  });

  it('sin poder leer los lotes guardados, los lotes no se guardan', () => {
    expect(prepararCarga([lotes('l.pdf', 'existenciasPorLote', '2026-12-01')], ctx({ lotes: null }))[0]?.bloqueo).toContain('No pude leer los lotes');
  });

  it('consumos de períodos distintos se guardan todos; del mismo período, uno', () => {
    const base = ctx({ existencias: [{ codigo: PARA, ud: 'CN', descripcion: 'P' }] });
    const r = prepararCarga(
      [consumos('nov.pdf', '2026-11-01', '2026-11-30'), consumos('oct.pdf', '2026-10-01', '2026-10-31'), consumos('nov-otra-vez.pdf', '2026-11-01', '2026-11-30')],
      base,
    );
    expect(resumen(r)).toEqual([['oct.pdf', true], ['nov.pdf', true], ['nov-otra-vez.pdf', false]]);
  });

  it('un código nuevo que viene en dos reportes se crea una sola vez', () => {
    const otro = existencias('b.pdf', '2026-12-01', [[AMOXI, 1]], { tipo: 'productosEnDespacho' });
    const r = prepararCarga([existencias('a.pdf', '2026-11-30', [[PARA, 1], [AMOXI, 1]]), otro], ctx());
    const creados = r.flatMap((e) => (e.clase === 'existencias' ? e.previa.aCrear.map((p) => p.codigo) : []));
    expect(creados).toEqual([AMOXI]);
  });

  it('en la primera carga se siembra el catálogo sin marcar nada como nuevo', () => {
    const otro = existencias('b.pdf', '2026-12-01', [[PARA, 1], [AMOXI, 1]], { tipo: 'productosEnDespacho' });
    const r = prepararCarga([existencias('a.pdf', '2026-11-30', [[PARA, 1]]), otro], ctx({ catalogo: new Set() }));
    const e = r.flatMap((x) => (x.clase === 'existencias' ? [x.previa] : []));
    expect(e.map((x) => [x.sembrar, x.nuevos.length, x.aCrear.map((p) => p.codigo)])).toEqual([[true, 0, [PARA]], [true, 0, [AMOXI]]]);
  });
});

describe('leerInforme', () => {
  it('rechaza un PDF no reconocido o de otro tipo', () => {
    expect(() => leerInforme(['Factura 123'], 'auto')).toThrow('No reconozco');
    expect(() => leerInforme(['Rpt_Bod0001.rpt', 'Reporte de consumos de bodega'], 'existenciasDespacho')).toThrow('Elegiste');
  });
});

describe('reportes más antiguos que las existencias guardadas', () => {
  const guardadas = [{ codigo: PARA, ud: 'CN', descripcion: 'X', existencia: 100, fecha: '2026-11-20' }];
  const informe = (fechaReporte: string, extra: object = {}) => {
    const a = existencias('e.pdf', fechaReporte, [[PARA, 5]], extra);
    if (!('informe' in a) || a.informe.clase !== 'existencias') throw new Error('fixture');
    return a.informe.resultado;
  };
  const preparar = (r: ReturnType<typeof informe>) => prepararExistencias('e.pdf', r, ctx({ existencias: guardadas }));
  it('el de existencias se rechaza; el de la misma fecha o posterior se guarda', () => {
    expect(preparar(informe('2026-11-19')).bloqueo).toContain('más antiguo');
    expect([preparar(informe('2026-11-20')).bloqueo, preparar(informe('2026-11-21')).bloqueo]).toEqual([null, null]);
  });
  it('«Productos en despacho» antiguo guarda solo el consumo, y sin consumo se rechaza', () => {
    const conConsumo = informe('2026-11-19', { tipo: 'productosEnDespacho' });
    conConsumo.filas = conConsumo.filas.map((f) => ({ ...f, consumo: 2 }));
    const previa = preparar(conConsumo);
    expect([previa.bloqueo, previa.soloConsumo]).toEqual([null, true]);
    expect(preparar(informe('2026-11-19', { tipo: 'productosEnDespacho' })).bloqueo).toContain('más antiguo');
  });
});
