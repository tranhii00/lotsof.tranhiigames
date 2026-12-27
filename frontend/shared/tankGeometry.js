// Shared maze wall geometry, swept ricochet collision, and raycast helpers
// Used identically by Cloudflare Worker physics and React Canvas 1-bounce aim guide.

import { TANK_CONFIG } from './protocol.js';

/**
 * Convert compact grid maze { cols, rows, hWalls, vWalls } into merged AABB wall rects.
 * Merging adjacent collinear wall tiles removes internal seams and speeds up collision checks.
 */
export function buildWallRects(maze) {
  if (!maze) return [];
  const { cols, rows, hWalls, vWalls } = maze;
  const cell = TANK_CONFIG.CELL;
  const hw = TANK_CONFIG.WALL_HALF;
  const rects = [];

  // Merge horizontal walls row by row
  for (let r = 0; r <= rows; r++) {
    const row = hWalls[r];
    if (!row) continue;
    let c = 0;
    while (c < cols) {
      if (!row[c]) {
        c++;
        continue;
      }
      const startC = c;
      while (c < cols && row[c]) c++;
      rects.push({
        x1: startC * cell - hw,
        y1: r * cell - hw,
        x2: c * cell + hw,
        y2: r * cell + hw,
      });
    }
  }

  // Merge vertical walls column by column
  for (let c = 0; c <= cols; c++) {
    let r = 0;
    while (r < rows) {
      if (!vWalls[r]?.[c]) {
        r++;
        continue;
      }
      const startR = r;
      while (r < rows && vWalls[r]?.[c]) r++;
      rects.push({
        x1: c * cell - hw,
        y1: startR * cell - hw,
        x2: c * cell + hw,
        y2: r * cell + hw,
      });
    }
  }

  return rects;
}

/**
 * Smooth circle-vs-AABB resolution with 3 passes to settle tight L-corners,
 * T-junction overlapping wall caps, and 3-wall dead ends with zero jitter.
 */
export function resolveCircleWallCollisions(x, y, radius, rects, width = TANK_CONFIG.WIDTH, height = TANK_CONFIG.HEIGHT) {
  let cx = x;
  let cy = y;
  const pad = TANK_CONFIG.WALL_HALF + radius;
  const rSq = radius * radius;

  for (let pass = 0; pass < 3; pass++) {
    let pushed = false;
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i];
      const closestX = cx < rect.x1 ? rect.x1 : cx > rect.x2 ? rect.x2 : cx;
      const closestY = cy < rect.y1 ? rect.y1 : cy > rect.y2 ? rect.y2 : cy;
      const dx = cx - closestX;
      const dy = cy - closestY;
      const distSq = dx * dx + dy * dy;

      if (distSq < rSq) {
        pushed = true;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const overlap = radius - dist;
          cx += (dx / dist) * overlap;
          cy += (dy / dist) * overlap;
        } else {
          // Center somehow inside rect: push out along shallowest axis
          const dl = Math.abs(cx - rect.x1);
          const dr = Math.abs(rect.x2 - cx);
          const dt = Math.abs(cy - rect.y1);
          const db = Math.abs(rect.y2 - cy);
          const m = Math.min(dl, dr, dt, db);
          if (m === dl) cx = rect.x1 - radius;
          else if (m === dr) cx = rect.x2 + radius;
          else if (m === dt) cy = rect.y1 - radius;
          else cy = rect.y2 + radius;
        }
      }
    }
    if (!pushed) break;
  }

  cx = Math.max(pad, Math.min(width - pad, cx));
  cy = Math.max(pad, Math.min(height - pad, cy));
  return { x: cx, y: cy };
}

/**
 * Finds a safe perpendicular nudge ({ side: -1|1, targetCoord }) when a tank moves
 * predominantly straight into the exposed end-cap of a wall beside an open doorway.
 * Uses ray checks so closed L-corners, outer borders, and dead-ends NEVER trigger false nudges.
 */
