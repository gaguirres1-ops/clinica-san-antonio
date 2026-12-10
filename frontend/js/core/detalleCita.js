// Vista compartida «Detalle de cita» (#/detalle-cita?id=...).
// Muestra la información de una cita según el rol (paciente, médico o administrador) y ofrece las acciones
// permitidas: pagar, reprogramar, cancelar, diagnosticar o reasignar médico.

import {
  ESTADOS_CITA,
  ESTADOS_PAGO,
  codigoCita,
  corresponderReembolso,
  esCitaActiva,
  esCitaFutura,
  puedeCancelarCita,
  puedeRegistrarDiagnostico,
  puedeReprogramarCita,
  tienePagoPendiente,
} from './dominio.js';
import { desdeISO, formatearFecha, formatearFechaLarga, formatearMomento } from './fechas.js';
import { construirHash, puedeAcceder } from './navigation.js';
import { renderizarReceta } from './receta.js';
import { puedePagarCita } from './dominio.js';
import { cancelarCita, listarHistorialDePaciente, obtenerCita } from './servicios.js';
import {
  escaparHtml,
  formatearMoneda,
  icono,
  confirmarAccion,
  insigniaEstado,
  mostrarToast,
  renderizarAviso,
  renderizarCodigoCie10,
  renderizarAvatarMedico,
  renderizarCargando,
  renderizarEncabezado,
  renderizarErrorDeCarga,
  renderizarVacio,
} from './ui.js';

const ACCIONES_DISPONIBLES = [
  {
    ruta: 'reprogramar-cita', texto: 'Reprogramar cita', iconoAccion: 'reprogramar', variante: 'secundario',
    aplica: puedeReprogramarCita,
    regla: 'Reprogramación: solo una vez. La nueva fecha debe ser posterior a la fecha actual de la cita.',
  },
  {
    ruta: 'reasignar-medico', texto: 'Reasignar médico', iconoAccion: 'reasignar', variante: 'secundario',
    aplica: (cita) => esCitaActiva(cita) && esCitaFutura(cita),
  },
  {
    ruta: 'diagnostico', texto: 'Diagnóstico', iconoAccion: 'diagnostico', variante: 'primario',
    aplica: puedeRegistrarDiagnostico,
  },
  {
    accion: 'cancelar-cita', roles: ['paciente', 'administrador'], texto: 'Cancelar cita', iconoAccion: 'cancelar', variante: 'peligro-suave',
    aplica: puedeCancelarCita,
    regla: 'Cancelación: disponible antes de la atención. El reembolso depende del pago y de las 24 horas previas.',
  },
  {
    ruta: 'pagar-cita',
    roles: ['paciente'],
    texto: 'Realizar pago',
    iconoAccion: 'dinero',
    variante: 'primario',
    aplica: puedePagarCita,
  },
];

// Dibuja una fila de la ficha con ícono, etiqueta y valor.
function renderizarFila(iconoFila, etiqueta, valor) {
  return `
    <div class="ficha__fila">
      ${icono(iconoFila)}
      <span class="ficha__etiqueta">${escaparHtml(etiqueta)}</span>
      <span class="ficha__valor">${valor}</span>
    </div>`;
}

// Dibuja el resumen del pago de la cita.
function renderizarPago(pago) {
  if (!pago) return renderizarVacio({ iconoVacio: 'dinero', titulo: 'Sin registro de pago' });
  const fechaReferencia = pago.fechaPago
    ? `Pagado el ${formatearMomento(pago.fechaPago)}`
    : `Fecha límite: ${formatearMomento(pago.fechaLimite)}`;
  return `
    <dl class="lista-datos">
      <div><dt>Monto</dt><dd class="lista-datos__monto">${formatearMoneda(pago.monto)}</dd></div>
      <div><dt>Estado</dt><dd>${insigniaEstado(pago.estado)}</dd></div>
      <div><dt>Método</dt><dd>${escaparHtml(pago.metodo ?? 'Por definir')}</dd></div>
      <div><dt>Referencia</dt><dd>${escaparHtml(fechaReferencia)}</dd></div>
    </dl>`;
}

