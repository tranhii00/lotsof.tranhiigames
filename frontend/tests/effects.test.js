import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(import.meta.dirname, '../src');
const files = fs.readdirSync(SRC, { recursive: true }).filter((f) => /\.jsx?$/.test(f));

/** useEffect(() => something()) hands the result to React as the clean-up. Only another function may stand there. */
const RISKY = /use(?:Layout)?Effect\(\s*(?:async\b[^\n]*|\(\) =>(?!\s*(?:\{|\(\) =>))[^\n]*)/g;

describe('effects', () => {
  it('finds the line that emptied the whole page in new versions of Chrome', () => {
    expect('useEffect(() => window.scrollTo(0, 0), [screen]);'.match(RISKY)).toHaveLength(1);
    expect('useEffect(() => () => clearTimeout(timer.current), []);'.match(RISKY)).toBeNull();
    expect('useEffect(() => {\n  window.scrollTo(0, 0);\n}, []);'.match(RISKY)).toBeNull();
  });

  it('never return the result of a call by accident', () => {
    expect(files.length).toBeGreaterThan(50);
    const found = files.flatMap((f) => (fs.readFileSync(path.join(SRC, f), 'utf8').match(RISKY) || []).map((line) => `${f}: ${line}`));
    expect(found).toEqual([]);
  });
});
