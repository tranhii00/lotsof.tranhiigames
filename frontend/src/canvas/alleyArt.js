// Drawings for "Hẻm Lắm Bẫy": the things from the pile, the bread van and the alley at night. One unit is one tile.
import { COLS, MOP, ROWS, sizeOf } from '../../shared/alleyRules.js';

const INK = '#2a2140';
const LINE = 0.07;

function shape(g, fill, path, line = LINE) {
  g.beginPath();
  path();
  g.fillStyle = fill;
  g.fill();
  if (line) {
    g.lineWidth = line;
    g.strokeStyle = INK;
    g.stroke();
  }
}

const box = (g, fill, x, y, w, h, r = 0.1, line = LINE) => shape(g, fill, () => g.roundRect(x, y, w, h, r), line);
const dot = (g, fill, x, y, r, line = LINE) => shape(g, fill, () => g.arc(x, y, r, 0, Math.PI * 2), line);

function stroke(g, color, width, path) {
  g.beginPath();
  path();
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
}

/** A rubber sandal, sole down, flying to the right. */
export function drawSlipper(g, x, y, angle) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  box(g, '#ffd23f', -0.36, -0.13, 0.72, 0.26, 0.13, 0.055);
  stroke(g, '#e0453a', 0.09, () => {
    g.moveTo(-0.08, -0.11);
    g.quadraticCurveTo(0.1, -0.34, 0.2, -0.1);
  });
  g.restore();
}

export function drawPot(g, x, y, tilt = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(tilt);
  for (const [dx, dy, r] of [[-0.2, -0.68, 0.17], [0.2, -0.68, 0.17], [0, -0.8, 0.2]]) dot(g, '#4fae5b', dx, dy, r, 0.05);
  shape(g, '#c8643c', () => {
    g.moveTo(-0.34, -0.55);
    g.lineTo(0.34, -0.55);
    g.lineTo(0.24, 0);
    g.lineTo(-0.24, 0);
    g.closePath();
  });
  box(g, '#dd7a4e', -0.39, -0.62, 0.78, 0.17, 0.05, 0.055);
  g.restore();
}

export function drawMopArms(g, x, y, ends) {
  for (const [ex, ey] of ends) {
    stroke(g, INK, 0.2, () => {
      g.moveTo(x, y);
      g.lineTo(ex, ey);
    });
    stroke(g, '#d9a05b', 0.1, () => {
      g.moveTo(x, y);
      g.lineTo(ex, ey);
    });
    const out = Math.atan2(ey - y, ex - x);
    for (let i = -2; i <= 2; i++) dot(g, i % 2 ? '#dfe9f5' : '#ffffff', ex + Math.cos(out + i * 0.75) * 0.2, ey + Math.sin(out + i * 0.75) * 0.2, 0.19, 0.045);
    dot(g, '#ef5d6c', ex, ey, 0.15, 0.045);
  }
}

