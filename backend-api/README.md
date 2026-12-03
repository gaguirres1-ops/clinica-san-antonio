# API · Clínica San Antonio

API REST en Node.js + Express que reemplaza al `localStorage` del frontend. Guarda todo en PostgreSQL (Supabase) y entra con el usuario `postgres` por el **Session pooler**: no usa `supabase-js` ni la clave `anon`.

Este README es el **contrato** para migrar el frontend.

## Variables de entorno

| Variable | Obligatoria | Ejemplo / descripción |
|---|---|---|
| `DATABASE_URL` | Sí | Cadena del **Session pooler** de Supabase (`postgresql://postgres.<ref>:<clave>@aws-1-<región>.pooler.supabase.com:5432/postgres`). Cópiala de *Connect → Session pooler*. |
| `JWT_SECRET` | Sí | Texto aleatorio de **32 caracteres o más** (el servidor no arranca si es corto). |
| `CORS_ORIGIN` | En producción | URLs del frontend separadas por comas: `https://mi-app.vercel.app,http://localhost:5500`. |
| `PORT` | No | Render lo asigna solo. Local: `3000`. |
| `REGISTRO_HABILITADO` | No | `false` por defecto. Con `true` se abre `POST /auth/registro`. |

El servidor busca el `.env` en `backend-api/.env` y luego en la raíz del repositorio. El archivo `.env` está ignorado por Git: **nunca lo subas**. Usa `.env.example` como guía.

Generar un secreto: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

## Correr en local (Windows)

```powershell
cd backend-api
npm install
npm run db:check     # verifica la conexión y que existan las 16 tablas
npm run dev          # http://localhost:3000  (se reinicia al guardar)
```

Otros scripts:

| Comando | Qué hace |
|---|---|
| `npm start` | Arranque de producción. |
| `npm test` | Tests de integración (`node:test`) contra la base. Crean usuarios y horarios temporales y los **borran al terminar**. |
| `npm run smoke` | Recorre el flujo real contra la API ya levantada (`API_URL`, por defecto `http://localhost:3000`) y muestra una tabla PASS/FAIL. |
| `npm run credenciales` | Lee `database/02_seed.sql`, genera `docs/CREDENCIALES_DEMO.txt` y comprueba que cada cuenta inicie sesión. |
| `npm run db:check` | Comprueba la conexión y las tablas. |

Hay ejemplos listos para probar a mano en [`requests.http`](requests.http) (extensión *REST Client* de VS Code).

## Desplegar en Render (plan gratis)

1. Entra a <https://render.com> y crea una cuenta con GitHub (*Get Started*).
2. **New + → Web Service** y conecta el repositorio `clinica-san-antonio`. Autoriza el acceso cuando lo pida.
3. Configura:
   - **Root Directory:** `backend-api`
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
   - **Health Check Path:** `/health`
4. En **Environment** agrega `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGIN` (la URL de tu frontend en Vercel, sin `/` final) y `REGISTRO_HABILITADO=false`.
5. **Create Web Service**. Cuando termine verás una URL como `https://clinica-san-antonio-api.onrender.com`. Prueba `…/health`: debe responder `{"estado":"ok"}`.
6. En el frontend, pon esa URL como `API_URL` en `frontend/js/config.js` y vuelve a desplegar en Vercel.

> El plan gratis **duerme tras ~15 minutos sin tráfico**: la primera respuesta tarda ~50 s. Por eso el frontend muestra «Conectando con el servidor…».

Si `/health` responde `503`, revisa `DATABASE_URL` (debe ser la del **Session pooler**, puerto `5432`) en los *Logs* de Render.

## Convenciones

