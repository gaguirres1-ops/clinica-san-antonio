const HOSTS_LOCALES = ['localhost', '127.0.0.1'];

export const API_URL_PRODUCCION = '';
export const API_URL = HOSTS_LOCALES.includes(location.hostname) ? 'http://localhost:3000' : API_URL_PRODUCCION;
