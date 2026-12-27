// Everything painted for "Đèn Kéo Quân": paper panels, the night sky and small textures. All of it is drawn here.
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';

/** paper: two tones of the walls; rib: bamboo frame; sky: top, middle, bottom; glow: light of floating lanterns. */
export const LOOKS = [
  { id: 'do', name: 'Đèn đỏ', paper: ['#ff9b54', '#ff7a45'], rib: '#ffd98a', sky: ['#140a24', '#43163c', '#8c2f3c'], glow: '#ffb35c' },
  { id: 'ngoc', name: 'Đèn ngọc', paper: ['#5fe0b4', '#39bfa4'], rib: '#d9ffe9', sky: ['#06141f', '#0c3a47', '#1c7468'], glow: '#9dffd6' },
  { id: 'sen', name: 'Đèn sen', paper: ['#ff9ec8', '#e577c4'], rib: '#ffe3f1', sky: ['#130b2c', '#3c1d63', '#93428c'], glow: '#ffc1e3' },
  { id: 'dem', name: 'Đèn đêm', paper: ['#7ea6ff', '#5b7df0'], rib: '#c9f1ff', sky: ['#050a20', '#122a63', '#30589e'], glow: '#a9d4ff' },
];

export const TILE_PLAIN = 0;
export const TILE_FISH = 1;
export const TILE_LOTUS = 2;
export const TILE_CRACKED = 3;
export const TILE_BOOST = 4;
export const TILE_SPRING = 5;
export const TILE_ICE = 6;
export const TILE_BELT_R = 7;
export const TILE_BELT_L = 8;
export const TILE_RING = 9;
export const TILE_FINISH = 10;
export const ATLAS = 4; // 4 x 4 pictures

function canvasOf(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext('2d')];
}

function rng(seed) {
  let a = seed;
  return () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
}

