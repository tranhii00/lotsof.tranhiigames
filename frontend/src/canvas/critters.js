// Cartoon animals drawn with plain canvas paths, one per avatar. Origin = point between the feet.
import { DOWN, LEFT, RIGHT, UP } from '../../shared/bombRules.js';

const INK = '#2a2140';

const LOOKS = {
  fox: { fur: '#f58a3c', light: '#fff1e0', ears: 'point', earIn: '#5b3420', cheeks: true, tail: '#f58a3c', tailTip: '#fff1e0' },
  cat: { fur: '#fbbf4d', light: '#fff3d6', ears: 'point', earIn: '#ff9db0', whiskers: true, stripes: '#d98a1d', tail: '#fbbf4d' },
  panda: { fur: '#fbfbff', light: '#ffffff', ears: 'round', earCol: '#2f3342', patches: true },
  frog: { fur: '#58c874', light: '#dcf9c8', ears: 'eyes', wideMouth: true },
  octopus: { fur: '#f472b6', light: '#fbcfe8', ears: 'none', tentacles: true, spots: '#e0559e' },
  unicorn: { fur: '#f6efff', light: '#ffffff', ears: 'point', earIn: '#e9b8ff', horn: true, mane: '#a855f7', tail: '#c084fc' },
  dragon: { fur: '#ef5a4c', light: '#ffdca8', ears: 'horns', spikes: '#ffb02e', tail: '#ef5a4c', tailTip: '#ffb02e' },
  alien: { fur: '#5fd6e6', light: '#c8f7ff', ears: 'antenna', bigEyes: true },
  duck: { fur: '#ffd93b', light: '#fff3b0', ears: 'tuft', beak: '#ff8a1f', earCol: '#ff8a1f', tail: '#ffd93b' },
  owl: { fur: '#a9743f', light: '#f3dcb8', ears: 'point', earIn: '#6f4620', beak: '#ffb02e', goggles: '#f3dcb8', smallBeak: true },
  dog: { fur: '#e9c08a', light: '#fff6e6', ears: 'floppy', earCol: '#8a5a33', cheeks: true, tail: '#8a5a33' },
  bee: { fur: '#ffd23f', light: '#fff3c4', ears: 'antenna', bands: '#3a2b18', wings: '#dff3ff', earCol: '#3a2b18' },
};

function shape(g, fill, path, line = 2.2) {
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

const oval = (g, x, y, rx, ry, rot = 0) => g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);

function drawEars(g, look, back) {
  for (const s of [-1, 1]) {
    if (look.ears === 'point') {
      shape(g, look.fur, () => {
        g.moveTo(s * 5, -51);
        g.lineTo(s * 19, -63);
        g.lineTo(s * 20, -42);
        g.closePath();
      });
      if (!back) {
        shape(g, look.earIn, () => {
          g.moveTo(s * 11, -52);
          g.lineTo(s * 17.5, -58);
          g.lineTo(s * 17.5, -47);
          g.closePath();
        }, 0);
      }
    } else if (look.ears === 'round') {
      shape(g, look.earCol, () => oval(g, s * 14.5, -52, 7.5, 7.5));
    } else if (look.ears === 'horns') {
      shape(g, look.spikes, () => {
        g.moveTo(s * 7, -52);
        g.quadraticCurveTo(s * 10, -64, s * 18, -65);
        g.quadraticCurveTo(s * 15, -57, s * 15.5, -48);
        g.closePath();
      });
    } else if (look.ears === 'antenna') {
      g.beginPath();
      g.moveTo(s * 8, -52);
      g.quadraticCurveTo(s * 10, -62, s * 15, -64);
      g.lineWidth = 2.6;
      g.strokeStyle = INK;
      g.stroke();
      shape(g, '#fde68a', () => oval(g, s * 15.5, -65, 3.6, 3.6), 1.8);
    } else if (look.ears === 'eyes') {
      shape(g, look.fur, () => oval(g, s * 11, -52, 8, 8));
    }
  }
  if (look.ears === 'tuft') {
    shape(g, look.fur, () => {
      g.moveTo(-5, -51);
      g.quadraticCurveTo(-6, -61, -1, -64);
      g.quadraticCurveTo(0, -59, 5, -63);
      g.quadraticCurveTo(6, -57, 5, -51);
      g.closePath();
    });
  }
}

