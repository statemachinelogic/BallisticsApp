# Reference cases

These cases check that engine version 1.2.0 matches named independent references. Level-fire drop, velocity, and time of flight remain within the recorded tolerances. Inclined fire uses a level zero and altitude-varying atmosphere. The inclined check compares Engine 1.2.0 with py-ballisticcalc 3.1.1 using the same level-zero then look-angle convention. The tolerances measure agreement with those references. They are not a promise about a real rifle.

## Sources

1. **py-ballisticcalc** (LGPL library, used only as an external reference solver, not shipped in this product). Same G1 and G7 Cd tables as this engine: the stored JBM/BRL rows match py-ballisticcalc `TableG1` and `TableG7` exactly. Captured outputs are in `tests/fixtures/pbc-reference.json`.
2. **py-ballisticcalc 3.1.1 inclined recapture**: same .308 168 gr G1 load, level zero at 100 yd, then a 30° look angle. Line-of-sight samples are in `tests/fixtures/pbc-inclined-1.1.0.json`.
3. **Round 2 live solvers** for the S1–S12 golden cases in `tests/golden.test.js`: ShootersCalculator.com, BallisticCalculator.com, ZimaBallistics, and Berger Bullets.
4. **Engine self-checks**: zero drop, unit change, repeat runs, drag-table rows, and atmosphere formulas named in `docs/build-decisions.md`.

Common load used with py-ballisticcalc unless a case says otherwise:

- 0.308 in, 168 gr
- G1 BC 0.475 or G7 BC 0.223
- Muzzle velocity 823 m/s
- Sight height 1.5 in
- Zero 100 yards
- ICAO-like firing-point atmosphere: 15 °C, 1013.25 hPa, 0% humidity

py-ballisticcalc wind direction 270° is wind from the right, matching this engine’s 90°. py-ballisticcalc wind direction 180° is a headwind, matching this engine’s 0°.

py-ballisticcalc varies density with altitude during flight. Engine 1.2.0 also varies density and speed of sound with height, using ICAO lapse from the firing-point atmosphere. Inclined fire uses a level zero, then rotates the bore by the shooting angle.

## Recorded tolerances

Set after the cases were run.

| Case | Drop | Velocity | Time of flight | Other |
| --- | --- | --- | --- | --- |
| Level zero | 0.01 in at the zero range | — | — | Zero confirmation must pass |
| G1 level | 0.05 in | 0.5 ft/s | 0.002 s | Ranges 100–500 yd |
| G7 level | 0.05 in | 0.5 ft/s | 0.002 s | Ranges 100–500 yd |
| Crosswind from the right, 10 mph | 0.05 in | 0.5 ft/s | 0.002 s | Windage magnitude 0.05 in |
| Headwind 10 mph | 0.05 in | 0.5 ft/s | 0.002 s | |
| Inclined 30°, line-of-sight range | 0.10 in | 0.5 ft/s | 0.002 s | Compared with py-ballisticcalc 3.1.1 level-zero + 30° look angle |
| Nonstandard atmosphere, 30 °C, 900 hPa, 40% RH | 0.10 in | 2.0 ft/s | 0.002 s | Formula differences between the two solvers |
| Sea-level conversion | — | — | — | Station pressure matches the named ICAO conversion within 1 Pa |
| Unit change | 1e-9 m on drop | 1e-9 m/s | 1e-12 s | Same physical inputs in different display units |
| Repeat run | exact | exact | exact | Same engine version |

Observed differences at 500 yards when the cases were recorded:

- G1 level: drop 0.0017 in, velocity 0.091 ft/s
- G7 level: drop 0.0014 in, velocity 0.025 ft/s
- Crosswind: windage 0.0022 in
- Headwind: drop 0.0017 in, velocity 0.090 ft/s
- Inclined 30°, Engine 1.1.0 vs py-ballisticcalc 3.1.1 at 500 yd: drop 0.089 in, velocity 0.051 ft/s
- Engine 1.1.0 inclined drop at 100/200/300/400/500 yd: −0.536, 2.423, 10.965, 26.042, 48.808 in
- Nonstandard atmosphere: drop 0.028 in, velocity 1.06 ft/s