function findCornerAssist(x, y, dirX, dirY, radius, rects, width, height) {
  const reach = TANK_CONFIG.CORNER_ASSIST_REACH ?? 11;
  const pad = TANK_CONFIG.WALL_HALF + radius;
  const clearanceR = Math.max(2, radius - 0.8);
  const forwardProbe = TANK_CONFIG.WALL_HALF * 2 + 4;
  let best = null;

  if (dirY !== 0) {
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      // Must be pressing against the front face of this wall
      const touchingFace =
        dirY > 0
          ? y < r.y1 && r.y1 - y <= radius + 2.5
          : y > r.y2 && y - r.y2 <= radius + 2.5;
      if (!touchingFace) continue;
      if (x < r.x1 - radius - 0.5 || x > r.x2 + radius + 0.5) continue;

      const candidates = [];
      if (x <= r.x1 + reach) {
        const targetX = r.x1 - radius - 0.6;
        if (targetX >= pad - 0.2 && targetX < x - 0.2) {
          candidates.push({ side: -1, targetCoord: targetX, dist: x - targetX });
        }
      }
      if (x >= r.x2 - reach) {
        const targetX = r.x2 + radius + 0.6;
        if (targetX <= width - pad + 0.2 && targetX > x + 0.2) {
          candidates.push({ side: 1, targetCoord: targetX, dist: targetX - x });
        }
      }

      for (const c of candidates) {
        if (best && c.dist >= best.dist) continue;
        // Probe sideways just outside r's face so r's own rounded corner never self-blocks while curving past
        const safeY = dirY > 0 ? Math.min(y, r.y1 - radius - 0.15) : Math.max(y, r.y2 + radius + 0.15);
        const sideBlocked = castRayAgainstWalls(x, safeY, c.side, 0, c.dist, rects, clearanceR);
        if (sideBlocked) continue;
        const aheadBlocked = castRayAgainstWalls(c.targetCoord, safeY, 0, dirY, forwardProbe, rects, clearanceR);
        if (aheadBlocked) continue;
        best = c;
      }
    }
  } else if (dirX !== 0) {
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      const touchingFace =
        dirX > 0
          ? x < r.x1 && r.x1 - x <= radius + 2.5
          : x > r.x2 && x - r.x2 <= radius + 2.5;
      if (!touchingFace) continue;
      if (y < r.y1 - radius - 0.5 || y > r.y2 + radius + 0.5) continue;

      const candidates = [];
      if (y <= r.y1 + reach) {
        const targetY = r.y1 - radius - 0.6;
        if (targetY >= pad - 0.2 && targetY < y - 0.2) {
          candidates.push({ side: -1, targetCoord: targetY, dist: y - targetY });
        }
      }
      if (y >= r.y2 - reach) {
        const targetY = r.y2 + radius + 0.6;
        if (targetY <= height - pad + 0.2 && targetY > y + 0.2) {
          candidates.push({ side: 1, targetCoord: targetY, dist: targetY - y });
        }
      }

      for (const c of candidates) {
        if (best && c.dist >= best.dist) continue;
        const safeX = dirX > 0 ? Math.min(x, r.x1 - radius - 0.15) : Math.max(x, r.x2 + radius + 0.15);
        const sideBlocked = castRayAgainstWalls(safeX, y, 0, c.side, c.dist, rects, clearanceR);
        if (sideBlocked) continue;
        const aheadBlocked = castRayAgainstWalls(safeX, c.targetCoord, dirX, 0, forwardProbe, rects, clearanceR);
        if (aheadBlocked) continue;
        best = c;
      }
    }
  }

  return best;
}

/**
 * Exact closed-form exponential velocity integration + 3-pass wall collision + corner assist.
 * Timestep-independent across 30Hz (server) and 60/120/144Hz (client prediction).
 */
