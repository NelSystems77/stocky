import { describe, expect, it } from 'vitest';
import { contarPorUmbral, productosConExceso, type ProductoExceso } from './exceso';

const p = (codigo: string, existencia: number | undefined, consumoMensual: number | null | undefined, ud = 'CN'): ProductoExceso => ({ codigo, ud, descripcion: `P ${codigo}`, existencia, consumoMensual });

describe('productos con exceso de existencia', () => {
  const lista = [p('110-16-0010', 1200, 100), p('110-13-0003', 700, 100), p('110-11-0030', 250, 100), p('110-00-0001', 5000, 0), p('110-00-0002', 5000, null), p('110-00-0003', undefined, 100), p('110-00-0004', 0, 100)];

  it('meses de existencia = existencia ÷ consumo mensual, de más a menos', () => {
    const r = productosConExceso(lista, 6);
    expect(r.map((l) => [l.codigo, l.meses])).toEqual([['110-16-0010', 12], ['110-13-0003', 7]]);
  });
  it('el exceso es lo que pasa del umbral', () => {
    const r = productosConExceso(lista, 6);
    expect(r[0]?.exceso).toBe(600); // 1200 − 6×100
    expect(r[1]?.exceso).toBe(100); // 700 − 6×100
  });
  it('el umbral cuenta «igual o mayor»', () => {
    expect(productosConExceso([p('a', 600, 100)], 6)).toHaveLength(1);
    expect(productosConExceso([p('a', 599, 100)], 6)).toHaveLength(0);
  });
  it('sin consumo (0, nulo o ausente), sin existencia o en 0 no entra: no se puede saber si sobra', () => {
    expect(productosConExceso([p('a', 5000, 0), p('b', 5000, null), p('c', 5000, undefined), p('d', undefined, 100), p('e', 0, 100)], 3)).toEqual([]);
  });
  it('mismos meses: desempata por código', () => {
    const r = productosConExceso([p('110-16-0010', 600, 100), p('110-13-0003', 1200, 200)], 6);
    expect(r.map((l) => l.codigo)).toEqual(['110-13-0003', '110-16-0010']);
  });
  it('cuenta cuántos pasan de cada umbral', () => {
    expect([...contarPorUmbral(lista)]).toEqual([[3, 2], [6, 2], [12, 1]]);
  });
});
