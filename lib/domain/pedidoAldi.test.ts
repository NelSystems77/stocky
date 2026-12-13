import { describe, expect, it } from 'vitest';
import {
  aplicarAjustes,
  calcularPedidoAldi,
  cantidadAPedir,
  diasCoberturaCompras,
  diasHastaIngresoSiguiente,
  etiquetaPedidoGuardado,
  etiquetaPeriodo,
  enCaminoPorCodigo,
  faltaAntesDelIngreso,
  normalizarFactores,
  ventanaPedidoAldi,
  textoFaltaAntes,
  leerCantidadAjustada,
  resumenPedidoAldi,
  validarParametrosAldi,
  type ProductoAldi,
} from './pedidoAldi';

// Cantidades en CN (1 CN = 100 unidades). Existencia 40 CN; 20 días hábiles al mes para el aviso del ingreso.
const P = { factor: 1.5, dias: 30 };
const producto = (consumoCN: number | null | undefined, extra: Partial<ProductoAldi> = {}): ProductoAldi => ({
  codigo: '110-16-0010',
  descripcion: 'PARACETAMOL 500 MG',
  ud: 'CN',
  cuota: 10000,
  existencia: 4000,
  consumoMensual: consumoCN === undefined ? undefined : consumoCN === null ? null : consumoCN * 100,
  consumoDiario: consumoCN === undefined ? undefined : consumoCN === null ? null : (consumoCN * 100) / 20,
  ...extra,
});

describe('método del libro: a pedir = consumo × factor − (existencia − consumo)', () => {
  it('reproduce el paracetamol del libro: 4 050 al mes, hay 2 846,8 y factor 1,25 → 6 265,7', () => {
    const l = calcularPedidoAldi([producto(4050, { existencia: 284680, cuota: 522000 })], { factor: 1.25, dias: 30 }).lineas[0]!;
    expect(l).toMatchObject({ consumo: 405000, objetivo: 506250, calculada: 6266, criterio: 'consumo' });
  });
  it('si lo que queda al llegar es negativo, ese faltante también se pide', () => {
    // 100 CN al mes y nada en existencia: 150 − (0 − 100) = 250.
    expect(calcularPedidoAldi([producto(100, { existencia: 0 })], P).lineas[0]?.calculada).toBe(250);
  });
  it('la cuota no es tope: solo marca el objetivo que la pasa', () => {
    const l = calcularPedidoAldi([producto(80)], P).lineas[0]!;
    expect(l).toMatchObject({ objetivo: 12000, calculada: 160, sobreCuota: true });
    expect(calcularPedidoAldi([producto(40)], P).lineas[0]?.sobreCuota).toBeUndefined();
  });
  it('el período escala el consumo: 15 días usa la mitad', () => {
    expect(calcularPedidoAldi([producto(80)], { factor: 1.5, dias: 15 }).lineas[0]).toMatchObject({ consumo: 4000, objetivo: 6000, calculada: 60 });
  });
  it('acepta cualquier factor', () => {
    const pedir = (factor: number) => calcularPedidoAldi([producto(40)], { factor, dias: 30 }).lineas[0]?.calculada;
    expect([pedir(1.25), pedir(1.5), pedir(2), pedir(3)]).toEqual([50, 60, 80, 120]);
  });
  it('si ya está cubierto no se pide, y redondea hacia arriba a la UD entera', () => {
    expect(calcularPedidoAldi([producto(10)], P)).toMatchObject({ lineas: [], cuentas: { yaCubierto: 1 } });
    expect(cantidadAPedir(4050, 10000, 'CN')).toBe(60);
    expect(cantidadAPedir(-6000, 5000, 'CN')).toBe(110);
  });
  it('sin cuota entra igual y queda marcado', () => {
    expect(calcularPedidoAldi([producto(40, { cuota: 0 })], P).lineas[0]).toMatchObject({ criterio: 'sinCuota', cuota: 0, calculada: 60 });
  });
});

