import { Orden, compararValores } from './orden';

interface Fila { codigo: string; prof?: number | null; inicio?: string; activo?: boolean }

const filas: Fila[] = [
  { codigo: 'DDH-VERO-S-10', prof: 250.5, inicio: '2026-09-02', activo: true },
  { codigo: 'DDH-VERO-S-2', prof: null, inicio: '2026-10-18', activo: false },
  { codigo: 'ddh-vero-s-1', prof: 1200, inicio: undefined, activo: true },
  { codigo: 'DDH-VERO-S-3', prof: 30, inicio: '2026-08-15', activo: false },
];

const nuevaOrden = () => new Orden<Fila>({
  codigo: { valor: f => f.codigo },
  prof: { valor: f => f.prof, primero: 'desc' },
  inicio: { valor: f => f.inicio, primero: 'desc' },
  activo: { valor: f => f.activo },
});

const codigos = (l: Fila[]) => l.map(f => f.codigo);

describe('compararValores', () => {
  it('ordena números como números, no como texto', () => {
    expect(compararValores(30, 1200)).toBeLessThan(0);
  });

  it('ordena códigos con número en orden natural y sin distinguir mayúsculas', () => {
    expect(compararValores('DDH-2', 'DDH-10')).toBeLessThan(0);
    expect(compararValores('ddh-1', 'DDH-1')).toBe(0);
  });

  it('ordena fechas ISO por orden cronológico', () => {
    expect(compararValores('2026-09-02', '2026-10-18')).toBeLessThan(0);
  });

  it('no distingue tildes', () => {
    expect(compararValores('Ánimas', 'animas')).toBe(0);
  });
});

describe('Orden', () => {
  it('sin columna elegida deja la lista como vino y no la modifica', () => {
    const orden = nuevaOrden();
    const copia = orden.aplicar(filas);
    expect(codigos(copia)).toEqual(codigos(filas));
    expect(copia).not.toBe(filas);
  });

  it('el texto empieza de A a Z, luego Z a A y luego vuelve al orden original', () => {
    const orden = nuevaOrden();
    orden.alternar('codigo');
    expect(orden.sentido('codigo')).toBe('asc');
    expect(codigos(orden.aplicar(filas))).toEqual(['ddh-vero-s-1', 'DDH-VERO-S-2', 'DDH-VERO-S-3', 'DDH-VERO-S-10']);
    orden.alternar('codigo');
    expect(orden.sentido('codigo')).toBe('desc');
    expect(codigos(orden.aplicar(filas))[0]).toBe('DDH-VERO-S-10');
    orden.alternar('codigo');
    expect(orden.actual).toBeNull();
    expect(codigos(orden.aplicar(filas))).toEqual(codigos(filas));
  });

  it('los metros empiezan de mayor a menor y los vacíos quedan al final en ambos sentidos', () => {
    const orden = nuevaOrden();
    orden.alternar('prof');
    expect(orden.aplicar(filas).map(f => f.prof)).toEqual([1200, 250.5, 30, null]);
    orden.alternar('prof');
    expect(orden.aplicar(filas).map(f => f.prof)).toEqual([30, 250.5, 1200, null]);
  });

  it('las fechas empiezan por la más reciente', () => {
    const orden = nuevaOrden();
    orden.alternar('inicio');
    expect(orden.aplicar(filas).map(f => f.inicio)).toEqual(['2026-10-18', '2026-09-02', '2026-08-15', undefined]);
  });

  it('cambiar de columna empieza por el sentido natural de la nueva', () => {
    const orden = nuevaOrden();
    orden.alternar('codigo');
    orden.alternar('codigo');
    orden.alternar('prof');
    expect(orden.actual).toEqual({ clave: 'prof', sentido: 'desc' });
    expect(orden.sentido('codigo')).toBeNull();
  });

  it('es estable: los empates conservan el orden de llegada', () => {
    const orden = nuevaOrden();
    orden.alternar('activo');
    expect(codigos(orden.aplicar(filas))).toEqual(['DDH-VERO-S-2', 'DDH-VERO-S-3', 'DDH-VERO-S-10', 'ddh-vero-s-1']);
  });

  it('una clave desconocida no cambia nada', () => {
    const orden = nuevaOrden();
    orden.alternar('no-existe');
    expect(orden.actual).toBeNull();
  });
});
