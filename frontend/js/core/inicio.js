// Panel de inicio de cada rol.
// Paciente: próxima cita y accesos rápidos. Médico: citas por atender. Administrador: resumen de agenda y citas.

import { ESTADOS_CITA, ESTADOS_HORARIO, codigoCita } from './dominio.js';
import { esFuturo, formatearFecha, hoyISO, sumarDias } from './fechas.js';
import { construirHash } from './navigation.js';
import { listarCitas, listarCitasPorAtender, listarHorarios, listarMedicos } from './servicios.js';
import {
  escaparHtml,
  formatearMoneda,
  icono,
  insigniaEstado,
  renderizarAvatarMedico,
  renderizarCargando,
  renderizarEncabezado,
  renderizarErrorDeCarga,
  renderizarListaCitas,
  renderizarVacio,
} from './ui.js';

const LIMITE_FILAS = 6;
const LIMITE_MIS_CITAS = 8;
const TODAS_LAS_ESPECIALIDADES = '';

const SERVICIOS = [
  { icono: 'calendarioMas', titulo: 'Citas en línea', detalle: 'Agenda tu consulta en minutos.' },
  { icono: 'usuarios', titulo: 'Especialistas', detalle: 'Médicos altamente calificados.' },
  { icono: 'dinero', titulo: 'Pago seguro', detalle: 'Diversos métodos de pago.' },
  { icono: 'campana', titulo: 'Notificaciones', detalle: 'Recibe recordatorios de tus citas.' },
];

// Dibuja un indicador numérico del panel de administración.
function renderizarIndicador({ iconoIndicador, etiqueta, valor, variante = '' }) {
  return `
    <article class="indicador${variante ? ` indicador--${variante}` : ''}">
      <span class="indicador__icono">${icono(iconoIndicador)}</span>
      <div>
        <p class="indicador__etiqueta">${escaparHtml(etiqueta)}</p>
        <p class="indicador__valor">${escaparHtml(valor)}</p>
      </div>
    </article>`;
}

// Dibuja un panel con una lista de citas.
function renderizarSeccionCitas({ titulo, citas, mostrar, vacio }) {
  return `
    <section class="panel">
      <header class="panel__cabecera">
        <h2 class="panel__titulo">${escaparHtml(titulo)}</h2>
      </header>
      ${citas.length ? renderizarListaCitas(citas.slice(0, LIMITE_FILAS), { mostrar }) : renderizarVacio(vacio)}
    </section>`;
}

// Dibuja los filtros por especialidad.
function renderizarFiltros(especialidades, filtroActivo) {
  const opciones = [TODAS_LAS_ESPECIALIDADES, ...especialidades];
  return `
    <div class="filtros" role="group" aria-label="Filtrar por especialidad">
      ${opciones.map((nombre) => `<button class="filtro" type="button" data-filtro="${escaparHtml(nombre)}" aria-pressed="${nombre === filtroActivo}">${escaparHtml(nombre || 'Todos')}</button>`).join('')}
    </div>`;
}

// Dibuja la tarjeta de un especialista.
function renderizarTarjetaMedico(medico, destino) {
  return `
    <article class="tarjeta-especialista">
      <div class="tarjeta-especialista__foto">${renderizarAvatarMedico(medico, 'completo')}</div>
      <div class="tarjeta-especialista__cuerpo">
        <span class="tarjeta-especialista__especialidad">${escaparHtml(medico.especialidad?.nombre ?? '')}</span>
        <h3 class="tarjeta-especialista__nombre">${escaparHtml(medico.nombre)}</h3>
        <span class="tarjeta-especialista__cmp">CMP ${escaparHtml(medico.cmp)}</span>
        <div class="tarjeta-especialista__pie">
          <div class="tarjeta-especialista__precio"><small>Consulta</small><b>${escaparHtml(formatearMoneda(medico.tarifa))}</b></div>
          <a class="boton boton--suave boton--pequeno" href="${construirHash(destino.ruta, { medico: medico.id })}">${escaparHtml(destino.texto)}${icono('calendario')}</a>
        </div>
      </div>
    </article>`;
}

// Dibuja la sección de especialistas con su filtro.
function renderizarEspecialistas(medicos, filtroActivo, destino) {
  const especialidades = [...new Set(medicos.map((medico) => medico.especialidad?.nombre).filter(Boolean))];
  const visibles = medicos.filter((medico) => !filtroActivo || medico.especialidad?.nombre === filtroActivo);
  return `
    <section class="especialistas" id="especialistas" aria-labelledby="tituloEspecialistas">
      <header class="bloque__cabecera">
        <h2 class="bloque__titulo" id="tituloEspecialistas">Nuestros especialistas</h2>
        ${renderizarFiltros(especialidades, filtroActivo)}
      </header>
      <div class="especialistas__rejilla">${visibles.map((medico) => renderizarTarjetaMedico(medico, destino)).join('')}</div>
    </section>`;
}

