package clinicasanantonio;

import clinicasanantonio.modelo.AgendaMedica;
import clinicasanantonio.modelo.Administrador;
import clinicasanantonio.modelo.Cita;
import clinicasanantonio.modelo.CitaEvento;
import clinicasanantonio.modelo.Diagnostico;
import clinicasanantonio.modelo.Especialidad;
import clinicasanantonio.modelo.Horario;
import clinicasanantonio.modelo.Medico;
import clinicasanantonio.modelo.Paciente;
import clinicasanantonio.modelo.Pago;
import clinicasanantonio.modelo.SolicitudReembolso;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.Map;

public final class Main {

    private static final ZoneId ZONA = ZoneId.of("America/Lima");
    private static int comprobaciones = 0;

    private Main() {
    }

    private static void verificar(boolean condicion, String descripcion) {
        comprobaciones++;
        if (!condicion) {
            throw new IllegalStateException("FALLA: " + descripcion);
        }
        System.out.println("OK    " + descripcion);
    }

    public static void main(String[] args) {
        LocalDate hoy = LocalDate.now(ZONA);
        LocalDate enCincoDias = hoy.plusDays(5);

        Especialidad cardiologia = new Especialidad(1, "Cardiología", "Enfermedades cardiovasculares.");
        Administrador administradora = new Administrador(1, "Rosa", "Valdivia Campos", "33333333", "900000000",
                "rvaldivia@clinicasanantonio.pe", "Clinica2026", "Coordinadora de Admisión");

        boolean medicoRegistrado = administradora.registrarUsuarioPersonal(Map.ofEntries(
                Map.entry("tipo", "medico"), Map.entry("idUsuario", "2"), Map.entry("nombres", "Carlos"),
                Map.entry("apellidos", "Mendoza Ríos"), Map.entry("dni", "22222222"), Map.entry("telefono", "900000000"),
                Map.entry("correo", "carlos@clinicasanantonio.pe"), Map.entry("contrasena", "Clinica2026"),
                Map.entry("nroColegiatura", "045821"), Map.entry("rne", "23104"), Map.entry("titulo", "Dr."),
                Map.entry("tarifa", "150.00"), Map.entry("consultorio", "Consultorio 204 · Piso 2"),
                Map.entry("idEspecialidad", "1")));
        verificar(medicoRegistrado, "El administrador registra un médico con su agenda");

        Paciente maria = new Paciente(3, "María Fernanda", "Quispe Huamán", "11111111", "987654321",
                "mfquispe@correo.pe", "Clinica2026", LocalDate.of(1991, 4, 17), null, "F", "Rímac EPS", "Penicilina");
        Medico medico = maria.getHistorialClinico() == null ? null : administradora.getAgendasGestionadas().get(0).getMedico();
        verificar(medico != null && medico.obtenerNombreCompleto().equals("Dr. Carlos Mendoza Ríos"), "El nombre del médico incluye el título");
        verificar(medico.validarCredenciales("carlos@clinicasanantonio.pe", "Clinica2026"), "Login de dominio del médico");

        AgendaMedica agenda = administradora.getAgendasGestionadas().get(0);
        verificar(agenda.agregarHorarioAtencion(2, enCincoDias, LocalTime.of(8, 0), LocalTime.of(8, 30)), "Agrega un horario de atención futuro");
        verificar(!agenda.agregarHorarioAtencion(2, enCincoDias, LocalTime.of(8, 15), LocalTime.of(9, 0)), "Rechaza un horario que se cruza");
        verificar(agenda.agregarHorarioAtencion(2, hoy, LocalTime.of(0, 1), LocalTime.of(0, 2)), "Agrega un horario de hoy para el diagnóstico");
        Horario horarioFuturo = agenda.consultarHorario(2, enCincoDias, LocalTime.of(8, 0));
        Horario horarioDeHoy = agenda.consultarHorario(2, hoy, LocalTime.of(0, 1));

        Cita cita = new Cita(1, maria, medico, horarioFuturo, "Control de presión arterial.");
        agenda.marcarHorarioReservado(horarioFuturo.getIdHorario());
        verificar(Cita.PENDIENTE_PAGO.equals(cita.getEstado()) && cita.getFechaLimitePago().isAfter(LocalDateTime.now(ZONA)),
                "La cita nace pendiente de pago con plazo vigente");

        Pago pago = new Pago(1, "Yape", medico.getTarifa(), LocalDateTime.now(ZONA), Pago.PAGADO, "TX-ABCDEF12");
        cita.asociarPago(1, pago.getIdPago());
        verificar(Cita.CONFIRMADA.equals(cita.getEstado()) && cita.getPago().isPresent(), "El pago confirma la cita");

        cita.guardarCancelacion(1);
        verificar(Cita.CANCELADA.equals(cita.getEstado()) && cita.getFechaCancelacion() != null, "Cancelar guarda la fecha de cancelación");
        verificar(agenda.validarAgendaMedica(horarioFuturo.getIdHorario()), "Cancelar libera el horario");
        SolicitudReembolso solicitud = new SolicitudReembolso(900, pago).listarSolicitudes().get(0);
        verificar(SolicitudReembolso.PENDIENTE.equals(solicitud.getEstado()), "Faltan más de 24 h: se genera la solicitud de reembolso Pendiente");
        verificar(solicitud.aprobarSolicitud(solicitud.getIdSolicitud()) && Pago.CANCELADO.equals(pago.getEstado()), "Aprobar el reembolso cancela el pago");

        Cita atendida = new Cita(2, maria, medico, horarioDeHoy, "Dolor de cabeza.");
        atendida.actualizarEstado(2, Cita.CONFIRMADA);
        Diagnostico diagnostico = new Diagnostico(9999, "x", "Z00", "x", "x", "x", atendida).registrarDiagnostico(2, Map.of(
                "descripcion", "Cefalea tensional", "codigoCie10", "G44.2", "tratamiento", "Paracetamol 500 mg cada 8 horas."));
        verificar(Cita.ATENDIDA.equals(atendida.getEstado()) && maria.getHistorialClinico().getDiagnosticos().contains(diagnostico),
                "El diagnóstico atiende la cita y entra al historial clínico");
        verificar(Diagnostico.INDICACIONES_POR_DEFECTO.equals(diagnostico.getIndicaciones()), "Las indicaciones usan el texto por defecto");

        System.out.println();
        System.out.println("Línea de tiempo de la cita 1:");
        for (CitaEvento evento : cita.getEventos()) {
            System.out.println(" - " + evento.getDescripcion() + " (" + evento.getActor() + ")");
        }
        System.out.println();
        System.out.println("Todo correcto: " + comprobaciones + " comprobaciones.");
    }
}