const DRAW = {
  plank(g, w, h) {
    box(g, '#c98d4f', 0.03, 0.03, w - 0.06, h - 0.06, 0.12);
    const long = Math.max(w, h);
    for (let i = 1; i < long; i++) {
      stroke(g, 'rgba(74, 42, 24, 0.55)', 0.04, () => {
        if (w > h) {
          g.moveTo(i, 0.1);
          g.lineTo(i, h - 0.1);
        } else {
          g.moveTo(0.1, i);
          g.lineTo(w - 0.1, i);
        }
      });
    }
    for (const k of [0.25, long - 0.25]) dot(g, '#5d4037', w > h ? k : 0.5, w > h ? 0.5 : k, 0.07, 0);
  },
  chairs(g) {
    for (let i = 3; i >= 0; i--) box(g, i % 2 ? '#e0453a' : '#ef6a5c', 0.06, i * 0.24 + 0.04, 0.88, 0.3, 0.1, 0.055);
    for (const x of [0.12, 0.7]) box(g, '#c23a30', x, 1.02, 0.18, 0.95, 0.06, 0.055);
    box(g, '#c23a30', 0.2, 1.4, 0.6, 0.13, 0.04, 0.05);
  },
  box(g) {
    box(g, '#eaf3fa', 0.04, 0.34, 1.92, 1.62, 0.12);
    box(g, '#ffffff', 0.02, 0.04, 1.96, 0.44, 0.12);
    box(g, '#4aa3df', 0.04, 1.02, 1.92, 0.24, 0, 0);
    for (const [x, y] of [[0.4, 0.75], [1.5, 0.82], [0.7, 1.55], [1.35, 1.6]]) dot(g, '#cfdeea', x, y, 0.06, 0);
  },
  mattress(g, w, h, { squash = 0 } = {}) {
    const top = 0.08 + squash * 0.35;
    stroke(g, '#9aa7bd', 0.09, () => {
      for (let i = 0; i < 4; i++) {
        const x = 0.28 + i * 0.48;
        g.moveTo(x - 0.12, 0.96);
        g.lineTo(x + 0.12, 0.82);
        g.lineTo(x - 0.12, (0.82 + top + 0.4) / 2);
        g.lineTo(x + 0.12, top + 0.4);
      }
    });
    box(g, '#5d6b86', 0.05, 0.86, 1.9, 0.12, 0.04, 0.045);
    box(g, '#ff8fb1', 0.03, top, 1.94, 0.42, 0.18);
    for (let i = 0; i < 5; i++) dot(g, '#ffd0de', 0.3 + i * 0.35, top + 0.21, 0.06, 0);
  },
  fan(g, w, h, { rot = 0, t = 0 } = {}) {
    box(g, '#5f7fa8', 0.04, 0.04, 0.92, 0.92, 0.18);
    dot(g, '#22304d', 0.5, 0.5, 0.37, 0.05);
    g.save();
    g.translate(0.5, 0.5);
    g.save();
    g.rotate(t * 17);
    for (let i = 0; i < 3; i++) {
      g.rotate((Math.PI * 2) / 3);
      shape(g, '#bfe6ff', () => g.ellipse(0.17, 0, 0.17, 0.08, 0.4, 0, Math.PI * 2), 0);
    }
    g.restore();
    g.rotate((rot * Math.PI) / 2);
    shape(g, '#ffd23f', () => {
      g.moveTo(0.49, 0);
      g.lineTo(0.27, -0.17);
      g.lineTo(0.27, 0.17);
      g.closePath();
    }, 0.045);
    g.restore();
  },
  grill(g, w, h, { heat = 'hot' } = {}) {
    box(g, '#3b3f52', 0.06, 0.22, 1.88, 0.55, 0.14);
    for (const x of [0.25, 1.6]) box(g, '#2a2d3d', x, 0.74, 0.15, 0.25, 0.03, 0.045);
    const color = heat === 'hot' ? '#ff5a2c' : heat === 'warn' ? '#b5523a' : heat === 'wet' ? '#4f7f9c' : '#6d7489';
    if (heat === 'hot') {
      g.save();
      g.shadowColor = '#ff6a2c';
      g.shadowBlur = 14;
      box(g, color, 0.03, 0.04, 1.94, 0.24, 0.08);
      g.restore();
    } else box(g, color, 0.03, 0.04, 1.94, 0.24, 0.08);
    for (let i = 0; i < 6; i++) box(g, heat === 'hot' ? '#ffd76a' : '#8f97ad', 0.2 + i * 0.3, 0.08, 0.09, 0.16, 0.03, 0);
  },
  mop(g, w, h, { ends } = {}) {
    if (!ends) {
      // On a card: the whole thing, made to fit
      g.save();
      g.translate(0.5, 0.5);
      g.scale(0.3, 0.3);
      const a = 0.7;
      drawMopArms(g, 0, 0, [[Math.cos(a) * MOP.reach, Math.sin(a) * MOP.reach], [-Math.cos(a) * MOP.reach, -Math.sin(a) * MOP.reach]]);
      box(g, '#3f9fd8', -0.55, -0.55, 1.1, 1.1, 0.2, 0.12);
      g.restore();
      return;
    }
    box(g, '#3f9fd8', 0.06, 0.06, 0.88, 0.88, 0.2);
    dot(g, '#d7ecfa', 0.5, 0.5, 0.2, 0.05);
  },
  slipper(g, w, h, { rot = 0, loads = false } = {}) {
    g.save();
    g.translate(0.5, 0.5);
    g.rotate((rot * Math.PI) / 2);
    if (loads) g.translate(-0.07, 0); // Draws back before it fires
    box(g, '#9a5fc7', -0.46, -0.44, 0.78, 0.88, 0.16);
    box(g, '#2a2140', 0.16, -0.26, 0.34, 0.52, 0.08, 0.05);
    g.save();
    g.translate(0.12, 0);
    drawSlipper(g, 0.06, 0, 0);
    g.restore();
    dot(g, loads ? '#ff4d3d' : '#6b3a86', -0.26, -0.24, 0.1, 0.045);
    g.restore();
  },
  pot(g) {
    stroke(g, '#cbb58f', 0.05, () => {
      g.moveTo(0.5, 0);
      g.lineTo(0.18, 0.36);
      g.moveTo(0.5, 0);
      g.lineTo(0.82, 0.36);
    });
    dot(g, '#8f97ad', 0.5, 0.04, 0.08, 0.04);
    drawPot(g, 0.5, 0.94);
  },
  oil(g) {
    box(g, '#7b8399', 0.03, 0.12, 1.94, 0.84, 0.16);
    box(g, '#ffc53d', 0.08, 0.05, 1.84, 0.34, 0.15, 0.05);
    for (const [x, r] of [[0.45, 0.16], [1.2, 0.22]]) shape(g, 'rgba(255, 255, 255, 0.75)', () => g.ellipse(x, 0.17, r, 0.05, 0, 0, Math.PI * 2), 0);
    shape(g, '#ffc53d', () => g.ellipse(1.6, 0.5, 0.09, 0.17, 0, 0, Math.PI * 2), 0);
  },
  glue(g) {
    box(g, '#6a7f52', 0.03, 0.12, 1.94, 0.84, 0.16);
    box(g, '#c5f06a', 0.08, 0.05, 1.84, 0.34, 0.15, 0.05);
    for (const [x, d] of [[0.35, 0.3], [0.95, 0.46], [1.6, 0.26]]) shape(g, '#c5f06a', () => g.roundRect(x - 0.1, 0.25, 0.2, d, 0.1), 0);
    for (const x of [0.6, 1.3]) dot(g, '#f0ffc4', x, 0.19, 0.06, 0);
  },
  awning(g) {
    for (const x of [0.2, 2.8]) stroke(g, '#5b6178', 0.09, () => {
      g.moveTo(x, 0.3);
      g.lineTo(x + (x < 1 ? 0.22 : -0.22), 0.95);
    });
    for (let i = 0; i < 6; i++) {
      shape(g, i % 2 ? '#f7ead6' : '#d95f50', () => {
        g.moveTo(0.02 + i * 0.493, 0.04);
        g.lineTo(0.02 + (i + 1) * 0.493, 0.04);
        g.lineTo(0.02 + (i + 1) * 0.493, 0.46);
        g.quadraticCurveTo(0.02 + (i + 0.5) * 0.493, 0.76, 0.02 + i * 0.493, 0.46);
        g.closePath();
      }, 0.055);
    }
    stroke(g, 'rgba(255, 255, 255, 0.75)', 0.07, () => {
      g.moveTo(0.1, 0.08);
      g.lineTo(2.9, 0.08);
    });
  },
  tyre(g) {
    dot(g, '#3a384e', 0.5, 0.5, 0.46);
    g.setLineDash([0.17, 0.12]);
    stroke(g, '#e6c866', 0.07, () => g.arc(0.5, 0.5, 0.35, 0, Math.PI * 2));
    g.setLineDash([]);
    dot(g, '#8a86a6', 0.5, 0.5, 0.2, 0.055);
    dot(g, INK, 0.5, 0.5, 0.09, 0);
  },
  ladder(g) {
    for (let i = 0; i < 6; i++) box(g, '#b39a45', 0.1, 0.18 + i * 0.5, 0.8, 0.14, 0.05, 0.045);
    for (const x of [0.06, 0.76]) {
      box(g, '#d9c56b', x, 0.02, 0.18, 2.96, 0.07, 0.055);
      for (const y of [0.7, 1.45, 2.2]) stroke(g, '#8a6d2c', 0.05, () => {
        g.moveTo(x + 0.02, y);
        g.lineTo(x + 0.16, y);
      });
    }
  },
  line(g, w, h, { rot = 0 } = {}) {
    const left = rot % 2 ? 0.7 : 0.15;
    const right = rot % 2 ? 0.15 : 0.7;
    for (const [x, y] of [[0.25, left], [3.75, right]]) {
      stroke(g, INK, 0.2, () => {
        g.moveTo(x, y);
        g.lineTo(x, 1);
      });
      stroke(g, '#8f97ad', 0.1, () => {
        g.moveTo(x, y);
        g.lineTo(x, 1);
      });
    }
    stroke(g, INK, 0.13, () => {
      g.moveTo(0.25, left);
      g.lineTo(3.75, right);
    });
    stroke(g, '#ffe9b0', 0.065, () => {
      g.moveTo(0.25, left);
      g.lineTo(3.75, right);
    });
    for (let i = 0; i < 4; i++) {
      const k = 0.2 + i * 0.2;
      box(g, ['#ef6a5c', '#4aa3df', '#ffd23f', '#a78bfa'][i], 0.25 + k * 3.5 - 0.05, left + (right - left) * k - 0.08, 0.1, 0.26, 0.03, 0.035);
    }
    for (const [x, y] of [[0.25, left], [3.75, right]]) dot(g, '#ffd23f', x, y, 0.13, 0.05);
  },
  door(g, w, h, { door = 'shut' } = {}) {
    const down = door === 'shut' ? 2.9 : door === 'warn' ? 1.25 : 1.05;
    for (const x of [0.03, 0.87]) box(g, 'rgba(120, 130, 155, 0.55)', x, 0.8, 0.1, 2.18, 0, 0); // The rails show how far it comes down
    if (down > 0.95) {
      box(g, '#9aa5bd', 0.12, 0.7, 0.76, down - 0.7, 0.03, 0.055);
      for (let y = 1.05; y < down - 0.32; y += 0.26) stroke(g, '#6d7892', 0.04, () => {
        g.moveTo(0.16, y);
        g.lineTo(0.84, y);
      });
      box(g, '#ffd23f', 0.1, down - 0.24, 0.8, 0.24, 0.03, 0.055);
      for (let i = 0; i < 3; i++) shape(g, INK, () => {
        g.moveTo(0.18 + i * 0.25, down - 0.03);
        g.lineTo(0.3 + i * 0.25, down - 0.21);
        g.lineTo(0.38 + i * 0.25, down - 0.21);
        g.lineTo(0.26 + i * 0.25, down - 0.03);
        g.closePath();
      }, 0);
    }
    box(g, '#3e7c6d', 0.02, 0.03, 0.96, 0.92, 0.14);
    dot(g, door === 'open' ? '#2c5a50' : door === 'warn' ? '#ffd23f' : '#ff5a4c', 0.5, 0.48, 0.17, 0.055);
  },
  speaker(g, w, h, { rot = 0, wave = 'idle' } = {}) {
    g.save();
    g.translate(0.5, 0.5);
    g.rotate((rot * Math.PI) / 2);
    const wide = wave === 'idle' ? 0.38 : 0.45;
    box(g, '#c9524a', -0.46, -0.27, 0.4, 0.54, 0.09);
    shape(g, '#efe9da', () => {
      g.moveTo(-0.08, -0.15);
      g.lineTo(0.36, -wide);
      g.lineTo(0.36, wide);
      g.lineTo(-0.08, 0.15);
      g.closePath();
    });
    shape(g, '#5b6178', () => g.ellipse(0.36, 0, 0.1, wide, 0, 0, Math.PI * 2), 0.055);
    dot(g, wave === 'idle' ? '#7d2f2a' : '#ffe14d', -0.26, 0, 0.1, 0.045);
    g.restore();
  },
  bucket(g, w, h, { rot = 0, splash = 'idle', t = 0 } = {}) {
    g.save();
    g.translate(0.5, 0.5);
    if (rot % 2) g.scale(-1, 1);
    // The frame it hangs in is what people stand on
    box(g, '#8a6a4a', -0.47, -0.47, 0.94, 0.17, 0.05, 0.05);
    box(g, '#6f543a', -0.47, -0.36, 0.13, 0.83, 0.04, 0.05);
    box(g, '#6f543a', -0.47, 0.34, 0.94, 0.13, 0.04, 0.05);
    g.translate(0.04, -0.02);
    g.rotate(splash === 'flow' ? 1.15 : splash === 'warn' ? 0.35 + Math.sin(t * 34) * 0.09 : 0);
    stroke(g, '#cfd6e6', 0.05, () => g.arc(0, -0.12, 0.25, Math.PI, 0));
    shape(g, '#3b95d9', () => {
      g.moveTo(-0.28, -0.14);
      g.lineTo(0.28, -0.14);
      g.lineTo(0.2, 0.32);
      g.lineTo(-0.2, 0.32);
      g.closePath();
    }, 0.055);
    shape(g, splash === 'flow' ? '#1f5f92' : '#8ce3f5', () => g.ellipse(0, -0.14, 0.28, 0.08, 0, 0, Math.PI * 2), 0.05);
    stroke(g, 'rgba(255, 255, 255, 0.55)', 0.05, () => {
      g.moveTo(-0.15, 0);
      g.lineTo(-0.11, 0.2);
    });
    g.restore();
  },
  hole(g, w, h, { rot = 0, second = false } = {}) {
    const color = second ? '#e672c9' : '#49e3d1';
    g.save();
    g.translate(0.5, 0.5);
    g.rotate((rot * Math.PI) / 2);
    box(g, '#66627a', -0.47, -0.47, 0.8, 0.94, 0.12);
    for (const y of [-0.24, 0, 0.24]) box(g, '#4c4860', -0.34, y - 0.05, 0.42, 0.1, 0.05, 0);
    // The mouth is where the arrow points
    box(g, '#17122b', 0.27, -0.43, 0.2, 0.86, 0.07, 0.05);
    stroke(g, color, 0.09, () => {
      g.moveTo(0.44, -0.39);
      g.lineTo(0.44, 0.39);
    });
    shape(g, color, () => {
      g.moveTo(0.21, 0);
      g.lineTo(-0.02, -0.17);
      g.lineTo(-0.02, 0.17);
      g.closePath();
    }, 0.045);
    g.restore();
  },
  hammer(g) {
    g.save();
    g.translate(0.5, 0.5);
    g.rotate(0.6);
    box(g, '#d9a05b', -0.07, -0.2, 0.14, 0.68, 0.06, 0.05);
    box(g, '#8f97ad', -0.34, -0.42, 0.68, 0.28, 0.07, 0.055);
    g.restore();
  },
};

