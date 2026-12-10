// Módulo «Mis citas» (paciente).
// Lista las citas del paciente por estado y lleva al detalle de cada una.

import { codigoCita, esCitaActiva, puedeCancelarCita, puedeReprogramarCita, tienePagoPendiente } from '../core/dominio.js';
import { solicitarCancelacion } from '../core/detalleCita.js';
import { hoyISO, partesDeFecha } from '../core/fechas.js';
import { construirHash } from '../core/navigation.js';
import { listarCitas } from '../core/servicios.js';
import {
  escaparHtml,
  formatearMoneda,
  icono,
  insigniaEstado,
  renderizarAvatarMedico,
  renderizarCargando,
  renderizarEncabezado,
  renderizarErrorDeCarga,
  renderizarVacio,
} from '../core/ui.js';

const ID_MODULO = 'mis-citas';

// Dibuja el botón de pagar una cita pendiente.
function renderizarAccionPagar(cita) {
  if (!tienePagoPendiente(cita)) return '';
  return `<a class="boton boton--primario boton--pequeno" href="${construirHash('pagar-cita', { cita: cita.id })}">${icono('dinero')}Pagar ${formatearMoneda(cita.pago.monto)}</a>`;
}

// Dibuja el botón de reprogramar (activo o no).
function renderizarAccionReprogramar(cita) {
  if (!puedeReprogramarCita(cita)) {
    return `<button class="boton boton--secundario boton--pequeno" type="button" disabled>${icono('reprogramar')}Reprogramar cita</button>`;
  }
  return `<a class="boton boton--suave boton--pequeno" href="${construirHash('reprogramar-cita', { cita: cita.id })}">${icono('reprogramar')}Reprogramar cita</a>`;
}

// Dibuja el botón de cancelar (activo o no).
function renderizarAccionCancelar(cita) {
  if (!puedeCancelarCita(cita)) {
    return `<button class="boton boton--secundario boton--pequeno" type="button" disabled>${icono('cancelar')}Cancelar cita</button>`;
  }
  return `<button class="boton boton--peligro-suave boton--pequeno" type="button" data-accion="cancelar-cita" data-cita="${escaparHtml(cita.id)}">${icono('cancelar')}Cancelar cita</button>`;
}

// Dibuja una cita del paciente con sus acciones.
function renderizarFilaCita(cita, { conAcciones }) {
  const { dia, mes } = partesDeFecha(cita.fecha);
  return `
    <li class="cita-pendiente">
      <span class="cita-pendiente__fecha"><b>${dia}</b><small>${escaparHtml(mes)}</small></span>
      <span class="cita-pendiente__info">
        <strong>${escaparHtml(cita.hora)} · ${escaparHtml(cita.medico?.nombre ?? 'Médico no disponible')}</strong>
        <small>${escaparHtml(codigoCita(cita.id))} · ${escaparHtml(cita.consultorio)}</small>
      </span>
      ${insigniaEstado(cita.estado)}
      <span class="cita-pendiente__acciones">
        <a class="boton boton--secundario boton--pequeno" href="${construirHash('detalle-cita', { id: cita.id })}">${icono('documento')}Ver detalle</a>
        ${conAcciones ? `${renderizarAccionPagar(cita)}${renderizarAccionReprogramar(cita)}${renderizarAccionCancelar(cita)}` : ''}
      </span>
    </li>`;
}

// Dibuja las citas pendientes con un mismo médico.
function renderizarGrupoMedico(medico, citas) {
  return `
    <section class="panel medico-citas" aria-label="Citas con ${escaparHtml(medico?.nombre ?? '')}">
      <header class="medico-citas__cabecera">
        ${renderizarAvatarMedico(medico, 'tarjeta')}
        <div class="medico-citas__datos">
          <h2 class="panel__titulo">${escaparHtml(medico?.nombre ?? 'Médico no disponible')}</h2>
          <p>${escaparHtml(medico?.especialidad?.nombre ?? '')} · ${escaparHtml(medico?.consultorio ?? '')}</p>
        </div>
        <span class="insignia insignia--info">${citas.length} ${citas.length === 1 ? 'cita pendiente' : 'citas pendientes'}</span>
      </header>
      <ul class="medico-citas__lista">${citas.map((cita) => renderizarFilaCita(cita, { conAcciones: true })).join('')}</ul>
    </section>`;
}

// Dibuja las citas anteriores y canceladas.
function renderizarHistorial(citas) {
  if (!citas.length) return '';
  return `
    <section class="panel medico-citas" aria-label="Citas anteriores">
      <header class="medico-citas__cabecera">
        <div class="medico-citas__datos"><h2 class="panel__titulo">Citas anteriores y canceladas</h2></div>
      </header>
      <ul class="medico-citas__lista">${citas.map((cita) => renderizarFilaCita(cita, { conAcciones: false })).join('')}</ul>
    </section>`;
}

export default {
  id: ID_MODULO,
  titulo: 'Mis citas',
  icono: 'documento',
  roles: ['paciente'],
  seccion: 'Citas',
  montar(contenedor) {
    let montado = true;

    contenedor.addEventListener('click', async (evento) => {
      const boton = evento.target.closest('[data-accion="cancelar-cita"]');
      if (boton && await solicitarCancelacion(boton.dataset.cita) && montado) cargar();
    });

    // Dibuja las citas pendientes agrupadas por médico y el historial.
    function renderizar(propias) {
      const hoy = hoyISO();
      const pendientes = propias.filter((cita) => esCitaActiva(cita) && cita.fecha >= hoy);
      const anteriores = propias.filter((cita) => !pendientes.includes(cita)).reverse();
      const grupos = pendientes.reduce((mapa, cita) => mapa.set(cita.medicoId, [...(mapa.get(cita.medicoId) ?? []), cita]), new Map());

      contenedor.innerHTML = `
        ${renderizarEncabezado({
    titulo: 'Mis citas',
    descripcion: 'Consulta tus citas pendientes con cada médico. Desde aquí puedes ver el detalle, reprogramar o cancelar una cita.',
  })}
        <div class="citas-existentes">
          ${grupos.size
    ? [...grupos.values()].map((citas) => renderizarGrupoMedico(citas[0].medico, citas)).join('')
    : `<section class="panel">${renderizarVacio({
      iconoVacio: 'calendario',
      titulo: 'No tienes citas pendientes',
      accion: `<a class="boton boton--primario" href="${construirHash('reservar-cita')}">${icono('calendario')}Reservar cita</a>`,
    })}</section>`}
          ${renderizarHistorial(anteriores)}
        </div>`;
    }

    // Descarga las citas del paciente desde el servidor.
    async function cargar() {
      contenedor.innerHTML = renderizarCargando('Cargando tus citas…');
      try {
        const propias = await listarCitas();
        if (montado) renderizar(propias);
      } catch (error) {
        if (montado) contenedor.innerHTML = renderizarErrorDeCarga(error);
      }
    }

    cargar();
    return () => {
      montado = false;
    };
  },
};
    };
  },
};
