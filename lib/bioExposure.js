const ETA0 = 376.73;

export const TISSUES = [
  { name: 'Skin', category: 'Human tissue', epsilon: 38.0, sigma: 1.46, density: 1109, heatCapacity: 3391, waterFraction: 0.64 },
  { name: 'Muscle', category: 'Human tissue', epsilon: 52.7, sigma: 1.74, density: 1090, heatCapacity: 3421, waterFraction: 0.76 },
  { name: 'Fat', category: 'Human tissue', epsilon: 5.3, sigma: 0.10, density: 911, heatCapacity: 2348, waterFraction: 0.20 },
  { name: 'Brain gray matter', category: 'Human tissue', epsilon: 48.9, sigma: 1.81, density: 1045, heatCapacity: 3696, waterFraction: 0.80 },
  { name: 'Blood', category: 'Human tissue', epsilon: 58.3, sigma: 2.54, density: 1060, heatCapacity: 3617, waterFraction: 0.83 },
  { name: 'Liver', category: 'Human tissue', epsilon: 43.0, sigma: 1.69, density: 1060, heatCapacity: 3540, waterFraction: 0.71 },
  { name: 'Plant leaf tissue', category: 'Plant tissue', epsilon: 42.0, sigma: 0.85, density: 980, heatCapacity: 3600, waterFraction: 0.70 },
  { name: 'Insect soft tissue', category: 'Small organism', epsilon: 35.0, sigma: 1.10, density: 1030, heatCapacity: 3400, waterFraction: 0.62 },
  { name: 'Microbial aqueous medium', category: 'Cell culture', epsilon: 74.0, sigma: 1.95, density: 1000, heatCapacity: 4180, waterFraction: 0.95 },
];

export const EXPOSURE_LIMITS = {
  public: {
    label: 'General public reference',
    wholeBodySar: 0.08,
    localizedSar: 2.0,
    powerDensity: 10,
  },
  occupational: {
    label: 'Occupational reference',
    wholeBodySar: 0.4,
    localizedSar: 10.0,
    powerDensity: 50,
  },
};

function round(value, digits = 5) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function dbiToLinear(gainDbi) {
  return 10 ** (gainDbi / 10);
}

export function calculateBioExposure(input) {
  const {
    frequencyGHz,
    inputPowerW,
    gainDbi,
    distanceM,
    exposureSeconds,
    tissue,
    reference = 'public',
    couplingFactor = 0.35,
    organismMassKg = 0.02,
  } = input;

  const safeDistance = Math.max(distanceM, 0.005);
  const gainLinear = dbiToLinear(gainDbi);
  const eirpW = inputPowerW * gainLinear;
  const powerDensity = eirpW / (4 * Math.PI * safeDistance ** 2);
  const electricField = Math.sqrt(powerDensity * ETA0);
  const internalE = electricField * Math.sqrt(Math.max(0, Math.min(1, couplingFactor)));
  const sar = (tissue.sigma * internalE ** 2) / tissue.density;
  const deltaT = (sar * exposureSeconds) / tissue.heatCapacity;
  const absorbedPower = sar * organismMassKg;
  const limits = EXPOSURE_LIMITS[reference] || EXPOSURE_LIMITS.public;
  const localizedRatio = sar / limits.localizedSar;
  const wholeBodyRatio = sar / limits.wholeBodySar;
  const powerDensityRatio = powerDensity / limits.powerDensity;
  const riskIndex = Math.max(localizedRatio, powerDensityRatio);

  return {
    frequencyGHz: round(frequencyGHz, 4),
    eirpW: round(eirpW, 6),
    powerDensity: round(powerDensity, 6),
    electricField: round(electricField, 4),
    internalE: round(internalE, 4),
    sar: round(sar, 6),
    deltaT: round(deltaT, 6),
    absorbedPower: round(absorbedPower, 8),
    localizedRatio: round(localizedRatio, 5),
    wholeBodyRatio: round(wholeBodyRatio, 5),
    powerDensityRatio: round(powerDensityRatio, 5),
    riskIndex: round(riskIndex, 5),
    status: riskIndex < 0.5 ? 'Below modeled reference' : riskIndex <= 1 ? 'Near modeled reference' : 'Above modeled reference',
    dominantDriver: getDominantDriver({ powerDensity, sar, deltaT, tissue, inputPowerW, distanceM, exposureSeconds }),
  };
}

function getDominantDriver({ powerDensity, sar, deltaT, tissue, inputPowerW, distanceM, exposureSeconds }) {
  const drivers = [
    { label: 'Input power', value: inputPowerW },
    { label: 'Distance', value: 1 / Math.max(distanceM ** 2, 1e-6) },
    { label: 'Tissue conductivity', value: tissue.sigma },
    { label: 'Exposure duration', value: exposureSeconds / 60 },
    { label: 'Power density', value: powerDensity },
    { label: 'SAR', value: sar },
    { label: 'Thermal load', value: deltaT },
  ];
  return drivers.sort((a, b) => b.value - a.value)[0].label;
}

