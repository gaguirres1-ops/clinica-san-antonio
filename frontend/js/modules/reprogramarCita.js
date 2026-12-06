// Módulo «Reprogramar cita» (paciente), CU-02.
// Permite mover una cita activa a otra fecha y horario de la misma especialidad, una sola vez.
// Se abre desde «Detalle de cita» y valida las reglas antes de mostrar los horarios.

import { esHorarioReservable, tienePagoPendiente, validarReprogramacion } from '../core/dominio.js';
import { formatearDiaCorto, formatearFecha, formatearFechaLarga, formatearMomento } from '../core/fechas.js';
import { construirHash } from '../core/navigation.js';
import { listarHorarios, listarMedicos, obtenerCita, reprogramarCita } from '../core/servicios.js';
import {
  abrirModal,
  escaparHtml,
  icono,
  mostrarToast,
  renderizarAviso,
  renderizarAvatarMedico,
  renderizarCargando,
  renderizarEncabezado,
  renderizarErrorDeCarga,
  renderizarVacio,
} from '../core/ui.js';

const ID_MODULO = 'reprogramar-cita';
const LIMITE_FECHAS = 8;

// Recibe la lista de horarios del médico y la cita que se reprograma.
// Regla: solo sirven horarios reservables de una fecha posterior a la de la cita actual.
// Devuelve los horarios válidos.
function filtrarHorariosNuevos(horarios, cita) {
  return horarios.filter((horario) => horario.fecha > cita.fecha && esHorarioReservable(horario));
}

// Agrupa los horarios por fecha.
function agruparPorFecha(horarios) {
  return horarios.reduce((grupos, horario) => grupos.set(horario.fecha, [...(grupos.get(horario.fecha) ?? []), horario]), new Map());
}

// Muestra el resumen de la reprogramación realizada.
function mostrarConfirmacion(cita) {
  const pagoPendiente = tienePagoPendiente(cita);
  return abrirModal({
    titulo: 'Cita reprogramada',
    contenido: `
      <div class="confirmacion-final">
        <span class="exito-reserva__anillo"><span>${icono('check')}</span></span>
        <h3>Reprogramación registrada correctamente</h3>
        <div class="ticket">
          <div class="ticket__fila">${icono('estetoscopio')}<span>Médico</span><b>${escaparHtml(cita.medico.nombre)}</b></div>
          <div class="ticket__fila">${icono('calendario')}<span>Fecha</span><b>${escaparHtml(formatearFechaLarga(cita.fecha))}</b></div>
          <div class="ticket__fila">${icono('reloj')}<span>Hora</span><b>${escaparHtml(cita.hora)}</b></div>
        </div>
        <p class="confirmacion-final__nota">La cita conserva su código y ya no podrá ser reprogramada nuevamente.</p>
        ${pagoPendiente ? renderizarAviso({ tipo: 'alerta', titulo: 'Nuevo límite de pago', mensaje: formatearMomento(cita.pago.fechaLimite) }) : ''}
      </div>`,
    acciones: [{ texto: 'Cerrar', valor: null, variante: 'primario' }],
  });
}

// Dibuja los médicos de la misma especialidad.
function renderizarSelectorDeMedico(medicos, medicoId) {
  return `
    <div class="rejilla-medicos">
      ${medicos.map((medico) => `
        <button class="tarjeta-medico${medico.id === medicoId ? ' tarjeta-medico--seleccionada' : ''}" type="button" data-accion="elegir-medico" data-medico="${medico.id}" aria-pressed="${medico.id === medicoId}">
          ${renderizarAvatarMedico(medico, 'tarjeta')}
          <span class="tarjeta-medico__cuerpo">
            <span class="tarjeta-medico__especialidad">${escaparHtml(medico.especialidad?.nombre ?? '')}</span>
            <span class="tarjeta-medico__nombre">${escaparHtml(medico.nombre)}</span>
            <span class="tarjeta-medico__dato">CMP ${escaparHtml(medico.cmp)}</span>
          </span>
          ${medico.id === medicoId ? `<span class="tarjeta-medico__marca">${icono('check')}</span>` : ''}
        </button>`).join('')}
    </div>`;
}