function drawFace(g, look, { side, blink, scared, charred }) {
  g.save();
  g.translate(side * 6.5, 0);
  const squeeze = side ? 0.86 : 1;
  g.scale(squeeze, 1);

  if (look.cheeks) shape(g, look.light, () => oval(g, 0, -29, 14, 8.5), 0);
  else if (!look.bigEyes) shape(g, look.light, () => oval(g, 0, -28.5, 8.5, 6), 0);
  if (look.goggles) for (const s of [-1, 1]) shape(g, look.goggles, () => oval(g, s * 8, -36, 7.6, 8.2), 1.4);
  if (look.patches) for (const s of [-1, 1]) shape(g, '#2f3342', () => oval(g, s * 8, -36, 5.6, 6.8, s * 0.4), 0);

  const eyeY = look.ears === 'eyes' ? -52 : -36;
  const eyeX = look.ears === 'eyes' ? 11 : 8;
  for (const s of [-1, 1]) {
    if (charred) {
      g.beginPath();
      g.moveTo(s * eyeX - 4, eyeY - 4);
      g.lineTo(s * eyeX + 4, eyeY + 4);
      g.moveTo(s * eyeX + 4, eyeY - 4);
      g.lineTo(s * eyeX - 4, eyeY + 4);
      g.lineWidth = 3;
      g.strokeStyle = '#fff';
      g.stroke();
    } else if (blink) {
      g.beginPath();
      g.moveTo(s * eyeX - 4, eyeY);
      g.lineTo(s * eyeX + 4, eyeY);
      g.lineWidth = 2.6;
      g.strokeStyle = look.patches ? '#fff' : INK;
      g.stroke();
    } else {
      const big = look.bigEyes ? 1.55 : scared ? 1.25 : 1;
      if (!look.bigEyes) shape(g, '#fff', () => oval(g, s * eyeX, eyeY, 4.6 * big, 5.4 * big), look.patches ? 0 : 1.4);
      shape(g, INK, () => oval(g, s * eyeX + side * 1.2, eyeY + 0.6, 3 * big, 3.9 * big, look.bigEyes ? s * 0.35 : 0), 0);
      shape(g, '#fff', () => oval(g, s * eyeX + side * 1.2 + 1.1, eyeY - 1.2, 1.3 * big, 1.5 * big), 0);
    }
  }

  if (look.beak) {
    // A beak is mouth and nose in one
    shape(g, charred ? '#544e62' : look.beak, () => {
      if (look.smallBeak) {
        g.moveTo(-4, -31);
        g.lineTo(4, -31);
        g.lineTo(0, -25);
        g.closePath();
      } else oval(g, 0, -27.5, 9, scared ? 6 : 4.4);
    }, 1.8);
  }
  g.lineWidth = 2;
  g.strokeStyle = INK;
  g.beginPath();
  if (look.beak) {
    if (!look.smallBeak) {
      g.moveTo(-7, -27.5);
      g.quadraticCurveTo(0, -25, 7, -27.5);
    }
  } else if (scared) {
    g.ellipse(0, -25.5, 2.8, 3.4, 0, 0, Math.PI * 2);
    g.fillStyle = '#7a2438';
    g.fill();
  } else if (look.wideMouth) {
    g.moveTo(-10, -30);
    g.quadraticCurveTo(0, -21, 10, -30);
  } else {
    g.moveTo(-4, -26.5);
    g.quadraticCurveTo(0, -22.5, 4, -26.5);
  }
  g.stroke();
  if (!look.wideMouth && !look.bigEyes && !look.beak) shape(g, INK, () => oval(g, 0, -30, 2.4, 1.7), 0);

  if (look.whiskers) {
    g.lineWidth = 1.3;
    g.beginPath();
    for (const s of [-1, 1]) {
      g.moveTo(s * 11, -29);
      g.lineTo(s * 20, -31);
      g.moveTo(s * 11, -26.5);
      g.lineTo(s * 20, -25.5);
    }
    g.stroke();
  }
  for (const s of [-1, 1]) shape(g, 'rgba(255, 110, 130, 0.4)', () => oval(g, s * 13, -28.5, 3.4, 2.2), 0);
  g.restore();
}