// Dibuja los tratamientos e indicaciones del diagnóstico.
function renderizarTratamientos(diagnostico) {
  if (!diagnostico.tratamientos?.length) {
    return `
        <div><dt>Tratamiento</dt><dd>${escaparHtml(diagnostico.tratamiento)}</dd></div>
        <div><dt>Indicaciones</dt><dd>${escaparHtml(diagnostico.indicaciones)}</dd></div>`;
  }
  return `
        <div><dt>Tratamiento</dt><dd>
          <ul class="lista-tratamientos">
            <li class="lista-tratamientos__cabecera"><span>Tratamiento</span><span>Indicaciones</span></li>
            ${diagnostico.tratamientos.map((fila) => `<li><b>${escaparHtml(fila.tratamiento)}</b><span>${escaparHtml(fila.indicaciones || '—')}</span></li>`).join('')}
          </ul>
        </dd></div>`;
}

// Dibuja el diagnóstico registrado de la cita.
function renderizarDiagnostico(diagnostico) {
  if (!diagnostico) return '';
  return `
    <section class="panel">
      <header class="panel__cabecera"><h2 class="panel__titulo">Diagnóstico registrado</h2></header>
      <dl class="lista-datos lista-datos--apilada">
        <div><dt>Diagnóstico</dt><dd>${escaparHtml(diagnostico.diagnostico)} ${renderizarCodigoCie10(diagnostico.codigoCie10)}</dd></div>
        ${renderizarTratamientos(diagnostico)}
        <div><dt>Observaciones</dt><dd>${escaparHtml(diagnostico.observaciones)}</dd></div>
      </dl>
    </section>`;
}

// Dibuja el historial de eventos de la cita.
function renderizarLineaDeTiempo(eventos) {
  const ordenados = [...eventos].sort((a, b) => b.fecha.localeCompare(a.fecha));
  return `
    <ol class="linea-tiempo">
      ${ordenados.map((evento) => `
        <li class="linea-tiempo__evento">
          <time datetime="${escaparHtml(evento.fecha)}">${escaparHtml(formatearMomento(evento.fecha))}</time>
          <p>${escaparHtml(evento.descripcion)}</p>
          <small>${escaparHtml(evento.actor)}</small>
        </li>`).join('')}
    </ol>`;
}

// Dibuja un botón de acción habilitado o deshabilitado según la cita.
function renderizarAccion(cita, accion) {
  const contenido = `${icono(accion.iconoAccion)}${escaparHtml(accion.texto)}`;
  let boton = `<button class="boton boton--${accion.variante} boton--bloque" type="button" disabled>${contenido}</button>`;
  if (accion.aplica(cita)) {
    boton = accion.accion
      ? `<button class="boton boton--${accion.variante} boton--bloque" type="button" data-accion="${accion.accion}">${contenido}</button>`
      : `<a class="boton boton--${accion.variante} boton--bloque" href="${construirHash(accion.ruta, { cita: cita.id })}">${contenido}</a>`;
  }
  return `${boton}${accion.regla ? `<p class="acciones-detalle__regla">${escaparHtml(accion.regla)}</p>` : ''}`;
}

// Dibuja el panel de acciones permitidas para el rol.
function renderizarAcciones(cita, rol) {
  const acciones = ACCIONES_DISPONIBLES.filter((accion) => (accion.roles ? accion.roles.includes(rol) : puedeAcceder(accion.ruta, rol)) && (accion.regla || accion.aplica(cita)));
  const seguimiento = rol === 'medico' && cita.estado === ESTADOS_CITA.ATENDIDA && cita.diagnostico;
  if (!acciones.length && !seguimiento) return '';
  return `
    <section class="panel">
      <header class="panel__cabecera"><h2 class="panel__titulo">Acciones</h2></header>
      <div class="acciones-detalle">
        ${acciones.map((accion) => renderizarAccion(cita, accion)).join('')}
        ${seguimiento ? `<a class="boton boton--primario boton--bloque" href="${construirHash('diagnostico', { cita: cita.id })}">Diagnóstico y receta</a>` : ''}
      </div>
    </section>`;
}

// Calcula la edad en años a partir de la fecha de nacimiento.
function calcularEdad(fechaNacimiento) {
  const nacimiento = desdeISO(fechaNacimiento);
  const hoy = new Date();
  const cumplioAnio = hoy.getMonth() > nacimiento.getMonth()
    || (hoy.getMonth() === nacimiento.getMonth() && hoy.getDate() >= nacimiento.getDate());
  return hoy.getFullYear() - nacimiento.getFullYear() - (cumplioAnio ? 0 : 1);
}

