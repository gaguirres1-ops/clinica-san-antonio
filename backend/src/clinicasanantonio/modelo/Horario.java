package clinicasanantonio.modelo;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class Horario {

    public static final String DISPONIBLE = "disponible";
    public static final String OCUPADO = "ocupado";
    public static final String BLOQUEADO = "bloqueado";

    private static final List<String> ESTADOS = List.of(DISPONIBLE, OCUPADO, BLOQUEADO);
    private static final Map<Integer, Horario> REGISTRO = new LinkedHashMap<>();

    private final int idHorario;
    private final LocalDate fecha;
    private final LocalTime horaInicio;
    private final LocalTime horaFin;
    private String estado;

    Horario(int idHorario, LocalDate fecha, LocalTime horaInicio, LocalTime horaFin) {
        this.idHorario = Validacion.entero(idHorario, "idHorario");
        this.fecha = Validacion.obligatorio(fecha, "fecha");
        this.horaInicio = Validacion.obligatorio(horaInicio, "horaInicio");
        this.horaFin = Validacion.obligatorio(horaFin, "horaFin");
        if (!horaFin.isAfter(horaInicio)) {
            throw new IllegalArgumentException("horaFin debe ser posterior a horaInicio.");
        }
        this.estado = DISPONIBLE;
        REGISTRO.put(idHorario, this);
    }

    static int siguienteId() {
        return Validacion.siguienteId(REGISTRO);
    }

    static void retirar(Horario horario) {
        REGISTRO.remove(horario.idHorario);
    }

    public int getIdHorario() {
        return idHorario;
    }

    public LocalDate getFecha() {
        return fecha;
    }

    public LocalTime getHoraInicio() {
        return horaInicio;
    }

    public LocalTime getHoraFin() {
        return horaFin;
    }

    public String getEstado() {
        return estado;
    }

    public LocalDateTime getInicio() {
        return LocalDateTime.of(fecha, horaInicio);
    }

    public boolean estaDisponible() {
        return DISPONIBLE.equals(estado) && getInicio().isAfter(LocalDateTime.now());
    }

    public void cambiarEstado(String estado) {
        if (!ESTADOS.contains(estado)) {
            throw new IllegalArgumentException("Estado de horario no válido: " + estado + ".");
        }
        this.estado = estado;
    }
}
