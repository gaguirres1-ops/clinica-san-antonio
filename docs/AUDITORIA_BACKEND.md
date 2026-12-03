# Auditoría de inconsistencias · Backend Clínica San Antonio

Fuentes comparadas:

- **A · Java**: `backend/src/clinicasanantonio/modelo/*.java` (DCL en memoria).
- **B · SQL**: `database/01_schema.sql` y `02_seed.sql` (DBD oficial, Postgres en Supabase).
- **C · Frontend**: `core/dominio.js`, `core/controlesCita.js`, `core/autenticacion.js`, `modules/*.js`, `data/mockData.js`.
- **D · Especificación**: `docs/PROMPTS_CLAUDE_CODE.md` (PROMPT 1) y el encargo de esta sesión.

Severidad: **Alta** = rompe datos o reglas, **Media** = comportamiento distinto, **Baja** = formato o nombre.
Estado: ✅ corregido en `/backend` (Java) · 🔌 resuelto en la API · 📝 decisión documentada, sin cambio.

## 1. Atributos que el DBD agrega al DCL (Java no los tenía)

| # | Hallazgo | A vs B | Sev. | Acción |
|---|---|---|---|---|
| 1 | `Paciente`: faltan `sexo`, `seguro`, `alergias` (NOT NULL con valores por defecto en SQL). | Java sin campos · SQL `sexo char(1) check F/M`, `seguro varchar(30)`, `alergias varchar(100)` | Alta | ✅ Campos, validaciones y constructor sobrecargado con `Particular` / `Ninguna conocida`. |
| 2 | `Paciente.direccion` era obligatoria en Java; en SQL es nullable. | Java `texto` · SQL `varchar(100) null` | Media | ✅ Ahora opcional. |
| 3 | `Medico`: faltan `rne`, `titulo`, `tarifa`, `consultorio`. | SQL `titulo in ('Dr.','Dra.')`, `tarifa numeric(8,2) > 0`, `consultorio varchar(40)`, `rne varchar(10) null` | Alta | ✅ Agregados con validación. `obtenerNombreCompleto()` antepone el título (igual que `medico.nombre` del frontend). |
| 4 | `Medico` tenía **una** `Especialidad`; el DBD usa la tabla `medico_especialidad` (N:M). | Java 1:1 · SQL N:M | Alta | ✅ `List<Especialidad>`; `getEspecialidad()` devuelve la primera. Constructor sobrecargado de una especialidad. |
| 5 | `Cita`: falta `motivo` (`varchar(255) NOT NULL`). | Java sin campo | Alta | ✅ Agregado. `insertarCita` sobrecargado con motivo; sin él usa «Sin motivo registrado». |
| 6 | `Pago`: falta `codigoTransaccion` (`varchar(20) unique`, formato `TX-` + 8 hex). | Java sin campo | Alta | ✅ Agregado, único y generado en `registrarPago`. |
| 7 | `Diagnostico`: faltan `codigoCie10`, `tratamiento`, `indicaciones` (NOT NULL). `informacion_clinica` = observaciones. | Java solo `descripcion` e `informacionClinica` | Alta | ✅ Agregados. Indicaciones y observaciones usan el texto por defecto del frontend. |
| 8 | Falta la tabla/clase `CitaEvento` (línea de tiempo y reasignaciones). | Java sin clase · SQL `cita_evento` | Alta | ✅ `CitaEvento.java` (composición con `Cita`). Eventos en registro, pago, reprogramación, reasignación, cancelación y atención. |
| 9 | `Notificacion.tipo` era `String(20)`; SQL lo amplió a `varchar(40)`. | Java 20 · SQL 40 | Media | ✅ 40. |
| 10 | `Notificacion.cita` era obligatoria; en SQL `id_cita` es nullable (p. ej. «Agenda publicada»). | Java `obligatorio` · SQL `null` | Media | ✅ Opcional. |

## 2. Tipos, formatos y restricciones

