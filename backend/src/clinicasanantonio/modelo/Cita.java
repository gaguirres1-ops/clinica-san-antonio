package clinicasanantonio.modelo;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Optional;
import java.util.stream.Stream;

public final class Cita {

    public static final String PENDIENTE_PAGO = "Pendiente de pago";
    public static final String CONFIRMADA = "Confirmada";
    public static final String REPROGRAMADA = "Reprogramada";
    public static final String ATENDIDA = "Atendida";
    public static final String CANCELADA = "Cancelada";
    public static final long HORAS_LIMITE_PAGO = 24;

    private static final List<String> ESTADOS = List.of(PENDIENTE_PAGO, CONFIRMADA, REPROGRAMADA, ATENDIDA, CANCELADA);
    private static final List<String> ESTADOS_ACTIVOS = List.of(PENDIENTE_PAGO, CONFIRMADA, REPROGRAMADA);
    private static final Map<Integer, Cita> REGISTRO = new LinkedHashMap<>();

    private final int idCita;
    private final LocalDate fechaRegistro;
    private String estado;
    private LocalDate fechaLimitePago;
    private boolean reprogramada;
    private LocalDate fechaCancelacion;
    private final Paciente paciente;
    private Medico medico;
    private Horario horario;
    private Pago pago;

    public Cita(int idCita, Paciente paciente, Medico medico, Horario horario) {
        this.idCita = Validacion.entero(idCita, "idCita");
        this.paciente = Validacion.obligatorio(paciente, "paciente");
        this.medico = Validacion.obligatorio(medico, "medico");
        this.horario = Validacion.obligatorio(horario, "horario");
        if (REGISTRO.containsKey(idCita)) {
            throw new IllegalArgumentException("Ya existe la cita " + idCita + ".");
        }
        this.fechaRegistro = LocalDate.now();
        this.fechaLimitePago = fechaRegistro.plusDays(HORAS_LIMITE_PAGO / 24);
        this.estado = PENDIENTE_PAGO;
        this.reprogramada = false;
        REGISTRO.put(idCita, this);
    }

    static Cita buscar(int idCita) {
        return REGISTRO.get(idCita);
    }

    static Cita buscarPorPago(Pago pago) {
        return REGISTRO.values().stream().filter(cita -> cita.pago == pago).findFirst().orElse(null);
    }

    private static Cita exigir(int idCita) {
        Cita cita = buscar(idCita);
        if (cita == null) {
            throw new NoSuchElementException("No existe la cita " + idCita + ".");
        }
        return cita;
    }

    private static List<Cita> ordenadas(Stream<Cita> citas) {
        return citas.sorted(Comparator.comparing((Cita cita) -> cita.horario.getInicio())).toList();
    }

    private boolean esActiva() {
        return ESTADOS_ACTIVOS.contains(estado);
    }

    private boolean esFutura() {
        return horario.getInicio().isAfter(LocalDateTime.now());
    }

    boolean admiteDiagnostico() {
        return (CONFIRMADA.equals(estado) || REPROGRAMADA.equals(estado))
                && !horario.getFecha().isAfter(LocalDate.now());
    }

    private boolean cruzaConOtraCitaActiva(Paciente paciente, Horario otroHorario) {
        return REGISTRO.values().stream().anyMatch(cita -> cita.paciente == paciente && cita.esActiva()
                && cita.horario.getFecha().equals(otroHorario.getFecha())
                && cita.horario.getHoraInicio().equals(otroHorario.getHoraInicio()));
    }

    public int getIdCita() {
        return idCita;
    }

    public LocalDate getFechaRegistro() {
        return fechaRegistro;
    }

    public String getEstado() {
        return estado;
    }

    public LocalDate getFechaLimitePago() {
        return fechaLimitePago;
    }

    public boolean isReprogramada() {
        return reprogramada;
    }

    public LocalDate getFechaCancelacion() {
        return fechaCancelacion;
    }

    public Paciente getPaciente() {
        return paciente;
    }

    public Medico getMedico() {
        return medico;
    }

    public Horario getHorario() {
        return horario;
    }

    public Optional<Pago> getPago() {
        return Optional.ofNullable(pago);
    }

    public boolean insertarCita(int idPaciente, int idMedico, int idHorario) {
        Paciente pacienteSolicitante = Paciente.buscar(idPaciente);
        Medico medicoSolicitado = Medico.buscar(idMedico);
        AgendaMedica agenda = AgendaMedica.buscar(idMedico);
        if (pacienteSolicitante == null || medicoSolicitado == null || agenda == null
                || !pacienteSolicitante.estaActivo() || !medicoSolicitado.estaActivo()) {
            return false;
        }
        if (!agenda.validarAgendaMedica(idHorario)) {
            return false;
        }
        Horario horarioElegido = agenda.buscarHorario(idHorario);
        if (cruzaConOtraCitaActiva(pacienteSolicitante, horarioElegido)) {
            return false;
        }
        agenda.marcarHorarioReservado(idHorario);
        new Cita(Validacion.siguienteId(REGISTRO), pacienteSolicitante, medicoSolicitado, horarioElegido);
        return true;
    }

    public Cita consultarCita(int idCita) {
        return exigir(idCita);
    }

    public String obtenerEstado(int idCita) {
        return exigir(idCita).estado;
    }

    public void actualizarEstado(int idCita, String estado) {
        if (!ESTADOS.contains(estado)) {
            throw new IllegalArgumentException("Estado de cita no válido: " + estado + ".");
        }
        Cita cita = exigir(idCita);
        cita.estado = estado;
        if (CANCELADA.equals(estado) && cita.fechaCancelacion == null) {
            cita.fechaCancelacion = LocalDate.now();
        }
    }