export function moveTankStep(
  state,
  rawMx,
  rawMy,
  maxSpeed,
  dtSec,
  rects,
  width = TANK_CONFIG.WIDTH,
  height = TANK_CONFIG.HEIGHT
) {
  const dt = Math.max(0, dtSec);
  const prevX = state.x;
  const prevY = state.y;
  const v0x = state.vx || 0;
  const v0y = state.vy || 0;

  if (dt <= 1e-6) {
    return { x: prevX, y: prevY, vx: v0x, vy: v0y, movedX: 0, movedY: 0, cornerAssisted: false };
  }

  const rawLen = Math.hypot(rawMx || 0, rawMy || 0);
  const hasInput = rawLen > 0.01;
  let nx = 0;
  let ny = 0;
  if (hasInput) {
    const scale = rawLen > 1 ? 1 / rawLen : 1;
    nx = rawMx * scale;
    ny = rawMy * scale;
  }

  const tvx = nx * maxSpeed;
  const tvy = ny * maxSpeed;
  const rate = hasInput ? (TANK_CONFIG.TANK_ACCEL_RATE ?? 26) : (TANK_CONFIG.TANK_DECEL_RATE ?? 32);
  const decay = Math.exp(-rate * dt);
  const blend = 1 - decay;
  const intFactor = blend / rate;

  // Closed-form integral of v(t) = vT + (v0 - vT) * exp(-rate * t)
  const stepX = tvx * dt + (v0x - tvx) * intFactor;
  const stepY = tvy * dt + (v0y - tvy) * intFactor;
  let vx = tvx + (v0x - tvx) * decay;
  let vy = tvy + (v0y - tvy) * decay;

  if (!hasInput && vx * vx + vy * vy < 4) {
    vx = 0;
    vy = 0;
  }

  const R = TANK_CONFIG.TANK_RADIUS;
  let next = resolveCircleWallCollisions(prevX + stepX, prevY + stepY, R, rects, width, height);
  let cornerAssisted = false;

  // Auto-funnel smoothly around exposed doorway corners on cardinal movement (timestep-independent!)
  if (hasInput && rects && rects.length > 0) {
    const mag = Math.min(1, rawLen);
    const assistRatio = TANK_CONFIG.CORNER_ASSIST_RATIO ?? 0.92;
    const assistBudget = maxSpeed * assistRatio * mag * dt;

    if (Math.abs(ny) >= 0.82 && Math.abs(nx) <= 0.58 && Math.abs(stepY) > 1e-5) {
      const progressY = Math.abs(next.y - prevY);
      if (progressY < Math.abs(stepY) * 0.72) {
        const assist = findCornerAssist(prevX, next.y, 0, Math.sign(ny), R, rects, width, height);
        if (assist) {
          const slide = Math.min(assist.dist, assistBudget);
          const candidateX = prevX + assist.side * slide;
          const remainFrac = assistBudget > 1e-6 ? Math.max(0, 1 - slide / assistBudget) : 0;
          const nudged = resolveCircleWallCollisions(
            candidateX,
            next.y + stepY * remainFrac,
            R,
            rects,
            width,
            height
          );
          if (Math.abs(nudged.x - prevX) >= Math.abs(next.x - prevX) - 1e-4) {
            next = nudged;
            cornerAssisted = true;
          }
        }
      }
    } else if (Math.abs(nx) >= 0.82 && Math.abs(ny) <= 0.58 && Math.abs(stepX) > 1e-5) {
      const progressX = Math.abs(next.x - prevX);
      if (progressX < Math.abs(stepX) * 0.72) {
        const assist = findCornerAssist(next.x, prevY, Math.sign(nx), 0, R, rects, width, height);
        if (assist) {
          const slide = Math.min(assist.dist, assistBudget);
          const candidateY = prevY + assist.side * slide;
          const remainFrac = assistBudget > 1e-6 ? Math.max(0, 1 - slide / assistBudget) : 0;
          const nudged = resolveCircleWallCollisions(
            next.x + stepX * remainFrac,
            candidateY,
            R,
            rects,
            width,
            height
          );
          if (Math.abs(nudged.y - prevY) >= Math.abs(next.y - prevY) - 1e-4) {
            next = nudged;
            cornerAssisted = true;
          }
        }
      }
    }
  }

  const movedX = next.x - prevX;
  const movedY = next.y - prevY;

  // Cancel velocity ONLY when stopped flat against a wall face (preserve momentum while curving around rounded corners)
  if (!cornerAssisted) {
    const movedDist = Math.hypot(movedX, movedY);
    const intendedDist = Math.hypot(stepX, stepY);
    const freelyGliding = intendedDist > 1e-6 && movedDist >= intendedDist * 0.6;
    if (Math.abs(stepX) > 1e-5 && Math.abs(movedX) < Math.abs(stepX) * (freelyGliding ? 0.02 : 0.45)) {
      vx = 0;
    }
    if (Math.abs(stepY) > 1e-5 && Math.abs(movedY) < Math.abs(stepY) * (freelyGliding ? 0.02 : 0.45)) {
      vy = 0;
    }
  } else {
    // Keep perpendicular velocity clean after rounding a corner so tank enters the lane straight
    if (Math.abs(ny) >= 0.82) vx = tvx;
    else vy = tvy;
  }

  return { x: next.x, y: next.y, vx, vy, movedX, movedY, cornerAssisted };
}

