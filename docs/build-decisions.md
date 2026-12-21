# Version 1 build decisions

These choices record the items the requirements brief and the version 1 plan left open. They are implementation decisions for this engine version. They are not field-accuracy claims.

Reference-case tolerances are recorded in `docs/reference-cases.md` only after the named cases were chosen and run. Until that file lists a tolerance, none is in force.

## Engine language and artifact

- Language: JavaScript (ECMAScript modules), IEEE-754 binary64.
- Artifact: the `engine/` modules, loaded by the static web app and by the Node test runner. Localhost and a later domain host serve those same files.
- Internal units: SI (metres, metres per second, kilograms, pascals, kelvin, seconds).
- Engine version: `1.2.0`. Any change that can change a number bumps this version. Version 1.2.0 uses line-of-sight slant range for inclined angular holds in horizontal-range mode, exact `atan` / `tan` MIL conversions, Miller atmosphere correction, optional ASM / Metro BC conversion, Coriolis-free zeroing, and PCHIP drag-table interpolation. Version 1.1.0 solves zero on a level line of sight, rotates that zeroed bore for an inclined shot, and varies air density and speed of sound with height along the trajectory. Version 1.0.1 kept the 1.0.0 trajectory model, reported `zero.launchAngleMoa` as the angle above the line of sight, and collapsed range-table samples that differ by less than 0.1 mm.

JavaScript was chosen so the browser and the test runner execute the same source with no separate compile step. The engine uses only deterministic arithmetic. It does not read the clock, the locale, or thread state.

## Drag-table source and license

- G1: JBM Ballistics `mcg1.txt`, Cd versus Mach, 79 rows, Mach 0.00 to 5.00.
- G7: JBM Ballistics `mcg7.txt`, Cd versus Mach, 84 rows, Mach 0.00 to 5.00.
- Source pages: https://jbmballistics.com/downloads.html, https://jbmballistics.com/downloads/mcg1.txt, https://jbmballistics.com/downloads/mcg7.txt.
- Provenance stated by JBM: tabulated Cd versus Mach for the G functions, obtained from the US Army Ballistics Research Laboratory (BRL). The G1 and G7 Mach grids are not the same; each table is stored on its own grid.
- License statement on the JBM downloads page, retrieved for this build: “These programs and files are free for public use. I make no claims to them.”
- The product stores those rows unchanged. It does not mix rows from another source. It does not convert a G1 BC into a G7 BC.

Table identity strings:

- `JBM-BRL-G1-mcg1` version `jbm-downloads-mcg1`
- `JBM-BRL-G7-mcg7` version `jbm-downloads-mcg7`

Interpolation: monotonic PCHIP in Mach on the stored grid. A Mach number outside the stored table is a hard failure. The engine does not extrapolate. Linear interpolation remains the historical 1.1.0 method. PCHIP was adopted only after the S1–S12 ICAO and custom-atmosphere golden drops stayed within 0.05 in of the previous linear engine. Moist-air `γ_mix` was evaluated and left out: ICAO dry-air results were unchanged, but the S8 humid golden drop moved from 280.00 in to 279.94 in, outside the recorded 0.05 in band.

## BC reference atmosphere

The stored tables are physical drag coefficients of the standard projectile, not Siacci G-functions already scaled to a reference density.

BC is applied as:

1. Sectional density `SD = mass_lb / diameter_in²`.
2. Form factor `i = SD / BC`.
3. Bullet drag coefficient `Cd = i × Cd_standard(Mach)`.
4. Drag acceleration from the current air density, relative airspeed, `Cd`, mass, and reference area.

Because the tables are Cd(Mach), the drag equation uses the calculated air density directly. The engine does not divide by an ICAO or Metro reference density inside the retardation term.

Published commercial BCs are not all measured against one atmosphere. Army Standard Metro (59 °F, 29.5275 inHg, 78% humidity, density 0.0751265 lb/ft³) is the SAAMI / older military reference. ICAO sea-level density is 0.076474 lb/ft³. Those two densities differ by about 1.8%. The default BC reference is ICAO, which preserves previous results. Selecting ASM / Metro multiplies the entered BC by `0.0751265 / 0.076474` so a Standard Metro BC is applied on the ICAO basis. The result shows the drag model, the table identity, the chosen BC reference, and this BC note.

The calculator’s named default atmosphere is ICAO Doc 7488 sea-level: 15 °C, 1013.25 hPa, dry air. That default is a shooting-condition default. It is not a BC conversion.

## Density and speed-of-sound formulas

Density of moist air, from station pressure `P`, temperature `T`, and relative humidity:

- Saturation vapour pressure: Magnus formula  
  `es = 610.94 × exp(17.625 × Tc / (Tc + 243.04))` pascals, with `Tc` in °C.
- Vapour pressure: `e = (RH / 100) × es`.
- Dry-air partial pressure: `Pd = P − e`.
- Density: `ρ = Pd / (Rd × T) + e / (Rv × T)`  
  with `Rd = 287.058` J/(kg·K) and `Rv = 461.495` J/(kg·K).

Speed of sound:

- Virtual temperature `Tv = T / (1 − (e/P) × (1 − Rd/Rv))`.
- `c = sqrt(γ × Rd × Tv)` with `γ = 1.4`.

ICAO standard mode uses 15 °C, 1013.25 hPa, and 0% humidity at the firing point. Version 1 does not apply the ICAO altitude temperature profile unless the user selected sea-level pressure and an altitude, in which case only pressure is converted.

Sea-level pressure to station pressure uses the ICAO troposphere barometric formula:

`P_station = P_msl × (1 − 0.0065 × h / 288.15) ^ 5.255877`