    public boolean actualizarDatosCita(int idCita, int idHorarioNuevo) {
        Cita cita = buscar(idCita);
        if (cita == null) {
            return false;
        }
        AgendaMedica agenda = AgendaMedica.buscar(cita.medico.getIdUsuario());
        if (agenda == null || !agenda.validarAgendaMedica(idHorarioNuevo)) {
            return false;
        }
        Horario horarioNuevo = agenda.buscarHorario(idHorarioNuevo);
        agenda.liberarHorario(cita.medico.getIdUsuario(), cita.horario.getFecha(), cita.horario.getHoraInicio());
        agenda.marcarHorarioReservado(idHorarioNuevo);
        cita.horario = horarioNuevo;
        return true;
    }

    public boolean actualizarMedico(int idCita, int idMedicoNuevo) {
        Cita cita = buscar(idCita);
        Medico medicoNuevo = Medico.buscar(idMedicoNuevo);
        AgendaMedica agendaNueva = AgendaMedica.buscar(idMedicoNuevo);
        if (cita == null || medicoNuevo == null || agendaNueva == null || !medicoNuevo.estaActivo()
                || !cita.esActiva() || !cita.esFutura() || medicoNuevo == cita.medico) {
            return false;
        }
        LocalDate fecha = cita.horario.getFecha();
        Horario horarioEquivalente;
        try {
            horarioEquivalente = agendaNueva.consultarHorario(idMedicoNuevo, fecha, cita.horario.getHoraInicio());
        } catch (NoSuchElementException error) {
            return false;
        }
        if (!horarioEquivalente.estaDisponible()) {
            return false;
        }
        agendaNueva.actualizarAgenda(cita.medico.getIdUsuario(), idMedicoNuevo, fecha, cita.horario.getHoraInicio());
        cita.medico = medicoNuevo;
        cita.horario = horarioEquivalente;
        return true;
    }

    public void registrarCambio(int idCita) {
        Cita cita = exigir(idCita);
        cita.reprogramada = true;
        cita.estado = REPROGRAMADA;
    }

    public void guardarCancelacion(int idCita) {
        Cita cita = exigir(idCita);
        if (!validarCancelacion(idCita)) {
            throw new IllegalStateException("La cita " + idCita + " no puede cancelarse.");
        }
        cita.estado = CANCELADA;
        cita.fechaCancelacion = LocalDate.now();
        AgendaMedica agenda = AgendaMedica.buscar(cita.medico.getIdUsuario());
        agenda.liberarHorario(cita.medico.getIdUsuario(), cita.horario.getFecha(), cita.horario.getHoraInicio());
    }

    public List<Cita> listarCitas() {
        return ordenadas(REGISTRO.values().stream());
    }

    public List<Cita> listarCitasPaciente(int idPaciente) {
        return ordenadas(REGISTRO.values().stream().filter(cita -> cita.paciente.getIdUsuario() == idPaciente));
    }

    public List<Cita> listarCitasMedico(int idMedico) {
        return ordenadas(REGISTRO.values().stream().filter(cita -> cita.medico.getIdUsuario() == idMedico));
    }

    public List<Cita> buscarCitas(Map<String, String> criterios) {
        if (criterios == null || criterios.isEmpty()) {
            return listarCitas();
        }
        Integer idPaciente = criterios.containsKey("idPaciente") ? Validacion.enteroDe(criterios, "idPaciente") : null;
        Integer idMedico = criterios.containsKey("idMedico") ? Validacion.enteroDe(criterios, "idMedico") : null;
        String estadoBuscado = criterios.get("estado");
        LocalDate fecha = criterios.containsKey("fecha") ? LocalDate.parse(criterios.get("fecha")) : null;
        return ordenadas(REGISTRO.values().stream()
                .filter(cita -> idPaciente == null || cita.paciente.getIdUsuario() == idPaciente)
                .filter(cita -> idMedico == null || cita.medico.getIdUsuario() == idMedico)
                .filter(cita -> estadoBuscado == null || cita.estado.equals(estadoBuscado))
                .filter(cita -> fecha == null || cita.horario.getFecha().equals(fecha)));
    }

    public boolean validarReprogramacion(int idCita, int idHorarioNuevo) {
        Cita cita = buscar(idCita);
        if (cita == null || !cita.esActiva() || !cita.esFutura() || cita.reprogramada) {
            return false;
        }
        AgendaMedica agenda = AgendaMedica.buscar(cita.medico.getIdUsuario());
        if (agenda == null || !agenda.validarAgendaMedica(idHorarioNuevo)) {
            return false;
        }
        return agenda.buscarHorario(idHorarioNuevo).getFecha().isAfter(cita.horario.getFecha());
    }

    public boolean validarCancelacion(int idCita) {
        Cita cita = buscar(idCita);
        return cita != null && cita.esActiva() && cita.esFutura();
    }

    public void asociarPago(int idCita, int idPago) {
        Cita cita = exigir(idCita);
        Pago pagoAsociado = Pago.buscar(idPago);
        if (pagoAsociado == null) {
            throw new NoSuchElementException("No existe el pago " + idPago + ".");
        }
        if (cita.pago != null) {
            throw new IllegalStateException("La cita " + idCita + " ya tiene un pago asociado.");
        }
        cita.pago = pagoAsociado;
        boolean pagadoAtiempo = Pago.PAGADO.equals(pagoAsociado.getEstado())
                && !LocalDate.now().isAfter(cita.fechaLimitePago);
        if (PENDIENTE_PAGO.equals(cita.estado) && pagadoAtiempo) {
            cita.estado = CONFIRMADA;
        }
    }
}
