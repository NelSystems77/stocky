import { describe, expect, it } from 'vitest';
import { cambioAbastecimiento, fotoAbastecimiento, fotoPrevia, normalizarFotoAbastecimiento, resumirAbastecimiento } from './abastecimiento';

const p = (codigo: string, cuota: number | undefined, existencia: number | undefined, cuotaMinima?: number) => ({ codigo, cuota, existencia, cuotaMinima });

describe('foto de abastecimiento', () => {
  it('clasifica en 0, bajo la mínima, entre la mínima y la cuota, y en o sobre la cuota', () => {
    const f = fotoAbastecimiento([p('a', 100, 0, 50), p('b', 100, 30, 50), p('c', 100, 70, 50), p('d', 100, 100, 50), p('e', 100, 250, 50)]);
    expect(Object.values(f).map((x) => x[1])).toEqual([0, 1, 2, 3, 3]);
  });
  it('el porcentaje de cada producto tiene tope de 100 %: lo que sobra de uno no tapa la falta de otro', () => {
    const f = fotoAbastecimiento([p('a', 100, 1000), p('b', 100, 0)]);
    expect(f['a']?.[0]).toBe(1000);
    expect(resumirAbastecimiento(f)?.porcentaje).toBe(50);
  });
  it('sin cuota, sin existencia o con cuota 0 no entra', () => {
    expect(fotoAbastecimiento([p('a', undefined, 5), p('b', 0, 5), p('c', 100, undefined)])).toEqual({});
  });
  it('sin cuota mínima, lo que no está en 0 pasa directo a «entre» o «en la cuota»', () => {
    const f = fotoAbastecimiento([p('a', 100, 10), p('b', 100, 10, 0)]);
    expect(Object.values(f).map((x) => x[1])).toEqual([2, 2]);
  });
});

describe('resumen', () => {
  const foto = fotoAbastecimiento([p('a', 100, 0, 50), p('b', 100, 30, 50), p('c', 100, 70, 50), p('d', 100, 100, 50)]);
  it('cuenta cada nivel y promedia', () => {
    expect(resumirAbastecimiento(foto)).toEqual({ conCuota: 4, enCero: 1, bajoMinima: 1, entreMinimaYCuota: 1, enOSobreCuota: 1, porcentaje: 50 });
  });
  it('deja fuera los productos marcados', () => {
    expect(resumirAbastecimiento(foto, new Set(['a']))).toMatchObject({ conCuota: 3, enCero: 0, porcentaje: 66.7 });
  });
  it('sin productos con cuota no hay indicador', () => {
    expect(resumirAbastecimiento({})).toBeNull();
    expect(resumirAbastecimiento(foto, new Set(['a', 'b', 'c', 'd']))).toBeNull();
  });
  it('un decimal', () => {
    expect(resumirAbastecimiento(fotoAbastecimiento([p('a', 3, 1), p('b', 3, 3), p('c', 3, 3)]))?.porcentaje).toBe(77.8);
  });
});

describe('cambio y datos guardados', () => {
  it('cambio en puntos; null si falta uno', () => {
    const a = { conCuota: 1, enCero: 0, bajoMinima: 0, entreMinimaYCuota: 0, enOSobreCuota: 1, porcentaje: 60.2 };
    expect(cambioAbastecimiento(a, { ...a, porcentaje: 61.7 })).toBe(-1.5);
    expect(cambioAbastecimiento(a, a)).toBe(0);
    expect(cambioAbastecimiento(a, null)).toBeNull();
    expect(cambioAbastecimiento(null, a)).toBeNull();
  });
  it('lo leído de Firestore se valida y lo raro se descarta', () => {
    expect(normalizarFotoAbastecimiento({ a: [500, 2], b: [2000, 1], c: [10, 7], d: 'x', e: [1] })).toEqual({ a: [500, 2] });
    expect(normalizarFotoAbastecimiento(undefined)).toBeUndefined();
    expect(normalizarFotoAbastecimiento([1, 2])).toBeUndefined();
    expect(normalizarFotoAbastecimiento({})).toBeUndefined();
  });
});

describe('foto del reporte anterior', () => {
  const foto = { a: [500, 2] } as const;
  const imp = (tipo: string, dia: string, conFoto = true) => ({ tipoReporte: tipo, fechaReporte: new Date(`${dia}T18:00:00Z`), ...(conFoto ? { abastecimiento: foto } : {}) });
  it('toma la existencia más reciente de un día anterior, sin contar consumos ni la del mismo día', () => {
    const r = [imp('existenciasDespacho', '2026-12-18'), imp('consumosBodega', '2026-12-17'), imp('existenciasDespacho', '2026-12-12'), imp('existenciasDespacho', '2026-12-05')];
    expect(fotoPrevia(r, new Date('2026-12-18T18:00:00Z'))?.fechaReporte.toISOString()).toBe('2026-12-12T18:00:00.000Z');
  });
  it('salta los reportes cargados antes del indicador (sin foto)', () => {
    const r = [imp('existenciasDespacho', '2026-12-12', false), imp('existenciasDespacho', '2026-12-05')];
    expect(fotoPrevia(r, new Date('2026-12-18T18:00:00Z'))?.fechaReporte.toISOString()).toBe('2026-12-05T18:00:00.000Z');
  });
  it('sin anterior devuelve null', () => {
    expect(fotoPrevia([imp('existenciasDespacho', '2026-12-18')], new Date('2026-12-18T18:00:00Z'))).toBeNull();
    expect(fotoPrevia([], new Date())).toBeNull();
  });
});
