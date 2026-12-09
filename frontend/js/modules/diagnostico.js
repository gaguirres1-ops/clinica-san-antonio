// Módulo «Diagnóstico» (médico).
// Formulario para registrar el diagnóstico, el código CIE-10 y los tratamientos de una cita,
// con el historial previo del paciente a la vista. Se abre desde «Detalle de cita».

import { ESTADOS_CITA, normalizarTexto, puedeRegistrarDiagnostico } from '../core/dominio.js';
import { desdeISO, formatearFecha, formatearFechaLarga } from '../core/fechas.js';
import { construirHash } from '../core/navigation.js';
import { listarCitasPorAtender, listarHistorialDePaciente, obtenerCita, registrarDiagnostico } from '../core/servicios.js';
import {
  confirmarAccion,
  escaparHtml,
  icono,
  insigniaEstado,
  mostrarToast,
  renderizarAviso,
  renderizarAvatar,
  renderizarCargando,
  renderizarCodigoCie10,
  renderizarEncabezado,
  renderizarErrorDeCarga,
  renderizarListaCitas,
  renderizarStepper,
  renderizarVacio,
} from '../core/ui.js';
import { CATALOGO_CIE10 } from '../data/cie10.js';
import { enviarDiagnosticoPaciente, registrarRecetaMedica } from '../core/servicios.js';
import { formularioReceta, filaReceta, leerReceta, renderizarReceta } from '../core/receta.js';

const ID_MODULO = 'diagnostico';
const PASOS = ['Identificar cita', 'Diagnóstico', 'Confirmación'];
const PASO_SELECCION = 0;
const PASO_REGISTRO = 1;
const PASO_CONFIRMACION = 2;
const LIMITE_SUGERENCIAS = 8;
const MINIMO_CARACTERES_BUSQUEDA = 2;
const MINIMO_CARACTERES_DIAGNOSTICO = 3;

// Crea una fila de tratamiento vacía.
function crearTratamientoVacio() {
  return { tratamiento: '', indicaciones: '' };
}

// Crea el borrador vacío del diagnóstico.
function crearBorradorInicial() {
  return { diagnostico: '', codigoCie10: '', tratamientos: [crearTratamientoVacio()], observaciones: '' };
}

// Indica si la cita es del médico y ya puede recibir su diagnóstico.
function esCitaAtendible(cita, medicoId) {
  return Boolean(cita) && cita.medicoId === medicoId && puedeRegistrarDiagnostico(cita);
}

// Calcula la edad en años a partir de la fecha de nacimiento.
function calcularEdad(fechaNacimiento) {
  const nacimiento = desdeISO(fechaNacimiento);
  const hoy = new Date();
  const cumplioAnio = hoy.getMonth() > nacimiento.getMonth()
    || (hoy.getMonth() === nacimiento.getMonth() && hoy.getDate() >= nacimiento.getDate());
  return hoy.getFullYear() - nacimiento.getFullYear() - (cumplioAnio ? 0 : 1);
}

// Busca diagnósticos CIE-10 que coincidan con el texto.
function buscarSugerencias(texto) {
  const consulta = normalizarTexto(texto);
  if (consulta.length < MINIMO_CARACTERES_BUSQUEDA) return [];
  const terminos = consulta.split(/\s+/);
  return CATALOGO_CIE10
    .map((entrada) => ({ entrada, completo: normalizarTexto(`${entrada.codigo} ${entrada.nombre}`), nombre: normalizarTexto(entrada.nombre) }))
    .filter(({ completo }) => terminos.every((termino) => completo.includes(termino)))
    .sort((a, b) => Number(b.nombre.startsWith(consulta)) - Number(a.nombre.startsWith(consulta)) || a.entrada.nombre.localeCompare(b.entrada.nombre))
    .slice(0, LIMITE_SUGERENCIAS)
    .map(({ entrada }) => entrada);
}

// Devuelve las filas de tratamiento con contenido.
function obtenerTratamientosValidos(borrador) {
  return borrador.tratamientos.filter((fila) => fila.tratamiento || fila.indicaciones);
}

