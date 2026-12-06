// Módulo «Detalles de citas existentes» (administrador).
// Lista a los médicos con sus citas pendientes y permite abrir el detalle de cada una.

import { codigoCita, esCitaFutura } from '../core/dominio.js';
import { hoyISO, partesDeFecha } from '../core/fechas.js';
import { construirHash } from '../core/navigation.js';
import { listarCitas, listarMedicos } from '../core/servicios.js';
import {
  escaparHtml,
  icono,
  insigniaEstado,
  renderizarAvatarMedico,
  renderizarCargando,
  renderizarEncabezado,
  renderizarErrorDeCarga,
  renderizarVacio,
} from '../core/ui.js';

const ID_MODULO = 'citas-existentes';

// Agrupa las citas activas desde hoy por el id de su médico.
function agruparCitasPorMedico(citas) {
  const hoy = hoyISO();
  return citas
    .filter((cita) => cita.fecha >= hoy)
    .reduce((grupos, cita) => grupos.set(cita.medicoId, [...(grupos.get(cita.medicoId) ?? []), cita]), new Map());
}

// Dibuja el botón «Reasignar médico» de una cita.
function renderizarAccionReasignar(cita) {
  if (!esCitaFutura(cita)) {
    return `<button class="boton boton--secundario boton--pequeno" type="button" disabled>${icono('reasignar')}Reasignar médico</button>`;
  }
  return `<a class="boton boton--suave boton--pequeno" href="${construirHash('reasignar-medico', { cita: cita.id })}">${icono('reasignar')}Reasignar médico</a>`;
}

// Dibuja una cita pendiente de un médico.
function renderizarFilaCita(cita) {
  const { dia, mes } = partesDeFecha(cita.fecha);
  return `
    <li class="cita-pendiente">
      <span class="cita-pendiente__fecha"><b>${dia}</b><small>${escaparHtml(mes)}</small></span>
      <span class="cita-pendiente__info">
        <strong>${escaparHtml(cita.hora)} · ${escaparHtml(cita.paciente?.nombre ?? '')}</strong>
        <small>${escaparHtml(codigoCita(cita.id))} · ${escaparHtml(cita.consultorio)}</small>
      </span>
      ${insigniaEstado(cita.estado)}
      <span class="cita-pendiente__acciones">
        <a class="boton boton--secundario boton--pequeno" href="${construirHash('detalle-cita', { id: cita.id })}">${icono('documento')}Ver detalle</a>
        ${renderizarAccionReasignar(cita)}
      </span>
    </li>`;
}

// Dibuja un médico con sus citas pendientes.
function renderizarMedico(medico, citas) {
  return `
    <section class="panel medico-citas" aria-label="Citas pendientes de ${escaparHtml(medico.nombre)}">
      <header class="medico-citas__cabecera">
        ${renderizarAvatarMedico(medico, 'tarjeta')}
        <div class="medico-citas__datos">
          <h2 class="panel__titulo">${escaparHtml(medico.nombre)}</h2>
          <p>${escaparHtml(medico.especialidad?.nombre ?? '')} · ${escaparHtml(medico.consultorio)}</p>
        </div>
        <span class="insignia insignia--${citas.length ? 'info' : 'neutro'}">${citas.length} ${citas.length === 1 ? 'cita pendiente' : 'citas pendientes'}</span>
      </header>
      ${citas.length
    ? `<ul class="medico-citas__lista">${citas.map(renderizarFilaCita).join('')}</ul>`
    : '<p class="medico-citas__vacio">Sin citas pendientes.</p>'}
    </section>`;
}

export default {
  id: ID_MODULO,
  titulo: 'Detalles de citas existentes',
  icono: 'calendario',
  roles: ['administrador'],
  seccion: 'Gestión',
  montar(contenedor) {
    let montado = true;

    // Dibuja cada médico con sus citas pendientes.
    function renderizar(medicos, citas) {
      const grupos = agruparCitasPorMedico(citas);
      contenedor.innerHTML = `
        ${renderizarEncabezado({
    titulo: 'Detalles de citas existentes',
    descripcion: 'Consulta los médicos y las citas que cada uno tiene pendientes. Si un médico no puede atender en un horario, usa «Reasignar médico».',
  })}
        <div class="citas-existentes">
          ${medicos.length
    ? medicos.map((medico) => renderizarMedico(medico, grupos.get(medico.id) ?? [])).join('')
    : `<section class="panel">${renderizarVacio({ iconoVacio: 'estetoscopio', titulo: 'No hay médicos registrados' })}</section>`}
        </div>`;
    }

    contenedor.innerHTML = renderizarCargando('Cargando médicos y citas…');
    Promise.all([listarMedicos({ incluirInactivos: true }), listarCitas({ activas: true })])
      .then(([medicos, citas]) => {
        if (montado) renderizar(medicos, citas);
      })
      .catch((error) => {
        if (montado) contenedor.innerHTML = renderizarErrorDeCarga(error);
      });

    return () => {
      montado = false;
    };
  },
};
