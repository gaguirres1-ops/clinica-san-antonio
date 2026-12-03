package clinicasanantonio.modelo;

import java.time.LocalDateTime;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.stream.Stream;

public final class Diagnostico {

    public static final String INDICACIONES_POR_DEFECTO = "Sin indicaciones adicionales.";
    public static final String OBSERVACIONES_POR_DEFECTO = "Sin observaciones.";

    private final int idDiagnostico;
    private final String descripcion;
    private final String codigoCie10;
    private final String tratamiento;
    private final String indicaciones;
    private final String informacionClinica;
    private final LocalDateTime fechaRegistro;
    private final Cita cita;

    public Diagnostico(int idDiagnostico, String descripcion, String codigoCie10, String tratamiento,
                String indicaciones, String informacionClinica, Cita cita) {
        this.idDiagnostico = Validacion.entero(idDiagnostico, "idDiagnostico");
        this.descripcion = Validacion.texto(descripcion, 500, "descripcion");
        this.codigoCie10 = Validacion.texto(codigoCie10, 10, "codigoCie10");
        this.tratamiento = Validacion.texto(tratamiento, 500, "tratamiento");
        this.indicaciones = Validacion.texto(indicaciones, 500, "indicaciones");
        this.informacionClinica = Validacion.texto(informacionClinica, 500, "informacionClinica");
        this.cita = Validacion.obligatorio(cita, "cita");
        this.fechaRegistro = Validacion.ahora();
    }

    private static Stream<Diagnostico> todosLosDiagnosticos() {
        return Usuario.registrados(Paciente.class).stream()
                .flatMap(paciente -> paciente.getHistorialClinico().getDiagnosticos().stream());
    }

    static Diagnostico buscarPorCita(int idCita) {
        return todosLosDiagnosticos().filter(diagnostico -> diagnostico.cita.getIdCita() == idCita).findFirst().orElse(null);
    }

    private static int siguienteId() {
        return todosLosDiagnosticos().mapToInt(diagnostico -> diagnostico.idDiagnostico).max().orElse(0) + 1;
    }

    public int getIdDiagnostico() {
        return idDiagnostico;
    }

    public String getDescripcion() {
        return descripcion;
    }

    public String getCodigoCie10() {
        return codigoCie10;
    }

    public String getTratamiento() {
        return tratamiento;
    }

    public String getIndicaciones() {
        return indicaciones;
    }

    public String getInformacionClinica() {
        return informacionClinica;
    }

    public LocalDateTime getFechaRegistro() {
        return fechaRegistro;
    }

    public Cita getCita() {
        return cita;
    }

    public boolean validarDiagnostico(Map<String, String> datos) {
        try {
            Validacion.texto(Validacion.requerido(datos, "descripcion"), 500, "descripcion");
            Validacion.texto(Validacion.requerido(datos, "codigoCie10"), 10, "codigoCie10");
            Validacion.texto(Validacion.requerido(datos, "tratamiento"), 500, "tratamiento");
            Validacion.textoOpcional(datos.get("indicaciones"), 500, "indicaciones");
            Validacion.textoOpcional(datos.get("informacionClinica"), 500, "informacionClinica");
            return true;
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    public Diagnostico registrarDiagnostico(int idCita, Map<String, String> datos) {
        Cita cita = Cita.buscar(idCita);
        if (cita == null) {
            throw new NoSuchElementException("No existe la cita " + idCita + ".");
        }
        if (!validarDiagnostico(datos)) {
            throw new IllegalArgumentException("Los datos del diagnóstico no son válidos.");
        }
        if (!cita.admiteDiagnostico() || buscarPorCita(idCita) != null) {
            throw new IllegalStateException("La cita " + idCita + " no admite un nuevo diagnóstico.");
        }
        String indicaciones = datos.get("indicaciones");
        String observaciones = datos.get("informacionClinica");
        Diagnostico diagnostico = new Diagnostico(
                siguienteId(),
                datos.get("descripcion"),
                datos.get("codigoCie10"),
                datos.get("tratamiento"),
                indicaciones == null || indicaciones.isBlank() ? INDICACIONES_POR_DEFECTO : indicaciones,
                observaciones == null || observaciones.isBlank() ? OBSERVACIONES_POR_DEFECTO : observaciones,
                cita);
        cita.getPaciente().getHistorialClinico().agregarDiagnostico(diagnostico);
        cita.registrarAtencion(cita.getMedico().obtenerNombreCompleto());
        return diagnostico;
    }

    public Diagnostico consultarDiagnostico(int idCita) {
        Diagnostico diagnostico = buscarPorCita(idCita);
        if (diagnostico == null) {
            throw new NoSuchElementException("La cita " + idCita + " no tiene diagnóstico.");
        }
        return diagnostico;
    }
}
