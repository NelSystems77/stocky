import { describe, expect, it } from 'vitest';
import { textoPdf } from '@/lib/reports/pdf';
import { reportePedidoReal } from '@/lib/reports/pedidoReal';
import { compararCodigos } from './codigos';
import type { Comparacion } from './pedidoReal';

describe('orden de SIFA', () => {
  it('ordena por los tres primeros dígitos y luego por los cuatro últimos', () => {
    const codigos = ['111-02-0001', '110-16-0010', '110-13-0009', '460-04-0001', '110-44-0005', '110-13-0003', '110-44-0001'];
    expect([...codigos].sort(compararCodigos)).toEqual(['110-44-0001', '110-13-0003', '110-44-0005', '110-13-0009', '110-16-0010', '111-02-0001', '460-04-0001']);
  });
  it('da igual cómo venga escrito el código', () => {
    expect(compararCodigos('1-10-16-0010', '110-16-0010')).toBe(0);
    expect(compararCodigos('1-10-44-0001', '110-13-0003')).toBeLessThan(0);
  });
});

describe('extra pedido en PDF', () => {
  it('conserva el orden y pone en gris lo que se acaba antes de la entrega', () => {
    const fila = (codigo: string, antesDelIngreso: boolean): Comparacion => ({ codigo, descripcion: 'X', ud: 'FC', estado: 'noSePidio' as Comparacion['estado'], propuesto: 3, pedido: 0, falta: 3, faltaReal: 2, antesDelIngreso, abasto: 0, existencia: 0 });
    const r = reportePedidoReal([fila('110-44-0001', false), fila('110-13-0003', true)], { titulo: 'T', periodo: '2026-12', fechaReporteSifa: null, hoy: '2026-12-05', empaques: new Map() }, { usuario: 'u', unidad: '771', generadoEn: new Date() });
    expect(r.filas.map((f) => f[0])).toEqual(['110-44-0001', '110-13-0003']);
    expect(r.filasResaltadas).toEqual([1]);
  });
  it('cambia los signos que la fuente del PDF no tiene', () => {
    expect(textoPdf('consumo − existencia ≈ 3')).toBe('consumo - existencia ~ 3');
  });
});
