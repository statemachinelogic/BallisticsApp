export const LOAD_PRESETS = [
  {
    id: "22lr",
    label: ".22 LR 40 gr Standard Velocity",
    ammunitionName: ".22 LR 40 gr Standard Velocity",
    caliberIn: 0.223,
    weightGr: 40,
    dragModel: "G1",
    bc: 0.125,
    mvFps: 1070,
    zeroYd: 50,
    sightIn: 1.5,
  },
  {
    id: "223-77",
    label: ".223 Rem 77 gr SMK",
    ammunitionName: ".223 Rem 77 gr SMK",
    caliberIn: 0.224,
    weightGr: 77,
    dragModel: "G1",
    bc: 0.372,
    mvFps: 2750,
    zeroYd: 200,
    sightIn: 2.5,
  },
  {
    id: "308-175",
    label: ".308 Win 175 gr SMK",
    ammunitionName: "Federal GMM 175gr SMK",
    caliberIn: 0.308,
    weightGr: 175,
    dragModel: "G1",
    bc: 0.505,
    mvFps: 2600,
    zeroYd: 100,
    sightIn: 1.5,
  },
  {
    id: "65cm-140",
    label: "6.5 Creedmoor 140 gr ELD-M",
    ammunitionName: "6.5 Creedmoor 140 gr ELD-M",
    caliberIn: 0.264,
    weightGr: 140,
    dragModel: "G7",
    bc: 0.326,
    mvFps: 2710,
    zeroYd: 100,
    sightIn: 1.5,
  },
  {
    id: "300blk-220",
    label: ".300 BLK 220 gr Subsonic",
    ammunitionName: ".300 BLK 220 gr Subsonic",
    caliberIn: 0.308,
    weightGr: 220,
    dragModel: "G1",
    bc: 0.608,
    mvFps: 1050,
    zeroYd: 100,
    sightIn: 2.5,
  },
  {
    id: "338-300",
    label: ".338 Lapua Mag 300 gr Hybrid",
    ammunitionName: ".338 Lapua Mag 300 gr Hybrid",
    caliberIn: 0.338,
    weightGr: 300,
    dragModel: "G7",
    bc: 0.422,
    mvFps: 2750,
    zeroYd: 300,
    sightIn: 2.0,
  },
];

export const WIND_CLOCK = [
  { clock: 12, deg: 0, label: "12 o'clock · headwind" },
  { clock: 1, deg: 30, label: "1 o'clock" },
  { clock: 2, deg: 60, label: "2 o'clock" },
  { clock: 3, deg: 90, label: "3 o'clock · from right" },
  { clock: 4, deg: 120, label: "4 o'clock" },
  { clock: 5, deg: 150, label: "5 o'clock" },
  { clock: 6, deg: 180, label: "6 o'clock · tailwind" },
  { clock: 7, deg: 210, label: "7 o'clock" },
  { clock: 8, deg: 240, label: "8 o'clock" },
  { clock: 9, deg: 270, label: "9 o'clock · from left" },
  { clock: 10, deg: 300, label: "10 o'clock" },
  { clock: 11, deg: 330, label: "11 o'clock" },
];

export function clockFromDegrees(deg) {
  if (!Number.isFinite(deg)) return "";
  const normalized = ((deg % 360) + 360) % 360;
  const hour = Math.round(normalized / 30) % 12;
  return String(hour === 0 ? 12 : hour);
}

export function degreesFromClock(clock) {
  const n = Number(clock);
  if (!Number.isFinite(n)) return null;
  const hour = ((Math.round(n) % 12) + 12) % 12;
  return hour * 30;
}

export function presetById(id) {
  return LOAD_PRESETS.find((preset) => preset.id === id) || null;
}
