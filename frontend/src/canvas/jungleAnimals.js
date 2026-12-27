// The eight animals of Cờ Thú and the wooden pieces they sit on, drawn with canvas paths.
// Origin = centre of the piece, whose rim has a radius of 42 units.
import { CAT, DOG, ELEPHANT, LEOPARD, LION, RAT, TIGER, WOLF } from '../../shared/jungleRules.js';

const TAU = Math.PI * 2;
const INK = '#38202c';

/** Blue and red also differ in the shape of the marks on their rim, for people who cannot tell the colours apart. */
export const SIDE_COLORS = [
  { name: 'Xanh', rim: '#2f9bf5', light: '#a6e0ff', deep: '#154f9c', dark: '#0c3470', face: '#f2faff', face2: '#aed7f5', glow: '#6cc8ff' },
  { name: 'Đỏ', rim: '#f4583f', light: '#ffc7a6', deep: '#9c2620', dark: '#6b1417', face: '#fff6ee', face2: '#f8c4b0', glow: '#ff8f6e' },
];

function shape(g, fill, path, line = 2.4, stroke = INK) {
  g.beginPath();
  path();
  if (fill) {
    g.fillStyle = fill;
    g.fill();
  }
  if (line) {
    g.lineWidth = line;
    g.strokeStyle = stroke;
    g.stroke();
  }
}

const oval = (g, x, y, rx, ry = rx, rot = 0) => g.ellipse(x, y, rx, ry, rot, 0, TAU);

/** Light from the top left. */
function round(g, x, y, r, light, dark) {
  const grad = g.createRadialGradient(x - r * 0.35, y - r * 0.5, r * 0.1, x, y, r * 1.15);
  grad.addColorStop(0, light);
  grad.addColorStop(1, dark);
  return grad;
}

function line(g, width, color, path) {
  g.beginPath();
  path();
  g.lineWidth = width;
  g.strokeStyle = color;
  g.stroke();
}

const both = (paint) => {
  paint(-1);
  paint(1);
};

/** mood: 'calm' | 'blink' | 'roar' | 'happy' | 'dizzy' */
function eyes(g, { x, y, rx = 5.2, ry = 6.4, iris = '#4a2d1c', slant = 0, mood }) {
  both((s) => {
    const cx = s * x;
    if (mood === 'blink' || mood === 'happy') {
      const up = mood === 'happy' ? -1 : 1;
      line(g, 2.8, INK, () => {
        g.moveTo(cx - rx, y - up * -1.5);
        g.quadraticCurveTo(cx, y + up * 5.5, cx + rx, y - up * -1.5);
      });
      return;
    }
    if (mood === 'dizzy') {
      line(g, 2.8, INK, () => {
        g.moveTo(cx - 4, y - 4);
        g.lineTo(cx + 4, y + 4);
        g.moveTo(cx + 4, y - 4);
        g.lineTo(cx - 4, y + 4);
      });
      return;
    }
    shape(g, '#ffffff', () => oval(g, cx, y, rx, ry, s * slant), 1.8);
    shape(g, iris, () => oval(g, cx - s * 0.5, y + 0.7, rx * 0.74, ry * 0.78), 0);
    shape(g, '#1c0f16', () => oval(g, cx - s * 0.5, y + 0.9, rx * 0.42, ry * 0.54), 0);
    shape(g, '#ffffff', () => oval(g, cx - s * 0.5 - 1.4, y - 1.8, rx * 0.27, ry * 0.25), 0);
    shape(g, 'rgba(255, 255, 255, 0.75)', () => oval(g, cx - s * 0.5 + 1.5, y + 2.7, rx * 0.14), 0);
    if (mood === 'roar') {
      line(g, 3.4, INK, () => {
        g.moveTo(cx - s * (rx + 1), y - ry * 0.35);
        g.lineTo(cx + s * (rx + 1.5), y - ry - 2.2);
      });
    }
  });
}

