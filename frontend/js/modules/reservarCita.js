// Módulo «Reservar cita» (paciente), CU-01.
// Asistente de cuatro pasos: elegir médico, fecha y horario con el motivo, método de pago y comprobante.
// Puede reservar pagando al instante o dejar la cita pendiente de pago.

import {
  ESTADOS_PAGO,
  HORAS_LIMITE_PAGO,
  codigoCita,
  disponibilidadPorFecha,
  esHorarioReservable,
  normalizarTexto,
  proximaFechaDisponible,
} from '../core/dominio.js';
import {
  aISO,
  aMinutos,
  desdeISO,
  formatearFecha,
  formatearFechaLarga,
  formatearMesAnio,
  formatearMomento,
  hoyISO,
} from '../core/fechas.js';
import { construirHash } from '../core/navigation.js';
import { listarEspecialidades, listarHorarios, listarMedicos, reservarCita } from '../core/servicios.js';
import {
  escaparHtml,
  formatearMoneda,
  icono,
  insigniaEstado,
  mostrarToast,
  renderizarAviso,
  renderizarAvatarMedico,
  renderizarCargando,
  renderizarEncabezado,
  renderizarErrorDeCarga,
  renderizarStepper,
  renderizarVacio,
} from '../core/ui.js';

const PASOS = ['Médico', 'Fecha y horario', 'Pago', 'Confirmación'];
const TITULOS_DE_PASO = ['Selecciona un médico', 'Selecciona fecha y horario', 'Realiza el pago'];
const SUBTITULOS_DE_PASO = [
  'Busca por nombre o filtra por especialidad y elige con quién deseas atenderte.',
  'Selecciona un horario disponible con más de 24 horas de anticipación e indica el motivo de tu consulta.',
  'Elige un método de pago. Si prefieres, puedes pagar después, dentro del plazo.',
];
const PASO_MEDICO = 0;
const PASO_FECHA_Y_HORARIO = 1;
const PASO_PAGO = 2;
const PASO_EXITO = 3;
export const METODOS_DE_PAGO = [
  { id: 'tarjeta', etiqueta: 'Tarjeta de crédito / débito', marcas: ['VISA', 'MC'] },
  { id: 'yape', etiqueta: 'Yape', marcas: [] },
  { id: 'plin', etiqueta: 'Plin', marcas: [] },
];
export const CAMPOS_POR_METODO = {
  tarjeta: [
    { campo: 'numero', etiqueta: 'Número de tarjeta', placeholder: '0000 0000 0000 0000', longitud: 23, completo: true },
    { campo: 'titular', etiqueta: 'Nombre del titular', placeholder: 'Como aparece en la tarjeta', teclado: 'text', longitud: 60, completo: true },
    { campo: 'vencimiento', etiqueta: 'Vencimiento', placeholder: 'MM/AA', longitud: 5 },
    { campo: 'cvv', etiqueta: 'CVV', placeholder: '123', longitud: 4 },
  ],
  yape: [
    { campo: 'celular', etiqueta: 'Celular Yape', placeholder: '9XX XXX XXX', longitud: 11 },
    { campo: 'codigo', etiqueta: 'Código de aprobación', placeholder: '6 dígitos', longitud: 6 },
  ],
  plin: [
    { campo: 'celular', etiqueta: 'Celular Plin', placeholder: '9XX XXX XXX', longitud: 11 },
    { campo: 'codigo', etiqueta: 'Código de aprobación', placeholder: '6 dígitos', longitud: 6 },
  ],
};
export const TERMINACION_DE_TARJETA_RECHAZADA = '0002';
const DIAS_DE_LA_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const LIMITE_MOTIVO = 250;
const INICIO_TURNO_TARDE = aMinutos('13:00');

// No recibe nada.
// Devuelve el estado inicial del asistente (paso 0, sin médico, fecha, horario ni pago elegidos).
function crearEstadoInicial() {
  return {
    paso: PASO_MEDICO,
    especialidades: [],
    medicos: [],
    busqueda: '',
    especialidadId: 'todas',
    medicoId: null,
    horarios: [],
    cargandoHorarios: false,
    fecha: null,
    mesVisible: null,
    horarioId: null,
    motivo: '',
    procesando: false,
    error: '',
    citaCreada: null,
    metodoPago: 'tarjeta',
    pago: {},
    erroresPago: {},
  };
}