/** A thing with its upper left corner at the origin. look: { rot, t, heat, ends, squash } */
export function drawItem(g, item, look = {}) {
  const { w, h } = sizeOf(item, look.rot || 0);
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  DRAW[item](g, w, h, look);
  g.restore();
}

/** The thing alone, as large as fits into the canvas. */
export function paintCard(canvas, item, rot = 0) {
  if (item === 'hole') {
    // Two of them, mouths towards each other
    const g = canvas.getContext('2d');
    const s = Math.min(canvas.width / 2.9, canvas.height / 1.5);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(s, 0, 0, s, (canvas.width - 2.5 * s) / 2, (canvas.height - s) / 2);
    drawItem(g, 'hole', { rot: 0 });
    g.translate(1.5, 0);
    drawItem(g, 'hole', { rot: 2, second: true });
    return;
  }
  const g = canvas.getContext('2d');
  const { w, h } = sizeOf(item, rot);
  const s = Math.min(canvas.width / (w + 0.5), canvas.height / (h + 0.5));
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.setTransform(s, 0, 0, s, (canvas.width - w * s) / 2, (canvas.height - h * s) / 2);
  drawItem(g, item, { rot });
}

/** Water out of a bucket: k = 0..1 through the time it runs. */
export function drawJet(g, bucket, k) {
  const far = Math.max(0.7, bucket.reach + 0.45) * Math.min(1, k * 3.5); // Right against something it still splashes on it
  const thin = k > 0.7 ? (1 - k) / 0.3 : 1;
  g.save();
  g.translate(bucket.x + bucket.dx * 0.35, bucket.y);
  g.scale(bucket.dx, 1);
  shape(g, 'rgba(140, 227, 245, 0.85)', () => {
    g.moveTo(0, -0.2 * thin);
    g.quadraticCurveTo(far * 0.6, -0.42 * thin, far, -0.12 * thin);
    g.quadraticCurveTo(far + 0.3, 0.12, far, 0.32 * thin);
    g.quadraticCurveTo(far * 0.5, 0.42 * thin, 0, 0.2 * thin);
    g.closePath();
  }, 0.05);
  stroke(g, 'rgba(255, 255, 255, 0.85)', 0.07, () => {
    g.moveTo(far * 0.12, -0.05 * thin);
    g.quadraticCurveTo(far * 0.55, -0.22 * thin, far * 0.88, 0);
  });
  // Drops that fly along, so it reads as water
  for (let i = 0; i < 7; i++) {
    const along = ((i * 0.31 + k * 2.2) % 1) * (far + 0.3);
    dot(g, i % 2 ? '#dff7ff' : '#8ce3f5', along, (i % 2 ? -0.42 : 0.46) - (i % 3) * 0.06 + (along / (far + 0.3)) ** 2 * 0.3, 0.07 + (i % 3) * 0.025);
  }
  g.restore();
}