// Valida el diagnóstico y devuelve los errores por campo.
function validarBorrador(borrador) {
  const errores = {};
  if (borrador.diagnostico.length < MINIMO_CARACTERES_DIAGNOSTICO) {
    errores.diagnostico = 'Escribe el diagnóstico principal o elige una sugerencia.';
  }
  const filas = obtenerTratamientosValidos(borrador);
  if (!filas.length) {
    errores.tratamientos = 'Indica al menos un tratamiento (medicamento o recomendación).';
  } else if (filas.some((fila) => !fila.tratamiento)) {
    errores.tratamientos = 'Cada indicación debe tener su tratamiento.';
  }
  if (borrador.diagnostico.length > 500 || borrador.codigoCie10.length > 10) errores.diagnostico = 'Diagnóstico máximo 500 caracteres y CIE-10 máximo 10.';
  if (borrador.tratamientos.length > 20 || filas.map(f => f.tratamiento).join('; ').length > 500 || filas.filter(f => f.indicaciones).map(f => `${f.tratamiento}: ${f.indicaciones}`).join('. ').length > 500) errores.tratamientos = 'Máximo 20 tratamientos y 500 caracteres en cada texto consolidado.';
  if (borrador.observaciones.length > 500) errores.observaciones = 'Máximo 500 caracteres.';
  return errores;
}

// Dibuja la lista de citas por atender.
function renderizarPasoSeleccion(estado) {
  const { citas } = estado;
  const aviso = estado.avisoSeleccion ? renderizarAviso({ tipo: 'alerta', mensaje: estado.avisoSeleccion }) : '';
  if (!citas.length) {
    return `<section class="panel">${aviso}${renderizarVacio({ iconoVacio: 'diagnostico', titulo: 'No tienes citas por atender' })}</section>`;
  }
  return `
    <section class="panel">
      <h2 class="panel__titulo">Citas por atender</h2>
      ${aviso}
      ${renderizarListaCitas(citas, { mostrar: 'paciente', crearEnlace: (cita) => construirHash(ID_MODULO, { cita: cita.id }) })}
    </section>`;
}

// Dibuja los diagnósticos previos del paciente.
function renderizarHistorial(registros) {
  if (!registros.length) return '<p class="diagnostico__sin-historial">Sin diagnósticos previos registrados.</p>';
  return `
    <ul class="diagnostico__historial">
      ${registros.map((registro) => `
        <li>
          <time datetime="${escaparHtml(registro.fecha)}">${escaparHtml(formatearFecha(registro.fecha))}</time>
          <strong>${escaparHtml(registro.diagnostico)} ${renderizarCodigoCie10(registro.codigoCie10)}</strong>
        </li>`).join('')}
    </ul>`;
}

// Dibuja las sugerencias CIE-10.
function renderizarSugerencias(sugerencias, indiceActivo) {
  return sugerencias.map((entrada, indice) => `
    <li class="autocompletar__opcion${indice === indiceActivo ? ' autocompletar__opcion--activa' : ''}" id="sugerencia-${indice}" role="option" data-indice="${indice}" aria-selected="${indice === indiceActivo}">
      <span class="codigo">${escaparHtml(entrada.codigo)}</span>${escaparHtml(entrada.nombre)}
    </li>`).join('');
}

// Dibuja el campo de diagnóstico con autocompletado.
function renderizarCampoDiagnostico(borrador, errores) {
  return `
    <div class="campo">
      <label class="campo__etiqueta" for="campo-diagnostico">Diagnóstico principal</label>
      <div class="autocompletar">
        <input class="entrada" id="campo-diagnostico" name="diagnostico" type="text" maxlength="500" autocomplete="off" role="combobox"
          aria-autocomplete="list" aria-expanded="false" aria-controls="sugerenciasDiagnostico"
          placeholder="Escribe el diagnóstico o el código CIE-10" value="${escaparHtml(borrador.diagnostico)}"${errores.diagnostico ? ' aria-invalid="true"' : ''}>
        <input type="hidden" id="campo-codigoCie10" name="codigoCie10" value="${escaparHtml(borrador.codigoCie10)}">
        <ul class="autocompletar__lista" id="sugerenciasDiagnostico" role="listbox" aria-label="Diagnósticos sugeridos" hidden></ul>
      </div>
      <p class="campo__ayuda">Elige una sugerencia CIE-10 o escribe el diagnóstico completo si es nuevo.</p>
      ${errores.diagnostico ? `<p class="campo__error" role="alert">${escaparHtml(errores.diagnostico)}</p>` : ''}
    </div>`;
}

