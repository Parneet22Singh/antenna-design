import {
  calcBandwidth,
  calcGain,
  calcPatchDimensions,
  calcS11Sweep,
} from './physics';

const OUTPUTS = [
  { key: 'L', label: 'Patch Length', unit: 'mm' },
  { key: 'W', label: 'Patch Width', unit: 'mm' },
  { key: 'eff_er', label: 'Effective Permittivity', unit: '' },
  { key: 'bwPct', label: 'Fractional Bandwidth', unit: '%' },
  { key: 'gain_dB', label: 'Estimated Gain', unit: 'dBi' },
  { key: 's11Min', label: 'Minimum S11', unit: 'dB' },
];

export const SURROGATE_OUTPUTS = OUTPUTS;

export const SURROGATE_FEATURES = [
  { key: 'f', label: 'Frequency', unit: 'GHz', reason: 'Patch dimensions scale strongly with wavelength, so inverse frequency dominates length and width.' },
  { key: 'h', label: 'Substrate Height', unit: 'mm', reason: 'Height changes fringing fields, bandwidth, and impedance-related behavior.' },
  { key: 'epsilon', label: 'Relative Permittivity', unit: 'er', reason: 'Higher permittivity shrinks the effective wavelength and therefore the patch.' },
  { key: 'tand', label: 'Loss Tangent', unit: '', reason: 'Loss tangent mainly influences bandwidth, Q factor, and S11-related estimates.' },
  { key: 'invF', label: '1 / Frequency', unit: '1/GHz', reason: 'This encodes the analytical inverse-frequency dependence of resonant dimensions.' },
  { key: 'invSqrtEps', label: '1 / sqrt(er)', unit: '', reason: 'This follows the dielectric wavelength term in the transmission-line equations.' },
  { key: 'hOverF', label: 'Height / Frequency', unit: 'mm/GHz', reason: 'Captures how substrate thickness interacts with operating wavelength.' },
  { key: 'invFSqrtEps', label: '1 / (f sqrt(er))', unit: '', reason: 'A direct physics-informed proxy for effective wavelength scaling.' },
  { key: 'hTimesEps', label: 'Height x er', unit: 'mm', reason: 'Captures substrate-thickness and dielectric coupling in fringing behavior.' },
  { key: 'epsOverF', label: 'er / Frequency', unit: 'er/GHz', reason: 'Helps the model separate high-permittivity compact designs from low-frequency large patches.' },
  { key: 'lossEps', label: 'tan(delta) x er', unit: '', reason: 'A compact loss/material interaction term for bandwidth and S11 estimates.' },
];

