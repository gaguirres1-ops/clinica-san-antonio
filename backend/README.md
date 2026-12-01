# Backend – Clínica San Antonio

Modelo de dominio en Java 17+ construido a partir del diagrama de clases (DCL). Cada clase del diagrama es un archivo en `src/clinicasanantonio/modelo/` con sus atributos, visibilidad, métodos y relaciones.

## Compilar

```bash
javac -encoding UTF-8 -d out src/clinicasanantonio/modelo/*.java
```

## Relaciones del diagrama

| Relación | Tipo | Implementación |
|---|---|---|
| Paciente, Medico, Administrador → Usuario | Herencia | `extends Usuario` (`Usuario` es `abstract`) |
| Paciente ◆ HistorialClinico (1 a 1) | Composición | `Paciente` crea su `HistorialClinico` (constructor no público, campo `final`) |
| HistorialClinico ◆ Diagnostico (1 a 0..*) | Composición | lista interna `diagnosticos`; el constructor de `Diagnostico` no es público |
| AgendaMedica ◆ Horario (1 a 0..*) | Composición | lista interna `horarios`; solo `AgendaMedica` crea y elimina `Horario` |
| Cita → Paciente, Medico, Horario | Asociación navegable | campos `paciente`, `medico`, `horario` |
| Cita → Pago (0..1) | Asociación navegable | `Optional<Pago> getPago()` |
| Diagnostico → Cita | Asociación navegable | campo `cita` |
| Medico → Especialidad | Asociación navegable | campo `especialidad` |
| AgendaMedica → Medico | Asociación navegable | campo `medico` |
| Administrador → AgendaMedica (0..*) | Asociación navegable | lista `agendasGestionadas` |
| SolicitudReembolso → Pago | Asociación navegable | campo `pago` |
| Notificacion → Cita | Asociación navegable | campo `cita` |
| Usuario ↔ Notificacion (M:N) | Clase intermedia | `DestinatarioNotificacion` (`leida`, `fechaLectura`) |

## Tipos del diagrama

`entero(9)` → `int` · `String(n)` → `String` con longitud validada · `Date` → `LocalDate` · `Time` → `LocalTime` · `Decimal(8,2)` → `BigDecimal` · `Boolean` → `boolean` · `List` → `List<T>`.

Los parámetros `datos` y `criterios` son `Map<String, String>`.

## Apoyos que no están en el diagrama

- `Validacion` (paquete privado): reglas de longitud, dígitos, correo y decimales.
- Cada clase guarda sus instancias en un registro en memoria para que los métodos por identificador del diagrama (`consultarCita(idCita)`, `obtenerAgenda(idMedico)`, etc.) funcionen. Se reemplazará por la capa de persistencia.
- Estados de `Pago`: `Pagado` y `Cancelado` (se cancela al aprobar un reembolso).
- Constantes de estado (`Cita.CONFIRMADA`, `Horario.OCUPADO`, `Pago.PAGADO`, …) con los mismos valores que el frontend.
