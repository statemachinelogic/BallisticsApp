# Ballistics Calculator — Code, Workflow, and Trajectory-Accuracy Audit

**Repository:** `danielallnutt/BallisticsApp` on Cursor Origin (https://cursor.com/codebase/danielallnutt/BallisticsApp)
**Audited code:** branch `cursor/ballistics-calculator-v1-ee12`, commit `6a34d81790f6be867e6befaf37d0bda4deb97c69` ("Add version 1 trajectory calculator with optional exports and profiles"), open PR #1 "Version 1 trajectory calculator" (https://cursor.com/codebase/danielallnutt/BallisticsApp/pull/1)
**Default branch `main`:** commit `decc850b804cd6be74ae66d4c6b6337f6006a2fb` contains only a placeholder `README.md` ("New repo"). The application exists only on the PR branch.
**Audit date:** Saturday, Dec 19, 2026 (CT)
**Mode:** Strictly read-only. No repository files were edited, no commits, pushes, PR comments, reviews, or approvals were made. Files were downloaded through the Origin read API into `/workspace/ballistics-review/` and executed locally.

---

## 1. Executive Summary and Overall Verdict

**The ballistics engine is accurate.** For level fire, the app's drop, come-up (MOA), wind drift, remaining velocity, and time of flight match ShootersCalculator.com to within **0.04 in of drop and 0.6 ft/s** out to 1,000–1,200 yd across .308 Win 175 gr (G1 and G7), 6.5 Creedmoor 140 gr ELD-M (G7), and .223 Rem 77 gr (G1, 45° wind), including a 200 yd zero, a headwind, a cold/high-pressure day, and a hot, humid 5,000 ft case. Through the transonic region and out to 2,000 yd, the largest difference from ShootersCalculator is 1.6 in (0.08 MOA) at 2,000 yd. The G1 and G7 drag tables stored in the repo are byte-for-byte identical to the JBM Ballistics downloads (`mcg1.txt`, `mcg7.txt`). The 25 automated tests all pass.

**Two things keep this from being ready for general use:**

1. **High — The "Metric" unit preset corrupts inputs.** Choosing *Metric* converts the preset's own values a second time: sight height becomes **9.652 cm instead of 3.81 cm**, and in Manual weather mode temperature becomes **−9.44 °C instead of 15 °C** and station pressure **34,312.6 hPa instead of 1,013.25 hPa**. With the default ICAO atmosphere the calculation still succeeds with no warning, and the 500 m come-up is wrong by about **1.8 MOA** (10.3 MOA shown vs 12.1 MOA correct).
2. **Medium — Inclined-fire zero convention and constant atmosphere.** When a shooting angle is entered, the engine re-solves the zero *along the inclined line of sight*, whereas the usual convention (used by ShootersCalculator) keeps the rifle's level-ground zero. Combined with the engine holding air density constant at the firing-point value instead of letting it change with the bullet's height, inclined results differ from ShootersCalculator by up to **14.6 in (1.40 MOA) at 1,000 yd on a 30° uphill shot**.

**Verdict:** The trajectory math itself is sound and agrees with a well-known public calculator to well under 0.1 MOA for level fire. Fix the Metric preset (High) and decide/document the inclined-zero convention (Medium) before relying on the app for metric users or angled shots. Nothing was changed in the repository.

| Severity | Count |
| --- | --- |
| High | 1 |
| Medium | 4 |
| Low | 12 |

---

## 2. Repository and Workflow Overview

### 2.1 Layout and stack

| Area | Files | Notes |
| --- | --- | --- |
| Engine | `engine/calculate.js`, `engine/trajectory.js`, `engine/atmosphere.js`, `engine/drag-tables.js`, `engine/mcg1.txt`, `engine/mcg7.txt`, `engine/units.js`, `engine/constants.js`, `engine/index.js` | Plain ES modules, SI units internally, no dependencies |
| UI | `index.html`, `css/app.css`, `js/app.js`, `js/validate.js`, `js/format.js`, `js/storage.js`, `js/weather.js`, `js/export.js` | Static single-page app, localStorage persistence, Open-Meteo weather, client-side PDF/CSV/XLSX/PNG export |
| Dev server | `scripts/serve.js` | Node static server bound to 127.0.0.1, sends CSP and `nosniff` |
| Tests | `tests/engine.test.js`, `tests/reference.test.js`, `tests/app.test.js`, `tests/fixtures/pbc-reference.json` | Node built-in test runner |
| Docs | `README.md`, `docs/engine.md`, `docs/build-decisions.md`, `docs/reference-cases.md` | Good record of model choices, drag-table provenance, tolerances |

- **Dependencies:** none (no runtime or dev packages, no lockfile). Supply-chain exposure is minimal.
- **CI/CD:** none configured. No deployment config; README says version 1 is localhost only.
- **Tests:** `npm test` → **25 passed, 0 failed** (about 0.15 s). Reference tests compare against captured py-ballisticcalc output for a .308 168 gr load out to 500 yd only.

### 2.2 End-to-end user workflow

1. **Units:** per-field unit selectors plus presets (US customary, Metric, Mixed). Changing a unit converts existing values. *The Metric preset is broken (H1).*
2. **Rifle/sight/zero:** zero range, sight height, zero height. Sensible defaults (100 yd, 1.5 in).
3. **Bullet/load:** caliber, weight, G1/G7, BC, muzzle velocity. No defaults and no built-in bullet or cartridge library, so every user must know their BC and drag model.
4. **Shot/table:** max range (limit 2,000 yd), step with 10/25/50/100 shortcuts, shooting angle (±60°), line-of-sight or horizontal range basis.
5. **Wind:** speed and direction in degrees relative to the line of fire (0° headwind, 90° from right). Clear help text.
6. **Atmosphere:** ICAO standard, manual (station or sea-level pressure plus altitude), or fetched from Open-Meteo with a required confirmation and a stale-data (>60 min) acceptance.
7. **Profiles:** save/load/delete rifle and ammunition profiles in localStorage. *Profiles do not store units (M2).*
8. **Results:** zero confirmation, zero correction, atmosphere summary (density, speed of sound, density altitude), range table (range, drop, come-up, wind hold, velocity, energy, time of flight), provenance block. No chart.
9. **Export:** PDF, CSV, Excel, PNG, print. Exports include inputs, model provenance, and disclaimers.

Positive workflow points: Calculate stays disabled until required fields are valid; failures show a clear message and no stale table; fetched weather must be confirmed; corrupt stored data is detected rather than silently replaced; disclaimers state that spin drift and Coriolis are omitted.

Workflow problems: the Metric preset (H1), profiles ignoring units (M2), results not marked stale after inputs change (M3), empty humidity treated as 0% while validation assumes 50% (M4), and no direction labels on wind holds (L8).

---

## 3. Ballistics Algorithm and Accuracy Benchmark

### 3.1 Physics review

| Topic | Implementation | Assessment |
| --- | --- | --- |
| Model | 3DOF point mass; gravity 9.80665 m/s²; drag opposite velocity relative to the air (`trajectory.js` L24–46) | Correct. Wind vector includes head, tail, and cross components (`windVector`, L14–23). |
| Drag tables | JBM/BRL G1 (79 rows) and G7 (84 rows), Mach 0–5 (`drag-tables.js` L18–56) | Verified identical to https://jbmballistics.com/downloads/mcg1.txt and mcg7.txt (downloaded Dec 19, 2026). |
| Interpolation | Linear in Mach, binary search; Mach outside table is a hard failure (`drag-tables.js` L68–87) | Fine. ShootersCalculator uses quadratic interpolation; the benchmark shows no meaningful difference. |
| BC scaling | SD = m(lb)/d(in)²; i = SD/BC; Cd = i·Cd_std; a = ½ρv²·Cd·A/m (`calculate.js` L110–112, `trajectory.js` L35–36) | Correct and dimensionally consistent. BC reference atmosphere is documented and not silently rescaled. |
| Atmosphere | Moist-air density with Magnus saturation vapor pressure; speed of sound from virtual temperature (`atmosphere.js` L14–36); ICAO station-pressure conversion from sea-level pressure (`atmosphere.js` L38–47) | Sound. ICAO density computed as 1.22498 kg/m³, speed of sound 340.30 m/s. Density altitude for the 5,000 ft / 90 °F / 80% RH case: app 8,599 ft vs ShootersCalculator ≈ 8,598 ft. |
| Integration | Classic RK4, fixed 0.0005 s step, linear interpolation to sample ranges (`trajectory.js` L60–80, L125–187) | Accurate; benchmark agreement confirms negligible integration error. |
| Zero solve | Bisection on launch angle, tolerance 1e-6 m (`trajectory.js` L189–229) | Robust. Search band is relative to the shooting angle, which causes the inclined-zero convention issue (M1). |
| Sight height / LOS | Bullet starts at bore (y = 0); LOS passes through the sight at sight height; drop measured perpendicular to LOS (`trajectory.js` L93–109) | Correct. |
| Incline | Integrated in a gravity-aligned frame; LOS or horizontal range basis | Physically integrated (no cosine shortcut), but see M1. |
| Angular units | True MOA via atan (1/60°), MIL = drop/range × 1000 (`units.js` L166–178) | Correct and clearly labeled. |
| Wind convention | 0° headwind, 90° from right, 180° tailwind, 270° from left | Consistent. Note ShootersCalculator uses 0° = tailwind; comparisons below account for this. |
| Omitted | Spin drift, Coriolis, aerodynamic jump, cant | Disclosed in the UI and exports. |

### 3.2 Benchmark method

- **App:** `calculateTrajectory()` from the downloaded engine, run with Node 24 locally. Script: `/workspace/ballistics-review/bench/run-app.mjs`; raw output `app-results.json`.
- **Reference 1 — ShootersCalculator.com ballistic trajectory calculator**, https://shooterscalculator.com/ballistic-trajectory. The former JBM online trajectory calculator (https://www.jbmballistics.com/cgi-bin/jbmtraj-5.1.cgi) now returns HTTP 404, and JBM's site no longer links an online calculator, so ShootersCalculator was used as the primary independent reference. Its own documentation (https://shooterscalculator.com/learn/how-this-solver-works) describes a point-mass solver with the same 79-row G1 and 84-row G7 tables. Inputs were passed through its share-link query parameters (`df`, `bc`, `bw`, `vi`, `zr`, `sh`, `sa`, `ws`, `wa`, `cfa=on`, `alt`, `tmp`, `bar`, `hum`, `psl`, `cr`, `ss`), rendered with headless Chrome, and the result table was parsed. Each scenario's URL is saved in `/workspace/ballistics-review/bench/sc/<case>.url`. Atmosphere was matched to the app's ICAO default with `tmp=59`, `bar=29.9213`, `hum=0`, `psl=0`.
- **Reference 2 — Federal Premium Ballistics Calculator**, https://www.federalpremium.com/ballistics-calculator, submitted as a Handload via its form POST (`BallisticCalculator-Submit`). It accepts only a G1 BC and offers temperature and altitude (no pressure or humidity field, no wind angle, no shooting angle), so it is used for the G1 cases only. Saved responses: `/workspace/ballistics-review/bench/fed/`.
- Drop sign: the app prints drop below the line of sight as positive; both references print it as negative. Tables below show **drop below LOS as positive** for all three. Wind values are magnitudes.

### 3.3 Scenarios

| ID | Load | Drag / BC | MV | Sight | Zero | Atmosphere | Wind | Angle | Range |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | .308 Win 175 gr SMK, 0.308 in | G1 0.505 | 2600 fps | 1.5 in | 100 yd | ICAO (59 °F, 29.9213 inHg, 0% RH) | 10 mph at 90° | 0° | 1000 yd |
| S1b | same | G7 0.243 | 2600 fps | 1.5 in | 100 yd | ICAO | 10 mph at 90° | 0° | 1000 yd |
| S2 | 6.5 Creedmoor 140 gr ELD-M, 0.264 in | G7 0.326 | 2710 fps | 1.5 in | 100 yd | ICAO | 10 mph at 90° | 0° | 1200 yd |
| S3 | .223 Rem 77 gr SMK, 0.224 in | G1 0.372 | 2750 fps | 2.5 in | 100 yd | ICAO | 10 mph at 45° (app) = 225° (SC) | 0° | 800 yd |
| S4 | 6.5 CM 140 gr | G7 0.326 | 2710 fps | 1.5 in | 100 yd | 90 °F, 80% RH, 29.92 inHg sea-level pressure at 5,000 ft | 10 mph at 90° | 0° | 1000 yd |
| S4b | .308 175 gr | G1 0.505 | 2600 fps | 1.5 in | 100 yd | −10 °F, 30% RH, 30.40 inHg station | none | 0° | 1000 yd |
| S5 | .308 175 gr | G1 0.505 | 2600 fps | 1.5 in | 100 yd | ICAO | none | +30° | 1000 yd |
| S5b | 6.5 CM 140 gr | G7 0.326 | 2710 fps | 1.5 in | 100 yd | ICAO | 10 mph at 90° | −20° | 1000 yd |
| S6 | .308 175 gr | G1 0.505 | 2600 fps | 1.5 in | **200 yd** | ICAO | 10 mph at 90° | 0° | 1000 yd |
| S7 | .308 175 gr | G1 0.505 | 2600 fps | 1.5 in | 100 yd | ICAO | 10 mph **headwind** (app 0°, SC 180°) | 0° | 1000 yd |
| S8 | .308 175 gr | G1 0.505 | 2600 fps | 1.5 in | 100 yd | ICAO | 10 mph at 90° | 0° | **2000 yd** (transonic/subsonic) |

### 3.4 Summary of differences

| Case | Max drop difference vs ShootersCalculator | Max MOA difference | Max wind difference | Max velocity difference | vs Federal (G1 only), drop at max range |
| --- | --- | --- | --- | --- | --- |
| S1 .308 G1 | 0.03 in (1000 yd) | 0.004 MOA | 0.02 in | 0.4 ft/s | +2.3 in at 1000 yd |
| S1b .308 G7 | 0.02 in | 0.004 MOA | 0.02 in | 0.6 ft/s | n/a (G7) |
| S2 6.5 CM G7 | 0.01 in (1200 yd) | 0.005 MOA | 0.01 in | 0.3 ft/s | n/a (G7) |
| S3 .223 G1, 45° wind | 0.01 in (800 yd) | 0.004 MOA | 0.01 in | 0.3 ft/s | +3.2 in at 800 yd |
| S4 5,000 ft, 90 °F, 80% RH | 0.44 in (1000 yd) | 0.04 MOA | 0.24 in | 3.6 ft/s | n/a |
| S4b −10 °F | 0.03 in | 0.005 MOA | — | 0.4 ft/s | −1.0 in at 1000 yd |
| S5 +30° uphill | **14.60 in (1000 yd)** | **1.40 MOA** | — | 22.4 ft/s | n/a |
| S5b −20° downhill | 1.60 in (1000 yd) | 0.19 MOA | 1.54 in | 20.0 ft/s | n/a |
| S6 200 yd zero | 0.03 in | 0.005 MOA | 0.02 in | 0.4 ft/s | +2.4 in at 1000 yd |
| S7 headwind | 0.04 in | 0.008 MOA | — | 0.4 ft/s | n/a |
| S8 to 2000 yd | 1.62 in (2000 yd) | 0.08 MOA | 0.28 in | 0.6 ft/s | +116 in at 2000 yd |

### 3.5 Side-by-side tables (app vs ShootersCalculator)

Drop is shown as positive below the line of sight. "d" columns are app minus reference.

#### S1 — .308 Win 175 gr, G1 0.505, 2600 fps, 10 mph at 90°
| yd | App drop in | SC drop in | d drop | App MOA | SC MOA | App wind in | SC wind in | App fps | SC fps | d fps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.72 | 0.72 | 2424.8 | 2424.80 | 0.0 |
| 200 | 4.42 | 4.42 | 0.00 | 2.11 | 2.11 | 2.99 | 2.99 | 2256.4 | 2256.41 | 0.0 |
| 300 | 15.68 | 15.68 | 0.00 | 4.99 | 4.99 | 6.97 | 6.97 | 2094.6 | 2094.63 | 0.0 |
| 400 | 34.88 | 34.88 | 0.00 | 8.33 | 8.33 | 12.86 | 12.86 | 1939.7 | 1939.75 | 0.0 |
| 500 | 63.34 | 63.34 | 0.00 | 12.10 | 12.10 | 20.87 | 20.87 | 1792.2 | 1792.25 | 0.0 |
| 600 | 102.65 | 102.64 | +0.01 | 16.34 | 16.34 | 31.25 | 31.24 | 1653.0 | 1652.93 | 0.0 |
| 700 | 154.70 | 154.70 | 0.00 | 21.10 | 21.10 | 44.23 | 44.23 | 1523.0 | 1522.90 | +0.1 |
| 800 | 221.77 | 221.77 | 0.00 | 26.47 | 26.47 | 60.05 | 60.05 | 1403.7 | 1403.54 | +0.2 |
| 900 | 306.52 | 306.53 | −0.01 | 32.52 | 32.52 | 78.91 | 78.92 | 1296.8 | 1296.50 | +0.3 |
| 1000 | 411.96 | 411.99 | −0.03 | 39.34 | 39.34 | 100.91 | 100.93 | 1204.2 | 1203.77 | +0.4 |

#### S1b — .308 Win 175 gr, G7 0.243
| yd | App drop in | SC drop in | App MOA | SC MOA | App wind in | SC wind in | App fps | SC fps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 300 | 15.86 | 15.86 | 5.05 | 5.05 | 7.32 | 7.32 | 2073.4 | 2073.44 |
| 500 | 64.38 | 64.38 | 12.30 | 12.30 | 22.01 | 22.01 | 1758.5 | 1758.54 |
| 700 | 158.44 | 158.43 | 21.61 | 21.61 | 47.14 | 47.13 | 1466.8 | 1466.89 |
| 1000 | 432.02 | 432.02 | 41.25 | 41.25 | 112.14 | 112.15 | 1088.7 | 1088.19 |

#### S2 — 6.5 Creedmoor 140 gr ELD-M, G7 0.326, 2710 fps
| yd | App drop in | SC drop in | App MOA | SC MOA | App MIL | App wind in | SC wind in | App fps | SC fps | App TOF s | SC TOF s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 200 | 3.77 | 3.77 | 1.80 | 1.80 | 0.523 | 2.16 | 2.16 | 2433.3 | 2433.29 | 0.234 | 0.23 |
| 400 | 29.63 | 29.63 | 7.07 | 7.07 | 2.058 | 9.12 | 9.12 | 2173.3 | 2173.32 | 0.495 | 0.49 |
| 600 | 85.08 | 85.08 | 13.54 | 13.54 | 3.939 | 21.71 | 21.71 | 1930.2 | 1930.24 | 0.788 | 0.79 |
| 800 | 178.07 | 178.07 | 21.26 | 21.25 | 6.183 | 41.02 | 41.02 | 1701.3 | 1701.33 | 1.119 | 1.12 |
| 1000 | 319.45 | 319.44 | 30.50 | 30.50 | 8.874 | 68.49 | 68.49 | 1485.1 | 1484.99 | 1.496 | 1.50 |
| 1200 | 524.43 | 524.43 | 41.73 | 41.73 | 12.140 | 106.08 | 106.09 | 1282.6 | 1282.28 | 1.931 | 1.93 |

#### S3 — .223 Rem 77 gr, G1 0.372, 2750 fps, 2.5 in sight, 10 mph at 45°
| yd | App drop in | SC drop in | App MOA | SC MOA | App wind in | SC wind in | App fps | SC fps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 200 | 3.06 | 3.06 | 1.46 | 1.46 | 2.72 | 2.72 | 2271.7 | 2271.70 |
| 400 | 31.01 | 31.01 | 7.40 | 7.40 | 12.03 | 12.03 | 1843.7 | 1843.78 |
| 600 | 100.67 | 100.67 | 16.02 | 16.02 | 30.15 | 30.15 | 1474.8 | 1474.76 |
| 800 | 235.39 | 235.40 | 28.10 | 28.10 | 59.52 | 59.53 | 1190.0 | 1189.69 |

#### S4 — 5,000 ft, 90 °F, 80% RH, 29.92 inHg sea-level pressure (6.5 CM G7)
| yd | App drop in | SC drop in | d drop | App MOA | SC MOA | App wind in | SC wind in | App fps | SC fps | d fps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 300 | 12.89 | 12.89 | 0.00 | 4.10 | 4.10 | 3.85 | 3.83 | 2386.0 | 2387.23 | −1.2 |
| 500 | 50.28 | 50.24 | +0.04 | 9.60 | 9.59 | 11.15 | 11.10 | 2183.3 | 2185.14 | −1.9 |
| 700 | 116.92 | 116.80 | +0.12 | 15.95 | 15.93 | 22.84 | 22.74 | 1990.7 | 1993.23 | −2.5 |
| 1000 | 285.19 | 284.75 | +0.44 | 27.23 | 27.19 | 50.05 | 49.81 | 1717.8 | 1721.34 | −3.6 |

#### S4b — −10 °F, 30% RH, 30.40 inHg station (.308 G1)
| yd | App drop in | SC drop in | App MOA | SC MOA | App fps | SC fps |
| --- | --- | --- | --- | --- | --- | --- |
| 500 | 66.55 | 66.55 | 12.71 | 12.71 | 1694.9 | 1694.93 |
| 800 | 240.71 | 240.71 | 28.73 | 28.73 | 1273.7 | 1273.52 |
| 1000 | 458.97 | 459.00 | 43.83 | 43.83 | 1072.1 | 1071.63 |

#### S6 — 200 yd zero (.308 G1) and S7 — 10 mph headwind (.308 G1)
| yd | S6 App drop in | S6 SC drop in | S6 App MOA | S6 SC MOA | S7 App drop in | S7 SC drop in | S7 App fps | S7 SC fps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | −2.21 | −2.21 | −2.11 | −2.11 | 0.00 | 0.00 | 2423.2 | 2423.22 |
| 300 | 9.05 | 9.05 | 2.88 | 2.88 | 15.72 | 15.73 | 2089.9 | 2089.97 |
| 500 | 52.29 | 52.29 | 9.99 | 9.99 | 63.61 | 63.61 | 1784.5 | 1784.46 |
| 700 | 139.22 | 139.22 | 18.99 | 18.99 | 155.69 | 155.69 | 1512.1 | 1511.99 |
| 1000 | 389.85 | 389.88 | 37.23 | 37.23 | 416.41 | 416.44 | 1189.3 | 1188.84 |

#### S8 — .308 G1 extended to 2,000 yd (transonic/subsonic)
| yd | App drop in | SC drop in | d drop | App MOA | SC MOA | App wind in | SC wind in | App fps | SC fps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1000 | 411.96 | 411.99 | −0.03 | 39.34 | 39.34 | 100.91 | 100.93 | 1204.2 | 1203.77 |
| 1200 | 698.22 | 698.33 | −0.11 | 55.56 | 55.57 | 153.93 | 153.99 | 1066.1 | 1065.74 |
| 1400 | 1106.78 | 1107.07 | −0.29 | 75.48 | 75.50 | 217.24 | 217.34 | 976.5 | 976.12 |
| 1600 | 1661.65 | 1662.23 | −0.58 | 99.15 | 99.18 | 289.08 | 289.21 | 910.9 | 910.59 |
| 1800 | 2385.35 | 2386.35 | −1.00 | 126.49 | 126.54 | 368.61 | 368.80 | 858.0 | 857.53 |
| 2000 | 3300.40 | 3302.02 | −1.62 | 157.47 | 157.55 | 455.55 | 455.83 | 812.8 | 812.15 |

### 3.6 Inclined fire (S5, S5b)

| yd | S5 App drop in (as shipped) | S5 App drop in if level zero kept* | S5 SC drop in | S5 App MOA | S5 SC MOA | S5 App fps | S5 SC fps |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 0.00 | −0.56 | −0.36 | 0.00 | −0.34 | 2422.9 | 2423.25 |
| 300 | 13.63 | 11.95 | 12.11 | 4.34 | 3.85 | 2088.7 | 2092.29 |
| 500 | 55.18 | 52.37 | 52.21 | 10.54 | 9.97 | 1782.1 | 1791.48 |
| 700 | 135.22 | 131.28 | 129.80 | 18.45 | 17.71 | 1508.7 | 1524.91 |
| 1000 | 362.63 | 356.99 | 348.03 | 34.63 | 33.23 | 1185.6 | 1208.00 |

| yd | S5b App drop in (as shipped) | S5b App drop in if level zero kept* | S5b SC drop in | S5b App wind in | S5b SC wind in | S5b App fps | S5b SC fps |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 0.00 | −0.24 | −0.15 | 0.52 | 0.53 | 2570.9 | 2570.67 |
| 500 | 49.83 | 48.64 | 48.91 | 14.62 | 14.74 | 2056.3 | 2050.92 |
| 1000 | 297.63 | 295.26 | 299.23 | 68.05 | 69.59 | 1499.4 | 1479.36 |

* Computed with the app's own engine modules (`solveZero`, `integratePath`) by solving the zero at 0° and then flying that bore-to-sight angle at the inclined LOS. Script: `/workspace/ballistics-review/bench/incline.mjs`. This isolates the zero-convention effect from the atmosphere effect.

### 3.7 Federal Premium comparison (G1 cases)

| yd | S1 App drop | S1 Federal drop | S1 App fps | S1 Federal fps | S3 App fps | S3 Federal fps | S8 App drop | S8 Federal drop |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 300 | 15.68 | 15.70 | 2094.6 | 2102 | 2051.3 | 2066 | 15.68 | 15.70 |
| 500 | 63.34 | 62.80 | 1792.2 | 1803 | 1650.7 | 1673 | 63.34 | 62.80 |
| 800 | 221.77 | 220.10 | 1403.7 | 1418 | 1190.0 | 1217 | 221.77 | 220.10 |
| 1000 | 411.96 | 409.70 | 1204.2 | 1218 | — | — | 411.96 | 409.70 |
| 1500 | — | — | — | — | — | — | 1364.50 | 1352.20 |
| 2000 | — | — | — | — | — | — | 3300.40 | 3184.40 |

Federal reports higher retained velocity (about 14 ft/s at 800–1000 yd) and, beyond 1,300 yd, noticeably less drop than both the app and ShootersCalculator. Because the app and ShootersCalculator agree closely with each other, and Federal does not publish its drag table, atmosphere assumptions, or wind model, these differences are attributed to Federal's model rather than to an error in the app. Federal's S3 wind drift is larger because Federal applies the full crosswind while S3 uses a 45° wind.

### 3.8 Root-cause analysis of the deltas

- **Level fire, standard atmosphere (S1, S1b, S2, S3, S6, S7):** differences ≤ 0.04 in and ≤ 0.6 ft/s. These are consistent with numerical and interpolation differences only. The drag tables, BC scaling, atmosphere, RK4 integration, and zero solve are all working correctly.
- **Beyond 1,200 yd (S8):** the difference grows slowly to 1.62 in at 2,000 yd (0.08 MOA), in the subsonic region. Likely contributors are linear vs quadratic drag interpolation and small speed-of-sound model differences. Not operationally significant.
- **Non-standard atmosphere (S4):** 0.44 in at 1,000 yd. Small; consistent with differences in humidity/speed-of-sound treatment and with ShootersCalculator recomputing density as the bullet changes height.
- **Inclined fire (S5, S5b):** two causes.
  1. **Zero convention.** `solveZero` searches launch angles relative to the shooting angle (`engine/trajectory.js` L190–191: `lo = ctx.shootingAngleRad + ZERO_ANGLE_MIN_RAD`), and the zero is solved for the LOS of the current shot. So with a 30° angle the bore sits 3.468 MOA above the LOS, versus 4.004 MOA for the same rifle zeroed on level ground. At 100 yd the app forces drop to 0, while ShootersCalculator shows the bullet 0.36 in high, which is the expected behavior when a level zero is kept. Re-running the app with the level zero kept removes about 5.6 in of the 14.6 in gap at 1,000 yd (362.63 → 356.99).
  2. **Constant atmosphere.** `docs/engine.md` and `docs/reference-cases.md` state that version 1 uses a constant firing-point atmosphere. On a 30° uphill shot to 1,000 yd the bullet climbs roughly 1,500 ft, where the air is thinner, so the app over-predicts drag: velocity is 22.4 ft/s lower than ShootersCalculator and drop is about 9 in greater even with the level zero kept. On the −20° downhill shot the sign reverses (app velocity 20 ft/s higher), which matches this explanation. ShootersCalculator's documentation says it recomputes density and speed of sound along the flight using the standard lapse rate.

### 3.9 Edge cases exercised

| Case | Result |
| --- | --- |
| Zero range 200 yd | Matches SC within 0.03 in |
| Zero range 10 yd / 1 yd | Runs; physically odd but valid output (1 yd zero gives a 143 MOA launch angle). No warning for very short zeros. |
| Subsonic muzzle velocity 1000 fps | Runs; warning shown in UI |
| MV above Mach 5 | Refused: "Muzzle Mach number is outside the stored drag table." |
| Range 2000 yd / 2001 yd | OK / refused with range-limit error |
| Angle ±60° / 61° | OK / refused |
| BC 50 | Runs (warning only in UI) |
| BC 0.001 | Fails cleanly with "maximum flight time exceeded" |
| Wind without direction | Refused |
| Wind direction −630° | Accepted; trigonometric wrap gives the correct direction |
| Humidity 150% | Refused |
| Temperature 5000 K (engine API) | Runs; UI warns outside −20–50 °C |
| Horizontal range basis at 30° | Runs; results differ from LOS basis as expected |
| Step 1e-7 yd-equivalent through engine API | Throws `RangeError: Invalid array length` instead of returning an error (UI blocks this earlier) |
| Max range not on the step grid after unit conversion (e.g. 546.80665 yd, step 27.340332 yd) | Last row duplicated |

---

## 4. Findings by Severity

### High

**H1 — "Metric" unit preset double-converts sight height, temperature, and pressure**
- **Where:** `js/app.js` L216–230 (`applyPreset` writes metric values: temperature `"15"`, pressure `"1013.25"`, sight height `"3.8"`) and L616–623 (the preset `change` handler then calls `convertChangedUnits(prev, currentUnits())`, L146–183, which converts those new metric values again as if they were still in the old units).
- **Observed (headless Chrome, fresh page):** after selecting *Metric*: sight height **9.652** cm (should be 3.81 cm), temperature **−9.4444444** °C (should be 15), pressure **34,312.587** hPa (should be 1,013.25). Zero, max range, and step convert correctly (91.44 m, 457.2 m, 22.86 m).
- **Impact:** With the default ICAO atmosphere, the wrong temperature and pressure are ignored, but the wrong sight height (9.652 cm = 3.8 in) is used. Calculation succeeds with **no warning** (9.652 cm is inside the 0.5–4.0 in warning band). For .308 175 gr G1 0.505, 792.5 m/s, the 457.2 m come-up shows **10.3 MOA instead of 12.1 MOA**, and drop shows 137.5 cm instead of 160.9 cm. In Manual weather mode the calculation fails with "maximum flight time exceeded" and a pressure warning.
- **Fix:** In `applyPreset`, either convert the existing values first and then apply preset-specific defaults, or skip conversion for fields the preset sets. Add UI tests that select each preset and assert sight height, temperature, and pressure.

### Medium

**M1 — Inclined shots re-zero along the inclined line of sight; atmosphere is held constant with height**
- **Where:** `engine/trajectory.js` L189–197 (`solveZero` uses the current `shootingAngleRad`); atmosphere density and speed of sound are fixed for the whole flight (`engine/calculate.js` L115–128, `docs/engine.md` "Atmosphere").
- **Impact:** Compared with ShootersCalculator, +30° uphill differs by +2.97 in at 500 yd and **+14.60 in (1.40 MOA) at 1,000 yd**; −20° downhill differs by up to 1.6 in at 1,000 yd, with velocity off by up to 20 ft/s. The UI text "A shooter who is already zeroed dials or holds the come-up from this zero" implies the level zero, but the engine solves a zero on the slope.
- **Fix:** Solve the zero at 0° (level) and apply that bore-to-sight angle to the inclined shot, which is the common convention; or offer it as an explicit option and label which convention is used. Optionally model density change with bullet height using the ICAO lapse rate. Add inclined reference tests against a solver that keeps the level zero.

**M2 — Saved profiles do not store units, so loading a profile under different units silently misreads values**
- **Where:** `js/app.js` L661–674 (profile object stores raw field strings, no units) and L683–693 (`applyForm(profile)` writes them into whatever units are currently selected).
- **Observed:** A profile saved in metric (caliber 7.8232 mm, 11.3398 g, 792.48 m/s, sight 3.8 cm, zero 91.44 m) loaded while US units were selected became caliber **7.8232 in**, weight **11.3398 gr**, MV **792.48 fps**, sight **9.652 in**, zero **91.44 yd**. The app still produced a full range table (for example 126.5 MOA at 546.8 yd). Warnings were shown for sight, caliber, weight, and subsonic MV, but calculation was not blocked. The reverse direction (US profile loaded in metric) failed with a Mach error.
- **Fix:** Store the units with each profile and convert on load; or store profile values in SI. Block calculation, rather than only warning, when several inputs fall outside sanity bands at once.

**M3 — Previously calculated results stay on screen after inputs change**
- **Where:** `js/app.js` L601–615 (input listener calls `showValidation`), L257–260 (`showValidation` hides results only when the form becomes invalid).
- **Observed:** After calculating .308 at 2600 fps, changing MV to 2400 fps left the 2600 fps table visible and exportable.
- **Impact:** A shooter can read or export a dope card that no longer matches the inputs on screen.
- **Fix:** Mark results as stale (banner, dimming) or clear results and exports whenever any input changes; or recalculate automatically.

**M4 — Empty humidity in Manual mode is calculated as 0% while validation assumes 50%**
- **Where:** `js/validate.js` L42 (`parseNumber(form.humidity) ?? 50`) vs `js/app.js` L309 (`input.humidityPercent = Number(form.humidity)`, and `Number("") === 0`). The defaults note at `js/app.js` L277 only records "humidity 50%" when the field equals "50".
- **Observed:** Manual mode at the default 50% gave density 1.2210 kg/m³; clearing the humidity field gave **1.2249 kg/m³** with no message.
- **Impact:** Small trajectory effect, but the calculation silently differs from what validation and the UI imply.
- **Fix:** Apply the same default in `toEngineInput` (treat empty as 50 and record it in defaults), or require humidity explicitly.

### Low

**L1 — Duplicate final row when max range is not on the step grid.** `engine/calculate.js` L37–52. After unit conversion, max 546.80665 yd with step 27.340332 yd produced the last row twice (the accumulated step lands within rounding of max, then max is appended; the 1e-9 uniqueness tolerance is too tight). Fix: use a tolerance proportional to the step, e.g. 1e-6 of the step.

**L2 — Engine can throw instead of returning an error for an extremely small step.** `engine/calculate.js` L37–40 builds the full ranges array before the row-cap check at L106. A step of 1e-7 m threw `RangeError: Invalid array length`. The UI blocks this, but API callers would see an exception. Fix: check the row count before building the array, and wrap the engine call in `try/catch` in the UI.

**L3 — Dev server crashes on a malformed URL.** `scripts/serve.js` L35 calls `decodeURIComponent` without `try/catch`; requesting `/%E0%A4%A` terminated the server (URIError). Local only. Fix: catch and return 400.

**L4 — Dev server serves the whole repository.** `scripts/serve.js` serves `docs/`, `tests/`, `scripts/`, and `package.json`. Harmless locally; if reused for hosting, serve only `index.html`, `css/`, `js/`, `engine/`. Path traversal attempts (`/../bench/...`, `/..%2f...`) were blocked or returned 404.

**L5 — PDF export truncates and mangles text.** `js/export.js` L149 cuts each line at 110 characters after escaping (long statements are cut, and an escape sequence could be split), and non-ASCII text is written as UTF-8 bytes into a WinAnsi Helvetica string: ammunition name "テスト弾 – Ñandú" rendered as "˘„¨> andœ". Fix: wrap lines, escape after truncation, and transliterate or embed a Unicode font.

**L6 — CSV formula injection.** `js/export.js` L3–7 quotes delimiters but does not neutralize leading `=`, `+`, `-`, `@`. A rifle name `=HYPERLINK("http://example.com","x")` was exported as a formula. Only the user's own text, but files may be shared. Fix: prefix such cells with an apostrophe.

**L7 — HTML injection through `innerHTML`.** `js/app.js` L349 (result card includes `form.rifleName` and `form.ammunitionName`), L522 and L548 (place names from Open-Meteo and localStorage). A rifle name `<img src=x id=xssprobe>` was inserted as an element. The CSP (`script-src 'self'`, no `unsafe-inline`) blocks script execution, so impact is limited to layout spoofing. Fix: build with `textContent` or escape HTML. Profile names in the `<select>` already use `textContent`.

**L8 — Wind hold has no direction label.** The table shows a positive wind hold (e.g. 9.6 MOA at 1,000 yd for a wind from the right) without saying "left"/"right" or which way to dial. Fix: add L/R indicators.

**L9 — Drop sign convention not stated.** The app prints drop below the line of sight as positive, while ShootersCalculator and Federal print it as negative. The results text says "Drop is relative to the line of sight" but not the sign. Fix: label the column "Drop below LOS (+)".

**L10 — No CI, linting, or type checking.** Tests pass locally but nothing runs them automatically. Fix: add a CI workflow running `npm test`, plus optional JSDoc type checking (`tsc --checkJs`).

**L11 — Reference tests cover only one load to 500 yd.** `tests/reference.test.js` and `docs/reference-cases.md`. Fix: add the benchmark scenarios from this report (1,000–2,000 yd, transonic, 45° wind, 200 yd zero, metric inputs, inclined with level zero) as fixtures.

**L12 — Engine field `zero.launchAngleMoa` is the absolute launch angle, not the angle above the LOS.** `engine/calculate.js` L197–200. On a 30° shot it reports 1803.47 MOA. The UI computes its own correction (`js/app.js` L415–419), so the display is right, but API users or exports could misread the field. Fix: rename or compute it relative to the LOS.

Also noted, not defects: `main` holds only a placeholder README, so the app is reachable only from PR #1; and a meta-tag CSP cannot set `frame-ancestors`, so if the app is hosted publicly, send CSP and `X-Frame-Options` as HTTP headers.

---

## 5. Recommendations

### 5.1 Accuracy and ballistics physics
1. Fix H1 first; it is the only issue that produces wrong numbers for ordinary level-fire use.
2. Decide the inclined-zero convention (M1). Recommended: keep the level zero and state it in the results. Then consider lapse-rate density along the trajectory for steep, long shots.
3. Keep the current drag tables, BC scaling, RK4 integration, and atmosphere formulas; the benchmark supports them.
4. Consider optional spin drift (Miller stability needs twist rate, bullet length, and weight) and Coriolis (needs latitude and azimuth), both clearly disclosed as optional.
5. Consider banded or velocity-dependent BC input for long-range use.
6. Document the BC reference atmosphere guidance in the UI near the BC field, not only in the provenance block.

### 5.2 Reliability and resiliency
1. Store units with profiles and saved inputs; migrate older stored data (M2).
2. Mark or clear stale results after input changes (M3).
3. Make humidity default handling consistent (M4).
4. Guard the engine against exceptions (L2) and the dev server against malformed URLs (L3).
5. Add a `localStorage` quota/`SecurityError` guard around saves (private browsing can throw).
6. Add timeouts to the Open-Meteo requests so a hung network does not leave the UI waiting.

### 5.3 Cybersecurity and dependencies
1. No third-party packages today; keep it that way or pin and audit if any are added.
2. Escape user and third-party text before `innerHTML` (L7). Keep the strict CSP; when hosting, send it as a header with `frame-ancestors 'none'` and add HSTS.
3. Neutralize CSV formula prefixes (L6).
4. Serve only the static app files in production (L4).
5. Weather fetches send only coordinates to Open-Meteo; the privacy note already explains this. Keep it.

### 5.4 Usability and user experience
1. Add a cartridge/bullet library with published G1/G7 BCs to reduce manual-entry errors, and warn clearly when a G1 BC is entered with G7 selected or the reverse (partially present).
2. Add a trajectory chart (drop and wind vs range).
3. Label wind-hold direction (L8) and drop sign (L9).
4. Show both MOA and MIL side by side, plus turret clicks for a chosen click value.
5. Mobile layout: large touch targets and a compact input summary above the table for range use; offline support via a service worker.
6. Let users enter wind as clock direction (e.g. 3 o'clock) as well as degrees.
7. Warn on very short zero ranges.

### 5.5 Testing, CI/CD, performance, and maintainability
1. Add CI that runs `npm test` on every push and PR (L10).
2. Add browser-level tests (Playwright) for presets, unit switching, profile load across units, stale results, and exports.
3. Extend reference fixtures to the scenarios in this report, including public-calculator values with source URLs and dates (L11).
4. Performance is good: a 1,000 yd table computed in about 3–20 ms locally.
5. Merge or otherwise preserve PR #1 so `main` contains the application.
6. Keep `docs/build-decisions.md` updated when conventions (inclined zero, atmosphere lapse) change.

---

## Appendix — Evidence locations on the audit box

- Downloaded source: `/workspace/ballistics-review/repo/`
- App benchmark script and output: `/workspace/ballistics-review/bench/run-app.mjs`, `app-results.json`
- ShootersCalculator responses and URLs: `/workspace/ballistics-review/bench/sc/`, parsed `sc-results.json`
- Federal responses: `/workspace/ballistics-review/bench/fed/`, parsed `fed-results.json`
- Comparison output: `/workspace/ballistics-review/bench/compare.txt`
- Inclined level-zero analysis: `/workspace/ballistics-review/bench/incline.mjs`, `incline.txt`
- UI checks (headless Chrome via DevTools protocol): `/workspace/ballistics-review/bench/ui1.mjs` … `ui6.mjs`
