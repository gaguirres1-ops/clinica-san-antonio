const ZONA = 'America/Lima';
const formatoIsoLima = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' });
const formatoMomento = new Intl.DateTimeFormat('es-PE', { timeZone: ZONA, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const SQL_AHORA_LIMA = "(now() at time zone 'America/Lima')";
export const SQL_HOY_LIMA = "(now() at time zone 'America/Lima')::date";

export function hoyLima(fecha = new Date()) {
  return formatoIsoLima.format(fecha);
}

export function sumarDias(fechaIso, dias) {
  const [anio, mes, dia] = fechaIso.split('-').map(Number);
  const fecha = new Date(Date.UTC(anio, mes - 1, dia + dias));
  return fecha.toISOString().slice(0, 10);
}

export function diasEntre(desdeIso, hastaIso) {
  const aMilisegundos = (iso) => Date.parse(`${iso}T00:00:00Z`);
  return Math.round((aMilisegundos(hastaIso) - aMilisegundos(desdeIso)) / 86_400_000);
}

export function formatearMomento(fecha) {
  return formatoMomento.format(new Date(fecha)).replace(/\./g, '');
}

export function aMinutos(horaTexto) {
  const [horas, minutos] = horaTexto.split(':').map(Number);
  return horas * 60 + minutos;
}