const CHARRED = {
  fur: '#3b3646', light: '#544e62', earIn: '#544e62', earCol: '#2b2734', tailTip: '#544e62', spikes: '#544e62', mane: '#2b2734', stripes: null, spots: null, bands: null, goggles: null,
};

function drawHead(g, look, outfit, { side, back, ...pose }) {
  drawEars(g, look, back);
  shape(g, look.fur, () => oval(g, 0, -35, 21, 18.5));
  shape(g, 'rgba(255, 255, 255, 0.28)', () => oval(g, -7, -45, 8, 4.2, -0.4), 0);

  if (look.stripes) {
    g.lineWidth = 2.6;
    g.strokeStyle = look.stripes;
    g.beginPath();
    for (const x of [-5, 0, 5]) {
      g.moveTo(x + side * 3, -52);
      g.lineTo(x * 0.9 + side * 3, -47);
    }
    g.stroke();
  }
  if (look.bands) {
    g.save();
    g.beginPath();
    oval(g, 0, -35, 19.8, 17.3);
    g.clip();
    g.lineWidth = 5;
    g.strokeStyle = look.bands;
    g.beginPath();
    g.moveTo(-22, -47);
    g.quadraticCurveTo(0, -53, 22, -47);
    g.stroke();
    g.restore();
  }
  if (look.ears === 'floppy') {
    for (const s of [-1, 1]) shape(g, look.earCol, () => oval(g, s * 18.5, -40, 5.6, 11.5, s * -0.28));
  }
  if (look.spots) for (const [x, y, r] of [[-11, -46, 2.6], [12, -44, 2], [3, -50, 1.8]]) shape(g, look.spots, () => oval(g, x, y, r, r), 0);
  if (look.mane) {
    const mx = side ? -side * 13 : 0;
    shape(g, look.mane, () => {
      if (side) {
        g.moveTo(mx + side * 9, -54);
        g.quadraticCurveTo(mx - side * 12, -50, mx - side * 8, -24);
        g.quadraticCurveTo(mx + side * 1, -34, mx + side * 9, -54);
      } else if (back) {
        g.moveTo(-8, -53);
        g.quadraticCurveTo(-13, -30, 0, -21);
        g.quadraticCurveTo(13, -30, 8, -53);
      } else {
        g.moveTo(-9, -53);
        g.quadraticCurveTo(0, -38, 9, -53);
      }
      g.closePath();
    }, 1.8);
  }
  if (look.horn) {
    shape(g, pose.charred ? '#544e62' : '#fcd34d', () => {
      g.moveTo(side * 6 - 4, -51);
      g.lineTo(side * 9, -69);
      g.lineTo(side * 6 + 4, -51);
      g.closePath();
    }, 1.8);
  }
  if (look.spikes && look.ears === 'horns') {
    shape(g, look.spikes, () => {
      g.moveTo(-4, -52);
      g.lineTo(0, -60);
      g.lineTo(4, -52);
      g.closePath();
    }, 1.8);
  }
  if (!back) drawFace(g, look, { side, ...pose });

  // Headband in the player's color, readable from every side
  if (!look.mane && look.ears !== 'eyes' && !pose.charred) {
    g.beginPath();
    g.ellipse(0, -39, 20.6, 10, 0, Math.PI * 1.12, Math.PI * 1.88);
    g.lineWidth = 4.2;
    g.strokeStyle = outfit;
    g.stroke();
  }
}

/** Only the head, centered on the origin and about 21 units wide to each side. side: -1 | 0 | 1. */
export function drawCritterHead(g, kind, color, { side = 0, ...pose } = {}) {
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.translate(0, 35);
  drawHead(g, LOOKS[kind] || LOOKS.fox, color, { side, back: false, ...pose });
  g.restore();
}