/**
 * Ray vs AABB slab intersection.
 * Returns { t, nx, ny } for the earliest hit in [0, maxT], or null.
 */
export function intersectRayRect(ox, oy, dx, dy, maxT, x1, y1, x2, y2) {
  let tMin = 0;
  let tMax = maxT;
  let nx = 0;
  let ny = 0;

  if (Math.abs(dx) < 1e-9) {
    if (ox < x1 || ox > x2) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (x1 - ox) * invD;
    let t2 = (x2 - ox) * invD;
    let hitNx = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      hitNx = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nx = hitNx;
      ny = 0;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-9) {
    if (oy < y1 || oy > y2) return null;
  } else {
    const invD = 1 / dy;
    let t1 = (y1 - oy) * invD;
    let t2 = (y2 - oy) * invD;
    let hitNy = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      hitNy = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nx = 0;
      ny = hitNy;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  if (tMin < 0 || tMin > maxT) return null;
  return { t: tMin, nx, ny };
}

/**
 * Find earliest hit along ray (ox, oy) + t * (dx, dy) for t in [0, maxT]
 * against all wall rects inflated by `inflate`.
 */
export function castRayAgainstWalls(ox, oy, dx, dy, maxT, rects, inflate = 0) {
  let best = null;
  let bestT = maxT;

  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const hit = intersectRayRect(
      ox,
      oy,
      dx,
      dy,
      bestT,
      r.x1 - inflate,
      r.y1 - inflate,
      r.x2 + inflate,
      r.y2 + inflate
    );
    if (hit && hit.t <= bestT) {
      bestT = hit.t;
      best = hit;
    }
  }
  return best;
}

/**
 * Minimum squared distance from point (px, py) to segment (ax, ay) -> (bx, by).
 */
export function distToSegmentSq(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-9) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  let t = ((px - ax) * abx + (py - ay) * aby) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

/**
 * Own shots only count after a bounce and while they fly towards the tank. A shot that slides away along
 * the wall next to the tank is harmless; one that comes straight back is a hit, however close the wall is.
 */
export function fliesTowards(seg, x, y) {
  return (x - seg.x1) * (seg.x2 - seg.x1) + (y - seg.y1) * (seg.y2 - seg.y1) > 0;
}

/** True when a shell fired from here soon returns and hits the tank that fired it (used by the aim guide). */
export function shotComesBack(x, y, angle, rects) {
  const path = traceBounceRay(x, y, angle, rects, {
    maxBounces: TANK_CONFIG.MAX_BOUNCES,
    maxTotalDist: 320,
    inflate: TANK_CONFIG.BULLET_RADIUS,
  });
  const reach = (TANK_CONFIG.TANK_RADIUS + TANK_CONFIG.BULLET_RADIUS) ** 2;
  for (let i = 1; i < path.length - 1; i++) {
    const seg = { x1: path[i].x, y1: path[i].y, x2: path[i + 1].x, y2: path[i + 1].y };
    if (fliesTowards(seg, x, y) && distToSegmentSq(x, y, seg.x1, seg.y1, seg.x2, seg.y2) <= reach) return true;
  }
  return false;
}

/**
 * Trace a multi-bounce ray (used for Client 1-bounce aim guide AND Server Laser power-up).
 * `inflate` is the radius of whatever flies along the ray, so the guide bends where a shell really bounces.
 * Returns array of polyline vertices [{ x, y }, ...].
 */