- **Autenticación:** `Authorization: Bearer <token>` (JWT de 8 h). El token no basta: en cada petición se comprueba que el usuario siga `activo`.
- **Ids numéricos.** El frontend muestra `CIT-0007` con `formatearCodigo('CIT', id)`.
- **Hora de negocio:** `America/Lima`. `fecha` es `AAAA-MM-DD` y `hora` es `HH:MM`, ambas locales. Los campos con fecha y hora (`creadaEn`, `fechaPago`…) son ISO 8601 en UTC.
- **Listas:** `{ "datos": [...] }`; las paginadas añaden `total`, `limite`, `desplazamiento`.
- **Errores:** siempre `{ "codigo": "...", "mensaje": "..." }` (los de validación añaden `campo`). Nunca se devuelve SQL ni trazas.

| Estado | Cuándo |
|---|---|
| 400 | Entrada inválida (`codigo: "validacion"`, `json-invalido`). |
| 401 | Falta el token, expiró o credenciales incorrectas. |
| 403 | Sin permiso, cuenta inactiva, o la cita no es tuya. |
| 404 | No existe el recurso o la ruta. |
| 409 | Conflicto: horario ya ocupado (`horario-no-disponible`), DNI o correo repetido. |
| 413 | Cuerpo de más de 100 kb. |
| 422 | Regla de negocio incumplida (`codigo` y `mensaje` iguales a los `ErrorDeDominio` del frontend). |
| 429 | Demasiadas solicitudes o intentos de login. |
| 500 | Error inesperado (`error-interno`). |

## Endpoints

Roles: **P** paciente · **M** médico · **A** administrador.

### Sesión

| Método y ruta | Rol | Descripción |
|---|---|---|
| `GET /health` | — | `{ "estado": "ok" }` tras un `select 1` (503 si la base no responde). |
| `POST /auth/login` | — | `{ dni, contrasena, grupo }` con `grupo` = `paciente`, `medico`, `administrador` (o `personal`). 10 intentos fallidos / 15 min / IP. |
| `GET /auth/me` | todos | Perfil del token. |
| `POST /auth/registro` | — | Solo si `REGISTRO_HABILITADO=true`. Crea un paciente y devuelve `{ token, usuario }` (201). |

```http
POST /auth/login
{ "dni": "11111111", "contrasena": "Clinica2026", "grupo": "paciente" }

200 { "token": "eyJ…", "usuario": { "id": 2, "rol": "paciente", "nombre": "María Fernanda Quispe Huamán",
                                    "dni": "11111111", "correo": "mfquispe@correo.pe", "detalle": "DNI 11111111" } }
401 { "codigo": "credenciales-invalidas", "mensaje": "Las credenciales no son correctas." }
403 { "codigo": "cuenta-inactiva", "mensaje": "Tu cuenta no está activa. Comunícate con administración." }
429 { "codigo": "demasiados-intentos", "mensaje": "Demasiados intentos de ingreso. Espera 15 minutos e inténtalo nuevamente." }
```

`POST /auth/registro` recibe `{ dni, nombres, apellidos, fechaNacimiento, sexo ("F"|"M"), telefono, correo, contrasena, confirmacion?, direccion? }`. Contraseña: mínimo 8, letras y números. Teléfono: 9 dígitos que empiezan con 9 (se guarda sin espacios).

### Catálogo

| Método y ruta | Rol | Descripción |
|---|---|---|
| `GET /especialidades` | todos | `{ datos: [{ id, nombre, descripcion }] }` |
| `GET /medicos?especialidadId=&incluirInactivos=` | todos | Médicos activos. `incluirInactivos=true` solo lo respeta el administrador. |
| `GET /medicos/:id` | todos | Un médico (los inactivos solo los ve el administrador). |
| `GET /medicos/:id/horarios?desde=&hasta=&soloDisponibles=` | todos | Agenda del médico. Por defecto 28 días desde hoy; máximo 92 días. |
| `GET /horarios?medicoId=&desde=&hasta=` | todos | Igual; un médico sin `medicoId` ve su propia agenda. |

