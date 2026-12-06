// Arranque del portal (index.html).
// Exige sesión (si no hay, redirige a login.html), registra las rutas de los módulos según el rol,
// dibuja la barra superior con el usuario, el menú de cierre de sesión y las notificaciones, y atiende la navegación.

import { cerrarSesion, haySesionActiva, usuarioAutenticado } from './core/autenticacion.js';
import {
  alCambiarRuta,
  construirHash,
  iniciarNavegacion,
  leerRutaActual,
  navegar,
  registrarRutas,
  rutasDelMenu,
} from './core/navigation.js';
import { ROLES } from './core/dominio.js';
import {
  listarCitasPorAtender,
  listarNotificaciones,
  marcarNotificacionLeida,
  marcarNotificacionesLeidas,
} from './core/servicios.js';
import { formatearHace } from './core/fechas.js';
import { escaparHtml, icono, mostrarToast, obtenerIniciales } from './core/ui.js';
import inicio from './core/inicio.js';
import detalleCita from './core/detalleCita.js';
import reservarCita from './modules/reservarCita.js';
import reprogramarCita from './modules/reprogramarCita.js';
import diagnostico from './modules/diagnostico.js';
import gestionarAgenda from './modules/gestionarAgenda.js';
import citasExistentes from './modules/citasExistentes.js';
import misCitas from './modules/misCitas.js';
import pagarCita from './modules/pagarCita.js';
import reasignarMedico from './modules/reasignarMedico.js';

const SECCIONES_DEL_MENU = ['General', 'Citas', 'Atención médica', 'Gestión'];
const INTERVALO_NOTIFICACIONES_MS = 60_000;

const elementos = {
  navegacion: document.getElementById('navegacion'),
  navegacionSuperior: document.getElementById('navegacionSuperior'),
  vista: document.getElementById('vista'),
  botonRol: document.getElementById('botonRol'),
  menuRol: document.getElementById('menuRol'),
  botonNotificaciones: document.getElementById('botonNotificaciones'),
  contadorNotificaciones: document.getElementById('contadorNotificaciones'),
  panelNotificaciones: document.getElementById('panelNotificaciones'),
  listaNotificaciones: document.getElementById('listaNotificaciones'),
  botonMarcarLeidas: document.getElementById('botonMarcarLeidas'),
  usuarioIniciales: document.getElementById('usuarioIniciales'),
  usuarioNombre: document.getElementById('usuarioNombre'),
  usuarioDetalle: document.getElementById('usuarioDetalle'),
  botonMenu: document.getElementById('botonMenu'),
  fondoMenu: document.getElementById('fondoMenu'),
};

const sesionActiva = haySesionActiva();
if (!sesionActiva) {
  cerrarSesion();
  location.replace('login.html');
}

const usuario = usuarioAutenticado();
const rol = usuario?.rol;
const estado = { notificaciones: [], noLeidas: 0, citaPorAtender: null };

// Entrega a cada vista el rol y el usuario autenticado.
function obtenerContexto() {
  return { rol, usuario };
}

// Muestra nombre, rol y detalle reales del usuario autenticado en el encabezado.
function renderizarUsuario() {
  elementos.usuarioIniciales.textContent = obtenerIniciales(usuario.nombre);
  elementos.usuarioNombre.textContent = usuario.nombre;
  elementos.usuarioDetalle.textContent = `${ROLES[rol].etiqueta} · ${usuario.detalle ?? ''}`;
}

// Dibuja el menú del usuario con la opción Cerrar sesión.
function renderizarMenuRol() {
  elementos.menuRol.innerHTML = `
    <button class="menu-rol__opcion" type="button" role="menuitem" data-accion="cerrar-sesion">
      <span class="menu-rol__texto"><strong>Cerrar sesión</strong></span>
    </button>`;
}

// Abre o cierra el menú del usuario.
function alternarMenuRol(abrir = elementos.menuRol.hidden) {
  elementos.menuRol.hidden = !abrir;
  elementos.botonRol.setAttribute('aria-expanded', String(abrir));
  if (abrir) renderizarMenuRol();
}

