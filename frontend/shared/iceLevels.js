// Boards of the ice cream game.
// . floor   # rock   i ice   H igloo (always 3×2)   h hot plate, no ice here
// p collectors start   q catchers or the second pair of players start   m monsters start
import { DIRS, FLOOR, cellIndex } from './bombRules.js';
import { HOUSE, ICE, ROCK } from './iceRules.js';

const FIELDS = {
  shop: [
    'm...........m',
    '.ii.......ii.',
    '.i...iii...i.',
    '.....i.i.....',
    '...#.....#...',
    '...#.HHH.#...',
    '.....HHH.....',
    '.i..i...i..i.',
    '.ii..iii..ii.',
    '.............',
    'm...pp.qq...m',
  ],
  lanes: [
    '.m....m....m.',
    '.iiii...iiii.',
    '.............',
    '.##.iiiii.##.',
    '.............',
    'i.i..HHH..i.i',
    'i.i..HHH..i.i',
    '.............',
    '.##.iiiii.##.',
    '.............',
    '...pp...qq...',
  ],
  rings: [
    'm.....m.....m',
    '.iiiiiiiiiii.',
    '.i.........i.',
    '.i.#.iii.#.i.',
    '.i...i.i...i.',
    '.....HHH.....',
    '.i...HHH...i.',
    '.i.#.....#.i.',
    '.i.........i.',
    '.iiiii.iiiii.',
    '....pp.qq....',
  ],
  garden: [
    'm.....#.....m',
    '..ii.....ii..',
    '.i..#.m.#..i.',
    '.i.........i.',
    '...#.iii.#...',
    '.....HHH.....',
    '...#.HHH.#...',
    '.i.........i.',
    '.i..#...#..i.',
    '..ii..#..ii..',
    '....pp.qq....',
  ],
  kitchen: [
    'm...i...i...m',
    '.##.i.m.i.##.',
    '.#..i...i..#.',
    '....hh.hh....',
    'iii.......iii',
    '.....HHH.....',
    'iii..HHH..iii',
    '....hh.hh....',
    '.#..i...i..#.',
    '.##.i...i.##.',
    '....pp.qq....',
  ],
  crossing: [
    'm..i.....i..m',
    '...i..m..i...',
    '.#.i.#.#.i.#.',
    '...i.....i...',
    'iiii.....iiii',
    '.....HHH.....',
    'iiii.HHH.iiii',
    '...i.....i...',
    '.#.i.#.#.i.#.',
    '...i.....i...',
    '....pp.qq....',
  ],
  oven: [
    'm.i.......i.m',
    '..i.##.##.i..',
    'iii...m...iii',
    '.....hhh.....',
    '.#.i.....i.#.',
    '.#.i.HHH.i.#.',
    '...i.HHH.i...',
    '.....h.h.....',
    'iii.......iii',
    '..i.##.##.i..',
    '..i.pp.qq.i..',
  ],
  castle: [
    'm..ii.m.ii..m',
    '.#.........#.',
    '.#.iiiiiii.#.',
    '...i.....i...',
    'i.#i.#.#.i#.i',
    'i....HHH....i',
    'i.#..HHH..#.i',
    '...i.....i...',
    '.#.iiiiiii.#.',
    '.#.........#.',
    '....pp.qq....',
  ],
  // Boards for two sides: collectors in the corners below, catchers above
  chase: [
    'q...........q',
    '.ii.#.i.#.ii.',
    '.i....i....i.',
    '...#.....#...',
    '.#.........#.',
    'ii...HHH...ii',
    '.#...HHH...#.',
    '...#.....#...',
    '.i....i....i.',
    '.ii.#.i.#.ii.',
    'p...........p',
  ],
  chase2: [
    'q..i.....i..q',
    '.#.i.#.#.i.#.',
    '...i.....i...',
    '.#...iii...#.',
    '...#.....#...',
    'i....HHH....i',
    'i..#.HHH.#..i',
    '.............',
    '.#.i.iii.i.#.',
    '...i.#.#.i...',
    'p..i.....i..p',
  ],
};

/** { grid, hot, spots: { p, q, m } } */
export function buildField(name) {
  const spots = { p: [], q: [], m: [] };
  const hot = new Set();
  const grid = [];
  FIELDS[name].forEach((row, r) =>
    [...row].forEach((ch, c) => {
      if (spots[ch]) spots[ch].push([c, r]);
      if (ch === 'h') hot.add(cellIndex(c, r));
      grid.push([ICE, ROCK, HOUSE].includes(ch) ? ch : FLOOR);
    })
  );
  return { grid, hot, spots };
}

export const FIELD_NAMES = Object.keys(FIELDS);

// waves: [fruit, how many for two players]. mobs: for two people; the last one stays home when somebody
// plays alone, and more[0], more[1] join for the third and fourth player.
export const LEVELS = [
  { name: 'Tiệm Kem Nhỏ', field: 'shop', theme: 0, mobs: ['yeti', 'yeti'], more: ['yeti', 'ram'], waves: [['banana', 8], ['grape', 8]] },
  { name: 'Luống Tuyết', field: 'lanes', theme: 0, mobs: ['yeti', 'ram'], more: ['yeti', 'ram'], waves: [['orange', 8], ['berry', 8], ['kiwi', 4]] },
  { name: 'Vòng Băng', field: 'rings', theme: 1, mobs: ['ram', 'drill'], more: ['yeti', 'ram'], waves: [['grape', 9], ['pine', 4], ['melon', 8]] },
  { name: 'Vườn Nhím', field: 'garden', theme: 1, mobs: ['yeti', 'roller', 'ram'], more: ['yeti', 'ram'], waves: [['berry', 9], ['cherry', 4], ['banana', 9]] },
  { name: 'Bếp Nóng', field: 'kitchen', theme: 2, mobs: ['ram', 'bat', 'yeti'], more: ['roller', 'yeti'], waves: [['melon', 9], ['kiwi', 5], ['orange', 9]] },
  { name: 'Ngã Tư Đông Đá', field: 'crossing', theme: 0, mobs: ['roller', 'drill', 'ram'], more: ['yeti', 'ram'], waves: [['grape', 9], ['pine', 5], ['berry', 9]] },
  { name: 'Lò Nướng', field: 'oven', theme: 2, mobs: ['bat', 'roller', 'ram'], more: ['drill', 'yeti'], waves: [['banana', 9], ['cherry', 5], ['melon', 9]] },
  { name: 'Lâu Đài Kem', field: 'castle', theme: 1, mobs: ['drill', 'bat', 'roller'], more: ['ram', 'yeti'], waves: [['orange', 9], ['pine', 5], ['berry', 9], ['kiwi', 5]] },
];

export const HUNT_FIELDS = [
  { name: 'Sân Rượt Đuổi', field: 'chase', theme: 0 },
  { name: 'Mê Cung Kem', field: 'chase2', theme: 1 },
];

export const FFA_FIELDS = [
  { name: 'Sân Bốn Góc', field: 'chase', theme: 0, mobs: ['yeti', 'ram'] },
  { name: 'Mê Cung Kem', field: 'chase2', theme: 1, mobs: ['ram', 'roller'] },
  { name: 'Bếp Nóng', field: 'chase', theme: 2, mobs: ['yeti', 'bat'] },
];

/** Neighbors of a cell as [c, r, d]. */
export const around = (c, r) => [1, 2, 3, 4].map((d) => [c + DIRS[d].x, r + DIRS[d].y, d]);
