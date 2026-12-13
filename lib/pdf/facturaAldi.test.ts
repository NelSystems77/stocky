import { describe, expect, it } from 'vitest';
import { esFacturaAldi, parsearFacturaAldi } from './facturaAldi';

// Líneas tomadas de la factura real del 11/12/2026 (como las entrega pdf.js).
const FACTURA = [
  'CAJA COSTARRICENSE DE SEGURO SOCIAL PEDIDO ORDINARIO',
  '11/12/2026',
  'DIRECCION DE RECURSOS MATERIALES',
  'MES PROCESO: DICIEMBRE 2026 FACTURA NO. : 27-7903984',
  'CODIGO UNID. DESCRIPCION CUOTA CANTIDAD CANTIDAD PRECIO VALOR TOTAL COND.',
  'ARTICULO MED. ARTICULO MENSUAL SOLICITADA DESPACHADA UNITARIO DESP.',
  'LOTE CANTIDAD LOTE FEC. VENCE',
  '1-10-50-3095 UD AGUA ESTÉRIL PARA USO EXTER 322.286 207.430 216.000 135.88 29,350.08 2',
  'L62N7 216.000 31/05/2027',
  '1-10-16-0010 CN PARACETAMOL 500 MG, TABLETA 4078.050 6,200.000 7,200.000 197.85 1,424,520.00 2',
  '250242 4,000.000 18/02/2030',
  '260413 3,200.000 28/02/2030',
  '1-10-17-0410 CN CODEINA FOSFATO HEMIHIDRAT 570.171 882.656 924.000 14,831.89 ******************* 2',
  '1-10-32-7070 FC ALUMINIO HIDROXIDO 4.7% A 6 1617.000 2,500.000 .000 1,725.57 .00 6-0',
  '4-50-02-0109 UD ETIQUETAS BLANCAS AUTOADHES ********** 561,600.000 576,000.000 1.60 921,600.00 2',
  '1-10-36-0660 CN ESTROGENOS CONJUGADOS 0.62 35.360 52.520 60.000 4,107.78 246,466.80 2',
  '4-60-04-0001 UD BOLSA DE PAPEL KRAFT PEQUEÑ 40500.000 51,200.000 .000 10.80 .00 6-0',
  'Total: 27,027,627.73',
  '(6-0) CERO ABASTECIMIENTO (9) NO CORRESPONDE A ESTA BODEGA',
  'MES PROCESO: DICIEMBRE 2026 FACTURA NO. : 27-7903987',
];

describe('factura de despacho del ALDI', () => {
  it('la reconoce y rechaza otros reportes', () => {
    expect(esFacturaAldi(FACTURA)).toBe(true);
    expect(esFacturaAldi(['Reporte de existencias de Despacho 771', 'CODIGO UD EXISTENCIA'])).toBe(false);
    expect(() => parsearFacturaAldi(['Reporte de existencias'])).toThrow('no es una factura');
  });

  it('lee el encabezado: facturas, tipo, mes y fecha', () => {
    const r = parsearFacturaAldi(FACTURA);
    expect(r).toMatchObject({ facturas: ['27-7903984', '27-7903987'], tipo: 'ORDINARIO', mes: 'DICIEMBRE 2026', fecha: '2026-12-11', ilegibles: [] });
  });

  it('lee cada producto con lo solicitado, lo despachado y la condición', () => {
    const r = parsearFacturaAldi(FACTURA);
    expect(r.lineas).toHaveLength(7);
    expect(r.lineas[1]).toMatchObject({ codigo: '110-16-0010', ud: 'CN', descripcion: 'PARACETAMOL 500 MG, TABLETA', solicitada: 6200, despachada: 7200, condicion: '2' });
  });

  it('lee los lotes con su cantidad y vencimiento, también varios por producto', () => {
    const r = parsearFacturaAldi(FACTURA);
    expect(r.lineas[0]?.lotes).toEqual([{ lote: 'L62N7', cantidad: 216, vence: '2027-05-31' }]);
    expect(r.lineas[1]?.lotes).toEqual([
      { lote: '250242', cantidad: 4000, vence: '2030-02-18' },
      { lote: '260413', cantidad: 3200, vence: '2030-02-28' },
    ]);
  });

  it('un despacho en cero (.000, condición 6-0) queda con 0 y sin lotes', () => {
    const r = parsearFacturaAldi(FACTURA);
    expect(r.lineas.find((l) => l.codigo === '110-32-7070')).toMatchObject({ solicitada: 2500, despachada: 0, condicion: '6-0', lotes: [] });
    expect(r.lineas.find((l) => l.codigo === '460-04-0001')).toMatchObject({ solicitada: 51200, despachada: 0, condicion: '6-0' });
  });

  it('lee las líneas con asteriscos (cifra que no cupo) y la cuota ausente o con asteriscos', () => {
    const r = parsearFacturaAldi(FACTURA);
    expect(r.lineas.find((l) => l.codigo === '110-17-0410')).toMatchObject({ solicitada: 882.656, despachada: 924 });
    expect(r.lineas.find((l) => l.codigo === '450-02-0109')).toMatchObject({ solicitada: 561600, despachada: 576000 });
  });

  it('un decimal de 3 cifras en la descripción no se confunde con la cuota', () => {
    expect(parsearFacturaAldi(FACTURA).lineas.find((l) => l.codigo === '110-36-0660')).toMatchObject({ descripcion: 'ESTROGENOS CONJUGADOS 0.62', solicitada: 52.52, despachada: 60 });
  });

  it('suma un producto repetido en otra factura del mismo PDF y avisa de lo que no pudo leer', () => {
    const doble = [...FACTURA, '1-10-16-0010 CN PARACETAMOL 500 MG, TABLETA 4078.050 100.000 100.000 197.85 19,785.00 2', '1-10-99-9999 CN LINEA ROTA SIN CANTIDADES'];
    const r = parsearFacturaAldi(doble);
    expect(r.lineas.find((l) => l.codigo === '110-16-0010')).toMatchObject({ solicitada: 6300, despachada: 7300 });
    expect(r.ilegibles).toEqual(['1-10-99-9999 CN LINEA ROTA SIN CANTIDADES']);
  });
});
