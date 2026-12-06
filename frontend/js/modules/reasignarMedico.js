// Módulo «Reasignar médico» (administrador).
// Cambia el médico de una cita por otro de la misma especialidad que tenga libre ese horario.

import { esCitaActiva, esCitaFutura } from '../core/dominio.js';
import { formatearFechaLarga } from '../core/fechas.js';
import { construirHash } from '../core/navigation.js';
import { listarCitas, listarMedicosCompatibles, obtenerCita, reasignarMedico } from '../core/servicios.js';
import {
  confirmarAccion,
  escaparHtml,
  icono,
  mostrarToast,
  renderizarAviso,
  renderizarAvatarMedico,
  renderizarCargando,
  renderizarEncabezado,
  renderizarErrorDeCarga,
  renderizarListaCitas,
  renderizarStepper,
  renderizarVacio,
} from '../core/ui.js';

const ID_MODULO = 'reasignar-medico';
const PASOS = ['Seleccionar cita', 'Buscar médico', 'Reasignación'];
const PASO_SELECCION = 0;
const PASO_MEDICO = 1;
const PASO_CONFIRMACION = 2;

// Indica si la cita está activa y aún no ocurre, por lo que admite reasignación.
function esCitaReasignable(cita) {
  return Boolean(cita) && esCitaActiva(cita) && esCitaFutura(cita);
}

// Dibuja la lista de citas que se pueden reasignar.
function renderizarPasoSeleccion(estado) {
  const { citas } = estado;
  const aviso = estado.avisoSeleccion ? renderizarAviso({ tipo: 'alerta', mensaje: estado.avisoSeleccion }) : '';
  if (!citas.length) {
    return `<section class="panel">${aviso}${renderizarVacio({ iconoVacio: 'reasignar', titulo: 'No hay citas que puedan reasignarse' })}</section>`;
  }
  return `
    <section class="panel">
      <h2 class="panel__titulo">Citas activas</h2>
      ${aviso}
      ${renderizarListaCitas(citas, { mostrar: 'ambos', crearEnlace: (cita) => construirHash(ID_MODULO, { cita: cita.id }) })}
    </section>`;
}

// Dibuja la tarjeta de un médico compatible.
function renderizarTarjetaMedico(medico, seleccionado) {
  return `
    <button class="tarjeta-medico${seleccionado ? ' tarjeta-medico--seleccionada' : ''}" type="button" data-accion="elegir-medico" data-medico="${medico.id}" aria-pressed="${seleccionado}">
      ${renderizarAvatarMedico(medico, 'tarjeta')}
      <span class="tarjeta-medico__cuerpo">
        <span class="tarjeta-medico__especialidad">${escaparHtml(medico.especialidad?.nombre ?? '')}</span>
        <span class="tarjeta-medico__nombre">${escaparHtml(medico.nombre)}</span>
        <span class="tarjeta-medico__dato">${escaparHtml(medico.consultorio)}</span>
        <span class="tarjeta-medico__disponibilidad">${icono('check')}Disponible en este horario</span>
      </span>
      ${seleccionado ? `<span class="tarjeta-medico__marca">${icono('check')}</span>` : ''}
    </button>`;
}

// Dibuja los médicos compatibles con el horario de la cita.
function renderizarPasoMedico(estado) {
  const { cita, compatibles } = estado;
  return `
    <div class="reasignacion">
      <section class="panel">
        <h2 class="panel__titulo">Médicos disponibles en este horario</h2>
        <p class="reasignacion__ayuda">Se muestran solo los médicos de la misma especialidad con este horario libre. La disponibilidad se valida otra vez al reasignar.</p>
        ${compatibles.length
    ? `<div class="rejilla-medicos">${compatibles.map((medico) => renderizarTarjetaMedico(medico, medico.id === estado.medicoDestinoId)).join('')}</div>`
    : renderizarVacio({ iconoVacio: 'estetoscopio', titulo: 'No hay médicos disponibles', mensaje: `Ningún médico de ${cita.medico.especialidad?.nombre ?? 'la misma especialidad'} tiene libre este horario.` })}
        <div class="acciones-paso">
          <a class="boton boton--secundario" href="${construirHash('citas-existentes')}">${icono('flechaIzquierda')}Volver a citas existentes</a>
          <button class="boton boton--primario" type="button" data-accion="reasignar"${estado.medicoDestinoId ? '' : ' disabled'}>${icono('reasignar')}Reasignar médico</button>
        </div>
      </section>
      <aside class="panel">
        <h2 class="panel__titulo">Datos que no cambian</h2>
        <dl class="lista-datos lista-datos--apilada">
          <div><dt>Paciente</dt><dd>${escaparHtml(cita.paciente.nombre)}</dd></div>
          <div><dt>Fecha</dt><dd>${escaparHtml(formatearFechaLarga(cita.fecha))}</dd></div>
          <div><dt>Hora</dt><dd>${escaparHtml(cita.hora)}</dd></div>
          <div><dt>Médico actual</dt><dd>${escaparHtml(cita.medico.nombre)}</dd></div>
        </dl>
      </aside>
    </div>`;
}

// Dibuja el médico actual frente al nuevo.
function renderizarComparacion(cita, medicoDestino) {
  return `
    <div class="comparacion">
      <div class="comparacion__medico"><small>Médico actual</small><strong>${escaparHtml(cita.medico.nombre)}</strong></div>
      ${icono('flechaDerecha')}
      <div class="comparacion__medico"><small>Nuevo médico</small><strong>${escaparHtml(medicoDestino.nombre)}</strong></div>
    </div>`;
}

