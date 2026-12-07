import { signal } from '@angular/core';

export type Sentido = 'asc' | 'desc';

/** Cómo leer y ordenar una columna. */
export interface ColumnaOrden<T> {
  /** Valor de la fila en esa columna: número, fecha ISO (AAAA-MM-DD…), texto o booleano. */
  valor: (fila: T) => unknown;
  /**
   * Sentido del primer clic. Por defecto ascendente (A→Z, menor→mayor). Las
   * fechas y los metros suelen interesar al revés: lo más reciente o lo más
   * profundo primero.
   */
  primero?: Sentido;
}

const textos = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

function vacio(v: unknown): boolean {
  return v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
}

/**
 * Compara dos valores según su naturaleza: números como números, booleanos como
 * 0/1, fechas (Date o texto ISO) por orden cronológico y textos en español con
 * orden natural («DDH-2» antes que «DDH-10», sin distinguir tildes ni
 * mayúsculas). Los vacíos no entran aquí: van siempre al final.
 */
export function compararValores(a: unknown, b: unknown): number {
  if (a instanceof Date && b instanceof Date) { return a.getTime() - b.getTime(); }
  if (typeof a === 'number' && typeof b === 'number') { return a - b; }
  if (typeof a === 'boolean' && typeof b === 'boolean') { return Number(a) - Number(b); }
  return textos.compare(String(a), String(b));
}

/**
 * Estado de ordenamiento de una tabla: qué columna y en qué sentido.
 *
 * Cada clic en una cabecera recorre: sentido natural de la columna → el
 * contrario → sin orden (vuelve al orden del servidor). Guarda el estado en una
 * señal, así sirve igual en componentes con `computed()` y con getters.
 *
 * ```ts
 * readonly orden = new Orden<Sondaje>({
 *   codigo: { valor: s => s.codigo },
 *   inicio: { valor: s => s.fechaInicio, primero: 'desc' },
 * });
 * get visibles() { return this.orden.aplicar(this.filtrados); }
 * ```
 */
export class Orden<T> {
  private readonly estado = signal<{ clave: string; sentido: Sentido } | null>(null);

  constructor(private readonly columnas: Record<string, ColumnaOrden<T>>) {}

  /** Columna activa y sentido, o null si la tabla está en su orden original. */
  get actual(): { clave: string; sentido: Sentido } | null {
    return this.estado();
  }

  /** Sentido de una columna, o null si no es la que ordena. */
  sentido(clave: string): Sentido | null {
    const e = this.estado();
    return e && e.clave === clave ? e.sentido : null;
  }

  alternar(clave: string): void {
    const columna = this.columnas[clave];
    if (!columna) { return; }
    const primero = columna.primero ?? 'asc';
    const segundo: Sentido = primero === 'asc' ? 'desc' : 'asc';
    const e = this.estado();
    if (!e || e.clave !== clave) {
      this.estado.set({ clave, sentido: primero });
    } else if (e.sentido === primero) {
      this.estado.set({ clave, sentido: segundo });
    } else {
      this.estado.set(null);
    }
  }

  /** Copia ordenada de la lista; la original no se toca. Orden estable. */
  aplicar(filas: readonly T[]): T[] {
    const e = this.estado();
    const columna = e && this.columnas[e.clave];
    if (!e || !columna) { return [...filas]; }
    const signo = e.sentido === 'asc' ? 1 : -1;
    return filas
      .map((fila, i) => ({ fila, i, v: columna.valor(fila) }))
      .sort((x, y) => {
        const vx = vacio(x.v), vy = vacio(y.v);
        if (vx || vy) { return vx === vy ? x.i - y.i : vx ? 1 : -1; }
        return signo * compararValores(x.v, y.v) || x.i - y.i;
      })
      .map(x => x.fila);
  }
}