// Dibuja la portada y los servicios del paciente.
function renderizarPortadaPaciente() {
  return `
    <section class="portada" aria-labelledby="tituloPortada">
      <div class="portada__texto">
        <span class="portada__etiqueta">Cuidamos tu salud</span>
        <h1 class="portada__titulo" id="tituloPortada">Tu salud,<br><span>nuestra prioridad</span></h1>
        <p class="portada__lema">Agenda tu cita médica de forma rápida, segura y desde donde estés.</p>
        <div class="portada__acciones">
          <a class="boton boton--primario" href="${construirHash('reservar-cita')}">${icono('calendario')}Reservar cita${icono('flechaDerecha')}</a>
          <button class="boton boton--secundario" type="button" data-accion="ver-especialistas">${icono('estetoscopio')}Ver especialistas</button>
        </div>
      </div>
      <div class="portada__foto" role="img" aria-label="Médica sonriendo frente a la fachada de la Clínica San Antonio"></div>
    </section>
    <section class="servicios" aria-label="Servicios">
      ${SERVICIOS.map((servicio) => `
        <article class="servicio">
          <span class="servicio__icono">${icono(servicio.icono)}</span>
          <h3>${escaparHtml(servicio.titulo)}</h3>
          <p>${escaparHtml(servicio.detalle)}</p>
        </article>`).join('')}
    </section>`;
}

// Dibuja la lista «Mis citas» del paciente.
function renderizarMisCitas(citas) {
  if (!citas.length) {
    return `
      <section class="panel mis-citas">
        <header class="panel__cabecera"><h2 class="panel__titulo">Mis citas</h2></header>
        ${renderizarVacio({ titulo: 'Aún no tienes citas registradas', accion: `<a class="boton boton--primario boton--pequeno" href="${construirHash('reservar-cita')}">Registrar cita</a>` })}
      </section>`;
  }
  return `
    <section class="panel mis-citas" aria-labelledby="tituloMisCitas">
      <header class="panel__cabecera">
        <h2 class="panel__titulo" id="tituloMisCitas">Mis citas</h2>
        <a class="boton boton--primario boton--pequeno" href="${construirHash('reservar-cita')}">${icono('calendarioMas')}Nueva cita</a>
      </header>
      <ul class="mis-citas__lista">
        ${citas.slice(0, LIMITE_MIS_CITAS).map((cita) => `
          <li>
            <a class="mis-citas__fila" href="${construirHash('detalle-cita', { id: cita.id })}">
              ${renderizarAvatarMedico(cita.medico, 'lista')}
              <span class="mis-citas__info">
                <strong>${escaparHtml(cita.medico?.nombre ?? '')}</strong>
                <small>${escaparHtml(cita.medico?.especialidad?.nombre ?? '')} · <span class="codigo">${escaparHtml(codigoCita(cita.id))}</span></small>
              </span>
              <span class="mis-citas__fecha">${icono('calendario')}${escaparHtml(formatearFecha(cita.fecha))} · ${escaparHtml(cita.hora)}</span>
              ${insigniaEstado(cita.estado)}
              <span class="mis-citas__ver">Ver detalle${icono('chevronDerecha')}</span>
            </a>
          </li>`).join('')}
      </ul>
    </section>`;
}

// Arma la portada del paciente con especialistas y sus citas.
function renderizarInicioPaciente({ medicos, citas }, filtroActivo) {
  return `
    ${renderizarPortadaPaciente()}
    ${renderizarEspecialistas(medicos, filtroActivo, { ruta: 'reservar-cita', texto: 'Reservar' })}
    ${renderizarMisCitas(citas.filter((cita) => cita.estado !== ESTADOS_CITA.CANCELADA))}`;
}

// Arma el inicio del médico con las citas por atender y las próximas.
function renderizarInicioMedico({ porAtender, activasFuturas }) {
  const idsPorAtender = new Set(porAtender.map((cita) => cita.id));
  const proximas = activasFuturas.filter((cita) => !idsPorAtender.has(cita.id));

  return `
    ${renderizarEncabezado({ titulo: 'Citas por atender', conMigas: false })}
    <div class="rejilla-inicio">
      ${renderizarSeccionCitas({
    titulo: 'Citas para atender hoy',
    citas: porAtender,
    mostrar: 'paciente',
    vacio: { iconoVacio: 'check', titulo: 'No tienes citas por atender hoy' },
  })}
      ${renderizarSeccionCitas({
    titulo: 'Próximas citas pendientes',
    citas: proximas,
    mostrar: 'paciente',
    vacio: { titulo: 'No hay pacientes programados' },
  })}
    </div>`;
}

