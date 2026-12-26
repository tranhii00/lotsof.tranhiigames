// Ball colours shared by the 3D table and the icons around it (no three.js in here)
const COLORS = ['#f6b912', '#1d55cf', '#d92b25', '#6a35ab', '#f2701d', '#148a4c', '#8a1f2b'];

export const IVORY = '#f8f4e6';

export function ballColor(id) {
  if (id === 0) return IVORY;
  if (id === 8) return '#17181c';
  return COLORS[(id > 8 ? id - 9 : id - 1) % 7];
}

export const isStriped = (id) => id > 8;

export const CAROM_COLORS = ['#f8f4e6', '#f5c21b', '#cf2620']; // White, yellow, red
export const CAROM_NAMES = ['trắng', 'vàng', 'đỏ'];
