import { describe, expect, it } from 'vitest';
import { aplicarAjustes, calcularPedidoAldi } from '@/lib/domain/pedidoAldi';
import { generarExcel } from './excel';
import { generarPdf } from './pdf';
import { reportePedidoAldi } from './pedidoAldi';

const emisor = { usuario: 'Ana Pérez', unidad: '771', generadoEn: new Date('2026-11-21T18:00:00Z') };
const meta = { fecha: '2026-11-21', fechaReporteSifa: '2026-11-20', factor: 1.5, dias: 30, metodo: 2 };

// A consume 40 CN al mes; B 80 CN (pasa la cuota); C está en 0 y sin consumo.
const { lineas } = calcularPedidoAldi(
  [
    { codigo: '110-16-0010', descripcion: 'PARACETAMOL 500 MG', ud: 'CN', cuota: 10000, existencia: 4000, consumoMensual: 4000 },
    { codigo: '110-16-0020', descripcion: 'AMOXICILINA 500 MG', ud: 'CN', cuota: 10000, existencia: 4000, consumoMensual: 8000 },
    { codigo: '110-20-0100', descripcion: 'JERINGA 5 ML', ud: 'FC', cuota: 10, existencia: 0, consumoMensual: null },
  ],
  { factor: 1.5, dias: 30 },
);

describe('reportePedidoAldi', () => {
  const r = reportePedidoAldi(lineas, meta, emisor);

  it('tiene encabezado, columnas y la fórmula del libro', () => {
    expect(r.columnas).toEqual(['Código', 'Descripción', 'UD', 'Cuota', 'Existencia', 'Consumo del período', 'Proyección', 'Objetivo', 'A pedir', 'Cajas aprox.', 'Nota']);
    expect(r.nombreArchivo).toBe('pedido_aldi_20261121');
    expect(r.detalle.join(' ')).toContain('factor 1,5');
    expect(r.detalle.join(' ')).toContain('La cuota no es tope');
  });
  it('las cantidades van en la UD del producto y se marca lo que pasa la cuota', () => {
    expect(r.filas[0]).toEqual(['110-16-0010', 'PARACETAMOL 500 MG', 'CN', '100', '40', '40', '0', '60', 60, '—', '']);
    expect(r.filas[1]?.slice(6)).toEqual(['-40', '120', 160, '—', 'Pasa la cuota']);
    expect(r.resumen.join(' ')).toContain('Pasan la cuota: 1');
  });
  it('las líneas por revisar van resaltadas', () => {
    expect(r.filasResaltadas).toEqual([2]);
    expect(r.filas[2]?.[10]).toBe('REVISAR: en 0 y sin consumo');
  });
  it('menciona los ajustes a mano', () => {
    const a = reportePedidoAldi(aplicarAjustes(lineas, { '110-16-0010': '8' }), meta, emisor);
    expect(a.filas[0]?.[8]).toBe(8);
    expect(a.resumen.join(' ')).toContain('Cantidades ajustadas a mano: 1');
  });
  it('el de Compras tiene su título y su archivo', () => {
    const c = reportePedidoAldi(lineas, { ...meta, tipo: 'compras' }, emisor);
    expect([c.titulo, c.nombreArchivo]).toEqual(['Pedido de Compras y Tránsito', 'pedido_compras_20261121']);
  });
  it('muestra las cajas y, en negativo, lo que no hay que pedir', () => {
    const c = calcularPedidoAldi([{ codigo: '110-01-0001', descripcion: 'SOBRADO', ud: 'CN', cuota: 10000, existencia: 40000, consumoMensual: 4000 }], { factor: 1.5, dias: 30 });
    const empaques = new Map([['110-16-0010', { menor: 1000, mayor: null }]]);
    const x = reportePedidoAldi(lineas, meta, emisor, { empaques, cubiertos: c.omitidos });
    expect(x.filas[0]?.slice(8)).toEqual([-300, '—', 'No hay que pedir']);
    expect(x.filas[1]?.[9]).toBe('6 pequeñas');
    expect(x.filasResaltadas).toEqual([3]);
    expect(x.resumen[0]).toBe('Productos a pedir: 3');
  });
  it('un pedido del método anterior lo dice', () => {
    expect(reportePedidoAldi(lineas, { ...meta, metodo: undefined }, emisor).detalle.join(' ')).toContain('método anterior');
  });
});

describe('exportar el pedido', () => {
  it('genera un PDF y un Excel válidos', async () => {
    const datos = reportePedidoAldi(lineas, meta, emisor);
    expect(new TextDecoder().decode((await generarPdf(datos)).slice(0, 5))).toBe('%PDF-');
    expect(new TextDecoder('latin1').decode((await generarExcel(datos)).slice(0, 2))).toBe('PK');
  });
});