// Dibuja una fila de tratamiento e indicaciones.
function renderizarFilaTratamiento(fila, indice, total) {
  return `
    <div class="tratamientos__fila" data-fila-tratamiento>
      <input class="entrada" data-campo-tratamiento maxlength="500" aria-label="Tratamiento ${indice + 1}" placeholder="Ej. Paracetamol 500 mg, reposo, hidratación" value="${escaparHtml(fila.tratamiento)}">
      <input class="entrada" data-campo-indicaciones maxlength="500" aria-label="Indicaciones del tratamiento ${indice + 1}" placeholder="Ej. 1 tableta cada 8 horas por 5 días" value="${escaparHtml(fila.indicaciones)}">
      <button class="boton-icono boton-icono--claro tratamientos__quitar" type="button" data-accion="quitar-tratamiento" data-indice="${indice}" aria-label="Quitar tratamiento ${indice + 1}"${total === 1 ? ' disabled' : ''}>${icono('cerrar')}</button>
    </div>`;
}

// Dibuja el bloque de tratamientos.
function renderizarTratamientos(borrador, errores) {
  return `
    <fieldset class="tratamientos">
      <legend class="campo__etiqueta">Tratamiento indicado</legend>
      <div class="tratamientos__cabecera"><span>Tratamiento</span><span>Indicaciones</span></div>
      ${borrador.tratamientos.map((fila, indice) => renderizarFilaTratamiento(fila, indice, borrador.tratamientos.length)).join('')}
      <button class="boton boton--suave boton--pequeno" type="button" data-accion="agregar-tratamiento" ${borrador.tratamientos.length >= 20 ? 'disabled' : ''}>${icono('mas')}Agregar tratamiento</button>
      ${errores.tratamientos ? `<p class="campo__error" role="alert">${escaparHtml(errores.tratamientos)}</p>` : ''}
    </fieldset>`;
}

// Dibuja el formulario del diagnóstico y los datos del paciente.
function renderizarPasoRegistro(estado) {
  const { cita } = estado;
  const { paciente } = cita;
  const { borrador, errores } = estado;
  return `
    <div class="diagnostico">
      <form class="panel diagnostico__formulario" id="formularioDiagnostico" novalidate>
        <h2 class="panel__titulo">Diagnóstico</h2>
        ${renderizarCampoDiagnostico(borrador, errores)}
        ${renderizarTratamientos(borrador, errores)}
        <div class="campo">
          <label class="campo__etiqueta" for="campo-observaciones">Observaciones <span class="campo__opcional">(opcional)</span></label>
          <textarea class="entrada" id="campo-observaciones" name="observaciones" maxlength="500" rows="3">${escaparHtml(borrador.observaciones)}</textarea>
          ${errores.observaciones ? `<p class="campo__error" role="alert">${escaparHtml(errores.observaciones)}</p>` : ''}
        </div>
        <div class="acciones-paso">
          <a class="boton boton--secundario" href="${construirHash('detalle-cita', { id: cita.id })}">${icono('flechaIzquierda')}Volver al detalle de cita</a>
          <button class="boton boton--primario" type="submit">${icono('diagnostico')}Registrar diagnóstico</button>
        </div>
        <div class="diagnostico__externos">
          <button class="boton boton--secundario" type="button" disabled>${icono('campana')}Enviar diagnóstico a paciente</button>
          <button class="boton boton--secundario" type="button" disabled>${icono('documento')}Registrar receta médica</button>
          <p>Estas opciones se habilitan una vez registrado el diagnóstico.</p>
        </div>
      </form>
      <aside class="diagnostico__lateral">
        <section class="panel">
          <div class="diagnostico__paciente">
            ${renderizarAvatar(paciente.nombre)}
            <div>
              <h2 class="panel__titulo">${escaparHtml(paciente.nombre)}</h2>
              <p>DNI ${escaparHtml(paciente.dni)} · ${calcularEdad(paciente.fechaNacimiento)} años</p>
            </div>
          </div>
          <dl class="lista-datos lista-datos--apilada">
            <div><dt>Cita</dt><dd>${escaparHtml(formatearFechaLarga(cita.fecha))}, ${escaparHtml(cita.hora)} ${insigniaEstado(cita.estado)}</dd></div>
            <div><dt>Motivo</dt><dd>${escaparHtml(cita.motivo || 'Sin motivo registrado')}</dd></div>
            <div><dt>Alergias</dt><dd>${escaparHtml(paciente.alergias)}</dd></div>
          </dl>
        </section>
        <section class="panel">
          <h2 class="panel__titulo">Historial clínico previo</h2>
          ${renderizarHistorial(estado.historial)}
        </section>
      </aside>
    </div>`;
}

