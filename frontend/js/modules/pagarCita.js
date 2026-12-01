import * as storage from '../core/storage.js';
import { ESTADOS_CITA, ESTADOS_PAGO, notificar, obtenerCitaDetallada } from '../core/dominio.js';
import { ahoraISO, formatearFechaLarga, formatearMomento } from '../core/fechas.js';
import { construirHash, navegar } from '../core/navigation.js';
import {
  escaparHtml,
  formatearMoneda,
  icono,
  mostrarToast,
  renderizarAviso,
  renderizarAvatarMedico,
  renderizarEncabezado,
  renderizarVacio,
} from '../core/ui.js';
import {
  CAMPOS_POR_METODO,
  METODOS_DE_PAGO,
  TERMINACION_DE_TARJETA_RECHAZADA,
  aplicarMascara,
  generarTransaccion,
  renderizarCampoPago,
  validarPago,
} from './reservarCita.js';

const ID_MODULO = 'pagar-cita';
const DEMORA_DE_CONFIRMACION_MS = 500;

function registrarPago({ citaId, metodoPago }) {
  return storage.ejecutarTransaccion(() => {
    const cita = obtenerCitaDetallada(citaId);
    if (cita?.estado !== ESTADOS_CITA.PENDIENTE_PAGO || !cita.pago) {
      throw new Error('Esta cita ya no tiene un pago pendiente.');
    }
    const etiquetaMetodo = METODOS_DE_PAGO.find((metodo) => metodo.id === metodoPago)?.etiqueta ?? null;
    const pagadoEn = ahoraISO();

    storage.actualizar('pagos', cita.pago.id, {
      estado: ESTADOS_PAGO.PAGADO,
      metodo: etiquetaMetodo,
      fechaPago: pagadoEn,
      transaccion: generarTransaccion(),
    });
    storage.actualizar('citas', cita.id, {
      estado: ESTADOS_CITA.CONFIRMADA,
      eventos: [
        ...cita.eventos,
        { fecha: pagadoEn, descripcion: `Pago confirmado con ${etiquetaMetodo}. Estado: Confirmada.`, actor: 'Caja virtual' },
      ],
    });

    const cuando = `${formatearFechaLarga(cita.fecha)} a las ${cita.hora}`;
    notificar({
      destinatarioRol: 'paciente',
      destinatarioId: cita.pacienteId,
      citaId: cita.id,
      titulo: 'Pago aprobado · Cita confirmada',
      mensaje: `Tu pago fue aprobado y tu cita con ${cita.medico?.nombre ?? 'el médico'} el ${cuando} quedó confirmada.`,
    });
    notificar({
      destinatarioRol: 'administrador',
      citaId: cita.id,
      titulo: 'Pago recibido',
      mensaje: `${cita.id} · ${cita.paciente?.nombre ?? ''} pagó su cita. Estado: Confirmada.`,
    });
  });
}

function renderizarFormulario(cita, estado) {
  return `
    <section class="panel">
      <header class="panel__cabecera"><h2 class="panel__titulo">Método de pago</h2></header>
      <div class="metodos-pago" role="radiogroup" aria-label="Método de pago">
        ${METODOS_DE_PAGO.map((metodo) => `
          <label class="metodo-pago${metodo.id === estado.metodoPago ? ' metodo-pago--activo' : ''}">
            <input type="radio" name="metodoPago" value="${metodo.id}" data-campo="metodoPago"${metodo.id === estado.metodoPago ? ' checked' : ''}>
            <span class="metodo-pago__radio"></span>
            <span class="metodo-pago__etiqueta">${escaparHtml(metodo.etiqueta)}</span>
            ${metodo.marcas.map((marca) => `<span class="metodo-pago__marca">${marca}</span>`).join('')}
          </label>`).join('')}
      </div>
      <div class="pago-formulario">
        ${CAMPOS_POR_METODO[estado.metodoPago].map((definicion) => renderizarCampoPago(definicion, estado)).join('')}
      </div>
      <p class="pago-seguro">${icono('candado')}Pago protegido. Solo guardamos el identificador de la transacción.</p>
      ${estado.error ? renderizarAviso({ tipo: 'peligro', mensaje: estado.error }) : ''}
      <div class="acciones-paso">
        <a class="boton boton--secundario" href="${construirHash('mis-citas')}">${icono('flechaIzquierda')}Volver</a>
        <button class="boton boton--primario" type="button" data-accion="pagar"${estado.procesando ? ' disabled' : ''}>
          ${estado.procesando ? '<span class="giro" aria-hidden="true"></span>Procesando…' : `${icono('candado')}Pagar ${formatearMoneda(cita.pago.monto)}`}
        </button>
      </div>
    </section>`;
}