describe('desabasto: cuota × factor', () => {
  const en0 = (extra: Partial<ProductoAldi> = {}) => producto(5, { existencia: 0, desabasto: { cuota: null }, ...extra });
  it('usa la cuota de SIFA y no el consumo', () => {
    expect(calcularPedidoAldi([en0()], P).lineas[0]).toMatchObject({ criterio: 'desabasto', objetivo: 15000, calculada: 150 });
  });
  it('la cuota escrita a mano manda, y se descuenta lo que haya y lo que viene', () => {
    expect(calcularPedidoAldi([en0({ desabasto: { cuota: 20000 }, existencia: 1000, enCamino: 2000 })], P).lineas[0]).toMatchObject({ cuota: 20000, calculada: 270 });
  });
  it('sin ninguna cuota no se calcula: queda en omitidos para escribirla', () => {
    expect(calcularPedidoAldi([en0({ cuota: 0 })], P)).toMatchObject({ lineas: [], cuentas: { desabastoSinCuota: 1 } });
  });
  it('respeta el período y el factor propio', () => {
    expect(calcularPedidoAldi([en0({ factor: 2 })], { factor: 1.5, dias: 15 }).lineas[0]).toMatchObject({ calculada: 100, factorPropio: 2 });
  });
});

describe('sin consumo', () => {
  it('en 0, con cuota y sin consumo: hasta la cuota, marcado para revisar', () => {
    const r = calcularPedidoAldi([producto(0, { existencia: 0 }), producto(null, { codigo: '110-16-0020', existencia: 0 })], P);
    expect(r.lineas.map((l) => [l.calculada, l.criterio])).toEqual([
      [100, 'agotadoSinConsumo'],
      [100, 'agotadoSinConsumo'],
    ]);
  });
  it('con existencia no se pide, y cada omitido dice por qué', () => {
    const r = calcularPedidoAldi(
      [producto(null), producto(0, { codigo: '110-16-0020' }), producto(null, { codigo: '110-16-0030', cuota: 0 }), producto(30, { codigo: '110-16-0040', existencia: undefined })],
      P,
    );
    expect(r.lineas).toEqual([]);
    expect(r.omitidos.map((o) => o.motivo)).toEqual(['sinConsumo', 'sinMovimiento', 'sinCuota', 'sinExistencia']);
    expect(r.cuentas).toEqual({ desabastoSinCuota: 0, sinCuota: 1, sinExistencia: 1, sinConsumo: 1, sinMovimiento: 1, yaCubierto: 0 });
  });
});

describe('aviso: no llega al próximo ingreso', () => {
  // 40 CN de existencia y 40 CN de consumo en 20 días hábiles = 2 CN por día → alcanza 20 días.
  it('avisa cuando la existencia no cubre los días que faltan, sin cambiar la cantidad', () => {
    const sin = calcularPedidoAldi([producto(40)], P).lineas[0]!;
    const con = calcularPedidoAldi([producto(40, { diasAlIngreso: 25 })], P).lineas[0]!;
    expect(con.antesDelIngreso).toEqual({ cobertura: 20, diasAlIngreso: 25 });
    expect(con.calculada).toBe(sin.calculada);
    expect(sin.antesDelIngreso).toBeUndefined();
  });
  it('si alcanza justo o de sobra no avisa', () => {
    for (const dias of [20, 10]) expect(calcularPedidoAldi([producto(40, { diasAlIngreso: dias })], P).lineas[0]?.antesDelIngreso).toBeUndefined();
  });
  it('en 0 con consumo avisa; sin consumo o con consumo cero, no', () => {
    expect(calcularPedidoAldi([producto(40, { existencia: 0, diasAlIngreso: 7 })], P).lineas[0]?.antesDelIngreso).toEqual({ cobertura: 0, diasAlIngreso: 7 });
    for (const c of [0, null]) expect(calcularPedidoAldi([producto(c, { existencia: 0, diasAlIngreso: 7 })], P).lineas[0]?.antesDelIngreso).toBeUndefined();
  });
  it('un producto que no entra por estar cubierto también se avisa', () => {
    // Hay 300 CN, vienen 0; consume 100 CN al mes: cubierto, pero con 10 por día alcanza 30 y faltan 40.
    const r = calcularPedidoAldi([producto(100, { existencia: 30000, consumoDiario: 1000, diasAlIngreso: 40 })], P);
    expect(r.lineas).toEqual([]);
    expect(r.omitidos[0]).toMatchObject({ motivo: 'yaCubierto', antesDelIngreso: { cobertura: 30, diasAlIngreso: 40 } });
  });
  it('el resumen cuenta las líneas avisadas', () => {
    expect(resumenPedidoAldi(calcularPedidoAldi([producto(40, { diasAlIngreso: 25 })], P).lineas).antesDelIngreso).toBe(1);
  });
  it('sin días al ingreso (o el mismo día del ingreso) no se evalúa', () => {
    expect(faltaAntesDelIngreso(0, 5, undefined)).toBeNull();
    expect(faltaAntesDelIngreso(0, 5, 0)).toBeNull();
  });
  it('texto', () => {
    expect(textoFaltaAntes({ cobertura: 0, diasAlIngreso: 7 })).toBe('En 0 hasta el ingreso');
    expect(textoFaltaAntes({ cobertura: 0.4, diasAlIngreso: 7 })).toContain('menos de 1 día hábil y faltan 7');
    expect(textoFaltaAntes({ cobertura: 1.9, diasAlIngreso: 7 })).toContain('alcanza 1 día hábil');
    expect(textoFaltaAntes({ cobertura: 3, diasAlIngreso: 7 })).toContain('alcanza 3 días hábiles');
  });
});

