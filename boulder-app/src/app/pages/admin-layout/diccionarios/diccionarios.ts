import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin } from 'rxjs';

import { mensajeDeError } from '../../../util/interfaz';
import { Ficha } from '../../../components/ficha/ficha';
import { CabeceraOrden } from '../../../components/cabecera-orden/cabecera-orden';
import { Orden } from '../../../util/orden';

import { CatalogoGeologia } from '../../../services/logueo.service';
import { DiccionarioService, EstructuraCatalogo } from '../../../services/diccionario.service';

/** Nombre legible de cada catálogo y el bloque del menú donde va. */
const NOMBRES: Record<string, [string, string]> = {
  lit_diccionario: ['Litologías', 'Litología'],
  grupo_litologico: ['Grupos litológicos', 'Litología'],
  lit_textura: ['Texturas', 'Litología'],
  tamanio_grano: ['Tamaño de grano', 'Litología'],
  forma_clasto: ['Forma de clasto', 'Litología'],
  tipo_material: ['Tipo de material', 'Litología'],
  color: ['Colores', 'Litología'],
  intensidad_color: ['Intensidad de color', 'Litología'],
  alt_diccionario: ['Alteraciones', 'Alteración'],
  alt_mineral: ['Minerales de alteración', 'Alteración'],
  alt_intensidad: ['Intensidad de alteración', 'Alteración'],
  alt_estilo: ['Estilos de alteración', 'Alteración'],
  min_diccionario: ['Minerales de mena', 'Mineralización'],
  min_distribucion: ['Distribución', 'Mineralización'],
  min_zona: ['Zonas', 'Mineralización'],
  est_diccionario: ['Estructuras', 'Estructural'],
  est_tipo_venilla: ['Tipos de venilla', 'Estructural'],
  est_espesor: ['Espesor', 'Estructural'],
  est_forma: ['Forma', 'Estructural'],
  est_relleno: ['Relleno', 'Estructural'],
  est_rugosidad: ['Rugosidad', 'Estructural'],
};

interface Formulario {
  id?: string;
  codigo: string;
  nombre: string;
  grupoId: string | null;
  color: string;
  /** Estado del código que se edita, para ofrecer activarlo o desactivarlo. */
  estaActivo?: boolean;
}

const VACIO = (): Formulario => ({ codigo: '', nombre: '', grupoId: null, color: '#a0a0a0' });

/**
 * Diccionarios geológicos (P15, RF04): los códigos que el quicklog y el logueo
 * ofrecen en sus combos. Solo para ADMIN.
 *
 * El formulario se arma con la estructura que publica el backend: el largo del
 * código y si el catálogo lleva grupo, color o estado. No se repite ese
 * conocimiento aquí, así un catálogo nuevo en la base aparece solo.
 *
 * Maestro-detalle como las demás pantallas de administración: la lista del
 * catálogo a la izquierda y la ficha del código a la derecha.
 */
@Component({
  selector: 'app-admin-diccionarios',
  standalone: true,
  imports: [CommonModule, FormsModule, Ficha, CabeceraOrden],
  templateUrl: './diccionarios.html',
  styleUrl: './diccionarios.scss',
})
export class Diccionarios implements OnInit {

  private readonly servicio = inject(DiccionarioService);

  readonly todos = signal<CatalogoGeologia[]>([]);
  readonly estructura = signal<Record<string, EstructuraCatalogo>>({});
  readonly tipo = signal('lit_diccionario');
  readonly busqueda = signal('');
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<string | null>(null);
  readonly form = signal<Formulario>(VACIO());
  /** La ficha de alta o edición está abierta. */
  readonly fichaAbierta = signal(false);

  /** Catálogos agrupados para el selector, en el orden de NOMBRES. */
  readonly grupos = computed(() => {
    const tipos = Object.keys(this.estructura());
    const orden = Object.keys(NOMBRES);
    const porGrupo = new Map<string, string[]>();
    [...tipos].sort((a, b) => (orden.indexOf(a) + 1 || 99) - (orden.indexOf(b) + 1 || 99))
      .forEach(t => {
        const g = NOMBRES[t]?.[1] ?? 'Otros';
        porGrupo.set(g, [...(porGrupo.get(g) ?? []), t]);
      });
    return [...porGrupo.entries()].map(([titulo, items]) => ({ titulo, items }));
  });

  readonly forma = computed(() => this.estructura()[this.tipo()] ?? { columnas: [], largoCodigo: 5 });
  readonly tieneGrupo = computed(() => this.forma().columnas.includes('grupo_id'));
  readonly tieneColor = computed(() => this.forma().columnas.includes('color_r'));
  readonly tieneEstado = computed(() => this.forma().columnas.includes('esta_activo'));

