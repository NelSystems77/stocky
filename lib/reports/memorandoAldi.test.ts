import { describe, expect, it } from 'vitest';
import { formatearNumero } from '@/lib/domain/formato';
import { resumirFactura, type LineaFactura } from '@/lib/domain/facturaAldi';
import { reporteMemorandoAldi } from './memorandoAldi';

const linea = (codigo: string, solicitada: number, despachada: number): LineaFactura => ({ codigo, ud: 'FC', descripcion: 'RECORTADA', solicitada, despachada, condicion: despachada === 0 ? '6-0' : '2', lotes: [] });
const E = { usuario: 'NELSON', unidad: '771', generadoEn: new Date('2026-12-13T12:00:00Z') };
const M = { facturas: ['27-7903984', '27-7903985'], tipo: 'ORDINARIO', mes: 'DICIEMBRE 2026', fecha: '2026-12-11', hoy: '2026-12-13' };

describe('memorando del pedido del ALDI', () => {
  const lineas = [linea('110-16-0010', 6200, 7200), linea('460-04-0001', 51200, 0), linea('110-32-7070', 2500, 0), linea('110-13-0795', 1400, 1400)];
  const r = reporteMemorandoAldi(resumirFactura(lineas), new Map([['110-32-7070', 'ALUMINIO HIDROXIDO 4.7% A 6.1% P/P Y MAGNESIO']]), M, E);

  it('totaliza pedidos, recibidos y en cero', () => {
    expect(r.resumen.slice(0, 3)).toEqual(['Productos pedidos: 4', 'Productos recibidos: 2', 'Productos que ingresaron en 0: 2']);
  });
  it('el detalle trae solo los que ingresaron en 0, en el orden de SIFA, con el nombre completo y la causa', () => {
    expect(r.columnas).toEqual(['Código', 'Descripción', 'UD', 'Solicitada', 'Despachada', 'Observación']);
    expect(r.filas).toEqual([
      ['110-32-7070', 'ALUMINIO HIDROXIDO 4.7% A 6.1% P/P Y MAGNESIO', 'FC', formatearNumero(2500), '0', '6-0 · Cero abastecimiento'],
      ['460-04-0001', 'RECORTADA', 'FC', formatearNumero(51200), '0', '6-0 · Cero abastecimiento'],
    ]);
  });
  it('lleva el encabezado de la factura', () => {
    expect(r.titulo).toBe('Memorando por inconsistencias en el pedido');
    expect(r.detalle).toContain('Facturas del ALDI: 27-7903984, 27-7903985');
    expect(r.detalle).toContain('Fecha de las facturas: 11 de diciembre 2026');
    expect(r.nombreArchivo).toBe('memorando_pedido_20261213');
  });
  it('si nada ingresó en 0, lo dice y no lista productos', () => {
    const limpio = reporteMemorandoAldi(resumirFactura([linea('110-16-0010', 10, 10)]), new Map(), M, E);
    expect(limpio.filas).toEqual([]);
    expect(limpio.resumen).toContain('Todos los productos pedidos ingresaron con cantidad.');
    expect(limpio.resumen[2]).toBe('Productos que ingresaron en 0: 0');
  });
});
