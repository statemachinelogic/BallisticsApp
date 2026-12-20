import { calculateTrajectory } from "./calculate.js";
import { dropToMil, dropToMoa, milToDropM } from "./units.js";

const MV_MIN_MPS = 150;
const MV_MAX_MPS = 1500;
const BC_MIN = 0.05;
const BC_MAX = 1.5;
const DROP_TOL_M = 2e-5;
const MAX_ITER = 48;

function fail(code, error, extra = {}) {
  return { ok: false, code, error, ...extra };
}

export function comeUpToDropM(comeUp, rangeM, angularUnit, zeroHeightM = 0) {
  if (angularUnit === "MIL") return milToDropM(comeUp, rangeM) + zeroHeightM;
  const rad = ((comeUp / 60) * Math.PI) / 180;
  return Math.tan(rad) * rangeM + zeroHeightM;
}

export function dropMToComeUp(dropM, rangeM, angularUnit, zeroHeightM = 0) {
  const relative = dropM - zeroHeightM;
  return angularUnit === "MIL" ? dropToMil(relative, rangeM) : dropToMoa(relative, rangeM);
}

export function formatDropInUnit(dropM, unit, rangeM, zeroHeightM = 0) {
  if (unit === "in") return `${(dropM / 0.0254).toFixed(1)} in`;
  if (unit === "cm") return `${(dropM / 0.01).toFixed(1)} cm`;
  if (unit === "MOA") return `${dropMToComeUp(dropM, rangeM, "MOA", zeroHeightM).toFixed(1)} MOA`;
  if (unit === "MIL") return `${dropMToComeUp(dropM, rangeM, "MIL", zeroHeightM).toFixed(2)} MIL`;
  return `${dropM.toFixed(4)} m`;
}

export function observedDropToMeters(observed, rangeM, zeroHeightM = 0) {
  if (!observed || !Number.isFinite(rangeM) || rangeM <= 0) {
    return fail("invalid-input", "Observed range must be greater than zero.");
  }
  const value = Number(observed.value);
  if (!Number.isFinite(value)) {
    return fail("invalid-input", "Observed drop is missing or not a usable number.");
  }
  const unit = observed.unit;
  if (unit === "m") return { ok: true, dropM: value };
  if (unit === "in") return { ok: true, dropM: value * 0.0254 };
  if (unit === "cm") return { ok: true, dropM: value * 0.01 };
  if (unit === "MOA" || unit === "MIL") {
    return { ok: true, dropM: comeUpToDropM(value, rangeM, unit, zeroHeightM) };
  }
  return fail("invalid-input", "Observed drop unit must be inches, centimetres, MOA, or MIL.");
}

function dropAtRange(input, rangeM) {
  const trial = {
    ...input,
    maxRangeM: Math.max(input.maxRangeM || 0, rangeM, input.zeroRangeM),
    extraSampleRangesM: [rangeM],
  };
  const outcome = calculateTrajectory(trial);
  if (!outcome.ok) return outcome;
  const row = outcome.result.rows.find((sample) => Math.abs(sample.rangeM - rangeM) < 1e-6);
  if (!row) return fail("integration", "The trajectory did not produce a sample at the exact observed range.");
  return { ok: true, dropM: row.dropM, row, result: outcome.result };
}

function observationHoldRangeM(input, rangeM, observedDrop) {
  const unit = observedDrop?.unit;
  if (unit !== "MOA" && unit !== "MIL") return { ok: true, rangeM };
  const sampled = dropAtRange(input, rangeM);
  if (!sampled.ok) return sampled;
  const holdRangeM = Number.isFinite(sampled.row.holdRangeM) ? sampled.row.holdRangeM : rangeM;
  return { ok: true, rangeM: holdRangeM };
}