/** Two soft cheeks with a nose on top, and the mouth below. */
function muzzle(g, { y, w = 8, h = 6.6, fill = '#fffaf2', nose = '#5a2b2e', noseW = 5, mood, fangs = true }) {
  if (mood === 'roar') {
    shape(g, '#6d1428', () => oval(g, 0, y + h * 1.05, w * 0.98, h * 1.45), 2.2);
    shape(g, '#ff7b8d', () => oval(g, 0, y + h * 1.75, w * 0.6, h * 0.6), 0);
    if (fangs) {
      both((s) =>
        shape(g, '#ffffff', () => {
          g.moveTo(s * w * 0.66, y + h * 0.35);
          g.lineTo(s * w * 0.4, y + h * 1.35);
          g.lineTo(s * w * 0.18, y + h * 0.25);
          g.closePath();
        }, 1)
      );
    }
    both((s) => shape(g, fill, () => oval(g, s * w * 0.62, y - h * 0.12, w * 0.76, h * 0.72), 0));
  } else {
    both((s) => shape(g, fill, () => oval(g, s * w * 0.62, y, w * 0.8, h), 0));
    line(g, 2, INK, () => {
      g.moveTo(0, y - h * 0.5);
      g.lineTo(0, y + h * 0.35);
      g.moveTo(-w * 0.72, y + h * 0.28);
      g.quadraticCurveTo(-w * 0.34, y + h * 0.92, 0, y + h * 0.35);
      g.quadraticCurveTo(w * 0.34, y + h * 0.92, w * 0.72, y + h * 0.28);
    });
  }
  shape(g, nose, () => {
    g.moveTo(-noseW, y - h * 0.95);
    g.quadraticCurveTo(0, y - h * 1.3, noseW, y - h * 0.95);
    g.quadraticCurveTo(noseW * 0.6, y - h * 0.25, 0, y - h * 0.2);
    g.quadraticCurveTo(-noseW * 0.6, y - h * 0.25, -noseW, y - h * 0.95);
  }, 1.4);
  shape(g, 'rgba(255, 255, 255, 0.55)', () => oval(g, -noseW * 0.3, y - h * 0.92, noseW * 0.3, h * 0.13), 0);
}

function whiskers(g, y, from, to, color = INK) {
  line(g, 1.3, color, () => {
    both((s) => {
      for (const d of [-3, 0.6, 4.2]) {
        g.moveTo(s * from, y + d * 0.5);
        g.quadraticCurveTo(s * (from + to) * 0.5, y + d - 1, s * to, y + d * 1.5);
      }
    });
  });
}

const blush = (g, x, y, color = 'rgba(255, 96, 110, 0.38)') => both((s) => shape(g, color, () => oval(g, s * x, y, 4.6, 2.9), 0));

