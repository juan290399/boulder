import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, of } from 'rxjs';
import { catchError, debounceTime } from 'rxjs/operators';

import { EventosService } from '../../../services/eventos.service';

import { AvancePerforacionService } from '../../../services/avance-perforacion.service';
import { FrenteAvanceService } from '../../../services/frente-avance.service';
import {
  AvanceDensidadService,
  AvanceFotografiaService,
  AvanceLogueoService,
  AvanceMuestreoService,
  AvanceOperativoApi,
  CorteDensidadService,
  CorteMuestraService,
  RecepcionCajaService,
} from '../../../services/avance-operativo.service';
import { AvanceOperativo, AvancePerforacion, FrenteAvance } from '../../../models/operacional';
import { PartePerforacionForm } from './parte-perforacion/parte-perforacion';
import { ParteOperativoForm } from './parte-operativo/parte-operativo';
import { AuthService } from '../../../services/auth.service';
import { irA } from '../../../util/interfaz';
import { CabeceraOrden } from '../../../components/cabecera-orden/cabecera-orden';
import { Orden } from '../../../util/orden';

/** Descriptor de cada parte (perforación y los siete de testigo), para la pestaña de detalle. */
interface TipoParte {
  clave: string;
  etiqueta: string;
  icono: string;
  /** Basta con poder listar por sondaje; el parte de perforación no hereda de AvanceOperativoApi. */
  api: Pick<AvanceOperativoApi<AvanceOperativo>, 'listar'>;
  /** Columnas propias del parte, además de la cabecera común. */
  columnas: { campo: string; titulo: string; numerica?: boolean }[];
}

/**
 * Avances operativos: la pantalla principal del geólogo.
 *
 * El dato que organiza la pantalla no es cuánto se hizo sino hasta dónde llegó
 * cada etapa. Un sondaje perforado a 300 m con el logueo en 240 y el muestreo
 * en 180 tiene dos frentes atrasados, y esa distancia es lo que decide de qué
 * hay que ocuparse hoy. Por eso lo primero que se ve es el frente por sondaje,
 * y recién al elegir uno aparecen los partes que lo componen.
 */
@Component({
  selector: 'app-avance-operativo',
  standalone: true,
  imports: [CommonModule, FormsModule, PartePerforacionForm, ParteOperativoForm, CabeceraOrden],
  templateUrl: './avance-operativo.html',
  styleUrl: './avance-operativo.scss',
})
export class AvanceOperativoPage implements OnInit {

