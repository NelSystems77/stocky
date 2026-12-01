import { describe, expect, it } from 'vitest';
import { cambioPorcentual, consumoMensual, DIAS_MES_PROMEDIO, MARGEN_CUOTA_INICIAL, MARGENES_CUOTA, notaCuota, redondearCuota, sugerirCuotas, type ProductoCuota } from './cuotas';

/** Seis meses (30/05 al 30/11/2026 = 185 días). */
const carga = (cantidad: number) => [{ desde: '2026-05-30', periodo: '2026-11-30', cantidad }];
const P = { margen: 1, umbral: 20 };
const prod = (extra: Partial<ProductoCuota> = {}): ProductoCuota => ({ codigo: '110-16-0010', descripcion: 'PARACETAMOL', ud: 'CN', cuota: 100000, existencia: 5000, ...extra });
/** Consumo de 185 días que da `cn` cientos al mes. */
const alMes = (cn: number) => carga((cn * 100 * 185) / 30.4);
const una = (p: ProductoCuota, consumo?: ReturnType<typeof carga>, params = P) => sugerirCuotas([p], new Map(consumo ? [[p.codigo, consumo]] : []), params);

describe('margen por defecto', () => {
  it('es 1,35, está entre las opciones y cubre un ciclo de 4 semanas pidiendo 9 días antes', () => {
    expect(MARGEN_CUOTA_INICIAL).toBe(1.35);
    expect(MARGENES_CUOTA).toContain(MARGEN_CUOTA_INICIAL);
    expect(MARGEN_CUOTA_INICIAL * DIAS_MES_PROMEDIO).toBeGreaterThanOrEqual(9 + 28);
  });
});

describe('consumo mensual', () => {
  it('lleva el período a un mes: 6 meses dan cerca del promedio del reporte', () => {
    const c = consumoMensual(carga(2_095_000))!;
    expect(c.dias).toBe(185);
    expect(c.mensual / 100).toBeGreaterThan(3400);
    expect(c.mensual / 100).toBeLessThan(3500);
  });
  it('sin «desde» cuenta desde el día 1 del mes', () => {
    expect(consumoMensual([{ periodo: '2026-11-10', cantidad: 1000 }])).toEqual({ mensual: 3040, dias: 10 });
  });
  it('promedia las últimas 4 cargas y abarca desde la primera', () => {
    const cargas = [1, 2, 3, 4, 5].map((n) => ({ desde: `2026-0${n}-01`, periodo: `2026-0${n}-10`, cantidad: n * 100 }));
    const c = consumoMensual(cargas)!;
    expect(c.mensual).toBeCloseTo(((20 + 30 + 40 + 50) / 4) * 30.4, 4);
    expect(c.dias).toBeGreaterThan(85);
  });
  it('sin cargas, o con un período al revés, no hay dato', () => {
    expect(consumoMensual([])).toBeNull();
    expect(consumoMensual([{ desde: '2026-11-30', periodo: '2026-11-01', cantidad: 5 }])).toBeNull();
  });
});

describe('redondeo de la cuota sugerida', () => {
  it('entero hacia arriba, o un decimal si es menor que 10 UD', () => {
    expect(redondearCuota(88660, 'CN')).toBe(88700);
    expect(redondearCuota(34, 'CN')).toBe(40); // 0.34 CN → 0.4
    expect(redondearCuota(994, 'FC')).toBe(994);
    expect(redondearCuota(9.01, 'FC')).toBe(9.1);
    expect(redondearCuota(0, 'CN')).toBe(0);
  });
});

describe('sugerirCuotas', () => {
  it('cuota corta: se consume más que la cuota', () => {
    const s = una(prod({ cuota: 10000 }), alMes(150)).sugerencias[0]!;
    expect(s).toMatchObject({ grupo: 'corta', sugerida: 15000, cuota: 10000 });
    expect(cambioPorcentual(s)).toBe(50);
  });
  it('cuota excesiva: se consume mucho menos', () => {
    expect(una(prod({ cuota: 30000 }), alMes(100)).sugerencias[0]).toMatchObject({ grupo: 'excesiva', sugerida: 10000 });
  });
  it('dentro de la diferencia tolerada está bien y no se lista', () => {
    expect(una(prod({ cuota: 10000 }), alMes(115))).toMatchObject({ sugerencias: [], bien: 1 });
    expect(una(prod({ cuota: 10000 }), alMes(115), { margen: 1, umbral: 10 }).sugerencias[0]?.grupo).toBe('corta');
  });
  it('el margen sube la sugerencia', () => {
    expect(una(prod({ cuota: 10000 }), alMes(100), { margen: 1.5, umbral: 20 }).sugerencias[0]).toMatchObject({ grupo: 'corta', sugerida: 15000 });
  });
  it('sin cuota y con consumo: se propone una', () => {
    for (const cuota of [0, undefined]) expect(una(prod({ cuota }), alMes(50)).sugerencias[0]).toMatchObject({ grupo: 'sinCuota', sugerida: 5000, cuota: 0 });
  });
  it('en 0 nunca sugiere bajarla: queda por revisar', () => {
    const s = una(prod({ cuota: 30000, existencia: 0 }), alMes(100)).sugerencias[0]!;
    expect(s).toMatchObject({ grupo: 'revisar', sugerida: null, motivo: 'enCero' });
    expect(notaCuota(s)).toContain('no conviene bajarla');
  });
  it('en 0 con cuota corta sí sugiere subir, y avisa que el consumo puede ser mayor', () => {
    const s = una(prod({ cuota: 5000, existencia: 0 }), alMes(100)).sugerencias[0]!;
    expect(s.grupo).toBe('corta');
    expect(notaCuota(s)).toContain('puede ser mayor');
  });
  it('con cuota y sin consumo (o en cero) queda por revisar; sin cuota ni consumo no se lista', () => {
    expect(una(prod()).sugerencias[0]).toMatchObject({ grupo: 'revisar', motivo: 'sinConsumo', mensual: null });
    expect(una(prod(), carga(0)).sugerencias[0]).toMatchObject({ grupo: 'revisar', motivo: 'sinConsumo' });
    expect(una(prod({ cuota: 0 })).sugerencias).toEqual([]);
  });
  it('ordena por grupo y, en las cortas, la más desajustada primero', () => {
    const lista = [prod({ codigo: 'a', cuota: 9000 }), prod({ codigo: 'b', cuota: 0 }), prod({ codigo: 'c', cuota: 2000 }), prod({ codigo: 'd', cuota: 90000 })];
    const r = sugerirCuotas(lista, new Map(lista.map((x) => [x.codigo, alMes(150)])), P);
    expect(r.sugerencias.map((s) => s.codigo)).toEqual(['c', 'a', 'b', 'd']);
    expect(r.diasDeConsumo).toBe(185);
  });
});
