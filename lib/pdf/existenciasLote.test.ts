import { describe, expect, it } from 'vitest';
import { esReporteExistenciasLote, parsearExistenciasLote } from './existenciasLote';

const reporte = (cuerpo: string[], productos: number | null = 2, fecha = '11/30/2026') => [
  'CAJA COSTARRICENSE DE SEGURO SOCIAL',
  `Fecha ${fecha}`,
  'Pág. 1',
  'Rpt_SIFA066.rpt',
  '2217 AREA DE SALUD DE CORONADO',
  '2217 AREA DE SALUD CORONADO',
  '771 ALMACÉN LOCAL DE MEDICAMENTOS',
  'Existencias por Lotes de vencimiento',
  'DESCRIPCION DEL PRODUCTO',
  ...cuerpo,
  ...(productos === null ? [] : [`Cantidad de Productos: ${productos}`]),
];

const CUERPO = [
  '1-10-13-0003 CN ROSUVASTATINA 10 MG TABLETAS RECUBIE EXISTENCIA REAL 2,531.760',
  'Lote: B2602253 Fecha Venc: 31/01/2029 Cant. 2,531.760',
  'Total por Lotes 2,531.760',
  '1-10-11-0030 CN ACIDO ACETIL SALICILICO 100 MG. TABLETAS EXISTENCIA REAL 780.000',
  'Lote: L521 Fecha Venc: 30/11/2027 Cant. 180.000',
  'L524 30/11/2027 600.000',
  'Total por Lotes 780.000',
];

describe('parsearExistenciasLote', () => {
  const r = parsearExistenciasLote(reporte(CUERPO));

  it('lee fecha (mes/día/año), despacho y que viene de existencias por lote', () => {
    expect(r).toMatchObject({ fuente: 'existenciasPorLote', fechaReporte: '2026-11-30', despacho: { codigo: '771' }, cuadra: true, advertencias: [] });
  });

  it('lee cada lote con su número completo, vencimiento (día/mes/año) y cantidad', () => {
    expect(r.filas.map((f) => [f.codigo, f.ud, f.lote, f.vence, f.existencia])).toEqual([
      ['110-13-0003', 'CN', 'B2602253', '2029-01-31', 2531.76],
      ['110-11-0030', 'CN', 'L521', '2027-11-30', 180],
      ['110-11-0030', 'CN', 'L524', '2027-11-30', 600],
    ]);
  });

  it('ignora la línea de etiquetas que queda sola cuando la descripción ocupa dos líneas', () => {
    const x = parsearExistenciasLote(
      reporte(['1-10-41-0043 CN MICOFENOLATO EXISTENCIA REAL 88.500', 'Lote: CIPSULA Fecha Venc: Cant.', 'PV2205 31/08/2028 88.500', 'Total por Lotes 88.500'], 1),
    );
    expect(x).toMatchObject({ cuadra: true, advertencias: [] });
    expect(x.filas[0]?.lote).toBe('PV2205');
  });

  it('un lote que cruza de página sigue siendo del mismo producto', () => {
    const x = parsearExistenciasLote(reporte([...CUERPO.slice(0, 5), 'CAJA COSTARRICENSE DE SEGURO SOCIAL', 'Fecha 11/30/2026', 'Pág. 2', ...CUERPO.slice(5)]));
    expect(x.cuadra).toBe(true);
    expect(x.filas).toHaveLength(3);
  });

  it('si falta una fila, los totales no cuadran', () => {
    const x = parsearExistenciasLote(reporte(CUERPO.filter((l) => !l.startsWith('L524'))));
    expect(x.cuadra).toBe(false);
    expect(x.advertencias.join(' ')).toContain('110-11-0030');
  });

  it('un PDF incompleto (sin la cantidad de productos o con menos) no cuadra', () => {
    expect(parsearExistenciasLote(reporte(CUERPO, null)).cuadra).toBe(false);
    expect(parsearExistenciasLote(reporte(CUERPO, 3)).cuadra).toBe(false);
    expect(parsearExistenciasLote(reporte(CUERPO.slice(0, -1))).cuadra).toBe(false);
  });

  it('un producto que no se entiende no le pasa sus lotes al anterior', () => {
    const x = parsearExistenciasLote(reporte([...CUERPO.slice(0, 2), '1-10-99-0001 CN LINEA ROTA', 'ZZ1 30/11/2027 5.000', 'Total por Lotes 5.000'], 2));
    expect(x.filas).toHaveLength(1);
    expect(x.cuadra).toBe(false);
  });

  it('si SIFA dice otra existencia real, avisa pero deja guardar', () => {
    const x = parsearExistenciasLote(reporte([CUERPO[0]!.replace('REAL 2,531.760', 'REAL 2,600.000'), ...CUERPO.slice(1)]));
    expect(x.cuadra).toBe(true);
    expect(x.advertencias.join(' ')).toContain('existencia real');
  });

  it('un lote sin número se guarda marcado', () => {
    const x = parsearExistenciasLote(reporte(['1-10-13-0003 CN X EXISTENCIA REAL 5.000', 'Lote: Fecha Venc: 31/01/2029 Cant. 5.000', 'Total por Lotes 5.000'], 1));
    expect(x.filas[0]?.lote).toBe('SIN NÚMERO');
    expect(x.advertencias[0]).toContain('sin número');
  });

  it('no acepta otro reporte ni uno sin lotes', () => {
    expect(() => parsearExistenciasLote(['Rpt_VenceBodega.rpt'])).toThrow(/Rpt_SIFA066/);
    expect(() => parsearExistenciasLote(reporte([], 0))).toThrow(/filas de lotes/);
    expect(esReporteExistenciasLote(['Reporte por Lotes Próximos a Vencer'])).toBe(false);
  });
});
