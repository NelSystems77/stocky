import { describe, expect, it } from 'vitest';
import { diasAgotado, ordenarPorRotacion, proponerAgotados, registrosACerrar, separarRegistros, validarAgotadoManual, type ProductoStock, type RegistroAgotado } from './agotados';

const p = (codigo: string, existencia: number | undefined, fechaReporte = '2026-11-12', extra: Partial<ProductoStock> = {}): ProductoStock => ({
  codigo,
  cuota: 100,
  cuotaMinima: 20,
  existencia,
  fechaReporte,
  ...extra,
});
const r = (id: string, codigo: string, fechaAgotado: string, fechaIngreso: string | null = null): RegistroAgotado => ({
  id,
  codigo,
  fechaAgotado,
  fechaIngreso,
  origen: 'detectado',
  notas: '',
});

describe('proponerAgotados', () => {
  it('propone solo los agotados (cuota > 0 y existencia 0) sin registro abierto', () => {
    const productos = [p('A', 0), p('B', 50), p('C', 0), p('D', 5), p('E', 0, '2026-11-12', { cuota: 0, cuotaMinima: 0 })];
    expect(proponerAgotados(productos, [r('1', 'C', '2026-11-05')]).map((x) => x.codigo)).toEqual(['A']);
  });
  it('un registro cerrado no impide proponerlo otra vez (volvió a agotarse)', () => {
    expect(proponerAgotados([p('A', 0)], [r('1', 'A', '2026-10-01', '2026-10-10')]).map((x) => x.codigo)).toEqual(['A']);
  });
  it('no propone productos sin existencia en el reporte', () => {
    expect(proponerAgotados([p('A', undefined)], [])).toEqual([]);
  });
});

describe('registrosACerrar', () => {
  it('cierra con la fecha del reporte donde ya hay existencia', () => {
    expect(registrosACerrar([p('A', 30, '2026-11-12')], [r('1', 'A', '2026-11-05')])).toEqual([{ id: '1', fechaIngreso: '2026-11-12' }]);
  });
  it('no cierra si sigue en 0, si no hay dato o si el producto no aparece', () => {
    const regs = [r('1', 'A', '2026-11-05'), r('2', 'B', '2026-11-05'), r('3', 'Z', '2026-11-05')];
    expect(registrosACerrar([p('A', 0), p('B', undefined)], regs)).toEqual([]);
  });
  it('un reporte anterior al agotamiento no lo cierra', () => {
    expect(registrosACerrar([p('A', 30, '2026-11-01')], [r('1', 'A', '2026-11-05')])).toEqual([]);
  });
  it('ignora los registros ya cerrados', () => {
    expect(registrosACerrar([p('A', 30)], [r('1', 'A', '2026-10-01', '2026-10-10')])).toEqual([]);
  });
});

describe('diasAgotado', () => {
  it('cuenta hasta el ingreso si está cerrado', () => {
    expect(diasAgotado({ fechaAgotado: '2026-11-05', fechaIngreso: '2026-11-12' }, '2026-12-01')).toBe(7);
  });
  it('cuenta hasta hoy si sigue agotado', () => {
    expect(diasAgotado({ fechaAgotado: '2026-11-05', fechaIngreso: null }, '2026-11-15')).toBe(10);
  });
  it('el mismo día es 0 y nunca es negativo', () => {
    expect(diasAgotado({ fechaAgotado: '2026-11-05', fechaIngreso: null }, '2026-11-05')).toBe(0);
    expect(diasAgotado({ fechaAgotado: '2026-11-05', fechaIngreso: null }, '2026-11-01')).toBe(0);
  });
});

describe('separarRegistros', () => {
  it('activos por antigüedad y cerrados del más reciente al más antiguo', () => {
    const { activos, cerrados } = separarRegistros([
      r('1', 'B', '2026-11-10'),
      r('2', 'A', '2026-11-02'),
      r('3', 'C', '2026-09-01', '2026-09-20'),
      r('4', 'D', '2026-10-01', '2026-10-15'),
    ]);
    expect(activos.map((x) => x.id)).toEqual(['2', '1']);
    expect(cerrados.map((x) => x.id)).toEqual(['4', '3']);
  });
});

