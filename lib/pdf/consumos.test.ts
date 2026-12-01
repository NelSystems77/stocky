import { describe, expect, it } from 'vitest';
import { esReporteConsumos, parsearConsumos } from './consumos';
import { ErrorReporte } from './tipos';

const reporte = (filas: string[], periodo = 'Desde 30/05/2026 hasta 30/11/2026') => [
  'Pàgina 1',
  'CAJA COSTARRICENSE DE SEGURO SOCIAL',
  'Fecha 30-nov-2026',
  'Rpt_Bod0001.rp',
  'Unidad Ej.: 2217 AREA DE SALUD DE CORONADO',
  'Centro Salud : 2217 AREA DE SALUD CORONADO',
  'Despacho : 771 ALMACÉN LOCAL DE MEDICAMENTOS',
  'Reporte de consumos de bodega',
  periodo,
  'CODIGO DESCRIPCION CANTIDAD CANTIDAD',
  'DESPACHADA PROMEDIO',
  ...filas,
];

const FILAS = [
  '1-10-16-0010 PARACETAMOL 500 MG, TABLETA 20,950.000 3,491.670',
  '1-10-11-0030 ACIDO ACETIL SALICILICO 100 MG. TABLETAS. 5,314.000 885.670',
  '4-60-04-0001 BOLSAS DE PAPEL DE 1.8 KG (4 LIBRAS), DIMENSIONE 323,000.000 53,833.330',
  '1-10-46-0089 ACITRETINA 25 MG, CÁPSULA. 3.000 0.500',
];

describe('parsearConsumos', () => {
  const r = parsearConsumos(reporte(FILAS));

  it('lee el período, la fecha y el despacho', () => {
    expect(r).toMatchObject({ desde: '2026-05-30', hasta: '2026-11-30', fechaReporte: '2026-11-30', despacho: { codigo: '771', nombre: 'ALMACÉN LOCAL DE MEDICAMENTOS' } });
  });

  it('lee cada fila y unifica el código largo a XXX-XX-XXXX', () => {
    expect(r.filas).toHaveLength(4);
    expect(r.filas[0]).toEqual({ codigo: '110-16-0010', descripcion: 'PARACETAMOL 500 MG, TABLETA', despachado: 20950, promedio: 3491.67 });
    expect(r.filas[2]).toMatchObject({ codigo: '460-04-0001', despachado: 323000 });
    expect(r.advertencias).toEqual([]);
  });

  it('también acepta el código corto XXX-XX-XXXX', () => {
    expect(parsearConsumos(reporte(['110-16-0010 PARACETAMOL 60.000 10.000'])).filas[0]?.codigo).toBe('110-16-0010');
  });

  it('avisa de las líneas que no puede leer', () => {
    const x = parsearConsumos(reporte([...FILAS, 'UNA LINEA SUELTA']));
    expect(x.advertencias[0]).toContain('UNA LINEA SUELTA');
  });

  it('suma los códigos repetidos y avisa', () => {
    const x = parsearConsumos(reporte([...FILAS, '1-10-16-0010 PARACETAMOL 500 MG, TABLETA 60.000 10.000']));
    expect(x.filas.find((f) => f.codigo === '110-16-0010')?.despachado).toBe(21010);
    expect(x.advertencias.join(' ')).toContain('repetidos');
  });

  it('un despacho negativo se toma como 0 y se avisa', () => {
    const x = parsearConsumos(reporte([...FILAS, '1-10-28-0090 VALPROATO -6.000 -1.000']));
    expect(x.filas.find((f) => f.codigo === '110-28-0090')?.despachado).toBe(0);
    expect(x.advertencias.join(' ')).toContain('negativo');
  });

  it('señala una fila cuyo promedio no corresponde al despachado', () => {
    const x = parsearConsumos(reporte([...FILAS, '1-10-28-0090 VALPROATO 600.000 10.000']));
    expect(x.advertencias.join(' ')).toContain('110-28-0090');
  });

  it('sin período, sin filas o con otro reporte no sigue', () => {
    expect(() => parsearConsumos(reporte(FILAS, 'SIN FILTRO'))).toThrow(/período/);
    expect(() => parsearConsumos(reporte(FILAS, 'Desde 30/11/2026 hasta 30/05/2026'))).toThrow(/período/);
    expect(() => parsearConsumos(reporte(FILAS, 'Desde 31/02/2026 hasta 30/11/2026'))).toThrow(/período/);
    expect(() => parsearConsumos(reporte([]))).toThrow(ErrorReporte);
    expect(() => parsearConsumos(['Rpt_ExistenciasDespacho'])).toThrow(/Rpt_Bod0001/);
    expect(esReporteConsumos(['Reporte de Productos en Despacho RptSIFA032.rpt'])).toBe(false);
  });
});