function elephant(g, mood) {
  both((s) => {
    shape(g, round(g, s * 27, -8, 22, '#b9c8df', '#7286a8'), () => {
      g.moveTo(s * 12, -25);
      g.bezierCurveTo(s * 27, -39, s * 47, -29, s * 43, -6);
      g.bezierCurveTo(s * 41, 11, s * 28, 19, s * 18, 8);
      g.closePath();
    });
    shape(g, '#f3a9b4', () => {
      g.moveTo(s * 21, -21);
      g.bezierCurveTo(s * 31, -28, s * 40, -20, s * 37, -6);
      g.bezierCurveTo(s * 35, 5, s * 27, 9, s * 22, 1);
      g.closePath();
    }, 0);
  });
  shape(g, round(g, 0, -9, 26, '#ccd9ec', '#8497b8'), () => {
    g.moveTo(-23, -10);
    g.bezierCurveTo(-24, -34, 24, -34, 23, -10);
    g.bezierCurveTo(23, 8, 14, 15, 0, 16);
    g.bezierCurveTo(-14, 15, -23, 8, -23, -10);
  });
  line(g, 2, 'rgba(56, 32, 44, 0.55)', () => {
    for (const x of [-4, 0, 4]) {
      g.moveTo(x, -27.5);
      g.lineTo(x * 1.7, -33);
    }
  });
  blush(g, 17, 3);
  eyes(g, { x: 12, y: -8, rx: 4.7, ry: 5.7, iris: '#3c4a78', mood });
  both((s) =>
    shape(g, '#fffbe9', () => {
      g.moveTo(s * 8, 9);
      g.quadraticCurveTo(s * 11, 22, s * 20, 21);
      g.quadraticCurveTo(s * 16, 14, s * 14.5, 6);
      g.closePath();
    }, 2)
  );
  const up = mood === 'roar' || mood === 'happy';
  const trunk = () => {
    if (up) {
      g.moveTo(-7.5, 1);
      g.bezierCurveTo(-8, 19, 7, 27, 20, 20);
      g.bezierCurveTo(31, 14, 35, -2, 31, -17);
      g.lineTo(22, -14);
      g.bezierCurveTo(24, -4, 22, 5, 15, 8.5);
      g.bezierCurveTo(10.5, 10.5, 7.5, 8, 7.5, 1);
    } else {
      g.moveTo(-8, -1);
      g.bezierCurveTo(-9, 12, -9, 22, -3, 29);
      g.bezierCurveTo(2, 34, 12, 33, 13, 25);
      g.lineTo(6.5, 23.5);
      g.bezierCurveTo(5, 27, 3, 24, 4, 19);
      g.bezierCurveTo(6, 13, 8, 8, 8, -1);
    }
  };
  shape(g, round(g, 0, 8, 26, '#c6d4e9', '#8295b7'), trunk);
  g.save();
  g.beginPath();
  trunk();
  g.clip();
  shape(g, up ? '#ccd9ec' : '#c3d1e7', () => oval(g, 0, -4, 11, 6), 0); // Hides the seam to the forehead
  line(g, 1.6, 'rgba(56, 32, 44, 0.4)', () => {
    if (up) for (const [x, y, a] of [[2, 12, 0.7], [11, 17, 0.1], [21, 12, -0.7], [27, 1, -1.35]]) {
      g.moveTo(x - Math.sin(a) * 4, y - 4 * Math.cos(a));
      g.lineTo(x + Math.sin(a) * 4, y + 4 * Math.cos(a));
    }
    else for (const y of [6, 11.5, 17]) {
      g.moveTo(-9, y);
      g.quadraticCurveTo(-1, y + 3, 8, y);
    }
  });
  g.restore();
}

function lion(g, mood) {
  // The mane: two rings of tufts
  const tufts = (n, r, depth, fill, turn) =>
    shape(g, fill, () => {
      for (let i = 0; i <= n; i++) {
        const a = turn + (i / n) * TAU;
        const p = [Math.cos(a) * r, Math.sin(a) * r - 2];
        if (i === 0) g.moveTo(...p);
        else {
          const mid = a - TAU / n / 2;
          g.quadraticCurveTo(Math.cos(mid) * (r + depth), Math.sin(mid) * (r + depth) - 2, ...p);
        }
      }
    });
  tufts(13, 34, 13, round(g, 0, -6, 42, '#d9772b', '#8c3b14'), 0.1);
  tufts(12, 28, 9, round(g, 0, -6, 34, '#f29a3a', '#c25f1d'), 0.35);
  both((s) => {
    shape(g, '#e9a53c', () => oval(g, s * 18, -21, 7.6));
    shape(g, '#a14a22', () => oval(g, s * 18, -20.5, 4), 0);
  });
  shape(g, round(g, 0, -3, 25, '#ffdf83', '#eeaa3a'), () => {
    g.moveTo(-23, -4);
    g.bezierCurveTo(-23, -29, 23, -29, 23, -4);
    g.bezierCurveTo(23, 11, 13, 21, 0, 21);
    g.bezierCurveTo(-13, 21, -23, 11, -23, -4);
  });
  shape(g, 'rgba(255, 246, 205, 0.85)', () => {
    g.moveTo(-5, 2);
    g.quadraticCurveTo(-3.4, -12, -7, -20);
    g.quadraticCurveTo(0, -23, 7, -20);
    g.quadraticCurveTo(3.4, -12, 5, 2);
  }, 0);
  blush(g, 16, 5);
  eyes(g, { x: 10.5, y: -5, iris: '#9c5a12', mood });
  muzzle(g, { y: 8.5, w: 8.6, h: 6.4, nose: '#7a3526', noseW: 5.6, mood });
  if (mood !== 'roar') shape(g, '#c96a22', () => {
    g.moveTo(-5, 17.5);
    g.quadraticCurveTo(0, 28, 5, 17.5);
    g.quadraticCurveTo(0, 20, -5, 17.5);
  }, 1.6);
}

