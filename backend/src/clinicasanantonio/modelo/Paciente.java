package clinicasanantonio.modelo;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

public final class Paciente extends Usuario {

    public static final String SEXO_FEMENINO = "F";
    public static final String SEXO_MASCULINO = "M";
    public static final String SEGURO_POR_DEFECTO = "Particular";
    public static final String ALERGIAS_POR_DEFECTO = "Ninguna conocida";

    private LocalDate fechaNacimiento;
    private String direccion;
    private String sexo;
    private String seguro;
    private String alergias;
    private final HistorialClinico historialClinico;

    public Paciente(int idUsuario, String nombres, String apellidos, String dni, String telefono,
                    String correo, String contrasena, LocalDate fechaNacimiento, String direccion,
                    String sexo, String seguro, String alergias) {
        super(idUsuario, nombres, apellidos, dni, telefono, correo, contrasena);
        this.fechaNacimiento = validarFechaNacimiento(fechaNacimiento);
        this.direccion = direccion == null || direccion.isBlank() ? null : Validacion.texto(direccion, 100, "direccion");
        this.sexo = validarSexo(sexo);
        this.seguro = Validacion.texto(seguro, 30, "seguro");
        this.alergias = Validacion.texto(alergias, 100, "alergias");
        registrar();
        this.historialClinico = new HistorialClinico(this);
    }

    public Paciente(int idUsuario, String nombres, String apellidos, String dni, String telefono,
                    String correo, String contrasena, LocalDate fechaNacimiento, String direccion, String sexo) {
        this(idUsuario, nombres, apellidos, dni, telefono, correo, contrasena, fechaNacimiento, direccion,
                sexo, SEGURO_POR_DEFECTO, ALERGIAS_POR_DEFECTO);
    }

    private static LocalDate validarFechaNacimiento(LocalDate fecha) {
        Validacion.obligatorio(fecha, "fechaNacimiento");
        if (fecha.isAfter(Validacion.hoy()) || fecha.getYear() < 1900) {
            throw new IllegalArgumentException("fechaNacimiento no es válida.");
        }
        return fecha;
    }

    private static String validarSexo(String sexo) {
        if (!SEXO_FEMENINO.equals(sexo) && !SEXO_MASCULINO.equals(sexo)) {
            throw new IllegalArgumentException("sexo debe ser F o M.");
        }
        return sexo;
    }

    static Paciente buscar(int idPaciente) {
        return Usuario.buscarUsuario(idPaciente) instanceof Paciente paciente ? paciente : null;
    }

    public LocalDate getFechaNacimiento() {
        return fechaNacimiento;
    }

    public String getDireccion() {
        return direccion;
    }

    public String getSexo() {
        return sexo;
    }

    public String getSeguro() {
        return seguro;
    }

    public String getAlergias() {
        return alergias;
    }

    public HistorialClinico getHistorialClinico() {
        return historialClinico;
    }

    public Paciente consultarPaciente(int idPaciente) {
        Paciente paciente = buscar(idPaciente);
        if (paciente == null) {
            throw new NoSuchElementException("No existe el paciente " + idPaciente + ".");
        }
        return paciente;
    }

    public boolean registrarPaciente(Map<String, String> datos) {
        try {
            new Paciente(
                    Validacion.enteroDe(datos, "idUsuario"),
                    Validacion.requerido(datos, "nombres"),
                    Validacion.requerido(datos, "apellidos"),
                    Validacion.requerido(datos, "dni"),
                    Validacion.requerido(datos, "telefono"),
                    Validacion.requerido(datos, "correo"),
                    Validacion.requerido(datos, "contrasena"),
                    LocalDate.parse(Validacion.requerido(datos, "fechaNacimiento")),
                    datos.get("direccion"),
                    Validacion.requerido(datos, "sexo"),
                    datos.getOrDefault("seguro", SEGURO_POR_DEFECTO),
                    datos.getOrDefault("alergias", ALERGIAS_POR_DEFECTO));
            return true;
        } catch (IllegalArgumentException | DateTimeParseException error) {
            return false;
        }
    }

    public List<Paciente> listarPacientes() {
        return Usuario.registrados(Paciente.class);
    }

    public List<Paciente> buscarPacientes(String nombre, String dni) {
        String nombreBuscado = Validacion.normalizar(nombre);
        String dniBuscado = dni == null ? "" : dni.trim();
        return listarPacientes().stream()
                .filter(paciente -> nombreBuscado.isEmpty()
                        || Validacion.normalizar(paciente.obtenerNombreCompleto()).contains(nombreBuscado))
                .filter(paciente -> dniBuscado.isEmpty() || paciente.getDni().startsWith(dniBuscado))
                .toList();
    }
}
