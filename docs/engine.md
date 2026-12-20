# Engine contract, version 1.2.0

The calculation engine lives in `engine/`. The web app and the Node tests load those same modules.

## Internal units

SI: metres, metres per second, kilograms, pascals, kelvin, seconds. Display units convert at the boundary.

## Model

3DOF point-mass. Gravity `9.80665 m/s²`. Drag acts opposite the velocity relative to the air. Headwind, tailwind, and crosswind are included. Spin drift and Coriolis stay off unless the optional ELR inputs enable them. Default Engine 1.2.0 level-fire ICAO drop and velocity stay on the same 3DOF path when those toggles are off.

Integration is classic RK4 with a fixed step of `0.0005 s`. Inclined fire is integrated; no cosine shortcut is applied. The zero is solved on a level line of sight. An inclined shot then rotates that zeroed bore by the shooting angle. Atmosphere density and speed of sound follow ICAO lapse with height along the trajectory, starting from the firing-point atmosphere.

Angular holds use the line-of-sight slant range. In horizontal-range mode that slant range is the along-LOS distance of the sample, so elevation and wind hold stay consistent with LOS-range mode. MOA and MIL both use `atan` / `tan`.

## Drag

G1 and G7 tables are the JBM/BRL Cd versus Mach tables stored in `engine/drag-tables.js`. Interpolation is monotonic PCHIP in Mach. Mach outside the table is a hard failure.

BC application: sectional density / BC scales the standard Cd. Calculated air density is used directly. ICAO is the default BC reference. ASM / Metro converts a Standard Metro BC onto the ICAO basis. See `docs/build-decisions.md`.

## Atmosphere

Named formulas are in `docs/build-decisions.md`. ICAO standard mode is 15 °C, 1013.25 hPa, 0% humidity, labeled as a standard atmosphere. Station pressure is used as entered. Sea-level pressure is converted with altitude, and the result says so.

## Outputs

A successful result includes zero confirmation, the range table with the zero row, derived atmosphere, provenance, the calculated-estimate statement, and an omission statement. With ELR off, that statement is that spin drift and Coriolis are not included.

## Optional ELR physics

Spin drift uses Miller gyroscopic stability, including the atmosphere factor `((T°F + 460) / 519) × (29.92 / station inHg)`, and the Litz drift approximation. Coriolis integrates `-2 Ω × v` and includes the vertical Eötvös term. When Coriolis is enabled, zeroing uses the same Coriolis model so the confirmed zero and the table zero row agree. Formulas are recorded in `docs/build-decisions.md`. Truing solves muzzle velocity or BC by bisection against this same engine.

A failed zero solve, failed integration, or uncovered Mach range returns an error and no table.
