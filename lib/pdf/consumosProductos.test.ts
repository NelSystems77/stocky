import { describe, expect, it } from 'vitest';
import { consumosEnBase } from '@/lib/domain/consumo';
import { leerInforme, prepararConsumos } from './carga';
import { parsearProductosConsumo } from './consumosProductos';
import { leerInformeExcel } from './excel';
import { detectarTipoArchivo } from './tipoArchivo';

const ENCABEZADO = [
  'Fecha: 22/12/2026',
  'CAJA COSTARRICENSE DE SEGURO SOCIAL',
  'Página 1',
  'Rpt_Consumo21.rpt',
  'Reporte de Productos por Consumo',
  'Fecha desde 21/06/2026 hasta el 21/12/2026',
  'Unidad Ejecutora 2217 AREA DE SALUD DE CORONADO',
  'Todos los despachos y Todos los Servicios Contables',
  'Producto: UNIDADES RECETA COSTO',
];
const PARACETAMOL = '110-16-0010 CN PARACETAMOL 500 MG, TABLETA 20,756.930 65,003.00 10,131,042.39';
const CREMA = '110-46-2500 TU CREMA DE ROSAS. TUBO DE 40 G A 60 GM. 82,992.000 56,333.00 36,673,334.88';
const reporte = (...filas: string[]) => [...ENCABEZADO, ...filas, 'Todos los despachos'];
const contexto = { unidad: '772', esSuperadmin: false, hoy: '2026-12-22', catalogo: null, existencias: [], lotes: null };

describe('Reporte de productos por consumo (Rpt_Consumo21)', () => {
  it('se reconoce como reporte de consumos', () => {
    expect(detectarTipoArchivo(reporte(PARACETAMOL))).toBe('consumosBodega');
  });

  it('lee período, UD y unidades; no toma la receta ni el costo', () => {
    const r = leerInforme(reporte(PARACETAMOL, 'CÁPSULA', CREMA), 'auto', '772');
    expect(r.clase).toBe('consumos');
    expect(r.resultado).toMatchObject({ fuente: 'productos', fechaReporte: '2026-12-22', desde: '2026-06-21', hasta: '2026-12-21' });
    expect(parsearProductosConsumo(reporte(PARACETAMOL, CREMA)).filas).toEqual([
      { codigo: '110-16-0010', ud: 'CN', descripcion: 'PARACETAMOL 500 MG, TABLETA', despachado: 20756.93 },
      { codigo: '110-46-2500', ud: 'TU', descripcion: 'CREMA DE ROSAS. TUBO DE 40 G A 60 GM.', despachado: 82992 },
    ]);
  });

  it('avisa que suma todos los despachos', () => {
    expect(parsearProductosConsumo(reporte(PARACETAMOL)).advertencias[0]).toContain('todos los despachos');
  });

  it('convierte con la UD del reporte, aunque no haya existencias', () => {
    const r = parsearProductosConsumo(reporte(PARACETAMOL));
    expect(consumosEnBase(r.filas, []).consumos).toEqual([{ codigo: '110-16-0010', ud: 'CN', descripcion: 'PARACETAMOL 500 MG, TABLETA', cantidad: 2075693 }]);
    expect(prepararConsumos('a.pdf', r, contexto).bloqueo).toBeNull();
  });

  it('une las cantidades que salen en la línea siguiente', () => {
    const r = parsearProductosConsumo(reporte('110-04-0045 CN ABACAVIR 600 MG (COMO SULFATO) CON LAMIVUD', '50.700 169.00 687,941.20'));
    expect(r.filas).toEqual([{ codigo: '110-04-0045', ud: 'CN', descripcion: 'ABACAVIR 600 MG (COMO SULFATO) CON LAMIVUD', despachado: 50.7 }]);
  });

  it('suma los códigos repetidos', () => {
    expect(parsearProductosConsumo(reporte(PARACETAMOL, PARACETAMOL)).filas[0]?.despachado).toBe(41513.86);
  });

  it('no usa un reporte con filas que no se pueden leer', () => {
    expect(() => parsearProductosConsumo(reporte(PARACETAMOL, '110-09-0020 CN ACETAZOLAMIDA 250 MG'))).toThrow('incompleto');
    expect(() => parsearProductosConsumo(reporte(PARACETAMOL, 'ACETAZOLAMIDA 67.400 112.00 431,267.66'))).toThrow('incompleto');
  });

  it('exige el período', () => {
    expect(() => parsearProductosConsumo(reporte(PARACETAMOL).filter((l) => !l.startsWith('Fecha desde')))).toThrow('período');
  });

  it('en Excel avisa que solo se admite en PDF', () => {
    expect(() => leerInformeExcel([['Reporte de Productos por Consumo']], 'auto', '772')).toThrow('PDF');
  });
});
