import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { CONTRASENA_DE_PRUEBA, Fixtures, cerrarBase, iniciarEntorno } from './ayudas.js';
import { consultar } from '../src/db.js';

describe('autenticación', () => {
  const fixtures = new Fixtures();
  let entorno;
  let paciente;
  let medico;
  let inactivo;

  before(async () => {
    entorno = await iniciarEntorno();
    const especialidad = await fixtures.crearEspecialidad('Auth');
    paciente = await fixtures.crearPaciente();
    medico = await fixtures.crearMedico(especialidad);
    inactivo = await fixtures.crearPaciente({ estado: 'inactivo' });
  });

  after(async () => {
    await fixtures.limpiar();
    await entorno.cerrar();
    await cerrarBase();
  });

  const iniciar = (dni, contrasena, grupo) => entorno.api('POST', '/auth/login', { cuerpo: { dni, contrasena, grupo } });

  test('login correcto de paciente, médico y administrador de demostración', async () => {
    for (const [dni, grupo, rol] of [['11111111', 'paciente', 'paciente'], ['22222222', 'medico', 'medico'], ['33333333', 'administrador', 'administrador']]) {
      const { estado, cuerpo } = await iniciar(dni, 'Clinica2026', grupo);
      assert.equal(estado, 200, `${rol} debe poder entrar`);
      assert.equal(cuerpo.usuario.rol, rol);
      assert.ok(cuerpo.token.split('.').length === 3);
      assert.equal(cuerpo.usuario.contrasena, undefined);
    }
  });

  test('el grupo "personal" admite médicos y administradores pero no pacientes', async () => {
    assert.equal((await iniciar('22222222', 'Clinica2026', 'personal')).estado, 200);
    assert.equal((await iniciar('33333333', 'Clinica2026', 'personal')).estado, 200);
    assert.equal((await iniciar('11111111', 'Clinica2026', 'personal')).estado, 401);
  });

  test('credenciales incorrectas devuelven siempre el mismo mensaje', async () => {
    const mensaje = 'Las credenciales no son correctas.';
    const claveMala = await iniciar(paciente.dni, 'Equivocada1', 'paciente');
    const dniInexistente = await iniciar('12345670', CONTRASENA_DE_PRUEBA, 'paciente');
    const grupoEquivocado = await iniciar(medico.dni, CONTRASENA_DE_PRUEBA, 'paciente');
    for (const respuesta of [claveMala, dniInexistente, grupoEquivocado]) {
      assert.equal(respuesta.estado, 401);
      assert.equal(respuesta.cuerpo.mensaje, mensaje);
      assert.equal(respuesta.cuerpo.codigo, 'credenciales-invalidas');
    }
  });

  test('un usuario inactivo no entra (403) aunque la clave sea correcta', async () => {
    const { estado, cuerpo } = await iniciar(inactivo.dni, CONTRASENA_DE_PRUEBA, 'paciente');
    assert.equal(estado, 403);
    assert.equal(cuerpo.codigo, 'cuenta-inactiva');
  });

  test('un token deja de servir si el usuario pasa a inactivo', async () => {
    const token = await fixtures.iniciarSesion(entorno, paciente, 'paciente');
    assert.equal((await entorno.api('GET', '/auth/me', { token })).estado, 200);
    await consultar("update usuario set estado = 'inactivo' where id_usuario = $1", [paciente.id]);
    try {
      assert.equal((await entorno.api('GET', '/auth/me', { token })).estado, 403);
    } finally {
      await consultar("update usuario set estado = 'activo' where id_usuario = $1", [paciente.id]);
    }
  });

  test('valida el formato de la entrada', async () => {
    assert.equal((await iniciar('123', 'x', 'paciente')).estado, 400);
    assert.equal((await iniciar('11111111', '', 'paciente')).estado, 400);
    assert.equal((await iniciar('11111111', 'Clinica2026', 'otro')).estado, 400);
    assert.equal((await entorno.api('POST', '/auth/login', { cuerpo: ['x'] })).estado, 400);
    const jsonRoto = await entorno.api('POST', '/auth/login', { crudo: '{"dni":' });
    assert.equal(jsonRoto.estado, 400);
    assert.equal(jsonRoto.cuerpo.codigo, 'json-invalido');
  });

  test('rechaza cuerpos de más de 100 kb', async () => {
    const enorme = JSON.stringify({ dni: '11111111', contrasena: 'x'.repeat(150_000), grupo: 'paciente' });
    const { estado } = await entorno.api('POST', '/auth/login', { crudo: enorme });
    assert.equal(estado, 413);
  });

  test('GET /auth/me exige un token válido', async () => {
    assert.equal((await entorno.api('GET', '/auth/me')).estado, 401);
    assert.equal((await entorno.api('GET', '/auth/me', { token: 'abc.def.ghi' })).estado, 401);
    const token = await fixtures.iniciarSesionDeDemo(entorno, '11111111', 'paciente');
    const { estado, cuerpo } = await entorno.api('GET', '/auth/me', { token });
    assert.equal(estado, 200);
    assert.equal(cuerpo.usuario.dni, '11111111');
  });

  test('las rutas inexistentes responden 404 con el formato único', async () => {
    const { estado, cuerpo } = await entorno.api('GET', '/no-existe');
    assert.equal(estado, 404);
    assert.deepEqual(Object.keys(cuerpo).sort(), ['codigo', 'mensaje']);
  });

  test('el registro está deshabilitado por defecto', async () => {
    const { estado } = await entorno.api('POST', '/auth/registro', { cuerpo: {} });
    assert.equal(estado, 403);
  });
});