function catHead(g, light, dark, { w = 29, top = -31, low = 22 } = {}) {
  shape(g, round(g, 0, -5, w, light, dark), () => {
    g.moveTo(-w, -1);
    g.bezierCurveTo(-w, top, w, top, w, -1);
    g.bezierCurveTo(w, 15, 14, low, 0, low);
    g.bezierCurveTo(-14, low, -w, 15, -w, -1);
  });
}

function tiger(g, mood) {
  both((s) => {
    shape(g, '#f2852e', () => oval(g, s * 21, -23, 9.6));
    shape(g, INK, () => oval(g, s * 21.6, -22, 6), 0);
    shape(g, '#fff3df', () => oval(g, s * 20.6, -20.5, 3.4), 0);
  });
  catHead(g, '#ffb353', '#ee7a25', { w: 30.5 });
  g.save();
  g.beginPath();
  g.moveTo(-29.5, -1);
  g.bezierCurveTo(-29.5, -30, 29.5, -30, 29.5, -1);
  g.bezierCurveTo(29.5, 15, 14, 21, 0, 21);
  g.bezierCurveTo(-14, 21, -29.5, 15, -29.5, -1);
  g.clip();
  both((s) => {
    shape(g, '#fff6e6', () => oval(g, s * 20, 13, 13, 11, s * -0.4), 0);
    shape(g, '#fff6e6', () => oval(g, s * 11, -13.5, 6, 4), 0);
    // Stripes run in from the cheeks
    for (const [y, len, tilt] of [[-9, 11, 4], [-0.5, 11, 1], [8, 10, -2.5]]) {
      shape(g, INK, () => {
        g.moveTo(s * 32, y - 3.2);
        g.quadraticCurveTo(s * 25, y - 2, s * (30 - len), y + tilt);
        g.quadraticCurveTo(s * 25, y + 2.4, s * 32, y + 3.2);
      }, 0);
    }
  });
  shape(g, INK, () => {
    g.moveTo(-3.2, -27);
    g.quadraticCurveTo(0, -20, 0, -11);
    g.quadraticCurveTo(0, -20, 3.2, -27);
    both((s) => {
      g.moveTo(s * 7, -27);
      g.quadraticCurveTo(s * 8, -20, s * 2, -16);
      g.quadraticCurveTo(s * 9, -17, s * 13, -25);
    });
  }, 0);
  g.restore();
  eyes(g, { x: 11.5, y: -5, iris: '#d98b10', slant: 0.12, mood });
  muzzle(g, { y: 8, w: 9.4, h: 6.8, nose: '#e8697a', noseW: 5.4, mood });
  whiskers(g, 9.5, 13, 27, 'rgba(56, 32, 44, 0.6)');
}

function leopard(g, mood) {
  both((s) => {
    shape(g, '#f2bf3b', () => oval(g, s * 18.5, -24, 8.4));
    shape(g, '#5c3b1c', () => oval(g, s * 19, -23.4, 5), 0);
  });
  catHead(g, '#ffe27a', '#efb02f', { w: 26.5, top: -33, low: 23 });
  for (const [x, y, r] of [[0, -23, 3], [-8, -20.5, 3], [8, -20.5, 3], [-3.8, -15.5, 2.2], [3.8, -15.5, 2.2], [-17, -14, 3], [17, -14, 3], [-22, -5, 2.7], [22, -5, 2.7], [-21, 4.5, 2.5], [21, 4.5, 2.5], [-16, 11.5, 2.3], [16, 11.5, 2.3]]) {
    shape(g, '#c47d1a', () => oval(g, x, y, r * 0.75), 0);
    line(g, 2, '#4c2d17', () => {
      const a = x * 0.7 + y;
      g.arc(x, y, r, a, a + 2);
      g.moveTo(x + Math.cos(a + 2.9) * r, y + Math.sin(a + 2.9) * r);
      g.arc(x, y, r, a + 2.9, a + 5);
    });
  }
  // Dark lines from the eyes to the mouth
  line(g, 2.6, '#4c2d17', () => both((s) => {
    g.moveTo(s * 6.4, -1);
    g.quadraticCurveTo(s * 6, 6, s * 10.4, 12);
  }));
  eyes(g, { x: 10.8, y: -5, rx: 5, ry: 5.8, iris: '#47a13c', slant: 0.22, mood });
  muzzle(g, { y: 9.5, w: 8, h: 6, nose: '#47262a', noseW: 5, mood });
}

