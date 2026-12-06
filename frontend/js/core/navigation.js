// Enrutador por hash (#/ruta?param=valor).
// Registra los módulos, controla el acceso según el rol, monta y desmonta la vista activa y ofrece
// construirHash para generar enlaces.

const rutas = new Map();
const oyentesDeCambio = new Set();

let contenedorVista = null;
let obtenerContexto = () => ({});
let rutaPorDefecto = 'inicio';
let desmontarVistaActual = null;

// Registra los módulos como rutas con sus roles permitidos.
export function registrarRutas(definiciones) {
  definiciones.forEach((definicion) => {
    if (!definicion?.id || typeof definicion.montar !== 'function') {
      throw new Error('Cada módulo debe exportar un objeto con "id" y "montar".');
    }
    if (rutas.has(definicion.id)) throw new Error(`La ruta "${definicion.id}" ya fue registrada.`);
    rutas.set(definicion.id, { menu: true, roles: [], ...definicion });
  });
}

// Arma el hash de una ruta con sus parámetros.
export function construirHash(id, params = {}) {
  const consulta = new URLSearchParams(
    Object.entries(params).filter(([, valor]) => valor !== undefined && valor !== null && valor !== ''),
  ).toString();
  return `#/${id}${consulta ? `?${consulta}` : ''}`;
}

// Lee la ruta y los parámetros del hash actual.
export function leerRutaActual() {
  const [ruta, consulta = ''] = location.hash.replace(/^#\/?/, '').split('?');
  return { id: ruta || rutaPorDefecto, params: Object.fromEntries(new URLSearchParams(consulta)) };
}

// Navega a una ruta (o la recarga si ya está en ella).
export function navegar(id, params = {}) {
  const destino = construirHash(id, params);
  if (location.hash === destino) {
    refrescarVista();
    return;
  }
  location.hash = destino;
}

// Indica si un rol puede entrar a una ruta.
export function puedeAcceder(id, rol) {
  return Boolean(rutas.get(id)?.roles.includes(rol));
}

// Devuelve la definición de una ruta.
export function obtenerRuta(id) {
  return rutas.get(id) ?? null;
}

// Lista las rutas del menú visibles para un rol.
export function rutasDelMenu(rol) {
  return [...rutas.values()].filter((ruta) => ruta.menu && ruta.roles.includes(rol));
}

// Registra un oyente que se ejecuta al cambiar de ruta.
export function alCambiarRuta(oyente) {
  oyentesDeCambio.add(oyente);
  return () => oyentesDeCambio.delete(oyente);
}

// Muestra un aviso cuando un módulo falla al cargar.
function renderizarErrorDeMontaje(raiz, ruta, error) {
  console.error(`Error al montar "${ruta.id}":`, error);
  raiz.innerHTML = `
    <section class="panel">
      <div class="aviso aviso--peligro">
        <div><strong>No se pudo cargar "${ruta.titulo}".</strong>Revisa la consola del navegador para más detalles.</div>
      </div>
    </section>`;
}

// Monta el módulo de la ruta actual en el contenedor.
export function refrescarVista() {
  const { id, params } = leerRutaActual();
  const contexto = obtenerContexto();
  const ruta = rutas.get(id);

  if (!ruta || !ruta.roles.includes(contexto.rol)) {
    if (id === rutaPorDefecto) throw new Error(`La ruta por defecto "${rutaPorDefecto}" no está disponible para el rol "${contexto.rol}".`);
    history.replaceState(null, '', construirHash(rutaPorDefecto));
    refrescarVista();
    return;
  }

  desmontarVistaActual?.();
  desmontarVistaActual = null;

  const raiz = document.createElement('div');
  raiz.className = 'vista__contenido';
  contenedorVista.replaceChildren(raiz);

  try {
    const desmontar = ruta.montar(raiz, { ...contexto, params, navegar });
    desmontarVistaActual = typeof desmontar === 'function' ? desmontar : null;
  } catch (error) {
    renderizarErrorDeMontaje(raiz, ruta, error);
  }

  document.title = `${ruta.titulo} · Clínica San Antonio`;
  window.scrollTo({ top: 0 });
  contenedorVista.focus({ preventScroll: true });
  oyentesDeCambio.forEach((oyente) => oyente(ruta));
}

// Inicia el enrutador por hash y dibuja la primera vista.
export function iniciarNavegacion({ contenedor, contexto, rutaInicial = 'inicio' }) {
  contenedorVista = contenedor;
  obtenerContexto = contexto;
  rutaPorDefecto = rutaInicial;
  window.addEventListener('hashchange', refrescarVista);
  refrescarVista();
}
