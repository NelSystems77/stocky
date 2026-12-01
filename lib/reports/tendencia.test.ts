import { describe, expect, it } from 'vitest';
import { calcularTendencia } from '@/lib/domain/tendencia';
import { generarExcel } from './excel';
import { generarPdf } from './pdf';
import { reporteLineaBase, reporteTendencia } from './tendencia';

const emisor = { usuario: 'Ana Pérez', unidad: '771', generadoEn: new Date('2026-12-31T18:00:00Z') };
const r = calcularTendencia(
  [{ codigo: '110-16-0010', descripcion: 'PARACETAMOL', ud: 'CN', existencia: 0 }],
  new Map([
    [
      '110-16-0010',
      [
        { desde: '2026-05-30', periodo: '2026-11-30', cantidad: 185000 },
        { desde: '2026-12-01', periodo: '2026-12-31', cantidad: 62000 },
      ],
    ],
  ]),
  20,
);

describe('reporteTendencia', () => {
  const d = reporteTendencia(r.filas, { umbral: 20, tramos: r.tramos }, emisor, '2026-12-31');

  it('dice qué períodos compara', () => {
    expect(d.detalle[0]).toContain('Reciente: 1 dic 2026 al 31 dic 2026');
    expect(d.detalle[1]).toContain('30 may 2026');
    expect(d.nombreArchivo).toBe('tendencia_consumo_20261231');
  });
  it('muestra las cantidades al mes en la UD y el cambio con signo', () => {
    expect(d.filas[0]?.slice(3, 7)).toEqual(['304', '608', '+100 %', 'Sube']);
    expect(d.filas[0]?.[7]).toContain('En 0');
  });
  it('genera un PDF y un Excel válidos', async () => {
    expect(new TextDecoder().decode((await generarPdf(d)).slice(0, 5))).toBe('%PDF-');
    expect(new TextDecoder('latin1').decode((await generarExcel(d)).slice(0, 2))).toBe('PK');
  });
});

describe('reporteLineaBase', () => {
  const uno = calcularTendencia(
    [{ codigo: '110-16-0010', descripcion: 'PARACETAMOL', ud: 'CN', existencia: 5 }],
    new Map([['110-16-0010', [{ desde: '2026-05-30', periodo: '2026-11-30', cantidad: 185000 }]]]),
    20,
  );
  it('da el consumo al mes y de qué período sale', () => {
    const d = reporteLineaBase(uno.base, uno.tramos[0]!, emisor, '2026-12-01');
    expect(d.filas).toEqual([['110-16-0010', 'PARACETAMOL', 'CN', '304', '']]);
    expect(d.detalle[0]).toContain('30 may 2026 al 30 nov 2026');
    expect(d.nombreArchivo).toBe('consumo_mensual_20261201');
  });
});
