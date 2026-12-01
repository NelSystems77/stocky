import { describe, expect, it } from 'vitest';
import {
  aplicarAjustes,
  calcularPedidoAldi,
  cantidadAPedir,
  diasHabilesDelPeriodo,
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

// Cuota 100 CN (10 000 unidades), existencia 40 CN (4 000), 20 días hábiles en el período.
const HABILES = 20;
const P = { factor: 1.5, dias: 30, diasHabiles: HABILES };
/** Consumo diario (por día hábil) de un consumo mensual dado en CN: 30 CN al mes = 3 000 unidades / 20 días. */
const diarioDeCN = (cnPorPeriodo: number) => (cnPorPeriodo * 100) / HABILES;
const producto = (consumoCN: number | null | undefined, extra: Partial<ProductoAldi> = {}): ProductoAldi => ({
  codigo: '110-16-0010',
  descripcion: 'PARACETAMOL 500 MG',
  ud: 'CN',
  cuota: 10000,
  existencia: 4000,
  consumoDiario: consumoCN === undefined ? undefined : consumoCN === null ? null : diarioDeCN(consumoCN),
  ...extra,
});

describe('objetivo = menor entre la cuota y consumo × factor; a pedir = objetivo − existencia', () => {
  it('consumo bajo (30 CN al mes): 30 × 1.5 = 45 CN → pide 5 CN', () => {
    const r = calcularPedidoAldi([producto(30)], P);
    expect(r.lineas[0]).toMatchObject({ objetivo: 4500, calculada: 5, cantidad: 5, criterio: 'consumo', consumo: 3000 });
  });
  it('consumo alto (70 CN): 105 CN pasa la cuota de 100 → se limita a 100 y pide 60 CN', () => {
    const r = calcularPedidoAldi([producto(70)], P);
    expect(r.lineas[0]).toMatchObject({ objetivo: 10000, calculada: 60, criterio: 'limitadaPorCuota' });
  });
  it('consumo muy alto (120 CN): sigue limitado por la cuota, nunca la pasa', () => {
    const r = calcularPedidoAldi([producto(120)], P);
    expect(r.lineas[0]).toMatchObject({ objetivo: 10000, calculada: 60, criterio: 'limitadaPorCuota' });
  });
  it('si consumo × factor da justo la cuota no cuenta como limitada', () => {
    // 100 / 1.5 no es exacto: usamos factor 2 y consumo 50 CN → 100 CN justo.
    const r = calcularPedidoAldi([producto(50)], { ...P, factor: 2 });
    expect(r.lineas[0]).toMatchObject({ objetivo: 10000, criterio: 'consumo' });
  });
  it('el factor es el margen sobre el consumo: 1.25, 1.5 y 2', () => {
    const pedir = (factor: number) => calcularPedidoAldi([producto(40)], { ...P, factor }).lineas[0]?.calculada;
    expect(pedir(1.25)).toBe(10); // 50 − 40
    expect(pedir(1.5)).toBe(20); //  60 − 40
    expect(pedir(2)).toBe(40); //    80 − 40
  });
  it('un período de 15 días (10 días hábiles) usa la mitad del consumo', () => {
    // Mismo consumo diario que 40 CN en 20 días; con 10 días hábiles: 20 CN × 1.5 = 30 CN < existencia 40 → ya cubierto
    const r = calcularPedidoAldi([producto(40)], { factor: 1.5, dias: 15, diasHabiles: 10 });
    expect(r.lineas).toEqual([]);
    expect(r.yaCubiertos).toBe(1);
  });
  it('si la existencia ya llega al objetivo, no se pide (nunca negativo)', () => {
    const r = calcularPedidoAldi([producto(10)], P); // objetivo 15 CN, hay 40
    expect(r.lineas).toEqual([]);
    expect(r.yaCubiertos).toBe(1);
  });
  it('redondea hacia arriba a la UD entera', () => {
    expect(cantidadAPedir(4050, 10000, 'CN')).toBe(60); // 59.5 → 60
    expect(cantidadAPedir(9999, 10000, 'CN')).toBe(1);
    expect(cantidadAPedir(4, 15, 'FC')).toBe(11);
  });
});

describe('sin consumo y consumo cero', () => {
  it('sin consumo cargado se repone hasta la cuota y la línea queda marcada', () => {
    const r = calcularPedidoAldi([producto(null), producto(undefined, { codigo: '110-16-0020' })], P);
    expect(r.lineas.map((l) => [l.codigo, l.calculada, l.criterio, l.consumo])).toEqual([
      ['110-16-0010', 60, 'sinConsumo', null],
      ['110-16-0020', 60, 'sinConsumo', null],
    ]);
  });
  it('consumo cero (hay datos pero no se mueve): no se pide, aunque la existencia sea baja', () => {
    const r = calcularPedidoAldi([producto(0, { existencia: 100 })], P);
    expect(r.lineas).toEqual([]);
    expect(r.sinMovimiento).toBe(1);
  });
});

describe('productos sin cuota con consumo (para evitar el desabasto)', () => {
  it('entran con consumo × factor, sin tope, y quedan marcados', () => {
    const r = calcularPedidoAldi([producto(300, { cuota: 0 }), producto(300, { codigo: '110-16-0020', cuota: undefined })], P);
    // 300 CN × 1.5 = 450 CN; hay 40 → pide 410.
    expect(r.lineas.map((l) => [l.calculada, l.criterio, l.cuota, l.objetivo])).toEqual([
      [410, 'sinCuota', 0, 45000],
      [410, 'sinCuota', 0, 45000],
    ]);
    expect(resumenPedidoAldi(r.lineas).sinCuota).toBe(2);
  });
  it('si la existencia ya alcanza, no se pide', () => {
    expect(calcularPedidoAldi([producto(10, { cuota: 0 })], P)).toMatchObject({ lineas: [], yaCubiertos: 1, sinCuota: 0 });
  });
  it('agotado, sin cuota y con consumo: entra', () => {
    expect(calcularPedidoAldi([producto(20, { cuota: 0, existencia: 0 })], P).lineas[0]?.calculada).toBe(30);
  });
  it('sin existencia en el reporte no se pide a ciegas', () => {
    expect(calcularPedidoAldi([producto(20, { cuota: 0, existencia: undefined })], P)).toMatchObject({ lineas: [], sinExistencia: 1 });
  });
});

describe('en 0, con cuota y sin consumo: entran para revisar', () => {
  it('con consumo en cero o sin dato se proponen hasta la cuota y quedan marcados', () => {
    const r = calcularPedidoAldi([producto(0, { existencia: 0 }), producto(null, { codigo: '110-16-0020', existencia: 0 })], P);
    expect(r.lineas.map((l) => [l.calculada, l.criterio, l.consumo])).toEqual([
      [100, 'agotadoSinConsumo', 0],
      [100, 'agotadoSinConsumo', null],
    ]);
    expect(resumenPedidoAldi(r.lineas)).toMatchObject({ porRevisar: 2, sinConsumo: 0 });
    expect(r.sinMovimiento).toBe(0);
  });
  it('en 0 pero con consumo se calcula normal, sin marca de revisión', () => {
    expect(calcularPedidoAldi([producto(30, { existencia: 0 })], P).lineas[0]?.criterio).toBe('consumo');
  });
  it('en 0 sin cuota ni consumo sigue omitido', () => {
    expect(calcularPedidoAldi([producto(0, { existencia: 0, cuota: 0 })], P)).toMatchObject({ lineas: [], sinCuota: 1 });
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
  it('un producto que no entra por estar cubierto (cuota muy baja) también se avisa', () => {
    // Cuota 10 CN, hay 10 CN, consume 100 CN en 20 días (5 al día): alcanza 2 días y faltan 7.
    const r = calcularPedidoAldi([producto(100, { cuota: 1000, existencia: 1000, diasAlIngreso: 7 })], P);
    expect(r.lineas).toEqual([]);
    expect(r.omitidos[0]).toMatchObject({ motivo: 'yaCubierto', antesDelIngreso: { cobertura: 2, diasAlIngreso: 7 } });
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

describe('lo que viene en camino', () => {
  // Cuota 100 CN, hay 40, consumo 70 CN → objetivo 100 (tope) → sin nada en camino pide 60.
  it('se descuenta de lo que falta y queda anotado', () => {
    const l = calcularPedidoAldi([producto(70, { enCamino: 2500 })], P).lineas[0]!;
    expect(l).toMatchObject({ calculada: 35, enCamino: 2500, objetivo: 10000 });
  });
  it('si lo que viene alcanza, no se pide: queda como ya cubierto con lo que viene', () => {
    const r = calcularPedidoAldi([producto(70, { enCamino: 6000 })], P);
    expect(r.lineas).toEqual([]);
    expect(r.omitidos[0]).toMatchObject({ motivo: 'yaCubierto', enCamino: 6000 });
  });
  it('no quita el aviso de que no llega al ingreso: el traslado no tiene fecha', () => {
    const r = calcularPedidoAldi([producto(70, { existencia: 0, enCamino: 20000, diasAlIngreso: 7 })], P);
    expect(r.omitidos[0]?.antesDelIngreso).toBeDefined();
  });
  it('también se descuenta en los que están en 0 sin consumo', () => {
    expect(calcularPedidoAldi([producto(0, { existencia: 0, enCamino: 4000 })], P).lineas[0]?.calculada).toBe(60);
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

describe('factor propio por producto', () => {
  it('reemplaza al del pedido solo en ese producto, sin pasar la cuota', () => {
    const r = calcularPedidoAldi([producto(40, { factor: 2 }), producto(40, { codigo: '110-16-0020' }), producto(70, { codigo: '110-16-0030', factor: 5 })], P);
    expect(r.lineas.map((l) => [l.calculada, l.factorPropio])).toEqual([
      [40, 2],
      [20, undefined],
      [60, 5],
    ]);
    expect(resumenPedidoAldi(r.lineas).factorPropio).toBe(2);
  });
  it('un factor inválido se ignora', () => {
    for (const factor of [0, -1, 11, Number.NaN]) expect(calcularPedidoAldi([producto(40, { factor })], P).lineas[0]).toMatchObject({ calculada: 20 });
  });
  it('lo guardado se normaliza', () => {
    expect(normalizarFactores({ a: 2, b: 0, c: '3', d: 1.25 })).toEqual({ a: 2, d: 1.25 });
    expect(normalizarFactores(undefined)).toEqual({});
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

describe('el redondeo no pasa la cuota (salvo un producto en 0)', () => {
  // Cantidades en unidades base: 100 = 1 CN.
  const conCuota = (cuota: number, existencia: number, extra: Partial<ProductoAldi> = {}) => calcularPedidoAldi([producto(null, { cuota, existencia, ...extra })], P);
  it('si hacia arriba pasaría la cuota, redondea hacia abajo', () => {
    // Cuota 1.2 CN y 0 de existencia: hacia arriba serían 2; cabe 1.
    const l = conCuota(120, 0).lineas[0]!;
    expect(l.calculada).toBe(1);
    expect(l.pasaCuota).toBeUndefined();
  });
  it('en 0 y sin que quepa ni 1: pide 1 y lo marca', () => {
    expect(conCuota(20, 0).lineas[0]).toMatchObject({ calculada: 1, pasaCuota: true });
  });
  it('con algo de existencia y sin que quepa 1: no se pide y se explica', () => {
    const r = conCuota(150, 80);
    expect(r.lineas).toEqual([]);
    expect(r).toMatchObject({ porTope: 1, yaCubiertos: 0 });
    expect(r.omitidos[0]?.motivo).toBe('topeCuota');
  });
  it('lo que viene en camino cuenta para el tope', () => {
    // Cuota 10 CN, hay 4, vienen 3.5: caben 2.5 → 2.
    expect(conCuota(1000, 400, { enCamino: 350 }).lineas[0]?.calculada).toBe(2);
  });
  it('si cabe justo no cambia, y sin cuota no hay tope', () => {
    expect(conCuota(1000, 400).lineas[0]?.calculada).toBe(6);
    expect(calcularPedidoAldi([producto(1, { cuota: 0, existencia: 0 })], P).lineas[0]).toMatchObject({ calculada: 2, criterio: 'sinCuota' });
  });
});

describe('alcance y omitidos', () => {
  const productos: ProductoAldi[] = [
    producto(70, { codigo: '110-16-0020' }), //        pide 60
    producto(30, { codigo: '110-16-0010' }), //        pide 5
    producto(null, { codigo: '110-16-0030', cuota: 0 }), // sin cuota ni consumo cargado
    producto(0, { codigo: '110-16-0040', cuota: undefined }), // sin cuota y consumo en cero
    producto(30, { codigo: '110-16-0050', existencia: undefined }), // sin existencia
    producto(0, { codigo: '110-16-0060' }), //         sin movimiento
    producto(10, { codigo: '110-16-0070' }), //        ya cubierto
  ];
  const r = calcularPedidoAldi(productos, P);

  it('solo entran los que tienen existencia y algo que reponer, ordenados por código', () => {
    expect(r.lineas.map((l) => [l.codigo, l.cantidad])).toEqual([
      ['110-16-0010', 5],
      ['110-16-0020', 60],
    ]);
  });
  it('cuenta lo omitido y por qué', () => {
    expect(r).toMatchObject({ sinCuota: 2, sinExistencia: 1, sinMovimiento: 1, yaCubiertos: 1 });
  });
  it('la lista de omitidos trae cada producto con su motivo, cuota y existencia, ordenada por código', () => {
    expect(r.omitidos.map((o) => [o.codigo, o.motivo])).toEqual([
      ['110-16-0030', 'sinCuota'],
      ['110-16-0040', 'sinCuota'],
      ['110-16-0050', 'sinExistencia'],
      ['110-16-0060', 'sinMovimiento'],
      ['110-16-0070', 'yaCubierto'],
    ]);
    expect(r.omitidos[0]).toMatchObject({ cuota: 0, existencia: 4000, ud: 'CN' });
    expect(r.omitidos[1]).not.toHaveProperty('cuota'); // el reporte no la trae
    expect(r.omitidos[2]).not.toHaveProperty('existencia');
  });
  it('las cuentas coinciden con la lista, y lo pedido más lo omitido es todo el inventario', () => {
    const por = (m: string) => r.omitidos.filter((o) => o.motivo === m).length;
    expect([r.sinCuota, r.sinExistencia, r.sinMovimiento, r.yaCubiertos]).toEqual([por('sinCuota'), por('sinExistencia'), por('sinMovimiento'), por('yaCubierto')]);
    expect(r.lineas.length + r.omitidos.length).toBe(productos.length);
  });
  it('sin productos devuelve un pedido vacío', () => {
    expect(calcularPedidoAldi([], P)).toEqual({ lineas: [], omitidos: [], sinCuota: 0, sinExistencia: 0, sinMovimiento: 0, yaCubiertos: 0, porTope: 0 });
  });
});

describe('ajustes a mano y resumen', () => {
  const { lineas } = calcularPedidoAldi([producto(70), producto(30, { codigo: '110-16-0020' }), producto(null, { codigo: '110-16-0030' })], P);

  it('una cantidad válida reemplaza lo calculado y se cuenta como ajustada', () => {
    const l = aplicarAjustes(lineas, { '110-16-0010': '65' });
    expect(l[0]).toMatchObject({ calculada: 60, cantidad: 65 });
    expect(resumenPedidoAldi(l).ajustadas).toBe(1);
  });
  it('una cantidad en 0 saca la línea; un texto inválido se ignora', () => {
    expect(aplicarAjustes(lineas, { '110-16-0020': '0' }).map((x) => x.codigo)).not.toContain('110-16-0020');
    for (const malo of ['', '-5', '1.5', 'abc', ' ']) expect(aplicarAjustes(lineas, { '110-16-0010': malo })[0]?.cantidad).toBe(60);
  });
  it('el resumen cuenta las limitadas por la cuota y las sin consumo', () => {
    expect(resumenPedidoAldi(lineas)).toEqual({ productos: 3, ajustadas: 0, limitadasPorCuota: 1, sinConsumo: 1, sinCuota: 0, porRevisar: 0, antesDelIngreso: 0, enCamino: 0, factorPropio: 0 });
  });
  it('leerCantidadAjustada solo acepta enteros', () => {
    expect(leerCantidadAjustada('15')).toBe(15);
    expect(leerCantidadAjustada('1,5')).toBeNull();
  });
});

describe('días hábiles del período', () => {
  it('cuenta los días hábiles de los próximos días (desde mañana), sin feriados', () => {
    // Del sábado 21-nov-2026 el 22 es domingo; 23 al 27 son 5 hábiles; el período de 7 días llega hasta el sábado 28 (no es 2.º sábado).
    expect(diasHabilesDelPeriodo('2026-11-21', 7)).toBe(5);
  });
  it('un feriado no cuenta', () => {
    expect(diasHabilesDelPeriodo('2026-11-21', 7, ['2026-11-25'])).toBe(4);
  });
  it('un mes tiene cerca de 21 o 22 días hábiles', () => {
    const n = diasHabilesDelPeriodo('2026-11-21', 30);
    expect(n).toBeGreaterThanOrEqual(20);
    expect(n).toBeLessThanOrEqual(23);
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
