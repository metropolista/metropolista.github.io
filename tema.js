// Tema claro, oscuro o automático. Se carga antes que nada, para no enseñar un momento el que no toca.
(() => {
  const DAY = 7, NIGHT = 22; // en automático, claro desde las 7:00 y oscuro desde las 22:00, con la hora del móvil
  const root = document.documentElement;
  let choice = '';
  try { choice = localStorage.getItem('tema'); } catch { /* almacenamiento bloqueado */ }
  const draw = () => {
    const hour = new Date().getHours();
    const theme = choice === 'dark' || (choice === 'auto' && (hour >= NIGHT || hour < DAY)) ? 'dark' : 'light';
    if (root.dataset.theme === theme) return; // el mapa se vuelve a pintar cada vez que se toca
    root.dataset.theme = theme;
    document.querySelector('meta[name=theme-color]').content = theme === 'light' ? '#f3eef9' : '#0c0916';
  };
  window.TEMA = {
    get choice() { return ['dark', 'auto'].includes(choice) ? choice : 'light'; },
    set choice(value) { choice = value; draw(); },
  };
  draw();
  setInterval(draw, 30000);
  document.addEventListener('visibilitychange', draw);
})();
