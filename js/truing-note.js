export function formatTruingProvenance(record, units = {}) {
  if (!record) return "";
  const range = record.observedRange;
  const rangeUnit = record.distanceUnit || units.distanceUnit || "";
  const drop = record.observedDrop;
  const dropUnit = record.dropUnit || "";
  if (record.solveFor === "bc") {
    return `Trued BC: ${record.truedLabel} (original: ${record.originalLabel}, observed ${drop} ${dropUnit} @ ${range} ${rangeUnit})`;
  }
  return `Trued MV: ${record.truedLabel} (original: ${record.originalLabel}, observed ${drop} ${dropUnit} @ ${range} ${rangeUnit})`;
}

export function truingRecordFromSolution(solved, form, observed) {
  if (!solved?.ok) return null;
  if (solved.solveFor === "mv") {
    const trued = unitsVelocity(solved.muzzleVelocityMps, form.velocityUnit);
    return {
      solveFor: "mv",
      originalLabel: `${form.mv} ${velocityLabel(form.velocityUnit)}`,
      truedLabel: `${trued} ${velocityLabel(form.velocityUnit)}`,
      originalValue: form.mv,
      truedValue: trued,
      observedRange: observed.range,
      observedDrop: observed.drop,
      dropUnit: observed.dropUnit,
      distanceUnit: form.distanceUnit,
    };
  }
  return {
    solveFor: "bc",
    originalLabel: String(form.bc),
    truedLabel: solved.ballisticCoefficient.toFixed(3),
    originalValue: form.bc,
    truedValue: solved.ballisticCoefficient.toFixed(3),
    observedRange: observed.range,
    observedDrop: observed.drop,
    dropUnit: observed.dropUnit,
    distanceUnit: form.distanceUnit,
  };
}

export function truingSolverSummary(record) {
  return formatTruingProvenance(record);
}

function velocityLabel(unit) {
  return unit === "mps" ? "m/s" : "ft/s";
}

function unitsVelocity(mps, unit) {
  const value = unit === "mps" ? mps : mps / 0.3048;
  return unit === "mps" ? value.toFixed(1) : value.toFixed(0);
}