// ── The bread van ───────────────────────────────────────────────
/** (x, y): the middle of its wheels on the ground. */
export function drawVan(g, x, y, t) {
  g.save();
  g.translate(x, y);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  // Light it throws on the wall
  const glow = g.createRadialGradient(0, -1, 0.1, 0, -1, 2.4);
  glow.addColorStop(0, 'rgba(255, 214, 120, 0.42)');
  glow.addColorStop(1, 'rgba(255, 214, 120, 0)');
  g.fillStyle = glow;
  g.fillRect(-2.4, -3.4, 4.8, 3.4);
  box(g, '#e9553f', -0.98, -0.98, 1.96, 0.76, 0.12);
  box(g, '#fff3d6', -0.98, -0.78, 1.96, 0.16, 0, 0);
  box(g, 'rgba(255, 236, 180, 0.92)', -0.86, -1.5, 1.72, 0.52, 0.06, 0.055);
  for (let i = 0; i < 4; i++) {
    shape(g, '#e2a04a', () => g.ellipse(-0.6 + i * 0.4, -1.13, 0.19, 0.1, -0.25, 0, Math.PI * 2), 0.04);
  }
  for (const s of [-0.9, 0.9]) stroke(g, INK, 0.08, () => {
    g.moveTo(s, -1.4);
    g.lineTo(s, -2);
  });
  for (let i = 0; i < 6; i++) {
    shape(g, i % 2 ? '#fff3d6' : '#2fae8f', () => {
      g.moveTo(-1.14 + i * 0.38, -2.2);
      g.lineTo(-1.14 + (i + 1) * 0.38, -2.2);
      g.lineTo(-1.14 + (i + 1) * 0.38, -1.88);
      g.quadraticCurveTo(-1.14 + (i + 0.5) * 0.38, -1.68, -1.14 + i * 0.38, -1.88);
      g.closePath();
    }, 0.05);
  }
  for (const s of [-0.6, 0.6]) {
    dot(g, '#39415a', s, -0.2, 0.22);
    dot(g, '#cfd6e6', s, -0.2, 0.08, 0);
  }
  g.lineWidth = 0.07;
  for (let i = 0; i < 3; i++) {
    const k = (t * 0.5 + i / 3) % 1;
    g.strokeStyle = `rgba(255, 255, 255, ${0.4 * Math.sin(k * Math.PI)})`;
    g.beginPath();
    g.moveTo(-0.5 + i * 0.5, -1.5 - k * 0.3);
    g.quadraticCurveTo(-0.38 + i * 0.5, -1.72 - k * 0.5, -0.5 + i * 0.5, -1.9 - k * 0.7);
    g.stroke();
  }
  g.restore();
}

