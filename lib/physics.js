// ==========================================
// MICROSTRIP PATCH ANTENNA PHYSICS ENGINE
// ==========================================
const C = 3e8; // Speed of light m/s
const MU0 = 4 * Math.PI * 1e-7;
const EPS0 = 8.854e-12;
const ETA0 = 376.73; // Free space impedance

// ---- Core Dimensions ----
export function calcPatchDimensions(freqGHz, h_mm, epsilon_r) {
  const fr = freqGHz * 1e9;
  const h = h_mm / 1000;

  // Patch width
  const W = C / (2 * fr * Math.sqrt((epsilon_r + 1) / 2));

  // Effective dielectric constant (Hammerstad)
  const eff_er = (epsilon_r + 1) / 2 + (epsilon_r - 1) / 2 * Math.pow(1 + 12 * h / W, -0.5);

  // Fringing extension
  const delta_L = 0.412 * h * ((eff_er + 0.3) * (W / h + 0.264)) /
    ((eff_er - 0.258) * (W / h + 0.8));

  // Physical length
  const Leff = C / (2 * fr * Math.sqrt(eff_er));
  const L = Leff - 2 * delta_L;

  // Ground plane
  const gLen = 6 * h + L;
  const gWid = 6 * h + W;

  // Inset feed location (quarter-wave transformer)
  const feed_x = W / 2;
  const feed_y = L / 2;

  // Input impedance (edge fed)
  const Rin = 90 * Math.pow(epsilon_r, 2) / (epsilon_r - 1) * Math.pow(L / W, 2);

  // Inset feed distance for 50Ω match
  const y0 = L / Math.PI * Math.acos(Math.sqrt(50 / Rin));

  return {
    W: round(W * 1000, 4),
    L: round(L * 1000, 4),
    gLen: round(gLen * 1000, 4),
    gWid: round(gWid * 1000, 4),
    feed_x: round(feed_x * 1000, 4),
    feed_y: round(feed_y * 1000, 4),
    eff_er: round(eff_er, 4),
    Leff: round(Leff * 1000, 4),
    delta_L: round(delta_L * 1000, 4),
    Rin: round(Math.abs(Rin), 2),
    y0: round(Math.max(0, isNaN(y0) ? 0 : y0 * 1000), 4),
    wavelength: round(C / fr * 1000, 4),
    lambda_eff: round((C / fr / Math.sqrt(eff_er)) * 1000, 4),
  };
}

// ---- Bandwidth Estimate (Carver & Mink) ----
export function calcBandwidth(freqGHz, h_mm, epsilon_r, tand) {
  const fr = freqGHz * 1e9;
  const h = h_mm / 1000;
  const W = C / (2 * fr * Math.sqrt((epsilon_r + 1) / 2));
  const eff_er = (epsilon_r + 1) / 2 + (epsilon_r - 1) / 2 * Math.pow(1 + 12 * h / W, -0.5);
  const Q_rad = (C / (2 * fr * h)) * Math.sqrt(2 / eff_er) / Math.PI;
  const Q_d = 1 / tand;
  const Q_c = 1 / (2 * h * Math.sqrt(Math.PI * fr * MU0 / 1e7));
  const Q_total = 1 / (1 / Q_rad + 1 / Q_d + (isFinite(Q_c) ? 1 / Q_c : 0));
  const BW = (fr / Q_total) / 1e6;
  return { BW: round(Math.abs(BW), 3), Q: round(Q_total, 2) };
}

