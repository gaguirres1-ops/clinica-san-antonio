package clinicasanantonio.modelo;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class Notificacion {

    private static final Map<Integer, Notificacion> REGISTRO = new LinkedHashMap<>();

    private final int idNotificacion;
    private final String tipo;
    private final String mensaje;
    private LocalDate fechaEnvio;
    private final Cita cita;
    private final List<DestinatarioNotificacion> destinatarios = new ArrayList<>();

    Notificacion(int idNotificacion, String tipo, String mensaje, Cita cita) {
        this.idNotificacion = Validacion.entero(idNotificacion, "idNotificacion");
        this.tipo = Validacion.texto(tipo, 20, "tipo");
        this.mensaje = Validacion.texto(mensaje, 255, "mensaje");
        this.cita = Validacion.obligatorio(cita, "cita");
        REGISTRO.put(idNotificacion, this);
    }

    static Notificacion buscar(int idNotificacion) {
        return REGISTRO.get(idNotificacion);
    }

    void agregarDestinatario(DestinatarioNotificacion destinatario) {
        destinatarios.add(destinatario);
    }

    boolean tieneDestinatario(int idUsuario) {
        return destinatarios.stream().anyMatch(destinatario -> destinatario.getUsuario().getIdUsuario() == idUsuario);
    }

    DestinatarioNotificacion buscarDestinatario(int idUsuario) {
        return destinatarios.stream()
                .filter(destinatario -> destinatario.getUsuario().getIdUsuario() == idUsuario)
                .findFirst()
                .orElse(null);
    }

    public int getIdNotificacion() {
        return idNotificacion;
    }

    public String getTipo() {
        return tipo;
    }

    public String getMensaje() {
        return mensaje;
    }

    public LocalDate getFechaEnvio() {
        return fechaEnvio;
    }

    public Cita getCita() {
        return cita;
    }

    public List<DestinatarioNotificacion> getDestinatarios() {
        return Collections.unmodifiableList(destinatarios);
    }

    public boolean guardarNotificacion(int idCita, String tipo, String mensaje) {
        Cita citaRelacionada = Cita.buscar(idCita);
        if (citaRelacionada == null) {
            return false;
        }
        try {
            new Notificacion(Validacion.siguienteId(REGISTRO), tipo, mensaje, citaRelacionada);
            return true;
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    public boolean enviarNotificacion(int idNotificacion) {
        Notificacion notificacion = buscar(idNotificacion);
        if (notificacion == null || notificacion.destinatarios.isEmpty()) {
            return false;
        }
        notificacion.fechaEnvio = LocalDate.now();
        return true;
    }

    public List<Notificacion> listarNotificacionesUsuario(int idUsuario) {
        return REGISTRO.values().stream()
                .filter(notificacion -> notificacion.tieneDestinatario(idUsuario))
                .sorted(Comparator.comparingInt(Notificacion::getIdNotificacion).reversed())
                .toList();
    }
}