with `h` in metres. If station pressure is supplied, altitude is not applied again.

Density altitude is the ICAO troposphere altitude whose dry-air density equals the calculated density. It is a display, not an input.

## Integration method and fixed step

- Model: 3DOF point-mass. Gravity and drag opposite the velocity relative to the air.
- Integrator: classic fourth-order Runge-Kutta.
- Fixed time step: `0.0005` s for engine version 1.0.0.
- Gravity: `9.80665` m/s², downward.
- Wind is an air-velocity vector. Headwind, tailwind, and crosswind are included.
- Inclined fire is integrated in a gravity-aligned frame. The engine does not apply a cosine shortcut.
- Zero solve: bisection on launch angle until the path meets a level line of sight at the zero range, adjusted by zero height. An inclined shot adds the shooting angle to that level zero.
- Atmosphere along the path: ICAO temperature and pressure lapse from the firing-point station conditions, using the bullet’s vertical coordinate.

## Engine maximum range and table row cap

- Engine maximum range: 1828.8 m (2000 yards). Ranges beyond that are refused. This bound is an implementation limit for hunting and ordinary long-range target tables. It is not a claim that the 3DOF model remains adequate at that distance.
- Table row cap: 250 rows, including an inserted zero-range row. A step that would exceed the cap is refused.
- Supported shooting-angle band: −60° to +60°. Outside that band the calculation is refused.

## Validation bands

These bands are sanity checks. They do not rewrite the user’s numbers, and they are not accuracy claims.

Hard refusals include missing required inputs, non-numeric values, non-positive BC, caliber, weight, muzzle velocity, zero range, sight height, maximum range, or step, humidity outside 0–100%, Mach outside the drag table, zero range above maximum range, step above the row cap, wind speed above zero with no direction, unconfirmed fetched weather, and a failed zero solve.

Warnings, values left unchanged:

- Sight height outside 0.5–4.0 in (1.27–10.16 cm).
- Zero height outside −5–+5 in.
- Caliber outside 0.172–0.458 in.
- Bullet weight outside 40–800 gr.
- BC outside 0.10–1.00.
- G7 selected with BC above 0.80, or G1 selected with BC below 0.15.
- Muzzle velocity below the local speed of sound, or outside 800–4500 ft/s.
- Temperature outside −20–50 °C.
- Station pressure below 700 hPa or above 1080 hPa.
- Sea-level pressure marked as station when the value is near 1013 hPa and the implied altitude is above 500 m with no conversion.
- Wind speed above 20 m/s (about 45 mph).
- Shooting angle outside −45–+45°, while still inside the ±60° hard band.
- Fetched weather older than 60 minutes.

## Display rounding

Display rounding is a UI choice. Stored and exported values keep full engine precision. Rounding does not feed the next calculation.

- Range: 1 decimal in the chosen distance unit when the step is not an integer; otherwise whole-number ranges are shown without a trailing `.0`.
- Drop: 0.1 in or 0.1 cm.
- Come-up and wind hold: 0.1 MOA or 0.1 milliradian.
- Velocity: 1 ft/s or 0.1 m/s.
- Energy: 1 ft·lbf or 1 J. Energy is labeled calculated.
- Time of flight: 0.001 s.
- Density altitude: 1 ft or 1 m.
- Launch angle: 0.01 MOA or 0.01 milliradian.

## Units

- Yard: 0.9144 m. Inch: 25.4 mm. Grain: 64.79891 mg.
- True MOA: 1/60 degree.
- Milliradian: true milliradian from `atan(drop / range)`, inverted with `tan` for come-up to drop.
- Wind direction: degrees clockwise from the direction of fire. 0° is a headwind (wind from 12 o’clock). 90° is wind from the right (3 o’clock). 180° is a tailwind. 270° is wind from the left (9 o’clock).

## Headwind

Headwind and tailwind are included in engine version 1.0.0. Every default result and export says that headwind and tailwind are included, and that spin drift and Coriolis are not included.

## Optional ELR physics

These models are off by default so Engine 1.2.0 golden and reference numbers stay the same when ELR is off.

- Miller stability: `Sg = 30 m / (t² d³ l (1 + l²))`, then `Sg × (V/2800 fps)^(1/3) × ((T°F + 460) / 519) × (29.92 / station inHg)`. Mass is grains, diameter and length are inches, twist `t` is calibers per turn, and `l` is length in calibers. If bullet length is omitted, it is estimated from caliber and weight. ICAO shots use 59 °F and 29.92 inHg, so the atmosphere factor is 1.
- Litz spin drift: `drift_in = 1.25 (Sg + 1.2) TOF^1.83`. Right-hand twist is positive / right. The drift is added to lateral displacement after integration and is included in the windage hold.
- Coriolis: `a = -2 Ω × v` with `Ω = 7.2921159e-5 rad/s`, evaluated in East-North-Up and rotated into the shooter frame using latitude and azimuth. Horizontal deflection uses `+ Right / − Left`. The vertical Eötvös term makes an eastbound shot slightly high and a westbound shot slightly low. When Coriolis is enabled, the level zero solve includes the same Coriolis model.
- Truing brackets muzzle velocity or BC and bisects against the same 3DOF RK4 engine until calculated drop matches the observed drop. An observation outside the drop at the search limits is refused.

## Out of this build

iOS, custom drag tables, accounts, and public-domain hosting. The public source is [https://github.com/statemachinelogic/BallisticsApp](https://github.com/statemachinelogic/BallisticsApp). VPS notes for `ballistics.statemachinelogicllc.com` are in `docs/hosting-on-a-vps.md`. This repository does not deploy that host.