// Dibuja la confirmación de la reasignación.
function renderizarPasoConfirmacion({ resultado }) {
  const { cita, medicoSaliente, medicoDestino } = resultado;
  return `
    <section class="panel exito-reserva">
      <span class="exito-reserva__anillo"><span>${icono('check')}</span></span>
      <h2 class="exito-reserva__titulo" data-titulo-paso tabindex="-1">Médico reasignado correctamente</h2>
      <div class="ticket">
        <div class="ticket__fila">${icono('usuario')}<span>Paciente</span><b>${escaparHtml(cita.paciente.nombre)}</b></div>
        <div class="ticket__fila">${icono('calendario')}<span>Fecha</span><b>${escaparHtml(formatearFechaLarga(cita.fecha))}, ${escaparHtml(cita.hora)}</b></div>
        <div class="ticket__fila">${icono('estetoscopio')}<span>Anterior</span><b>${escaparHtml(medicoSaliente.nombre)}</b></div>
        <div class="ticket__fila">${icono('reasignar')}<span>Nuevo</span><b>${escaparHtml(medicoDestino.nombre)}</b></div>
      </div>
      <div class="exito-reserva__acciones">
        <a class="boton boton--primario" href="${construirHash('detalle-cita', { id: cita.id })}">${icono('documento')}Ver detalle de la cita</a>
        <a class="boton boton--secundario" href="${construirHash(ID_MODULO)}">Reasignar otra cita</a>
      </div>
    </section>`;
}

export default {
  id: ID_MODULO,
  titulo: 'Reasignar médico',
  icono: 'reasignar',
  roles: ['administrador'],
  seccion: 'Gestión',
  menu: false,
  montar(contenedor, { params }) {
    let montado = true;
    const estado = {
      paso: PASO_SELECCION,
      citas: [],
      cita: null,
      compatibles: [],
      medicoDestinoId: null,
      resultado: null,
      avisoSeleccion: '',
    };

    // Dibuja el paso actual del asistente.
    function renderizar() {
      const contenidoPorPaso = {
        [PASO_SELECCION]: () => renderizarPasoSeleccion(estado),
        [PASO_MEDICO]: () => renderizarPasoMedico(estado),
        [PASO_CONFIRMACION]: () => renderizarPasoConfirmacion(estado),
      };
      contenedor.innerHTML = `
        ${renderizarEncabezado({ titulo: 'Reasignar médico' })}
        ${renderizarStepper(PASOS, estado.paso)}
        ${contenidoPorPaso[estado.paso]()}`;
    }

    // Carga las citas activas futuras para elegir una.
    async function cargarSeleccion(aviso = '') {
      contenedor.innerHTML = renderizarCargando('Cargando citas activas…');
      try {
        const citas = await listarCitas({ activas: true, futuras: true });
        Object.assign(estado, { paso: PASO_SELECCION, citas: citas.filter(esCitaReasignable), cita: null, avisoSeleccion: aviso });
        if (montado) renderizar();
      } catch (error) {
        if (montado) contenedor.innerHTML = renderizarErrorDeCarga(error);
      }
    }

    // Carga la cita elegida y los médicos compatibles con su horario.
    async function cargarMedicos(citaId) {
      contenedor.innerHTML = renderizarCargando('Buscando médicos disponibles…');
      try {
        const cita = await obtenerCita(citaId);
        if (!esCitaReasignable(cita)) {
          cargarSeleccion('La cita elegida no admite reasignación.');
          return;
        }
        const compatibles = await listarMedicosCompatibles(citaId);
        Object.assign(estado, { paso: PASO_MEDICO, cita, compatibles, medicoDestinoId: null });
        if (montado) renderizar();
      } catch (error) {
        cargarSeleccion(error.message);
      }
    }

    // Pide confirmación y envía la reasignación a POST /citas/:id/reasignar.
    async function confirmarReasignacion() {
      const medicoDestino = estado.compatibles.find((medico) => medico.id === estado.medicoDestinoId);
      const confirmado = await confirmarAccion({
        titulo: 'Confirmar reasignación',
        mensaje: 'Se conservarán la fecha, la hora y la especialidad. Se notificará al paciente y a ambos médicos.',
        detalle: renderizarComparacion(estado.cita, medicoDestino),
        textoConfirmar: 'Confirmar reasignación',
      });
      if (!confirmado) return;

      try {
        estado.resultado = await reasignarMedico(estado.cita.id, estado.medicoDestinoId);
        estado.paso = PASO_CONFIRMACION;
        renderizar();
        contenedor.querySelector('[data-titulo-paso]')?.focus();
      } catch (error) {
        mostrarToast(error.message, 'error');
        cargarMedicos(estado.cita.id);
      }
    }

    contenedor.addEventListener('click', (evento) => {
      const elemento = evento.target.closest('[data-accion]');
      if (!elemento || elemento.disabled) return;
      if (elemento.dataset.accion === 'elegir-medico') {
        estado.medicoDestinoId = Number(elemento.dataset.medico);
        renderizar();
        contenedor.querySelector('.tarjeta-medico--seleccionada')?.focus();
      }
      if (elemento.dataset.accion === 'reasignar') confirmarReasignacion();
    });

    if (params.cita) cargarMedicos(params.cita);
    else cargarSeleccion();

    return () => {
      montado = false;
    };
  },
};