| # | Hallazgo | Sev. | Acción |
|---|---|---|---|
| 11 | Fechas `timestamptz` (`fecha_registro`, `fecha_limite_pago`, `fecha_cancelacion`, `fecha_pago`, `fecha_envio`, `fecha_solicitud`, `fecha_lectura`) estaban como `LocalDate` en Java. El DBD cambió `fecha_limite_pago` a TIMESTAMP porque el plazo es de 24 h. | Alta | ✅ `LocalDateTime` en hora de Lima. `Validacion.ahora()` y `hoy()` usan `America/Lima` (antes la zona del equipo). |
| 12 | `telefono`: SQL exige `^9[0-9]{8}$`; Java aceptaba cualquier cadena de 9 dígitos. | Media | ✅ `Validacion.telefono` (acepta espacios `XXX XXX XXX` y los quita). |
| 13 | `Especialidad.descripcion` es NOT NULL en SQL; Java la permitía vacía. `nombre` es `unique`. | Media | ✅ Obligatoria y nombre único. |
| 14 | `medico.nro_colegiatura` es `unique`; Java no lo comprobaba. | Media | ✅ Validado en el constructor. |
| 15 | `Pago.METODOS` en Java era «Tarjeta», «Yape», «Plin». El frontend usa «Tarjeta de crédito / débito» (27 caracteres) y SQL limita `metodo_pago` a **20**. El seed usa «Tarjeta de crédito». | Media | ✅ Java: «Tarjeta de crédito», «Yape», «Plin». 🔌 La API recibe los ids `tarjeta` / `yape` / `plin` y guarda estas etiquetas. |
| 16 | IDs: el frontend usa strings (`PAC-001`, `CIT-0007`); SQL usa `integer generated always as identity` y las subclases comparten `id_usuario`. | Media | ✅ Java ya usaba `int`. 🔌 La API devuelve ids numéricos; el frontend mostrará `formatearCodigo('CIT', id)`. |
| 17 | `HistorialClinico`: en Java nace con el `Paciente`; en SQL se crea al primer diagnóstico (`id_paciente unique`). | Baja | 📝 Java conserva la composición 1:1 (`idHistorial = idPaciente`). 🔌 La API lo crea si no existe. |

## 3. Estados

| # | Hallazgo | Sev. | Acción |
|---|---|---|---|
| 18 | **Cita** `Pendiente de pago`, `Confirmada`, `Reprogramada`, `Atendida`, `Cancelada`: idénticos en Java, SQL y frontend. | — | ✅ Coherente. |
| 19 | **Horario** `disponible`, `ocupado`, `bloqueado`: idénticos. | — | ✅ Coherente. |
| 20 | **Pago**: SQL solo admite `Pagado` y `Cancelado`. El frontend aún usa `Pendiente`, `Reembolso pendiente` y `Reembolsado`. | Alta | ✅ Java ya alineado con SQL. 🔌 La API **no** guarda `Pendiente` (sin pago hasta pagar) y calcula `Reembolso pendiente` / `Reembolsado` desde `solicitud_reembolso`. |
| 21 | **SolicitudReembolso** `Pendiente`, `Aprobada`: idénticos en Java y SQL. El trigger `fn_reembolso_no_supera_pago` ya lo valida en SQL. | — | ✅ Coherente. |
| 22 | Aprobar un reembolso cancela el pago (como en el seed: pago `Cancelado` + solicitud `Aprobada`). El frontend no tiene pantalla para aprobar. | Baja | ✅ Java. 🔌 La API agrega `POST /reembolsos/:id/aprobar` solo para administración. |

## 4. Reglas de negocio: frontend contra Java y SQL