function mulberry32(seed) {
  return function next() {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function makeSample(freqGHz, hMm, epsilonR, tand = 0.02) {
  const dims = calcPatchDimensions(freqGHz, hMm, epsilonR);
  const bw = calcBandwidth(freqGHz, hMm, epsilonR, tand);
  const gain = calcGain(epsilonR, dims.W, dims.L, hMm, freqGHz);
  const s11 = calcS11Sweep(freqGHz, hMm, epsilonR, tand, 80);
  const bwPct = (bw.BW / (freqGHz * 1000)) * 100;
  const s11Min = Math.min(...s11.map((point) => point.s11));

  return {
    input: [freqGHz, hMm, epsilonR, tand],
    output: [dims.L, dims.W, dims.eff_er, bwPct, gain.gain_dB, s11Min],
    dims,
    bw,
    gain,
  };
}

export function generateSurrogateDataset(nSamples = 1200, seed = 42) {
  const rand = mulberry32(seed);
  const data = [];

  for (let i = 0; i < nSamples; i += 1) {
    const freqGHz = 0.6 + rand() * 11.4;
    const hMm = 0.2 + rand() * 4.8;
    const epsilonR = 2.0 + rand() * 10.0;
    const tand = 0.0002 + rand() * 0.0298;
    data.push(makeSample(freqGHz, hMm, epsilonR, tand));
  }

  return data;
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function std(values, avg) {
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / values.length;
  return Math.sqrt(variance) || 1;
}

function normalizeMatrix(rows) {
  const columns = rows[0].length;
  const stats = [];
  const normalized = rows.map((row) => [...row]);

  for (let c = 0; c < columns; c += 1) {
    const values = rows.map((row) => row[c]);
    const avg = mean(values);
    const sigma = std(values, avg);
    stats.push({ mean: avg, std: sigma });
    for (let r = 0; r < rows.length; r += 1) {
      normalized[r][c] = (rows[r][c] - avg) / sigma;
    }
  }

  return { normalized, stats };
}

function applyStats(row, stats) {
  return row.map((value, index) => (value - stats[index].mean) / stats[index].std);
}

function denormalize(row, stats) {
  return row.map((value, index) => value * stats[index].std + stats[index].mean);
}

function expandInput(input) {
  const [f, h, e, tand] = input;
  const sqrtE = Math.sqrt(e);
  return [
    f,
    h,
    e,
    tand,
    1 / f,
    1 / sqrtE,
    h / f,
    1 / (f * sqrtE),
    h * e,
    e / f,
    tand * e,
  ];
}

function expandedInputWithMeta(input) {
  return expandInput(input).map((value, index) => ({
    ...SURROGATE_FEATURES[index],
    value: round(value, 6),
  }));
}

function hiddenFeatures(row, centers, gamma) {
  const features = [1, ...row];
  for (let i = 0; i < row.length; i += 1) features.push(row[i] ** 2);
  for (let i = 0; i < row.length; i += 1) {
    for (let j = i + 1; j < row.length; j += 1) features.push(row[i] * row[j]);
  }

  for (let h = 0; h < centers.length; h += 1) {
    let dist = 0;
    for (let i = 0; i < row.length; i += 1) dist += (row[i] - centers[h][i]) ** 2;
    features.push(Math.exp(-gamma * dist));
  }
  return features;
}

function transpose(matrix) {
  return matrix[0].map((_, c) => matrix.map((row) => row[c]));
}

function multiply(a, b) {
  const result = Array.from({ length: a.length }, () => Array(b[0].length).fill(0));
  for (let i = 0; i < a.length; i += 1) {
    for (let k = 0; k < b.length; k += 1) {
      for (let j = 0; j < b[0].length; j += 1) {
        result[i][j] += a[i][k] * b[k][j];
      }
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

function trainOutputWeights(hidden, targets, ridge) {
  const ht = transpose(hidden);
  const hth = multiply(ht, hidden);
  for (let i = 0; i < hth.length; i += 1) hth[i][i] += ridge;
  const inv = inverse(hth);
  return multiply(multiply(inv, ht), targets);
}

function predictNormalized(model, input) {
  const expanded = expandInput(input);
  const featureInput = model.inputStats?.length === expanded.length ? expanded : input;
  const x = applyStats(featureInput, model.inputStats);
  const h = hiddenFeatures(x, model.centers, model.gamma);
  const y = multiply([h], model.beta)[0];
  return denormalize(y, model.outputStats);
}

function scoreRows(model, rows) {
  const predictions = rows.map((sample) => predictNormalized(model, sample.input));
  const metrics = OUTPUTS.map((output, index) => {
    const truth = rows.map((sample) => sample.output[index]);
    const pred = predictions.map((row) => row[index]);
    const avg = mean(truth);
    const mse = mean(truth.map((value, i) => (pred[i] - value) ** 2));
    const mae = mean(truth.map((value, i) => Math.abs(pred[i] - value)));
    const sst = truth.reduce((sum, value) => sum + (value - avg) ** 2, 0);
    const sse = truth.reduce((sum, value, i) => sum + (value - pred[i]) ** 2, 0);
    return {
      ...output,
      rmse: round(Math.sqrt(mse), 5),
      mae: round(mae, 5),
      r2: round(1 - sse / (sst || 1e-12), 5),
    };
  });

  return { predictions, metrics };
}

export function trainSurrogate(options = {}) {
  const {
    nSamples = 1200,
    seed = 42,
    hiddenUnits = 160,
    ridge = 0.0015,
  } = options;

  const dataset = generateSurrogateDataset(nSamples, seed);
  const trainSize = Math.floor(dataset.length * 0.8);
  const trainRows = dataset.slice(0, trainSize);
  const testRows = dataset.slice(trainSize);

  const { normalized: xTrain, stats: inputStats } = normalizeMatrix(trainRows.map((row) => expandInput(row.input)));
  const { normalized: yTrain, stats: outputStats } = normalizeMatrix(trainRows.map((row) => row.output));

  const centerCount = Math.min(hiddenUnits, xTrain.length);
  const step = Math.max(1, Math.floor(xTrain.length / centerCount));
  const centers = Array.from({ length: centerCount }, (_, i) => xTrain[Math.min(i * step, xTrain.length - 1)]);
  const gamma = 0.75;
  const hidden = xTrain.map((row) => hiddenFeatures(row, centers, gamma));

  const model = {
    type: 'Physics-informed RBF ridge surrogate',
    nSamples,
    seed,
    hiddenUnits: centerCount,
    ridge,
    gamma,
    inputStats,
    outputStats,
    centers,
    beta: null,
  };
  model.beta = trainOutputWeights(hidden, yTrain, ridge);

  const trainScore = scoreRows(model, trainRows);
  const testScore = scoreRows(model, testRows);
  const parity = testRows.slice(0, 180).map((sample, index) => ({
    freqGHz: sample.input[0],
    hMm: sample.input[1],
    epsilonR: sample.input[2],
    tand: sample.input[3],
    truth: sample.output,
    pred: testScore.predictions[index],
  }));

  return {
    model,
    dataset,
    trainMetrics: trainScore.metrics,
    testMetrics: testScore.metrics,
    parity,
    outputMeta: OUTPUTS,
  };
}

export function predictWithSurrogate(model, input) {
  const output = predictNormalized(model, input);
  return Object.fromEntries(OUTPUTS.map((meta, index) => [meta.key, round(output[index], 5)]));
}

export function physicsReference(input) {
  const sample = makeSample(input[0], input[1], input[2], input[3]);
  return Object.fromEntries(OUTPUTS.map((meta, index) => [meta.key, round(sample.output[index], 5)]));
}

export function buildSensitivitySweep(model, baseInput, targetKey = 'L') {
  const targetIndex = OUTPUTS.findIndex((output) => output.key === targetKey);
  const data = [];
  for (let f = 1.0; f <= 10.0; f += 0.25) {
    const input = [f, baseInput[1], baseInput[2], baseInput[3]];
    const physics = makeSample(...input).output[targetIndex];
    const ml = predictNormalized(model, input)[targetIndex];
    data.push({ f: round(f, 2), physics: round(physics, 4), surrogate: round(ml, 4) });
  }
  return data;
}

export function explainSurrogatePrediction(model, input, targetKey = 'L') {
  const baseline = predictWithSurrogate(model, input);
  const targetValue = baseline[targetKey];
  const perturbations = [
    { index: 0, label: 'Frequency', unit: 'GHz', delta: Math.max(0.02, input[0] * 0.01) },
    { index: 1, label: 'Substrate Height', unit: 'mm', delta: Math.max(0.02, input[1] * 0.03) },
    { index: 2, label: 'Relative Permittivity', unit: 'er', delta: Math.max(0.05, input[2] * 0.02) },
    { index: 3, label: 'Loss Tangent', unit: '', delta: Math.max(0.0005, input[3] * 0.1) },
  ];

  const sensitivities = perturbations.map((item) => {
    const next = [...input];
    next[item.index] += item.delta;
    const shifted = predictWithSurrogate(model, next)[targetKey];
    return {
      ...item,
      change: round(shifted - targetValue, 6),
      absChange: Math.abs(shifted - targetValue),
      direction: shifted >= targetValue ? 'increases' : 'decreases',
    };
  }).sort((a, b) => b.absChange - a.absChange);

  const expanded = expandInput(input);
  const featureInput = model.inputStats?.length === expanded.length ? expanded : input;
  const normalized = applyStats(featureInput, model.inputStats);
  const featureActivations = expandedInputWithMeta(input)
    .map((feature, index) => ({
      ...feature,
      zScore: round(normalized[index] ?? 0, 4),
      strength: Math.min(1, Math.abs(normalized[index] ?? 0) / 2.5),
      signal: (normalized[index] ?? 0) >= 0 ? 'above training mean' : 'below training mean',
    }))
    .sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore));

  const x = applyStats(featureInput, model.inputStats);
  const centerActivations = model.centers
    .map((center, index) => {
      let dist = 0;
      for (let i = 0; i < x.length; i += 1) dist += (x[i] - center[i]) ** 2;
      return { index, activation: round(Math.exp(-model.gamma * dist), 6) };
    })
    .sort((a, b) => b.activation - a.activation)
    .slice(0, 5);

  return {
    modelType: model.type,
    targetKey,
    prediction: targetValue,
    features: featureActivations,
    sensitivities,
    centerActivations,
    narrative: [
      'The surrogate does not simulate Maxwell equations directly. It learns a fast mapping from synthetic samples generated by the analytical transmission-line engine.',
      'Physics-informed terms such as inverse frequency and dielectric-scaled wavelength are included so the regressor follows the same shape as the antenna equations.',
      'Ridge regularization keeps the fitted weights stable and reduces unrealistic oscillations between sampled designs.',
    ],
  };
}