// Arma el panel del administrador con indicadores, citas y especialistas.
function renderizarInicioAdministrador({ medicos, activasFuturas, recientes, horarios }, filtroActivo) {
  const pendientesDePago = activasFuturas.filter((cita) => cita.estado === ESTADOS_CITA.PENDIENTE_PAGO);
  const horariosFuturos = horarios.filter((horario) => horario.estado !== ESTADOS_HORARIO.BLOQUEADO && esFuturo(horario.fecha, horario.hora));
  const ocupados = horariosFuturos.filter((horario) => horario.estado === ESTADOS_HORARIO.OCUPADO).length;
  const porcentaje = horariosFuturos.length ? (ocupados / horariosFuturos.length) * 100 : 0;
  const ocupacion = ocupados > 0 && porcentaje < 1 ? '<1' : Math.round(porcentaje);

  return `
    ${renderizarEncabezado({ titulo: 'Panel de administración', conMigas: false })}
    <div class="indicadores">
      ${renderizarIndicador({ iconoIndicador: 'calendario', etiqueta: 'Citas programadas', valor: String(activasFuturas.length) })}
      ${renderizarIndicador({ iconoIndicador: 'dinero', etiqueta: 'Pendientes de pago', valor: String(pendientesDePago.length), variante: pendientesDePago.length ? 'alerta' : '' })}
      ${renderizarIndicador({ iconoIndicador: 'estetoscopio', etiqueta: 'Médicos activos', valor: String(medicos.length) })}
      ${renderizarIndicador({ iconoIndicador: 'grafico', etiqueta: 'Ocupación de agenda (28 días)', valor: `${ocupacion} %` })}
    </div>
    <div class="rejilla-inicio">
      ${renderizarSeccionCitas({
        titulo: 'Próximas citas',
        citas: activasFuturas,
        mostrar: 'ambos',
        vacio: { titulo: 'No hay citas programadas' },
      })}
      ${renderizarSeccionCitas({
        titulo: 'Actividad reciente',
        citas: recientes,
        mostrar: 'ambos',
        vacio: { iconoVacio: 'pulso', titulo: 'Sin actividad registrada' },
      })}
    </div>
    ${renderizarEspecialistas(medicos, filtroActivo, { ruta: 'gestionar-agenda', texto: 'Agenda' })}`;
}

const VISTAS_POR_ROL = {
  paciente: renderizarInicioPaciente,
  medico: renderizarInicioMedico,
  administrador: renderizarInicioAdministrador,
};

// Descarga del servidor solo los datos que necesita el inicio de cada rol.
const CARGADORES_POR_ROL = {
  async paciente() {
    const [medicos, citas] = await Promise.all([listarMedicos(), listarCitas()]);
    return { medicos, citas };
  },
  async medico() {
    const [porAtender, activasFuturas] = await Promise.all([listarCitasPorAtender(), listarCitas({ activas: true, futuras: true })]);
    return { porAtender, activasFuturas };
  },
  async administrador() {
    const [medicos, activasFuturas, recientes] = await Promise.all([
      listarMedicos(),
      listarCitas({ activas: true, futuras: true }),
      listarCitas({ orden: 'desc' }),
    ]);
    const agendas = await Promise.all(medicos.map((medico) => listarHorarios(medico.id, { desde: hoyISO(), hasta: sumarDias(hoyISO(), 27) })));
    recientes.sort((a, b) => b.creadaEn.localeCompare(a.creadaEn));
    return { medicos, activasFuturas, recientes, horarios: agendas.flat() };
  },
};

export default {
  id: 'inicio',
  titulo: 'Inicio',
  icono: 'inicio',
  roles: ['paciente', 'medico', 'administrador'],
  seccion: 'General',
  montar(contenedor, contexto) {
    let filtroActivo = TODAS_LAS_ESPECIALIDADES;
    let datos = null;
    let montado = true;

    const renderizar = () => {
      contenedor.innerHTML = VISTAS_POR_ROL[contexto.rol](datos, filtroActivo);
    };

    contenedor.addEventListener('click', (evento) => {
      const filtro = evento.target.closest('[data-filtro]');
      if (filtro) {
        filtroActivo = filtro.dataset.filtro;
        renderizar();
        contenedor.querySelector(`[data-filtro="${CSS.escape(filtroActivo)}"]`)?.focus();
        return;
      }
      if (evento.target.closest('[data-accion="ver-especialistas"]')) {
        contenedor.querySelector('#especialistas')?.scrollIntoView({ behavior: 'smooth' });
      }
    });

    contenedor.innerHTML = renderizarCargando('Cargando tu información…');
    CARGADORES_POR_ROL[contexto.rol]()
      .then((resultado) => {
        if (!montado) return;
        datos = resultado;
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
