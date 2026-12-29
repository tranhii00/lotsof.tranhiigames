const ALIKE = 6; // Small name tags show about so many letters

function sameStart(a, b) {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/**
 * Names for small tags, as { [id]: text }. Where two begin alike ("Nguyễn Thị Hoa", "Nguyễn Thị Huy") cutting the end
 * off would leave the same text for both, so the part they share goes instead: "…Hoa", "…Huy".
 */
export function tellApart(people) {
  const names = people.map((p) => [...(p.name || '')]);
  const out = {};
  people.forEach((p, i) => {
    const mine = names[i];
    const others = names.filter((n, j) => j !== i && n.join('') !== p.name);
    const same = Math.max(0, ...others.map((n) => sameStart(mine, n)));
    out[p.id] = p.name || '';
    if (same < ALIKE || same >= mine.length) return;
    const word = mine.lastIndexOf(' ', same - 1) + 1; // From the start of the word, unless that hides the difference again
    out[p.id] = `…${mine.slice(word > 0 && same - word < 5 ? word : same).join('')}`;
  });
  return out;
}