// ---- Conductor & Dielectric Loss ----
export function calcLoss(freqGHz, h_mm, epsilon_r, tand, sigma_patch) {
  const fr = freqGHz * 1e9;
  const h = h_mm / 1000;
  const W = C / (2 * fr * Math.sqrt((epsilon_r + 1) / 2));
  const eff_er = (epsilon_r + 1) / 2 + (epsilon_r - 1) / 2 * Math.pow(1 + 12 * h / W, -0.5);
  const Leff = C / (2 * fr * Math.sqrt(eff_er));
  const delta_L = 0.412 * h * ((eff_er + 0.3) * (W / h + 0.264)) / ((eff_er - 0.258) * (W / h + 0.8));
  const L = Leff - 2 * delta_L;

  let Rs = null, Rr = null, eta_c = null;
  if (sigma_patch > 0) {
    Rs = Math.sqrt(Math.PI * fr * MU0 / sigma_patch);
    Rr = 90 * Math.pow(L / W, 2);
    eta_c = Rr / (Rr + Rs);
  }

  const dielectric_loss = tand ? tand / Math.sqrt(epsilon_r) : null;

  return {
    Rs: Rs !== null ? round(Rs, 6) : null,
    Rr: Rr !== null ? round(Rr, 3) : null,
    eta_c: eta_c !== null ? round(eta_c * 100, 2) : null,
    dielectric_loss: dielectric_loss !== null ? round(dielectric_loss, 6) : null,
  };
}

// ---- Gain Estimate ----
export function calcGain(epsilon_r, W_mm, L_mm, h_mm, freqGHz) {
  const fr = freqGHz * 1e9;
  const W = W_mm / 1000;
  const L = L_mm / 1000;
  const h = h_mm / 1000;
  const k0 = 2 * Math.PI * fr / C;
  // Broadside gain approximation
  const G = (2 * Math.PI * W / (C / fr)) ** 2 / Math.PI;
  const gain_dB = 10 * Math.log10(Math.max(G, 0.5));
  // Typically 5–10 dBi for patch
  const typical = 5 + 3 * (h * fr / C) * epsilon_r;
  return { gain_dB: round(Math.min(typical + gain_dB * 0.3, 10), 2) };
}

// ---- S11 vs Frequency sweep ----
export function calcS11Sweep(freqGHz, h_mm, epsilon_r, tand, points = 200) {
  const fr0 = freqGHz;
  const bw = calcBandwidth(freqGHz, h_mm, epsilon_r, tand || 0.02);
  const span = Math.max(bw.BW * 6 / 1000, 1);
  const data = [];
  for (let i = 0; i <= points; i++) {
    const f = fr0 - span / 2 + (span / points) * i;
    if (f <= 0) continue;
    const delta = (f - fr0) / (bw.BW / 1000 / 2);
    const s11_linear = Math.abs(delta) / Math.sqrt(1 + delta ** 2);
    const s11_dB = 20 * Math.log10(Math.max(s11_linear, 1e-6));
    data.push({ f: round(f, 4), s11: round(s11_dB, 2) });
  }
  return data;
}

// ---- Radiation Pattern (E-plane & H-plane) ----
export function calcRadiationPattern(W_mm, L_mm, freqGHz, epsilon_r) {
  const fr = freqGHz * 1e9;
  const W = W_mm / 1000;
  const L = L_mm / 1000;
  const k0 = 2 * Math.PI * fr / C;
  const eff_er = epsilon_r;

  const eplane = [];
  const hplane = [];

  for (let thetaDeg = -90; thetaDeg <= 90; thetaDeg += 2) {
    const theta = (thetaDeg * Math.PI) / 180;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    // E-plane (phi = 0)
    const X_e = (k0 * W / 2) * sinT;
    const F_e = X_e === 0 ? 1 : Math.sin(X_e) / X_e;
    const E_e = cosT * F_e;

    // H-plane (phi = 90)
    const X_h = (k0 * L / 2) * sinT;
    const F_h = X_h === 0 ? 1 : Math.sin(X_h) / X_h;
    const E_h = F_h;

    eplane.push({ theta: thetaDeg, gain: round(Math.abs(E_e), 4) });
    hplane.push({ theta: thetaDeg, gain: round(Math.abs(E_h), 4) });
  }
  return { eplane, hplane };
}

// ---- Frequency Band Helper ----
export function getFrequencyBand(freqGHz) {
  if (freqGHz < 0.3) return 'HF';
  if (freqGHz < 1) return 'UHF';
  if (freqGHz < 2) return 'L-Band';
  if (freqGHz < 4) return 'S-Band';
  if (freqGHz < 8) return 'C-Band';
  if (freqGHz < 12) return 'X-Band';
  if (freqGHz < 18) return 'Ku-Band';
  if (freqGHz < 27) return 'K-Band';
  if (freqGHz < 40) return 'Ka-Band';
  return 'V/W-Band';
}