// Busca la primera cita que el médico puede atender para enlazarla en el menú.
async function cargarCitaParaDetalle() {
  if (rol !== 'medico') return;
  try {
    [estado.citaPorAtender = null] = await listarCitasPorAtender();
    renderizarMenu();
  } catch (error) {
    console.warn('No se pudo cargar la cita por atender.', error);
  }
}

// Arma las entradas del menú lateral según el rol.
function crearEntradasDelMenu() {
  const entradas = rutasDelMenu(rol).map((ruta) => ({
    id: ruta.id, titulo: ruta.titulo, icono: ruta.icono, seccion: ruta.seccion, href: construirHash(ruta.id),
  }));
  const cita = estado.citaPorAtender;
  if (cita) {
    entradas.push({
      id: 'detalle-cita',
      titulo: 'Detalle de cita',
      icono: 'documento',
      seccion: rol === 'medico' ? 'Atención médica' : 'Citas',
      href: construirHash('detalle-cita', { id: cita.id }),
    });
  }
  return entradas;
}

// Dibuja el menú lateral y la navegación superior.
function renderizarMenu() {
  const rutaActiva = leerRutaActual().id;
  const entradas = crearEntradasDelMenu();
  const atributoActivo = (entrada) => (entrada.id === rutaActiva ? ' aria-current="page"' : '');
  elementos.navegacionSuperior.innerHTML = entradas
    .map((entrada) => `<a class="navegacion-superior__enlace" href="${entrada.href}"${atributoActivo(entrada)}>${escaparHtml(entrada.titulo)}</a>`)
    .join('');
  elementos.navegacion.innerHTML = SECCIONES_DEL_MENU
    .map((seccion) => ({ seccion, enlaces: entradas.filter((entrada) => entrada.seccion === seccion) }))
    .filter(({ enlaces }) => enlaces.length)
    .map(({ seccion, enlaces }) => `
      <div class="menu-seccion">
        <p class="menu-seccion__titulo">${escaparHtml(seccion)}</p>
        <ul class="menu-seccion__lista">
          ${enlaces.map((entrada) => `
            <li>
              <a class="menu-enlace" href="${entrada.href}"${atributoActivo(entrada)}>
                ${icono(entrada.icono)}<span>${escaparHtml(entrada.titulo)}</span>
              </a>
            </li>`).join('')}
        </ul>
      </div>`)
    .join('');
}

// Dibuja la campana y la lista de notificaciones con los datos del servidor.
function renderizarNotificaciones() {
  const { notificaciones, noLeidas } = estado;
  elementos.contadorNotificaciones.hidden = noLeidas === 0;
  elementos.contadorNotificaciones.textContent = noLeidas > 9 ? '9+' : String(noLeidas);
  elementos.botonNotificaciones.setAttribute('aria-label', noLeidas ? `Notificaciones, ${noLeidas} sin leer` : 'Notificaciones');
  elementos.botonMarcarLeidas.disabled = noLeidas === 0;

  elementos.listaNotificaciones.innerHTML = notificaciones.length
    ? notificaciones.map((notificacion) => `
        <li>
          <button class="notificacion${notificacion.leida ? '' : ' notificacion--no-leida'}" type="button" data-notificacion="${escaparHtml(notificacion.id)}">
            <strong>${escaparHtml(notificacion.titulo)}</strong>
            <span>${escaparHtml(notificacion.mensaje)}</span>
            <time datetime="${escaparHtml(notificacion.fecha)}">${escaparHtml(formatearHace(notificacion.fecha))}</time>
          </button>
        </li>`).join('')
    : '<li class="panel-notificaciones__vacio">No tienes notificaciones.</li>';
}

// Pide las notificaciones al servidor y vuelve a dibujar la campana.
async function cargarNotificaciones() {
  try {
    const respuesta = await listarNotificaciones();
    estado.notificaciones = respuesta.datos;
    estado.noLeidas = respuesta.noLeidas;
    renderizarNotificaciones();
  } catch (error) {
    console.warn('No se pudieron cargar las notificaciones.', error);
  }
}

// Abre o cierra el panel de notificaciones.
function alternarPanelNotificaciones(abrir = elementos.panelNotificaciones.hidden) {
  elementos.panelNotificaciones.hidden = !abrir;
  elementos.botonNotificaciones.setAttribute('aria-expanded', String(abrir));
  if (abrir) cargarNotificaciones();
}