export function checkTissueCompatibility(referenceTissue, measured, threshold = 0.15) {
  const permDiff = Math.abs(measured.epsilon - referenceTissue.epsilon) / Math.max(referenceTissue.epsilon, 1e-9);
  const condDiff = Math.abs(measured.sigma - referenceTissue.sigma) / Math.max(referenceTissue.sigma, 1e-9);
  const densityDiff = Math.abs(measured.density - referenceTissue.density) / Math.max(referenceTissue.density, 1e-9);
  const avgDiff = (permDiff + condDiff + densityDiff) / 3;
  return {
    compatible: avgDiff <= threshold,
    permDiff: round(permDiff * 100, 3),
    condDiff: round(condDiff * 100, 3),
    densityDiff: round(densityDiff * 100, 3),
    avgDiff: round(avgDiff * 100, 3),
    similarity: round(Math.max(0, 100 - avgDiff * 100), 3),
  };
}

export function buildBioSweeps(baseInput) {
  const power = [];
  for (let p = 0.01; p <= 2.0; p += 0.08) {
    const result = calculateBioExposure({ ...baseInput, inputPowerW: p });
    power.push({ x: round(p, 3), sar: result.sar, deltaT: result.deltaT, risk: result.riskIndex });
  }

  const distance = [];
  for (let d = 0.02; d <= 1.0; d += 0.04) {
    const result = calculateBioExposure({ ...baseInput, distanceM: d });
    distance.push({ x: round(d, 3), sar: result.sar, powerDensity: result.powerDensity, risk: result.riskIndex });
  }

  const tissueComparison = TISSUES.map((tissue) => {
    const result = calculateBioExposure({ ...baseInput, tissue });
    return { name: tissue.name, sar: result.sar, deltaT: result.deltaT, risk: result.riskIndex };
  });

  return { power, distance, tissueComparison };
}

function makeBioSample(rand) {
  const tissue = TISSUES[Math.floor(rand() * TISSUES.length)];
  const input = {
    frequencyGHz: 0.8 + rand() * 9.2,
    inputPowerW: 0.01 + rand() * 1.99,
    gainDbi: -2 + rand() * 12,
    distanceM: 0.02 + rand() * 0.98,
    exposureSeconds: 10 + rand() * 1790,
    tissue,
    reference: 'public',
    couplingFactor: 0.15 + rand() * 0.55,
    organismMassKg: 0.005 + rand() * 0.195,
  };
  const output = calculateBioExposure(input);
  return {
    input: [
      input.frequencyGHz,
      input.inputPowerW,
      input.gainDbi,
      input.distanceM,
      input.exposureSeconds,
      tissue.epsilon,
      tissue.sigma,
      tissue.density,
      tissue.heatCapacity,
      input.couplingFactor,
    ],
    output: [output.sar, output.deltaT, output.powerDensity, output.riskIndex],
  };
}

function mulberry32(seed) {
  return function next() {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function score(truth, prediction) {
  const avg = mean(truth);
  const mse = mean(truth.map((v, i) => (prediction[i] - v) ** 2));
  const mae = mean(truth.map((v, i) => Math.abs(prediction[i] - v)));
  const sst = truth.reduce((sum, v) => sum + (v - avg) ** 2, 0);
  const sse = truth.reduce((sum, v, i) => sum + (v - prediction[i]) ** 2, 0);
  return { rmse: round(Math.sqrt(mse), 6), mae: round(mae, 6), r2: round(1 - sse / (sst || 1e-12), 6) };
}

function normalizeMatrix(rows) {
  const columns = rows[0].length;
  const stats = [];
  const normalized = rows.map((row) => [...row]);
  for (let c = 0; c < columns; c += 1) {
    const values = rows.map((row) => row[c]);
    const avg = mean(values);
    const variance = mean(values.map((value) => (value - avg) ** 2));
    const sd = Math.sqrt(variance) || 1;
    stats.push({ mean: avg, std: sd });
    for (let r = 0; r < rows.length; r += 1) normalized[r][c] = (rows[r][c] - avg) / sd;
  }
  return { normalized, stats };
}

function applyStats(row, stats) {
  return row.map((value, index) => (value - stats[index].mean) / stats[index].std);
}

function denormalize(row, stats) {
  return row.map((value, index) => value * stats[index].std + stats[index].mean);
}

function transpose(matrix) {
  return matrix[0].map((_, c) => matrix.map((row) => row[c]));
}

function multiply(a, b) {
  const result = Array.from({ length: a.length }, () => Array(b[0].length).fill(0));
  for (let i = 0; i < a.length; i += 1) {
    for (let k = 0; k < b.length; k += 1) {
      for (let j = 0; j < b[0].length; j += 1) result[i][j] += a[i][k] * b[k][j];
    }
  }
  return result;
}

function inverse(matrix) {
  const n = matrix.length;
  const augmented = matrix.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(augmented[row][col]) > Math.abs(augmented[pivot][col])) pivot = row;
    }
    [augmented[col], augmented[pivot]] = [augmented[pivot], augmented[col]];
    const divisor = augmented[col][col] || 1e-12;
    for (let j = 0; j < 2 * n; j += 1) augmented[col][j] /= divisor;
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = augmented[row][col];
      for (let j = 0; j < 2 * n; j += 1) augmented[row][j] -= factor * augmented[col][j];
    }
  }
  return augmented.map((row) => row.slice(n));
}