  readonly gruposLitologicos = computed(() => this.todos().filter(c => c.tipo === 'grupo_litologico'));

  readonly orden = new Orden<CatalogoGeologia>({
    codigo: { valor: c => c.codigo },
    nombre: { valor: c => c.nombre },
    grupo: { valor: c => this.nombreGrupo(c.grupoId) },
    estado: { valor: c => c.estaActivo ? 0 : 1 },
  });

  readonly filas = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    return this.orden.aplicar(this.todos()
      .filter(c => c.tipo === this.tipo())
      .filter(c => !q || c.codigo.toLowerCase().includes(q) || c.nombre.toLowerCase().includes(q)));
  });

  nombre(tipo: string): string {
    return NOMBRES[tipo]?.[0] ?? tipo;
  }

  nombreGrupo(id?: string | null): string {
    return this.gruposLitologicos().find(g => g.id === id)?.nombre ?? '—';
  }

  rgb(c: CatalogoGeologia): string | null {
    return c.colorR == null ? null : `rgb(${c.colorR}, ${c.colorG}, ${c.colorB})`;
  }

  ngOnInit(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    forkJoin({ lista: this.servicio.listar(), estructura: this.servicio.estructura() }).subscribe({
      next: ({ lista, estructura }) => {
        this.todos.set(lista);
        this.estructura.set(estructura);
        this.cargando.set(false);
      },
      error: () => {
        this.error.set('No se pudieron cargar los diccionarios.');
        this.cargando.set(false);
      },
    });
  }

  elegirTipo(t: string): void {
    this.tipo.set(t);
    // La búsqueda de un catálogo no tiene sentido en el siguiente.
    this.busqueda.set('');
    this.cerrarFicha();
  }

  nuevo(): void {
    this.form.set(VACIO());
    this.abrirFicha();
  }

  cerrarFicha(): void {
    this.fichaAbierta.set(false);
    this.error.set(null);
  }

  private abrirFicha(): void {
    this.aviso.set(null);
    this.error.set(null);
    this.fichaAbierta.set(true);
  }

  esSeleccionado(c: CatalogoGeologia): boolean {
    return this.fichaAbierta() && this.form().id === c.id;
  }

  editar(c: CatalogoGeologia): void {
    this.form.set({
      id: c.id,
      codigo: c.codigo,
      nombre: c.nombre,
      grupoId: c.grupoId ?? null,
      estaActivo: c.estaActivo,
      color: c.colorR != null ? this.hex(c.colorR, c.colorG!, c.colorB!) : '#a0a0a0',
    });
    this.abrirFicha();
  }

  actualizarForm(cambio: Partial<Formulario>): void {
    this.form.update(f => ({ ...f, ...cambio }));
  }

  guardar(): void {
    const f = this.form();
    const datos: Partial<CatalogoGeologia> = { codigo: f.codigo, nombre: f.nombre };
    if (this.tieneGrupo()) {
      datos.grupoId = f.grupoId;
    }
    // En los catálogos con color la columna es obligatoria en la base.
    if (this.tieneColor()) {
      const [r, g, b] = this.canales(f.color);
      Object.assign(datos, { colorR: r, colorG: g, colorB: b });
    }
    const t = this.tipo();
    const peticion = f.id ? this.servicio.actualizar(t, f.id, datos) : this.servicio.crear(t, datos);
    peticion.subscribe({
      next: () => {
        this.aviso.set(f.id ? `Código ${f.codigo.toUpperCase()} actualizado.` : `Código ${f.codigo.toUpperCase()} agregado.`);
        this.cerrarFicha();
        this.cargar();
      },
      error: (e: HttpErrorResponse) => this.error.set(this.motivo(e)),
    });
  }

  /** Activa o desactiva el código que está en el formulario. */
  alternarEstado(): void {
    const f = this.form();
    if (!f.id) {
      return;
    }
    const activar = !f.estaActivo;
    this.servicio.cambiarEstado(this.tipo(), f.id, activar).subscribe({
      next: () => {
        this.aviso.set(`Código ${f.codigo} ${activar ? 'activado' : 'desactivado'}.`);
        this.cerrarFicha();
        this.cargar();
      },
      error: (e: HttpErrorResponse) => this.error.set(this.motivo(e)),
    });
  }

  /** Prefiere el mensaje del servidor: un 409 no siempre es un código repetido. */
  private motivo(e: HttpErrorResponse): string {
    if (e.status === 409 && !e.error?.message) {
      return 'Ese código ya existe en este catálogo.';
    }
    return mensajeDeError(e, 'No se pudo guardar');
  }

  private hex(r: number, g: number, b: number): string {
    return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
  }

  private canales(hex: string): [number, number, number] {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
}