describe('validarAgotadoManual (alta manual, RF-3.4)', () => {
  const abierto = { id: 'a', codigo: '110-16-0010', fechaAgotado: '2026-11-10', fechaIngreso: null, origen: 'detectado' as const, notas: '' };
  const cerrado = { ...abierto, id: 'b', codigo: '110-16-0020', fechaIngreso: '2026-11-15' };

  it('acepta un producto válido, normaliza el código y recorta las observaciones', () => {
    const r = validarAgotadoManual({ codigo: ' 1-10-16-0030 ', fechaAgotado: '2026-11-20', notas: '  sin stock  ' }, [], '2026-11-21');
    expect(r).toEqual({ ok: true, valor: { codigo: '110-16-0030', fechaAgotado: '2026-11-20', notas: 'sin stock' } });
  });
  it('acepta hoy como fecha, pero no una fecha futura', () => {
    expect(validarAgotadoManual({ codigo: '110-16-0030', fechaAgotado: '2026-11-21', notas: '' }, [], '2026-11-21').ok).toBe(true);
    expect(validarAgotadoManual({ codigo: '110-16-0030', fechaAgotado: '2026-11-22', notas: '' }, [], '2026-11-21').ok).toBe(false);
  });
  it('rechaza un código inválido o una fecha mal escrita', () => {
    expect(validarAgotadoManual({ codigo: 'abc', fechaAgotado: '2026-11-20', notas: '' }, [], '2026-11-21').ok).toBe(false);
    expect(validarAgotadoManual({ codigo: '110-16-0030', fechaAgotado: '20/11/2026', notas: '' }, [], '2026-11-21').ok).toBe(false);
  });
  it('rechaza un producto que ya tiene un agotado abierto, pero acepta uno que ya se cerró', () => {
    expect(validarAgotadoManual({ codigo: '110-16-0010', fechaAgotado: '2026-11-20', notas: '' }, [abierto], '2026-11-21').ok).toBe(false);
    expect(validarAgotadoManual({ codigo: '110-16-0020', fechaAgotado: '2026-11-20', notas: '' }, [cerrado], '2026-11-21').ok).toBe(true);
  });
  it('las observaciones tienen un tope de 500 caracteres', () => {
    const r = validarAgotadoManual({ codigo: '110-16-0030', fechaAgotado: '2026-11-20', notas: 'x'.repeat(700) }, [], '2026-11-21');
    expect(r.ok && r.valor.notas.length).toBe(500);
  });
});

describe('agotados que rotan', () => {
  const items = [{ codigo: 'a' }, { codigo: 'b' }, { codigo: 'c' }, { codigo: 'd' }, { codigo: 'e' }];
  it('primero los que más rotan; el resto conserva su orden', () => {
    const r = ordenarPorRotacion(items, new Map([['c', 50], ['e', 900], ['b', 50]]));
    expect(r.map((x) => [x.item.codigo, x.mensual])).toEqual([['e', 900], ['b', 50], ['c', 50], ['a', null], ['d', null]]);
  });
  it('consumo 0 o ausente es «no rota»', () => {
    const r = ordenarPorRotacion(items, new Map([['a', 0]]));
    expect(r.every((x) => x.mensual === null)).toBe(true);
    expect(r.map((x) => x.item.codigo)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
  it('sin consumos no cambia el orden ni pierde elementos', () => {
    expect(ordenarPorRotacion(items, new Map()).map((x) => x.item.codigo)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(ordenarPorRotacion([], new Map([['a', 1]]))).toEqual([]);
  });
  it('no modifica la lista original', () => {
    const copia = [...items];
    ordenarPorRotacion(items, new Map([['e', 9]]));
    expect(items).toEqual(copia);
  });
});
