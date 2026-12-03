package clinicasanantonio.modelo;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.NoSuchElementException;

public class HistorialClinico {

    private final int idHistorial;
    private LocalDate fechaApertura;
    private final Paciente paciente;
    private final List<Diagnostico> diagnosticos = new ArrayList<>();

    HistorialClinico(Paciente paciente) {
        this.paciente = Validacion.obligatorio(paciente, "paciente");
        this.idHistorial = paciente.getIdUsuario();
        this.fechaApertura = Validacion.hoy();
    }

    public int getIdHistorial() {
        return idHistorial;
    }

    public LocalDate getFechaApertura() {
        return fechaApertura;
    }

    public Paciente getPaciente() {
        return paciente;
    }

    public List<Diagnostico> getDiagnosticos() {
        return Collections.unmodifiableList(diagnosticos);
    }

    public HistorialClinico consultarHistorial(int idPaciente) {
        Paciente encontrado = Paciente.buscar(idPaciente);
        if (encontrado == null) {
            throw new NoSuchElementException("No existe el paciente " + idPaciente + ".");
        }
        return encontrado.getHistorialClinico();
    }

    public boolean agregarDiagnostico(Diagnostico diagnostico) {
        if (diagnostico == null || diagnostico.getCita().getPaciente() != paciente || diagnosticos.contains(diagnostico)) {
            return false;
        }
        return diagnosticos.add(diagnostico);
    }

    public boolean crearHistorial(int idPaciente) {
        Paciente encontrado = Paciente.buscar(idPaciente);
        if (encontrado == null || encontrado.getHistorialClinico() != this) {
            return false;
        }
        this.fechaApertura = Validacion.hoy();
        return true;
    }
}
