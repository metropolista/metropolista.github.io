/** Tocar el fondo oscurecido cierra la ventana, sin activar lo que hay detrás. */
export function closeOutside(dialog) {
  const outside = (e) => {
    const r = dialog.getBoundingClientRect();
    return e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  };
  // Se cierra al levantar el dedo: si se cerrase al apoyarlo, el toque acabaría en la página.
  // Y solo si se apoyó fuera: tras mantener pulsado para abrir el menú también llega un «click».
  let pressed = false;
  dialog.addEventListener('pointerdown', (e) => { pressed = outside(e); });
  dialog.addEventListener('click', (e) => { if (pressed && outside(e)) dialog.close(); });
}
