package clinicasanantonio.modelo;

import java.util.List;
import java.util.NoSuchElementException;

public final class Medico extends Usuario {

    private String nroColegiatura;
    private Especialidad especialidad;

    public Medico(int idUsuario, String nombres, String apellidos, String dni, String telefono,
                  String correo, String contrasena, String nroColegiatura, Especialidad especialidad) {
        super(idUsuario, nombres, apellidos, dni, telefono, correo, contrasena);
        this.nroColegiatura = Validacion.texto(nroColegiatura, 10, "nroColegiatura");
        this.especialidad = Validacion.obligatorio(especialidad, "especialidad");
        registrar();
    }

    static Medico buscar(int idMedico) {
        return Usuario.buscarUsuario(idMedico) instanceof Medico medico ? medico : null;
    }

    public String getNroColegiatura() {
        return nroColegiatura;
    }

    public Especialidad getEspecialidad() {
        return especialidad;
    }

    public List<Medico> obtenerMedicos() {
        return Usuario.registrados(Medico.class);
    }

    public List<Medico> obtenerMedicosActivos() {
        return obtenerMedicos().stream().filter(Medico::estaActivo).toList();
    }

    public List<Medico> filtrarMedicos(String nombre, String dni, Especialidad especialidad) {
        String nombreBuscado = Validacion.normalizar(nombre);
        String dniBuscado = dni == null ? "" : dni.trim();
        return obtenerMedicos().stream()
                .filter(medico -> nombreBuscado.isEmpty()
                        || Validacion.normalizar(medico.obtenerNombreCompleto()).contains(nombreBuscado))
                .filter(medico -> dniBuscado.isEmpty() || medico.getDni().startsWith(dniBuscado))
                .filter(medico -> especialidad == null || medico.getEspecialidad() == especialidad)
                .toList();
    }

    public List<Medico> consultarMedicos(int idEspecialidad) {
        return obtenerMedicos().stream()
                .filter(medico -> medico.getEspecialidad().getIdEspecialidad() == idEspecialidad)
                .toList();
    }

    public Medico consultarMedicoResponsable(int idCita) {
        Cita cita = Cita.buscar(idCita);
        if (cita == null) {
            throw new NoSuchElementException("No existe la cita " + idCita + ".");
        }
        return cita.getMedico();
    }

    public Medico consultarMedico(int idMedico) {
        Medico medico = buscar(idMedico);
        if (medico == null) {
            throw new NoSuchElementException("No existe el médico " + idMedico + ".");
        }
        return medico;
    }
}