function dog(g, mood) {
  shape(g, round(g, 0, -4, 28, '#f6c27f', '#d98f45'), () => {
    g.moveTo(-23, -8);
    g.bezierCurveTo(-22, -33, 22, -33, 23, -8);
    g.bezierCurveTo(24, 10, 14, 24, 0, 24);
    g.bezierCurveTo(-14, 24, -24, 10, -23, -8);
  });
  shape(g, '#fff8ec', () => {
    g.moveTo(0, -28.5);
    g.bezierCurveTo(-7, -20, -3, -8, -13, 5);
    g.bezierCurveTo(-15, 16, -8, 22.4, 0, 22.4);
    g.bezierCurveTo(8, 22.4, 15, 16, 13, 5);
    g.bezierCurveTo(3, -8, 7, -20, 0, -28.5);
  }, 0);
  both((s) => {
    shape(g, round(g, s * 27, -6, 18, '#a8693a', '#744120'), () => {
      g.moveTo(s * 13, -26);
      g.bezierCurveTo(s * 27, -35, s * 37, -20, s * 37, -2);
      g.bezierCurveTo(s * 37, 13, s * 25, 14, s * 23, 2);
      g.bezierCurveTo(s * 22, -8, s * 20, -16, s * 13, -26);
    });
  });
  blush(g, 16.5, 5);
  eyes(g, { x: 10, y: -5, iris: '#5a341d', mood });
  muzzle(g, { y: 9, w: 8.6, h: 6.4, fill: '#ffffff', nose: '#2c1a20', noseW: 6, mood });
  if (mood !== 'roar') {
    shape(g, '#ff7d8f', () => {
      g.moveTo(-3.8, 13);
      g.quadraticCurveTo(-4.6, 22, 0, 22);
      g.quadraticCurveTo(4.6, 22, 3.8, 13);
    }, 1.8);
    line(g, 1.2, '#c9455c', () => {
      g.moveTo(0, 14);
      g.lineTo(0, 19);
    });
  }
  // Collar with a bell
  line(g, 5.4, INK, () => g.arc(0, -2, 29.5, 1.02, 2.12));
  line(g, 3, '#e23b45', () => g.arc(0, -2, 29.5, 1.02, 2.12));
  shape(g, '#ffd23f', () => oval(g, 0, 29, 4.4), 1.8);
}

