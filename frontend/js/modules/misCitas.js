import * as storage from '../core/storage.js';
import { ESTADOS_CITA, esCitaActiva, listarCitas, puedeCancelarCita, puedeReprogramarCita } from '../core/dominio.js';
import { solicitarCancelacion } from '../core/detalleCita.js';
import { hoyISO, partesDeFecha } from '../core/fechas.js';
import { construirHash } from '../core/navigation.js';
import {
  escaparHtml,
  formatearMoneda,
  icono,
  insigniaEstado,
  renderizarAvatarMedico,
  renderizarEncabezado,
  renderizarVacio,
} from '../core/ui.js';

const ID_MODULO = 'mis-citas';

function renderizarAccionPagar(cita) {
  if (cita.estado !== ESTADOS_CITA.PENDIENTE_PAGO || !cita.pago) return '';
  return `<a class="boton boton--primario boton--pequeno" href="${construirHash('pagar-cita', { cita: cita.id })}">${icono('dinero')}Pagar ${formatearMoneda(cita.pago.monto)}</a>`;
}

function renderizarAccionReprogramar(cita) {
  if (!puedeReprogramarCita(cita)) {
    return `<button class="boton boton--secundario boton--pequeno" type="button" disabled>${icono('reprogramar')}Reprogramar cita</button>`;
  }
  return `<a class="boton boton--suave boton--pequeno" href="${construirHash('reprogramar-cita', { cita: cita.id })}">${icono('reprogramar')}Reprogramar cita</a>`;
}

function renderizarAccionCancelar(cita) {
  if (!puedeCancelarCita(cita)) {
    return `<button class="boton boton--secundario boton--pequeno" type="button" disabled>${icono('cancelar')}Cancelar cita</button>`;
  }
  return `<button class="boton boton--peligro-suave boton--pequeno" type="button" data-accion="cancelar-cita" data-cita="${escaparHtml(cita.id)}">${icono('cancelar')}Cancelar cita</button>`;
}

function renderizarFilaCita(cita, { conAcciones }) {
  const { dia, mes } = partesDeFecha(cita.fecha);
  return `
    <li class="cita-pendiente">
      <span class="cita-pendiente__fecha"><b>${dia}</b><small>${escaparHtml(mes)}</small></span>
      <span class="cita-pendiente__info">
        <strong>${escaparHtml(cita.hora)} · ${escaparHtml(cita.medico?.nombre ?? 'Médico no disponible')}</strong>
        <small>${escaparHtml(cita.id)} · ${escaparHtml(cita.consultorio)}</small>
      </span>
      ${insigniaEstado(cita.estado)}
      <span class="cita-pendiente__acciones">
        <a class="boton boton--secundario boton--pequeno" href="${construirHash('detalle-cita', { id: cita.id })}">${icono('documento')}Ver detalle</a>
        ${conAcciones ? `${renderizarAccionPagar(cita)}${renderizarAccionReprogramar(cita)}${renderizarAccionCancelar(cita)}` : ''}
      </span>
    </li>`;
}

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
  titulo: 'Detalle de cita',
  icono: 'documento',
  roles: ['paciente'],
  seccion: 'Citas',
  montar(contenedor, { rol, sesion, usuario }) {
    const pacienteId = sesion.usuarios[sesion.rol];

    contenedor.addEventListener('click', (evento) => {
      const boton = evento.target.closest('[data-accion="cancelar-cita"]');
      if (boton) solicitarCancelacion(boton.dataset.cita, { rol, usuario });
    });

    function renderizar() {
      const hoy = hoyISO();
      const propias = listarCitas((cita) => cita.pacienteId === pacienteId);
      const pendientes = propias.filter((cita) => esCitaActiva(cita) && cita.fecha >= hoy);
      const anteriores = propias.filter((cita) => !pendientes.includes(cita)).reverse();
      const grupos = pendientes.reduce((mapa, cita) => mapa.set(cita.medicoId, [...(mapa.get(cita.medicoId) ?? []), cita]), new Map());

      contenedor.innerHTML = `
        ${renderizarEncabezado({
    titulo: 'Detalle de cita',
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

    renderizar();
    return storage.suscribir(renderizar);
  },
};