/** Panels are painted in light greys and tinted with the colours of the lantern; special ones carry their own colour. */
export function paintPanels() {
  const S = 256;
  const [canvas, g] = canvasOf(S * ATLAS, S * ATLAS);
  const cell = (i, draw) => {
    g.save();
    g.translate((i % ATLAS) * S, Math.floor(i / ATLAS) * S);
    g.beginPath();
    g.rect(0, 0, S, S);
    g.clip();
    draw();
    g.restore();
  };
  const paper = (light = '#ffffff', dark = '#b9b2ae') => {
    const r = g.createRadialGradient(S / 2, S / 2, 20, S / 2, S / 2, S * 0.75);
    r.addColorStop(0, light);
    r.addColorStop(1, dark);
    g.fillStyle = r;
    g.fillRect(0, 0, S, S);
    const rand = rng(77);
    g.strokeStyle = 'rgba(120, 70, 60, 0.12)';
    g.lineWidth = 1.4;
    for (let i = 0; i < 46; i++) {
      const x = rand() * S;
      const y = rand() * S;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 14, y + rand() * 20 - 10, x + 26 + rand() * 20, y + rand() * 24 - 12);
      g.stroke();
    }
  };
  const frame = (color = '#fff7df', inner = 'rgba(70, 24, 30, 0.42)') => {
    g.lineWidth = 15;
    g.strokeStyle = inner;
    g.strokeRect(9, 9, S - 18, S - 18);
    g.lineWidth = 9;
    g.strokeStyle = color;
    g.strokeRect(4.5, 4.5, S - 9, S - 9);
  };
  const ink = 'rgba(110, 28, 40, 0.38)';

  cell(TILE_PLAIN, () => {
    paper();
    frame();
  });
  // Cut-paper pictures, as on real revolving lanterns
  cell(TILE_FISH, () => {
    paper();
    g.fillStyle = ink;
    g.translate(S / 2, S / 2);
    g.rotate(-0.4);
    g.beginPath();
    g.moveTo(-72, 0);
    g.quadraticCurveTo(-14, -56, 46, 0);
    g.quadraticCurveTo(-14, 56, -72, 0);
    g.moveTo(36, 0);
    g.quadraticCurveTo(66, -44, 86, -36);
    g.quadraticCurveTo(66, 0, 86, 36);
    g.quadraticCurveTo(66, 44, 36, 0);
    g.fill();
    g.strokeStyle = 'rgba(255, 246, 226, 0.75)';
    g.lineWidth = 5;
    for (const x of [-22, 0, 20]) {
      g.beginPath();
      g.arc(x - 16, 0, 22, -0.9, 0.9);
      g.stroke();
    }
    g.setTransform(1, 0, 0, 1, (TILE_FISH % ATLAS) * S, 0);
    frame();
  });
  cell(TILE_LOTUS, () => {
    paper();
    g.translate(S / 2, S / 2 + 6);
    for (let i = 0; i < 8; i++) {
      g.rotate(Math.PI / 4);
      g.fillStyle = i % 2 ? ink : 'rgba(150, 40, 60, 0.26)';
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(-26, -40, 0, -78);
      g.quadraticCurveTo(26, -40, 0, 0);
      g.fill();
    }
    g.fillStyle = 'rgba(255, 246, 220, 0.9)';
    g.beginPath();
    g.arc(0, 0, 13, 0, Math.PI * 2);
    g.fill();
    g.setTransform(1, 0, 0, 1, (TILE_LOTUS % ATLAS) * S, 0);
    frame();
  });
  cell(TILE_CRACKED, () => {
    paper('#a59c98', '#645a5c');
    const rand = rng(5);
    g.lineCap = 'round';
    for (const [w, color] of [[9, 'rgba(20, 12, 24, 0.85)'], [3, 'rgba(255, 225, 170, 0.75)']]) {
      const r2 = rng(5);
      g.lineWidth = w;
      g.strokeStyle = color;
      for (let i = 0; i < 7; i++) {
        let a = (i / 7) * Math.PI * 2 + r2() * 0.5;
        let x = S / 2 + 6;
        let y = S / 2 - 8;
        g.beginPath();
        g.moveTo(x, y);
        for (let n = 0; n < 5; n++) {
          a += (r2() - 0.5) * 1.1;
          x += Math.cos(a) * 32;
          y += Math.sin(a) * 32;
          g.lineTo(x, y);
        }
        g.stroke();
      }
    }
    rand();
    frame('#8d8486', 'rgba(20, 12, 24, 0.5)');
  });
  const arrows = (from, to, arrow, turn, count) => {
    const l = g.createLinearGradient(0, 0, turn ? S : 0, turn ? 0 : S);
    l.addColorStop(0, from);
    l.addColorStop(1, to);
    g.fillStyle = l;
    g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    g.rotate(turn);
    g.strokeStyle = arrow;
    g.lineWidth = 24;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    for (let i = 0; i < count; i++) {
      const y = (i - (count - 1) / 2) * 66;
      g.beginPath();
      g.moveTo(-54, y + 26);
      g.lineTo(0, y - 26);
      g.lineTo(54, y + 26);
      g.stroke();
    }
  };
  cell(TILE_BOOST, () => {
    arrows('#fff27a', '#ff9a1f', '#ffffff', 0, 3);
    g.setTransform(1, 0, 0, 1, (TILE_BOOST % ATLAS) * S, S);
    frame('#fffbd0', 'rgba(190, 70, 0, 0.55)');
  });
  cell(TILE_SPRING, () => {
    g.fillStyle = '#c93a4b';
    g.fillRect(0, 0, S, S);
    // A drum: jump on it and it throws you across
    for (const [r, color] of [[104, '#ffd76a'], [92, '#fff4dc'], [58, '#e85a5f'], [46, '#fff4dc'], [22, '#c93a4b']]) {
      g.fillStyle = color;
      g.beginPath();
      g.arc(S / 2, S / 2, r, 0, Math.PI * 2);
      g.fill();
    }
    frame('#ffd76a', 'rgba(80, 10, 30, 0.6)');
  });
  cell(TILE_ICE, () => {
    const l = g.createLinearGradient(0, 0, S, S);
    l.addColorStop(0, '#f2fcff');
    l.addColorStop(0.5, '#a5e3fb');
    l.addColorStop(1, '#6cc0ee');
    g.fillStyle = l;
    g.fillRect(0, 0, S, S);
    g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    g.lineCap = 'round';
    for (const [x, y, n, w] of [[40, 100, 70, 14], [66, 118, 38, 8], [146, 196, 62, 12], [176, 90, 34, 7]]) {
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + n, y - n);
      g.stroke();
    }
    frame('#ffffff', 'rgba(40, 110, 170, 0.5)');
  });
  for (const [i, turn] of [[TILE_BELT_R, Math.PI / 2], [TILE_BELT_L, -Math.PI / 2]]) {
    cell(i, () => {
      arrows('#6a4bb0', '#6a4bb0', '#d9c4ff', turn, 3);
      g.setTransform(1, 0, 0, 1, (i % ATLAS) * S, Math.floor(i / ATLAS) * S);
      frame('#cdb4ff', 'rgba(30, 10, 70, 0.6)');
    });
  }
  cell(TILE_RING, () => {
    paper('#fff6cf', '#f0c56a');
    g.fillStyle = 'rgba(170, 70, 20, 0.32)';
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.moveTo(i * 64 + 32, 92);
      g.lineTo(i * 64 + 58, 128);
      g.lineTo(i * 64 + 32, 164);
      g.lineTo(i * 64 + 6, 128);
      g.fill();
    }
    frame('#ffffff', 'rgba(170, 90, 20, 0.45)');
  });
  cell(TILE_FINISH, () => {
    for (let x = 0; x < 4; x++) {
      for (let y = 0; y < 4; y++) {
        g.fillStyle = (x + y) % 2 ? '#fffaf0' : '#d63a4a';
        g.fillRect(x * 64, y * 64, 64, 64);
      }
    }
  });

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 4;
  return texture;
}

