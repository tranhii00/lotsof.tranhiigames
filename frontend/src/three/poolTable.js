// Builds the billiard table from the same numbers the physics uses, so balls touch what the eye sees.
// Coordinates: x along the table, y across, z up (the scene tilts the whole group).
import {
  BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Path,
  PlaneGeometry,
  RingGeometry,
  Shape,
} from 'three';
import { clothTexture, floorTexture, railColor, woodTexture } from './poolArt.js';

const CUSHION = 0.05; // From the nose back to the wood
const FACING_DEPTH = 0.032;
const FACING_REACH = 0.041;
const SIDE_REACH = -0.0087;

export const RAIL_W = { pool: 0.134, carom: 0.14 };
const NOSE_H = { pool: 0.0363, carom: 0.037 };
export const railTop = (table) => NOSE_H[table.id] + 0.011;

/** Edge of the wood next to the cloth: a rectangle with round bites where the pockets are. */
function innerOutline(table) {
  const ex = table.halfL + CUSHION;
  const ey = table.halfW + CUSHION;
  if (table.pockets.length === 0) return { points: [[ex, -ey], [ex, ey], [-ex, ey], [-ex, -ey]], arcs: [] };
  const corner = table.pockets.find((p) => p.corner && p.x > 0 && p.y > 0);
  const side = table.pockets.find((p) => !p.corner && p.y > 0);
  const a1 = Math.atan2(-Math.sqrt(corner.r ** 2 - (ex - corner.x) ** 2), ex - corner.x);
  const a2 = Math.atan2(ey - corner.y, -Math.sqrt(corner.r ** 2 - (ey - corner.y) ** 2));
  const s1 = Math.asin((ey - side.y) / side.r);
  const arcs = [
    [corner.x, corner.y, corner.r, a1, a2],
    [0, side.y, side.r, s1, Math.PI - s1],
    [-corner.x, corner.y, corner.r, Math.PI - a2, Math.PI - a1],
    [-corner.x, -corner.y, corner.r, Math.PI + a1, Math.PI + a2],
    [0, -side.y, side.r, Math.PI + s1, 2 * Math.PI - s1],
    [corner.x, -corner.y, corner.r, -a2, -a1],
  ];
  const points = [];
  for (const [x, y, r, from, to] of arcs) {
    for (let i = 0; i <= 20; i++) {
      const a = from + ((to - from) * i) / 20;
      points.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
    }
  }
  return { points, arcs };
}

function roundedRect(hx, hy, r) {
  const s = new Shape();
  s.moveTo(-hx + r, -hy);
  s.lineTo(hx - r, -hy);
  s.absarc(hx - r, -hy + r, r, -Math.PI / 2, 0);
  s.lineTo(hx, hy - r);
  s.absarc(hx - r, hy - r, r, 0, Math.PI / 2);
  s.lineTo(-hx + r, hy);
  s.absarc(-hx + r, hy - r, r, Math.PI / 2, Math.PI);
  s.lineTo(-hx, -hy + r);
  s.absarc(-hx + r, -hy + r, r, Math.PI, Math.PI * 1.5);
  return s;
}

/**
 * One cushion. `map(u, v)` turns "along the nose, away from the cloth" into table coordinates;
 * `left(v)` and `right(v)` tell where the ends are at depth v.
 */
function cushionTriangles(out, shades, noseH, map, left, right) {
  const top = noseH + 0.008;
  const rows = [
    [0.018, 0, 0.25], [0.004, noseH - 0.009, 0.45], [0, noseH - 0.002, 0.8], [0.0015, noseH + 0.003, 1.15], [0.009, top, 1.1],
    [FACING_DEPTH, top, 0.92], [CUSHION + 0.002, top, 0.6],
  ];
  const at = (u, v, z) => [...map(u, v), z];
  const quad = (a, b, c, d, low, high) => {
    out.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (const k of [low, low, high, low, high, high]) shades.push(k, k, k);
  };
  for (let i = 0; i + 1 < rows.length; i++) {
    const [v0, z0, c0] = rows[i];
    const [v1, z1, c1] = rows[i + 1];
    quad(at(left(v0), v0, z0), at(right(v0), v0, z0), at(right(v1), v1, z1), at(left(v1), v1, z1), c0, c1);
    // End faces down to the cloth
    for (const end of [left, right]) quad(at(end(v0), v0, 0), at(end(v0), v0, z0), at(end(v1), v1, z1), at(end(v1), v1, 0), 0.5, 0.6);
  }
}

