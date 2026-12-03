package clinicasanantonio.modelo;

import java.time.LocalDateTime;
import java.util.NoSuchElementException;

public final class DestinatarioNotificacion {

    private boolean leida;
    private LocalDateTime fechaLectura;
    private final Usuario usuario;
    private final Notificacion notificacion;

    DestinatarioNotificacion(Notificacion notificacion, Usuario usuario) {
        this.notificacion = Validacion.obligatorio(notificacion, "notificacion");
        this.usuario = Validacion.obligatorio(usuario, "usuario");
        this.leida = false;
        notificacion.agregarDestinatario(this);
    }

    public boolean isLeida() {
        return leida;
    }

    public LocalDateTime getFechaLectura() {
        return fechaLectura;
    }

    public Usuario getUsuario() {
        return usuario;
    }

    public Notificacion getNotificacion() {
        return notificacion;
    }

    public void asignarDestinatario(int idNotificacion, int idUsuario) {
        Notificacion notificacionDestino = Notificacion.buscar(idNotificacion);
        Usuario usuarioDestino = Usuario.buscarUsuario(idUsuario);
        if (notificacionDestino == null || usuarioDestino == null) {
            throw new NoSuchElementException("No existe la notificación " + idNotificacion + " o el usuario " + idUsuario + ".");
        }
        if (notificacionDestino.tieneDestinatario(idUsuario)) {
            throw new IllegalStateException("El usuario " + idUsuario + " ya es destinatario de la notificación " + idNotificacion + ".");
        }
        new DestinatarioNotificacion(notificacionDestino, usuarioDestino);
    }

    public void marcarLeida(int idNotificacion, int idUsuario) {
        Notificacion notificacionLeida = Notificacion.buscar(idNotificacion);
        DestinatarioNotificacion destinatario = notificacionLeida == null ? null : notificacionLeida.buscarDestinatario(idUsuario);
        if (destinatario == null) {
            throw new NoSuchElementException("El usuario " + idUsuario + " no es destinatario de la notificación " + idNotificacion + ".");
        }
        if (!destinatario.leida) {
            destinatario.leida = true;
            destinatario.fechaLectura = Validacion.ahora();
        }
    }
}
