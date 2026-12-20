import { ENGINE_MAX_RANGE_M, TABLE_ROW_CAP } from "../engine/constants.js";
import { toMeters } from "../engine/units.js";

export function parseNumber(value) {
  if (value === "" || value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

export function validateForm(form) {
  const errors = [];
  const warnings = [];
  const required = [
    ["zeroRange", "Zero range"],
    ["sightHeight", "Sight height"],
    ["caliber", "Caliber"],
    ["weight", "Bullet weight"],
    ["bc", "Ballistic coefficient"],
    ["mv", "Muzzle velocity"],
    ["maxRange", "Maximum range"],
    ["step", "Step size"],
  ];
  for (const [key, label] of required) {
    const n = parseNumber(form[key]);
    if (n == null) errors.push({ field: key, message: `${label} is required.` });
    else if (Number.isNaN(n)) errors.push({ field: key, message: `${label} must be a number.` });
  }
  if (!form.dragModel || (form.dragModel !== "G1" && form.dragModel !== "G7")) {
    errors.push({ field: "dragModel", message: "Choose G1 or G7. A ballistic coefficient is meaningless without the drag model." });
  }

  const zero = parseNumber(form.zeroRange);
  const maxRange = parseNumber(form.maxRange);
  const step = parseNumber(form.step);
  const sight = parseNumber(form.sightHeight);
  const caliber = parseNumber(form.caliber);
  const weight = parseNumber(form.weight);
  const bc = parseNumber(form.bc);
  const mv = parseNumber(form.mv);
  const wind = parseNumber(form.windSpeed) ?? 0;
  const angle = parseNumber(form.shootingAngle) ?? 0;
  const humidity = form.atmosphereMode === "icao" ? 0 : (parseNumber(form.humidity) ?? 50);

  if (zero != null && zero <= 0) errors.push({ field: "zeroRange", message: "Zero range must be greater than zero." });
  if (sight != null && sight <= 0) errors.push({ field: "sightHeight", message: "Sight height must be greater than zero." });
  if (caliber != null && caliber <= 0) errors.push({ field: "caliber", message: "Caliber must be greater than zero." });
  if (weight != null && weight <= 0) errors.push({ field: "weight", message: "Bullet weight must be greater than zero." });
  if (bc != null && bc <= 0) errors.push({ field: "bc", message: "Ballistic coefficient must be greater than zero." });
  if (bc != null && bc > 2) errors.push({ field: "bc", message: "Ballistic coefficient is outside the usable range." });
  if (mv != null && mv <= 0) errors.push({ field: "mv", message: "Muzzle velocity must be greater than zero." });
  if (maxRange != null && maxRange <= 0) errors.push({ field: "maxRange", message: "Maximum range must be greater than zero." });
  if (step != null && step <= 0) errors.push({ field: "step", message: "Step size must be greater than zero." });
  if (zero != null && maxRange != null && zero > maxRange) {
    errors.push({ field: "zeroRange", message: "Zero range cannot exceed maximum range." });
  }
  if (maxRange != null && Number.isFinite(maxRange)) {
    const maxM = toMeters(maxRange, form.distanceUnit);
    if (maxM > ENGINE_MAX_RANGE_M + 1e-9) {
      errors.push({ field: "maxRange", message: "Maximum range exceeds the engine limit of 2000 yards." });
    }
  }
  if (step != null && maxRange != null && step > 0) {
    const rows = Math.floor(maxRange / step) + 2;
    if (rows > TABLE_ROW_CAP) {
      errors.push({ field: "step", message: `That step would exceed the table cap of ${TABLE_ROW_CAP} rows.` });
    }
  }
  if (Math.abs(angle) > 60) {
    errors.push({ field: "shootingAngle", message: "Shooting angle must be between -60 and +60 degrees." });
  }
  if (wind < 0) errors.push({ field: "windSpeed", message: "Wind speed cannot be negative." });
  if (wind > 0 && (form.windDirection === "" || form.windDirection == null || Number.isNaN(Number(form.windDirection)))) {
    errors.push({ field: "windDirection", message: "Wind direction relative to the line of fire is required when wind speed is not zero." });
  }
  if (humidity < 0 || humidity > 100) errors.push({ field: "humidity", message: "Humidity must be between 0 and 100 percent." });

  if (form.atmosphereMode === "manual" || form.atmosphereMode === "confirmed-fetch") {
    if (parseNumber(form.temperature) == null) errors.push({ field: "temperature", message: "Temperature is required." });
    if (parseNumber(form.pressure) == null) errors.push({ field: "pressure", message: "Pressure is required." });
    if (form.pressureType === "sea-level" && parseNumber(form.altitude) == null) {
      errors.push({ field: "altitude", message: "Altitude is required when pressure is sea-level pressure." });
    }
  }
  if (form.atmosphereMode === "fetched-unconfirmed") {
    errors.push({ field: "weatherConfirm", message: "Confirm or edit the fetched weather before calculating." });
  }
  if (form.weatherStale && !form.staleAccepted) {
    errors.push({ field: "weatherConfirm", message: "Fetched weather is older than 60 minutes. Refresh it or accept the stale values." });
  }
  if (form.corruptStorage) {
    errors.push({ field: "storage", message: "Stored calculation data is corrupt. Clear local data or restore valid inputs. Defaults were not substituted." });
  }
  if (form.corruptProfile) {
    errors.push({ field: "profile", message: "The selected profile is corrupt. Calculation is refused until a valid profile is loaded or the profile is cleared." });
  }

  if (sight != null) {
    const inches = form.sightUnit === "cm" ? sight / 2.54 : sight;
    if (inches < 0.5 || inches > 4) warnings.push({ field: "sightHeight", message: "Sight height is outside the usual 0.5 to 4.0 inch band." });
  }
  if (caliber != null) {
    const inches = form.caliberUnit === "mm" ? caliber / 25.4 : caliber;
    if (inches < 0.172 || inches > 0.458) warnings.push({ field: "caliber", message: "Caliber is outside the broad 0.172 to 0.458 inch band." });
  }
  if (weight != null) {
    const grains = form.weightUnit === "g" ? weight / 0.06479891 : weight;
    if (grains < 40 || grains > 800) warnings.push({ field: "weight", message: "Bullet weight is outside the broad 40 to 800 grain band." });
  }
  if (bc != null && (bc < 0.1 || bc > 1)) warnings.push({ field: "bc", message: "Ballistic coefficient is outside the broad 0.10 to 1.00 band." });
  if (form.dragModel === "G7" && bc != null && bc > 0.8) {
    warnings.push({ field: "bc", message: "This BC is high for a typical G7 value. Check that the drag model matches the published BC." });
  }
  if (form.dragModel === "G1" && bc != null && bc < 0.15) {
    warnings.push({ field: "bc", message: "This BC is low for a typical G1 value. Check that the drag model matches the published BC." });
  }
  if (mv != null) {
    const fps = form.velocityUnit === "mps" ? mv / 0.3048 : mv;
    if (fps < 800 || fps > 4500) warnings.push({ field: "mv", message: "Muzzle velocity is outside the broad 800 to 4500 ft/s band." });
    if (fps < 1120) warnings.push({ field: "mv", message: "Muzzle velocity is below the usual speed of sound. The drag table still covers subsonic flight down to Mach 0." });
  }
  if (Math.abs(angle) > 45 && Math.abs(angle) <= 60) {
    warnings.push({ field: "shootingAngle", message: "Shooting angle is near the edge of the supported band." });
  }
  const windMs = form.windUnit === "mph" ? wind * 0.44704 : form.windUnit === "kmh" ? wind / 3.6 : form.windUnit === "knots" ? wind * 0.514444 : wind;
  if (windMs > 20) warnings.push({ field: "windSpeed", message: "Wind speed is extreme. The hold is only as good as the wind you entered." });

  if (form.atmosphereMode !== "icao") {
    const temp = parseNumber(form.temperature);
    if (temp != null) {
      const c = form.tempUnit === "F" ? (temp - 32) * 5 / 9 : temp;
      if (c < -20 || c > 50) warnings.push({ field: "temperature", message: "Temperature is outside the broad outdoor band of -20 to 50 °C." });
    }
    const pressure = parseNumber(form.pressure);
    if (pressure != null && form.pressureType === "station") {
      const hpa = form.pressureUnit === "inHg" ? pressure * 33.86389 : form.pressureUnit === "psi" ? pressure * 68.94757 : pressure;
      if (hpa < 700 || hpa > 1080) warnings.push({ field: "pressure", message: "Station pressure is outside the broad 700 to 1080 hPa band." });
      const alt = parseNumber(form.altitude) ?? 0;
      const altM = form.altitudeUnit === "ft" ? alt * 0.3048 : alt;
      if (altM > 500 && hpa > 990 && hpa < 1040) {
        warnings.push({ field: "pressure", message: "This pressure looks like sea-level pressure, but the pressure type is station. Check the pressure type and altitude." });
      }
    }
  }

  return { errors, warnings, ok: errors.length === 0 };
}

export function canCalculate(form) {
  return validateForm(form).ok;
}
