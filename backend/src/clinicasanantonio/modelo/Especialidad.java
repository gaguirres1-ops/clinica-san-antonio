package clinicasanantonio.modelo;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

public final class Especialidad {

    private static final Map<Integer, Especialidad> REGISTRO = new LinkedHashMap<>();

    private final int idEspecialidad;
    public final String nombre;
    private String descripcion;

    public Especialidad(int idEspecialidad, String nombre, String descripcion) {
        this.idEspecialidad = Validacion.entero(idEspecialidad, "idEspecialidad");
        this.nombre = Validacion.texto(nombre, 40, "nombre");
        this.descripcion = Validacion.texto(descripcion, 100, "descripcion");
        if (REGISTRO.containsKey(idEspecialidad)) {
            throw new IllegalArgumentException("Ya existe la especialidad " + idEspecialidad + ".");
        }
        boolean nombreRepetido = REGISTRO.values().stream().anyMatch(existente -> existente.nombre.equalsIgnoreCase(this.nombre));
        if (nombreRepetido) {
            throw new IllegalArgumentException("Ya existe una especialidad llamada " + this.nombre + ".");
        }
        REGISTRO.put(idEspecialidad, this);
    }

    static Especialidad buscar(int idEspecialidad) {
        return REGISTRO.get(idEspecialidad);
    }

    public int getIdEspecialidad() {
        return idEspecialidad;
    }

    public String getDescripcion() {
        return descripcion;
    }

    public List<Especialidad> listarEspecialidades() {
        return List.copyOf(REGISTRO.values());
    }

    public Especialidad obtenerEspecialidad(int idEspecialidad) {
        Especialidad especialidad = buscar(idEspecialidad);
        if (especialidad == null) {
            throw new NoSuchElementException("No existe la especialidad " + idEspecialidad + ".");
        }
        return especialidad;
    }
}
