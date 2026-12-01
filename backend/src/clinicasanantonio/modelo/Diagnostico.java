package clinicasanantonio.modelo;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.NoSuchElementException;

public class Diagnostico {

    private static final Map<Integer, Diagnostico> REGISTRO = new LinkedHashMap<>();

    private final int idDiagnostico;
    private final String descripcion;
    private final String informacionClinica;
    private final LocalDate fechaRegistro;
    private final Cita cita;

    Diagnostico(int idDiagnostico, String descripcion, String informacionClinica, Cita cita) {
        this.idDiagnostico = Validacion.entero(idDiagnostico, "idDiagnostico");
        this.descripcion = Validacion.texto(descripcion, 500, "descripcion");
        this.informacionClinica = Validacion.texto(informacionClinica, 500, "informacionClinica");
        this.cita = Validacion.obligatorio(cita, "cita");
        this.fechaRegistro = LocalDate.now();
        REGISTRO.put(idDiagnostico, this);
    }

    static Diagnostico buscarPorCita(int idCita) {
        return REGISTRO.values().stream()
                .filter(diagnostico -> diagnostico.cita.getIdCita() == idCita)
                .findFirst()
                .orElse(null);
    }

    public int getIdDiagnostico() {
        return idDiagnostico;
    }

    public String getDescripcion() {
        return descripcion;
    }

    public String getInformacionClinica() {
        return informacionClinica;
    }

    public LocalDate getFechaRegistro() {
        return fechaRegistro;
    }

    public Cita getCita() {
        return cita;
    }

    public boolean validarDiagnostico(Map<String, String> datos) {
        try {
            Validacion.texto(Validacion.requerido(datos, "descripcion"), 500, "descripcion");
            Validacion.texto(Validacion.requerido(datos, "informacionClinica"), 500, "informacionClinica");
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
        Diagnostico diagnostico = new Diagnostico(
                Validacion.siguienteId(REGISTRO),
                datos.get("descripcion"),
                datos.get("informacionClinica"),
                cita);
        cita.getPaciente().getHistorialClinico().agregarDiagnostico(diagnostico);
        cita.actualizarEstado(idCita, Cita.ATENDIDA);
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
