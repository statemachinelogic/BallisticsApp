import {
  ASM_TO_ICAO_BC,
  BC_REFERENCE_NOTE,
  ENERGY_STATEMENT,
  ENGINE_MAX_RANGE_M,
  ENGINE_VERSION,
  ESTIMATE_STATEMENT,
  HEADWIND_STATEMENT,
  INTEGRATION_METHOD,
  INTEGRATION_STEP_FIXED,
  INTEGRATION_STEP_S,
  MODEL_NAME,
  TABLE_ROW_CAP,
  MAX_SHOOTING_ANGLE_DEG,
} from "./constants.js";
import { resolveAtmosphere } from "./atmosphere.js";
import { tableForModel } from "./drag-tables.js";
import { litzSpinDriftM, omissionStatementFor, resolveElrOptions } from "./elr.js";
import { angularHoldRangeM, integratePath, solveZero, windVector } from "./trajectory.js";
import {
  dropToMil,
  dropToMoa,
  fromMeters,
  sectionalDensityLbPerIn2,
} from "./units.js";

function fail(code, error) {
  return { ok: false, code, error };
}

function requireFinite(value, name) {
  if (!Number.isFinite(value)) return `${name} is missing or not a usable number.`;
  return null;
}

export function normalizeBcReference(value) {
  if (value == null || value === "" || value === "icao" || value === "ICAO") return "icao";
  if (value === "asm" || value === "metro" || value === "ASM" || value === "ASM / Metro") return "asm";
  return null;
}

export function effectiveBallisticCoefficient(ballisticCoefficient, bcReference) {
  return bcReference === "asm" ? ballisticCoefficient * ASM_TO_ICAO_BC : ballisticCoefficient;
}

const RANGE_UNIQUE_TOL_M = 1e-4;

function zeroLandsOnStep(zeroRangeM, stepM) {
  const nearest = Math.round(zeroRangeM / stepM) * stepM;
  return Math.abs(nearest - zeroRangeM) <= RANGE_UNIQUE_TOL_M;
}

function estimatedRowCount(zeroRangeM, maxRangeM, stepM) {
  const nSteps = Math.floor((maxRangeM + 1e-12) / stepM);
  let rows = Math.max(nSteps, 0);
  if (Math.abs(nSteps * stepM - maxRangeM) > RANGE_UNIQUE_TOL_M) rows += 1;
  if (
    zeroRangeM > 0 &&
    Math.abs(zeroRangeM - maxRangeM) > RANGE_UNIQUE_TOL_M &&
    !zeroLandsOnStep(zeroRangeM, stepM)
  ) {
    rows += 1;
  }
  return rows;
}

function buildSampleRanges(zeroRangeM, maxRangeM, stepM, extraRanges = []) {
  const ranges = [];
  const nSteps = Math.floor((maxRangeM + 1e-12) / stepM);
  for (let i = 0; i <= nSteps; i += 1) {
    const r = i * stepM;
    if (r > 0) ranges.push(r);
  }
  if (ranges.length === 0 || Math.abs(ranges[ranges.length - 1] - maxRangeM) > RANGE_UNIQUE_TOL_M) {
    ranges.push(maxRangeM);
  }
  if (!ranges.some((r) => Math.abs(r - zeroRangeM) < RANGE_UNIQUE_TOL_M)) {
    ranges.push(zeroRangeM);
  }
  for (const extra of extraRanges) {
    if (Number.isFinite(extra) && extra > 0 && extra <= maxRangeM + RANGE_UNIQUE_TOL_M) ranges.push(extra);
  }
  ranges.sort((a, b) => a - b);
  const unique = [];
  for (const r of ranges) {
    if (unique.length === 0 || Math.abs(unique[unique.length - 1] - r) > RANGE_UNIQUE_TOL_M) unique.push(r);
  }
  return unique;
}