  private readonly frenteService = inject(FrenteAvanceService);
  readonly puedeRegistrar = inject(AuthService).puedeRegistrar();
  private readonly eventos = inject(EventosService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly ruta = inject(ActivatedRoute);
  /** Código pedido en la URL (?sondaje=) que espera a que cargue el frente. */
  private sondajePedido: string | null = null;
  private readonly perforacion = inject(AvancePerforacionService);

  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly soloActivos = signal(true);
  readonly frente = signal<FrenteAvance[]>([]);

  /**
   * Orden del frente por columna. «Etapas del flujo» ordena por el mayor
   * atraso entre etapas y «Último parte» por los días sin movimiento: en los
   * dos, lo que pide atención va primero.
   */
  readonly orden = new Orden<FrenteAvance>({
    sondaje: { valor: f => f.sondajeCodigo },
    perforado: { valor: f => f.etapas[0]?.profundidad ?? f.profundidadActual, primero: 'desc' },
    programa: { valor: f => f.profundidadFinal, primero: 'desc' },
    rezago: { valor: f => f.rezagoMaximo, primero: 'desc' },
    ultimo: { valor: f => f.diasSinMovimiento, primero: 'desc' },
  });

  readonly frenteVisible = computed(() => this.orden.aplicar(this.frente()));

  readonly seleccionado = signal<FrenteAvance | null>(null);
  readonly tipoActivo = signal<string>('logueo');
  readonly partes = signal<AvanceOperativo[]>([]);
  readonly cargandoPartes = signal(false);

  /** Formulario abierto: de qué parte (clave del tipo) y cuál se corrige; parte null es uno nuevo. */
  readonly formulario = signal<{ clave: string; parte: AvanceOperativo | null } | null>(null);
  readonly aviso = signal<string | null>(null);

  /** La perforación y los siete partes de testigo, en el orden real del flujo. */
  readonly tipos: TipoParte[] = [
    {
      clave: 'perforacion', etiqueta: 'Perforación', icono: 'bi-arrow-down-circle',
      api: { listar: (filtro): Observable<AvanceOperativo[]> => this.perforacion.buscar(filtro) },
      columnas: [
        { campo: 'responsable', titulo: 'Responsable' },
        { campo: 'maquinaCodigo', titulo: 'Máquina' },
        { campo: 'desde', titulo: 'Desde', numerica: true },
        { campo: 'hasta', titulo: 'Hasta', numerica: true },
        { campo: 'avance', titulo: 'Avance', numerica: true },
        { campo: 'retornoPct', titulo: 'Retorno %', numerica: true },
      ],
    },
    {
      clave: 'recepcion', etiqueta: 'Recepción de cajas', icono: 'bi-box-seam',
      api: inject(RecepcionCajaService),
      columnas: [
        { campo: 'responsable', titulo: 'Responsable' },
        { campo: 'boxDesde', titulo: 'Caja desde', numerica: true },
        { campo: 'boxHasta', titulo: 'Caja hasta', numerica: true },
        { campo: 'totalCajas', titulo: 'Cajas', numerica: true },
        { campo: 'marcadoHasta', titulo: 'Marcado hasta', numerica: true },
        { campo: 'totalMetraje', titulo: 'Metraje', numerica: true },
      ],
    },
    {
      clave: 'logueo', etiqueta: 'Logueo', icono: 'bi-journal-text',
      api: inject(AvanceLogueoService),
      columnas: [
        { campo: 'tipoLogueo', titulo: 'Tipo' },
        { campo: 'geologo', titulo: 'Geólogo' },
        { campo: 'desde', titulo: 'Desde', numerica: true },
        { campo: 'hasta', titulo: 'Hasta', numerica: true },
        { campo: 'avance', titulo: 'Avance', numerica: true },
        { campo: 'pctCompletado', titulo: '% compl.', numerica: true },
      ],
    },
    {
      clave: 'fotografia', etiqueta: 'Fotografía', icono: 'bi-camera',
      api: inject(AvanceFotografiaService),
      columnas: [
        { campo: 'responsable', titulo: 'Responsable' },
        { campo: 'secoHumedo', titulo: 'Pasada' },
        { campo: 'boxDesde', titulo: 'Caja desde', numerica: true },
        { campo: 'boxHasta', titulo: 'Caja hasta', numerica: true },
        { campo: 'totalCajas', titulo: 'Cajas', numerica: true },
        { campo: 'nroFotos', titulo: 'Fotos', numerica: true },
      ],
    },
    {
      clave: 'corte', etiqueta: 'Corte geoquímico', icono: 'bi-scissors',
      api: inject(CorteMuestraService),
      columnas: [
        { campo: 'responsable', titulo: 'Responsable' },
        { campo: 'desde', titulo: 'Desde', numerica: true },
        { campo: 'hasta', titulo: 'Hasta', numerica: true },
        { campo: 'tipoLinea', titulo: 'Línea' },
        { campo: 'metrajeEstimado', titulo: 'Metraje', numerica: true },
        { campo: 'nroMuestras', titulo: 'Muestras', numerica: true },
      ],
    },
    {
      clave: 'muestreo', etiqueta: 'Muestreo', icono: 'bi-bag',
      api: inject(AvanceMuestreoService),
      columnas: [
        { campo: 'responsable', titulo: 'Responsable' },
        { campo: 'estadoMuestreo', titulo: 'Estado' },
        { campo: 'avance', titulo: 'Avance', numerica: true },
        { campo: 'nroMuestras', titulo: 'Muestras', numerica: true },
        { campo: 'nroMuestrasEmbolsadas', titulo: 'Embolsadas', numerica: true },
        { campo: 'nroCostales', titulo: 'Costales', numerica: true },
      ],
    },
    {
      clave: 'corte-densidad', etiqueta: 'Corte de densidad', icono: 'bi-rulers',
      api: inject(CorteDensidadService),
      columnas: [
        { campo: 'responsable', titulo: 'Responsable' },
        { campo: 'desde', titulo: 'Desde', numerica: true },
        { campo: 'hasta', titulo: 'Hasta', numerica: true },
        { campo: 'totalMuestras', titulo: 'Muestras', numerica: true },
        { campo: 'totalMetraje', titulo: 'Metraje', numerica: true },
        { campo: 'tipoLinea', titulo: 'Línea' },
      ],
    },
    {
      clave: 'densidad', etiqueta: 'Estufa', icono: 'bi-thermometer-half',
      api: inject(AvanceDensidadService),
      columnas: [
        { campo: 'responsable', titulo: 'Responsable' },
        { campo: 'etapa', titulo: 'Etapa' },
        { campo: 'nroMuestras', titulo: 'Muestras', numerica: true },
        { campo: 'temperaturaC', titulo: 'Temp. °C', numerica: true },
        { campo: 'tipoLinea', titulo: 'Línea' },
      ],
    },
  ];

  /** Indicadores de cabecera, derivados del frente ya cargado. */
  readonly resumen = computed(() => {
    const filas = this.frente();
    const activos = filas.filter(f => f.activo).length;

    // Solo cuentan los sondajes que tienen algo perforado: los que aun no
    // arrancaron inflarian el rezago con metros que nadie debia loguear.
    const conAvance = filas.filter(f => (f.etapas[0]?.profundidad ?? 0) > 0);

    const rezagoLogueo = conAvance
      .reduce((t, f) => t + (f.etapas.find(e => e.clave === 'logueo')?.rezago ?? 0), 0);

    const muestras = filas.reduce((t, f) => t + (f.muestrasEmbolsadas ?? 0), 0);
    const detenidos = filas.filter(f => f.activo && (f.diasSinMovimiento ?? 0) > 7).length;

    return { activos, rezagoLogueo, muestras, detenidos };
  });

  get tipoActual(): TipoParte {
    return this.tipos.find(t => t.clave === this.tipoActivo()) ?? this.tipos[2];
  }

  ngOnInit(): void {
    // La URL manda: ?sondaje=CÓDIGO abre su detalle y sin él se ve el frente.
    // Así el botón Atrás del navegador vuelve al frente.
    this.ruta.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(params => {
        this.sondajePedido = params.get('sondaje');
        this.aplicarSondajePedido();
      });

    this.cargarFrente();

    // En vivo: cualquier parte o tramo nuevo mueve el frente. Se espera un
    // segundo para juntar la ráfaga de una sincronización o una importación
    // en una sola recarga.
    this.eventos.cambiosDe(['avance', 'quicklog', 'litologia', 'alteracion', 'mineralizacion', 'estructural',
      'perforacion', 'almacen', 'logueo', 'desvio'])
      .pipe(debounceTime(1000), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.cargarFrente(true));
  }

  /** @param silencioso recarga en vivo, sin cartel de carga que haga parpadear la tabla. */
  cargarFrente(silencioso = false): void {
    if (!silencioso) {
      this.cargando.set(true);
    }
    this.error.set(null);
    this.frenteService.consultar(this.soloActivos()).subscribe({
      next: filas => {
        this.frente.set(filas);
        this.cargando.set(false);
        // El detalle abierto toma la fila recién cargada (sus metros pudieron
        // cambiar); si el sondaje ya no está en la lista, se vuelve al frente.
        const abierto = this.seleccionado();
        if (abierto) {
          const actual = filas.find(f => f.sondajeId === abierto.sondajeId);
          if (actual) {
            this.seleccionado.set(actual);
          } else {
            this.volverAlFrente();
          }
        }
        this.aplicarSondajePedido();
      },
      error: () => {
        this.error.set('No se pudo cargar el frente de avance.');
        this.cargando.set(false);
      },
    });
  }

  alternarActivos(): void {
    this.soloActivos.update(v => !v);
    this.cargarFrente();
  }

  /** Abre el detalle del sondaje: solo cambia la URL, y la URL abre el detalle. */
  seleccionar(fila: FrenteAvance): void {
    this.router.navigate([], { relativeTo: this.ruta, queryParams: { sondaje: fila.sondajeCodigo } });
  }

  volverAlFrente(): void {
    if (this.ruta.snapshot.queryParamMap.has('sondaje')) {
      this.router.navigate([], { relativeTo: this.ruta, queryParams: {} });
    } else {
      this.cerrarDetalle();
    }
  }

  /** Sincroniza la vista con ?sondaje= una vez que el frente está cargado. */
  private aplicarSondajePedido(): void {
    const codigo = this.sondajePedido;
    const abierto = this.seleccionado();
    if (!codigo) {
      if (abierto) {
        this.cerrarDetalle();
      }
      return;
    }
    if (abierto?.sondajeCodigo === codigo) {
      return;
    }
    const fila = this.frente().find(f => f.sondajeCodigo === codigo);
    if (!fila) {
      return; // el frente aún no cargó; se reintenta al terminar la carga
    }
    this.formulario.set(null);
    this.aviso.set(null);
    this.seleccionado.set(fila);
    this.cargarPartes();
    // La pantalla cambia de contenido: arriba de todo y el foco en el código.
    setTimeout(() => {
      window.scrollTo({ top: 0 });
      document.getElementById('detalle-sondaje-titulo')?.focus({ preventScroll: true });
    });
  }

  private cerrarDetalle(): void {
    const id = this.seleccionado()?.sondajeId;
    this.formulario.set(null);
    this.aviso.set(null);
    this.seleccionado.set(null);
    // De vuelta en el frente, el foco regresa a la fila del sondaje que se veía.
    setTimeout(() => irA('fila-' + id, 'fila-' + id));
  }

  /** Siglas de las etapas con su nombre, para la leyenda sobre la tabla. */
  readonly leyenda = computed(() =>
    (this.frente()[0]?.etapas ?? []).map(e => ({ sigla: this.abrevia(e.clave), nombre: e.nombre })));

  elegirTipo(clave: string): void {
    this.formulario.set(null);
    this.tipoActivo.set(clave);
    this.cargarPartes();
  }

  /** Parte nuevo de la pestaña abierta: el formulario se precarga con los partes que ya muestra. */
  nuevoParte(): void {
    this.aviso.set(null);
    this.formulario.set({ clave: this.tipoActivo(), parte: null });
    this.irAlFormulario();
  }

  editarParte(parte: AvanceOperativo): void {
    this.aviso.set(null);
    this.formulario.set({ clave: this.tipoActivo(), parte });
    this.irAlFormulario();
  }

  cancelarParte(): void {
    this.formulario.set(null);
    setTimeout(() => irA('detalle-sondaje', 'detalle-sondaje-titulo'));
  }

  /**
   * El formulario aparece encima de la tabla de partes: «Corregir» en una fila
   * de abajo lo dejaba fuera de la vista. Se lleva la vista y el foco al primer
   * campo.
   */
  private irAlFormulario(): void {
    setTimeout(() => {
      irA('formulario-parte');
      document.querySelector<HTMLElement>(
        '#formulario-parte input:not([type=hidden]):not([disabled]), #formulario-parte select',
      )?.focus({ preventScroll: true });
    });
  }

  /** El parte de perforación es otro modelo; el formulario lo pide con su tipo. */
  comoPerforacion(parte: AvanceOperativo | null): AvancePerforacion | null {
    return parte as unknown as AvancePerforacion | null;
  }

  parteGuardado(parte: AvanceOperativo): void {
    const abierto = this.formulario();
    const etiqueta = this.tipos.find(t => t.clave === abierto?.clave)?.etiqueta.toLowerCase() ?? '';
    this.formulario.set(null);
    this.aviso.set(`Parte N.º ${parte.numeroInterno} de ${etiqueta} ${abierto?.parte ? 'corregido' : 'registrado'}.`);
    this.cargarPartes();
    this.cargarFrente(true);
    setTimeout(() => irA('detalle-sondaje', 'detalle-sondaje-titulo'));
  }

  private cargarPartes(): void {
    const fila = this.seleccionado();
    if (!fila) { return; }

    this.cargandoPartes.set(true);
    this.partes.set([]);

    // Un fallo aca no debe tumbar la pantalla entera: el frente ya se mostro y
    // el detalle es secundario.
    this.tipoActual.api.listar({ sondajeId: fila.sondajeId })
      .pipe(catchError(() => of([] as AvanceOperativo[])))
      .subscribe(lista => {
        this.partes.set(lista);
        this.cargandoPartes.set(false);
      });
  }

  /** Lee una columna del parte sin que la plantilla tenga que tipar cada uno. */
  valor(parte: AvanceOperativo, campo: string): unknown {
    return (parte as unknown as Record<string, unknown>)[campo];
  }

  /**
   * Color de la barra segun que tan atras va la etapa.
   *
   * Los cortes son de criterio operativo, no estadistico: por encima del 90 %
   * la etapa sigue el ritmo de la perforacion, por debajo del 60 % acumulo un
   * atraso que ya no se recupera en un turno.
   */
  tonoEtapa(pct: number | null): string {
    if (pct === null || pct === undefined) { return 'track__fill--danger'; }
    if (pct >= 90) { return 'track__fill--ok'; }
    if (pct >= 60) { return ''; }
    return 'track__fill--warn';
  }

  tonoDias(dias: number | null | undefined): string {
    if (dias === null || dias === undefined) { return 'chip'; }
    if (dias <= 2) { return 'chip chip--ok'; }
    if (dias <= 7) { return 'chip chip--warn'; }
    return 'chip chip--danger';
  }

  /**
   * Abreviatura de dos letras para el pie de cada barra.
   *
   * La inicial sola no alcanza desde que el logueo son tres etapas: geológico,
   * geomecánico y estructural empiezan las tres con L.
   */
  abrevia(clave: string): string {
    const abreviaturas: Record<string, string> = {
      perforacion: 'PE',
      recepcion:   'RC',
      logueo:      'LG',
      geomecanico: 'LM',
      estructural: 'LE',
      fotografia:  'FO',
      corte:       'CT',
      muestreo:    'MU',
      densidad:    'DN',
    };
    return abreviaturas[clave] ?? clave.slice(0, 2).toUpperCase();
  }

  nombreEtapa(fila: FrenteAvance, clave: string | null | undefined): string {
    if (!clave) { return 'Al dia'; }
    return fila.etapas.find(e => e.clave === clave)?.nombre ?? clave;
  }
}
