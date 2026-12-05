import { describe, expect, it } from 'vitest';
import { leerInformeExcel, type Celda } from './excel';

const existencias: Celda[][] = [
  [null, 'Fecha:', 46359],
  ['Rpt_ExistenciasDespacho.rpt'],
  ['Reporte de existencias de Despacho 771'],
  ['CODIGO', 'UD', 'DESCRIPCION DEL PRODUCTO', 'CUOTA ', 'Cuota Mínima ', 'EXISTENCIA '],
  // Como en el real: la cuota mínima queda una casilla a la derecha de su título.
  ['110-16-0010', 'CN', 'PARACETAMOL 500 MG,  TABLETA', 5220, null, 2610, 2846.8],
  ['110-01-3180', 'AM', 'MEGLUMINA', 16, null, 8, 0],
  [null, null, null, 2],
];

const consumos: Celda[][] = [
  ['Fecha', 46359],
  ['Rpt_Bod0001.rpt'],
  ['Despacho : 771 ALMACÉN LOCAL DE MEDICAMENTOS'],
  ['Reporte de consumos  de bodega'],
  ['Desde 03/09/2026  hasta 03/12/2026'],
  ['CODIGO', 'DESCRIPCION', 'CANTIDAD', 'CANTIDAD'],
  [null, null, 'DESPACHADA', 'PROMEDIO'],
  ['1-10-16-0010', 'PARACETAMOL', 12150, 4050],
  ['1-10-09-0020', 'ACETAZOLAMIDA', 40.9, 13.633333],
];

describe('reportes en Excel', () => {
  it('lee las existencias igual que el PDF, con la fecha y la UD completa', () => {
    const r = leerInformeExcel(existencias, 'auto');
    expect(r).toMatchObject({ clase: 'existencias', resultado: { tipo: 'existenciasDespacho', fechaReporte: '2026-12-03', despacho: { codigo: '771' }, totalDeclarado: 2, advertencias: [] } });
    expect(r.clase === 'existencias' && r.resultado.filas).toEqual([
      { codigo: '110-16-0010', ud: 'CN', descripcion: 'PARACETAMOL 500 MG, TABLETA', cuota: 5220, cuotaMinima: 2610, existencia: 2846.8, dudosa: false },
      { codigo: '110-01-3180', ud: 'AM', descripcion: 'MEGLUMINA', cuota: 16, cuotaMinima: 8, existencia: 0, dudosa: false },
    ]);
  });

  it('lee los consumos con su período y normaliza el código', () => {
    const r = leerInformeExcel(consumos, 'consumosBodega');
    expect(r).toMatchObject({ clase: 'consumos', resultado: { desde: '2026-09-03', hasta: '2026-12-03', fechaReporte: '2026-12-03', despacho: { codigo: '771' } } });
    expect(r.clase === 'consumos' && r.resultado.filas[1]).toEqual({ codigo: '110-09-0020', descripcion: 'ACETAZOLAMIDA', despachado: 40.9, promedio: 13.633 });
  });

  it('no usa un reporte incompleto, de otro tipo o desconocido', () => {
    const rota = [...existencias.slice(0, 5), ['110-16-0099', 'CN', 'SIN CANTIDADES']];
    expect(() => leerInformeExcel(rota, 'auto')).toThrow('incompleto');
    expect(() => leerInformeExcel(consumos, 'existenciasDespacho')).toThrow('Elegiste');
    expect(() => leerInformeExcel([['hola']], 'auto')).toThrow('No reconozco');
  });
});