describe('lo que viene en camino y el factor propio', () => {
  it('se descuenta y queda anotado', () => {
    expect(calcularPedidoAldi([producto(40, { enCamino: 2500 })], P).lineas[0]).toMatchObject({ calculada: 35, enCamino: 2500 });
    expect(calcularPedidoAldi([producto(40, { enCamino: 9000 })], P).omitidos[0]).toMatchObject({ motivo: 'yaCubierto', enCamino: 9000 });
  });
  it('el factor propio reemplaza al del pedido; uno inválido se ignora', () => {
    expect(calcularPedidoAldi([producto(40, { factor: 2 })], P).lineas[0]).toMatchObject({ calculada: 80, factorPropio: 2 });
    for (const factor of [0, -1, 11, Number.NaN]) expect(calcularPedidoAldi([producto(40, { factor })], P).lineas[0]).toMatchObject({ calculada: 60 });
    expect(normalizarFactores({ a: 2, b: 0, c: '3', d: 1.25 })).toEqual({ a: 2, d: 1.25 });
  });
  it('solo cuentan las recepciones pendientes, sumadas por producto', () => {
    const t = (id: string, tipo: 'envio' | 'recepcion', estado: 'pendiente' | 'recibido' | 'enviado', cantidad: number) => ({
      id, tipo, estado, fecha: '2026-11-20', ordenSAP: `50000${id}`, unidad: 'Hospital', items: [{ codigo: '110-16-0010', cantidad }], fechaCierre: null, enSAP: false, enSIFA: false, notas: '',
    });
    const m = enCaminoPorCodigo([t('1', 'recepcion', 'pendiente', 1000), t('2', 'recepcion', 'pendiente', 500), t('3', 'recepcion', 'recibido', 9000), t('4', 'envio', 'pendiente', 7000)]);
    expect(m.get('110-16-0010')).toMatchObject({ cantidad: 1500 });
    expect(m.get('110-16-0010')?.traslados.map((x) => x.ordenSAP)).toHaveLength(2);
  });
});

describe('ventana para hacer el pedido: de 15 a 9 días antes del segundo sábado', () => {
  it('para el ingreso del 12/12/2026 va del viernes 27/11 al jueves 3/12', () => {
    expect(ventanaPedidoAldi('2026-11-30')).toEqual({ ingreso: '2026-12-12', desde: '2026-11-27', limite: '2026-12-03', abierta: true });
    expect(ventanaPedidoAldi('2026-12-03')).toMatchObject({ limite: '2026-12-03', abierta: true });
  });
  it('antes de abrir lo dice; pasado el límite muestra la siguiente', () => {
    expect(ventanaPedidoAldi('2026-11-20')).toMatchObject({ ingreso: '2026-12-12', abierta: false });
    expect(ventanaPedidoAldi('2026-12-04')).toEqual({ ingreso: '2027-01-09', desde: '2026-12-25', limite: '2026-12-31', abierta: false });
  });
  it('si el límite es feriado, pasa al día hábil anterior', () => {
    expect(ventanaPedidoAldi('2026-11-30', ['2026-12-03']).limite).toBe('2026-12-02');
  });
});