export const critterLook = (kind) => LOOKS[kind] || LOOKS.fox;

/**
 * pose: { face, walk (radians), moving, blink, scared, charred, cheer }
 * color is the player's color, worn as an outfit so two foxes can still be told apart.
 */
export function drawCritter(g, kind, color, pose) {
  const base = LOOKS[kind] || LOOKS.fox;
  const look = pose.charred
    ? { ...base, ...CHARRED, tail: base.tail && '#3b3646', mane: base.mane && CHARRED.mane, spikes: base.spikes && CHARRED.spikes }
    : base;
  const outfit = pose.charred ? '#2b2734' : color;
  const side = pose.face === RIGHT ? 1 : pose.face === LEFT ? -1 : 0;
  const back = pose.face === UP;
  const swing = pose.moving ? Math.sin(pose.walk) : 0;
  const hop = pose.moving ? Math.abs(Math.cos(pose.walk)) * 2.6 : 0;

  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';

  // Feet
  if (look.tentacles) {
    for (let i = -2; i <= 2; i++) {
      const lift = pose.moving ? Math.max(0, Math.sin(pose.walk + i * 1.3)) * 3 : 0;
      shape(g, look.fur, () => oval(g, i * 6.4, -3 - lift, 4.6, 5), 1.8);
    }
  } else {
    for (const s of [-1, 1]) {
      const step = s * swing;
      const fx = side ? step * 8 : s * 7;
      const fy = -3 - (side ? Math.max(0, step) * 3 : Math.max(0, step) * 5);
      shape(g, look.earCol || look.fur, () => oval(g, fx, fy, 6.4, 4.6), 2);
    }
  }

  g.translate(0, -hop);

  const drawTail = () => {
    if (!look.tail) return;
    const x = side ? -side * 12 : 0;
    const dirX = side ? -side : 1;
    g.save();
    g.translate(x, -11);
    g.rotate(dirX * (0.25 + swing * 0.18));
    shape(g, look.tail, () => {
      g.moveTo(0, 5);
      g.quadraticCurveTo(dirX * 19, 7, dirX * 19, -13);
      g.quadraticCurveTo(dirX * 8, -11, 0, -5);
      g.closePath();
    });
    if (look.tailTip) shape(g, look.tailTip, () => oval(g, dirX * 17.5, -10, 4, 4.5), 1.6);
    g.restore();
  };
  if (!back) drawTail();

  const drawWings = () => {
    if (!look.wings) return;
    const flap = pose.moving ? Math.sin(pose.walk * 3) * 0.25 : 0;
    for (const s of side ? [-side] : [-1, 1]) shape(g, pose.charred ? '#544e62' : look.wings, () => oval(g, s * 17, -21, 10, 6, s * (-0.5 + flap)), 1.6);
  };
  if (!back) drawWings();

  // Body with the player's outfit
  const arms = (s) => {
    const raise = pose.cheer ? -15 : 0;
    const swingY = pose.moving ? -s * swing * 3 : 0;
    shape(g, look.fur, () => oval(g, s * (side ? 9 : 14), -13 + raise + swingY, 4.6, 6, s * (pose.cheer ? 0.6 : -0.45)), 2);
  };
  if (side) arms(-side);
  else {
    arms(-1);
    arms(1);
  }
  shape(g, outfit, () => {
    g.moveTo(-11.5, -20);
    g.quadraticCurveTo(-15, -2.5, -8, -2.5);
    g.lineTo(8, -2.5);
    g.quadraticCurveTo(15, -2.5, 11.5, -20);
    g.closePath();
  });
  if (!back) shape(g, 'rgba(255, 255, 255, 0.55)', () => oval(g, side * 4, -10, 5.4, 5.8), 0);
  if (side) arms(side);
  if (back) drawTail();
  if (back) drawWings();

  // Head
  g.save();
  g.translate(0, pose.moving ? swing * 0.6 : 0);
  drawHead(g, look, outfit, { side, back, ...pose });
  g.restore();
  g.restore();
}

export const FACING_CAMERA = DOWN;