// Dibuja las fechas con horarios libres.
function renderizarFechas(grupos, estado) {
  if (!grupos.size) {
    return renderizarVacio({ iconoVacio: 'calendario', titulo: 'Sin horarios disponibles', mensaje: 'Este médico no tiene horarios libres posteriores a la fecha actual de tu cita. Elige otro médico.' });
  }
  return `
    <ul class="fechas-sugeridas">
      ${[...grupos.entries()].slice(0, LIMITE_FECHAS).map(([fecha, horarios]) => `
        <li>
          <button class="fecha-sugerida" type="button" data-accion="elegir-fecha" data-fecha="${fecha}" aria-pressed="${fecha === estado.fecha}">
            <span class="fecha-sugerida__dia">${escaparHtml(formatearDiaCorto(fecha))}</span>
            <span class="fecha-sugerida__cupos">${horarios.length} libres</span>
          </button>
        </li>`).join('')}
    </ul>`;
}

// Dibuja los horarios libres de la fecha elegida.
function renderizarHorarios(grupos, estado) {
  if (!estado.fecha) return '<p class="agenda-reserva__sugerencia">Selecciona primero una fecha.</p>';
  return `
    <div class="grupo-franjas__lista">
      ${(grupos.get(estado.fecha) ?? []).map((horario) => `
        <button class="franja" type="button" data-accion="elegir-horario" data-horario="${escaparHtml(horario.id)}" aria-pressed="${horario.id === estado.horarioId}">
          <span class="franja__hora">${escaparHtml(horario.hora)}</span>
          <span class="franja__estado">Libre</span>
        </button>`).join('')}
    </div>`;
}

// Dibuja la cita actual frente a la nueva programación.
function renderizarComparacion(cita, horarioNuevo, medicoNuevo) {
  if (!horarioNuevo) return '';
  return `
    <h2 class="panel__titulo panel__titulo--separado">Confirma los nuevos datos</h2>
    <div class="comparacion comparacion--doble">
      <div class="comparacion__medico"><small>Cita actual</small><strong>${escaparHtml(cita.medico.nombre)}</strong><span>${escaparHtml(formatearFecha(cita.fecha))} · ${escaparHtml(cita.hora)}</span></div>
      ${icono('flechaDerecha')}
      <div class="comparacion__medico"><small>Nueva programación</small><strong>${escaparHtml(medicoNuevo.nombre)}</strong><span>${escaparHtml(formatearFecha(horarioNuevo.fecha))} · ${escaparHtml(horarioNuevo.hora)}</span></div>
    </div>`;
}

// Arma la pantalla completa de reprogramación con los datos cargados.
function renderizarInterfaz(estado) {
  const { cita } = estado;
  const horariosNuevos = filtrarHorariosNuevos(estado.horarios, cita);
  const grupos = agruparPorFecha(horariosNuevos);
  const horarioNuevo = horariosNuevos.find((horario) => horario.id === estado.horarioId) ?? null;
  const medicoNuevo = estado.medicos.find((medico) => medico.id === estado.medicoId);
  return `
    ${renderizarEncabezado({
    titulo: 'Reprogramar cita',
    migas: [{ texto: 'Detalle de cita', href: construirHash('detalle-cita', { id: cita.id }) }],
  })}
    <section class="panel">
      ${renderizarAviso({ tipo: 'info', titulo: 'Regla de reprogramación', mensaje: `Solo puede hacerse una vez. La nueva fecha debe ser posterior al ${formatearFecha(cita.fecha)}. Si el pago está pendiente, su límite se recalculará.` })}
      ${estado.error ? renderizarAviso({ tipo: 'peligro', titulo: 'Horario no disponible', mensaje: estado.error }) : ''}
      <h2 class="panel__titulo panel__titulo--separado">1. Selecciona un médico</h2>
      ${renderizarSelectorDeMedico(estado.medicos, estado.medicoId)}
      <h2 class="panel__titulo panel__titulo--separado">2. Consulta disponibilidad</h2>
      ${estado.cargandoHorarios ? renderizarCargando('Consultando agenda…') : renderizarFechas(grupos, estado)}
      <h2 class="panel__titulo panel__titulo--separado">3. Selecciona un horario</h2>
      ${renderizarHorarios(grupos, estado)}
      ${renderizarComparacion(cita, horarioNuevo, medicoNuevo)}
      <div class="acciones-paso">
        <a class="boton boton--secundario" href="${construirHash('detalle-cita', { id: cita.id })}">Cancelar proceso</a>
        <button class="boton boton--primario" type="button" data-accion="reprogramar"${horarioNuevo ? '' : ' disabled'}>${icono('reprogramar')}Confirmar reprogramación</button>
      </div>
    </section>`;
}