// Devuelve el año y el mes de una fecha ISO.
function mesDeFecha(fechaIso) {
  const fecha = desdeISO(fechaIso ?? hoyISO());
  return { anio: fecha.getFullYear(), mes: fecha.getMonth() };
}

// Compara dos meses (negativo si el primero es anterior).
function compararMes(a, b) {
  return a.anio * 12 + a.mes - (b.anio * 12 + b.mes);
}

// Filtra los médicos por texto y especialidad.
function filtrarMedicos(medicos, { busqueda, especialidadId }) {
  const termino = normalizarTexto(busqueda);
  return medicos.filter((medico) => {
    const coincideEspecialidad = especialidadId === 'todas' || medico.especialidadId === especialidadId;
    const coincideTexto = !termino
      || normalizarTexto(medico.nombre).includes(termino)
      || normalizarTexto(medico.especialidad?.nombre).includes(termino);
    return coincideEspecialidad && coincideTexto;
  });
}

// Dibuja la tarjeta de un médico para reservar.
function renderizarTarjetaMedico(medico, seleccionado) {
  const accion = `<button class="boton boton--suave boton--pequeno tarjeta-medico__consultar" type="button" data-accion="consultar-disponibilidad" data-id="${medico.id}">${icono('calendario')}Consultar disponibilidad</button>`;
  return `
    <article class="tarjeta-medico${seleccionado ? ' tarjeta-medico--seleccionada' : ''}">
      ${renderizarAvatarMedico(medico, 'grande')}
      <div class="tarjeta-medico__cuerpo">
        <span class="tarjeta-medico__especialidad">${escaparHtml(medico.especialidad?.nombre ?? '')}</span>
        <strong class="tarjeta-medico__nombre">${escaparHtml(medico.nombre)}</strong>
        <span class="tarjeta-medico__dato">CMP ${escaparHtml(medico.cmp)} · ${formatearMoneda(medico.tarifa)}</span>
        ${accion}
      </div>
    </article>`;
}

// Dibuja los médicos que coinciden con el filtro.
function renderizarListaMedicos(estado) {
  const medicos = filtrarMedicos(estado.medicos, estado);
  if (!medicos.length) {
    return renderizarVacio({
      iconoVacio: 'buscar',
      titulo: 'No encontramos médicos con ese criterio',
      mensaje: 'Prueba con otro nombre o selecciona otra especialidad.',
    });
  }
  return medicos.map((medico) => renderizarTarjetaMedico(medico, medico.id === estado.medicoId)).join('');
}

// Dibuja el paso 1: búsqueda y elección de médico.
function renderizarPasoMedico(estado) {
  const especialidades = [{ id: 'todas', nombre: 'Todas' }, ...estado.especialidades];
  return `
    <label class="buscador">
      <span class="solo-lector">Buscar médico o especialidad</span>
      ${icono('buscar')}
      <input class="entrada" type="search" data-campo="busqueda" placeholder="Buscar por nombre o especialidad" value="${escaparHtml(estado.busqueda)}" autocomplete="off">
    </label>
    <div class="pastillas" role="group" aria-label="Filtrar por especialidad">
      ${especialidades.map((especialidad) => `
        <button class="pastilla" type="button" data-accion="filtrar-especialidad" data-id="${especialidad.id}" aria-pressed="${especialidad.id === estado.especialidadId}">
          ${escaparHtml(especialidad.nombre)}
        </button>`).join('')}
    </div>
    <div class="rejilla-medicos" data-region="lista-medicos">${renderizarListaMedicos(estado)}</div>`;
}

// Dibuja el médico elegido con el botón «Cambiar».
function renderizarMedicoElegido(medico) {
  return `
    <div class="medico-elegido">
      ${renderizarAvatarMedico(medico, 'tarjeta')}
      <div class="medico-elegido__texto">
        <strong>${escaparHtml(medico.nombre)}</strong>
        <small>${escaparHtml(medico.especialidad?.nombre ?? '')} · ${escaparHtml(medico.consultorio)}</small>
      </div>
      <button class="boton boton--fantasma boton--pequeno" type="button" data-accion="ir-a-paso" data-paso="${PASO_MEDICO}">Cambiar</button>
    </div>`;
}