// ── What never moves: painted once per size ─────────────────────
/** Repeatable odd numbers, so the alley looks the same after every resize. */
function scatter(seed) {
  let a = seed;
  return () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
}

const LOOKS = {
  'mai-ton': { walls: ['#d98f5c', '#6f9c8f', '#b9738a', '#d4b16a'], top: '#7fb6c9', ribs: true },
  'cho-dem': { walls: ['#b9738a', '#d4a05a', '#5f9a94', '#c77a5a'], top: '#f0b94e', cloth: '#d95f50' },
  'cong-truong': { walls: ['#a9afc2', '#b98d6b', '#a9afc2', '#b98d6b'], top: '#d5dbe8', bricks: true },
};

/** The houses far away. picture: a painted one, 16:9; until it is there, a plain sky does. */
function paintFar(g, picture) {
  if (!picture) {
    const sky = g.createLinearGradient(0, 0, 0, ROWS);
    sky.addColorStop(0, '#1f2146');
    sky.addColorStop(1, '#43386a');
    g.fillStyle = sky;
    g.fillRect(0, 0, COLS, ROWS);
    return;
  }
  const tall = (COLS * picture.naturalHeight) / picture.naturalWidth;
  g.drawImage(picture, 0, (ROWS - tall) / 2, COLS, tall);
}

