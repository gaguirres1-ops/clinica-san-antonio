import { escaparHtml } from './ui.js';
export const CAMPOS_RECETA = [
  ['medicamento', 'Medicamento y presentación', 150], ['dosis', 'Dosis', 100],
  ['via', 'Vía de administración', 80], ['frecuencia', 'Frecuencia', 100], ['duracion', 'Duración', 100],
];
export function filaReceta() {
  return `<fieldset class="panel" data-fila-receta><legend>Medicamento</legend>
    ${CAMPOS_RECETA.map(([campo, etiqueta, maximo]) => `<label class="campo"><span class="campo__etiqueta">${etiqueta}</span><input class="entrada" name="${campo}" maxlength="${maximo}" required></label>`).join('')}
    <button type="button" class="boton boton--secundario" data-accion="quitar-medicamento">Quitar medicamento</button></fieldset>`;
}
export function formularioReceta() {
  return `<form class="panel" id="formularioReceta"><h2 class="panel__titulo">Registrar receta médica</h2>
    <p>Completa las indicaciones de cada medicamento según tu criterio profesional.</p>
    <div data-medicamentos>${filaReceta()}</div>
    <button type="button" class="boton boton--secundario" data-accion="agregar-medicamento">Agregar medicamento</button>
    <label class="campo"><span class="campo__etiqueta">Observaciones (opcional)</span><textarea class="entrada" name="observaciones" maxlength="500" rows="3"></textarea></label>
    <div class="acciones-paso"><button type="button" class="boton boton--secundario" data-accion="cerrar-receta">Cancelar</button>
    <button type="submit" class="boton boton--primario">Guardar receta</button></div></form>`;
}
export function leerReceta(form) {
  return { medicamentos: [...form.querySelectorAll('[data-fila-receta]')].map(fila =>
    Object.fromEntries(CAMPOS_RECETA.map(([campo]) => [campo, fila.querySelector(`[name="${campo}"]`).value.trim()]))),
    observaciones: form.elements.observaciones.value.trim() };
}
export function renderizarReceta(receta) {
  if (!receta) return '';
  return `<section class="panel"><h2 class="panel__titulo">Receta médica</h2>
    <p>Receta N.º ${escaparHtml(String(receta.id))}</p>
    ${(receta.medicamentos ?? []).map(m => `<dl class="lista-datos lista-datos--apilada">${CAMPOS_RECETA.map(([campo, etiqueta]) => `<div><dt>${etiqueta}</dt><dd>${escaparHtml(m[campo])}</dd></div>`).join('')}</dl>`).join('')}
    ${receta.observaciones ? `<p>Observaciones: ${escaparHtml(receta.observaciones)}</p>` : ''}</section>`;
}