Médico: `{ id, nombre ("Dr. Carlos Mendoza Ríos"), titulo, nombres, apellidos, cmp, rne, tarifa, consultorio, activo, especialidadId, especialidad, especialidades[] }`.
Horario: `{ id, medicoId, fecha, hora, duracionMinutos, estado, reservable, citaId }` (`citaId` solo es visible para el administrador, el médico y el paciente dueño).

### Citas

`GET /citas` y `GET /citas/:id` devuelven la cita **detallada** (misma forma que `detallarCita()` del frontend, con ids numéricos):

```json
{ "id": 7, "pacienteId": 2, "medicoId": 10, "especialidadId": 2, "horarioId": 345,
  "fecha": "2026-12-09", "hora": "08:30", "duracionMinutos": 30, "consultorio": "Consultorio 204 · Piso 2",
  "motivo": "…", "estado": "Confirmada", "creadaEn": "2026-12-05T14:10:00.000Z",
  "reprogramada": false, "reprogramaciones": 0, "fechaLimitePago": null, "canceladaEn": null,
  "paciente": { "id": 2, "nombre": "…", "dni": "…", "telefono": "987 654 321", "fechaNacimiento": "…", "sexo": "F", "seguro": "…", "alergias": "…", "correo": "…" },
  "medico": { … },
  "pago": { "id": 5, "citaId": 7, "monto": 150, "metodo": "Yape", "estado": "Pagado", "transaccion": "TX-9F3A21BC", "fechaPago": "…", "fechaLimite": null },
  "diagnostico": null,
  "eventos": [ { "fecha": "…", "descripcion": "Cita registrada desde el portal del paciente.", "actor": "María Fernanda Quispe Huamán" } ] }
```

- Una cita `Pendiente de pago` **no tiene pago** (`pago: null`): el plazo está en `fechaLimitePago`.
- `pago.estado` es `Pagado`, `Reembolso pendiente` (solicitud `Pendiente`), `Reembolsado` (solicitud `Aprobada`) o `Cancelado`.
- Diagnóstico: `{ id, citaId, pacienteId, medicoId, fecha, diagnostico, codigoCie10, tratamiento, indicaciones, observaciones, registradoEn }` (tratamientos unidos con «; »).

Filtros de `GET /citas` (todos opcionales): `estado`, `activas=true`, `futuras=true`, `desde`, `hasta` (`AAAA-MM-DD`), `medicoId` y `pacienteId` (el rol los acota), `atendibles=true` (solo personal), `orden=desc`, `limite` (100, máx. 200), `desplazamiento`. El paciente solo ve sus citas; el médico, las suyas; el administrador, todas.

| Método y ruta | Rol | Cuerpo | Respuesta |
|---|---|---|---|
| `POST /citas` | P | `{ horarioId, motivo, metodoPago? }` | 201 cita. Con `metodoPago` (`tarjeta` \| `yape` \| `plin`) nace `Confirmada` con pago; sin él, `Pendiente de pago`. |
| `POST /citas/:id/pago` | P | `{ metodoPago }` | 201 cita. Solo `Pendiente de pago` o `Reprogramada` sin pago, dentro del plazo. |
| `POST /citas/:id/cancelar` | P (suya), A | `{ motivo? }` | `{ cita, reembolso }`. Reembolso si hay pago `Pagado` y faltan **más de 24 h**. |
| `POST /citas/:id/reprogramar` | P (suya) | `{ horarioId }` | Cita. Una sola vez, misma especialidad, fecha posterior. |
| `POST /citas/:id/reasignar` | A | `{ medicoId }` | `{ cita, medicoSaliente, medicoDestino }`. Mismo día y hora, misma especialidad. |
| `POST /citas/:id/diagnostico` | M (de la cita) | `{ diagnostico, codigoCie10?, tratamientos:[{tratamiento,indicaciones}], observaciones? }` | 201 cita `Atendida`. |
| `GET /citas/:id/eventos` | quien la ve | — | `{ datos: [...] }` línea de tiempo. |
| `GET /citas/:id/medicos-compatibles` | A | — | Médicos activos de la misma especialidad con el horario libre (incluye `horarioId`). |
| `GET /pacientes/:id/historial` | P (propio), M (sus pacientes), A | `?limite=` | Diagnósticos previos, más recientes primero. |