function wolf(g, mood) {
  both((s) => {
    shape(g, '#5f6d8b', () => {
      g.moveTo(s * 7, -20);
      g.quadraticCurveTo(s * 15, -38, s * 26, -41);
      g.quadraticCurveTo(s * 31, -26, s * 26, -9);
      g.closePath();
    });
    shape(g, '#2f364d', () => {
      g.moveTo(s * 14, -22);
      g.quadraticCurveTo(s * 18, -32, s * 23.5, -34.5);
      g.quadraticCurveTo(s * 26.5, -25, s * 23, -15);
      g.closePath();
    }, 0);
  });
  // Shaggy cheeks
  shape(g, round(g, 0, -6, 32, '#a2b0ca', '#6b7a9a'), () => {
    g.moveTo(0, -28);
    g.bezierCurveTo(14, -29, 24, -20, 26, -7);
    g.lineTo(33.5, 1);
    g.lineTo(26, 3);
    g.lineTo(29.5, 11);
    g.lineTo(20.5, 11.5);
    g.quadraticCurveTo(13, 23, 0, 25);
    g.quadraticCurveTo(-13, 23, -20.5, 11.5);
    g.lineTo(-29.5, 11);
    g.lineTo(-26, 3);
    g.lineTo(-33.5, 1);
    g.lineTo(-26, -7);
    g.bezierCurveTo(-24, -20, -14, -29, 0, -28);
  });
  shape(g, '#eef3fb', () => {
    g.moveTo(0, -6);
    g.bezierCurveTo(6, -3, 15, -7, 23, 2);
    g.lineTo(18, 9.5);
    g.quadraticCurveTo(11, 21, 0, 23);
    g.quadraticCurveTo(-11, 21, -18, 9.5);
    g.lineTo(-23, 2);
    g.bezierCurveTo(-15, -7, -6, -3, 0, -6);
  }, 0);
  shape(g, '#4d5973', () => {
    g.moveTo(-6, -27);
    g.quadraticCurveTo(0, -8, 0, -4);
    g.quadraticCurveTo(0, -8, 6, -27);
  }, 0);
  eyes(g, { x: 11, y: -6, rx: 5.2, ry: 4.9, iris: '#f2b705', slant: 0.42, mood });
  if (mood === 'calm') line(g, 2.8, INK, () => both((s) => {
    g.moveTo(s * 5, -9);
    g.lineTo(s * 17, -13);
  }));
  muzzle(g, { y: 9.5, w: 7.6, h: 6, fill: '#ffffff', nose: '#20151f', noseW: 5.6, mood });
  if (mood !== 'roar') shape(g, '#ffffff', () => {
    g.moveTo(3, 12.6);
    g.lineTo(4.9, 17.6);
    g.lineTo(6.6, 12.2);
  }, 1.2);
}

function cat(g, mood) {
  both((s) => {
    shape(g, s < 0 ? '#f3a24a' : '#5b4a5e', () => {
      g.moveTo(s * 6, -20);
      g.quadraticCurveTo(s * 18, -33, s * 25, -37);
      g.quadraticCurveTo(s * 30, -22, s * 27, -6);
      g.closePath();
    });
    shape(g, '#ffb3bf', () => {
      g.moveTo(s * 14, -20);
      g.quadraticCurveTo(s * 19, -27, s * 23, -29.5);
      g.quadraticCurveTo(s * 25.5, -20, s * 23, -12);
      g.closePath();
    }, 0);
  });
  const head = () => {
    g.moveTo(-29, 0);
    g.bezierCurveTo(-29, -28, 29, -28, 29, 0);
    g.bezierCurveTo(29, 15, 14, 21, 0, 21);
    g.bezierCurveTo(-14, 21, -29, 15, -29, 0);
  };
  shape(g, '#fffdf8', head, 0);
  g.save();
  g.beginPath();
  head();
  g.clip();
  shape(g, '#f8ad58', () => oval(g, -20, -14, 17, 15, 0.5), 0);
  shape(g, '#67566a', () => oval(g, 21, -15, 13.5, 13, -0.4), 0);
  shape(g, 'rgba(120, 90, 130, 0.16)', () => oval(g, 0, 23, 32, 9), 0);
  g.restore();
  shape(g, null, head);
  blush(g, 19, 6.5, 'rgba(255, 110, 130, 0.5)');
  eyes(g, { x: 11.5, y: -2.5, rx: 6, ry: 7, iris: '#1fa7a0', mood });
  if (mood === 'roar') muzzle(g, { y: 8.5, w: 5.6, h: 4.4, nose: '#ff7f93', noseW: 3, mood });
  else {
    shape(g, '#ff7f93', () => {
      g.moveTo(-3, 5.5);
      g.quadraticCurveTo(0, 4, 3, 5.5);
      g.quadraticCurveTo(1.6, 8.6, 0, 8.6);
      g.quadraticCurveTo(-1.6, 8.6, -3, 5.5);
    }, 1.3);
    line(g, 2, INK, () => {
      g.moveTo(-6, 9.6);
      g.quadraticCurveTo(-3, 13.6, 0, 9);
      g.quadraticCurveTo(3, 13.6, 6, 9.6);
    });
  }
  whiskers(g, 6, 17, 34, 'rgba(56, 32, 44, 0.75)');
}

