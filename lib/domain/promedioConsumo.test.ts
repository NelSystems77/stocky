import { describe, expect, it } from 'vitest';
import { diasHabilesEntre } from './calendario';
import { diasDeReporteLargo, DIAS_VENTANA_CONSUMO, promediosDeConsumo } from './promedioConsumo';
import type { ConsumoImportado } from './riesgo';

const c = (desde: string, periodo: string, cantidad: number): ConsumoImportado => ({ desde, periodo, cantidad });
/** 185 días. */
const SEIS = c('2026-05-30', '2026-11-30', 18500);
const NOV = c('2026-11-01', '2026-11-30', 3000);
const de = (lista: ConsumoImportado[], feriados: string[] = []) => promediosDeConsumo(new Map([['a', lista]]), feriados).get('a');

describe('promedio de consumo', () => {
  it('con solo el reporte de 6 meses es su promedio, al mes y por día hábil', () => {
    const p = de([SEIS])!;
    expect(p.mensual).toBeCloseTo((18500 / 185) * 30.4, 2);
    expect(p.diario).toBeCloseTo(18500 / diasHabilesEntre('2026-05-30', '2026-11-30'), 2);
    expect(p.dias).toBe(DIAS_VENTANA_CONSUMO);
  });

  it('un mes que ya está dentro del de 6 meses no cuenta dos veces', () => {
    const solo = de([SEIS])!;
    const conNoviembre = de([SEIS, NOV])!;
    // Se separa noviembre del resto: el promedio apenas cambia por el recorte de la ventana (2 de 185 días).
    expect(conNoviembre.mensual).toBeGreaterThan(solo.mensual * 0.99);
    expect(conNoviembre.mensual).toBeLessThan(solo.mensual * 1.01);
  });

  it('cada mes nuevo entra y desplaza a lo más antiguo', () => {
    // Diciembre dispara el consumo: pesa 31 de los 183 días.
    const p = de([SEIS, c('2026-12-01', '2026-12-31', 9300)])!;
    const esperado = ((9300 + (152 / 185) * 18500) / 183) * 30.4;
    expect(p.mensual).toBeCloseTo(esperado, 2);
    expect(p.dias).toBe(183);
  });

  it('con seis meses nuevos, el reporte viejo deja de contar', () => {
    const meses = [
      ['2026-12-01', '2026-12-31'],
      ['2027-01-01', '2027-01-31'],
      ['2027-02-01', '2027-02-28'],
      ['2027-03-01', '2027-03-31'],
      ['2027-04-01', '2027-04-30'],
      ['2027-05-01', '2027-05-31'],
      ['2027-06-01', '2027-06-30'],
    ].map(([d, h]) => c(d!, h!, 0));
    expect(de([SEIS, ...meses])?.mensual).toBe(0);
  });

  it('un mes sin salida de un producto que ya se consumía cuenta como cero', () => {
    const mapa = new Map([
      ['a', [c('2026-10-01', '2026-10-31', 3100)]],
      ['b', [c('2026-10-01', '2026-10-31', 10), c('2026-11-01', '2026-11-30', 10)]],
    ]);
    expect(promediosDeConsumo(mapa).get('a')?.mensual).toBeCloseTo((3100 / 61) * 30.4, 2);
  });

  it('un producto nuevo no se diluye con los meses en que no existía', () => {
    const mapa = new Map([
      ['viejo', [SEIS]],
      ['nuevo', [c('2026-12-01', '2026-12-31', 3100)]],
    ]);
    expect(promediosDeConsumo(mapa).get('nuevo')).toMatchObject({ mensual: 3040, dias: 31 });
  });

  it('dos períodos que se cruzan a medias no repiten días', () => {
    // 100 por día en ambos: el promedio sigue siendo 100 por día.
    const p = de([c('2026-09-01', '2026-10-30', 6000), c('2026-10-01', '2026-11-29', 6000)])!;
    expect(p.dias).toBe(90);
    expect(p.mensual).toBeCloseTo(3040, 2);
  });

  it('las cargas acumuladas del mismo mes («Productos en despacho») no se suman entre sí', () => {
    const p = de([
      { periodo: '2026-11-10', cantidad: 1000 },
      { periodo: '2026-11-20', cantidad: 2000 },
    ])!;
    expect(p).toMatchObject({ dias: 20, mensual: 3040 });
  });

  it('los feriados cambian el consumo por día hábil, no el mensual', () => {
    const sin = de([NOV])!;
    const con = de([NOV], ['2026-11-04'])!;
    expect(con.diario!).toBeGreaterThan(sin.diario!);
    expect(con.mensual).toBe(sin.mensual);
  });

  it('sin cargas o con el período al revés no hay dato; sin días hábiles no se divide', () => {
    expect(de([])).toBeUndefined();
    expect(de([c('2026-11-30', '2026-11-01', 5)])).toBeUndefined();
    expect(de([c('2026-11-01', '2026-11-01', 5)])?.diario).toBeNull(); // domingo
  });
});

describe('aviso de reporte largo', () => {
  const m = (desde: string, periodo: string) => new Map([['110-16-0010', [{ desde, periodo, cantidad: 100 }]]]);
  it('avisa si los 3 meses salen de un reporte de 6', () => {
    expect(diasDeReporteLargo(m('2026-05-30', '2026-11-30'), 92)).toBe(185);
    expect(diasDeReporteLargo(m('2026-09-03', '2026-12-03'), 92)).toBeNull();
  });
});