Códigos de negocio (422 salvo indicación): `cruce-de-horario`, `medico-inactivo`, `sin-pago-pendiente`, `plazo-de-pago-vencido`, `cancelacion-no-permitida`, `reprogramacion-no-permitida`, `horario-invalido`, `cita-no-reasignable`, `medico-incompatible`, `horario-inexistente`, `cita-no-atendible`; `horario-no-disponible` (409).

### Agenda

| Método y ruta | Rol | Cuerpo |
|---|---|---|
| `POST /horarios` | M (propia), A | `{ fecha, horaInicio, medicoId? }` (el administrador debe indicar `medicoId`). La duración sale de los horarios existentes de la agenda. Entre 06:00 y 22:00, futuro, sin cruces. Responde 201. |
| `DELETE /horarios/:id` | M (propia), A | Solo `disponible`, futuro y sin citas en su historial. |

Códigos: `horario-cruzado`, `horario-fuera-de-jornada`, `horario-pasado`, `horario-no-eliminable`, `horario-con-historial`. Al agregar o eliminar como administrador se notifica al médico.

### Notificaciones

| Método y ruta | Descripción |
|---|---|
| `GET /notificaciones?soloNoLeidas=&limite=&desplazamiento=` | `{ datos, total, noLeidas, limite, desplazamiento }`, más recientes primero. Cada una: `{ id, titulo, mensaje, citaId, fecha, leida, fechaLectura }`. |
| `PATCH /notificaciones/:id/leida` | Marca una como leída. |
| `POST /notificaciones/leer-todas` | `{ marcadas }`. |

Las dirigidas a «administrador» se guardan como **una fila por cada administrador**.

### Reembolsos (administración)

| Método y ruta | Descripción |
|---|---|
| `GET /reembolsos?estado=Pendiente\|Aprobada` | Solicitudes de reembolso. |
| `POST /reembolsos/:id/aprobar` | Aprueba y deja el pago en `Cancelado` (`Reembolsado` en la vista). |

## Cobertura de acciones del frontend

| Acción de la interfaz | Endpoint |
|---|---|
| Iniciar sesión / cerrar sesión (borrar el token) | `POST /auth/login`, `GET /auth/me` |
| Crear cuenta de paciente | `POST /auth/registro` |
| Elegir especialidad y médico | `GET /especialidades`, `GET /medicos` |
| Ver agenda y elegir horario | `GET /medicos/:id/horarios` |
| Reservar (pagar ahora o después) | `POST /citas` |
| Pagar una cita pendiente | `POST /citas/:id/pago` |
| Mis citas / detalle / citas por atender / citas existentes | `GET /citas`, `GET /citas/:id` |
| Cancelar | `POST /citas/:id/cancelar` |
| Reprogramar | `POST /citas/:id/reprogramar` |
| Reasignar médico (buscar compatibles y confirmar) | `GET /citas/:id/medicos-compatibles`, `POST /citas/:id/reasignar` |
| Registrar diagnóstico y ver historial previo | `POST /citas/:id/diagnostico`, `GET /pacientes/:id/historial` |
| Agregar y eliminar horarios de atención | `POST /horarios`, `DELETE /horarios/:id` |
| Campana de notificaciones | `GET /notificaciones`, `PATCH …/leida`, `POST …/leer-todas` |

## Seguridad

`helmet`, CORS solo para `CORS_ORIGIN`, cuerpo máximo de 100 kb, límite global (600 solicitudes / 15 min / IP) y de login, contraseñas con bcrypt (cost 10), JWT HS256 de 8 h, consultas siempre parametrizadas, transacciones con `SELECT … FOR UPDATE` y cierre ordenado con `SIGTERM`. Los errores internos nunca devuelven SQL ni trazas, y el log del servidor no incluye datos personales.
