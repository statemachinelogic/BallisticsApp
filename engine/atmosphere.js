import {
  ATMOSPHERE_MODEL_NAME,
  GAMMA_AIR,
  GRAVITY_MPS2,
  ICAO_BARO_EXPONENT,
  ICAO_HUMIDITY,
  ICAO_LAPSE_K_PER_M,
  ICAO_PRESSURE_PA,
  ICAO_TEMP_K,
  RD_DRY,
  RV_VAPOR,
} from "./constants.js";

export function saturationVaporPressurePa(tempC) {
  return 610.94 * Math.exp((17.625 * tempC) / (tempC + 243.04));
}

export function moistAirDensity(tempK, stationPressurePa, humidityPercent) {
  const tempC = tempK - 273.15;
  const es = saturationVaporPressurePa(tempC);
  const e = (humidityPercent / 100) * es;
  if (e >= stationPressurePa) {
    return { ok: false, error: "Vapour pressure is not below station pressure." };
  }
  const pd = stationPressurePa - e;
  const density = pd / (RD_DRY * tempK) + e / (RV_VAPOR * tempK);
  const tv = tempK / (1 - (e / stationPressurePa) * (1 - RD_DRY / RV_VAPOR));
  const speedOfSound = Math.sqrt(GAMMA_AIR * RD_DRY * tv);
  return {
    ok: true,
    densityKgM3: density,
    speedOfSoundMps: speedOfSound,
    vaporPressurePa: e,
    virtualTempK: tv,
  };
}

export function seaLevelToStationPressure(seaLevelPressurePa, altitudeM) {
  const factor = 1 - (ICAO_LAPSE_K_PER_M * altitudeM) / ICAO_TEMP_K;
  if (factor <= 0) {
    return { ok: false, error: "Altitude is outside the ICAO troposphere conversion range." };
  }
  return {
    ok: true,
    stationPressurePa: seaLevelPressurePa * factor ** ICAO_BARO_EXPONENT,
  };
}

export function icaoDensityAtAltitude(altitudeM) {
  const tempK = ICAO_TEMP_K - ICAO_LAPSE_K_PER_M * altitudeM;
  if (tempK <= 0) return null;
  const pressure = ICAO_PRESSURE_PA * (tempK / ICAO_TEMP_K) ** ICAO_BARO_EXPONENT;
  return pressure / (RD_DRY * tempK);
}

export function densityAltitudeM(densityKgM3) {
  let lo = -500;
  let hi = 12000;
  const rhoLo = icaoDensityAtAltitude(lo);
  const rhoHi = icaoDensityAtAltitude(hi);
  if (densityKgM3 >= rhoLo) return lo;
  if (densityKgM3 <= rhoHi) return hi;
  for (let i = 0; i < 80; i += 1) {
    const mid = (lo + hi) / 2;
    const rho = icaoDensityAtAltitude(mid);
    if (rho > densityKgM3) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function atmosphereAtHeight(base, heightM) {
  const temperatureK = base.temperatureK - ICAO_LAPSE_K_PER_M * heightM;
  if (!(temperatureK > 0)) {
    return { ok: false, error: "Altitude along the trajectory is outside the ICAO troposphere." };
  }
  const stationPressurePa = base.stationPressurePa * (temperatureK / base.temperatureK) ** ICAO_BARO_EXPONENT;
  const density = moistAirDensity(temperatureK, stationPressurePa, base.humidityPercent);
  if (!density.ok) return density;
  return {
    ok: true,
    temperatureK,
    stationPressurePa,
    densityKgM3: density.densityKgM3,
    speedOfSoundMps: density.speedOfSoundMps,
  };
}

export function resolveAtmosphere(input) {
  const mode = input.atmosphereMode;
  if (mode === "icao") {
    const density = moistAirDensity(ICAO_TEMP_K, ICAO_PRESSURE_PA, ICAO_HUMIDITY);
    if (!density.ok) return density;
    return {
      ok: true,
      atmosphere: {
        modelName: ATMOSPHERE_MODEL_NAME,
        mode: "icao",
        label: "ICAO standard atmosphere, not current conditions",
        temperatureK: ICAO_TEMP_K,
        humidityPercent: ICAO_HUMIDITY,
        pressureType: "station",
        stationPressurePa: ICAO_PRESSURE_PA,
        seaLevelPressurePa: ICAO_PRESSURE_PA,
        altitudeM: 0,
        conversionApplied: false,
        densityKgM3: density.densityKgM3,
        speedOfSoundMps: density.speedOfSoundMps,
        densityAltitudeM: densityAltitudeM(density.densityKgM3),
      },
    };
  }

  if (mode !== "manual" && mode !== "confirmed-fetch") {
    return { ok: false, error: "Atmosphere mode must be ICAO standard, manual, or confirmed fetch." };
  }

  const temperatureK = input.temperatureK;
  const humidityPercent = input.humidityPercent;
  const pressurePa = input.pressurePa;
  const pressureType = input.pressureType;
  if (![temperatureK, humidityPercent, pressurePa].every(Number.isFinite)) {
    return { ok: false, error: "Manual or confirmed atmosphere requires temperature, pressure, and humidity." };
  }
  if (humidityPercent < 0 || humidityPercent > 100) {
    return { ok: false, error: "Humidity must be between 0 and 100 percent." };
  }
  if (pressurePa <= 0 || temperatureK <= 0) {
    return { ok: false, error: "Temperature and pressure must be usable positive values." };
  }

  let stationPressurePa = pressurePa;
  let seaLevelPressurePa = null;
  let conversionApplied = false;
  let altitudeM = Number.isFinite(input.altitudeM) ? input.altitudeM : 0;

  if (pressureType === "sea-level") {
    if (!Number.isFinite(input.altitudeM)) {
      return { ok: false, error: "Altitude is required when pressure is sea-level pressure." };
    }
    const converted = seaLevelToStationPressure(pressurePa, input.altitudeM);
    if (!converted.ok) return converted;
    seaLevelPressurePa = pressurePa;
    stationPressurePa = converted.stationPressurePa;
    conversionApplied = true;
    altitudeM = input.altitudeM;
  } else if (pressureType === "station") {
    stationPressurePa = pressurePa;
    seaLevelPressurePa = Number.isFinite(input.seaLevelPressurePa) ? input.seaLevelPressurePa : null;
    conversionApplied = false;
  } else {
    return { ok: false, error: "Pressure type must be station or sea-level." };
  }

  const density = moistAirDensity(temperatureK, stationPressurePa, humidityPercent);
  if (!density.ok) return density;

  return {
    ok: true,
    atmosphere: {
      modelName: ATMOSPHERE_MODEL_NAME,
      mode,
      label: mode === "confirmed-fetch" ? "Confirmed fetched weather" : "Manual atmosphere",
      temperatureK,
      humidityPercent,
      pressureType,
      stationPressurePa,
      seaLevelPressurePa,
      altitudeM,
      conversionApplied,
      densityKgM3: density.densityKgM3,
      speedOfSoundMps: density.speedOfSoundMps,
      densityAltitudeM: densityAltitudeM(density.densityKgM3),
    },
  };
}

export { GRAVITY_MPS2 };
