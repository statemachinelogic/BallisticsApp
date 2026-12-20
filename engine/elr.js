import {
  GRAIN_KG,
  INCH_M,
  MILLER_STD_PRESSURE_INHG,
  MILLER_STD_TEMP_F,
} from "./constants.js";
import { fromKelvin, fromPascal } from "./units.js";

/** Earth sidereal rotation rate, rad/s. */
export const EARTH_OMEGA = 7.2921159e-5;

export const MILLER_SG_NOTE =
  "Miller gyroscopic stability uses Sg = 30 m / (t² d³ l (1 + l²)), with m in grains, d in inches, t twist in calibers, and l length in calibers, then corrected by (V/2800 fps)^(1/3) and by the atmosphere factor ((T°F + 460) / 519) × (29.92 / station inHg).";

export function millerAtmosphereFactor(tempF = MILLER_STD_TEMP_F, stationPressureInHg = MILLER_STD_PRESSURE_INHG) {
  const temperatureF = Number.isFinite(tempF) ? tempF : MILLER_STD_TEMP_F;
  const pressureInHg = Number.isFinite(stationPressureInHg) && stationPressureInHg > 0
    ? stationPressureInHg
    : MILLER_STD_PRESSURE_INHG;
  return ((temperatureF + 460) / (MILLER_STD_TEMP_F + 460)) * (MILLER_STD_PRESSURE_INHG / pressureInHg);
}

export function millerAtmosphereFromShot(atmosphere) {
  if (!atmosphere || atmosphere.mode === "icao") {
    return { tempF: MILLER_STD_TEMP_F, stationPressureInHg: MILLER_STD_PRESSURE_INHG };
  }
  const tempF = Number.isFinite(atmosphere.temperatureK)
    ? fromKelvin(atmosphere.temperatureK, "F")
    : MILLER_STD_TEMP_F;
  const stationPressureInHg = Number.isFinite(atmosphere.stationPressurePa) && atmosphere.stationPressurePa > 0
    ? fromPascal(atmosphere.stationPressurePa, "inHg")
    : MILLER_STD_PRESSURE_INHG;
  return { tempF, stationPressureInHg };
}

export const LITZ_SPIN_DRIFT_NOTE =
  "Spin drift uses the Litz approximation drift_in = 1.25 (Sg + 1.2) TOF^1.83. Right-hand twist drifts right; left-hand twist drifts left. The term is added to lateral displacement after the 3DOF integration.";

export const CORIOLIS_NOTE =
  "Coriolis uses a_cor = -2 Ω × v with Ω = 7.2921159e-5 rad/s in a local East-North-Up frame, then rotates into the shooter frame. Horizontal deflection is reported as + Right / − Left. The vertical Eötvös term makes an eastbound shot slightly high and a westbound shot slightly low.";

export function estimateBulletLengthM(diameterM, massKg) {
  const diameterIn = diameterM / INCH_M;
  const weightGr = massKg / GRAIN_KG;
  const typicalGr = 150 * (diameterIn / 0.308) ** 3;
  const lengthOverDiameter = Math.min(6, Math.max(2.5, 3.8 * (weightGr / typicalGr)));
  return lengthOverDiameter * diameterM;
}

export function millerStability({
  massKg,
  diameterM,
  lengthM,
  twistInPerTurn,
  muzzleVelocityMps,
  tempF,
  stationPressureInHg,
}) {
  const massGr = massKg / GRAIN_KG;
  const diameterIn = diameterM / INCH_M;
  const lengthIn = lengthM / INCH_M;
  if (!(massGr > 0 && diameterIn > 0 && lengthIn > 0 && twistInPerTurn > 0 && muzzleVelocityMps > 0)) {
    return { ok: false, error: "Miller stability needs positive mass, diameter, length, twist, and muzzle velocity." };
  }
  const twistCalibers = twistInPerTurn / diameterIn;
  const lengthCalibers = lengthIn / diameterIn;
  const sgBare = (30 * massGr) / (twistCalibers ** 2 * diameterIn ** 3 * lengthCalibers * (1 + lengthCalibers ** 2));
  const velocityFps = muzzleVelocityMps / 0.3048;
  const atmosphereFactor = millerAtmosphereFactor(tempF, stationPressureInHg);
  const sg = sgBare * (velocityFps / 2800) ** (1 / 3) * atmosphereFactor;
  return {
    ok: true,
    sg,
    sgBare,
    atmosphereFactor,
    twistCalibers,
    lengthCalibers,
    lengthM,
  };
}

