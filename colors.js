// La EMT publica todas sus líneas en rojo, así que estos colores son propios de la app.
// Están repartidos para que las líneas que comparten parada se distingan.
const PALETTE = ['#D32F2F', '#C2185B', '#8E44AD', '#5E4FC9', '#2F6FD0', '#0B7A99', '#0A7D6C', '#2E7D32', '#6B7A12', '#9A6700', '#B8500B', '#8A4B32', '#5C6B7A', '#A8327E'];
const BUS = {'4': 5, '6': 13, '7': 5, '9': 2, '12': 2, '13': 7, '14': 9, '16': 11, '18': 12, '19': 7, '23': 4, '24': 1, '25': 10, '26': 2, '27': 1, '28': 4, '30': 1, '31': 12, '32': 1, '35': 3, '40': 12, '50': 10, '51': 9, '58': 6, '59': 11, '60': 6, '62': 0, '63': 13, '64': 8, '67': 6, '70': 8, '71': 3, '72': 13, '73': 7, '81': 7, '92': 3, '93': 0, '94': 0, '95': 12, '98': 13, '99': 5, 'C1': 1, 'C2': 5, 'C3': 11};
export function busColor(line) {
  // Línea nueva: color fijo a partir de su nombre.
  const i = BUS[line] ?? [...line].reduce((n, c) => n * 31 + c.charCodeAt(0), 7) % PALETTE.length;
  return PALETTE[i];
}
