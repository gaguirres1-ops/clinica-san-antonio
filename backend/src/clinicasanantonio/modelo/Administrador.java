package clinicasanantonio.modelo;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;

public final class Administrador extends Usuario {

    private String cargo;
    private final List<AgendaMedica> agendasGestionadas = new ArrayList<>();

    public Administrador(int idUsuario, String nombres, String apellidos, String dni, String telefono,
                         String correo, String contrasena, String cargo) {
        super(idUsuario, nombres, apellidos, dni, telefono, correo, contrasena);
        this.cargo = Validacion.texto(cargo, 40, "cargo");
        registrar();
    }

    public String getCargo() {
        return cargo;
    }

    public List<AgendaMedica> getAgendasGestionadas() {
        return Collections.unmodifiableList(agendasGestionadas);
    }

    void agregarAgendaGestionada(AgendaMedica agenda) {
        agendasGestionadas.add(agenda);
    }

    public boolean modificarDatosUsuario(int idUsuario, Map<String, String> datos) {
        Usuario usuario = Usuario.buscarUsuario(idUsuario);
        return usuario != null && usuario.actualizarDatosPersonales(datos);
    }

    public boolean cambiarEstadoUsuario(int idUsuario, String estado) {
        Usuario usuario = Usuario.buscarUsuario(idUsuario);
        return usuario != null && usuario.establecerEstado(estado);
    }

    public boolean registrarUsuarioPersonal(Map<String, String> datos) {
        try {
            String tipo = Validacion.requerido(datos, "tipo");
            return switch (tipo) {
                case "medico" -> registrarMedico(datos);
                case "administrador" -> registrarAdministrador(datos);
                default -> false;
            };
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    private boolean registrarMedico(Map<String, String> datos) {
        Especialidad especialidad = Especialidad.buscar(Validacion.enteroDe(datos, "idEspecialidad"));
        if (especialidad == null) {
            return false;
        }
        Medico medico = new Medico(
                Validacion.enteroDe(datos, "idUsuario"),
                Validacion.requerido(datos, "nombres"),
                Validacion.requerido(datos, "apellidos"),
                Validacion.requerido(datos, "dni"),
                Validacion.requerido(datos, "telefono"),
                Validacion.requerido(datos, "correo"),
                Validacion.requerido(datos, "contrasena"),
                Validacion.requerido(datos, "nroColegiatura"),
                datos.get("rne"),
                Validacion.requerido(datos, "titulo"),
                new BigDecimal(Validacion.requerido(datos, "tarifa")),
                Validacion.requerido(datos, "consultorio"),
                especialidad);
        new AgendaMedica(medico.getIdUsuario(), medico, this);
        return true;
    }

    private boolean registrarAdministrador(Map<String, String> datos) {
        new Administrador(
                Validacion.enteroDe(datos, "idUsuario"),
                Validacion.requerido(datos, "nombres"),
                Validacion.requerido(datos, "apellidos"),
                Validacion.requerido(datos, "dni"),
                Validacion.requerido(datos, "telefono"),
                Validacion.requerido(datos, "correo"),
                Validacion.requerido(datos, "contrasena"),
                Validacion.requerido(datos, "cargo"));
        return true;
    }
}