// Dibuja el resumen que se confirma antes de guardar.
function renderizarResumenDelRegistro(borrador) {
  const filas = obtenerTratamientosValidos(borrador);
  return `
    <dl class="lista-datos lista-datos--apilada resumen-registro">
      <div><dt>Diagnóstico</dt><dd>${escaparHtml(borrador.diagnostico)} ${renderizarCodigoCie10(borrador.codigoCie10)}</dd></div>
      <div><dt>Tratamiento</dt><dd>
        <ul class="resumen-registro__lista">
          ${filas.map((fila) => `<li><b>${escaparHtml(fila.tratamiento)}</b>${fila.indicaciones ? ` · ${escaparHtml(fila.indicaciones)}` : ''}</li>`).join('')}
        </ul>
      </dd></div>
      ${borrador.observaciones ? `<div><dt>Observaciones</dt><dd>${escaparHtml(borrador.observaciones)}</dd></div>` : ''}
    </dl>`;
}

// Dibuja la confirmación del diagnóstico registrado.
function renderizarPasoConfirmacion({ resultado, recetaAbierta }) {
  const { registro, cita } = resultado;
  const enviado = cita.eventos?.some(e => e.descripcion === 'Diagnóstico enviado al paciente.');
  return `
    <section class="panel exito-reserva">
      <span class="exito-reserva__anillo"><span>${icono('check')}</span></span>
      <h2 class="exito-reserva__titulo" data-titulo-paso tabindex="-1">Diagnóstico registrado</h2>
      <div class="ticket">
        <div class="ticket__fila">${icono('usuario')}<span>Paciente</span><b>${escaparHtml(cita.paciente.nombre)}</b></div>
        <div class="ticket__fila">${icono('diagnostico')}<span>Diagnóstico</span><b>${escaparHtml(registro.diagnostico)} ${renderizarCodigoCie10(registro.codigoCie10)}</b></div>
        <div class="ticket__fila">${icono('info')}<span>Estado</span><b>${insigniaEstado(ESTADOS_CITA.ATENDIDA)}</b></div>
      </div>
      <div class="exito-reserva__acciones">
        <button class="boton boton--primario" type="button" data-accion="enviar-diagnostico" ${enviado ? 'disabled' : ''}>${icono('campana')}${enviado ? 'Diagnóstico enviado' : 'Enviar diagnóstico a paciente'}</button>
        <button class="boton boton--secundario" type="button" data-accion="registrar-receta" ${cita.receta || recetaAbierta ? 'disabled' : ''}>${icono('documento')}${cita.receta ? 'Receta registrada' : 'Registrar receta médica'}</button>
        <a class="boton boton--secundario" href="${construirHash('detalle-cita', { id: cita.id })}">Volver al detalle de cita</a>
      </div>
    </section>
    ${renderizarReceta(cita.receta)}
    ${recetaAbierta && !cita.receta ? formularioReceta() : ''}`;
}