export function traceBounceRay(startX, startY, angle, rects, { maxBounces = 1, maxTotalDist = 500, postBounceCap = null, inflate = 0 } = {}) {
  const points = [{ x: startX, y: startY }];
  let ox = startX;
  let oy = startY;
  let dx = Math.cos(angle);
  let dy = Math.sin(angle);
  let remaining = maxTotalDist;

  for (let bounce = 0; bounce <= maxBounces && remaining > 1; bounce++) {
    const segMax = bounce > 0 && postBounceCap !== null ? Math.min(remaining, postBounceCap) : remaining;
    const hit = castRayAgainstWalls(ox, oy, dx, dy, segMax, rects, inflate);

    if (!hit) {
      points.push({ x: ox + dx * segMax, y: oy + dy * segMax });
      break;
    }

    const travel = Math.max(0, hit.t - 0.5);
    const hx = ox + dx * travel;
    const hy = oy + dy * travel;
    points.push({ x: hx, y: hy });

    remaining -= hit.t;
    if (bounce === maxBounces || remaining <= 1) break;

    // Reflect ray direction
    if (hit.nx !== 0) dx = -dx;
    if (hit.ny !== 0) dy = -dy;
    ox = hx + dx * 0.6;
    oy = hy + dy * 0.6;
  }

  return points;
}

/**
 * Swept motion of a ricochet bullet over `dt` seconds.
 * Eliminates wall tunneling completely at 20Hz.
 * Returns { segments: [{x1,y1,x2,y2}], bounced: boolean, expired: boolean }.
 */
export function advanceBulletSwept(bullet, dt, rects, maxBounces = TANK_CONFIG.MAX_BOUNCES) {
  const speed = Math.hypot(bullet.vx, bullet.vy);
  if (speed < 1e-6) return { segments: [], bounced: false, expired: false };

  let rem = speed * dt;
  let dx = bullet.vx / speed;
  let dy = bullet.vy / speed;
  let bounced = false;
  let expired = false;
  const segments = [];

  for (let iter = 0; iter < 5 && rem > 1e-3; iter++) {
    const hit = castRayAgainstWalls(bullet.x, bullet.y, dx, dy, rem, rects, bullet.r);
    if (!hit) {
      const nx = bullet.x + dx * rem;
      const ny = bullet.y + dy * rem;
      segments.push({ x1: bullet.x, y1: bullet.y, x2: nx, y2: ny });
      bullet.x = nx;
      bullet.y = ny;
      rem = 0;
      break;
    }

    const travel = Math.max(0, hit.t - 0.15);
    const ix = bullet.x + dx * travel;
    const iy = bullet.y + dy * travel;
    segments.push({ x1: bullet.x, y1: bullet.y, x2: ix, y2: iy });
    bullet.x = ix;
    bullet.y = iy;

    bullet.bounces += 1;
    bounced = true;
    if (bullet.bounces > maxBounces) {
      expired = true;
      break;
    }

    if (hit.nx !== 0) {
      bullet.vx = -bullet.vx;
      dx = -dx;
    }
    if (hit.ny !== 0) {
      bullet.vy = -bullet.vy;
      dy = -dy;
    }
    // Small normal push to avoid re-hitting same face on next sub-iter
    bullet.x += hit.nx * 0.35;
    bullet.y += hit.ny * 0.35;
    rem = Math.max(0, rem - hit.t);
  }

  // Hard boundary safety clamp
  const minX = TANK_CONFIG.WALL_HALF + bullet.r;
  const maxX = TANK_CONFIG.WIDTH - minX;
  const minY = TANK_CONFIG.WALL_HALF + bullet.r;
  const maxY = TANK_CONFIG.HEIGHT - minY;
  if (bullet.x < minX || bullet.x > maxX || bullet.y < minY || bullet.y > maxY) {
    bullet.x = Math.max(minX, Math.min(maxX, bullet.x));
    bullet.y = Math.max(minY, Math.min(maxY, bullet.y));
  }

  return { segments, bounced, expired };
}