/** The night around the lanterns: stars, a river of light, the moon and clouds. */
export function paintSky(look) {
  const W = 2048;
  const H = 1024;
  const [canvas, g] = canvasOf(W, H);
  const l = g.createLinearGradient(0, 0, 0, H);
  l.addColorStop(0, look.sky[0]);
  l.addColorStop(0.52, look.sky[1]);
  l.addColorStop(1, look.sky[2]);
  g.fillStyle = l;
  g.fillRect(0, 0, W, H);
  const rand = rng(4242);
  const soft = (x, y, r, color, alpha) => {
    for (const dx of [0, -W, W]) {
      const c = g.createRadialGradient(x + dx, y, 0, x + dx, y, r);
      c.addColorStop(0, color);
      c.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.globalAlpha = alpha;
      g.fillStyle = c;
      g.fillRect(x + dx - r, y - r, r * 2, r * 2);
    }
    g.globalAlpha = 1;
  };
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 90; i++) {
    const t = rand() * W;
    soft(t, H * 0.42 + Math.sin((t / W) * Math.PI * 2) * 170 + (rand() - 0.5) * 150, 70 + rand() * 130, i % 3 ? look.sky[2] : look.glow, i % 3 ? 0.2 : 0.07);
  }
  for (let i = 0; i < 1500; i++) {
    const y = rand() * H;
    g.globalAlpha = 0.25 + rand() * 0.75;
    g.fillStyle = rand() < 0.2 ? look.glow : '#ffffff';
    g.beginPath();
    g.arc(rand() * W, y, rand() < 0.06 ? 2.4 : 0.6 + rand() * 0.9, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
  // The moon stands straight ahead, a little above the end of the lantern
  const mx = W * 0.75 + 130;
  const my = H * 0.36;
  soft(mx, my, 300, look.glow, 0.5);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#fff3d6';
  g.beginPath();
  g.arc(mx, my, 74, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(214, 178, 140, 0.35)';
  for (const [dx, dy, r] of [[-24, -18, 17], [20, 8, 22], [-10, 30, 11], [34, -30, 9]]) {
    g.beginPath();
    g.arc(mx + dx, my + dy, r, 0, Math.PI * 2);
    g.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** A round soft light. */
export function paintGlow() {
  const [canvas, g] = canvasOf(128, 128);
  const c = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  c.addColorStop(0, 'rgba(255, 255, 255, 1)');
  c.addColorStop(0.35, 'rgba(255, 255, 255, 0.42)');
  c.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = c;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(canvas);
}

/** The side of a wooden festival chest that stands in the way. */
export function paintCrate() {
  const [canvas, g] = canvasOf(128, 128);
  g.fillStyle = '#a8602f';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#c47a3f';
  for (const y of [10, 48, 86]) g.fillRect(10, y, 108, 32);
  g.strokeStyle = '#5d2f17';
  g.lineWidth = 12;
  g.strokeRect(6, 6, 116, 116);
  g.fillStyle = '#d8394a';
  g.fillRect(52, 0, 24, 128);
  g.fillRect(0, 52, 128, 24);
  g.fillStyle = '#ffd76a';
  g.beginPath();
  g.arc(64, 64, 20, 0, Math.PI * 2);
  g.fill();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