export function paintAlley(g, level, picture) {
  const look = LOOKS[level.id];
  const rnd = scatter(77);
  paintFar(g, picture);
  level.blocks.forEach(([x, y, w, h], i) => {
    const wall = look.walls[i % look.walls.length];
    box(g, wall, x + 0.04, y + 0.3, w - 0.08, h, 0.05);
    g.fillStyle = 'rgba(42, 33, 64, 0.16)';
    g.fillRect(x + w * 0.72, y + 0.8, w * 0.28 - 0.06, h);
    if (look.bricks) {
      for (let k = 0; k < w * (ROWS - y) * 0.9; k++) {
        g.fillStyle = 'rgba(42, 33, 64, 0.13)';
        g.fillRect(x + 0.15 + rnd() * (w - 0.8), y + 0.9 + Math.floor(rnd() * (ROWS - y - 1) * 3) / 3, 0.5, 0.2);
      }
    }
    for (let wy = y + 1.5; wy < ROWS - 0.6; wy += 1.7) {
      const n = Math.max(1, Math.floor(w / 1.7));
      for (let k = 0; k < n; k++) {
        const cx = x + (w * (k + 0.5)) / n;
        box(g, (k + i) % 2 ? '#ffd98a' : '#33406b', cx - 0.36, wy, 0.72, 0.82, 0.05, 0.055);
        stroke(g, INK, 0.045, () => {
          g.moveTo(cx, wy);
          g.lineTo(cx, wy + 0.82);
          g.moveTo(cx - 0.36, wy + 0.41);
          g.lineTo(cx + 0.36, wy + 0.41);
        });
      }
    }
    // The edge people stand on is exactly the upper edge of the tile
    if (look.cloth) {
      for (let k = 0; k < w * 2; k++) shape(g, k % 2 ? '#f7ead6' : look.cloth, () => {
        g.moveTo(x + k / 2, y + 0.3);
        g.lineTo(x + k / 2 + 0.5, y + 0.3);
        g.lineTo(x + k / 2 + 0.5, y + 0.62);
        g.quadraticCurveTo(x + k / 2 + 0.25, y + 0.92, x + k / 2, y + 0.62);
        g.closePath();
      }, 0.05);
    }
    box(g, look.top, x, y, w, look.cloth ? 0.4 : 0.72, 0.08);
    for (let k = 0.25; look.ribs && k < w; k += 0.25) stroke(g, 'rgba(32, 52, 82, 0.35)', 0.05, () => {
      g.moveTo(x + k, y + 0.1);
      g.lineTo(x + k, y + 0.64);
    });
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    g.fillRect(x + 0.08, y + 0.05, w - 0.16, 0.08);
  });
}