// Dibuja los datos del paciente y su historial previo (vista del médico).
function renderizarInformacionDelPaciente(cita, historialPrevio) {
  const { paciente } = cita;
  if (!paciente) return '';
  const historial = historialPrevio.filter((registro) => registro.citaId !== cita.id).slice(0, 5);
  return `
    <section class="panel">
      <header class="panel__cabecera"><h2 class="panel__titulo">Información del paciente</h2></header>
      <dl class="lista-datos lista-datos--apilada">
        <div><dt>Paciente</dt><dd>${escaparHtml(paciente.nombre)}</dd></div>
        <div><dt>Edad y sexo</dt><dd>${calcularEdad(paciente.fechaNacimiento)} años · ${paciente.sexo === 'F' ? 'Femenino' : 'Masculino'}</dd></div>
        <div><dt>Teléfono</dt><dd>${escaparHtml(paciente.telefono)}</dd></div>
        <div><dt>Seguro</dt><dd>${escaparHtml(paciente.seguro)}</dd></div>
        <div><dt>Alergias</dt><dd>${escaparHtml(paciente.alergias)}</dd></div>
      </dl>
      <h3 class="subtitulo subtitulo--separado">Historial clínico previo</h3>
      ${historial.length ? `
        <ul class="diagnostico__historial">
          ${historial.map((registro) => `
            <li>
              <time datetime="${escaparHtml(registro.fecha)}">${escaparHtml(formatearFecha(registro.fecha))}</time>
              <strong>${escaparHtml(registro.diagnostico)} ${renderizarCodigoCie10(registro.codigoCie10)}</strong>
            </li>`).join('')}
        </ul>` : '<p class="diagnostico__sin-historial">Sin diagnósticos previos registrados.</p>'}
    </section>`;
}

// Explica si cancelar ahora genera reembolso.
function renderizarAvisoDeReembolso(cita) {
  const hayPago = cita.pago?.estado === ESTADOS_PAGO.PAGADO;
  const corresponde = hayPago && corresponderReembolso(cita);
  if (!hayPago) {
    return renderizarAviso({ tipo: 'info', titulo: 'Sin pago registrado', mensaje: 'La cita se cancelará y el horario quedará libre. No se genera solicitud de reembolso.' });
  }
  return corresponde
    ? renderizarAviso({ tipo: 'exito', titulo: 'Reembolso aplicable', mensaje: 'Faltan más de 24 horas. Se generará una solicitud de reembolso en estado Pendiente.' })
    : renderizarAviso({ tipo: 'peligro', titulo: 'Pago no reembolsable', mensaje: 'Puedes cancelar la cita, pero al faltar 24 horas o menos el pago realizado no se reembolsa.' });
}

// Avisa que la cita está cancelada y qué pasó con el pago.
function renderizarAvisoDeCancelacion(cita) {
  if (cita.estado !== ESTADOS_CITA.CANCELADA) return '';
  const estadosDePago = {
    [ESTADOS_PAGO.REEMBOLSO_PENDIENTE]: ' Se creó una solicitud de reembolso en estado Pendiente.',
    [ESTADOS_PAGO.REEMBOLSADO]: ' El reembolso del pago fue procesado.',
    [ESTADOS_PAGO.PAGADO]: ' El pago no es reembolsable por haberse cancelado con 24 horas o menos de anticipación.',
  };
  return renderizarAviso({ tipo: 'peligro', titulo: 'Cita cancelada', mensaje: `El horario fue liberado.${estadosDePago[cita.pago?.estado] ?? ''}` });
}

// Pide confirmación y cancela la cita en el servidor; devuelve true si se canceló.
export async function solicitarCancelacion(citaId) {
  let cita;
  try {
    cita = await obtenerCita(citaId);
  } catch (error) {
    mostrarToast(error.message, 'error');
    return false;
  }
  if (!puedeCancelarCita(cita)) {
    mostrarToast('La cita ya no puede cancelarse.', 'error');
    return false;
  }
  const confirmado = await confirmarAccion({
    titulo: 'Cancelar cita',
    mensaje: '¿Confirmas que deseas cancelar esta cita? El estado cambiará a Cancelada y el horario será liberado.',
    detalle: `
      <dl class="lista-datos lista-datos--apilada">
        <div><dt>Médico</dt><dd>${escaparHtml(cita.medico?.nombre ?? '')}</dd></div>
        <div><dt>Fecha</dt><dd>${escaparHtml(formatearFechaLarga(cita.fecha))}, ${escaparHtml(cita.hora)}</dd></div>
        <div><dt>Lugar</dt><dd>${escaparHtml(cita.consultorio)}</dd></div>
      </dl>
      ${renderizarAvisoDeReembolso(cita)}`,
    textoConfirmar: 'Sí, cancelar cita',
    textoCancelar: 'Volver',
    peligro: true,
  });
  if (!confirmado) return false;
  try {
    await cancelarCita(citaId);
    mostrarToast('Cita cancelada. El horario fue liberado.');
    return true;
  } catch (error) {
    mostrarToast(error.message, 'error');
    return false;
  }
}