// Dibuja el calendario con los días libres.
function renderizarCalendario(estado, disponibilidad) {
  const { anio, mes } = estado.mesVisible;
  const desfase = (new Date(anio, mes, 1).getDay() + 6) % 7;
  const diasDelMes = new Date(anio, mes + 1, 0).getDate();
  const hoy = hoyISO();
  const fechasConAgenda = [...disponibilidad.keys()];
  const mesMinimo = mesDeFecha(hoy);
  const mesMaximo = mesDeFecha(fechasConAgenda.at(-1) ?? hoy);

  const celdasVacias = Array.from({ length: desfase }, () => '<span class="calendario__hueco"></span>');
  const dias = Array.from({ length: diasDelMes }, (_, indice) => {
    const fecha = aISO(new Date(anio, mes, indice + 1));
    const libres = disponibilidad.get(fecha)?.libres ?? 0;
    const clases = ['calendario__dia', fecha === hoy && 'calendario__dia--hoy', libres > 0 && 'calendario__dia--libre'].filter(Boolean).join(' ');
    const descripcion = `${formatearFechaLarga(fecha)}, ${libres > 0 ? `${libres} horarios libres` : 'sin disponibilidad'}`;
    return `
      <button class="${clases}" type="button" data-accion="elegir-fecha" data-fecha="${fecha}"
        aria-pressed="${fecha === estado.fecha}" aria-label="${escaparHtml(descripcion)}" title="${escaparHtml(descripcion)}" ${libres > 0 ? '' : 'disabled'}>
        ${indice + 1}
      </button>`;
  });

  return `
    <div class="calendario">
      <div class="calendario__cabecera">
        <button class="calendario__navegar" type="button" data-accion="cambiar-mes" data-direccion="-1" aria-label="Mes anterior" ${compararMes(estado.mesVisible, mesMinimo) <= 0 ? 'disabled' : ''}>${icono('chevronIzquierda')}</button>
        <strong aria-live="polite">${escaparHtml(formatearMesAnio(anio, mes))}</strong>
        <button class="calendario__navegar" type="button" data-accion="cambiar-mes" data-direccion="1" aria-label="Mes siguiente" ${compararMes(estado.mesVisible, mesMaximo) >= 0 ? 'disabled' : ''}>${icono('chevronDerecha')}</button>
      </div>
      <div class="calendario__rejilla">
        ${DIAS_DE_LA_SEMANA.map((dia) => `<span class="calendario__dia-semana">${dia}</span>`).join('')}
        ${celdasVacias.join('')}${dias.join('')}
      </div>
      <p class="calendario__leyenda"><span class="calendario__punto"></span>Días con horarios libres</p>
    </div>`;
}

// Dibuja una franja horaria (libre u ocupada).
function renderizarFranja(horario, seleccionado) {
  const reservable = esHorarioReservable(horario);
  const motivoNoDisponible = { ocupado: 'Ocupado', bloqueado: 'No disponible' }[horario.estado] ?? 'Hora pasada';
  return `
    <button class="franja${reservable ? '' : ' franja--no-disponible'}" type="button" data-accion="elegir-horario" data-id="${horario.id}"
      aria-pressed="${seleccionado}" ${reservable ? '' : 'disabled'} aria-label="${escaparHtml(`${horario.hora}, ${reservable ? 'disponible' : motivoNoDisponible.toLowerCase()}`)}">
      <span class="franja__hora">${escaparHtml(horario.hora)}</span>
      <small class="franja__estado">${reservable ? `${horario.duracionMinutos} min` : motivoNoDisponible}</small>
    </button>`;
}

// Dibuja las franjas de la mañana o de la tarde.
function renderizarGrupoDeFranjas(titulo, iconoGrupo, horarios, estado) {
  if (!horarios.length) return '';
  const libres = horarios.filter(esHorarioReservable).length;
  return `
    <section class="grupo-franjas">
      <h3 class="grupo-franjas__titulo">${icono(iconoGrupo)}${escaparHtml(titulo)}<span>${libres} de ${horarios.length} libres</span></h3>
      <div class="grupo-franjas__lista">${horarios.map((horario) => renderizarFranja(horario, horario.id === estado.horarioId)).join('')}</div>
    </section>`;
}

