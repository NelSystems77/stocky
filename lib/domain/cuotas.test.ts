import { describe, expect, it } from 'vitest';
import {
  consumoEsperado,
  mesesEnDesabasto,
  normalizarTemporadas,
  redondearCuota,
  seriesMensuales,
  sugerirCuotas,
  validarTemporada,
  type MesConsumo,
  type ParametrosCuota,
  type ProductoCuota,
  type Temporada,
} from './cuotas';

const C = '110-16-0010';
/** Serie que termina en noviembre de 2026. */
const serie = (valores: number[], real = true): MesConsumo[] =>
  valores.map((consumo, i) => {
    const m = 2026 * 12 + 10 - (valores.length - 1 - i);
    return { mes: `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`, consumo, real };
  });
const esperado = (valores: number[], extra = {}, objetivo = '2027-01') => consumoEsperado(C, serie(valores), objetivo, extra);
const gripe: Temporada = { id: '1', nombre: 'Gripes', meses: [1], porcentaje: 50, codigos: [] };

describe('serie mensual', () => {
  it('reparte un reporte de 3 meses y no lo da por mensual', () => {
    const s = seriesMensuales(new Map([[C, [{ desde: '2026-09-01', periodo: '2026-11-30', cantidad: 9100 }]]])).get(C)!;
    expect(s.map((m) => [m.mes, m.real])).toEqual([['2026-09', false], ['2026-10', false], ['2026-11', false]]);
    expect(s[0]!.consumo).toBeCloseTo(3040, 0);
  });
  it('un reporte por mes cuenta como real; un mes casi sin días cargados no entra', () => {
    const s = seriesMensuales(
      new Map([[C, [{ desde: '2026-10-01', periodo: '2026-10-31', cantidad: 3100 }, { desde: '2026-11-01', periodo: '2026-11-05', cantidad: 500 }]]]),
    ).get(C)!;
    expect(s).toEqual([{ mes: '2026-10', consumo: 3040, real: true }]);
  });
});

describe('consumo esperado', () => {
  it('con menos de 3 meses no calcula', () => {
    expect(esperado([100, 100])).toBeNull();
  });
  it('promedia y suaviza los picos', () => {
    const e = esperado([100, 100, 400])!;
    expect(e).toMatchObject({ mensual: 116.666667, confianza: 'baja' });
    expect(e.razones).toEqual(['1 pico suavizado']);
  });
  it('con 6 meses, si lo reciente cambia 20 % o más manda lo reciente', () => {
    expect(esperado([100, 100, 100, 130, 130, 130])).toMatchObject({ mensual: 130, confianza: 'media', razones: ['Sube +30 % en los últimos 3 meses'] });
    expect(esperado([100, 100, 100, 110, 110, 110])!.mensual).toBe(105);
  });
  it('no usa los meses en desabasto', () => {
    expect(esperado([100, 100, 100, 0], { excluidos: new Set(['2026-11']) })).toMatchObject({ mensual: 100, meses: 3 });
    expect(mesesEnDesabasto(C, [{ codigo: C, desde: '2026-10-25', hasta: '2026-11-15' }], '2026-12-05')).toEqual(new Set(['2026-11']));
  });
  it('con 24 meses reconoce la época del año', () => {
    // Enero siempre 140 y el resto 100.
    const valores = serie(Array.from({ length: 24 }, () => 100)).map((m) => (m.mes.endsWith('-01') ? { ...m, consumo: 140 } : m));
    const e = consumoEsperado(C, valores, '2027-01')!;
    expect(e.confianza).toBe('alta');
    expect(e.mensual).toBeGreaterThan(130);
    expect(e.razones.join(' ')).toContain('Época del año');
    expect(consumoEsperado(C, valores, '2027-03')!.mensual).toBeLessThan(105);
  });
  it('una temporada escrita se aplica a su mes y a sus productos', () => {
    expect(esperado([100, 100, 100], { temporadas: [gripe] })).toMatchObject({ mensual: 150, razones: ['Temporada «Gripes» +50 %'] });
    expect(esperado([100, 100, 100], { temporadas: [gripe] }, '2027-02')!.mensual).toBe(100);
    expect(esperado([100, 100, 100], { temporadas: [{ ...gripe, codigos: ['110-09-0785'] }] })!.mensual).toBe(100);
  });
  it('valida y lee temporadas', () => {
    expect(validarTemporada({ ...gripe, porcentaje: 0 }).ok).toBe(false);
    expect(validarTemporada({ ...gripe, meses: [13] }).ok).toBe(false);
    expect(normalizarTemporadas([gripe, { id: 2 }, null])).toEqual([gripe]);
  });
});

describe('sugerencia de cuota', () => {
  // 100 CN cada mes durante 3 meses (septiembre a noviembre).
  const consumos = new Map([[C, [['2026-09-01', '2026-09-30', 30], ['2026-10-01', '2026-10-31', 31], ['2026-11-01', '2026-11-30', 30]].map(([desde, periodo, d]) => ({ desde: desde as string, periodo: periodo as string, cantidad: (10000 * (d as number)) / 30.4 }))]]);
  const P: ParametrosCuota = { dias: 30, margen: 1, pendientes: 1, umbral: 20, mes: '2027-01', hoy: '2026-12-05' };
  const producto = (extra: Partial<ProductoCuota> = {}): ProductoCuota => ({ codigo: C, descripcion: 'X', ud: 'CN', cuota: 10000, existencia: 5000, ...extra });
  const una = (extra: Partial<ProductoCuota> = {}, p: Partial<ParametrosCuota> = {}) => sugerirCuotas([producto(extra)], consumos, { ...P, ...p }).sugerencias[0]!;

  it('cubre el período elegido con el margen', () => {
    expect(una()).toMatchObject({ grupo: 'igual', sugerida: 10000, pendientes: 0 });
    expect(una({}, { dias: 15 })).toMatchObject({ grupo: 'excesiva', sugerida: 5000 });
    expect(una({}, { margen: 1.5 })).toMatchObject({ grupo: 'corta', sugerida: 15000 });
  });
  it('en 0 o en desabasto suma las recetas pendientes', () => {
    expect(una({ existencia: 0 })).toMatchObject({ sugerida: 20000, pendientes: 10000, grupo: 'corta' });
    expect(una({ desabasto: true }, { pendientes: 0.5 }).sugerida).toBe(15000);
    expect(una({ existencia: 0 }, { pendientes: 0 }).sugerida).toBe(10000);
  });
  it('no sugiere bajar la de un producto en 0, y marca sin cuota', () => {
    expect(una({ existencia: 0, cuota: 90000 })).toMatchObject({ grupo: 'revisar', sugerida: null, motivo: 'enCero' });
    expect(una({ cuota: 0 }).grupo).toBe('sinCuota');
  });
  it('sin consumo queda por revisar', () => {
    expect(sugerirCuotas([producto()], new Map(), P).sugerencias[0]).toMatchObject({ grupo: 'revisar', motivo: 'sinConsumo' });
  });
  it('redondea en la UD', () => {
    expect([redondearCuota(88660, 'CN'), redondearCuota(34, 'CN'), redondearCuota(9.01, 'FC')]).toEqual([88700, 40, 9.1]);
  });
});
