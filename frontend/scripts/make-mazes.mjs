// Finds the maze puzzles of Cờ Chặn Tường: node scripts/make-mazes.mjs   -> src/utils/wallMazes.js
// Every puzzle: an animal wants to reach the far side; with k fences its shortest way has to become at least `goal` steps.
// The goal is the best that a wide search finds, so every puzzle can be solved, and simply taking the best fence
// each time does not solve it (from the second kind on).
import fs from 'node:fs';
import path from 'node:path';
import { FAR, distances, fenceCount, fenceFits, gridOf, mayCut, setFence } from '../shared/wallRules.js';

let seed = 20261227;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (n) => Math.floor(rnd() * n);

const viewOf = (size, pawn) => ({ settings: { size, mode: 'race' }, sides: { x: 0 }, pawns: { x: pawn }, order: ['x'], quit: {} });
const steps = (view, grid) => distances(view, grid, 'x')[view.pawns.x];

/** All fences that fit, with the steps they lead to, best first. */
function options(view, grid, now) {
  const out = [];
  for (let f = 0; f < fenceCount(grid.size); f++) {
    if (!fenceFits(grid, f)) continue;
    setFence(grid, f, 1);
    const n = steps(view, grid);
    setFence(grid, f, 0);
    if (n < FAR) out.push([f, n, mayCut(grid, f)]);
  }
  return out.sort((a, b) => b[1] - a[1] || (b[2] ? 1 : 0) - (a[2] ? 1 : 0)).filter((o) => o[1] >= now);
}

/** The longest way k fences can force, by keeping the `width` best starts after each fence; returns every solution found. */
function best(view, fences, k, width) {
  let beam = [{ list: [], n: steps(view, gridOf(fences, view.settings.size)) }];
  for (let i = 0; i < k; i++) {
    const next = new Map();
    for (const b of beam) {
      const grid = gridOf([...fences, ...b.list], view.settings.size);
      for (const [f, n] of options(view, grid, b.n)) {
        const list = [...b.list, f].sort((x, y) => x - y);
        next.set(list.join(), { list, n });
      }
    }
    beam = [...next.values()].sort((a, b) => b.n - a.n);
    if (i < k - 1) beam = beam.slice(0, width);
  }
  const top = beam[0].n;
  return { top, found: beam.filter((b) => b.n === top) };
}

function greedy(view, fences, k) {
  const list = [...fences];
  let n = 0;
  for (let i = 0; i < k; i++) {
    const grid = gridOf(list, view.settings.size);
    const [f, m] = options(view, grid, 0)[0];
    list.push(f);
    n = m;
  }
  return n;
}

// [how many, size, fences to place, fences there at the start, at least this many steps more, at most this many solutions]
const PLAN = [
  [4, 7, 1, [5, 8], 4, 2],
  [2, 9, 1, [8, 12], 6, 2],
  [5, 7, 2, [4, 7], 6, 3],
  [4, 9, 2, [7, 12], 8, 3],
  [5, 7, 3, [4, 7], 9, 4],
  [4, 9, 3, [8, 12], 12, 4],
];

const mazes = [];
for (const [count, size, k, [lo, hi], more, few] of PLAN) {
  const group = [];
  for (let tries = 0; group.length < count && tries < 60_000; tries++) {
    const view = viewOf(size, (size - 1 - pick(2)) * size + 1 + pick(size - 2));
    const grid = gridOf([], size);
    const fences = [];
    const want = lo + pick(hi - lo + 1);
    for (let g = 0; fences.length < want && g < 200; g++) {
      const f = pick(fenceCount(size));
      if (!fenceFits(grid, f)) continue;
      setFence(grid, f, 1);
      if (steps(view, grid) === FAR) setFence(grid, f, 0);
      else fences.push(f);
    }
    const start = steps(view, grid);
    if (start > size + 3) continue;
    if (k > 1 && best(view, fences, k, 6).top < start + more) continue; // Not worth a closer look
    const { top, found } = best(view, fences, k, k === 2 ? 400 : 160);
    if (top < start + more || found.length > few) continue;
    if (k > 1 && greedy(view, fences, k) >= top) continue;
    group.push({ size, pawn: view.pawns.x, fences, k, goal: top, start, answer: found[0].list });
  }
  if (group.length < count) throw new Error(`Only ${group.length} of ${count} for ${size}/${k}`);
  mazes.push(...group.sort((a, b) => a.goal - a.start - (b.goal - b.start)));
}

const line = (m) => `  { size: ${m.size}, pawn: ${m.pawn}, k: ${m.k}, goal: ${m.goal}, fences: [${m.fences.join(', ')}], answer: [${m.answer.join(', ')}] },`;
fs.writeFileSync(
  path.resolve(import.meta.dirname, '..', 'src', 'utils', 'wallMazes.js'),
  `// Made by scripts/make-mazes.mjs. k: fences to place; goal: the shortest way must have at least this many steps.\nexport const MAZE_LIST = [\n${mazes.map(line).join('\n')}\n];\n`
);
console.log(mazes.length, mazes.map((m) => `${m.size}/${m.k}:${m.start}>${m.goal}`).join(' '));