export default {
  id: ID_MODULO,
  titulo: 'Reprogramar cita',
  icono: 'reprogramar',
  roles: ['paciente'],
  seccion: 'Citas',
  menu: false,
  montar(contenedor, { params, navegar }) {
    let montado = true;
    let estado = null;

    // Dibuja la pantalla con el estado actual.
    function renderizar() {
      contenedor.innerHTML = renderizarInterfaz(estado);
    }

    // Pide al servidor los horarios del médico elegido.
    async function cargarHorarios() {
      // Consulta de los horarios libres del médico elegido.
      estado.cargandoHorarios = true;
      renderizar();
      try {
        estado.horarios = await listarHorarios(estado.medicoId, { soloDisponibles: true });
      } catch (error) {
        estado.horarios = [];
        estado.error = error.message;
      }
      estado.cargandoHorarios = false;
      if (montado) renderizar();
    }

    // Envía la reprogramación a POST /citas/:id/reprogramar.
    async function confirmarReprogramacion() {
      try {
        // Envío de la reprogramación a la API y regreso al detalle de la cita.
        const citaActualizada = await reprogramarCita(estado.cita.id, estado.horarioId);
        navegar('detalle-cita', { id: estado.cita.id });
        mostrarConfirmacion(citaActualizada);
      } catch (error) {
        if (!montado) return;
        // Manejo de errores: si el horario se ocupó, se recarga la lista para elegir otro.
        estado.error = error.message;
        estado.horarioId = null;
        mostrarToast(error.message, 'error');
        if (error.codigo === 'horario-no-disponible') cargarHorarios();
        else renderizar();
      }
    }

    // Acciones de la pantalla, activadas por los atributos data-accion (delegación de eventos).
    const acciones = {
      'elegir-medico': (elemento) => {
        Object.assign(estado, { medicoId: Number(elemento.dataset.medico), fecha: null, horarioId: null, error: '' });
        cargarHorarios();
      },
      'elegir-fecha': (elemento) => {
        Object.assign(estado, { fecha: elemento.dataset.fecha, horarioId: null, error: '' });
        renderizar();
      },
      'elegir-horario': (elemento) => {
        Object.assign(estado, { horarioId: Number(elemento.dataset.horario), error: '' });
        renderizar();
      },
    };

    contenedor.addEventListener('click', (evento) => {
      const elemento = evento.target.closest('[data-accion]');
      if (!elemento || elemento.disabled) return;
      if (elemento.dataset.accion === 'reprogramar') {
        confirmarReprogramacion();
        return;
      }
      acciones[elemento.dataset.accion]?.(elemento);
    });

    // Recibe el id de la cita desde la URL (?cita=ID).
// Regla: antes de mostrar nada se verifican las condiciones de reprogramación (cita activa, futura y no reprogramada antes).
    async function iniciar() {
      contenedor.innerHTML = renderizarCargando('Cargando la cita…');
      let cita;
      let medicos;
      try {
        // Carga de la cita y de los médicos de su misma especialidad.
        cita = await obtenerCita(params.cita);
        medicos = (await listarMedicos()).filter((medico) => medico.especialidadId === cita.especialidadId);
      } catch (error) {
        if (!montado) return;
        if (error.estado === 404 || error.estado === 403 || !params.cita) {
          mostrarToast('Selecciona una cita desde «Mis citas» para reprogramarla.', 'info');
          navegar('inicio');
        } else {
          contenedor.innerHTML = renderizarErrorDeCarga(error);
        }
        return;
      }
      if (!montado) return;
      // Validación de las reglas de negocio; si alguna falla, se vuelve al detalle.
      const incumplida = validarReprogramacion(cita).find((regla) => !regla.cumple);
      if (incumplida) {
        mostrarToast(`No se puede reprogramar: ${incumplida.texto.toLowerCase()}.`, 'error');
        navegar('detalle-cita', { id: cita.id });
        return;
      }
      estado = { cita, medicos, medicoId: cita.medicoId, horarios: [], fecha: null, horarioId: null, error: '', cargandoHorarios: false };
      cargarHorarios();
    }

    iniciar();
    return () => {
      montado = false;
    };
  },
};
