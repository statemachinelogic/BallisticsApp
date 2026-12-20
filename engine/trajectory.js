import {
  GRAVITY_MPS2,
  INTEGRATION_STEP_S,
  ZERO_ANGLE_MAX_RAD,
  ZERO_ANGLE_MIN_RAD,
  ZERO_SOLVE_DROP_TOL_M,
} from "./constants.js";
import { atmosphereAtHeight } from "./atmosphere.js";
import { interpolateCd } from "./drag-tables.js";
import { coriolisAcceleration } from "./elr.js";

function hypot3(x, y, z) {
  return Math.sqrt(x * x + y * y + z * z);
}

export function windVector(speedMps, directionDeg) {
  const rad = (directionDeg * Math.PI) / 180;
  // 0° is headwind: air moves toward the shooter, opposite +x.
  // 90° is wind from the right: air moves toward -z if +z is right.
  return {
    wx: -speedMps * Math.cos(rad),
    wy: 0,
    wz: -speedMps * Math.sin(rad),
  };
}

function localAir(ctx, heightM) {
  if (!ctx.varyAtmosphereWithHeight) {
    return {
      ok: true,
      densityKgM3: ctx.densityKgM3,
      speedOfSoundMps: ctx.speedOfSoundMps,
    };
  }
  return atmosphereAtHeight(ctx.atmosphere, heightM);
}

function derivatives(state, ctx) {
  const air = localAir(ctx, state.y);
  if (!air.ok) return air;
  const vrx = state.vx - ctx.wind.wx;
  const vry = state.vy - ctx.wind.wy;
  const vrz = state.vz - ctx.wind.wz;
  const speed = hypot3(vrx, vry, vrz);
  const mach = speed / air.speedOfSoundMps;
  const lookup = interpolateCd(ctx.tableRows, mach);
  if (!lookup.ok) {
    return { ok: false, error: lookup.error };
  }
  const cd = ctx.formFactor * lookup.cd;
  const drag = (0.5 * air.densityKgM3 * speed * cd * ctx.areaM2) / ctx.massKg;
  let dvx = -drag * vrx;
  let dvy = -drag * vry - GRAVITY_MPS2;
  let dvz = -drag * vrz;
  if (ctx.coriolis?.enabled) {
    const acc = coriolisAcceleration(state, ctx.coriolis.latitudeDeg, ctx.coriolis.azimuthDeg);
    dvx += acc.ax;
    dvy += acc.ay;
    dvz += acc.az;
  }
  return {
    ok: true,
    dx: state.vx,
    dy: state.vy,
    dz: state.vz,
    dvx,
    dvy,
    dvz,
    mach,
  };
}

function addScaled(state, deriv, scale) {
  return {
    x: state.x + deriv.dx * scale,
    y: state.y + deriv.dy * scale,
    z: state.z + deriv.dz * scale,
    vx: state.vx + deriv.dvx * scale,
    vy: state.vy + deriv.dvy * scale,
    vz: state.vz + deriv.dvz * scale,
  };
}

function rk4Step(state, ctx, dt) {
  const k1 = derivatives(state, ctx);
  if (!k1.ok) return k1;
  const k2 = derivatives(addScaled(state, k1, dt / 2), ctx);
  if (!k2.ok) return k2;
  const k3 = derivatives(addScaled(state, k2, dt / 2), ctx);
  if (!k3.ok) return k3;
  const k4 = derivatives(addScaled(state, k3, dt), ctx);
  if (!k4.ok) return k4;
  return {
    ok: true,
    state: {
      x: state.x + (dt / 6) * (k1.dx + 2 * k2.dx + 2 * k3.dx + k4.dx),
      y: state.y + (dt / 6) * (k1.dy + 2 * k2.dy + 2 * k3.dy + k4.dy),
      z: state.z + (dt / 6) * (k1.dz + 2 * k2.dz + 2 * k3.dz + k4.dz),
      vx: state.vx + (dt / 6) * (k1.dvx + 2 * k2.dvx + 2 * k3.dvx + k4.dvx),
      vy: state.vy + (dt / 6) * (k1.dvy + 2 * k2.dvy + 2 * k3.dvy + k4.dvy),
      vz: state.vz + (dt / 6) * (k1.dvz + 2 * k2.dvz + 2 * k3.dvz + k4.dvz),
    },
  };
}

function losBasis(angleRad) {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return {
    ux: c,
    uy: s,
    nx: -s,
    ny: c,
  };
}

export function lineOfSightRangeM(state, shootingAngleRad, sightHeightM) {
  const c = Math.cos(shootingAngleRad);
  const s = Math.sin(shootingAngleRad);
  return state.x * c + (state.y - sightHeightM) * s;
}

export function angularHoldRangeM(sample, ctx) {
  if (ctx.distanceBasis === "horizontal") {
    return lineOfSightRangeM(sample, ctx.shootingAngleRad, ctx.sightHeightM);
  }
  return sample.rangeM;
}

export function sampleAtRange(state, ctx, rangeM) {
  const basis = losBasis(ctx.shootingAngleRad);
  let along;
  if (ctx.distanceBasis === "horizontal") {
    along = state.x;
  } else {
    along = state.x * basis.ux + (state.y - ctx.sightHeightM) * basis.uy;
  }
  const heightAboveLos =
    state.x * basis.nx + (state.y - ctx.sightHeightM) * basis.ny;
  return {
    alongM: along,
    dropM: -heightAboveLos,
    lateralM: state.z,
    rangeM,
    losRangeM: state.x * basis.ux + (state.y - ctx.sightHeightM) * basis.uy,
  };
}