// Dibuja los horarios del día elegido.
function renderizarHorariosDelDia(estado, medico) {
  if (!estado.fecha) {
    return `<p class="agenda-reserva__sugerencia">${icono('calendario')}Elige una fecha para ver los horarios</p>`;
  }
  const horarios = estado.horarios.filter((horario) => horario.fecha === estado.fecha);
  const manana = horarios.filter((horario) => aMinutos(horario.hora) < INICIO_TURNO_TARDE);
  const tarde = horarios.filter((horario) => aMinutos(horario.hora) >= INICIO_TURNO_TARDE);
  return `
    <div class="franjas">
      ${renderizarGrupoDeFranjas('Mañana', 'sol', manana, estado)}
      ${renderizarGrupoDeFranjas('Tarde', 'luna', tarde, estado)}
    </div>`;
}

// Dibuja el paso 2: fecha, horario y motivo.
function renderizarPasoFechaYHorario(estado, medico) {
  const disponibilidad = disponibilidadPorFecha(estado.horarios);
  return `
    ${renderizarMedicoElegido(medico)}
    <div class="agenda-reserva">
      <div>
        <h3 class="subtitulo">Selecciona una fecha</h3>
        ${renderizarCalendario(estado, disponibilidad)}
      </div>
      <div>
        <h3 class="subtitulo">Horarios disponibles</h3>
        ${renderizarHorariosDelDia(estado, medico)}
      </div>
    </div>
    <div class="campo campo--motivo">
      <label class="campo__etiqueta" for="motivoConsulta">Motivo de consulta</label>
      <textarea class="entrada" id="motivoConsulta" data-campo="motivo" required maxlength="${LIMITE_MOTIVO}" placeholder="Describe brevemente tus síntomas o el motivo de la consulta">${escaparHtml(estado.motivo)}</textarea>
      <span class="campo__ayuda"><span>Obligatorio. Ayuda al médico a preparar tu atención.</span><span data-region="contador-motivo">${estado.motivo.length}/${LIMITE_MOTIVO}</span></span>
    </div>`;
}

// Dibuja un campo del formulario de pago.
export function renderizarCampoPago(definicion, estado) {
  const { campo, etiqueta, placeholder, longitud, teclado = 'numeric', completo = false } = definicion;
  const error = estado.erroresPago[campo];
  return `
    <div class="campo${completo ? ' campo--completo' : ''}">
      <label class="campo__etiqueta" for="pago-${campo}">${escaparHtml(etiqueta)}</label>
      <input class="entrada" id="pago-${campo}" data-campo="pago-${campo}" inputmode="${teclado}" maxlength="${longitud}"
        placeholder="${escaparHtml(placeholder)}" value="${escaparHtml(estado.pago[campo] ?? '')}" autocomplete="off"${error ? ' aria-invalid="true"' : ''}>
      ${error ? `<p class="campo__error" role="alert">${escaparHtml(error)}</p>` : ''}
    </div>`;
}

// Dibuja el paso 3: método de pago.
function renderizarPasoPago(estado) {
  return `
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
    ${renderizarAviso({
    tipo: 'info',
    titulo: `Paga hasta ${HORAS_LIMITE_PAGO} horas antes de tu cita`,
    mensaje: 'Si no realizas el pago dentro del plazo establecido, tu cita será cancelada automáticamente y el horario será liberado.',
  })}`;
}

// Recibe el método elegido y los datos digitados del pago.
// Regla: valida solo los campos del método (tarjeta, vencimiento y CVV, o celular de Yape y Plin).
// Devuelve un objeto { campo: mensaje } vacío si todo es válido.
export function validarPago({ metodoPago, pago }) {
  const errores = {};
  if (metodoPago === 'tarjeta') {
    const numero = (pago.numero ?? '').replace(/\s/g, '');
    if (!/^\d{13,19}$/.test(numero)) errores.numero = 'Ingresa de 13 a 19 dígitos.';
    if ((pago.titular ?? '').trim().length < 3) errores.titular = 'Ingresa el nombre del titular.';
    const vencimiento = /^(\d{2})\/(\d{2})$/.exec(pago.vencimiento ?? '');
    const ahora = new Date();
    const mes = Number(vencimiento?.[1]);
    const anio = 2000 + Number(vencimiento?.[2]);
    const vigente = vencimiento && mes >= 1 && mes <= 12 && (anio > ahora.getFullYear() || (anio === ahora.getFullYear() && mes >= ahora.getMonth() + 1));
    if (!vigente) errores.vencimiento = 'Usa una fecha vigente.';
    if (!/^\d{3,4}$/.test(pago.cvv ?? '')) errores.cvv = '3 o 4 dígitos.';
  } else {
    if (!/^9\d{8}$/.test((pago.celular ?? '').replace(/\s/g, ''))) errores.celular = '9 dígitos, empieza con 9.';
    if (!/^\d{6}$/.test(pago.codigo ?? '')) errores.codigo = 'Ingresa 6 dígitos.';
  }
  return errores;
}