export function getCommonFrequencies() {
  return [
    { label: 'WiFi 2.4 GHz', freq: 2.45, desc: 'IEEE 802.11 b/g/n' },
    { label: 'WiFi 5 GHz', freq: 5.8, desc: 'IEEE 802.11 a/n/ac' },
    { label: 'Bluetooth', freq: 2.44, desc: 'BT 4.0/5.0' },
    { label: '5G Sub-6', freq: 3.5, desc: '5G NR n77/n78' },
    { label: 'GPS L1', freq: 1.575, desc: 'GPS/GNSS L1 band' },
    { label: 'LTE 4G', freq: 2.1, desc: 'LTE Band 1' },
    { label: 'ISM 915 MHz', freq: 0.915, desc: 'LoRa/IoT' },
    { label: 'WiMAX', freq: 3.3, desc: 'IEEE 802.16' },
    { label: 'X-Band Radar', freq: 9.5, desc: 'Weather/Marine' },
    { label: 'Ku-Band Sat', freq: 12.0, desc: 'Satellite TV' },
  ];
}

// ---- Material Database ----
export const MATERIALS = {
  substrates: [
    { name: 'FR4 (Standard PCB)', epsilon: 4.4, tand: 0.02, sigma: 0, type: 'substrate', color: '#4CAF50', desc: 'Most common, low cost' },
    { name: 'Rogers RO4003C', epsilon: 3.55, tand: 0.0027, sigma: 0, type: 'substrate', color: '#2196F3', desc: 'Low loss, excellent stability' },
    { name: 'Rogers RT/duroid 5880', epsilon: 2.2, tand: 0.0009, sigma: 0, type: 'substrate', color: '#9C27B0', desc: 'Very low loss microwave' },
    { name: 'Taconic TLY-5', epsilon: 2.2, tand: 0.0009, sigma: 0, type: 'substrate', color: '#FF5722', desc: 'PTFE-based, woven glass' },
    { name: 'Alumina (Al₂O₃)', epsilon: 9.8, tand: 0.0001, sigma: 0, type: 'substrate', color: '#795548', desc: 'High permittivity, rigid' },
    { name: 'PTFE (Teflon)', epsilon: 2.1, tand: 0.0002, sigma: 0, type: 'substrate', color: '#607D8B', desc: 'Ultra low loss' },
    { name: 'GaAs', epsilon: 12.9, tand: 0.006, sigma: 0, type: 'substrate', color: '#E91E63', desc: 'High-freq MMICs' },
    { name: 'Silicon (high-res)', epsilon: 11.9, tand: 0.001, sigma: 0, type: 'substrate', color: '#3F51B5', desc: 'RFIC substrate' },
    { name: 'Ceramic (Al₂TiO₅)', epsilon: 6.0, tand: 0.0005, sigma: 0, type: 'substrate', color: '#009688', desc: 'Temperature stable' },
    { name: 'Arlon AD250', epsilon: 2.5, tand: 0.0013, sigma: 0, type: 'substrate', color: '#FF9800', desc: 'PTFE woven fiberglass' },
  ],
  conductors: [
    { name: 'Copper (Annealed)', epsilon: 1, tand: 0, sigma: 5.8e7, type: 'conductor', color: '#FF8C00', desc: 'Best practical conductor' },
    { name: 'Silver', epsilon: 1, tand: 0, sigma: 6.3e7, type: 'conductor', color: '#C0C0C0', desc: 'Highest conductivity' },
    { name: 'Gold', epsilon: 1, tand: 0, sigma: 4.1e7, type: 'conductor', color: '#FFD700', desc: 'Corrosion resistant' },
    { name: 'Aluminum', epsilon: 1, tand: 0, sigma: 3.7e7, type: 'conductor', color: '#A8A8A8', desc: 'Lightweight option' },
    { name: 'Brass', epsilon: 1, tand: 0, sigma: 1.5e7, type: 'conductor', color: '#B5A642', desc: 'Mechanical strength' },
  ],
};

function round(v, d) {
  const factor = Math.pow(10, d);
  return Math.round(v * factor) / factor;
}
