// Controlador de la pantalla login.html.
// Dibuja el formulario de ingreso y el de registro de pacientes, valida los campos, muestra los errores
// y redirige al portal. La lógica de sesión y validación vive en core/autenticacion.js.

import { ErrorDeAcceso, iniciarSesion, recuperarSesion, registrarPaciente } from './core/autenticacion.js';
import { leerToken } from './core/api.js';
import { icono } from './core/ui.js';

const DESTINO_TRAS_ACCESO = 'index.html#/inicio';
const MENSAJE_ERROR_GENERAL = 'No se pudo completar la operación. Inténtalo nuevamente.';

const TEXTOS_POR_MODO = {
  ingreso: { titulo: 'Login', alterno: '¿No tienes una cuenta?', accionAlterna: 'Regístrate', modoAlterno: 'registro' },
  registro: { titulo: 'Datos del paciente', alterno: '¿Ya tienes una cuenta?', accionAlterna: 'Inicia sesión', modoAlterno: 'ingreso' },
};

const CAMPOS_POR_GRUPO = {
  paciente: { etiqueta: 'Número de documento', placeholder: 'Ingresa tu número de documento', conTipoDocumento: true },
  medico: { etiqueta: 'Usuario', placeholder: 'Ingresa tu número de documento', conTipoDocumento: false },
  administrador: { etiqueta: 'Usuario', placeholder: 'Ingresa tu número de documento', conTipoDocumento: false },
};

const elementos = {
  titulo: document.getElementById('tituloAcceso'),
  tipos: document.getElementById('tiposDeAcceso'),
  aviso: document.getElementById('avisoAcceso'),
  avisoConexion: document.getElementById('avisoConexion'),
  formularioIngreso: document.getElementById('formularioIngreso'),
  formularioRegistro: document.getElementById('formularioRegistro'),
  alterno: document.getElementById('alternoAcceso'),
  campoTipoDocumento: document.getElementById('campoTipoDocumento'),
  etiquetaIdentificador: document.getElementById('etiquetaIdentificador'),
  identificador: document.getElementById('ingresoIdentificador'),
};

const estado = { grupo: 'paciente', modo: 'ingreso', enviando: false };

// Lee los campos del formulario como objeto sin espacios sobrantes.
function leerCampos(formulario) {
  return Object.fromEntries([...new FormData(formulario)].map(([nombre, valor]) => [nombre, String(valor).trim()]));
}

// Borra los mensajes de error del formulario.
function limpiarErrores(formulario) {
  formulario.querySelectorAll('[data-error-de]').forEach((error) => {
    error.hidden = true;
    error.textContent = '';
  });
  formulario.querySelectorAll('.entrada').forEach((entrada) => entrada.removeAttribute('aria-invalid'));
  elementos.aviso.hidden = true;
  elementos.aviso.textContent = '';
}

// Muestra el error junto al campo afectado o en el aviso general.
function mostrarError(formulario, error) {
  const esErrorConocido = error instanceof ErrorDeAcceso;
  const mensaje = esErrorConocido ? error.message : MENSAJE_ERROR_GENERAL;
  const entrada = esErrorConocido && error.campo ? formulario.elements.namedItem(error.campo) : null;
  const marcador = entrada ? formulario.querySelector(`[data-error-de="${error.campo}"]`) : null;

  if (!entrada || !marcador) {
    elementos.aviso.textContent = mensaje;
    elementos.aviso.hidden = false;
    return;
  }
  marcador.textContent = mensaje;
  marcador.hidden = false;
  entrada.setAttribute('aria-invalid', 'true');
  entrada.focus();
}

// Muestra u oculta el aviso «Conectando con el servidor».
function mostrarConexion(visible) {
  elementos.avisoConexion.hidden = !visible;
}

// Dibuja el enlace para alternar entre ingreso y registro.
function renderizarAlterno() {
  const { alterno, accionAlterna, modoAlterno } = TEXTOS_POR_MODO[estado.modo];
  elementos.alterno.hidden = estado.grupo !== 'paciente';
  elementos.alterno.innerHTML = `${alterno} <button class="login__enlace" type="button" data-modo="${modoAlterno}">${accionAlterna}</button>`;
}

// Ajusta etiqueta y placeholder del documento según el tipo de usuario.
function renderizarIdentificacion() {
  const { etiqueta, placeholder, conTipoDocumento } = CAMPOS_POR_GRUPO[estado.grupo];
  elementos.etiquetaIdentificador.textContent = etiqueta;
  elementos.identificador.placeholder = placeholder;
  elementos.campoTipoDocumento.hidden = !conTipoDocumento;
}

// Marca la pestaña activa (Paciente, Médico o Administrador).
function renderizarTipos() {
  elementos.tipos.querySelectorAll('[data-grupo]').forEach((boton) => {
    const activo = boton.dataset.grupo === estado.grupo;
    boton.setAttribute('aria-selected', String(activo));
    boton.tabIndex = activo ? 0 : -1;
  });
  elementos.formularioIngreso.setAttribute('aria-labelledby', `tipo-${estado.grupo}`);
}

// Redibuja la pantalla de acceso según el modo y el tipo elegidos.
function renderizar() {
  const enRegistro = estado.modo === 'registro';
  elementos.titulo.textContent = TEXTOS_POR_MODO[estado.modo].titulo;
  elementos.tipos.hidden = enRegistro;
  elementos.formularioIngreso.hidden = enRegistro;
  elementos.formularioRegistro.hidden = !enRegistro;
  renderizarTipos();
  renderizarIdentificacion();
  renderizarAlterno();
}

