import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

// Emoji from 2020 on (Unicode 13 and later). Windows 10 and older phones show an empty box for them
const TOO_NEW = /[\u{1FA70}-\u{1FAFF}\u{1F6D6}\u{1F6D7}\u{1F6DC}-\u{1F6DF}\u{1F6FB}\u{1F6FC}\u{1F7F0}\u{1F90C}\u{1F972}\u{1F977}-\u{1F979}\u{1F9A3}\u{1F9A4}\u{1F9AB}-\u{1F9AD}\u{1F9CB}\u{1F9CC}]/u;

it('uses only emoji that Windows 10 can draw', () => {
  const found = [];
  for (const dir of ['src', 'shared', 'worker']) {
    for (const file of readdirSync(dir, { recursive: true })) {
      if (!/\.(jsx?|css)$/.test(file)) continue;
      readFileSync(path.join(dir, file), 'utf8').split('\n').forEach((line, i) => {
        if (TOO_NEW.test(line)) found.push(`${dir}/${file}:${i + 1} ${line.match(TOO_NEW)[0]}`);
      });
    }
  }
  expect(found).toEqual([]);
});