// Abre o cierra el menú lateral (móvil).
function alternarMenuLateral(abrir = !document.body.classList.contains('menu-abierto')) {
  document.body.classList.toggle('menu-abierto', abrir);
  elementos.fondoMenu.hidden = !abrir;
  elementos.botonMenu.setAttribute('aria-expanded', String(abrir));
  elementos.botonMenu.setAttribute('aria-label', abrir ? 'Cerrar menú' : 'Abrir menú');
}

// Marca una notificación como leída y abre la cita relacionada.
async function abrirNotificacion(id) {
  const notificacion = estado.notificaciones.find((item) => item.id === id);
  if (!notificacion) return;
  alternarPanelNotificaciones(false);
  try {
    if (!notificacion.leida) await marcarNotificacionLeida(id);
  } catch (error) {
    mostrarToast(error.message, 'error');
  }
  cargarNotificaciones();
  if (notificacion.citaId) navegar('detalle-cita', { id: notificacion.citaId });
}

// Marca todas las notificaciones como leídas.
async function leerTodasLasNotificaciones() {
  try {
    await marcarNotificacionesLeidas();
  } catch (error) {
    mostrarToast(error.message, 'error');
  }
  cargarNotificaciones();
}

// Dibuja el encabezado, el menú y las notificaciones.
function renderizarShell() {
  renderizarUsuario();
  renderizarMenu();
  renderizarNotificaciones();
}

// Conecta los botones del encabezado y del menú con sus acciones.
function registrarEventosDelShell() {
  elementos.botonNotificaciones.addEventListener('click', (evento) => {
    evento.stopPropagation();
    alternarPanelNotificaciones();
  });

  elementos.listaNotificaciones.addEventListener('click', (evento) => {
    const boton = evento.target.closest('[data-notificacion]');
    if (boton) abrirNotificacion(Number(boton.dataset.notificacion));
  });

  elementos.botonMarcarLeidas.addEventListener('click', leerTodasLasNotificaciones);
  elementos.botonMenu.addEventListener('click', () => alternarMenuLateral());
  elementos.fondoMenu.addEventListener('click', () => alternarMenuLateral(false));
  elementos.botonRol.addEventListener('click', (evento) => {
    evento.stopPropagation();
    alternarMenuRol();
  });
  elementos.menuRol.addEventListener('click', (evento) => {
    if (evento.target.closest('[data-accion="cerrar-sesion"]')) {
      cerrarSesion();
      location.replace('login.html');
    }
  });

  document.addEventListener('click', (evento) => {
    if (!elementos.panelNotificaciones.hidden && !evento.target.closest('.notificaciones')) {
      alternarPanelNotificaciones(false);
    }
    if (!elementos.menuRol.hidden && !evento.target.closest('.rol-actual')) alternarMenuRol(false);
  });

  document.addEventListener('keydown', (evento) => {
    if (evento.key !== 'Escape' || document.querySelector('.modal-fondo')) return;
    if (!elementos.panelNotificaciones.hidden) {
      alternarPanelNotificaciones(false);
      elementos.botonNotificaciones.focus();
    }
    if (!elementos.menuRol.hidden) {
      alternarMenuRol(false);
      elementos.botonRol.focus();
    }
    alternarMenuLateral(false);
  });
}

// Registra las rutas, dibuja el shell y empieza a cargar datos reales del servidor.
function iniciarAplicacion() {
  registrarRutas([inicio, reservarCita, reprogramarCita, diagnostico, gestionarAgenda, citasExistentes, reasignarMedico, misCitas, pagarCita, detalleCita]);
  registrarEventosDelShell();
  alCambiarRuta(() => {
    renderizarMenu();
    alternarMenuLateral(false);
    cargarNotificaciones();
    cargarCitaParaDetalle();
  });
  renderizarShell();
  iniciarNavegacion({ contenedor: elementos.vista, contexto: obtenerContexto });
  setInterval(cargarNotificaciones, INTERVALO_NOTIFICACIONES_MS);
}

if (sesionActiva) iniciarAplicacion();
