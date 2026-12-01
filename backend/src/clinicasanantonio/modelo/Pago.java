package clinicasanantonio.modelo;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

public final class Pago {

    public static final String PAGADO = "Pagado";
    public static final String CANCELADO = "Cancelado";

    public static final List<String> METODOS = List.of("Tarjeta", "Yape", "Plin");

    private static final List<String> ESTADOS = List.of(PAGADO, CANCELADO);
    private static final Map<Integer, Pago> REGISTRO = new LinkedHashMap<>();

    private final int idPago;
    private final String metodoPago;
    private final BigDecimal monto;
    private final LocalDate fechaPago;
    private String estado;

    public Pago(int idPago, String metodoPago, BigDecimal monto, LocalDate fechaPago, String estado) {
        this.idPago = Validacion.entero(idPago, "idPago");
        this.metodoPago = validarMetodo(metodoPago);
        this.monto = Validacion.decimal(monto, 8, 2, "monto");
        this.fechaPago = fechaPago;
        this.estado = validarEstado(estado);
        if (REGISTRO.containsKey(idPago)) {
            throw new IllegalArgumentException("Ya existe el pago " + idPago + ".");
        }
        REGISTRO.put(idPago, this);
    }

    private static String validarMetodo(String metodoPago) {
        String limpio = Validacion.texto(metodoPago, 20, "metodoPago");
        if (!METODOS.contains(limpio)) {
            throw new IllegalArgumentException("Método de pago no admitido: " + limpio + ".");
        }
        return limpio;
    }

    private static String validarEstado(String estado) {
        if (!ESTADOS.contains(estado)) {
            throw new IllegalArgumentException("Estado de pago no válido: " + estado + ".");
        }
        return estado;
    }

    static Pago buscar(int idPago) {
        return REGISTRO.get(idPago);
    }

    public int getIdPago() {
        return idPago;
    }

    public String getMetodoPago() {
        return metodoPago;
    }

    public BigDecimal getMonto() {
        return monto;
    }

    public LocalDate getFechaPago() {
        return fechaPago;
    }

    public String getEstado() {
        return estado;
    }

    public Pago registrarPago(String metodoPago, BigDecimal monto) {
        return new Pago(Validacion.siguienteId(REGISTRO), metodoPago, monto, LocalDate.now(), PAGADO);
    }

    public Pago consultarPago(int idCita) {
        Cita cita = Cita.buscar(idCita);
        if (cita == null) {
            throw new NoSuchElementException("No existe la cita " + idCita + ".");
        }
        return cita.getPago().orElseThrow(() -> new NoSuchElementException("La cita " + idCita + " no tiene pago."));
    }

    public void actualizarEstado(int idPago, String estado) {
        Pago pago = buscar(idPago);
        if (pago == null) {
            throw new NoSuchElementException("No existe el pago " + idPago + ".");
        }
        pago.estado = validarEstado(estado);
    }
}
