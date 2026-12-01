package clinicasanantonio.modelo;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public abstract class Usuario {

    public static final String ACTIVO = "activo";
    public static final String INACTIVO = "inactivo";

    private static final Map<Integer, Usuario> REGISTRO = new LinkedHashMap<>();

    protected int idUsuario;
    protected String nombres;
    protected String apellidos;
    protected String dni;
    protected String telefono;
    protected String correo;
    private String contrasena;
    protected String estado;

    protected Usuario(int idUsuario, String nombres, String apellidos, String dni, String telefono,
                      String correo, String contrasena) {
        this.idUsuario = Validacion.entero(idUsuario, "idUsuario");
        this.nombres = Validacion.texto(nombres, 50, "nombres");
        this.apellidos = Validacion.texto(apellidos, 50, "apellidos");
        this.dni = Validacion.digitos(dni, 8, "dni");
        this.telefono = Validacion.digitos(telefono, 9, "telefono");
        this.correo = Validacion.correo(correo, 80);
        this.contrasena = Validacion.texto(contrasena, 60, "contrasena");
        this.estado = ACTIVO;
    }

    protected final void registrar() {
        if (REGISTRO.containsKey(idUsuario)) {
            throw new IllegalArgumentException("Ya existe un usuario con id " + idUsuario + ".");
        }
        boolean dniRepetido = REGISTRO.values().stream().anyMatch(usuario -> usuario.dni.equals(dni));
        if (dniRepetido) {
            throw new IllegalArgumentException("Ya existe un usuario con DNI " + dni + ".");
        }
        if (correoEnUso(correo, idUsuario)) {
            throw new IllegalArgumentException("Ya existe un usuario con el correo " + correo + ".");
        }
        REGISTRO.put(idUsuario, this);
    }

    private static boolean correoEnUso(String correo, int idUsuarioPropio) {
        return REGISTRO.values().stream()
                .anyMatch(usuario -> usuario.idUsuario != idUsuarioPropio && usuario.correo.equalsIgnoreCase(correo));
    }

    static Usuario buscarUsuario(int idUsuario) {
        return REGISTRO.get(idUsuario);
    }

    static <T extends Usuario> List<T> registrados(Class<T> tipo) {
        List<T> resultado = new ArrayList<>();
        for (Usuario usuario : REGISTRO.values()) {
            if (tipo.isInstance(usuario)) {
                resultado.add(tipo.cast(usuario));
            }
        }
        return resultado;
    }

    static boolean existeDni(String dni) {
        return REGISTRO.values().stream().anyMatch(usuario -> usuario.dni.equals(dni));
    }

    boolean establecerEstado(String nuevoEstado) {
        if (!ACTIVO.equals(nuevoEstado) && !INACTIVO.equals(nuevoEstado)) {
            return false;
        }
        this.estado = nuevoEstado;
        return true;
    }

    public int getIdUsuario() {
        return idUsuario;
    }

    public String getNombres() {
        return nombres;
    }

    public String getApellidos() {
        return apellidos;
    }

    public String getDni() {
        return dni;
    }

    public String getTelefono() {
        return telefono;
    }

    public String getCorreo() {
        return correo;
    }

    public String getEstado() {
        return estado;
    }

    public boolean estaActivo() {
        return ACTIVO.equals(estado);
    }

    public String obtenerNombreCompleto() {
        return nombres + " " + apellidos;
    }

    public boolean validarCredenciales(String correo, String contrasena) {
        if (!estaActivo() || correo == null || contrasena == null || !this.correo.equalsIgnoreCase(correo.trim())) {
            return false;
        }
        byte[] esperada = this.contrasena.getBytes(StandardCharsets.UTF_8);
        byte[] recibida = contrasena.getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(esperada, recibida);
    }

    public boolean cambiarContrasena(String nuevaContrasena) {
        try {
            String validada = Validacion.texto(nuevaContrasena, 60, "contrasena");
            if (validada.length() < 8) {
                return false;
            }
            this.contrasena = validada;
            return true;
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    public boolean actualizarDatosPersonales(Map<String, String> datos) {
        if (datos == null) {
            return false;
        }
        try {
            String nuevosNombres = Validacion.texto(datos.getOrDefault("nombres", nombres), 50, "nombres");
            String nuevosApellidos = Validacion.texto(datos.getOrDefault("apellidos", apellidos), 50, "apellidos");
            String nuevoTelefono = Validacion.digitos(datos.getOrDefault("telefono", telefono), 9, "telefono");
            String nuevoCorreo = Validacion.correo(datos.getOrDefault("correo", correo), 80);
            if (correoEnUso(nuevoCorreo, idUsuario)) {
                return false;
            }
            this.nombres = nuevosNombres;
            this.apellidos = nuevosApellidos;
            this.telefono = nuevoTelefono;
            this.correo = nuevoCorreo;
            return true;
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    public Usuario consultarPerfil() {
        return this;
    }
}
