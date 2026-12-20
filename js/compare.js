export function comparisonKey(rangeM) {
  return Number(rangeM).toFixed(4);
}

export function alignComparisonRows(loadA, loadB) {
  const mapB = new Map((loadB?.rows || []).map((row) => [comparisonKey(row.rangeM), row]));
  const rows = [];
  for (const a of loadA?.rows || []) {
    const b = mapB.get(comparisonKey(a.rangeM));
    if (!b) continue;
    rows.push({
      rangeM: a.rangeM,
      dropA: a.dropM,
      dropB: b.dropM,
      dropDeltaM: b.dropM - a.dropM,
      lateralA: a.lateralM,
      lateralB: b.lateralM,
      lateralDeltaM: b.lateralM - a.lateralM,
      velocityA: a.velocityMps,
      velocityB: b.velocityMps,
      velocityDeltaMps: b.velocityMps - a.velocityMps,
      energyA: a.energyJ,
      energyB: b.energyJ,
      energyDeltaJ: b.energyJ - a.energyJ,
      elevationA: a.elevation,
      elevationB: b.elevation,
      windHoldA: a.windHold,
      windHoldB: b.windHold,
    });
  }
  return rows;
}

export function snapshotLoad(result, displayRows, form, label) {
  return {
    label: label || "Load A (Baseline)",
    result,
    displayRows,
    form: { ...form },
    ammunitionName: form?.ammunitionName || "",
    bc: form?.bc || "",
    mv: form?.mv || "",
    dragModel: form?.dragModel || "",
  };
}

export function chartSeriesFromDisplay(displayRows) {
  return (displayRows || []).map((row) => ({
    range: row.rangeValue,
    drop: row.dropValue,
    wind: row.windValue,
  }));
}