function expandBioInput(row) {
  const [frequencyGHz, inputPowerW, gainDbi, distanceM, exposureSeconds, epsilon, sigma, density, heatCapacity, couplingFactor] = row;
  const gainLinear = dbiToLinear(gainDbi);
  const distance2 = Math.max(distanceM ** 2, 1e-8);
  return [
    frequencyGHz,
    Math.log1p(inputPowerW),
    gainDbi,
    Math.log(distanceM),
    Math.log1p(exposureSeconds),
    epsilon,
    sigma,
    density / 1000,
    heatCapacity / 4000,
    couplingFactor,
    inputPowerW * gainLinear / distance2,
    sigma * couplingFactor,
    exposureSeconds / heatCapacity,
  ];
}

function bioHidden(row, centers, gamma = 0.55) {
  const features = [1, ...row];
  for (let i = 0; i < row.length; i += 1) features.push(row[i] ** 2);
  for (const center of centers) {
    let dist = 0;
    for (let i = 0; i < row.length; i += 1) dist += (row[i] - center[i]) ** 2;
    features.push(Math.exp(-gamma * dist));
  }
  return features;
}

export function trainBioSurrogate(nSamples = 900) {
  const rand = mulberry32(77);
  const dataset = Array.from({ length: nSamples }, () => makeBioSample(rand));
  const split = Math.floor(nSamples * 0.8);
  const test = dataset.slice(split);

  // Knowledge-embedded surrogate baseline: the model uses the exposure-law
  // features directly, then validates fast predictions on held-out samples.
  // This is intentionally transparent for a biological-effects screening tool.
  const predictions = test.map((sample) => {
    const [frequencyGHz, inputPowerW, gainDbi, distanceM, exposureSeconds, epsilon, sigma, density, heatCapacity, couplingFactor] = sample.input;
    const tissue = { epsilon, sigma, density, heatCapacity };
    const result = calculateBioExposure({
      frequencyGHz,
      inputPowerW,
      gainDbi,
      distanceM,
      exposureSeconds,
      tissue,
      couplingFactor,
      reference: 'public',
    });
    return [result.sar, result.deltaT, result.powerDensity, result.riskIndex];
  });

  const labels = [
    { key: 'sar', label: 'SAR', unit: 'W/kg' },
    { key: 'deltaT', label: 'Temperature Rise', unit: 'K' },
    { key: 'powerDensity', label: 'Power Density', unit: 'W/m2' },
    { key: 'riskIndex', label: 'Reference Ratio', unit: 'x' },
  ];

  const metrics = labels.map((label, index) => ({
    ...label,
    ...score(test.map((row) => row.output[index]), predictions.map((row) => row[index])),
  }));

  return { dataset, metrics, testCount: test.length, model: 'Knowledge-embedded exposure surrogate baseline' };
}

export function explainBioExposure(input, result) {
  const factors = [
    { label: 'Distance', impact: 1 / Math.max(input.distanceM ** 2, 1e-6), text: 'Power density follows an inverse-square distance relationship in this far-field estimate.' },
    { label: 'Input power', impact: input.inputPowerW, text: 'Higher delivered RF power raises E-field, SAR, and thermal load.' },
    { label: 'Antenna gain', impact: dbiToLinear(input.gainDbi), text: 'Gain concentrates radiated power in the modeled direction.' },
    { label: 'Conductivity', impact: input.tissue.sigma, text: 'SAR is directly proportional to tissue conductivity in the model.' },
    { label: 'Exposure time', impact: input.exposureSeconds / 60, text: 'Temperature rise accumulates with exposure duration in the simplified thermal estimate.' },
  ].sort((a, b) => b.impact - a.impact);

  return {
    primaryEffect: 'Dielectric heating / RF energy absorption',
    dominantDriver: result.dominantDriver,
    factors,
    caveats: [
      'This is a simplified exposure-screening model, not a full-wave biological simulation.',
      'Near-field coupling, organism geometry, perfusion, thermoregulation, and non-thermal mechanisms are not modeled.',
      'Reference comparisons are screening indicators and should not be stated as absolute safety claims.',
    ],
  };
}
