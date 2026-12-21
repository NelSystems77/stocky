import { describe, expect, it } from 'vitest';
import { bajasInusuales, type ExistenciaAnterior } from './consistencia';

const ant = (codigo: string, existencia: number | undefined, fecha: string | undefined = '2026-12-12'): ExistenciaAnterior => ({ codigo, ud: 'CN', descripcion: `P ${codigo}`, existencia, fecha });
// 304 al mes ≈ 10 por día; entre el 12 y el 18/12 son 6 días → esperado 60.
const mensual = new Map([['a', 304], ['b', 304], ['c', 304], ['d', 304], ['f', 304]]);

describe('bajas inusuales entre reportes', () => {
  it('avisa cuando la baja pasa de 3 veces lo esperado', () => {
    const r = bajasInusuales([ant('a', 1000)], [{ codigo: 'a', existencia: 700 }], mensual, '2026-12-18');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ codigo: 'a', baja: 300, esperado: 60, dias: 6, veces: 5 });
  });
  it('no avisa si la baja cabe en 3 veces lo esperado', () => {
    expect(bajasInusuales([ant('a', 1000)], [{ codigo: 'a', existencia: 820 }], mensual, '2026-12-18')).toEqual([]); // baja 180 = 3×60
  });
  it('las subidas (ingresos) no cuentan', () => {
    expect(bajasInusuales([ant('a', 1000)], [{ codigo: 'a', existencia: 5000 }], mensual, '2026-12-18')).toEqual([]);
  });
  it('sin consumo, sin existencia en alguno de los dos reportes o sin fecha no se evalúa', () => {
    const r = bajasInusuales([ant('z', 1000), ant('b', undefined), ant('c', 1000), { ...ant('d', 1000), fecha: undefined }], [{ codigo: 'z', existencia: 0 }, { codigo: 'b', existencia: 0 }, { codigo: 'd', existencia: 0 }], mensual, '2026-12-18');
    expect(r).toEqual([]);
  });
  it('mismo día o reporte anterior a lo guardado no se evalúa', () => {
    expect(bajasInusuales([ant('a', 1000)], [{ codigo: 'a', existencia: 0 }], mensual, '2026-12-12')).toEqual([]);
    expect(bajasInusuales([ant('a', 1000)], [{ codigo: 'a', existencia: 0 }], mensual, '2026-12-01')).toEqual([]);
  });
  it('los ordena por cuántas veces se pasan', () => {
    const r = bajasInusuales([ant('a', 1000), ant('b', 1000)], [{ codigo: 'a', existencia: 700 }, { codigo: 'b', existencia: 0 }], mensual, '2026-12-18');
    expect(r.map((x) => x.codigo)).toEqual(['b', 'a']);
  });
});