export default {
  id: ID_MODULO,
  titulo: 'Diagnóstico',
  icono: 'diagnostico',
  roles: ['medico'],
  seccion: 'Atención médica',
  menu: false,
  montar(contenedor, { usuario, params, navegar }) {
    let montado = true;
    const estado = {
      paso: PASO_SELECCION,
      citas: [],
      cita: null,
      historial: [],
      borrador: crearBorradorInicial(),
      errores: {},
      resultado: null,
      recetaAbierta: false,
      avisoSeleccion: '',
    };
    let ocupado = false;
    const autocompletado = { sugerencias: [], activa: -1 };

    function renderizar() {
      const contenidoPorPaso = {
        [PASO_SELECCION]: () => renderizarPasoSeleccion(estado),
        [PASO_REGISTRO]: () => renderizarPasoRegistro(estado),
        [PASO_CONFIRMACION]: () => renderizarPasoConfirmacion(estado),
      };
      contenedor.innerHTML = `
        ${renderizarEncabezado({ titulo: 'Diagnóstico' })}
        ${renderizarStepper(PASOS, estado.paso)}
        ${contenidoPorPaso[estado.paso]()}`;
    }

    function leerBorrador() {
      const formulario = contenedor.querySelector('#formularioDiagnostico');
      return {
        diagnostico: formulario.elements.diagnostico.value.trim(),
        codigoCie10: formulario.elements.codigoCie10.value,
        tratamientos: [...formulario.querySelectorAll('[data-fila-tratamiento]')].map((fila) => ({
          tratamiento: fila.querySelector('[data-campo-tratamiento]').value.trim(),
          indicaciones: fila.querySelector('[data-campo-indicaciones]').value.trim(),
        })),
        observaciones: formulario.elements.observaciones.value.trim(),
      };
    }

    function pintarSugerencias() {
      const lista = contenedor.querySelector('#sugerenciasDiagnostico');
      const campo = contenedor.querySelector('#campo-diagnostico');
      if (!lista || !campo) return;
      lista.innerHTML = renderizarSugerencias(autocompletado.sugerencias, autocompletado.activa);
      lista.hidden = autocompletado.sugerencias.length === 0;
      campo.setAttribute('aria-expanded', String(!lista.hidden));
      if (autocompletado.activa >= 0) campo.setAttribute('aria-activedescendant', `sugerencia-${autocompletado.activa}`);
      else campo.removeAttribute('aria-activedescendant');
    }

    function cerrarSugerencias() {
      Object.assign(autocompletado, { sugerencias: [], activa: -1 });
      pintarSugerencias();
    }

    function elegirSugerencia(indice) {
      const entrada = autocompletado.sugerencias[indice];
      if (!entrada) return;
      contenedor.querySelector('#campo-diagnostico').value = entrada.nombre;
      contenedor.querySelector('#campo-codigoCie10').value = entrada.codigo;
      cerrarSugerencias();
    }

    function moverSugerencia(desplazamiento) {
      const total = autocompletado.sugerencias.length;
      if (!total) return;
      autocompletado.activa = (autocompletado.activa + desplazamiento + total) % total;
      pintarSugerencias();
    }

    function manejarTeclado(evento) {
      if (evento.target.id !== 'campo-diagnostico') return;
      if (evento.key === 'ArrowDown' || evento.key === 'ArrowUp') {
        evento.preventDefault();
        moverSugerencia(evento.key === 'ArrowDown' ? 1 : -1);
      } else if (evento.key === 'Enter' && autocompletado.activa >= 0) {
        evento.preventDefault();
        elegirSugerencia(autocompletado.activa);
      } else if (evento.key === 'Escape' && autocompletado.sugerencias.length) {
        evento.stopPropagation();
        cerrarSugerencias();
      }
    }

    function modificarTratamientos(modificar, enfocar) {
      estado.borrador = leerBorrador();
      modificar(estado.borrador.tratamientos);
      renderizar();
      contenedor.querySelectorAll(enfocar)[Math.max(0, estado.borrador.tratamientos.length - 1)]?.focus();
    }

    // Valida el formulario, pide confirmación y envía POST /citas/:id/diagnostico.
    async function enviarDiagnostico() {
      if (ocupado) return;
      estado.borrador = leerBorrador();
      estado.errores = validarBorrador(estado.borrador);
      const [primerError] = Object.keys(estado.errores);
      if (primerError) {
        renderizar();
        contenedor.querySelector(primerError === 'diagnostico' ? '#campo-diagnostico' : primerError === 'observaciones' ? '#campo-observaciones' : '[data-campo-tratamiento]')?.focus();
        return;
      }

      ocupado = true;
      try {
      const confirmado = await confirmarAccion({
        titulo: 'Confirmar registro del diagnóstico',
        mensaje: 'Al confirmar, la cita pasará a estado Atendida y el paciente recibirá una notificación.',
        detalle: renderizarResumenDelRegistro(estado.borrador),
        textoConfirmar: 'Confirmar registro',
        textoCancelar: 'Regresar',
      });
      if (!confirmado || !montado) return;
      const submit = contenedor.querySelector('#formularioDiagnostico button[type=submit]');
      if (submit) submit.disabled = true;
        const cita = await registrarDiagnostico(estado.cita.id, estado.borrador);
        if (!montado) return;
        estado.resultado = { registro: cita.diagnostico, cita };
        estado.paso = PASO_CONFIRMACION;
        renderizar();
        contenedor.querySelector('[data-titulo-paso]')?.focus();
        mostrarToast('Diagnóstico registrado correctamente.');
      } catch (error) {
        if (montado) mostrarToast(error.message, 'error');
      } finally {
        ocupado = false;
        const submit = contenedor.querySelector('#formularioDiagnostico button[type=submit]');
        if (montado && submit) submit.disabled = false;
      }
    }
    async function accionPosterior(accion, form) {
      if (ocupado || !estado.resultado) return;
      ocupado = true;
      const botones = [...contenedor.querySelectorAll('button:not(:disabled)')];
      botones.forEach(b => b.disabled = true);
      try {
        let cita;
        if (accion === 'enviar') {
          const ok = await confirmarAccion({ titulo: 'Enviar diagnóstico', mensaje: 'Se enviará un aviso al portal del paciente.', textoConfirmar: 'Enviar', textoCancelar: 'Cancelar' });
          if (!ok || !montado) return;
          cita = await enviarDiagnosticoPaciente(estado.resultado.cita.id);
          if (montado) mostrarToast('Diagnóstico enviado al paciente.');
        } else {
          const datos = leerReceta(form);
          if (!datos.medicamentos.length || datos.medicamentos.some(m => Object.values(m).some(x => !x))) {
            mostrarToast('Completa todos los datos de cada medicamento.', 'error'); return;
          }
          const ok = await confirmarAccion({ titulo: 'Guardar receta médica', mensaje: 'Confirma que los medicamentos y las indicaciones son correctos.', textoConfirmar: 'Guardar', textoCancelar: 'Regresar' });
          if (!ok || !montado) return;
          cita = await registrarRecetaMedica(estado.resultado.cita.id, datos);
          estado.recetaAbierta = false;
          if (montado) mostrarToast('Receta médica registrada.');
        }
        if (!montado) return;
        estado.resultado = { registro: cita.diagnostico, cita };
        // Mantener el borrador de receta si se envía el diagnóstico mientras se edita.
        if (accion === 'enviar' && estado.recetaAbierta) {
          const boton = contenedor.querySelector('[data-accion="enviar-diagnostico"]');
          if (boton) { boton.textContent = 'Diagnóstico enviado'; botones.splice(botones.indexOf(boton), 1); }
        } else renderizar();
      } catch (error) {
        if (montado) mostrarToast(error.message, 'error');
      } finally {
        ocupado = false;
        if (montado) botones.forEach(b => b.disabled = false);
      }
    }

    contenedor.addEventListener('click', (evento) => {
      const opcion = evento.target.closest('.autocompletar__opcion');
      if (opcion) return;
      const boton = evento.target.closest('[data-accion]');
      if (!boton || boton.disabled || ocupado) return;
      if (boton.dataset.accion === 'enviar-diagnostico') accionPosterior('enviar');
      if (boton.dataset.accion === 'registrar-receta') { estado.recetaAbierta = true; renderizar(); contenedor.querySelector('#formularioReceta input')?.focus(); }
      if (boton.dataset.accion === 'cerrar-receta') { estado.recetaAbierta = false; renderizar(); }
      if (boton.dataset.accion === 'agregar-medicamento') {
        const filas = contenedor.querySelector('[data-medicamentos]');
        if (filas.children.length >= 20) mostrarToast('Máximo 20 medicamentos.', 'error');
        else filas.insertAdjacentHTML('beforeend', filaReceta());
      }
      if (boton.dataset.accion === 'quitar-medicamento') {
        const fila = boton.closest('[data-fila-receta]');
        if (fila.parentElement.children.length > 1) fila.remove();
        else mostrarToast('Debe quedar al menos un medicamento.', 'error');
      }
      if (boton.dataset.accion === 'agregar-tratamiento') {
        if (estado.borrador.tratamientos.length >= 20) return;
        modificarTratamientos((filas) => filas.push(crearTratamientoVacio()), '[data-campo-tratamiento]');
      }
      if (boton.dataset.accion === 'quitar-tratamiento') {
        modificarTratamientos((filas) => filas.splice(Number(boton.dataset.indice), 1), '[data-campo-tratamiento]');
      }
    });

    contenedor.addEventListener('mousedown', (evento) => {
      const opcion = evento.target.closest('.autocompletar__opcion');
      if (!opcion) return;
      evento.preventDefault();
      elegirSugerencia(Number(opcion.dataset.indice));
    });

    contenedor.addEventListener('input', (evento) => {
      if (evento.target.id !== 'campo-diagnostico') return;
      contenedor.querySelector('#campo-codigoCie10').value = '';
      autocompletado.sugerencias = buscarSugerencias(evento.target.value);
      autocompletado.activa = -1;
      pintarSugerencias();
    });

    contenedor.addEventListener('keydown', manejarTeclado);
    contenedor.addEventListener('focusout', (evento) => {
      if (evento.target.id === 'campo-diagnostico') setTimeout(cerrarSugerencias, 120);
    });

    contenedor.addEventListener('submit', (evento) => {
      evento.preventDefault();
      if (evento.target.id === 'formularioReceta') accionPosterior('receta', evento.target);
      else if (evento.target.id === 'formularioDiagnostico') enviarDiagnostico();
    });

    // Carga la lista de citas por atender para elegir una.
    async function cargarSeleccion(aviso = '') {
      contenedor.innerHTML = renderizarCargando('Cargando citas por atender…');
      try {
        const citas = await listarCitasPorAtender();
        Object.assign(estado, { paso: PASO_SELECCION, citas, cita: null, avisoSeleccion: aviso });
        if (montado) renderizar();
      } catch (error) {
        if (montado) contenedor.innerHTML = renderizarErrorDeCarga(error);
      }
    }

    // Carga la cita elegida con el historial previo del paciente.
    async function cargarRegistro(citaId) {
      contenedor.innerHTML = renderizarCargando('Cargando la cita…');
      try {
        const cita = await obtenerCita(citaId);
        if (cita.medicoId === usuario.id && cita.estado === ESTADOS_CITA.ATENDIDA && cita.diagnostico) {
          Object.assign(estado, { paso: PASO_CONFIRMACION, resultado: { cita, registro: cita.diagnostico } });
          if (montado) renderizar();
          return;
        }
        if (!esCitaAtendible(cita, usuario.id)) {
          cargarSeleccion('La cita elegida no está disponible para registrar un diagnóstico.');
          return;
        }
        const historial = (await listarHistorialDePaciente(cita.pacienteId)).filter((registro) => registro.citaId !== cita.id);
        Object.assign(estado, { paso: PASO_REGISTRO, cita, historial });
        if (montado) renderizar();
      } catch (error) {
        cargarSeleccion(error.message);
      }
    }

    if (params.cita) cargarRegistro(params.cita);
    else cargarSeleccion();

    return () => {
      montado = false;
    };
  },
};