function renderizarResumen(cita) {
  return `
    <section class="panel">
      <header class="panel__cabecera"><h2 class="panel__titulo">Resumen de la cita</h2></header>
      <div class="resumen__medico">
        ${renderizarAvatarMedico(cita.medico, 'tarjeta')}
        <div><strong>${escaparHtml(cita.medico?.nombre ?? '')}</strong><small>${escaparHtml(cita.medico?.especialidad?.nombre ?? '')}</small></div>
      </div>
      <dl class="lista-datos lista-datos--apilada">
        <div><dt>Cita</dt><dd>${escaparHtml(cita.id)}</dd></div>
        <div><dt>Fecha</dt><dd>${escaparHtml(formatearFechaLarga(cita.fecha))}, ${escaparHtml(cita.hora)}</dd></div>
        <div><dt>Lugar</dt><dd>${escaparHtml(cita.consultorio)}</dd></div>
        <div><dt>Monto</dt><dd class="lista-datos__monto">${formatearMoneda(cita.pago.monto)}</dd></div>
      </dl>
      ${renderizarAviso({ tipo: 'alerta', titulo: 'Pago pendiente', mensaje: `Paga antes del ${formatearMomento(cita.pago.fechaLimite)} para confirmar la cita; de lo contrario, el horario será liberado.` })}
    </section>`;
}

function renderizarNoDisponible(mensaje) {
  return `
    ${renderizarEncabezado({ titulo: 'Pagar cita', migas: [{ texto: 'Detalle de cita', href: construirHash('mis-citas') }] })}
    <section class="panel">
      ${renderizarVacio({
    iconoVacio: 'candado',
    titulo: 'No hay pago pendiente',
    mensaje,
    accion: `<a class="boton boton--secundario" href="${construirHash('mis-citas')}">${icono('flechaIzquierda')}Volver a mis citas</a>`,
  })}
    </section>`;
}

export default {
  id: ID_MODULO,
  titulo: 'Pagar cita',
  icono: 'dinero',
  roles: ['paciente'],
  menu: false,
  montar(contenedor, { params, sesion }) {
    const pacienteId = sesion.usuarios[sesion.rol];
    const estado = { metodoPago: 'tarjeta', pago: {}, erroresPago: {}, error: '', procesando: false };
    let montado = true;

    function obtenerCitaPagable() {
      const cita = params.cita ? obtenerCitaDetallada(params.cita) : null;
      if (!cita || cita.pacienteId !== pacienteId) return { mensaje: 'No encontramos esa cita en tu cuenta.' };
      if (cita.estado !== ESTADOS_CITA.PENDIENTE_PAGO || !cita.pago) return { mensaje: `La cita ${cita.id} no tiene un pago pendiente.` };
      return { cita };
    }

    function renderizar() {
      const { cita, mensaje } = obtenerCitaPagable();
      if (!cita) {
        contenedor.innerHTML = renderizarNoDisponible(mensaje);
        return;
      }
      contenedor.innerHTML = `
        ${renderizarEncabezado({
    titulo: `Pagar cita ${cita.id}`,
    descripcion: 'Elige un método de pago para confirmar tu cita.',
    migas: [{ texto: 'Detalle de cita', href: construirHash('mis-citas') }],
  })}
        <div class="detalle-cita">
          <div class="detalle-cita__principal">${renderizarFormulario(cita, estado)}</div>
          <aside class="detalle-cita__lateral">${renderizarResumen(cita)}</aside>
        </div>`;
    }

    function pagar() {
      const { cita } = obtenerCitaPagable();
      if (!cita || estado.procesando) return;
      estado.erroresPago = validarPago(estado);
      const [primerCampo] = Object.keys(estado.erroresPago);
      const numero = (estado.pago.numero ?? '').replace(/\s/g, '');
      estado.error = !primerCampo && estado.metodoPago === 'tarjeta' && numero.endsWith(TERMINACION_DE_TARJETA_RECHAZADA)
        ? 'El pago fue rechazado por el emisor. Prueba con otro medio de pago.'
        : '';
      if (primerCampo || estado.error) {
        renderizar();
        contenedor.querySelector(`#pago-${primerCampo}`)?.focus();
        return;
      }
      estado.procesando = true;
      renderizar();
      setTimeout(() => {
        if (!montado) return;
        try {
          registrarPago({ citaId: cita.id, metodoPago: estado.metodoPago });
          mostrarToast(`Pago aprobado. Cita ${cita.id} confirmada.`);
          navegar('mis-citas');
        } catch (error) {
          estado.procesando = false;
          estado.error = error.message;
          renderizar();
          mostrarToast(error.message, 'error');
        }
      }, DEMORA_DE_CONFIRMACION_MS);
    }

    contenedor.addEventListener('click', (evento) => {
      const boton = evento.target.closest('[data-accion="pagar"]');
      if (boton && !boton.disabled) pagar();
    });
    contenedor.addEventListener('change', (evento) => {
      if (evento.target.dataset.campo !== 'metodoPago') return;
      Object.assign(estado, { metodoPago: evento.target.value, pago: {}, erroresPago: {}, error: '' });
      renderizar();
      contenedor.querySelector('.pago-formulario .entrada')?.focus();
    });
    contenedor.addEventListener('input', (evento) => {
      const campo = evento.target.dataset.campo;
      if (!campo?.startsWith('pago-')) return;
      const valor = aplicarMascara(campo, evento.target.value);
      evento.target.value = valor;
      estado.pago[campo.replace('pago-', '')] = valor;
    });

    renderizar();
    const cancelarSuscripcion = storage.suscribir(({ origen } = {}) => {
      if (origen === 'local' || estado.procesando) return;
      renderizar();
    });
    return () => {
      montado = false;
      cancelarSuscripcion?.();
    };
  },
};