describe('ajustes a mano y resumen', () => {
  const { lineas } = calcularPedidoAldi([producto(40), producto(30, { codigo: '110-16-0020' })], P);

  it('una cantidad válida reemplaza lo calculado y se cuenta como ajustada', () => {
    const l = aplicarAjustes(lineas, { '110-16-0010': '65' });
    expect(l[0]).toMatchObject({ calculada: 60, cantidad: 65 });
    expect(resumenPedidoAldi(l).ajustadas).toBe(1);
  });
  it('una cantidad en 0 saca la línea; un texto inválido se ignora', () => {
    expect(aplicarAjustes(lineas, { '110-16-0020': '0' }).map((x) => x.codigo)).not.toContain('110-16-0020');
    for (const malo of ['', '-5', '1.5', 'abc', ' ']) expect(aplicarAjustes(lineas, { '110-16-0010': malo })[0]?.cantidad).toBe(60);
  });
  it('el resumen cuenta lo que hay que revisar', () => {
    expect(resumenPedidoAldi(lineas)).toEqual({ productos: 2, ajustadas: 0, sobreCuota: 0, desabasto: 0, sinCuota: 0, porRevisar: 0, antesDelIngreso: 0, enCamino: 0, factorPropio: 0 });
  });
  it('leerCantidadAjustada solo acepta enteros', () => {
    expect(leerCantidadAjustada('15')).toBe(15);
    expect(leerCantidadAjustada('1,5')).toBeNull();
  });
});

describe('parámetros del pedido', () => {
  it('acepta los factores y períodos habituales y los personalizados', () => {
    expect(validarParametrosAldi({ factor: 1.25, dias: 30 })).toEqual({ ok: true, valor: { factor: 1.25, dias: 30 } });
    expect(validarParametrosAldi({ factor: 1.75, dias: 45 }).ok).toBe(true);
  });
  it('rechaza factor 0, negativo, enorme o no numérico, y días no enteros, 0 o más de 90', () => {
    for (const factor of [0, -1, 11, Number.NaN, Infinity]) expect(validarParametrosAldi({ factor, dias: 30 }).ok).toBe(false);
    for (const dias of [0, -5, 1.5, 91]) expect(validarParametrosAldi({ factor: 1.5, dias }).ok).toBe(false);
  });
  it('etiqueta del período', () => {
    expect(etiquetaPeriodo(30)).toBe('mensual');
    expect(etiquetaPeriodo(15)).toBe('15 días');
    expect(etiquetaPeriodo(1)).toBe('1 día');
  });
});

describe('por cobertura: consumo diario × (días hasta el ingreso siguiente + colchón) − existencia', () => {
  // 30 CN al mes = 1 CN al día; existencia 40 CN (los productos de prueba parten de 4 000 unidades).
  const C = { factor: 1.25, dias: 30, cobertura: { diasHastaIngreso: 43, colchon: 7 } };

  it('pide hasta cubrir 43 + 7 días sin restar el consumo del período', () => {
    expect(calcularPedidoAldi([producto(30)], C).lineas[0]).toMatchObject({ criterio: 'cobertura', objetivo: 5000, calculada: 10, colchon: 7 });
  });
  it('descuenta lo que viene en camino y no pide si ya alcanza', () => {
    expect(calcularPedidoAldi([producto(30, { enCamino: 600 })], C).lineas[0]?.calculada).toBe(4);
    expect(calcularPedidoAldi([producto(30, { existencia: 6000 })], C)).toMatchObject({ lineas: [], cuentas: { yaCubierto: 1 } });
  });
  it('todos llevan la misma fórmula: un factor propio guardado no se usa', () => {
    const l = calcularPedidoAldi([producto(30, { factor: 2 })], C).lineas[0]!;
    expect(l).toMatchObject({ criterio: 'cobertura', calculada: 10 });
    expect(l.factorPropio).toBeUndefined();
  });
  it('un colchón de 3, 5 o 7 días cambia lo pedido', () => {
    const pedir = (colchon: number) => calcularPedidoAldi([producto(30)], { ...C, cobertura: { diasHastaIngreso: 43, colchon } }).lineas[0]?.calculada;
    expect([pedir(3), pedir(5), pedir(7)]).toEqual([6, 8, 10]);
  });
  it('el pedido doble cubre más días con el mismo colchón', () => {
    const doble = { ...C, cobertura: { diasHastaIngreso: 75, colchon: 7, doble: true } };
    expect(calcularPedidoAldi([producto(30)], doble).lineas[0]).toMatchObject({ objetivo: 8200, calculada: 42 });
  });
  it('un producto en desabasto usa la cuota como consumo mensual con la misma cobertura', () => {
    // Cuota 20 000 (200 CN): 200 ÷ 30 × (43 + 7) = 333,3 CN − 1 000 de existencia (10 CN) − 20 CN en camino = 303,3 → 304.
    const x = producto(null, { existencia: 1000, enCamino: 2000, desabasto: { cuota: 20000 } });
    expect(calcularPedidoAldi([x], C).lineas[0]).toMatchObject({ criterio: 'desabasto', calculada: 304 });
  });
  it('queda en 1,4 a 1,7 meses de consumo y bastante por debajo de los 2,25 del libro', () => {
    const l = calcularPedidoAldi([producto(30, { existencia: 0 })], C).lineas[0]!;
    expect(l.calculada / 30).toBeGreaterThan(1.4);
    expect(l.calculada / 30).toBeLessThan(1.7);
  });
  it('marca la cuota que pasa y no redondea a empaque', () => {
    expect(calcularPedidoAldi([producto(30, { cuota: 3000 })], C).lineas[0]?.sobreCuota).toBe(true);
    expect(calcularPedidoAldi([producto(31)], C).lineas[0]?.calculada).toBe(12);
  });
  it('el desabasto y el producto en 0 sin consumo no cambian', () => {
    expect(calcularPedidoAldi([producto(null, { existencia: 0 })], C).lineas[0]).toMatchObject({ criterio: 'agotadoSinConsumo', calculada: 100 });
  });
  it('valida días y colchón', () => {
    expect(validarParametrosAldi(C)).toEqual({ ok: true, valor: C });
    expect(validarParametrosAldi({ ...C, cobertura: { diasHastaIngreso: 0, colchon: 7 } }).ok).toBe(false);
    expect(validarParametrosAldi({ ...C, cobertura: { diasHastaIngreso: 43, colchon: -1 } }).ok).toBe(false);
    expect(validarParametrosAldi({ ...C, cobertura: { diasHastaIngreso: 43, colchon: 61 } }).ok).toBe(false);
  });
  it('días hasta el ingreso del mes siguiente', () => {
    expect(diasHastaIngresoSiguiente('2026-11-30')).toBe(40); // recibe el 12/12; siguiente 9/01
    expect(diasHastaIngresoSiguiente('2026-12-03')).toBe(37);
    expect(diasHastaIngresoSiguiente('2026-12-28')).toBe(47); // recibe el 9/01; siguiente 13/02
    expect(diasHastaIngresoSiguiente('2026-12-28', [], true)).toBe(75); // doble: hasta el 13/03
    expect(diasHastaIngresoSiguiente('2026-11-30', [], true)).toBe(75); // recibe el 12/12; hasta el 13/02
  });
});