// Cambia entre ingreso y registro de paciente.
function cambiarModo(modo) {
  estado.modo = modo;
  limpiarErrores(elementos.formularioIngreso);
  limpiarErrores(elementos.formularioRegistro);
  renderizar();
  (modo === 'registro' ? document.getElementById('registroDni') : elementos.identificador).focus();
}

// Cambia la pestaña de tipo de usuario.
function cambiarGrupo(grupo, { enfocar = false } = {}) {
  estado.grupo = grupo;
  limpiarErrores(elementos.formularioIngreso);
  renderizar();
  if (enfocar) elementos.tipos.querySelector(`[data-grupo="${grupo}"]`).focus();
}

// Permite cambiar de pestaña con las flechas del teclado.
function moverGrupoConTeclado(evento) {
  const grupos = Object.keys(CAMPOS_POR_GRUPO);
  const desplazamientos = { ArrowRight: 1, ArrowLeft: -1 };
  const posicion = grupos.indexOf(estado.grupo);
  let siguiente = null;
  if (evento.key in desplazamientos) siguiente = (posicion + desplazamientos[evento.key] + grupos.length) % grupos.length;
  if (evento.key === 'Home') siguiente = 0;
  if (evento.key === 'End') siguiente = grupos.length - 1;
  if (siguiente === null) return;
  evento.preventDefault();
  cambiarGrupo(grupos[siguiente], { enfocar: true });
}

// Bloquea o libera el botón mientras se envía el formulario.
function alternarEnvio(formulario, enviando) {
  estado.enviando = enviando;
  const boton = formulario.querySelector('[type="submit"]');
  if (!boton.dataset.textoOriginal) boton.dataset.textoOriginal = boton.textContent;
  boton.disabled = enviando;
  boton.setAttribute('aria-busy', String(enviando));
  boton.textContent = enviando ? 'Iniciando…' : boton.dataset.textoOriginal;
}

// Envía el formulario y entra al portal si el servidor acepta.
async function enviarFormulario(evento, accion) {
  evento.preventDefault();
  if (estado.enviando) return;
  const formulario = evento.currentTarget;
  limpiarErrores(formulario);
  alternarEnvio(formulario, true);
  try {
    await accion(leerCampos(formulario));
    location.replace(DESTINO_TRAS_ACCESO);
  } catch (error) {
    mostrarError(formulario, error);
    alternarEnvio(formulario, false);
  }
}

// Muestra u oculta la contraseña y cambia el ícono del ojo.
function alternarVisibilidadContrasena(boton) {
  const entrada = boton.parentElement.querySelector('.entrada');
  const visible = entrada.type === 'password';
  entrada.type = visible ? 'text' : 'password';
  boton.setAttribute('aria-pressed', String(visible));
  boton.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
  boton.innerHTML = icono(visible ? 'ojo' : 'ojoCerrado');
}

// Conecta los eventos de la pantalla de acceso.
function registrarEventos() {
  elementos.tipos.addEventListener('click', (evento) => {
    const boton = evento.target.closest('[data-grupo]');
    if (boton) cambiarGrupo(boton.dataset.grupo);
  });
  elementos.tipos.addEventListener('keydown', moverGrupoConTeclado);

  elementos.alterno.addEventListener('click', (evento) => {
    const boton = evento.target.closest('[data-modo]');
    if (boton) cambiarModo(boton.dataset.modo);
  });

  elementos.formularioIngreso.addEventListener('submit', (evento) => enviarFormulario(
    evento,
    (campos) => iniciarSesion({
      identificador: campos.identificador,
      contrasena: campos.contrasena,
      grupo: estado.grupo,
      alTardar: mostrarConexion,
    }),
  ));
  elementos.formularioRegistro.addEventListener('submit', (evento) => enviarFormulario(
    evento,
    (campos) => registrarPaciente(campos, { alTardar: mostrarConexion }),
  ));

  document.addEventListener('click', (evento) => {
    const boton = evento.target.closest('[data-accion="mostrar-contrasena"]');
    if (boton) alternarVisibilidadContrasena(boton);
  });

  document.addEventListener('input', (evento) => {
    const { target } = evento;
    const esDni = target.name === 'dni' || target.name === 'identificador';
    if (esDni) target.value = target.value.replace(/\D/g, '').slice(0, 8);
    if (target.name === 'telefono') target.value = target.value.replace(/[^\d\s]/g, '');
  });
}

// Prepara la pantalla de login por primera vez.
function iniciarPantalla() {
  document.querySelectorAll('[data-accion="mostrar-contrasena"]').forEach((boton) => {
    boton.innerHTML = icono('ojoCerrado');
  });
  registrarEventos();
  renderizar();
}

// Si ya hay sesión válida entra al portal; si no, muestra el login.
async function arrancar() {
  if (!leerToken()) {
    iniciarPantalla();
    return;
  }
  document.body.setAttribute('aria-busy', 'true');
  const sesion = await recuperarSesion({ alTardar: mostrarConexion });
  document.body.removeAttribute('aria-busy');
  if (sesion) {
    location.replace(DESTINO_TRAS_ACCESO);
    return;
  }
  iniciarPantalla();
}

arrancar();