// Dibuja la ficha con médico, fecha, hora, lugar, paciente y motivo.
function renderizarFicha(cita) {
  return `
        <section class="ficha">
          <header class="ficha__cabecera">
            <div>
              <span>Código de cita</span>
              <b>${escaparHtml(codigoCita(cita.id))}</b>
            </div>
            ${insigniaEstado(cita.estado)}
          </header>
          <div class="ficha__medico">
            ${renderizarAvatarMedico(cita.medico, 'grande')}
            <div>
              <p class="ficha__especialidad">${escaparHtml(cita.medico?.especialidad?.nombre ?? '')}</p>
              <h2>${escaparHtml(cita.medico?.nombre ?? 'Médico no disponible')}</h2>
              <p class="ficha__cmp">CMP ${escaparHtml(cita.medico?.cmp ?? '—')}</p>
            </div>
          </div>
          ${renderizarFila('calendario', 'Fecha', escaparHtml(formatearFechaLarga(cita.fecha)))}
          ${renderizarFila('reloj', 'Hora', escaparHtml(cita.hora))}
          ${renderizarFila('ubicacion', 'Lugar', escaparHtml(cita.consultorio))}
          ${renderizarFila('usuario', 'Paciente', `${escaparHtml(cita.paciente?.nombre ?? '')} <small>DNI ${escaparHtml(cita.paciente?.dni ?? '')}</small>`)}
          ${renderizarFila('documento', 'Motivo', escaparHtml(cita.motivo || 'Sin motivo registrado'))}
        </section>`;
}

// Arma la vista simplificada del detalle para el paciente.

function renderizarDetallePaciente(cita) {
  const pendiente = tienePagoPendiente(cita);
  const habilitado = puedePagarCita(cita);

  const avisoPago = pendiente
    ? renderizarAviso({
        tipo: habilitado ? 'alerta' : 'peligro',
        titulo: habilitado
          ? 'Pago pendiente'
          : 'Pago no disponible',
        mensaje: habilitado
          ? `Completa el pago antes del ${
              formatearMomento(cita.pago.fechaLimite)
            } para confirmar tu cita.`
          : 'La cita ya no cumple las condiciones para realizar el pago.',
      })
    : '';

  return `
    ${renderizarEncabezado({
      titulo: `Cita ${codigoCita(cita.id)}`,
      descripcion: `Registrada el ${
        formatearMomento(cita.creadaEn)
      }`,
      migas: [{
        texto: 'Detalle de cita',
        href: construirHash('mis-citas')
      }],
    })}

    <div class="detalle-cita">

      <div class="detalle-cita__principal">
        ${renderizarFicha(cita)}
        ${renderizarAvisoDeCancelacion(cita)}
        ${avisoPago}

        ${cita.diagnostico
          ? renderizarDiagnostico({
              ...cita.diagnostico,
              observaciones: '—'
            })
          : ''}

        ${renderizarReceta(cita.receta)}
      </div>

      <aside class="detalle-cita__lateral">

        ${renderizarAcciones(cita, 'paciente')}

        <section class="panel">
          <header class="panel__cabecera">
            <h2 class="panel__titulo">Pago</h2>
          </header>
          ${renderizarPago(cita.pago)}
        </section>

        <section class="panel">
          <header class="panel__cabecera">
            <h2 class="panel__titulo">
              Historial de la cita
            </h2>
          </header>
          ${renderizarLineaDeTiempo(cita.eventos ?? [])}
        </section>

      </aside>

    </div>`;
}