describe('registro de pacientes (habilitado)', () => {
  const fixtures = new Fixtures();
  let entorno;
  const dni = `7${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;

  before(async () => {
    entorno = await iniciarEntorno({ configuracion: { registroHabilitado: true } });
  });

  after(async () => {
    const { rows } = await consultar('select id_usuario from usuario where dni = $1', [dni]);
    fixtures.usuarios.push(...rows.map((fila) => fila.id_usuario));
    await fixtures.limpiar();
    await entorno.cerrar();
    await cerrarBase();
  });

  const datos = (extra = {}) => ({
    dni, nombres: 'Ana', apellidos: 'Prueba Registro', fechaNacimiento: '1995-05-05', sexo: 'F',
    telefono: '987 654 321', correo: `registro.${dni}@test.local`, contrasena: 'Registro2026', confirmacion: 'Registro2026', ...extra,
  });

  test('valida cada campo con mensajes en español', async () => {
    const casos = [
      [{ dni: '12' }, 'El DNI debe tener 8 dígitos.'],
      [{ telefono: '812345678' }, 'Ingresa un celular de 9 dígitos que empiece con 9.'],
      [{ correo: 'sin-arroba' }, 'Ingresa un correo válido.'],
      [{ contrasena: 'corta1', confirmacion: 'corta1' }, 'Usa al menos 8 caracteres.'],
      [{ contrasena: 'soloLetrasAqui', confirmacion: 'soloLetrasAqui' }, 'Combina letras y números.'],
      [{ confirmacion: 'Otra2026xx' }, 'Las contraseñas no coinciden.'],
      [{ sexo: 'X' }, 'El sexo no es válido.'],
      [{ fechaNacimiento: '2999-01-01' }, 'Ingresa una fecha de nacimiento válida.'],
    ];
    for (const [extra, mensaje] of casos) {
      const { estado, cuerpo } = await entorno.api('POST', '/auth/registro', { cuerpo: datos(extra) });
      assert.equal(estado, 400, mensaje);
      assert.equal(cuerpo.mensaje, mensaje);
    }
  });

  test('crea la cuenta, guarda el teléfono solo con dígitos y permite iniciar sesión', async () => {
    const { estado, cuerpo } = await entorno.api('POST', '/auth/registro', { cuerpo: datos() });
    assert.equal(estado, 201);
    assert.equal(cuerpo.usuario.rol, 'paciente');
    const { rows: [fila] } = await consultar('select telefono, contrasena from usuario where dni = $1', [dni]);
    assert.equal(fila.telefono, '987654321');
    assert.match(fila.contrasena, /^\$2[aby]\$10\$/);
    const login = await entorno.api('POST', '/auth/login', { cuerpo: { dni, contrasena: 'Registro2026', grupo: 'paciente' } });
    assert.equal(login.estado, 200);
  });

  test('un DNI o correo repetido devuelve 409', async () => {
    const mismoDni = await entorno.api('POST', '/auth/registro', { cuerpo: datos({ correo: `otro.${dni}@test.local` }) });
    assert.equal(mismoDni.estado, 409);
    assert.equal(mismoDni.cuerpo.codigo, 'dni-duplicado');
    const mismoCorreo = await entorno.api('POST', '/auth/registro', { cuerpo: datos({ dni: '11111112' }) });
    assert.equal(mismoCorreo.estado, 409);
    assert.equal(mismoCorreo.cuerpo.codigo, 'correo-duplicado');
  });
});

describe('límite de intentos de login', () => {
  let entorno;
  before(async () => {
    entorno = await iniciarEntorno({ app: { limiteLogin: 3 } });
  });
  after(async () => {
    await entorno.cerrar();
    await cerrarBase();
  });

  test('tras 3 intentos fallidos responde 429', async () => {
    const intento = () => entorno.api('POST', '/auth/login', { cuerpo: { dni: '11111111', contrasena: 'Incorrecta9', grupo: 'paciente' } });
    for (let i = 0; i < 3; i += 1) assert.equal((await intento()).estado, 401);
    const bloqueado = await intento();
    assert.equal(bloqueado.estado, 429);
    assert.equal(bloqueado.cuerpo.codigo, 'demasiados-intentos');
  });
});