function rat(g, mood) {
  both((s) => {
    shape(g, round(g, s * 23, -17, 17, '#c3b5bb', '#8d7c86'), () => oval(g, s * 23, -17, 16, 16.5));
    shape(g, '#ffb7c1', () => oval(g, s * 23, -16, 10.4, 11), 0);
    shape(g, 'rgba(210, 95, 120, 0.25)', () => oval(g, s * 21, -12, 7, 7), 0);
  });
  shape(g, round(g, 0, -2, 25, '#cfc3c8', '#95848e'), () => {
    g.moveTo(-21, -4);
    g.bezierCurveTo(-20, -25, 20, -25, 21, -4);
    g.bezierCurveTo(21, 9, 9, 24, 0, 24);
    g.bezierCurveTo(-9, 24, -21, 9, -21, -4);
  });
  shape(g, '#f4eef0', () => {
    g.moveTo(-13, 5);
    g.bezierCurveTo(-7, 1, 7, 1, 13, 5);
    g.bezierCurveTo(10, 15, 5, 22.6, 0, 22.6);
    g.bezierCurveTo(-5, 22.6, -10, 15, -13, 5);
  }, 0);
  line(g, 2, 'rgba(56, 32, 44, 0.5)', () => {
    g.moveTo(-3, -19);
    g.quadraticCurveTo(-4, -25, -1, -27);
    g.moveTo(1.5, -19);
    g.quadraticCurveTo(3, -25, 7, -26);
  });
  blush(g, 14.5, 5);
  if (mood === 'calm' || mood === 'roar') {
    both((s) => {
      shape(g, '#2a1820', () => oval(g, s * 9.5, -4, 4.8, 6), 0);
      shape(g, '#ffffff', () => oval(g, s * 9.5 - 1.5, -6.4, 1.8, 2), 0);
      shape(g, 'rgba(255, 255, 255, 0.7)', () => oval(g, s * 9.5 + 1.4, -1.4, 0.9), 0);
    });
    if (mood === 'roar') line(g, 2.8, INK, () => both((s) => {
      g.moveTo(s * 5, -10);
      g.lineTo(s * 15, -14);
    }));
  } else eyes(g, { x: 9.5, y: -4, rx: 4.6, mood });
  shape(g, mood === 'roar' ? '#7a1e30' : '#ffffff', () => (mood === 'roar' ? oval(g, 0, 16, 5, 5) : g.roundRect(-3.6, 13, 7.2, 7, 1.6)), 1.6);
  if (mood === 'roar') shape(g, '#ffffff', () => g.roundRect(-3.2, 11.4, 6.4, 4.4, 1.2), 1.2);
  else line(g, 1.3, INK, () => {
    g.moveTo(0, 13);
    g.lineTo(0, 19);
  });
  line(g, 2, INK, () => {
    g.moveTo(-7, 10.5);
    g.quadraticCurveTo(-3.6, 14.4, 0, 12);
    g.quadraticCurveTo(3.6, 14.4, 7, 10.5);
  });
  shape(g, '#ff8fa3', () => oval(g, 0, 7.6, 4.8, 3.9), 1.8);
  shape(g, 'rgba(255, 255, 255, 0.8)', () => oval(g, -1.5, 6.3, 1.5, 0.9), 0);
  whiskers(g, 9, 9, 28, 'rgba(56, 32, 44, 0.65)');
}

const HEADS = { [RAT]: rat, [CAT]: cat, [WOLF]: wolf, [DOG]: dog, [LEOPARD]: leopard, [TIGER]: tiger, [LION]: lion, [ELEPHANT]: elephant };

/** Only the head, about 40 units to each side of the origin. */
export function drawAnimal(g, rank, mood = 'calm') {
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  HEADS[rank](g, mood);
  g.restore();
}