// Arma la vista completa del detalle para médico y administrador.
function renderizarDetalle(cita, rol, historialPrevio) {
  if (rol === 'paciente') return renderizarDetallePaciente(cita);
  const avisoPago = tienePagoPendiente(cita)
    ? renderizarAviso({ tipo: 'alerta', titulo: 'Pago pendiente', mensaje: `Completa el pago antes del ${formatearMomento(cita.pago.fechaLimite)} para confirmar la cita; de lo contrario, el horario será liberado.` })
    : '';

  return `
    ${renderizarEncabezado({ titulo: `Cita ${codigoCita(cita.id)}`, descripcion: `Registrada el ${formatearMomento(cita.creadaEn)}` })}
    <div class="detalle-cita">
      <div class="detalle-cita__principal">
        <section class="ficha">
          <header class="ficha__cabecera">
            <div>
              <span>Código de cita</span>
              <b>${escaparHtml(codigoCita(cita.id))}</b>
            </div>
            ${insigniaEstado(cita.estado)}
          </header>
          <div class="ficha__medico">
            ${renderizarAvatarMedico(cita.medico, 'grande')}
            <div>
              <p class="ficha__especialidad">${escaparHtml(cita.medico?.especialidad?.nombre ?? '')}</p>
              <h2>${escaparHtml(cita.medico?.nombre ?? 'Médico no disponible')}</h2>
              <p class="ficha__cmp">CMP ${escaparHtml(cita.medico?.cmp ?? '—')}</p>
            </div>
          </div>
          ${renderizarFila('calendario', 'Fecha', escaparHtml(formatearFechaLarga(cita.fecha)))}
          ${renderizarFila('reloj', 'Hora', escaparHtml(cita.hora))}
          ${renderizarFila('ubicacion', 'Lugar', escaparHtml(cita.consultorio))}
          ${renderizarFila('usuario', 'Paciente', `${escaparHtml(cita.paciente?.nombre ?? '')} <small>DNI ${escaparHtml(cita.paciente?.dni ?? '')}</small>`)}
          ${renderizarFila('documento', 'Motivo', escaparHtml(cita.motivo || 'Sin motivo registrado'))}
        </section>
        ${renderizarAvisoDeCancelacion(cita)}
        ${avisoPago}
        ${rol === 'medico' ? renderizarInformacionDelPaciente(cita, historialPrevio) : ''}
        ${renderizarDiagnostico(cita.diagnostico)}
        ${renderizarReceta(cita.receta)}
      </div>
      <aside class="detalle-cita__lateral">
        ${renderizarAcciones(cita, rol)}
        <section class="panel">
          <header class="panel__cabecera"><h2 class="panel__titulo">Pago</h2></header>
          ${renderizarPago(cita.pago)}
        </section>
        <section class="panel">
          <header class="panel__cabecera"><h2 class="panel__titulo">Historial de la cita</h2></header>
          ${renderizarLineaDeTiempo(cita.eventos)}
        </section>
      </aside>
    </div>`;
}

// Muestra un mensaje cuando la cita no existe o no pertenece al usuario.
function renderizarNoDisponible(titulo, mensaje) {
  return `
    ${renderizarEncabezado({ titulo: 'Detalle de cita' })}
    <section class="panel">
      ${renderizarVacio({
        iconoVacio: 'candado',
        titulo,
        mensaje,
        accion: `<a class="boton boton--secundario" href="${construirHash('inicio')}">${icono('flechaIzquierda')}Volver al inicio</a>`,
      })}
    </section>`;
}

export default {
  id: 'detalle-cita',
  titulo: 'Detalle de cita',
  icono: 'documento',
  roles: ['paciente', 'medico', 'administrador'],
  menu: false,
  montar(contenedor, { params, rol }) {
    let montado = true;
    let cita = null;
    let historialPrevio = [];

    // Descarga la cita (y el historial previo si es médico) y la dibuja.
    async function cargar() {
      contenedor.innerHTML = renderizarCargando('Cargando la cita…');
      try {
        cita = await obtenerCita(params.id);
        historialPrevio = rol === 'medico' ? await listarHistorialDePaciente(cita.pacienteId, 6) : [];
      } catch (error) {
        if (!montado) return;
        const noAutorizada = error.estado === 403;
        contenedor.innerHTML = error.estado === 404 || noAutorizada
          ? renderizarNoDisponible(noAutorizada ? 'Sin acceso a esta cita' : 'Cita no encontrada', error.message)
          : renderizarErrorDeCarga(error);
        return;
      }
      if (montado) contenedor.innerHTML = renderizarDetalle(cita, rol, historialPrevio);
    }

    contenedor.addEventListener('click', async (evento) => {
      if (!evento.target.closest('[data-accion="cancelar-cita"]')) return;
      if (await solicitarCancelacion(params.id) && montado) cargar();
    });

    cargar();
    return () => {
      montado = false;
    };
  },
};