export function calculateTrajectory(input) {
  const missing = [
    requireFinite(input.zeroRangeM, "Zero range"),
    requireFinite(input.sightHeightM, "Sight height"),
    requireFinite(input.bulletDiameterM, "Bullet diameter"),
    requireFinite(input.bulletMassKg, "Bullet weight"),
    requireFinite(input.ballisticCoefficient, "Ballistic coefficient"),
    requireFinite(input.muzzleVelocityMps, "Muzzle velocity"),
    requireFinite(input.maxRangeM, "Maximum range"),
    requireFinite(input.stepM, "Step size"),
  ].filter(Boolean);
  if (missing.length) return fail("missing-input", missing[0]);

  const zeroHeightM = Number.isFinite(input.zeroHeightM) ? input.zeroHeightM : 0;
  const shootingAngleDeg = Number.isFinite(input.shootingAngleDeg) ? input.shootingAngleDeg : 0;
  const windSpeedMps = Number.isFinite(input.windSpeedMps) ? input.windSpeedMps : 0;
  const distanceBasis = input.distanceBasis || "los";
  const angularUnit = input.angularUnit === "MIL" ? "MIL" : "MOA";
  const bcReference = normalizeBcReference(input.bcReference);
  if (!bcReference) {
    return fail("invalid-input", "BC reference must be ICAO or ASM / Metro.");
  }

  if (input.zeroRangeM <= 0) return fail("invalid-input", "Zero range must be greater than zero.");
  if (input.sightHeightM <= 0) return fail("invalid-input", "Sight height must be greater than zero.");
  if (input.bulletDiameterM <= 0) return fail("invalid-input", "Bullet diameter must be greater than zero.");
  if (input.bulletMassKg <= 0) return fail("invalid-input", "Bullet weight must be greater than zero.");
  if (input.ballisticCoefficient <= 0) return fail("invalid-input", "Ballistic coefficient must be greater than zero.");
  if (input.muzzleVelocityMps <= 0) return fail("invalid-input", "Muzzle velocity must be greater than zero.");
  if (input.maxRangeM <= 0) return fail("invalid-input", "Maximum range must be greater than zero.");
  if (input.stepM <= 0) return fail("invalid-input", "Step size must be greater than zero.");
  if (estimatedRowCount(input.zeroRangeM, input.maxRangeM, input.stepM) > TABLE_ROW_CAP) {
    return fail("row-cap", `The chosen step would create more than ${TABLE_ROW_CAP} rows.`);
  }
  if (input.zeroRangeM > input.maxRangeM) return fail("invalid-input", "Zero range cannot exceed maximum range.");
  if (input.maxRangeM > ENGINE_MAX_RANGE_M + 1e-9) {
    return fail("range-limit", `Maximum range exceeds the engine limit of ${ENGINE_MAX_RANGE_M} m.`);
  }
  if (Math.abs(shootingAngleDeg) > MAX_SHOOTING_ANGLE_DEG) {
    return fail("invalid-input", "Shooting angle is outside the supported band of -60 to +60 degrees.");
  }
  if (distanceBasis !== "los" && distanceBasis !== "horizontal") {
    return fail("invalid-input", "Distance basis must be line-of-sight or horizontal.");
  }
  if (windSpeedMps < 0) return fail("invalid-input", "Wind speed cannot be negative.");
  if (windSpeedMps > 0 && !Number.isFinite(input.windDirectionDeg)) {
    return fail("invalid-input", "Wind direction relative to the line of fire is required when wind speed is not zero.");
  }

  const table = tableForModel(input.dragModel);
  if (!table) return fail("invalid-input", "Drag model must be G1 or G7.");

  const atmosphereResult = resolveAtmosphere(input);
  if (!atmosphereResult.ok) return fail("atmosphere", atmosphereResult.error);
  const atmosphere = atmosphereResult.atmosphere;

  const elr = resolveElrOptions(input, atmosphere);
  if (!elr.ok) return fail("invalid-input", elr.error);
  const omissionStatement = omissionStatementFor(elr.spin, elr.coriolis);

  const extraSampleRangesM = Array.isArray(input.extraSampleRangesM) ? input.extraSampleRangesM : [];
  const sampleRanges = buildSampleRanges(input.zeroRangeM, input.maxRangeM, input.stepM, extraSampleRangesM);
  if (sampleRanges.length > TABLE_ROW_CAP) {
    return fail("row-cap", `The chosen step would create ${sampleRanges.length} rows, above the cap of ${TABLE_ROW_CAP}.`);
  }

  const sd = sectionalDensityLbPerIn2(input.bulletMassKg, input.bulletDiameterM);
  const ballisticCoefficient = effectiveBallisticCoefficient(input.ballisticCoefficient, bcReference);
  const formFactor = sd / ballisticCoefficient;
  const areaM2 = Math.PI * (input.bulletDiameterM / 2) ** 2;
  const wind = windVector(windSpeedMps, windSpeedMps === 0 ? 0 : input.windDirectionDeg);

  const ctx = {
    muzzleVelocityMps: input.muzzleVelocityMps,
    densityKgM3: atmosphere.densityKgM3,
    speedOfSoundMps: atmosphere.speedOfSoundMps,
    tableRows: table.rows,
    formFactor,
    areaM2,
    massKg: input.bulletMassKg,
    wind,
    sightHeightM: input.sightHeightM,
    zeroHeightM,
    shootingAngleRad: (shootingAngleDeg * Math.PI) / 180,
    distanceBasis,
    atmosphere,
    varyAtmosphereWithHeight: input.varyAtmosphereWithHeight !== false,
    coriolis: elr.coriolis,
  };

  const muzzleMach = input.muzzleVelocityMps / atmosphere.speedOfSoundMps;
  if (muzzleMach > table.rows[table.rows.length - 1][0]) {
    return fail("mach-range", "Muzzle Mach number is outside the stored drag table.");
  }

  const zero = solveZero(ctx, input.zeroRangeM);
  if (!zero.ok) return fail("zero-solve", zero.error);

  const launchAngleRad = zero.launchAngleRad + ctx.shootingAngleRad;
  const path = integratePath(ctx, launchAngleRad, input.maxRangeM, sampleRanges);
  if (!path.ok) return fail("integration", path.error);

  const rows = path.samples.map((sample) => {
    const spinDriftM = elr.spin ? litzSpinDriftM(elr.spin.sg, sample.timeS, elr.spin.twistDirection) : 0;
    const lateralM = sample.lateralM + spinDriftM;
    const energyJ = 0.5 * input.bulletMassKg * sample.velocityMps ** 2;
    const holdRangeM = angularHoldRangeM(sample, ctx);
    const elevation = angularUnit === "MIL"
      ? dropToMil(sample.dropM - zeroHeightM, holdRangeM)
      : dropToMoa(sample.dropM - zeroHeightM, holdRangeM);
    const showLateral = windSpeedMps > 0 || Boolean(elr.spin) || Boolean(elr.coriolis);
    const windHold = !showLateral
      ? null
      : (angularUnit === "MIL"
        ? dropToMil(-lateralM, holdRangeM)
        : dropToMoa(-lateralM, holdRangeM));
    return {
      rangeM: sample.rangeM,
      holdRangeM,
      dropM: sample.dropM,
      elevation,
      windHold,
      velocityMps: sample.velocityMps,
      energyJ,
      timeS: sample.timeS,
      lateralM,
      spinDriftM,
      mach: sample.mach,
      isZeroRow: Math.abs(sample.rangeM - input.zeroRangeM) < 1e-9,
    };
  });

  const zeroRow = rows.find((row) => row.isZeroRow);
  const defaultsUsed = Array.isArray(input.defaultsUsed) ? input.defaultsUsed : [];

  return {
    ok: true,
    result: {
      engineVersion: ENGINE_VERSION,
      modelName: MODEL_NAME,
      dragModel: input.dragModel,
      dragTableId: table.id,
      dragTableVersion: table.version,
      bcReference,
      bcReferenceNote: BC_REFERENCE_NOTE,
      atmosphereModel: atmosphere.modelName,
      atmosphereMode: atmosphere.mode,
      atmosphereLabel: atmosphere.label,
      integrationMethod: INTEGRATION_METHOD,
      integrationStepS: INTEGRATION_STEP_S,
      integrationStepFixed: INTEGRATION_STEP_FIXED,
      angularUnit,
      distanceBasis,
      shootingAngleDeg,
      headwindIncluded: true,
      omissionStatement,
      spinDrift: elr.spin,
      coriolis: elr.coriolis,
      estimateStatement: ESTIMATE_STATEMENT,
      energyStatement: ENERGY_STATEMENT,
      headwindStatement: HEADWIND_STATEMENT,
      atmosphere,
      zero: {
        zeroRangeM: input.zeroRangeM,
        sightHeightM: input.sightHeightM,
        zeroHeightM,
        dropM: zero.dropM,
        launchAngleRad,
        launchAngleMoa: dropToMoa(
          Math.tan(zero.launchAngleRad) * input.zeroRangeM,
          input.zeroRangeM,
        ),
        confirmed: Math.abs(zero.dropM - zeroHeightM) <= 1e-4,
        convention: "level-zero-then-rotate",
      },
      rows,
      provenance: {
        engineVersion: ENGINE_VERSION,
        modelName: MODEL_NAME,
        dragModel: input.dragModel,
        dragTableId: table.id,
        dragTableVersion: table.version,
        bcReference,
        bcReferenceNote: BC_REFERENCE_NOTE,
        atmosphereModel: atmosphere.modelName,
        atmosphereMode: atmosphere.mode,
        integrationMethod: INTEGRATION_METHOD,
        integrationStepS: INTEGRATION_STEP_S,
        integrationStepFixed: INTEGRATION_STEP_FIXED,
        resolvedInputs: {
          zeroRangeM: input.zeroRangeM,
          sightHeightM: input.sightHeightM,
          zeroHeightM,
          bulletDiameterM: input.bulletDiameterM,
          bulletMassKg: input.bulletMassKg,
          dragModel: input.dragModel,
          ballisticCoefficient: input.ballisticCoefficient,
          bcReference,
          effectiveBallisticCoefficient: ballisticCoefficient,
          muzzleVelocityMps: input.muzzleVelocityMps,
          maxRangeM: input.maxRangeM,
          stepM: input.stepM,
          distanceBasis,
          shootingAngleDeg,
          angularUnit,
          windSpeedMps,
          windDirectionDeg: windSpeedMps === 0 ? 0 : input.windDirectionDeg,
          atmosphereMode: input.atmosphereMode,
          temperatureK: atmosphere.temperatureK,
          humidityPercent: atmosphere.humidityPercent,
          pressureType: atmosphere.pressureType,
          stationPressurePa: atmosphere.stationPressurePa,
          seaLevelPressurePa: atmosphere.seaLevelPressurePa,
          altitudeM: atmosphere.altitudeM,
          rifleName: input.rifleName || "",
          ammunitionName: input.ammunitionName || "",
        },
        defaultsUsed,
        displayUnits: input.displayUnits || {},
        headwindIncluded: true,
        omissionStatement,
        estimateStatement: ESTIMATE_STATEMENT,
        spinDriftEnabled: Boolean(elr.spin),
        coriolisEnabled: Boolean(elr.coriolis),
        spinDrift: elr.spin,
        coriolis: elr.coriolis,
      },
    },
  };
}

export { estimatedRowCount };

export function convertResultForDisplay(result, units) {
  const distanceUnit = units.distanceUnit || "yd";
  const dropUnit = units.dropUnit || "in";
  const velocityUnit = units.velocityUnit || "fps";
  return {
    ...result,
    displayRows: result.rows.map((row) => ({
      range: fromMeters(row.rangeM, distanceUnit),
      drop: fromMeters(row.dropM, dropUnit),
      elevation: row.elevation,
      windHold: row.windHold,
      velocity: velocityUnit === "mps" ? row.velocityMps : row.velocityMps / 0.3048,
      energy: units.energyUnit === "J" ? row.energyJ : row.energyJ / 1.3558179483314004,
      timeS: row.timeS,
      isZeroRow: row.isZeroRow,
    })),
  };
}
