package clinicasanantonio.modelo;

import java.time.LocalDateTime;

public final class CitaEvento {

    private final int idEvento;
    private final LocalDateTime fecha;
    private final String descripcion;
    private final String actor;
    private final Cita cita;

    CitaEvento(int idEvento, Cita cita, String descripcion, String actor) {
        this.idEvento = Validacion.entero(idEvento, "idEvento");
        this.cita = Validacion.obligatorio(cita, "cita");
        this.descripcion = Validacion.texto(descripcion, 200, "descripcion");
        this.actor = Validacion.texto(actor, 80, "actor");
        this.fecha = Validacion.ahora();
    }

    public int getIdEvento() {
        return idEvento;
    }

    public LocalDateTime getFecha() {
        return fecha;
    }

    public String getDescripcion() {
        return descripcion;
    }

    public String getActor() {
        return actor;
    }

    public Cita getCita() {
        return cita;
    }
}