function bisect(evaluate, lo, hi, target, increasing, formatBand) {
  const dLo = evaluate(lo);
  if (!dLo.ok) return dLo;
  const dHi = evaluate(hi);
  if (!dHi.ok) return dHi;

  const minDrop = Math.min(dLo.dropM, dHi.dropM);
  const maxDrop = Math.max(dLo.dropM, dHi.dropM);
  if (target < minDrop - 1e-6 || target > maxDrop + 1e-6) {
    const band = formatBand
      ? `${formatBand(minDrop)} to ${formatBand(maxDrop)}`
      : `${minDrop.toFixed(4)} m to ${maxDrop.toFixed(4)} m`;
    return fail(
      "unreachable",
      `Observed drop is outside the physically reachable band for this load and atmosphere (${band} at the search limits).`,
      { minDropM: minDrop, maxDropM: maxDrop },
    );
  }

  let a = lo;
  let b = hi;
  let last = dLo;
  let mid = (lo + hi) / 2;
  for (let i = 0; i < MAX_ITER; i += 1) {
    mid = (a + b) / 2;
    last = evaluate(mid);
    if (!last.ok) return last;
    if (Math.abs(last.dropM - target) <= DROP_TOL_M) {
      return { ok: true, value: mid, dropM: last.dropM, iterations: i + 1 };
    }
    const tooMuchDrop = last.dropM > target;
    if (increasing ? tooMuchDrop : !tooMuchDrop) b = mid;
    else a = mid;
  }
  return { ok: true, value: mid, dropM: last.dropM, iterations: MAX_ITER };
}

function bandFormatter(observedDrop, rangeM, zeroHeightM) {
  const unit = observedDrop?.unit;
  if (!unit) return null;
  return (dropM) => formatDropInUnit(dropM, unit, rangeM, zeroHeightM);
}

export function trueMuzzleVelocity(input, observedRangeM, observedDrop) {
  if (!Number.isFinite(observedRangeM) || observedRangeM <= 0) {
    return fail("invalid-input", "Observed range must be greater than zero.");
  }
  const zeroHeightM = Number.isFinite(input.zeroHeightM) ? input.zeroHeightM : 0;
  const hold = observationHoldRangeM(input, observedRangeM, observedDrop);
  if (!hold.ok) return hold;
  const observed = observedDropToMeters(observedDrop, hold.rangeM, zeroHeightM);
  if (!observed.ok) return observed;

  const evaluate = (mv) => dropAtRange({ ...input, muzzleVelocityMps: mv }, observedRangeM);
  const solved = bisect(
    evaluate,
    MV_MIN_MPS,
    MV_MAX_MPS,
    observed.dropM,
    false,
    bandFormatter(observedDrop, observedRangeM, zeroHeightM),
  );
  if (!solved.ok) return solved;
  return {
    ok: true,
    solveFor: "mv",
    muzzleVelocityMps: solved.value,
    observedDropM: observed.dropM,
    predictedDropM: solved.dropM,
    deltaMps: solved.value - input.muzzleVelocityMps,
    iterations: solved.iterations,
  };
}

export function trueBallisticCoefficient(input, observedRangeM, observedDrop) {
  if (!Number.isFinite(observedRangeM) || observedRangeM <= 0) {
    return fail("invalid-input", "Observed range must be greater than zero.");
  }
  const zeroHeightM = Number.isFinite(input.zeroHeightM) ? input.zeroHeightM : 0;
  const hold = observationHoldRangeM(input, observedRangeM, observedDrop);
  if (!hold.ok) return hold;
  const observed = observedDropToMeters(observedDrop, hold.rangeM, zeroHeightM);
  if (!observed.ok) return observed;

  const evaluate = (bc) => dropAtRange({ ...input, ballisticCoefficient: bc }, observedRangeM);
  const solved = bisect(
    evaluate,
    BC_MIN,
    BC_MAX,
    observed.dropM,
    false,
    bandFormatter(observedDrop, observedRangeM, zeroHeightM),
  );
  if (!solved.ok) return solved;
  return {
    ok: true,
    solveFor: "bc",
    ballisticCoefficient: solved.value,
    observedDropM: observed.dropM,
    predictedDropM: solved.dropM,
    deltaBc: solved.value - input.ballisticCoefficient,
    iterations: solved.iterations,
  };
}

export function trueLoad(input, options) {
  const rangeM = Number(options?.rangeM);
  if (options?.solveFor === "bc") return trueBallisticCoefficient(input, rangeM, options.observedDrop);
  if (options?.solveFor === "mv") return trueMuzzleVelocity(input, rangeM, options.observedDrop);
  return fail("invalid-input", "Choose whether to solve for true muzzle velocity or true BC.");
}

export function dropToAngular(dropM, rangeM, angularUnit) {
  return angularUnit === "MIL" ? dropToMil(dropM, rangeM) : dropToMoa(dropM, rangeM);
}
