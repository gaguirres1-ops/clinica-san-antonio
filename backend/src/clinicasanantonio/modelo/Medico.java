package clinicasanantonio.modelo;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.NoSuchElementException;

public final class Medico extends Usuario {

    public static final String TITULO_MEDICO = "Dr.";
    public static final String TITULO_MEDICA = "Dra.";

    private String nroColegiatura;
    private String rne;
    private String titulo;
    private BigDecimal tarifa;
    private String consultorio;
    private final List<Especialidad> especialidades;

    public Medico(int idUsuario, String nombres, String apellidos, String dni, String telefono,
                  String correo, String contrasena, String nroColegiatura, String rne, String titulo,
                  BigDecimal tarifa, String consultorio, List<Especialidad> especialidades) {
        super(idUsuario, nombres, apellidos, dni, telefono, correo, contrasena);
        this.nroColegiatura = Validacion.texto(nroColegiatura, 10, "nroColegiatura");
        this.rne = rne == null || rne.isBlank() ? null : Validacion.texto(rne, 10, "rne");
        this.titulo = validarTitulo(titulo);
        this.tarifa = Validacion.decimal(tarifa, 8, 2, "tarifa");
        this.consultorio = Validacion.texto(consultorio, 40, "consultorio");
        Validacion.obligatorio(especialidades, "especialidades");
        if (especialidades.isEmpty()) {
            throw new IllegalArgumentException("El médico debe tener al menos una especialidad.");
        }
        this.especialidades = new ArrayList<>(especialidades);
        boolean colegiaturaRepetida = Usuario.registrados(Medico.class).stream()
                .anyMatch(existente -> existente.nroColegiatura.equals(this.nroColegiatura));
        if (colegiaturaRepetida) {
            throw new IllegalArgumentException("Ya existe un médico con la colegiatura " + this.nroColegiatura + ".");
        }
        registrar();
    }

    public Medico(int idUsuario, String nombres, String apellidos, String dni, String telefono,
                  String correo, String contrasena, String nroColegiatura, String rne, String titulo,
                  BigDecimal tarifa, String consultorio, Especialidad especialidad) {
        this(idUsuario, nombres, apellidos, dni, telefono, correo, contrasena, nroColegiatura, rne, titulo,
                tarifa, consultorio, List.of(Validacion.obligatorio(especialidad, "especialidad")));
    }

    private static String validarTitulo(String titulo) {
        if (!TITULO_MEDICO.equals(titulo) && !TITULO_MEDICA.equals(titulo)) {
            throw new IllegalArgumentException("titulo debe ser Dr. o Dra.");
        }
        return titulo;
    }

    static Medico buscar(int idMedico) {
        return Usuario.buscarUsuario(idMedico) instanceof Medico medico ? medico : null;
    }

    boolean comparteEspecialidadCon(Medico otro) {
        return especialidades.stream().anyMatch(otro.especialidades::contains);
    }

    public String getNroColegiatura() {
        return nroColegiatura;
    }

    public String getRne() {
        return rne;
    }

    public String getTitulo() {
        return titulo;
    }

    public BigDecimal getTarifa() {
        return tarifa;
    }

    public String getConsultorio() {
        return consultorio;
    }

    public Especialidad getEspecialidad() {
        return especialidades.get(0);
    }

    public List<Especialidad> getEspecialidades() {
        return Collections.unmodifiableList(especialidades);
    }

    @Override
    public String obtenerNombreCompleto() {
        return titulo + " " + super.obtenerNombreCompleto();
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
                .filter(medico -> especialidad == null || medico.especialidades.contains(especialidad))
                .toList();
    }

    public List<Medico> consultarMedicos(int idEspecialidad) {
        return obtenerMedicos().stream()
                .filter(medico -> medico.especialidades.stream().anyMatch(e -> e.getIdEspecialidad() == idEspecialidad))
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