describe('Compras y Tránsito: días de entrega y de cobertura por proveedor', () => {
  it('cubre hasta que llegue más los días que se escriban', () => {
    expect(diasCoberturaCompras(15, 30)).toBe(45);
    expect(diasCoberturaCompras(45, 20)).toBe(65);
  });
  it('un plazo de entrega o de cobertura más largo pide más', () => {
    const pedir = (entrega: number, ciclo: number) =>
      calcularPedidoAldi([producto(30)], { factor: 1.25, dias: 30, cobertura: { diasHastaIngreso: diasCoberturaCompras(entrega, ciclo), colchon: 7, diasEntrega: entrega, diasCiclo: ciclo } }).lineas[0]?.calculada;
    expect(pedir(15, 30)).toBe(12);
    expect(pedir(45, 30)).toBe(42);
    expect(pedir(15, 60)).toBe(42);
  });
  it('valida los días de entrega (1 a 90) y de cobertura (1 a 180)', () => {
    const v = (diasEntrega: number, diasCiclo: number) => validarParametrosAldi({ factor: 1.25, dias: 30, cobertura: { diasHastaIngreso: 45, colchon: 7, diasEntrega, diasCiclo } }).ok;
    expect([v(1, 1), v(90, 180)]).toEqual([true, true]);
    for (const x of [0, -3, 1.5, 91, Number.NaN]) expect(v(x, 30)).toBe(false);
    for (const x of [0, 1.5, 181, Number.NaN]) expect(v(15, x)).toBe(false);
  });
  it('la etiqueta del pedido guardado dice el plazo y el colchón', () => {
    expect(etiquetaPedidoGuardado({ dias: 30, factor: 1.25, cobertura: { colchon: 5, diasEntrega: 20, diasCiclo: 45 } })).toBe('Llega en 20 días · cubre 45 · colchón 5 días');
    expect(etiquetaPedidoGuardado({ dias: 30, factor: 1.25, cobertura: { colchon: 7, doble: true } })).toBe('Doble · colchón 7 días');
    expect(etiquetaPedidoGuardado({ dias: 15, factor: 1.5 })).toBe('15 días · × 1,5');
  });
});