function cushionGeometry(table) {
  const { halfL, halfW, cornerCut: c, sideCut: s } = table;
  const noseH = NOSE_H[table.id];
  const out = [];
  const shades = [];
  const corner = (v) => Math.min(1, v / FACING_DEPTH) * FACING_REACH;
  const side = (v) => Math.min(1, v / FACING_DEPTH) * SIDE_REACH;
  for (const k of [-1, 1]) {
    const long = (u, v) => [u, k * (halfW + v)];
    const short = (u, v) => [k * (halfL + v), u];
    if (table.pockets.length === 0) {
      cushionTriangles(out, shades, noseH, long, (v) => -halfL - v, (v) => halfL + v);
      cushionTriangles(out, shades, noseH, short, (v) => -halfW - v, (v) => halfW + v);
      continue;
    }
    cushionTriangles(out, shades, noseH, long, (v) => s + side(v), (v) => halfL - c + corner(v));
    cushionTriangles(out, shades, noseH, long, (v) => -halfL + c - corner(v), (v) => -s - side(v));
    cushionTriangles(out, shades, noseH, short, (v) => -halfW + c - corner(v), (v) => halfW - c + corner(v));
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(out, 3));
  geo.setAttribute('color', new Float32BufferAttribute(shades, 3));
  geo.computeVertexNormals();
  return geo;
}

export function buildTable(table, track) {
  const group = new Group();
  const rail = RAIL_W[table.id];
  const top = railTop(table);
  const hx = table.halfL + rail;
  const hy = table.halfW + rail;
  const { points, arcs } = innerOutline(table);
  const add = (geo, mat, { cast = false, receive = true } = {}) => {
    const mesh = new Mesh(track(geo), mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    group.add(mesh);
    return mesh;
  };

  // Cloth, reaching under the cushions
  const cw = table.halfL + CUSHION + 0.03;
  const ch = table.halfW + CUSHION + 0.03;
  add(new PlaneGeometry(cw * 2, ch * 2), track(new MeshStandardMaterial({
    map: track(clothTexture(table, cw, ch)), roughness: 1, envMapIntensity: 0.25,
  })));

  add(cushionGeometry(table), track(new MeshStandardMaterial({
    color: railColor(table), vertexColors: true, roughness: 0.95, side: DoubleSide, envMapIntensity: 0.3,
  })), { cast: true, receive: false }); // The wood behind would throw a slanted shadow on it

  // Wooden frame
  const shape = roundedRect(hx, hy, table.pockets.length > 0 ? 0.085 : 0.03);
  const hole = new Path();
  points.forEach(([x, y], i) => (i === 0 ? hole.moveTo(x, y) : hole.lineTo(x, y)));
  hole.closePath();
  shape.holes.push(hole);
  const bevel = 0.007;
  const deep = 0.13;
  const frame = new ExtrudeGeometry(shape, {
    depth: deep + top - bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 18,
  });
  frame.translate(0, 0, -deep);
  const wood = track(woodTexture(table));
  wood.repeat.set(0.62, 2.4); // UVs of an extruded shape are metres
  add(frame, track(new MeshStandardMaterial({ map: wood, roughness: 0.45, envMapIntensity: 0.4 })), { cast: true });

  // Pockets
  const metal = track(new MeshStandardMaterial({ color: '#c7a25a', roughness: 0.3, metalness: 0.85, side: DoubleSide }));
  const leather = track(new MeshStandardMaterial({ color: '#17120f', roughness: 0.85, side: DoubleSide, envMapIntensity: 0.4 }));
  const black = track(new MeshBasicMaterial({ color: '#040405' }));
  for (const [x, y, r, from, to] of arcs) {
    const pit = add(new CircleGeometry(r, 36), black, { receive: false });
    pit.position.set(x, y, 0.0007);
    const wall = new CylinderGeometry(r - 0.0015, r - 0.0015, top, 28, 1, true, from + Math.PI / 2, to - from);
    wall.rotateX(Math.PI / 2);
    add(wall, leather).position.set(x, y, top / 2);
    add(new RingGeometry(r - 0.004, r + 0.011, 32, 1, from, to - from), metal, { receive: false }).position.set(x, y, top + 0.0012);
  }

  // Diamonds
  const spots = [];
  const mid = CUSHION + (rail - CUSHION) * 0.55;
  const skip = table.pockets.length > 0;
  for (let i = -4; i <= 4; i++) {
    if (skip && (i === 0 || Math.abs(i) === 4)) continue;
    for (const k of [-1, 1]) spots.push([(i * table.halfL) / 4, k * (table.halfW + mid)]);
  }
  for (let i = -2; i <= 2; i++) {
    if (skip && Math.abs(i) === 2) continue;
    for (const k of [-1, 1]) spots.push([k * (table.halfL + mid), (i * table.halfW) / 2]);
  }
  const marks = new InstancedMesh(
    track(new CircleGeometry(0.0095, 4)),
    track(new MeshStandardMaterial({ color: '#f6ecd2', roughness: 0.25 })),
    spots.length
  );
  const dummy = new Object3D();
  spots.forEach(([x, y], i) => {
    dummy.position.set(x, y, top + 0.0008);
    dummy.updateMatrix();
    marks.setMatrixAt(i, dummy.matrix);
  });
  group.add(marks);
  track(marks);

  // Shadow on the floor
  const floor = new Mesh(
    track(new PlaneGeometry(hx * 3.1, hy * 3.3)),
    track(new MeshBasicMaterial({ map: track(floorTexture()), transparent: true, depthWrite: false }))
  );
  floor.position.z = -deep - 0.25;
  group.add(floor);
  group.userData.floor = floor;
  return group;
}