function interpolateState(a, b, tA, tB, target) {
  const span = tB - tA;
  const u = span === 0 ? 0 : (target - tA) / span;
  return {
    t: a.t + u * (b.t - a.t),
    x: a.x + u * (b.x - a.x),
    y: a.y + u * (b.y - a.y),
    z: a.z + u * (b.z - a.z),
    vx: a.vx + u * (b.vx - a.vx),
    vy: a.vy + u * (b.vy - a.vy),
    vz: a.vz + u * (b.vz - a.vz),
  };
}

export function integratePath(ctx, launchAngleRad, maxSampleM, sampleRanges) {
  const speed = ctx.muzzleVelocityMps;
  let state = {
    t: 0,
    x: 0,
    y: 0,
    z: 0,
    vx: speed * Math.cos(launchAngleRad),
    vy: speed * Math.sin(launchAngleRad),
    vz: 0,
  };

  const wanted = [...sampleRanges].sort((a, b) => a - b);
  const samples = [];
  let nextIndex = 0;
  let prev = { ...state };
  let prevAlong = sampleAtRange(state, ctx, 0).alongM;
  const maxTime = 30;
  const dt = INTEGRATION_STEP_S;

  while (nextIndex < wanted.length) {
    if (state.t > maxTime) {
      return { ok: false, error: "Integration failed: maximum flight time exceeded before the requested range." };
    }
    const stepped = rk4Step(state, ctx, dt);
    if (!stepped.ok) {
      return { ok: false, error: `Integration failed: ${stepped.error}` };
    }
    const next = { ...stepped.state, t: state.t + dt };
    const along = sampleAtRange(next, ctx, 0).alongM;
    if (along < prevAlong - 1e-9) {
      return { ok: false, error: "Integration failed: downrange progress stopped." };
    }

    while (nextIndex < wanted.length && wanted[nextIndex] <= along + 1e-12) {
      const target = wanted[nextIndex];
      const hit = interpolateState(prev, next, prevAlong, along, target);
      const geom = sampleAtRange(hit, ctx, target);
      const vel = hypot3(hit.vx, hit.vy, hit.vz);
      const air = localAir(ctx, hit.y);
      samples.push({
        rangeM: target,
        dropM: geom.dropM,
        lateralM: geom.lateralM,
        velocityMps: vel,
        timeS: hit.t,
        x: hit.x,
        y: hit.y,
        z: hit.z,
        losRangeM: geom.losRangeM,
        mach: air.ok ? vel / air.speedOfSoundMps : vel / ctx.speedOfSoundMps,
      });
      nextIndex += 1;
    }

    prev = next;
    prevAlong = along;
    state = next;
    if (along > maxSampleM + 50) break;
  }

  if (nextIndex < wanted.length) {
    return { ok: false, error: "Integration failed: the path did not reach the requested range." };
  }
  return { ok: true, samples };
}

export function solveZero(ctx, zeroRangeM) {
  // Industry-standard convention: solve the bore elevation on a level line of sight.
  // The inclined shot then rotates that zeroed bore by the shooting angle.
  // Keep Coriolis in the zero solve when it is enabled so the confirmed zero and
  // the trajectory table's zero row use the same physics.
  const levelCtx = { ...ctx, shootingAngleRad: 0 };
  let lo = ZERO_ANGLE_MIN_RAD;
  let hi = ZERO_ANGLE_MAX_RAD;
  const dropAt = (angle) => {
    const run = integratePath(levelCtx, angle, zeroRangeM, [zeroRangeM]);
    if (!run.ok) return run;
    const sample = run.samples[0];
    return { ok: true, dropM: sample.dropM - ctx.zeroHeightM, sample };
  };

  const dLo = dropAt(lo);
  if (!dLo.ok) return dLo;
  const dHi = dropAt(hi);
  if (!dHi.ok) return dHi;
  if (dLo.dropM === 0) {
    return { ok: true, launchAngleRad: lo, dropM: dLo.sample.dropM };
  }
  if (dHi.dropM === 0) {
    return { ok: true, launchAngleRad: hi, dropM: dHi.sample.dropM };
  }
  if (dLo.dropM * dHi.dropM > 0) {
    return { ok: false, error: "Zero solve failed: no launch angle in the search band crosses the line of sight at the zero range." };
  }

  let mid = 0;
  let last = dLo;
  for (let i = 0; i < 60; i += 1) {
    mid = (lo + hi) / 2;
    last = dropAt(mid);
    if (!last.ok) return last;
    if (Math.abs(last.dropM) <= ZERO_SOLVE_DROP_TOL_M) {
      return { ok: true, launchAngleRad: mid, dropM: last.sample.dropM };
    }
    if (last.dropM > 0) lo = mid;
    else hi = mid;
  }
  if (Math.abs(last.dropM) > 1e-4) {
    return { ok: false, error: "Zero solve failed: drop at the zero range did not converge." };
  }
  return { ok: true, launchAngleRad: mid, dropM: last.sample.dropM };
}
