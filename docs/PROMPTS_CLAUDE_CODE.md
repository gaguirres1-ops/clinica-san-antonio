# Prompts para Claude Code — Clínica San Antonio + Supabase

Úsalos en este orden, uno por sesión, desde la raíz del repositorio (`clinica-san-antonio/`).
Antes del Prompt 1: los archivos `01_schema.sql`, `02_seed.sql` y `03_pruebas_restricciones.sql`
deben estar en `database/` y ya ejecutados en Supabase.

---

## PROMPT 1 — API (Node + Express) conectada a Supabase

```
Contexto
Proyecto universitario "Clínica San Antonio". Hoy el frontend (HTML/CSS/JS con módulos ES, en /frontend, desplegado en Vercel)
guarda todo en localStorage (frontend/js/core/storage.js y frontend/js/data/mockData.js). El backend Java en /backend es solo el
modelo de dominio del DCL (sin servidor): NO lo toques ni lo borres. Necesito una API nueva en /backend-api que reemplace a
localStorage, usando Postgres de Supabase. La base ya está creada y poblada con database/01_schema.sql y database/02_seed.sql
(léelos: son la fuente de verdad del esquema). Despliegue: Render (plan gratis). Soy principiante con Supabase.

Stack y reglas
- Node 20+, ES modules, Express. Dependencias: express, pg, bcryptjs, jsonwebtoken, cors, helmet, express-rate-limit, dotenv.
- Conexión con `pg` (Pool) usando DATABASE_URL (Session pooler de Supabase, con ssl: { rejectUnauthorized: false }).
  NO uses supabase-js ni la clave anon. Las tablas tienen RLS activado sin políticas; el backend entra como usuario postgres.
- Variables de entorno: DATABASE_URL, JWT_SECRET, CORS_ORIGIN (lista separada por comas), PORT, REGISTRO_HABILITADO (false por defecto).
  Crea .env.example (sin secretos). Verifica que .gitignore raíz ignore `.env` y `node_modules/` (agrégalos si faltan) ANTES de crear .env.
- Todas las consultas parametrizadas ($1, $2…). Nunca concatenes SQL.
- Cada operación que cambie varias tablas va en UNA transacción (BEGIN/COMMIT/ROLLBACK) y bloquea filas con SELECT … FOR UPDATE
  (por ejemplo el horario al reservar). Si Postgres devuelve 23505 (unique) → HTTP 409; 23514/23P01 (check/exclusion) → 422;
  errores de regla de negocio → 422 con { codigo, mensaje } (mismos códigos y textos que ErrorDeDominio del frontend).
- Hora de negocio = America/Lima. El servidor corre en UTC: no uses `new Date()` para decidir "es futuro" o "hoy"; calcula con la zona de Lima.
  horario.fecha (DATE) + hora_inicio (TIME) son hora local de Lima. Las columnas timestamptz se devuelven en ISO 8601.
- Estructura: src/server.js, src/config.js, src/db.js, src/middleware/{auth,errores}.js, src/routes/*.js, src/services/*.js.
  Scripts npm: "dev" (node --watch), "start".

Autenticación
- POST /auth/login { dni, contrasena, grupo: 'paciente' | 'personal' } → busca usuario por dni, compara con bcrypt (contrasena es hash $2a$),
  rechaza estado 'inactivo' (403). El rol sale de qué subtabla contiene el id (paciente / medico / administrador).
  Con grupo 'paciente' solo acepta pacientes; con 'personal', médicos o administradores. Mensaje único para credenciales inválidas:
  "Las credenciales no son correctas." Devuelve { token (JWT 8h con sub y rol), usuario }.
- GET /auth/me. Middleware que exige Bearer token y rol. Rate limit en /auth/login (ej. 10 intentos / 15 min / IP).
- POST /auth/registro (solo paciente) detrás de REGISTRO_HABILITADO; validaciones iguales a validarDatosDeRegistro de
  frontend/js/core/autenticacion.js. Guarda el teléfono SOLO con dígitos (9 dígitos, empieza con 9). Hash con bcryptjs (cost 10).
  Elimina la lista DNI_DE_PRUEBA: en la API real cualquier DNI válido puede registrarse si el flag está activo.

Endpoints (cada uno porta la regla que hoy vive en el frontend; léelas en frontend/js/core/dominio.js, core/controlesCita.js,
modules/reservarCita.js, pagarCita.js, reprogramarCita.js, reasignarMedico.js, diagnostico.js, gestionarAgenda.js)
- GET /especialidades · GET /medicos?especialidadId= · GET /medicos/:id (con su especialidad; si hay varias, devuelve la primera como
  `especialidad` y todas en `especialidades`).
- GET /medicos/:id/horarios?desde=&hasta= (solo agenda del médico).
- POST /citas { horarioId, motivo, metodoPago? }: paciente = usuario del token. Reglas: horario 'disponible' y futuro, médico activo,
  paciente sin otra cita activa en la misma fecha/hora, motivo obligatorio. Crea cita ('Confirmada' si trae metodoPago, si no
  'Pendiente de pago' con fecha_limite_pago como en calcularFechaLimitePago), marca el horario 'ocupado', agrega cita_evento,
  si pagó crea el pago (monto = medico.tarifa, codigo_transaccion 'TX-' + 8 hex únicos) y envía las notificaciones que hoy envía el frontend.
- GET /citas (filtra por rol: paciente → las suyas; médico → las suyas; administrador → todas) y GET /citas/:id. Respuesta "detallada":
  misma forma que detallarCita() del frontend (paciente, medico, pago, diagnostico, eventos, fecha, hora, consultorio, especialidadId)
  pero con ids numéricos. Aplica puedeVerCita.
- POST /citas/:id/pago { metodoPago } (solo 'Pendiente de pago') → crea pago 'Pagado', cita 'Confirmada', evento y notificaciones.
- POST /citas/:id/cancelar { motivo? }: reglas puedeCancelarCita. Cita 'Cancelada' + fecha_cancelacion, horario 'disponible'.
  Si hay pago 'Pagado' y faltan MÁS de 24 h → crea solicitud_reembolso 'Pendiente' (monto = pago.monto).
  NO existe el estado de pago 'Reembolso pendiente': ahora eso es una fila de solicitud_reembolso. Evento + notificaciones.
- POST /citas/:id/reprogramar { horarioId }: máximo 1 reprogramación (columna reprogramada), mismo criterio de especialidad y fecha
  posterior que c_registrarReprogramacion. Libera el horario anterior, ocupa el nuevo, estado 'Reprogramada', recalcula
  fecha_limite_pago si estaba pendiente. Evento + notificaciones.
- POST /citas/:id/reasignar { medicoId } (rol médico/administrador, como reasignarMedico.js): cambia id_medico y id_horario a un
  horario equivalente del médico destino (misma especialidad), libera el anterior. Registra en cita_evento quién era el médico
  anterior y el nuevo (es el historial de reasignaciones).
- POST /citas/:id/diagnostico { diagnostico, codigoCie10, tratamientos[], observaciones } (solo el médico de la cita, cita atendible
  según puedeRegistrarDiagnostico): crea historial_clinico del paciente si no existe, inserta diagnostico
  (descripcion = diagnostico; tratamiento = tratamientos unidos con '; '; indicaciones = como en registrarAtencion();
  informacion_clinica = observaciones), cita → 'Atendida', evento, notificación al paciente.
- POST /horarios { fecha, horaInicio } y DELETE /horarios/:id (médico dueño de su agenda o administrador): la duración se toma de
  los horarios existentes de esa agenda (no existe "jornada" en la BD). Solo se borran horarios 'disponible' y futuros.
  Los cruces los impide la BD (23P01): tradúcelo a mensaje claro.
- GET /notificaciones (del usuario del token, más recientes primero) · PATCH /notificaciones/:id/leida · POST /notificaciones/leer-todas.
  Una notificación con destinatario "administrador" y sin id se expande a UNA fila de destinatario_notificacion por cada administrador.
  Campo `tipo` de notificacion = el título que hoy usa el frontend.
- GET /health (sin auth) que haga `select 1`.

Equivalencias frontend → BD (el JSON que devuelves debe conservar los nombres del frontend, con ids numéricos)
- paciente.nombre = nombres + ' ' + apellidos · medico.nombre = titulo + ' ' + nombres + ' ' + apellidos · medico.cmp = nro_colegiatura
- medico.activo = (usuario.estado = 'activo') · paciente.telefono se formatea 'XXX XXX XXX' solo al responder.
- cita.creadaEn = fecha_registro · cita.fecha/hora = horario.fecha / horario.hora_inicio ('HH:MM') · cita.consultorio = medico.consultorio
- pago: no existe pago 'Pendiente'. estado devuelto: 'Pagado' | 'Reembolso pendiente' (solicitud 'Pendiente') | 'Reembolsado' (solicitud 'Aprobada').
  pago.metodo = metodo_pago · pago.transaccion = codigo_transaccion · pago.fechaLimite = cita.fecha_limite_pago
- historialClinico[] del frontend = diagnostico JOIN cita: diagnostico = descripcion, codigoCie10, tratamiento, indicaciones,
  observaciones = informacion_clinica, registradoEn = fecha_registro.
- horario: { id, medicoId, fecha, hora, duracionMinutos (fin - inicio), estado, citaId (cita activa del horario o null) }

Entrega
1. Implementa todo, arranca con `npm run dev` y prueba con curl o un archivo .http: login de paciente (11111111), médico (22222222) y
   administrador (33333333) con la contraseña de demo del seed; reservar → pagar → cancelar → reembolso; doble reserva simultánea
   del mismo horario (debe dar 409 la segunda); reprogramar; diagnóstico.
2. Escribe tests de integración con node:test para: doble reserva, reembolso solo >24 h, una sola reprogramación, permisos por rol.
3. README en backend-api/ con: variables de entorno, cómo correr local, cómo desplegar en Render (Root Directory = backend-api,
   Build = npm install, Start = npm start).
4. No modifiques frontend/ en esta sesión. Al terminar, lista los endpoints y cualquier regla que no pudiste portar.
```