// Recibe el nombre del campo y el valor digitado.
// Devuelve el valor con máscara (grupos de cuatro en la tarjeta, MM/AA, solo dígitos en el celular).
export function aplicarMascara(campo, valor) {
  const digitos = valor.replace(/\D/g, '');
  const mascaras = {
    'pago-numero': () => digitos.slice(0, 19).replace(/(.{4})/g, '$1 ').trim(),
    'pago-vencimiento': () => (digitos.length > 2 ? `${digitos.slice(0, 2)}/${digitos.slice(2, 4)}` : digitos),
    'pago-celular': () => digitos.slice(0, 9).replace(/(\d{3})(?=\d)/g, '$1 ').trim(),
    'pago-cvv': () => digitos.slice(0, 4),
    'pago-codigo': () => digitos.slice(0, 6),
  };
  return mascaras[campo] ? mascaras[campo]() : valor;
}

// Dibuja el error del paso actual.
function renderizarError(estado) {
  return estado.error ? renderizarAviso({ tipo: 'peligro', mensaje: estado.error }) : '';
}

// Indica si el paso actual está completo para continuar (médico con agenda, o horario y motivo).
function puedeAvanzar(estado) {
  if (estado.paso === PASO_MEDICO) return Boolean(estado.medicoId && proximaFechaDisponible(estado.horarios));
  if (estado.paso === PASO_FECHA_Y_HORARIO) {
    const horario = estado.horarios.find((item) => item.id === estado.horarioId);
    return esHorarioReservable(horario) && estado.motivo.trim().length > 0;
  }
  return false;
}

// Dibuja los botones de avanzar, volver y pagar del paso actual.
function renderizarAcciones(estado, medico) {
  const botonVolver = estado.paso > PASO_MEDICO
    ? `<button class="boton boton--secundario" type="button" data-accion="volver" ${estado.procesando ? 'disabled' : ''}>${icono('flechaIzquierda')}Atrás</button>`
    : '<span></span>';
  if (estado.paso === PASO_PAGO) {
    const deshabilitado = estado.procesando ? 'disabled' : '';
    return `
      <div class="acciones-paso">
        ${botonVolver}
        <div class="acciones-paso__derecha">
          <button class="boton boton--fantasma" type="button" data-accion="pagar-despues" ${deshabilitado}>Pagar después</button>
          <button class="boton boton--primario" type="button" data-accion="pagar-ahora" ${deshabilitado}>
            ${estado.procesando ? '<span class="giro" aria-hidden="true"></span>Procesando…' : `${icono('candado')}Pagar ${formatearMoneda(medico.tarifa)}`}
          </button>
        </div>
      </div>`;
  }
  const botonAvanzar = `<button class="boton boton--primario" type="button" data-accion="continuar" ${puedeAvanzar(estado) ? '' : 'disabled'}>Continuar${icono('flechaDerecha')}</button>`;
  return `<div class="acciones-paso">${botonVolver}${botonAvanzar}</div>`;
}

// Dibuja el resumen lateral de la cita.
function renderizarResumen(estado, medico) {
  const horario = estado.horarioId ? estado.horarios.find((item) => item.id === estado.horarioId) : null;
  const pendiente = '<span class="lista-datos__pendiente">Por seleccionar</span>';
  const cabecera = medico
    ? `<div class="resumen__medico">${renderizarAvatarMedico(medico, 'tarjeta')}<div><strong>${escaparHtml(medico.nombre)}</strong><small>${escaparHtml(medico.especialidad?.nombre ?? '')}</small></div></div>`
    : `<div class="resumen__medico resumen__medico--vacio"><span class="avatar">${icono('estetoscopio')}</span><p>Elige un médico para comenzar.</p></div>`;
  return `
    <aside class="panel resumen" aria-label="Resumen de la cita">
      <h2 class="panel__titulo">Resumen de la cita</h2>
      ${cabecera}
      <dl class="lista-datos">
        <div><dt>Fecha</dt><dd>${estado.fecha ? escaparHtml(formatearFecha(estado.fecha)) : pendiente}</dd></div>
        <div><dt>Hora</dt><dd>${horario ? escaparHtml(horario.hora) : pendiente}</dd></div>
        <div><dt>Lugar</dt><dd>${medico ? escaparHtml(medico.consultorio) : pendiente}</dd></div>
        <div class="lista-datos__total"><dt>Total a pagar</dt><dd>${medico ? formatearMoneda(medico.tarifa) : '—'}</dd></div>
      </dl>
      <ul class="resumen__garantias">
        <li>${icono('escudo')}Horario bloqueado al confirmar</li>
        <li>${icono('campana')}Te notificaremos cada cambio</li>
        <li>${icono('reprogramar')}Puedes reprogramar o cancelar</li>
      </ul>
    </aside>`;
}