export function litzSpinDriftM(sg, timeS, twistDirection = "right") {
  if (!(sg > 0) || !(timeS > 0)) return 0;
  const driftIn = 1.25 * (sg + 1.2) * timeS ** 1.83;
  const signedIn = twistDirection === "left" ? -driftIn : driftIn;
  return signedIn * INCH_M;
}

export function coriolisAcceleration(state, latitudeDeg, azimuthDeg) {
  const lat = (latitudeDeg * Math.PI) / 180;
  const az = (azimuthDeg * Math.PI) / 180;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const sinAz = Math.sin(az);
  const cosAz = Math.cos(az);

  const vE = state.vx * sinAz + state.vz * cosAz;
  const vN = state.vx * cosAz - state.vz * sinAz;
  const vU = state.vy;

  const aE = 2 * EARTH_OMEGA * (vN * sinLat - vU * cosLat);
  const aN = -2 * EARTH_OMEGA * vE * sinLat;
  const aU = 2 * EARTH_OMEGA * vE * cosLat;

  return {
    ax: aE * sinAz + aN * cosAz,
    ay: aU,
    az: aE * cosAz - aN * sinAz,
  };
}

export function resolveElrOptions(input, atmosphere) {
  const spinEnabled = input.spinDriftEnabled === true;
  const coriolisEnabled = input.coriolisEnabled === true;
  if (!spinEnabled && !coriolisEnabled) {
    return { ok: true, spin: null, coriolis: null };
  }

  let spin = null;
  if (spinEnabled) {
    const twistIn = Number(input.twistInPerTurn);
    if (!Number.isFinite(twistIn) || twistIn <= 0) {
      return { ok: false, error: "Barrel twist rate must be a positive number of inches (or millimetres) per turn." };
    }
    const direction = input.twistDirection === "left" ? "left" : input.twistDirection === "right" || input.twistDirection == null || input.twistDirection === ""
      ? "right"
      : null;
    if (!direction) {
      return { ok: false, error: "Twist direction must be right or left." };
    }
    const lengthM = Number.isFinite(input.bulletLengthM) && input.bulletLengthM > 0
      ? input.bulletLengthM
      : estimateBulletLengthM(input.bulletDiameterM, input.bulletMassKg);
    const millerAir = millerAtmosphereFromShot(atmosphere);
    const miller = millerStability({
      massKg: input.bulletMassKg,
      diameterM: input.bulletDiameterM,
      lengthM,
      twistInPerTurn: twistIn,
      muzzleVelocityMps: input.muzzleVelocityMps,
      tempF: millerAir.tempF,
      stationPressureInHg: millerAir.stationPressureInHg,
    });
    if (!miller.ok) return miller;
    spin = {
      enabled: true,
      twistInPerTurn: twistIn,
      twistDirection: direction,
      bulletLengthM: lengthM,
      lengthEstimated: !(Number.isFinite(input.bulletLengthM) && input.bulletLengthM > 0),
      sg: miller.sg,
      atmosphereFactor: miller.atmosphereFactor,
      tempF: millerAir.tempF,
      stationPressureInHg: millerAir.stationPressureInHg,
    };
  }

  let coriolis = null;
  if (coriolisEnabled) {
    const latitudeDeg = Number(input.latitudeDeg);
    const azimuthDeg = Number(input.azimuthDeg);
    if (!Number.isFinite(latitudeDeg) || latitudeDeg < -90 || latitudeDeg > 90) {
      return { ok: false, error: "Coriolis latitude must be between -90 and 90 degrees." };
    }
    if (!Number.isFinite(azimuthDeg) || azimuthDeg < 0 || azimuthDeg > 360) {
      return { ok: false, error: "Shooting azimuth must be between 0 and 360 degrees." };
    }
    coriolis = {
      enabled: true,
      latitudeDeg,
      azimuthDeg: azimuthDeg === 360 ? 0 : azimuthDeg,
    };
  }

  return { ok: true, spin, coriolis };
}

export function omissionStatementFor(spin, coriolis) {
  if (!spin && !coriolis) return "Spin drift and Coriolis are not included.";
  const parts = [];
  if (spin) {
    parts.push(`Spin drift is included (Miller Sg ${spin.sg.toFixed(2)}, ${spin.twistDirection}-hand twist).`);
  } else {
    parts.push("Spin drift is not included.");
  }
  if (coriolis) {
    parts.push(`Coriolis is included (latitude ${coriolis.latitudeDeg}°, azimuth ${coriolis.azimuthDeg}°).`);
  } else {
    parts.push("Coriolis is not included.");
  }
  return parts.join(" ");
}
