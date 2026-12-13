import { describe, expect, it } from 'vitest';
import { coincide, mejoresCoincidencias, normalizarBusqueda } from './busqueda';

describe('búsqueda', () => {
  it('normaliza tildes, mayúsculas y guiones', () => {
    expect(normalizarBusqueda('CÁPSULA 110-16-0010')).toBe('capsula110160010');
  });
  it('encuentra por código con o sin guiones', () => {
    expect(coincide('110-16-0010', '110-16-0010', 'PARACETAMOL 500 MG')).toBe(true);
    expect(coincide('110160010', '110-16-0010', 'PARACETAMOL 500 MG')).toBe(true);
    expect(coincide('16-00', '110-16-0010', 'PARACETAMOL 500 MG')).toBe(true);
  });
  it('encuentra por nombre sin importar tildes y exige todas las palabras', () => {
    expect(coincide('capsula', '110-04-0044', 'ABACAVIR CÁPSULA')).toBe(true);
    expect(coincide('paracetamol 500', '110-16-0010', 'PARACETAMOL 500 MG, TABLETA')).toBe(true);
    expect(coincide('paracetamol 1000', '110-16-0010', 'PARACETAMOL 500 MG, TABLETA')).toBe(false);
  });
  it('consulta vacía coincide con todo', () => {
    expect(coincide('   ', '110-16-0010', 'X')).toBe(true);
  });
});

const P = (codigo: string, descripcion: string) => ({ codigo, descripcion });
const lista = [
  P('110-04-0010', 'ACICLOVIR 200 MG, TABLETA'),
  P('110-09-0010', 'ACETAZOLAMIDA 250 MG. TABLETAS'),
  P('110-16-0010', 'PARACETAMOL 500 MG, TABLETA'),
  P('110-16-0100', 'PARACETAMOL 100 MG/ML, SOLUCION ORAL'),
  P('110-32-1275', 'OMEPRAZOL 20 MG, CÁPSULA'),
  P('M-1', 'MEDICAMENTO A MANO'),
];
const buscar = (q: string, max = 8) => mejoresCoincidencias(q, lista, (x) => x, max).map((x) => x.codigo);

describe('búsqueda por código desde otros sistemas', () => {
  it('acepta los guiones largos que salen al copiar de un PDF o Excel', () => {
    for (const q of ['110–16–0010', '110—16—0010', '110‑16‑0010', '110 16 0010']) expect(buscar(q)[0]).toBe('110-16-0010');
  });
  it('acepta el código largo de los reportes de despacho y el de SAP', () => {
    expect(buscar('1-10-16-0010')[0]).toBe('110-16-0010');
    expect(buscar('M110160010')[0]).toBe('110-16-0010');
    expect(buscar('m110-16-0010')[0]).toBe('110-16-0010');
  });
  it('un número largo se busca solo en el código, no en la descripción', () => {
    expect(coincide('110160010', '110-16-0010', 'PARACETAMOL')).toBe(true);
    expect(coincide('500000', '110-16-0010', 'PARACETAMOL 500000 MG')).toBe(false);
  });
});

describe('orden por parecido (el producto buscado no queda fuera del corte)', () => {
  it('el código completo va primero aunque coincidan otros', () => {
    expect(buscar('110-16-0010', 1)).toEqual(['110-16-0010']);
  });
  it('los últimos cuatro dígitos suben los códigos que terminan así', () => {
    expect(buscar('0010', 3)).toEqual(['110-04-0010', '110-09-0010', '110-16-0010']);
  });
  it('un fragmento escrito desde el inicio del código gana a uno que solo lo contiene', () => {
    expect(buscar('110-16', 2)).toEqual(['110-16-0010', '110-16-0100']);
  });
  it('con letras, el número corto es de la descripción (500 MG), no del código', () => {
    expect(buscar('paracetamol 500')).toEqual(['110-16-0010']);
    expect(buscar('500', 8)[0]).toBe('110-16-0010');
  });
  it('las palabras que empiezan igual van antes que las que solo las contienen', () => {
    expect(buscar('ace')).toEqual(['110-09-0010', '110-16-0010', '110-16-0100']);
    expect(buscar('ace', 1)).toEqual(['110-09-0010']);
  });
  it('el plural encuentra el singular y al revés', () => {
    expect(buscar('tabletas')).toEqual(['110-04-0010', '110-09-0010', '110-16-0010']);
    expect(buscar('tableta')).toEqual(['110-04-0010', '110-09-0010', '110-16-0010']);
  });
  it('una palabra no puede coincidir a caballo entre el código y la descripción', () => {
    expect(coincide('0010aciclovir', '110-04-0010', 'ACICLOVIR 200 MG')).toBe(false);
  });
  it('encuentra el código de un medicamento a mano y respeta el orden de la lista a igual parecido', () => {
    expect(buscar('m-1')).toEqual(['M-1']);
    expect(buscar('mg')).toEqual(['110-04-0010', '110-09-0010', '110-16-0010', '110-16-0100', '110-32-1275']);
  });
});