// Muestra el comprobante de la cita registrada por el servidor.
function renderizarExito(estado) {
  const { citaCreada: cita } = estado;
  const { medico, pago } = cita;
  const pagada = pago?.estado === ESTADOS_PAGO.PAGADO;
  return `
    ${renderizarStepper(PASOS, PASOS.length)}
    <section class="panel exito-reserva">
      <span class="exito-reserva__anillo"><span>${icono('check')}</span></span>
      <h2 class="exito-reserva__titulo" data-titulo-paso tabindex="-1">¡Cita registrada con éxito!</h2>
      <p class="exito-reserva__texto">${pagada ? 'Tu pago fue aprobado y tu cita está confirmada.' : 'Tu cita quedó reservada. Completa el pago dentro del plazo para confirmarla.'}</p>
      <div class="ticket">
        <header class="ticket__cabecera"><span>Código de cita</span><b>${escaparHtml(codigoCita(cita.id))}</b></header>
        <div class="ticket__fila">${icono('estetoscopio')}<span>Médico</span><b>${escaparHtml(medico.nombre)}</b></div>
        <div class="ticket__fila">${icono('calendario')}<span>Fecha</span><b>${escaparHtml(formatearFechaLarga(cita.fecha))}</b></div>
        <div class="ticket__fila">${icono('reloj')}<span>Hora</span><b>${escaparHtml(cita.hora)}</b></div>
        <div class="ticket__fila">${icono('ubicacion')}<span>Lugar</span><b>${escaparHtml(cita.consultorio)}</b></div>
        <div class="ticket__fila">${icono('dinero')}<span>${pagada ? 'Pagado' : 'Monto'}</span><b>${formatearMoneda(pago?.monto)}${pagada && pago.transaccion ? ` · <span class="codigo">${escaparHtml(pago.transaccion)}</span>` : ''}</b></div>
        <div class="ticket__fila">${icono('info')}<span>Estado</span><b>${insigniaEstado(cita.estado)}</b></div>
      </div>
      ${pagada || !pago ? '' : renderizarAviso({ tipo: 'alerta', titulo: 'Pago pendiente', mensaje: `Realiza el pago antes del ${formatearMomento(pago.fechaLimite)} para confirmar tu cita.` })}
      <div class="exito-reserva__acciones">
        <a class="boton boton--primario" href="${construirHash('detalle-cita', { id: cita.id })}">${icono('documento')}Ver detalle de la cita</a>
        <button class="boton boton--secundario" type="button" data-accion="nueva-reserva">${icono('calendarioMas')}Reservar otra cita</button>
      </div>
    </section>`;
}

// Dibuja el asistente de reserva en el paso actual.
function renderizarAsistente(estado) {
  const medico = estado.medicoId ? estado.medicos.find((item) => item.id === estado.medicoId) : null;
  const contenidoPorPaso = [
    () => renderizarPasoMedico(estado),
    () => renderizarPasoFechaYHorario(estado, medico),
    () => renderizarPasoPago(estado),
  ];
  return `
    ${renderizarStepper(PASOS, estado.paso)}
    <div class="asistente">
      <section class="panel asistente__principal">
        <header class="asistente__cabecera">
          <p class="asistente__paso">Paso ${estado.paso + 1} de ${PASOS.length}</p>
          <h2 class="panel__titulo" data-titulo-paso tabindex="-1">${escaparHtml(TITULOS_DE_PASO[estado.paso])}</h2>
          <p class="asistente__subtitulo">${escaparHtml(SUBTITULOS_DE_PASO[estado.paso])}</p>
        </header>
        ${renderizarError(estado)}
        ${contenidoPorPaso[estado.paso]()}
        ${renderizarAcciones(estado, medico)}
      </section>
      ${renderizarResumen(estado, medico)}
    </div>`;
}

