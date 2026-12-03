package clinicasanantonio.modelo;

import java.math.BigDecimal;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

public final class Pago {

    public static final String PAGADO = "Pagado";
    public static final String CANCELADO = "Cancelado";

    public static final List<String> METODOS = List.of("Tarjeta de crédito", "Yape", "Plin");

    private static final List<String> ESTADOS = List.of(PAGADO, CANCELADO);
    private static final Map<Integer, Pago> REGISTRO = new LinkedHashMap<>();
    private static final SecureRandom ALEATORIO = new SecureRandom();

    private final int idPago;
    private final String metodoPago;
    private final BigDecimal monto;
    private final LocalDateTime fechaPago;
    private String estado;
    private final String codigoTransaccion;

    public Pago(int idPago, String metodoPago, BigDecimal monto, LocalDateTime fechaPago, String estado,
                String codigoTransaccion) {
        this.idPago = Validacion.entero(idPago, "idPago");
        this.metodoPago = validarMetodo(metodoPago);
        this.monto = Validacion.decimal(monto, 8, 2, "monto");
        this.fechaPago = Validacion.obligatorio(fechaPago, "fechaPago");
        this.estado = validarEstado(estado);
        this.codigoTransaccion = validarCodigo(codigoTransaccion);
        if (REGISTRO.containsKey(idPago)) {
            throw new IllegalArgumentException("Ya existe el pago " + idPago + ".");
        }
        boolean codigoRepetido = REGISTRO.values().stream().anyMatch(pago -> pago.codigoTransaccion.equals(this.codigoTransaccion));
        if (codigoRepetido) {
            throw new IllegalArgumentException("Ya existe el código de transacción " + this.codigoTransaccion + ".");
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

    private static String validarCodigo(String codigo) {
        String limpio = Validacion.texto(codigo, 20, "codigoTransaccion");
        if (!limpio.matches("TX-[0-9A-F]{8}")) {
            throw new IllegalArgumentException("codigoTransaccion debe tener el formato TX- seguido de 8 caracteres hexadecimales.");
        }
        return limpio;
    }

    private static boolean existeCodigo(String codigo) {
        return REGISTRO.values().stream().anyMatch(pago -> pago.codigoTransaccion.equals(codigo));
    }

    private static String generarCodigo() {
        String codigo = String.format("TX-%08X", ALEATORIO.nextInt());
        while (existeCodigo(codigo)) {
            codigo = String.format("TX-%08X", ALEATORIO.nextInt());
        }
        return codigo;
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

    public LocalDateTime getFechaPago() {
        return fechaPago;
    }

    public String getEstado() {
        return estado;
    }

    public String getCodigoTransaccion() {
        return codigoTransaccion;
    }

    public Pago registrarPago(String metodoPago, BigDecimal monto) {
        return new Pago(Validacion.siguienteId(REGISTRO), metodoPago, monto, Validacion.ahora(), PAGADO, generarCodigo());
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
