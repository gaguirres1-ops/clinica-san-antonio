package clinicasanantonio.modelo;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

public final class AgendaMedica {

    private static final Map<Integer, AgendaMedica> REGISTRO = new LinkedHashMap<>();

    private final int idAgenda;
    private final Medico medico;
    private final List<Horario> horarios = new ArrayList<>();

    public AgendaMedica(int idAgenda, Medico medico, Administrador administrador) {
        this.idAgenda = Validacion.entero(idAgenda, "idAgenda");
        this.medico = Validacion.obligatorio(medico, "medico");
        Validacion.obligatorio(administrador, "administrador");
        if (REGISTRO.containsKey(medico.getIdUsuario())) {
            throw new IllegalArgumentException("El médico " + medico.getIdUsuario() + " ya tiene una agenda.");
        }
        if (REGISTRO.values().stream().anyMatch(agenda -> agenda.idAgenda == idAgenda)) {
            throw new IllegalArgumentException("Ya existe la agenda " + idAgenda + ".");
        }
        REGISTRO.put(medico.getIdUsuario(), this);
        administrador.agregarAgendaGestionada(this);
    }

    static AgendaMedica buscar(int idMedico) {
        return REGISTRO.get(idMedico);
    }

    Horario buscarHorario(int idHorario) {
        return horarios.stream().filter(horario -> horario.getIdHorario() == idHorario).findFirst().orElse(null);
    }

    static AgendaMedica buscarPorHorario(int idHorario) {
        return REGISTRO.values().stream()
                .filter(agenda -> agenda.buscarHorario(idHorario) != null)
                .findFirst()
                .orElse(null);
    }

    private static AgendaMedica exigir(int idMedico) {
        AgendaMedica agenda = buscar(idMedico);
        if (agenda == null) {
            throw new NoSuchElementException("El médico " + idMedico + " no tiene agenda.");
        }
        return agenda;
    }

    public int getIdAgenda() {
        return idAgenda;
    }

    public Medico getMedico() {
        return medico;
    }

    public List<Horario> getHorarios() {
        return Collections.unmodifiableList(horarios);
    }

    public AgendaMedica obtenerAgenda(int idMedico) {
        return exigir(idMedico);
    }

    public List<Horario> obtenerHorariosLibres(int idMedico) {
        return exigir(idMedico).horarios.stream()
                .filter(Horario::estaDisponible)
                .sorted(Comparator.comparing(Horario::getInicio))
                .toList();
    }

    public Horario consultarHorario(int idMedico, LocalDate fecha, LocalTime hora) {
        return exigir(idMedico).horarios.stream()
                .filter(horario -> horario.getFecha().equals(fecha) && horario.getHoraInicio().equals(hora))
                .findFirst()
                .orElseThrow(() -> new NoSuchElementException("No hay horario el " + fecha + " a las " + hora + "."));
    }

    public boolean validarAgendaMedica(int idHorario) {
        Horario horario = buscarHorario(idHorario);
        return horario != null && horario.estaDisponible();
    }

    public void marcarHorarioReservado(int idHorario) {
        if (!validarAgendaMedica(idHorario)) {
            throw new IllegalStateException("El horario " + idHorario + " no está disponible en esta agenda.");
        }
        buscarHorario(idHorario).cambiarEstado(Horario.OCUPADO);
    }

    public void liberarHorario(int idMedico, LocalDate fecha, LocalTime hora) {
        consultarHorario(idMedico, fecha, hora).cambiarEstado(Horario.DISPONIBLE);
    }

    public void actualizarAgenda(int idMedicoAnterior, int idMedicoNuevo, LocalDate fecha, LocalTime hora) {
        AgendaMedica agendaAnterior = exigir(idMedicoAnterior);
        AgendaMedica agendaNueva = exigir(idMedicoNuevo);
        Horario destino = agendaNueva.consultarHorario(idMedicoNuevo, fecha, hora);
        if (!destino.estaDisponible()) {
            throw new IllegalStateException("El médico " + idMedicoNuevo + " no está disponible el " + fecha + " a las " + hora + ".");
        }
        agendaAnterior.liberarHorario(idMedicoAnterior, fecha, hora);
        agendaNueva.marcarHorarioReservado(destino.getIdHorario());
    }

    public boolean agregarHorarioAtencion(int idMedico, LocalDate fecha, LocalTime horaInicio, LocalTime horaFin) {
        AgendaMedica agenda = buscar(idMedico);
        if (agenda == null || fecha == null || horaInicio == null || horaFin == null) {
            return false;
        }
        boolean solapado = agenda.horarios.stream().anyMatch(horario -> horario.getFecha().equals(fecha)
                && horario.getHoraInicio().isBefore(horaFin) && horaInicio.isBefore(horario.getHoraFin()));
        if (fecha.isBefore(Validacion.hoy()) || solapado) {
            return false;
        }
        try {
            agenda.horarios.add(new Horario(Horario.siguienteId(), fecha, horaInicio, horaFin));
            return true;
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    public boolean eliminarHorarioAtencion(int idHorario) {
        Horario horario = buscarHorario(idHorario);
        if (horario == null || !Horario.DISPONIBLE.equals(horario.getEstado())) {
            return false;
        }
        horarios.remove(horario);
        Horario.retirar(horario);
        return true;
    }
}
