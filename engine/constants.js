export const ENGINE_VERSION = "1.2.0";
export const MODEL_NAME = "3DOF point-mass";
export const ATMOSPHERE_MODEL_NAME = "moist-air Magnus density and virtual-temperature speed of sound";
export const INTEGRATION_METHOD = "RK4";
export const INTEGRATION_STEP_S = 0.0005;
export const INTEGRATION_STEP_FIXED = true;

export const GRAVITY_MPS2 = 9.80665;
export const GAMMA_AIR = 1.4;
export const RD_DRY = 287.058;
export const RV_VAPOR = 461.495;

export const ICAO_TEMP_C = 15;
export const ICAO_TEMP_K = 288.15;
export const ICAO_PRESSURE_PA = 101325;
export const ICAO_HUMIDITY = 0;
export const ICAO_LAPSE_K_PER_M = 0.0065;
export const ICAO_BARO_EXPONENT = 5.255877;

/** Published ICAO sea-level density, lb/ft³. */
export const ICAO_DENSITY_LB_FT3 = 0.076474;
/** Army Standard Metro / ASM sea-level density, lb/ft³. */
export const ASM_DENSITY_LB_FT3 = 0.0751265;
/**
 * Convert an ASM/Metro-referenced BC onto the ICAO basis this engine uses.
 * ICAO air is denser, so the ICAO-referenced BC is numerically smaller.
 */
export const ASM_TO_ICAO_BC = ASM_DENSITY_LB_FT3 / ICAO_DENSITY_LB_FT3;

export const MILLER_STD_TEMP_F = 59;
export const MILLER_STD_PRESSURE_INHG = 29.92;

export const YARD_M = 0.9144;
export const INCH_M = 0.0254;
export const GRAIN_KG = 0.00006479891;
export const FOOT_M = 0.3048;

export const ENGINE_MAX_RANGE_M = 2000 * YARD_M;
export const TABLE_ROW_CAP = 250;
export const MAX_SHOOTING_ANGLE_DEG = 60;
export const ZERO_SOLVE_DROP_TOL_M = 1e-6;
export const ZERO_ANGLE_MIN_RAD = -0.15;
export const ZERO_ANGLE_MAX_RAD = 0.35;

export const OMISSION_STATEMENT =
  "Spin drift and Coriolis are not included.";
export const ESTIMATE_STATEMENT =
  "These numbers are calculated estimates from a trajectory calculator, not a firing solution.";
export const ENERGY_STATEMENT =
  "Energy is calculated from bullet weight and calculated velocity. A hunting-energy threshold is the user's judgment.";
export const HEADWIND_STATEMENT =
  "Headwind and tailwind are included.";
export const BC_REFERENCE_NOTE =
  "BC is applied as sectional density divided by BC, scaling the stored standard-projectile Cd. The engine uses calculated air density directly. ICAO is the default BC reference. ASM / Metro converts a Standard Metro BC onto that ICAO basis by multiplying by 0.0751265 / 0.076474.";