export default {
  id: 'reservar-cita',
  titulo: 'Reservar cita',
  icono: 'calendarioMas',
  roles: ['paciente'],
  seccion: 'Citas',
  montar(contenedor, { params }) {
    // Estado del asistente y bandera para ignorar respuestas si el usuario ya salió de la vista.
    const estado = crearEstadoInicial();
    let montado = true;

    // Dibuja el paso actual del asistente.
    function renderizar({ enfocarTitulo = false } = {}) {
      const contenido = estado.paso === PASO_EXITO ? renderizarExito(estado) : renderizarAsistente(estado);
      contenedor.innerHTML = `
        ${renderizarEncabezado({ titulo: 'Reservar cita', descripcion: 'Agenda tu atención en cuatro pasos con el especialista de tu preferencia.' })}
        ${contenido}`;
      if (enfocarTitulo) contenedor.querySelector('[data-titulo-paso]')?.focus();
    }

    // Pide la agenda del médico elegido (próximos 90 días) y la guarda en el estado.
    async function cargarHorarios(medicoId) {
      // Consulta de la agenda del médico a la API.
      estado.cargandoHorarios = true;
      try {
        estado.horarios = (await listarHorarios(medicoId))
          .filter((horario) => {
            const inicio = new Date(
              `${horario.fecha}T${horario.hora}:00-05:00`
            ).getTime();

          return inicio - Date.now() >
          HORAS_LIMITE_PAGO * 60 * 60 * 1000;
        });
      } catch (error) {
        estado.horarios = [];
        estado.error = error.message;
      }
      estado.cargandoHorarios = false;
    }

    // Va a un paso del asistente.
    function irAPaso(paso) {
      estado.paso = paso;
      estado.error = '';
      renderizar({ enfocarTitulo: true });
    }

    // Recibe el id del médico elegido.
    // Regla: solo se avanza si el médico tiene algún horario libre; si no, se informa y se queda en el paso 1.
    async function elegirMedico(medicoId) {
      // Se reinicia la selección anterior y se pide la agenda del médico.
      Object.assign(estado, { medicoId, fecha: null, horarioId: null, error: '', horarios: [] });
      contenedor.querySelector('[data-region="lista-medicos"]')?.setAttribute('aria-busy', 'true');
      await cargarHorarios(medicoId);
      if (!montado) return;
      // Se salta al primer día con horarios libres; si no hay ninguno, el médico no se puede elegir.
      const primera = proximaFechaDisponible(estado.horarios);
      if (!primera) {
        estado.error = estado.error || 'Este médico no tiene horarios disponibles por ahora. Elige otro médico.';
        estado.medicoId = null;
        renderizar();
        return;
      }
      estado.mesVisible = mesDeFecha(primera);
      irAPaso(PASO_FECHA_Y_HORARIO);
    }

    // Marca una fecha del calendario como elegida.
    function elegirFecha(fecha) {
      if (estado.fecha !== fecha) {
        estado.fecha = fecha;
        estado.horarioId = null;
      }
      estado.mesVisible = mesDeFecha(fecha);
      renderizar();
    }

    // Cambia el mes visible del calendario.
    function cambiarMes(direccion) {
      const { anio, mes } = estado.mesVisible;
      const siguiente = new Date(anio, mes + direccion, 1);
      estado.mesVisible = { anio: siguiente.getFullYear(), mes: siguiente.getMonth() };
      renderizar();
    }

    // Recibe { pagarAhora }: true reserva y paga en el acto; false deja la cita pendiente de pago.
    // Regla: la tarjeta que termina en 0002 simula un pago rechazado; si otro paciente tomó el horario,
    // se recarga la agenda y se vuelve al paso de fecha y horario.
    async function confirmarReserva({ pagarAhora }) {
      if (estado.procesando) return;
      // Validación del pago simulado antes de enviar nada al servidor.
      if (pagarAhora) {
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
      }
      // Envío de la reserva a la API.
      estado.procesando = true;
      estado.error = '';
      renderizar();

      try {
        const cita = await reservarCita({
          horarioId: estado.horarioId,
          motivo: estado.motivo.trim(),
          metodoPago: pagarAhora ? estado.metodoPago : null,
        });
        Object.assign(estado, { procesando: false, citaCreada: cita, paso: PASO_EXITO });
        renderizar({ enfocarTitulo: true });
        mostrarToast(pagarAhora ? `Pago aprobado. Cita ${codigoCita(cita.id)} confirmada.` : `Cita ${codigoCita(cita.id)} registrada. Pendiente de pago.`);
      } catch (error) {
        if (!montado) return;
        estado.procesando = false;
        estado.error = error.message;
        // Manejo de errores: si el horario se ocupó, se vuelve a cargar la agenda para elegir otro.
        if (error.codigo === 'horario-no-disponible') {
          estado.horarioId = null;
          estado.paso = PASO_FECHA_Y_HORARIO;
          await cargarHorarios(estado.medicoId);
        }
        renderizar({ enfocarTitulo: true });
        mostrarToast(estado.error, 'error');
      }
    }

    // Acciones del asistente, activadas por los atributos data-accion (delegación de eventos).
    const acciones = {
      'filtrar-especialidad': (boton) => {
        estado.especialidadId = boton.dataset.id === 'todas' ? 'todas' : Number(boton.dataset.id);
        renderizar();
      },
      'consultar-disponibilidad': (boton) => elegirMedico(Number(boton.dataset.id)),
      'elegir-fecha': (boton) => elegirFecha(boton.dataset.fecha),
      'cambiar-mes': (boton) => cambiarMes(Number(boton.dataset.direccion)),
      'elegir-horario': (boton) => {
        estado.horarioId = Number(boton.dataset.id);
        estado.error = '';
        renderizar();
      },
      'ir-a-paso': (boton) => irAPaso(Number(boton.dataset.paso)),
      continuar: () => {
        if (puedeAvanzar(estado)) irAPaso(estado.paso + 1);
      },
      volver: () => irAPaso(Math.max(0, estado.paso - 1)),
      'pagar-ahora': () => confirmarReserva({ pagarAhora: true }),
      'pagar-despues': () => confirmarReserva({ pagarAhora: false }),
      'nueva-reserva': () => {
        const { especialidades, medicos } = estado;
        Object.assign(estado, crearEstadoInicial(), { especialidades, medicos });
        renderizar({ enfocarTitulo: true });
      },
    };

    // Eventos del contenedor: clic en botones, cambio de método de pago y escritura en los campos.
    contenedor.addEventListener('click', (evento) => {
      const boton = evento.target.closest('[data-accion]');
      if (!boton || boton.disabled) return;
      acciones[boton.dataset.accion]?.(boton);
    });

    contenedor.addEventListener('change', (evento) => {
      if (evento.target.dataset.campo !== 'metodoPago') return;
      Object.assign(estado, { metodoPago: evento.target.value, pago: {}, erroresPago: {}, error: '' });
      renderizar();
      contenedor.querySelector('.pago-formulario .entrada')?.focus();
    });

    contenedor.addEventListener('input', (evento) => {
      const campo = evento.target.dataset.campo;
      if (campo === 'busqueda') {
        estado.busqueda = evento.target.value;
        contenedor.querySelector('[data-region="lista-medicos"]').innerHTML = renderizarListaMedicos(estado);
      }
      if (campo?.startsWith('pago-')) {
        const valor = aplicarMascara(campo, evento.target.value);
        evento.target.value = valor;
        estado.pago[campo.replace('pago-', '')] = valor;
      }
      if (campo === 'motivo') {
        estado.motivo = evento.target.value;
        contenedor.querySelector('[data-region="contador-motivo"]').textContent = `${estado.motivo.length}/${LIMITE_MOTIVO}`;
        const continuar = contenedor.querySelector('[data-accion="continuar"]');
        if (continuar) continuar.disabled = !puedeAvanzar(estado);
      }
    });

    // Carga inicial de especialidades y médicos; si llega ?medico=ID se salta directo a su agenda.
    contenedor.innerHTML = renderizarCargando('Cargando médicos…');
    Promise.all([listarEspecialidades(), listarMedicos()])
      .then(async ([especialidades, medicos]) => {
        if (!montado) return;
        Object.assign(estado, { especialidades, medicos });
        const medicoInicial = medicos.find((medico) => medico.id === Number(params.medico));
        if (medicoInicial) {
          await elegirMedico(medicoInicial.id);
          return;
        }
        renderizar();
      })
      .catch((error) => {
        if (montado) contenedor.innerHTML = renderizarErrorDeCarga(error);
      });

    return () => {
      montado = false;
    };
  },
};
