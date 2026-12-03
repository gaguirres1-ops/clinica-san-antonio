package clinicasanantonio.modelo;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Locale;
import java.util.Map;

final class Validacion {

    static final int MAXIMO_ENTERO_9_DIGITOS = 999_999_999;
    static final ZoneId ZONA_NEGOCIO = ZoneId.of("America/Lima");
    private static final Locale LOCALE_PERU = Locale.forLanguageTag("es-PE");

    private Validacion() {
    }

    static <T> T obligatorio(T valor, String campo) {
        if (valor == null) {
            throw new IllegalArgumentException(campo + " es obligatorio.");
        }
        return valor;
    }

    static int entero(int valor, String campo) {
        if (valor < 1 || valor > MAXIMO_ENTERO_9_DIGITOS) {
            throw new IllegalArgumentException(campo + " debe ser un entero positivo de hasta 9 dígitos.");
        }
        return valor;
    }

    static String texto(String valor, int longitudMaxima, String campo) {
        if (valor == null || valor.isBlank()) {
            throw new IllegalArgumentException(campo + " es obligatorio.");
        }
        String limpio = valor.trim();
        if (limpio.length() > longitudMaxima) {
            throw new IllegalArgumentException(campo + " admite hasta " + longitudMaxima + " caracteres.");
        }
        return limpio;
    }

    static String textoOpcional(String valor, int longitudMaxima, String campo) {
        return valor == null || valor.isBlank() ? "" : texto(valor, longitudMaxima, campo);
    }

    static String digitos(String valor, int cantidad, String campo) {
        String limpio = texto(valor, cantidad, campo);
        if (!limpio.matches("\\d{" + cantidad + "}")) {
            throw new IllegalArgumentException(campo + " debe tener exactamente " + cantidad + " dígitos.");
        }
        return limpio;
    }

    static LocalDateTime ahora() {
        return LocalDateTime.now(ZONA_NEGOCIO);
    }

    static LocalDate hoy() {
        return LocalDate.now(ZONA_NEGOCIO);
    }

    static String telefono(String valor) {
        String sinEspacios = valor == null ? null : valor.replaceAll("\s", "");
        String limpio = digitos(sinEspacios, 9, "telefono");
        if (limpio.charAt(0) != '9') {
            throw new IllegalArgumentException("telefono debe empezar con 9.");
        }
        return limpio;
    }

    static String formatoFechaHora(LocalDateTime momento) {
        String fecha = java.time.format.DateTimeFormatter.ofPattern("dd MMM yyyy", LOCALE_PERU).format(momento).replace(".", "");
        return fecha + " a las " + java.time.format.DateTimeFormatter.ofPattern("HH:mm").format(momento);
    }

    static String correo(String valor, int longitudMaxima) {
        String limpio = texto(valor, longitudMaxima, "correo");
        if (!limpio.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) {
            throw new IllegalArgumentException("correo no tiene un formato válido.");
        }
        return limpio;
    }

    static BigDecimal decimal(BigDecimal valor, int precision, int escala, String campo) {
        obligatorio(valor, campo);
        if (valor.signum() <= 0 || valor.scale() > escala) {
            throw new IllegalArgumentException(campo + " debe ser positivo con hasta " + escala + " decimales.");
        }
        BigDecimal ajustado = valor.setScale(escala);
        if (ajustado.precision() > precision) {
            throw new IllegalArgumentException(campo + " admite hasta " + precision + " dígitos en total.");
        }
        return ajustado;
    }

    static String requerido(Map<String, String> datos, String clave) {
        obligatorio(datos, "datos");
        String valor = datos.get(clave);
        if (valor == null || valor.isBlank()) {
            throw new IllegalArgumentException("Falta el dato «" + clave + "».");
        }
        return valor;
    }

    static int enteroDe(Map<String, String> datos, String clave) {
        return Integer.parseInt(requerido(datos, clave).trim());
    }

    static String normalizar(String texto) {
        if (texto == null) {
            return "";
        }
        return Normalizer.normalize(texto, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase().trim();
    }

    static int siguienteId(Map<Integer, ?> registro) {
        return registro.keySet().stream().mapToInt(Integer::intValue).max().orElse(0) + 1;
    }
}