/** The wooden piece without its animal. */
function drawDisc(g, side) {
  const c = SIDE_COLORS[side];
  // Thickness
  shape(g, c.dark, () => {
    g.arc(0, 8, 42, 0, Math.PI);
    g.arc(0, 0, 42, Math.PI, 0);
  }, 2.4, 'rgba(24, 12, 20, 0.85)');
  const wall = g.createLinearGradient(-42, 0, 42, 0);
  wall.addColorStop(0, c.dark);
  wall.addColorStop(0.35, c.deep);
  wall.addColorStop(0.6, c.deep);
  wall.addColorStop(1, c.dark);
  shape(g, wall, () => {
    g.arc(0, 7, 41, 0, Math.PI);
    g.arc(0, 0, 41, Math.PI, 0);
  }, 0);
  // Rim
  const rim = g.createLinearGradient(-20, -42, 22, 42);
  rim.addColorStop(0, c.light);
  rim.addColorStop(0.35, c.rim);
  rim.addColorStop(1, c.deep);
  shape(g, rim, () => oval(g, 0, 0, 41.4), 1.4, 'rgba(24, 12, 20, 0.6)');
  // Marks on the rim: round studs for blue, notches for red
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * TAU;
    g.save();
    g.rotate(a);
    g.translate(0, -38);
    if (side === 0) shape(g, 'rgba(255, 255, 255, 0.72)', () => oval(g, 0, 0, 1.7), 0);
    else shape(g, 'rgba(255, 232, 190, 0.82)', () => {
      g.moveTo(-3.2, -1.8);
      g.lineTo(3.2, -1.8);
      g.lineTo(0, 2.4);
      g.closePath();
    }, 0);
    g.restore();
  }
  // Hollow with a soft edge
  shape(g, c.deep, () => oval(g, 0, 0, 35), 0);
  const face = g.createRadialGradient(-9, -13, 4, 0, 0, 36);
  face.addColorStop(0, c.face);
  face.addColorStop(1, c.face2);
  shape(g, face, () => oval(g, 0, 1.2, 33.8), 0);
  // Wood grain
  g.save();
  g.beginPath();
  oval(g, 0, 1.2, 33.8);
  g.clip();
  line(g, 1.2, 'rgba(120, 70, 40, 0.1)', () => {
    for (let y = -30; y < 36; y += 7) {
      g.moveTo(-36, y);
      g.bezierCurveTo(-12, y + 6, 10, y - 5, 36, y + 2);
    }
  });
  g.restore();
}

/** A whole piece. weak: caught in a trap, its strength is gone. */
export function drawPiece(g, side, rank, { mood = 'calm', weak = false, badge = true } = {}) {
  const c = SIDE_COLORS[side];
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  drawDisc(g, side);
  // The head casts a shadow on the wood and stands out over the rim a little
  shape(g, 'rgba(60, 25, 35, 0.2)', () => oval(g, 1.5, 8, 28, 25), 0);
  g.save();
  g.translate(0, -3.5);
  g.scale(1.02, 1.02);
  drawAnimal(g, rank, mood);
  g.restore();
  if (badge) {
    shape(g, weak ? '#5b5560' : c.deep, () => oval(g, 29, 28, 11.6), 2.4, '#fff8ea');
    g.font = "900 17px 'Be Vietnam Pro', sans-serif";
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillText(weak ? '0' : String(rank), 29, 28.9);
  }
  g.restore();
}

const icons = new Map();

/** A picture of an animal for ordinary page elements: with its wooden piece, or only the head (side null). */
export function animalIcon(rank, side = null, mood = 'calm') {
  const key = `${rank}/${side}/${mood}`;
  if (!icons.has(key)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 144;
    const g = canvas.getContext('2d');
    g.translate(72, side === null ? 78 : 70);
    g.scale(1.5, 1.5);
    if (side === null) drawAnimal(g, rank, mood);
    else drawPiece(g, side, rank, { mood, badge: false });
    icons.set(key, canvas.toDataURL('image/png'));
  }
  return icons.get(key);
}
