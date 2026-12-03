package clinicasanantonio.modelo;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class SolicitudReembolso {

    public static final String PENDIENTE = "Pendiente";
    public static final String APROBADA = "Aprobada";
    public static final long HORAS_MINIMAS_REEMBOLSO = 24;

    private static final Map<Integer, SolicitudReembolso> REGISTRO = new LinkedHashMap<>();

    private final int idSolicitud;
    private final LocalDateTime fechaSolicitud;
    private final BigDecimal montoReembolso;
    private String estado;
    private final Pago pago;

    public SolicitudReembolso(int idSolicitud, Pago pago) {
        this.idSolicitud = Validacion.entero(idSolicitud, "idSolicitud");
        this.pago = Validacion.obligatorio(pago, "pago");
        this.fechaSolicitud = Validacion.ahora();
        this.montoReembolso = Validacion.decimal(pago.getMonto(), 8, 2, "montoReembolso");
        this.estado = PENDIENTE;
    }

    private void registrar() {
        if (REGISTRO.containsKey(idSolicitud)) {
            throw new IllegalArgumentException("Ya existe la solicitud " + idSolicitud + ".");
        }
        REGISTRO.put(idSolicitud, this);
    }

    private static SolicitudReembolso buscarPorPago(int idPago) {
        return REGISTRO.values().stream()
                .filter(solicitud -> solicitud.pago.getIdPago() == idPago)
                .findFirst()
                .orElse(null);
    }

    private static boolean cumpleReglasDeReembolso(Pago pago) {
        if (pago == null || !Pago.PAGADO.equals(pago.getEstado()) || buscarPorPago(pago.getIdPago()) != null) {
            return false;
        }
        Cita cita = Cita.buscarPorPago(pago);
        if (cita == null || !Cita.CANCELADA.equals(cita.getEstado())) {
            return false;
        }
        long minutosRestantes = Duration.between(Validacion.ahora(), cita.getHorario().getInicio()).toMinutes();
        return minutosRestantes > HORAS_MINIMAS_REEMBOLSO * 60;
    }

    static boolean generarSiCorresponde(Pago pago) {
        if (!cumpleReglasDeReembolso(pago)) {
            return false;
        }
        new SolicitudReembolso(Validacion.siguienteId(REGISTRO), pago).registrar();
        return true;
    }

    public int getIdSolicitud() {
        return idSolicitud;
    }

    public LocalDateTime getFechaSolicitud() {
        return fechaSolicitud;
    }

    public BigDecimal getMontoReembolso() {
        return montoReembolso;
    }

    public String getEstado() {
        return estado;
    }

    public Pago getPago() {
        return pago;
    }

    public boolean registrarSolicitud(int idPago) {
        return generarSiCorresponde(Pago.buscar(idPago));
    }

    public boolean aprobarSolicitud(int idSolicitud) {
        SolicitudReembolso solicitud = REGISTRO.get(idSolicitud);
        if (solicitud == null || !PENDIENTE.equals(solicitud.estado)) {
            return false;
        }
        solicitud.estado = APROBADA;
        solicitud.pago.actualizarEstado(solicitud.pago.getIdPago(), Pago.CANCELADO);
        return true;
    }

    public boolean validarReembolso(int idPago) {
        return cumpleReglasDeReembolso(Pago.buscar(idPago));
    }

    public List<SolicitudReembolso> listarSolicitudes() {
        return List.copyOf(REGISTRO.values());
    }
}
