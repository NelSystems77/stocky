import { describe, expect, it } from 'vitest';
import { parsearPedidoEnviado } from '@/lib/pdf/pedidoEnviado';
import { compararPedido, horizonteDe, paraExtraPedido, unirEnviadas, type LineaPropuesta } from './pedidoReal';

const p = (codigo: string, cantidad: number, existencia = 100): LineaPropuesta => ({ codigo, descripcion: codigo, ud: 'FC', cantidad, existencia, consumo: 100 });

describe('lectura del pedido enviado', () => {
  const lineas = [
    'AREA DE GESTION PEDIDO ORDINARIO PERIODO: DICIEMBRE-2026 Fecha: 04/12/2026',
    '2217 AREA DE SALUD CORONADO NO. PEDIDO: 27 0007903982',
    'ARTICULO MED. ARTICULO MENSUAL SOLICITADA',
    '1-10-16-0010 CN PARACETAMOL 500 MG, TABLETA 7,000.000 6,200.000',
    '1-10-27-0620 CN ERGOTAMINA 2 MG 20.500 20.500',
    '1-10-45-7610 FC TETRACAINA 0.5 % AMPOLLA 1 ML. .750 .750',
  ];

  it('toma el mes, la cantidad solicitada y si quedó topada, sin guardar la cuota', () => {
    expect(parsearPedidoEnviado(lineas)).toEqual({
      periodo: '2026-12',
      fecha: '2026-12-04',
      numeros: ['0007903982'],
      lineas: [
        { codigo: '110-16-0010', ud: 'CN', cantidad: 6200, topado: false },
        { codigo: '110-27-0620', ud: 'CN', cantidad: 20.5, topado: true },
        { codigo: '110-45-7610', ud: 'FC', cantidad: 0.75, topado: true },
      ],
    });
  });

  it('no usa un pedido con filas ilegibles ni otro tipo de PDF', () => {
    expect(() => parsearPedidoEnviado([...lineas, '1-10-16-0011 CN SIN CANTIDADES'])).toThrow('incompleto');
    expect(() => parsearPedidoEnviado(['Reporte de consumos de bodega'])).toThrow('no es un pedido');
  });
});

describe('comparación con lo propuesto', () => {
  const filas = compararPedido(
    [p('110-00-0001', 100), p('110-00-0002', 100, 10), p('110-00-0003', 100), p('110-00-0004', 100), p('110-00-0005', 100)],
    [
      { codigo: '110-00-0002', ud: 'FC', cantidad: 40, topado: true },
      { codigo: '110-00-0003', ud: 'FC', cantidad: 60, topado: false },
      { codigo: '110-00-0004', ud: 'FC', cantidad: 97, topado: true },
      { codigo: '110-00-0005', ud: 'FC', cantidad: 130, topado: false },
      { codigo: '110-00-0009', ud: 'FC', cantidad: 5, topado: false },
    ],
    new Map(),
    // Diciembre llega el 12 y el siguiente el 9 de enero: 37 días desde el 3/12 → 121,7 con 100 al mes.
    horizonteDe('2026-12', '2026-12-03'),
  );
  const de = (codigo: string) => filas.find((f) => f.codigo === codigo)!;

  it('clasifica cada producto', () => {
    expect(['0001', '0002', '0003', '0004', '0005', '0009'].map((n) => de(`110-00-${n}`).estado)).toEqual(['noPedido', 'topado', 'menos', 'similar', 'mas', 'noPropuesto']);
    expect(de('110-00-0002')).toMatchObject({ falta: 60, abasto: 0.1 });
  });
  it('el próximo ingreso es el segundo sábado del mes siguiente', () => {
    expect(horizonteDe('2026-12', '2026-12-03')).toEqual({ desde: '2026-12-03', ingreso: '2026-12-12', siguiente: '2027-01-09' });
  });
  it('al extra solo entra lo que faltará antes del pedido siguiente, primero lo que antes se acaba', () => {
    // 0002: hay 10 + pidió 40 → faltan 72. 0001: hay 100 → 22. 0003, 0004 y 0005 alcanzan con lo pedido.
    expect(paraExtraPedido(filas).map((f) => [f.codigo, f.faltaReal, f.antesDelIngreso])).toEqual([
      ['110-00-0002', 72, true],
      ['110-00-0001', 22, false],
    ]);
  });
  it('un topado por poco entra si de verdad no alcanza, y lo que viene en camino cuenta', () => {
    const h = horizonteDe('2026-12', '2026-12-03');
    const enviado = [{ codigo: '110-00-0001', ud: 'FC', cantidad: 120, topado: true }];
    expect(compararPedido([{ ...p('110-00-0001', 123, 0) }], enviado, new Map(), h)[0]).toMatchObject({ estado: 'similar', faltaReal: 2 });
    expect(compararPedido([{ ...p('110-00-0001', 123, 0), enCamino: 10 }], enviado, new Map(), h)[0]!.faltaReal).toBe(0);
  });
  it('lo que estaba en 0 sin consumo y no se pidió queda para revisar, fuera del extra', () => {
    const r = compararPedido([{ ...p('110-00-0001', 5, 0), consumo: null, revisar: true }], []);
    expect(r[0]!.estado).toBe('revisar');
    expect(paraExtraPedido(r)).toEqual([]);
  });
  it('reimportar reemplaza las líneas del mismo producto', () => {
    const a = { codigo: '110-00-0001', ud: 'FC', cantidad: 1, topado: false };
    expect(unirEnviadas([a], [{ ...a, cantidad: 2 }])).toEqual([{ ...a, cantidad: 2 }]);
  });
});
