import { Component, Input } from '@angular/core';

import { Orden } from '../../util/orden';

/**
 * Cabecera de tabla que ordena al hacer clic. Se pone sobre el `<th>`:
 *
 * ```html
 * <th appOrden="codigo" [orden]="orden">Sondaje</th>
 * <th class="num" appOrden="prof" [orden]="orden">Prof. (m)</th>
 * ```
 *
 * El texto va dentro de un botón (se alcanza con Tab y Enter) y el `<th>`
 * anuncia `aria-sort` a los lectores de pantalla.
 */
@Component({
  selector: 'th[appOrden]',
  standalone: true,
  template: `
    <button type="button" class="cabecera-orden" (click)="orden.alternar(clave)">
      <span><ng-content /></span>
      <i class="bi cabecera-orden__icono" aria-hidden="true"
         [class.bi-arrow-up]="sentido === 'asc'"
         [class.bi-arrow-down]="sentido === 'desc'"
         [class.bi-arrow-down-up]="!sentido"
         [class.cabecera-orden__icono--inactivo]="!sentido"></i>
    </button>
  `,
  host: {
    '[attr.aria-sort]': "sentido === 'asc' ? 'ascending' : sentido === 'desc' ? 'descending' : 'none'",
  },
})
export class CabeceraOrden<T = unknown> {
  @Input({ alias: 'appOrden', required: true }) clave!: string;
  @Input({ required: true }) orden!: Orden<T>;

  get sentido() {
    return this.orden.sentido(this.clave);
  }
}
