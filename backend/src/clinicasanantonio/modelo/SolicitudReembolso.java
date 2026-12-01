package clinicasanantonio.modelo;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class SolicitudReembolso {

    public static final String PENDIENTE = "Pendiente";
    public static final String APROBADA = "Aprobada";
    public static final long HORAS_MINIMAS_REEMBOLSO = 24;

    private static final Map<Integer, SolicitudReembolso> REGISTRO = new LinkedHashMap<>();

    private final int idSolicitud;
    private final LocalDate fechaSolicitud;
    private final BigDecimal montoReembolso;
    private String estado;
    private final Pago pago;

    SolicitudReembolso(int idSolicitud, Pago pago) {
        this.idSolicitud = Validacion.entero(idSolicitud, "idSolicitud");
        this.pago = Validacion.obligatorio(pago, "pago");
        this.fechaSolicitud = LocalDate.now();
        this.montoReembolso = Validacion.decimal(pago.getMonto(), 8, 2, "montoReembolso");
        this.estado = PENDIENTE;
        REGISTRO.put(idSolicitud, this);
    }

    private static SolicitudReembolso buscarPorPago(int idPago) {
        return REGISTRO.values().stream()
                .filter(solicitud -> solicitud.pago.getIdPago() == idPago)
                .findFirst()
                .orElse(null);
    }

    public int getIdSolicitud() {
        return idSolicitud;
    }

    public LocalDate getFechaSolicitud() {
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
        if (!validarReembolso(idPago)) {
            return false;
        }
        new SolicitudReembolso(Validacion.siguienteId(REGISTRO), Pago.buscar(idPago));
        return true;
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
        Pago pagoConsultado = Pago.buscar(idPago);
        if (pagoConsultado == null || !Pago.PAGADO.equals(pagoConsultado.getEstado()) || buscarPorPago(idPago) != null) {
            return false;
        }
        Cita cita = Cita.buscarPorPago(pagoConsultado);
        if (cita == null || !Cita.CANCELADA.equals(cita.getEstado())) {
            return false;
        }
        long horasRestantes = Duration.between(LocalDateTime.now(), cita.getHorario().getInicio()).toHours();
        return horasRestantes > HORAS_MINIMAS_REEMBOLSO;
    }

    public List<SolicitudReembolso> listarSolicitudes() {
        return List.copyOf(REGISTRO.values());
    }
}