| # | Hallazgo | Sev. | Acción |
|---|---|---|---|
| 23 | **Reprogramar**: el frontend permite elegir un horario de **otro médico de la misma especialidad** y con fecha posterior; Java solo aceptaba la agenda del mismo médico. | Alta | ✅ `validarReprogramacion` y `actualizarDatosCita` usan `AgendaMedica.buscarPorHorario` y `comparteEspecialidadCon`. |
| 24 | **Plazo de pago**: el frontend usa `max(ahora+30 min, min(ahora+24 h, inicio−60 min))`; Java usaba «hoy + 1 día». Al reprogramar, `max(ahora+30 min, inicio−24 h)`. | Media | ✅ Portado a `Cita.calcularFechaLimitePago` y `calcularNuevoLimitePago`. 🔌 Igual en la API (SQL). |
| 25 | **Cancelar**: el frontend crea el reembolso dentro de la cancelación si hay pago `Pagado` y faltan **más** de 24 h; en Java era un paso aparte. | Media | ✅ `guardarCancelacion` genera la solicitud y registra el evento. |
| 26 | **Reasignar médico**: el frontend exige misma especialidad, médico activo y un horario equivalente libre (misma fecha y hora). Java no comprobaba la especialidad. | Media | ✅ `actualizarMedico` la comprueba. |
| 27 | **Reasignar, quién puede**: el PROMPT 1 dice «médico/administrador» pero `reasignarMedico.js` es solo `administrador`. | Media | 📝 La API sigue al frontend: **solo administrador**. |
| 28 | **Motivo**: el frontend lo marca «opcional» y muestra «Sin motivo registrado»; el PROMPT 1 dice «obligatorio» y SQL es NOT NULL. | Media | 📝 La API lo exige (400 si falta). Al migrar el formulario habrá que marcarlo como obligatorio. |
| 29 | **Agenda sin «jornada»**: el frontend guarda `medico.jornada.duracionMinutos`; SQL no tiene jornada. | Media | 🔌 `POST /horarios` toma la duración más frecuente de los horarios existentes de esa agenda (30 min si no hay). Mantiene la franja 06:00–22:00. |
| 30 | **Diagnóstico**: el frontend guarda `tratamientos[]`; SQL, un solo `tratamiento` (500). | Baja | 🔌 La API une con «; » y arma `indicaciones` como `trat: indic` unidos con «. ». |
| 31 | **Motivo de cancelación**: el frontend lo guarda en `motivoCancelacion`; SQL no tiene columna. | Baja | 🔌 Se agrega a la descripción del evento (máx. 200). |
| 32 | **Vencimiento del plazo de pago**: ni el frontend ni SQL cancelan solas las citas con plazo vencido. | Media | 📝 No se porta (nadie lo hace hoy). Queda como mejora: tarea programada. |
| 33 | **Doble reserva**: en el frontend la protege `ejecutarTransaccion`; en SQL, el índice `uq_cita_activa_por_horario`. | Alta | 🔌 `SELECT … FOR UPDATE` sobre el horario; la segunda reserva recibe **409**. |
| 34 | **Pagar una cita ya reprogramada y sin pago**: el frontend dejaba `Reprogramada` con pago pendiente; en SQL una cita pendiente no tiene pago. | Media | 🔌 La API permite pagar en `Pendiente de pago` o `Reprogramada` **sin pago existente**: la primera pasa a `Confirmada`, la segunda se mantiene `Reprogramada`. |

## 5. Autenticación

| # | Hallazgo | Sev. | Acción |
|---|---|---|---|
| 35 | El frontend guarda `credencial` = SHA-256(`dni:contraseña`) y limita el acceso a `DNI_DE_PRUEBA`. SQL guarda bcrypt (`$2a$`) y la contraseña de demo es `Clinica2026`. | Alta | 🔌 La API usa bcrypt (`bcryptjs`, cost 10). Se elimina `DNI_DE_PRUEBA`. El frontend se migra en la sesión siguiente (puente temporal en esta). |
| 36 | `Usuario.validarCredenciales` en Java compara texto plano: la JDK no trae bcrypt. | Media | 📝 El Java sigue siendo el modelo en memoria; la autenticación real vive en la API. |
| 37 | Médico inactivo: el frontend bloquea el acceso solo a médicos. | Baja | 🔌 La API bloquea (403) a **cualquier** usuario con `estado = 'inactivo'`. |
| 38 | `login.html` mezcla los grupos `paciente` y `personal`; el encargo pide tres: paciente, médico y administrador. | Baja | 🔌 `POST /auth/login` acepta `paciente`, `medico` y `administrador` (y `personal` por compatibilidad). |

## 6. Cobertura del frontend (operación → endpoint)

Ver la tabla completa en `backend-api/README.md`. No quedó ninguna acción de la interfaz sin endpoint; se agregaron `GET /citas/:id/medicos-compatibles` (lista del paso «Buscar médico»), `GET /pacientes/:id/historial` (historial previo del médico) y `GET /citas/:id/eventos` (línea de tiempo).

## 7. No portado y por qué

- Vencimiento automático del plazo de pago (hallazgo 32).
- Hash bcrypt dentro del Java (hallazgo 36).
- Recarga entre pestañas por el evento `storage` del navegador: se reemplaza por consulta periódica en la migración del frontend.
