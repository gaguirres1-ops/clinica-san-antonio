package clinicasanantonio.modelo;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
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
    public static final String MOTIVO_POR_DEFECTO = "Sin motivo registrado";
    public static final long HORAS_LIMITE_PAGO = 24;
    public static final long MINUTOS_MINIMOS_PARA_PAGAR = 30;
    public static final long MINUTOS_ANTES_DE_LA_CITA = 60;

    private static final List<String> ESTADOS = List.of(PENDIENTE_PAGO, CONFIRMADA, REPROGRAMADA, ATENDIDA, CANCELADA);
    private static final List<String> ESTADOS_ACTIVOS = List.of(PENDIENTE_PAGO, CONFIRMADA, REPROGRAMADA);
    private static final String ACTOR_CAJA = "Caja virtual";
    private static final String ACTOR_ADMINISTRACION = "Administración";
    private static final Map<Integer, Cita> REGISTRO = new LinkedHashMap<>();

    private final int idCita;
    private final LocalDateTime fechaRegistro;
    private String estado;
    private LocalDateTime fechaLimitePago;
    private boolean reprogramada;
    private LocalDateTime fechaCancelacion;
    private final String motivo;
    private final Paciente paciente;
    private Medico medico;
    private Horario horario;
    private Pago pago;
    private final List<CitaEvento> eventos = new ArrayList<>();

    public Cita(int idCita, Paciente paciente, Medico medico, Horario horario, String motivo) {
        this.idCita = Validacion.entero(idCita, "idCita");
        this.paciente = Validacion.obligatorio(paciente, "paciente");
        this.medico = Validacion.obligatorio(medico, "medico");
        this.horario = Validacion.obligatorio(horario, "horario");
        this.motivo = Validacion.texto(motivo, 255, "motivo");
        if (REGISTRO.containsKey(idCita)) {
            throw new IllegalArgumentException("Ya existe la cita " + idCita + ".");
        }
        this.fechaRegistro = Validacion.ahora();
        this.fechaLimitePago = calcularFechaLimitePago(horario);
        this.estado = PENDIENTE_PAGO;
        this.reprogramada = false;
        REGISTRO.put(idCita, this);
        agregarEvento("Cita registrada desde el portal del paciente.", paciente.obtenerNombreCompleto());
    }

    static LocalDateTime calcularFechaLimitePago(Horario horario) {
        LocalDateTime ahora = Validacion.ahora();
        LocalDateTime limiteGeneral = ahora.plusHours(HORAS_LIMITE_PAGO);
        LocalDateTime limiteAntesDeLaCita = horario.getInicio().minusMinutes(MINUTOS_ANTES_DE_LA_CITA);
        LocalDateTime limiteMinimo = ahora.plusMinutes(MINUTOS_MINIMOS_PARA_PAGAR);
        LocalDateTime limite = limiteGeneral.isBefore(limiteAntesDeLaCita) ? limiteGeneral : limiteAntesDeLaCita;
        return limite.isBefore(limiteMinimo) ? limiteMinimo : limite;
    }

    static LocalDateTime calcularNuevoLimitePago(Horario horario) {
        LocalDateTime limiteMinimo = Validacion.ahora().plusMinutes(MINUTOS_MINIMOS_PARA_PAGAR);
        LocalDateTime unDiaAntes = horario.getInicio().minusHours(HORAS_LIMITE_PAGO);
        return unDiaAntes.isBefore(limiteMinimo) ? limiteMinimo : unDiaAntes;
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

    private void agregarEvento(String descripcion, String actor) {
        int siguiente = eventos.size() + 1;
        eventos.add(new CitaEvento(siguiente, this, descripcion, actor));
    }

    private boolean esActiva() {
        return ESTADOS_ACTIVOS.contains(estado);
    }

    private boolean esFutura() {
        return horario.getInicio().isAfter(Validacion.ahora());
    }

    boolean admiteDiagnostico() {
        return (CONFIRMADA.equals(estado) || REPROGRAMADA.equals(estado))
                && !horario.getFecha().isAfter(Validacion.hoy());
    }

    void registrarAtencion(String actor) {
        this.estado = ATENDIDA;
        agregarEvento("Atención registrada con diagnóstico.", actor);
    }

    private boolean cruzaConOtraCitaActiva(Paciente paciente, Horario otroHorario) {
        return REGISTRO.values().stream().anyMatch(cita -> cita.paciente == paciente && cita.esActiva()
                && cita.horario.getFecha().equals(otroHorario.getFecha())
                && cita.horario.getHoraInicio().equals(otroHorario.getHoraInicio()));
    }

    public int getIdCita() {
        return idCita;
    }

    public LocalDateTime getFechaRegistro() {
        return fechaRegistro;
    }

    public String getEstado() {
        return estado;
    }

    public LocalDateTime getFechaLimitePago() {
        return fechaLimitePago;
    }

    public boolean isReprogramada() {
        return reprogramada;
    }

    public LocalDateTime getFechaCancelacion() {
        return fechaCancelacion;
    }

    public String getMotivo() {
        return motivo;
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

    public List<CitaEvento> getEventos() {
        return Collections.unmodifiableList(eventos);
    }

    public boolean insertarCita(int idPaciente, int idMedico, int idHorario) {
        return insertarCita(idPaciente, idMedico, idHorario, MOTIVO_POR_DEFECTO);
    }

    public boolean insertarCita(int idPaciente, int idMedico, int idHorario, String motivo) {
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
        try {
            new Cita(Validacion.siguienteId(REGISTRO), pacienteSolicitante, medicoSolicitado, horarioElegido, motivo);
            agenda.marcarHorarioReservado(idHorario);
            return true;
        } catch (IllegalArgumentException error) {
            return false;
        }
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
            cita.fechaCancelacion = Validacion.ahora();
        }
    }

    public boolean actualizarDatosCita(int idCita, int idHorarioNuevo) {
        Cita cita = buscar(idCita);
        AgendaMedica agendaNueva = AgendaMedica.buscarPorHorario(idHorarioNuevo);
        if (cita == null || agendaNueva == null || !agendaNueva.validarAgendaMedica(idHorarioNuevo)) {
            return false;
        }
        Medico medicoNuevo = agendaNueva.getMedico();
        if (!medicoNuevo.estaActivo() || !cita.medico.comparteEspecialidadCon(medicoNuevo)) {
            return false;
        }
        Horario horarioNuevo = agendaNueva.buscarHorario(idHorarioNuevo);
        Horario horarioAnterior = cita.horario;
        AgendaMedica.buscar(cita.medico.getIdUsuario())
                .liberarHorario(cita.medico.getIdUsuario(), horarioAnterior.getFecha(), horarioAnterior.getHoraInicio());
        agendaNueva.marcarHorarioReservado(idHorarioNuevo);
        cita.medico = medicoNuevo;
        cita.horario = horarioNuevo;
        if (cita.pago == null) {
            cita.fechaLimitePago = calcularNuevoLimitePago(horarioNuevo);
        }
        cita.agregarEvento("Cita reprogramada del " + Validacion.formatoFechaHora(horarioAnterior.getInicio())
                + " al " + Validacion.formatoFechaHora(horarioNuevo.getInicio())
                + ". Se liberó el horario anterior y se reservó el nuevo.", cita.paciente.obtenerNombreCompleto());
        return true;
    }

    public boolean actualizarMedico(int idCita, int idMedicoNuevo) {
        Cita cita = buscar(idCita);
        Medico medicoNuevo = Medico.buscar(idMedicoNuevo);
        AgendaMedica agendaNueva = AgendaMedica.buscar(idMedicoNuevo);
        if (cita == null || medicoNuevo == null || agendaNueva == null || !medicoNuevo.estaActivo()
                || !cita.esActiva() || !cita.esFutura() || medicoNuevo == cita.medico
                || !cita.medico.comparteEspecialidadCon(medicoNuevo)) {
            return false;
        }
        Horario horarioActual = cita.horario;
        Horario horarioEquivalente;
        try {
            horarioEquivalente = agendaNueva.consultarHorario(idMedicoNuevo, horarioActual.getFecha(), horarioActual.getHoraInicio());
        } catch (NoSuchElementException error) {
            return false;
        }
        if (!horarioEquivalente.estaDisponible()) {
            return false;
        }
        Medico medicoSaliente = cita.medico;
        agendaNueva.actualizarAgenda(medicoSaliente.getIdUsuario(), idMedicoNuevo, horarioActual.getFecha(), horarioActual.getHoraInicio());
        cita.medico = medicoNuevo;
        cita.horario = horarioEquivalente;
        cita.agregarEvento("Médico reasignado de " + medicoSaliente.obtenerNombreCompleto() + " a "
                + medicoNuevo.obtenerNombreCompleto() + ".", ACTOR_ADMINISTRACION);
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
        cita.fechaCancelacion = Validacion.ahora();
        AgendaMedica.buscar(cita.medico.getIdUsuario())
                .liberarHorario(cita.medico.getIdUsuario(), cita.horario.getFecha(), cita.horario.getHoraInicio());
        boolean conReembolso = SolicitudReembolso.generarSiCorresponde(cita.pago);
        cita.agregarEvento(conReembolso
                ? "Cita cancelada. Horario liberado y solicitud de reembolso generada en estado Pendiente."
                : "Cita cancelada. Horario liberado.", cita.paciente.obtenerNombreCompleto());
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
        AgendaMedica agenda = AgendaMedica.buscarPorHorario(idHorarioNuevo);
        if (agenda == null || !agenda.validarAgendaMedica(idHorarioNuevo)) {
            return false;
        }
        Medico destino = agenda.getMedico();
        return destino.estaActivo()
                && cita.medico.comparteEspecialidadCon(destino)
                && agenda.buscarHorario(idHorarioNuevo).getFecha().isAfter(cita.horario.getFecha());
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
        boolean pagadoATiempo = Pago.PAGADO.equals(pagoAsociado.getEstado())
                && !Validacion.ahora().isAfter(cita.fechaLimitePago);
        if (PENDIENTE_PAGO.equals(cita.estado) && pagadoATiempo) {
            cita.estado = CONFIRMADA;
        }
        cita.agregarEvento("Pago confirmado con " + pagoAsociado.getMetodoPago() + ". Estado: " + cita.estado + ".", ACTOR_CAJA);
    }
}