---

## PROMPT 2 — Conectar el frontend a la API

```
Contexto
Ya existe /backend-api (Express + Supabase) con los endpoints descritos en backend-api/README.md. El frontend (/frontend, JS con módulos ES)
todavía usa localStorage síncrono: frontend/js/core/storage.js, data/mockData.js y las funciones de core/dominio.js, core/controlesCita.js,
core/autenticacion.js y modules/*.js. Quiero reemplazar localStorage por la API, SIN cambiar el diseño ni los textos de la interfaz.

Tareas
1. Crea frontend/js/core/api.js: fetch con base URL desde frontend/js/config.js (API_URL = 'http://localhost:3000' en local; la de Render en
   producción), cabecera Authorization Bearer, token en sessionStorage, manejo de 401 (cerrar sesión y volver a login.html) y de
   errores { codigo, mensaje } → lanzar ErrorDeDominio / ErrorDeAcceso con el mismo texto que ya muestra la UI.
2. Convierte a async/await las funciones que hoy leen o escriben en storage y actualiza TODOS los llamadores (render incluido).
   Hazlo por módulo, en este orden, y haz un commit por módulo, probando en el navegador cada uno antes de seguir:
   autenticación/login → catálogo (especialidades, médicos) → reservarCita → pagarCita → misCitas/detalleCita → cancelar →
   reprogramarCita → reasignarMedico → diagnostico → gestionarAgenda → notificaciones.
3. La lógica de negocio ya vive en la API: elimina del frontend lo que duplica reglas de escritura (ejecutarTransaccion, ocuparHorario,
   liberarHorario, registrarEventoCita, notificar, etc.). Conserva en el frontend solo validaciones de formulario y formato.
4. Ids: ahora son números. Donde la interfaz muestra "CIT-0001", "PAC-001", etc., usa un helper formatearCodigo('CIT', id) en ui.js.
5. El estado de pago 'Pendiente' ya no existe: una cita 'Pendiente de pago' no tiene pago; el pago aparece al pagar.
   'Reembolso pendiente' / 'Reembolsado' vienen calculados por la API (ver README de backend-api).
6. La sincronización entre pestañas (evento 'storage' y suscribir) se reemplaza por recarga al volver a enfocar la pestaña
   y un refresco cada 60 s en la bandeja de notificaciones.
7. Estados de carga y error: la API en Render (plan gratis) tarda ~50 s en responder tras estar inactiva. Muestra un indicador
   "Conectando con el servidor…" en el primer request y un mensaje claro si falla.
8. Elimina mockData.js, USUARIOS_DEMO, DNI_DE_PRUEBA, REGISTRO_HABILITADO fijo, el campo `credencial` y el cálculo SHA-256 en el cliente,
   y el aviso "Modo demostración"/restablecer datos de index.html. Mantén cie10.js.
9. Al final: busca referencias huérfanas (grep de storage., mockData, localStorage) y corre la app completa con los 3 roles.
No toques /backend ni /database.
```
