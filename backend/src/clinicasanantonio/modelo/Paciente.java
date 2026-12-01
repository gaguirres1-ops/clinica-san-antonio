package clinicasanantonio.modelo;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

public final class Paciente extends Usuario {

    private LocalDate fechaNacimiento;
    private String direccion;
    private final HistorialClinico historialClinico;

    public Paciente(int idUsuario, String nombres, String apellidos, String dni, String telefono,
                    String correo, String contrasena, LocalDate fechaNacimiento, String direccion) {
        super(idUsuario, nombres, apellidos, dni, telefono, correo, contrasena);
        this.fechaNacimiento = validarFechaNacimiento(fechaNacimiento);
        this.direccion = Validacion.texto(direccion, 100, "direccion");
        registrar();
        this.historialClinico = new HistorialClinico(this);
    }

    private static LocalDate validarFechaNacimiento(LocalDate fecha) {
        Validacion.obligatorio(fecha, "fechaNacimiento");
        if (fecha.isAfter(LocalDate.now()) || fecha.getYear() < 1900) {
            throw new IllegalArgumentException("fechaNacimiento no es válida.");
        }
        return fecha;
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
                    Validacion.requerido(datos, "direccion"));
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
