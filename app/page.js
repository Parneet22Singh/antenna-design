'use client';
import { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
  calcPatchDimensions, calcBandwidth, calcLoss, calcGain,
  calcS11Sweep, calcRadiationPattern, getFrequencyBand,
  getCommonFrequencies, MATERIALS
} from '../lib/physics';
import {
  SURROGATE_OUTPUTS,
  buildSensitivitySweep,
  explainSurrogatePrediction,
  physicsReference,
  predictWithSurrogate,
  trainSurrogate,
} from '../lib/surrogate';
import {
  EXPOSURE_LIMITS,
  TISSUES,
  buildBioSweeps,
  calculateBioExposure,
  checkTissueCompatibility,
  explainBioExposure,
  trainBioSurrogate,
} from '../lib/bioExposure';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Legend
} from 'recharts';

// ---- Sub-components ----

function GlowDot({ active }) {
  return (
    <span className={`inline-block w-2 h-2 rounded-full mr-2 ${active ? 'bg-signal' : 'bg-gray-600'}`}
      style={active ? { boxShadow: '0 0 8px #00FFB3' } : {}} />
  );
}

function SectionHeader({ label, icon }) {
  return (
    <div className="flex items-center gap-3 mb-4">
      <span className="text-signal font-display text-xs tracking-widest uppercase opacity-60">//</span>
      <span className="text-xs tracking-widest uppercase font-display" style={{ color: '#7090A0' }}>{icon} {label}</span>
      <div className="flex-1 h-px" style={{ background: 'linear-gradient(90deg, #1A3050, transparent)' }} />
    </div>
  );
}

function MetricCard({ label, value, unit, sub, color = 'signal', highlight = false }) {
  const colors = {
    signal: '#00FFB3',
    wave: '#0066FF',
    plasma: '#FF3366',
    yellow: '#FFD700',
    orange: '#FF8C00',
  };
  const c = colors[color] || colors.signal;
  return (
    <div className="panel p-4" style={highlight ? { borderColor: c, boxShadow: `0 0 15px ${c}20` } : {}}>
      <div className="text-xs mb-1" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>{label}</div>
      <div className="flex items-baseline gap-1">
        <span className="font-display text-2xl font-bold" style={{ color: c, textShadow: `0 0 10px ${c}60` }}>
          {value ?? '—'}
        </span>
        {unit && <span className="text-xs" style={{ color: '#506070' }}>{unit}</span>}
      </div>
      {sub && <div className="text-xs mt-1" style={{ color: '#405060' }}>{sub}</div>}
    </div>
  );
}

function BootSplash({ visible }) {
  const bootSteps = [
    'Loading transmission-line kernel',
    'Calibrating substrate library',
    'Synthesizing RF telemetry',
    'Priming surrogate workspace',
  ];

  if (!visible) return null;

  return (
    <div className="boot-screen">
      <div className="boot-orbit" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div className="boot-panel">
        <div className="text-xs tracking-widest mb-3" style={{ color: '#7090A0', fontFamily: 'Share Tech Mono' }}>
          ANTENNACRAFT BOOT SEQUENCE
        </div>
        <div className="font-display text-3xl md:text-5xl font-black mb-3" style={{ color: '#E0F0FF' }}>
          RF DESIGN CORE
        </div>
        <div className="boot-progress mb-5">
          <span />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {bootSteps.map((step, index) => (
            <div key={step} className="boot-step" style={{ animationDelay: `${index * 0.45}s` }}>
              <span className="boot-led" />
              {step}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function StatusPill({ label, value, tone = 'signal' }) {
  const color = tone === 'plasma' ? '#FF3366' : tone === 'yellow' ? '#FFD700' : '#00FFB3';
  return (
    <div className="status-pill" style={{ borderColor: `${color}55`, color }}>
      <span className="status-pulse" style={{ background: color, boxShadow: `0 0 10px ${color}` }} />
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function TechInput({ label, value, onChange, min, max, step, unit, tooltip }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs flex items-center gap-1" style={{ color: '#7090A0', fontFamily: 'Share Tech Mono' }}>
        {label}
        {tooltip && (
          <span className="tooltip-container cursor-help text-xs" style={{ color: '#405060' }}>
            [?]
            <span className="tooltip-box absolute z-10 bg-panel border border-border text-xs p-2 rounded w-48 mt-1 left-0" style={{ fontFamily: 'Share Tech Mono', color: '#A0B0C0' }}>
              {tooltip}
            </span>
          </span>
        )}
      </label>
      <div className="flex">
        <input
          type="number"
          value={value}
          onChange={e => onChange(parseFloat(e.target.value) || 0)}
          min={min}
          max={max}
          step={step}
          className="tech-input w-full px-3 py-2 text-sm rounded-l"
        />
        {unit && (
          <span className="px-3 py-2 text-xs flex items-center" style={{ background: '#0A1520', border: '1px solid #1A3050', borderLeft: 'none', color: '#506070', fontFamily: 'Share Tech Mono' }}>
            {unit}
          </span>
        )}
      </div>
    </div>
  );
}

function AntennaCanvas({ dims, mode }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    if (!dims || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const pad = 20;
    const scaleX = (W - pad * 2) / dims.gWid;
    const scaleY = (H - pad * 2) / dims.gLen;
    const scale = Math.min(scaleX, scaleY);

    const gW = dims.gWid * scale;
    const gH = dims.gLen * scale;
    const offX = (W - gW) / 2;
    const offY = (H - gH) / 2;

    // Ground plane
    ctx.fillStyle = '#0A2040';
    ctx.fillRect(offX, offY, gW, gH);
    ctx.strokeStyle = '#1A3050';
    ctx.lineWidth = 2;
    ctx.strokeRect(offX, offY, gW, gH);

    // Subtle grid
    ctx.strokeStyle = 'rgba(0,102,255,0.08)';
    ctx.lineWidth = 0.5;
    for (let x = offX; x <= offX + gW; x += gW / 8) {
      ctx.beginPath(); ctx.moveTo(x, offY); ctx.lineTo(x, offY + gH); ctx.stroke();
    }
    for (let y = offY; y <= offY + gH; y += gH / 8) {
      ctx.beginPath(); ctx.moveTo(offX, y); ctx.lineTo(offX + gW, y); ctx.stroke();
    }

    // Patch
    const patchX = offX + (dims.gWid - dims.W) / 2 * scale;
    const patchY = offY + (dims.gLen - dims.L) / 2 * scale;
    const patchW = dims.W * scale;
    const patchH = dims.L * scale;

    const grad = ctx.createLinearGradient(patchX, patchY, patchX + patchW, patchY + patchH);
    grad.addColorStop(0, 'rgba(0,255,179,0.8)');
    grad.addColorStop(1, 'rgba(0,100,150,0.8)');
    ctx.fillStyle = grad;
    ctx.fillRect(patchX, patchY, patchW, patchH);
    ctx.strokeStyle = '#00FFB3';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = '#00FFB3';
    ctx.shadowBlur = 10;
    ctx.strokeRect(patchX, patchY, patchW, patchH);
    ctx.shadowBlur = 0;

    // Feed point
    const fpX = offX + (dims.gWid - dims.W) / 2 * scale + dims.feed_x * scale;
    const fpY = offY + (dims.gLen - dims.L) / 2 * scale + dims.feed_y * scale;
    ctx.beginPath();
    ctx.arc(fpX, fpY, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#FF3366';
    ctx.shadowColor = '#FF3366';
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Feed line
    ctx.strokeStyle = '#FF3366';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(fpX, fpY);
    ctx.lineTo(fpX, offY + gH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Labels
    ctx.font = '9px Share Tech Mono';
    ctx.fillStyle = '#7090A0';
    ctx.fillText(`W=${dims.W}mm`, patchX + 2, patchY - 4);
    ctx.fillText(`L=${dims.L}mm`, offX + gW + 3, patchY + patchH / 2);

    // Corner markers
    const cornerSize = 8;
    ctx.strokeStyle = '#00FFB3';
    ctx.lineWidth = 1.5;
    [[offX, offY], [offX + gW, offY], [offX, offY + gH], [offX + gW, offY + gH]].forEach(([cx, cy], i) => {
      ctx.beginPath();
      const sx = i % 2 === 0 ? 1 : -1;
      const sy = i < 2 ? 1 : -1;
      ctx.moveTo(cx, cy + sy * cornerSize);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + sx * cornerSize, cy);
      ctx.stroke();
    });

    // Ground plane label
    ctx.fillStyle = '#304050';
    ctx.font = '8px Share Tech Mono';
    ctx.fillText(`GND ${dims.gWid}×${dims.gLen}mm`, offX + 4, offY + gH - 4);

  }, [dims]);

  return (
    <canvas
      ref={canvasRef}
      width={400}
      height={300}
      className="w-full rounded"
      style={{ background: '#050A0E', imageRendering: 'crisp-edges' }}
    />
  );
}

function RadiationPatternChart({ data }) {
  if (!data) return null;
  const { eplane, hplane } = data;
  // Normalize
  const maxE = Math.max(...eplane.map(d => d.gain));
  const maxH = Math.max(...hplane.map(d => d.gain));
  const combined = eplane.map((d, i) => ({
    theta: d.theta + '°',
    'E-plane': Math.round(d.gain / maxE * 100) / 100,
    'H-plane': Math.round(hplane[i].gain / maxH * 100) / 100,
  }));

  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={combined}>
        <CartesianGrid strokeDasharray="3 3" stroke="#1A3050" />
        <XAxis dataKey="theta" tick={{ fill: '#506070', fontSize: 9, fontFamily: 'Share Tech Mono' }} interval={9} />
        <YAxis domain={[0, 1]} tick={{ fill: '#506070', fontSize: 9, fontFamily: 'Share Tech Mono' }} />
        <Tooltip contentStyle={{ background: '#0A1520', border: '1px solid #1A3050', fontFamily: 'Share Tech Mono', fontSize: 11 }} />
        <Legend wrapperStyle={{ fontSize: 10, fontFamily: 'Share Tech Mono' }} />
        <Line type="monotone" dataKey="E-plane" stroke="#00FFB3" strokeWidth={2} dot={false} />
        <Line type="monotone" dataKey="H-plane" stroke="#0066FF" strokeWidth={2} dot={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

function S11Chart({ data, freqGHz }) {
  if (!data) return null;
  return (
    <ResponsiveContainer width="100%" height={200}>
      <LineChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#1A3050" />
        <XAxis dataKey="f" label={{ value: 'GHz', position: 'insideBottomRight', fill: '#506070', fontSize: 9 }}
          tick={{ fill: '#506070', fontSize: 9, fontFamily: 'Share Tech Mono' }} />
        <YAxis domain={[-40, 0]} tick={{ fill: '#506070', fontSize: 9, fontFamily: 'Share Tech Mono' }}
          label={{ value: 'dB', angle: -90, position: 'insideLeft', fill: '#506070', fontSize: 9 }} />
        <Tooltip contentStyle={{ background: '#0A1520', border: '1px solid #1A3050', fontFamily: 'Share Tech Mono', fontSize: 11 }}
          formatter={(v) => [`${v} dB`, 'S11']} />
        <Line type="monotone" dataKey="s11" stroke="#FF3366" strokeWidth={2} dot={false} />
        {/* -10dB reference */}
        <Line type="monotone" data={data.map(d => ({ f: d.f, ref: -10 }))} dataKey="ref"
          stroke="#FFD700" strokeWidth={1} strokeDasharray="4 4" dot={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

function TinyParityPlot({ rows, targetIndex }) {
  if (!rows?.length) return null;
  const values = rows.flatMap(row => [row.truth[targetIndex], row.pred[targetIndex]]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const map = value => 30 + ((value - min) / span) * 220;

  return (
    <svg width="100%" height="280" viewBox="0 0 280 280" role="img" aria-label="Parity plot">
      <rect x="0" y="0" width="280" height="280" fill="transparent" />
      <line x1="30" y1="250" x2="250" y2="30" stroke="#FFD700" strokeWidth="1" strokeDasharray="5 5" />
      {rows.map((row, i) => (
        <circle
          key={i}
          cx={map(row.truth[targetIndex])}
          cy={280 - map(row.pred[targetIndex])}
          r="2.2"
          fill="rgba(0,255,179,0.55)"
        />
      ))}
      <line x1="30" y1="250" x2="250" y2="250" stroke="#1A3050" />
      <line x1="30" y1="30" x2="30" y2="250" stroke="#1A3050" />
      <text x="128" y="273" fill="#506070" fontSize="9" fontFamily="Share Tech Mono" textAnchor="middle">Physics engine</text>
      <text x="8" y="146" fill="#506070" fontSize="9" fontFamily="Share Tech Mono" transform="rotate(-90 8 146)" textAnchor="middle">Surrogate</text>
    </svg>
  );
}

function ResidualBars({ rows, targetIndex }) {
  if (!rows?.length) return null;
  const residuals = rows.map(row => row.pred[targetIndex] - row.truth[targetIndex]);
  const buckets = Array.from({ length: 18 }, () => 0);
  const maxAbs = Math.max(...residuals.map(Math.abs)) || 1;
  residuals.forEach(value => {
    const idx = Math.min(17, Math.max(0, Math.floor(((value + maxAbs) / (2 * maxAbs)) * 18)));
    buckets[idx] += 1;
  });
  const maxCount = Math.max(...buckets) || 1;

  return (
    <div className="h-48 flex items-end gap-1 px-2" style={{ borderBottom: '1px solid #1A3050' }}>
      {buckets.map((count, index) => (
        <div
          key={index}
          className="flex-1"
          title={`${count} samples`}
          style={{
            height: `${Math.max(4, (count / maxCount) * 170)}px`,
            background: index < 9 ? 'rgba(0,102,255,0.55)' : 'rgba(255,51,102,0.55)',
            border: '1px solid rgba(255,255,255,0.06)',
          }}
        />
      ))}
    </div>
  );
}

function ExplainableAI({ explanation, target }) {
  if (!explanation) return null;
  const strongest = explanation.sensitivities[0];

  return (
    <div className="panel p-5 xai-panel">
      <SectionHeader label="Explainable AI Report" icon="XAI" />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-5">
        <div className="explain-card lg:col-span-2">
          <div className="text-xs mb-2" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>MODEL STORY</div>
          <div className="space-y-2 text-sm" style={{ color: '#B8CCE0', lineHeight: 1.65 }}>
            {explanation.narrative.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </div>
        <div className="explain-card">
          <div className="text-xs mb-2" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>CURRENT TARGET</div>
          <div className="font-display text-xl mb-2" style={{ color: '#00FFB3' }}>{target.label}</div>
          <div className="text-xs" style={{ color: '#A0B0C0', fontFamily: 'Share Tech Mono', lineHeight: 1.6 }}>
            Prediction: <span style={{ color: '#E0F0FF' }}>{explanation.prediction} {target.unit}</span>
          </div>
          {strongest && (
            <div className="mt-3 text-xs" style={{ color: '#FFD700', fontFamily: 'Share Tech Mono', lineHeight: 1.6 }}>
              Most sensitive input: {strongest.label}. A small increase {strongest.direction} this output by about {Math.abs(strongest.change)} {target.unit}.
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="explain-card">
          <div className="text-xs mb-3" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>LOCAL SENSITIVITY</div>
          <div className="space-y-3">
            {explanation.sensitivities.map((item) => (
              <div key={item.label}>
                <div className="flex justify-between text-xs mb-1" style={{ fontFamily: 'Share Tech Mono' }}>
                  <span style={{ color: '#A0B0C0' }}>{item.label}</span>
                  <span style={{ color: item.change >= 0 ? '#00FFB3' : '#FF3366' }}>
                    {item.change >= 0 ? '+' : ''}{item.change} {target.unit}
                  </span>
                </div>
                <div className="explain-meter">
                  <span style={{ width: `${Math.min(100, item.absChange / (explanation.sensitivities[0]?.absChange || 1) * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="explain-card">
          <div className="text-xs mb-3" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>ENGINEERED FEATURES</div>
          <div className="space-y-3 max-h-72 overflow-auto pr-1">
            {explanation.features.slice(0, 8).map((feature) => (
              <div key={feature.key}>
                <div className="flex justify-between text-xs mb-1" style={{ fontFamily: 'Share Tech Mono' }}>
                  <span style={{ color: '#A0B0C0' }}>{feature.label}</span>
                  <span style={{ color: feature.zScore >= 0 ? '#00FFB3' : '#FF3366' }}>{feature.signal}</span>
                </div>
                <div className="text-[10px] mb-1" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>
                  value={feature.value} {feature.unit} | z={feature.zScore}
                </div>
                <div className="text-[10px]" style={{ color: '#6F8295', lineHeight: 1.5 }}>
                  {feature.reason}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="explain-card mt-4">
        <div className="text-xs mb-2" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>NEAREST RBF ACTIVATIONS</div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          {explanation.centerActivations.map((center) => (
            <div key={center.index} className="activation-chip">
              <span>Center {center.index}</span>
              <strong>{center.activation}</strong>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function BioExposureTab({ freqGHz, gainEstimate }) {
  const [bioMode, setBioMode] = useState('exposure');
  const [inputPowerW, setInputPowerW] = useState(0.25);
  const [gainDbi, setGainDbi] = useState(gainEstimate ?? 6);
  const [distanceM, setDistanceM] = useState(0.15);
  const [exposureSeconds, setExposureSeconds] = useState(300);
  const [tissueIdx, setTissueIdx] = useState(1);
  const [reference, setReference] = useState('public');
  const [couplingFactor, setCouplingFactor] = useState(0.35);
  const [massKg, setMassKg] = useState(0.02);
  const [threshold, setThreshold] = useState(0.15);
  const [measuredEps, setMeasuredEps] = useState(52.7);
  const [measuredSigma, setMeasuredSigma] = useState(1.74);
  const [measuredDensity, setMeasuredDensity] = useState(1090);
  const [bioRun, setBioRun] = useState(null);

  const tissue = TISSUES[tissueIdx];
  const bioInput = {
    frequencyGHz: freqGHz,
    inputPowerW,
    gainDbi,
    distanceM,
    exposureSeconds,
    tissue,
    reference,
    couplingFactor,
    organismMassKg: massKg,
  };
  const exposure = calculateBioExposure(bioInput);
  const sweeps = useMemo(() => buildBioSweeps(bioInput), [freqGHz, inputPowerW, gainDbi, distanceM, exposureSeconds, tissueIdx, reference, couplingFactor, massKg]);
  const bioExplanation = explainBioExposure(bioInput, exposure);
  const compatibility = checkTissueCompatibility(tissue, {
    epsilon: measuredEps,
    sigma: measuredSigma,
    density: measuredDensity,
  }, threshold);

  const runBioSurrogate = useCallback(() => {
    setBioRun(trainBioSurrogate(900));
  }, []);

  const ratioColor = exposure.riskIndex <= 0.5 ? 'signal' : exposure.riskIndex <= 1 ? 'yellow' : 'plasma';

  return (
    <div className="flex flex-col gap-6">
      <div className="panel p-5">
        <SectionHeader label="Bio-Exposure Pipeline" icon="BIO" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {[
            ['RF source', 'Antenna/MIC frequency, power, gain'],
            ['Field estimate', 'Power density and electric field'],
            ['Living medium', 'Tissue dielectric and thermal properties'],
            ['Effect metrics', 'SAR, thermal rise, reference ratios'],
          ].map(([title, body], index) => (
            <div key={title} className="explain-card">
              <div className="text-xs mb-2" style={{ color: '#00FFB3', fontFamily: 'Share Tech Mono' }}>0{index + 1} / {title}</div>
              <div className="text-xs" style={{ color: '#A0B0C0', lineHeight: 1.6 }}>{body}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto">
        {[
          ['exposure', 'BIO EXPOSURE'],
          ['compatibility', 'TISSUE CHECKER'],
          ['surrogate', 'BIO SURROGATE'],
        ].map(([id, label]) => (
          <button key={id} onClick={() => setBioMode(id)}
            className="px-4 py-2 text-xs font-display tracking-widest"
            style={{
              background: bioMode === id ? 'rgba(0,255,179,0.1)' : 'rgba(10,21,32,0.72)',
              border: `1px solid ${bioMode === id ? '#00FFB3' : '#1A3050'}`,
              color: bioMode === id ? '#00FFB3' : '#7090A0',
              borderRadius: 6,
            }}>
            {label}
          </button>
        ))}
      </div>

      {bioMode === 'exposure' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="flex flex-col gap-4">
            <div className="panel p-5">
              <SectionHeader label="Exposure Inputs" icon="RF" />
              <div className="space-y-3">
                <TechInput label="INPUT POWER" value={inputPowerW} onChange={setInputPowerW} min={0.001} max={5} step={0.01} unit="W" />
                <TechInput label="ANTENNA / MIC GAIN" value={gainDbi} onChange={setGainDbi} min={-10} max={20} step={0.1} unit="dBi" />
                <TechInput label="DISTANCE TO ORGANISM" value={distanceM} onChange={setDistanceM} min={0.005} max={2} step={0.005} unit="m" />
                <TechInput label="EXPOSURE DURATION" value={exposureSeconds} onChange={setExposureSeconds} min={1} max={7200} step={10} unit="s" />
                <TechInput label="COUPLING FACTOR" value={couplingFactor} onChange={setCouplingFactor} min={0.01} max={1} step={0.01} unit="0-1" />
                <TechInput label="ORGANISM / SAMPLE MASS" value={massKg} onChange={setMassKg} min={0.001} max={5} step={0.001} unit="kg" />
                <div className="flex flex-col gap-1">
                  <label className="text-xs" style={{ color: '#7090A0', fontFamily: 'Share Tech Mono' }}>TISSUE / ORGANISM MEDIUM</label>
                  <select value={tissueIdx} onChange={e => setTissueIdx(+e.target.value)} className="tech-input px-3 py-2 text-xs rounded w-full">
                    {TISSUES.map((item, i) => <option key={item.name} value={i}>{item.name} - {item.category}</option>)}
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs" style={{ color: '#7090A0', fontFamily: 'Share Tech Mono' }}>REFERENCE SET</label>
                  <select value={reference} onChange={e => setReference(e.target.value)} className="tech-input px-3 py-2 text-xs rounded w-full">
                    {Object.entries(EXPOSURE_LIMITS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="xl:col-span-2 flex flex-col gap-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <MetricCard label="POWER DENSITY" value={exposure.powerDensity} unit="W/m2" color={ratioColor} highlight />
              <MetricCard label="E-FIELD" value={exposure.electricField} unit="V/m" color="wave" />
              <MetricCard label="SAR" value={exposure.sar} unit="W/kg" color={ratioColor} highlight />
              <MetricCard label="TEMP RISE" value={exposure.deltaT} unit="K" color="yellow" />
              <MetricCard label="EIRP" value={exposure.eirpW} unit="W" color="orange" />
              <MetricCard label="ABSORBED POWER" value={exposure.absorbedPower} unit="W" color="plasma" />
              <MetricCard label="REF RATIO" value={exposure.riskIndex} unit="x" color={ratioColor} sub={exposure.status} />
              <MetricCard label="DRIVER" value={exposure.dominantDriver} color="signal" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="panel p-5">
                <SectionHeader label="SAR vs Distance" icon="D" />
                <ResponsiveContainer width="100%" height={230}>
                  <LineChart data={sweeps.distance}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1A3050" />
                    <XAxis dataKey="x" tick={{ fill: '#506070', fontSize: 10, fontFamily: 'Share Tech Mono' }} />
                    <YAxis tick={{ fill: '#506070', fontSize: 10, fontFamily: 'Share Tech Mono' }} />
                    <Tooltip contentStyle={{ background: '#0A1520', border: '1px solid #1A3050', fontFamily: 'Share Tech Mono', fontSize: 11 }} />
                    <Line type="monotone" dataKey="sar" stroke="#00FFB3" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="risk" stroke="#FF3366" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div className="panel p-5">
                <SectionHeader label="SAR vs Power" icon="P" />
                <ResponsiveContainer width="100%" height={230}>
                  <LineChart data={sweeps.power}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1A3050" />
                    <XAxis dataKey="x" tick={{ fill: '#506070', fontSize: 10, fontFamily: 'Share Tech Mono' }} />
                    <YAxis tick={{ fill: '#506070', fontSize: 10, fontFamily: 'Share Tech Mono' }} />
                    <Tooltip contentStyle={{ background: '#0A1520', border: '1px solid #1A3050', fontFamily: 'Share Tech Mono', fontSize: 11 }} />
                    <Line type="monotone" dataKey="sar" stroke="#FFD700" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="deltaT" stroke="#0066FF" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="panel p-5">
              <SectionHeader label="Biological Interpretation" icon="XAI" />
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="explain-card">
                  <div className="text-xs mb-2" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>PRIMARY MODELED EFFECT</div>
                  <div className="font-display text-lg mb-2" style={{ color: '#00FFB3' }}>{bioExplanation.primaryEffect}</div>
                  <div className="text-xs" style={{ color: '#A0B0C0', lineHeight: 1.7 }}>
                    The model estimates RF energy absorption using SAR = sigma * E^2 / rho and a first-order temperature rise from exposure duration and heat capacity.
                  </div>
                </div>
                <div className="explain-card">
                  <div className="text-xs mb-3" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>DOMINANT FACTORS</div>
                  <div className="space-y-2">
                    {bioExplanation.factors.slice(0, 4).map((factor) => (
                      <div key={factor.label} className="text-xs" style={{ color: '#A0B0C0', lineHeight: 1.5 }}>
                        <span style={{ color: '#FFD700' }}>{factor.label}:</span> {factor.text}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="mt-4 text-xs" style={{ color: '#FFB4C7', fontFamily: 'Share Tech Mono', lineHeight: 1.7 }}>
                Caveat: this is a screening model, not a full-wave biological simulation. It does not model perfusion, thermoregulation, organism geometry, or non-thermal mechanisms.
              </div>
            </div>
          </div>
        </div>
      )}

      {bioMode === 'compatibility' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="panel p-5">
            <SectionHeader label="Tissue Compatibility Checker" icon="TISSUE" />
            <div className="space-y-3">
              <div className="flex flex-col gap-1">
                <label className="text-xs" style={{ color: '#7090A0', fontFamily: 'Share Tech Mono' }}>REFERENCE TISSUE</label>
                <select value={tissueIdx} onChange={e => setTissueIdx(+e.target.value)} className="tech-input px-3 py-2 text-xs rounded w-full">
                  {TISSUES.map((item, i) => <option key={item.name} value={i}>{item.name}</option>)}
                </select>
              </div>
              <TechInput label="MEASURED PERMITTIVITY" value={measuredEps} onChange={setMeasuredEps} min={1} max={100} step={0.1} unit="er" />
              <TechInput label="MEASURED CONDUCTIVITY" value={measuredSigma} onChange={setMeasuredSigma} min={0.001} max={10} step={0.01} unit="S/m" />
              <TechInput label="MEASURED DENSITY" value={measuredDensity} onChange={setMeasuredDensity} min={100} max={2000} step={5} unit="kg/m3" />
              <TechInput label="TOLERANCE THRESHOLD" value={threshold} onChange={setThreshold} min={0.01} max={1} step={0.01} unit="ratio" />
            </div>
          </div>

          <div className="lg:col-span-2 flex flex-col gap-5">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <MetricCard label="SIMILARITY" value={compatibility.similarity} unit="%" color={compatibility.compatible ? 'signal' : 'plasma'} highlight />
              <MetricCard label="AVG DIFFERENCE" value={compatibility.avgDiff} unit="%" color="yellow" />
              <MetricCard label="PERMITTIVITY DELTA" value={compatibility.permDiff} unit="%" color="wave" />
              <MetricCard label="CONDUCTIVITY DELTA" value={compatibility.condDiff} unit="%" color="orange" />
            </div>
            <div className="panel p-5">
              <SectionHeader label="Reference vs Measured" icon="CMP" />
              <ResponsiveContainer width="100%" height={260}>
                <RadarChart data={[
                  { metric: 'Permittivity', reference: tissue.epsilon, measured: measuredEps },
                  { metric: 'Conductivity x20', reference: tissue.sigma * 20, measured: measuredSigma * 20 },
                  { metric: 'Density /20', reference: tissue.density / 20, measured: measuredDensity / 20 },
                ]}>
                  <PolarGrid stroke="#1A3050" />
                  <PolarAngleAxis dataKey="metric" tick={{ fill: '#7090A0', fontSize: 10 }} />
                  <PolarRadiusAxis tick={{ fill: '#506070', fontSize: 9 }} />
                  <Radar name="Reference" dataKey="reference" stroke="#00FFB3" fill="#00FFB3" fillOpacity={0.18} />
                  <Radar name="Measured" dataKey="measured" stroke="#FF3366" fill="#FF3366" fillOpacity={0.12} />
                  <Legend />
                </RadarChart>
              </ResponsiveContainer>
              <div className="text-xs mt-3" style={{ color: '#A0B0C0', fontFamily: 'Share Tech Mono' }}>
                Result: {compatibility.compatible ? 'compatible within selected tolerance' : 'not compatible within selected tolerance'}.
              </div>
            </div>
          </div>
        </div>
      )}

      {bioMode === 'surrogate' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="panel p-5">
            <SectionHeader label="Bio Surrogate" icon="ML" />
            <div className="text-xs mb-4" style={{ color: '#A0B0C0', lineHeight: 1.7 }}>
              This validates a fast bio-exposure surrogate against synthetic samples generated from the SAR/power-density screening model.
            </div>
            <button onClick={runBioSurrogate} className="btn-primary w-full py-3 rounded">TRAIN BIO SURROGATE</button>
          </div>
          <div className="lg:col-span-2">
            {bioRun ? (
              <div className="flex flex-col gap-4">
                <div className="panel p-4">
                  <div className="text-xs" style={{ color: '#FFD700', fontFamily: 'Share Tech Mono', lineHeight: 1.7 }}>
                    Model: {bioRun.model}. This is a transparent physics-embedded baseline for SAR/exposure screening, not a full-wave or experimental biological validation.
                  </div>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {bioRun.metrics.map((metric) => (
                    <MetricCard key={metric.key} label={`${metric.label} R2`} value={metric.r2} sub={`RMSE ${metric.rmse} ${metric.unit}`} color={metric.r2 > 0.98 ? 'signal' : 'yellow'} />
                  ))}
                </div>
              </div>
            ) : (
              <div className="panel p-10 text-center">
                <div className="font-display text-xl mb-3" style={{ color: '#00FFB3' }}>Bio surrogate not trained yet</div>
                <div className="text-xs" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>
                  Train it to report held-out SAR, temperature-rise, power-density, and reference-ratio metrics.
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SurrogateTab({ freqGHz, h_mm, substrate }) {
  const [sampleCount, setSampleCount] = useState(1200);
  const [hiddenUnits, setHiddenUnits] = useState(160);
  const [ridge, setRidge] = useState(0.0015);
  const [targetKey, setTargetKey] = useState('L');
  const [training, setTraining] = useState(false);
  const [run, setRun] = useState(null);
  const [liveFreq, setLiveFreq] = useState(freqGHz);
  const [liveH, setLiveH] = useState(h_mm);
  const [liveEps, setLiveEps] = useState(substrate.epsilon);
  const [liveTanD, setLiveTanD] = useState(substrate.tand);

  const targetIndex = SURROGATE_OUTPUTS.findIndex(output => output.key === targetKey);
  const target = SURROGATE_OUTPUTS[targetIndex] || SURROGATE_OUTPUTS[0];

  const train = useCallback(() => {
    setTraining(true);
    window.setTimeout(() => {
      const trained = trainSurrogate({
        nSamples: sampleCount,
        hiddenUnits,
        ridge,
        seed: 42,
      });
      setRun(trained);
      setTraining(false);
    }, 20);
  }, [sampleCount, hiddenUnits, ridge]);

  const liveInput = [liveFreq, liveH, liveEps, liveTanD];
  const livePrediction = run ? predictWithSurrogate(run.model, liveInput) : null;
  const livePhysics = run ? physicsReference(liveInput) : null;
  const explanation = run ? explainSurrogatePrediction(run.model, liveInput, targetKey) : null;
  const sweep = useMemo(() => (
    run ? buildSensitivitySweep(run.model, liveInput, targetKey) : []
  ), [run, liveFreq, liveH, liveEps, liveTanD, targetKey]);

  const exportDataset = useCallback(() => {
    if (!run) return;
    const header = ['freq_GHz', 'h_mm', 'epsilon_r', 'tan_delta', ...SURROGATE_OUTPUTS.map(o => o.key)];
    const rows = run.dataset.map(row => [...row.input, ...row.output].map(value => Number(value).toPrecision(8)).join(','));
    const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'surrogate_physics_dataset.csv';
    a.click();
    URL.revokeObjectURL(url);
  }, [run]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
      <div className="flex flex-col gap-4">
        <div className="panel p-5">
          <SectionHeader label="Training Configuration" icon="ML" />
          <div className="space-y-3">
            <TechInput label="SYNTHETIC SAMPLES" value={sampleCount} onChange={setSampleCount} min={400} max={5000} step={100} unit="rows" />
            <TechInput label="RBF CENTERS" value={hiddenUnits} onChange={setHiddenUnits} min={32} max={260} step={8} unit="basis" />
            <TechInput label="RIDGE LAMBDA" value={ridge} onChange={setRidge} min={0.001} max={0.2} step={0.001} unit="L2" />
            <div className="flex flex-col gap-1">
              <label className="text-xs" style={{ color: '#7090A0', fontFamily: 'Share Tech Mono' }}>TARGET FOR PLOTS</label>
              <select value={targetKey} onChange={e => setTargetKey(e.target.value)} className="tech-input px-3 py-2 text-xs rounded w-full">
                {SURROGATE_OUTPUTS.map(output => (
                  <option key={output.key} value={output.key}>{output.label}</option>
                ))}
              </select>
            </div>
            <button onClick={train} disabled={training} className="btn-primary w-full py-3 rounded">
              {training ? 'TRAINING...' : 'TRAIN SURROGATE'}
            </button>
          </div>
        </div>

        <div className="panel p-5">
          <SectionHeader label="Method Audit" icon="REF" />
          <div className="space-y-2 text-xs" style={{ color: '#7090A0', fontFamily: 'Share Tech Mono', lineHeight: 1.65 }}>
            <div>Generator: in-app transmission-line physics engine.</div>
            <div>Inputs: frequency, substrate height, relative permittivity, loss tangent.</div>
            <div>Outputs: patch L/W, effective permittivity, fractional bandwidth, gain, minimum S11.</div>
            <div>Validation: fixed 80/20 holdout split, reported RMSE/MAE/R2 against physics outputs.</div>
            <div style={{ color: '#FFD700' }}>Scope: this validates the surrogate against the analytical model, not against CST/HFSS/full-wave data.</div>
          </div>
        </div>
      </div>

      <div className="xl:col-span-2 flex flex-col gap-6">
        {run ? (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              {run.testMetrics.map(metric => (
                <MetricCard
                  key={metric.key}
                  label={`${metric.label} R2`}
                  value={metric.r2}
                  sub={`RMSE ${metric.rmse} ${metric.unit}`}
                  color={metric.r2 > 0.98 ? 'signal' : metric.r2 > 0.9 ? 'yellow' : 'plasma'}
                />
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="panel p-5">
                <SectionHeader label={`Parity Plot: ${target.label}`} icon="PLOT" />
                <TinyParityPlot rows={run.parity} targetIndex={targetIndex} />
                <div className="text-xs mt-2" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>
                  Dashed line is perfect agreement with the physics engine.
                </div>
              </div>

              <div className="panel p-5">
                <SectionHeader label={`Residuals: ${target.label}`} icon="ERR" />
                <ResidualBars rows={run.parity} targetIndex={targetIndex} />
                <div className="text-xs mt-2" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>
                  Residual = surrogate minus physics reference.
                </div>
              </div>
            </div>

            <div className="panel p-5">
              <SectionHeader label={`Frequency Sweep: ${target.label}`} icon="SWEEP" />
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={sweep}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1A3050" />
                  <XAxis dataKey="f" tick={{ fill: '#506070', fontSize: 10, fontFamily: 'Share Tech Mono' }} />
                  <YAxis tick={{ fill: '#506070', fontSize: 10, fontFamily: 'Share Tech Mono' }} />
                  <Tooltip contentStyle={{ background: '#0A1520', border: '1px solid #1A3050', fontFamily: 'Share Tech Mono', fontSize: 11 }} />
                  <Legend wrapperStyle={{ fontSize: 10, fontFamily: 'Share Tech Mono' }} />
                  <Line type="monotone" dataKey="physics" stroke="#00FFB3" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="surrogate" stroke="#FF3366" strokeWidth={2} strokeDasharray="5 5" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="panel p-5">
              <SectionHeader label="Live Forward Prediction" icon="LIVE" />
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
                <TechInput label="FREQUENCY" value={liveFreq} onChange={setLiveFreq} min={0.6} max={12} step={0.05} unit="GHz" />
                <TechInput label="HEIGHT" value={liveH} onChange={setLiveH} min={0.2} max={5} step={0.05} unit="mm" />
                <TechInput label="EPSILON R" value={liveEps} onChange={setLiveEps} min={2} max={12} step={0.1} unit="er" />
                <TechInput label="TAN DELTA" value={liveTanD} onChange={setLiveTanD} min={0.0002} max={0.03} step={0.0001} unit="loss" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs" style={{ fontFamily: 'Share Tech Mono', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #1A3050' }}>
                      {['Output', 'Surrogate', 'Physics', 'Abs. Error'].map(h => (
                        <th key={h} className="py-2 px-3 text-left" style={{ color: '#506070' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {SURROGATE_OUTPUTS.map(output => {
                      const pred = livePrediction?.[output.key];
                      const phys = livePhysics?.[output.key];
                      const err = Math.abs((pred ?? 0) - (phys ?? 0));
                      return (
                        <tr key={output.key} style={{ borderBottom: '1px solid #0F2030' }}>
                          <td className="py-2 px-3" style={{ color: '#A0B0C0' }}>{output.label}</td>
                          <td className="py-2 px-3" style={{ color: '#00FFB3' }}>{pred} {output.unit}</td>
                          <td className="py-2 px-3" style={{ color: '#E0F0FF' }}>{phys} {output.unit}</td>
                          <td className="py-2 px-3" style={{ color: '#FFD700' }}>{err.toPrecision(4)} {output.unit}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <button onClick={exportDataset} className="btn-export mt-4 px-4 py-2 rounded">EXPORT SYNTHETIC DATASET</button>
            </div>

            <ExplainableAI explanation={explanation} target={target} />
          </>
        ) : (
          <div className="panel p-10 text-center">
            <div className="font-display text-xl mb-3" style={{ color: '#00FFB3' }}>Surrogate model not trained yet</div>
            <div className="text-xs max-w-xl mx-auto" style={{ color: '#506070', fontFamily: 'Share Tech Mono', lineHeight: 1.8 }}>
              Train a seeded surrogate to reproduce the analytical physics engine. The resulting metrics, plots, and dataset export are intended for transparent experiments and paper-ready reporting.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---- Comparison Table ----
function ComparisonTable({ entries }) {
  if (entries.length === 0) return (
    <div className="text-center py-8" style={{ color: '#304050', fontFamily: 'Share Tech Mono', fontSize: 12 }}>
      No designs saved. Click [SAVE TO COMPARE] after calculating.
    </div>
  );
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs" style={{ fontFamily: 'Share Tech Mono', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ borderBottom: '1px solid #1A3050' }}>
            {['Label', 'Freq', 'Substrate', 'W', 'L', 'BW', 'Gain', 'η_c'].map(h => (
              <th key={h} className="py-2 px-3 text-left" style={{ color: '#506070' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map((e, i) => (
            <tr key={i} className="compare-row" style={{ borderBottom: '1px solid #0F2030' }}>
              <td className="py-2 px-3" style={{ color: '#00FFB3' }}>{e.label}</td>
              <td className="py-2 px-3" style={{ color: '#E0F0FF' }}>{e.freqGHz} GHz</td>
              <td className="py-2 px-3" style={{ color: '#A0B0C0' }}>{e.substrate}</td>
              <td className="py-2 px-3" style={{ color: '#E0F0FF' }}>{e.dims?.W} mm</td>
              <td className="py-2 px-3" style={{ color: '#E0F0FF' }}>{e.dims?.L} mm</td>
              <td className="py-2 px-3" style={{ color: '#FFD700' }}>{e.bw?.BW} MHz</td>
              <td className="py-2 px-3" style={{ color: '#0066FF' }}>{e.gain?.gain_dB} dBi</td>
              <td className="py-2 px-3" style={{ color: '#FF8C00' }}>{e.loss?.eta_c ?? '—'}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---- Main App ----
export default function AntennaDesigner() {
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState('calculator');
  const [mode, setMode] = useState('standard');
  const [freqGHz, setFreqGHz] = useState(2.45);
  const [h_mm, setH_mm] = useState(1.6);
  const [substrateIdx, setSubstrateIdx] = useState(0);
  const [conductorIdx, setConductorIdx] = useState(0);
  const [results, setResults] = useState(null);
  const [compared, setCompared] = useState([]);
  const [designLabel, setDesignLabel] = useState('Design A');
  const [calcCount, setCalcCount] = useState(0);

  const substrate = MATERIALS.substrates[substrateIdx];
  const conductor = MATERIALS.conductors[conductorIdx];

  useEffect(() => {
    const timer = window.setTimeout(() => setBooting(false), 3800);
    return () => window.clearTimeout(timer);
  }, []);

  const calculate = useCallback(() => {
    const dims = calcPatchDimensions(freqGHz, h_mm, substrate.epsilon);
    const bw = calcBandwidth(freqGHz, h_mm, substrate.epsilon, substrate.tand);
    const loss = calcLoss(freqGHz, h_mm, substrate.epsilon, substrate.tand, conductor.sigma);
    const gain = calcGain(substrate.epsilon, dims.W, dims.L, h_mm, freqGHz);
    const s11 = calcS11Sweep(freqGHz, h_mm, substrate.epsilon, substrate.tand);
    const pattern = calcRadiationPattern(dims.W, dims.L, freqGHz, substrate.epsilon);
    const band = getFrequencyBand(freqGHz);
    setResults({ dims, bw, loss, gain, s11, pattern, band });
    setCalcCount(c => c + 1);
  }, [freqGHz, h_mm, substrate, conductor]);

  const saveToCompare = useCallback(() => {
    if (!results) return;
    setCompared(prev => [...prev.slice(-4), {
      label: designLabel,
      freqGHz,
      substrate: substrate.name,
      ...results,
    }]);
  }, [results, designLabel, freqGHz, substrate]);

  const exportJSON = useCallback(() => {
    if (!results) return;
    const data = JSON.stringify({ freqGHz, h_mm, substrate: substrate.name, conductor: conductor.name, ...results }, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `antenna_${freqGHz}GHz.json`;
    a.click();
  }, [results, freqGHz, h_mm, substrate, conductor]);

  const exportCSV = useCallback(() => {
    if (!results) return;
    const { dims, bw, loss, gain } = results;
    const rows = [
      ['Parameter', 'Value', 'Unit'],
      ['Frequency', freqGHz, 'GHz'],
      ['Substrate Height', h_mm, 'mm'],
      ['Substrate', substrate.name, ''],
      ['Conductor', conductor.name, ''],
      ['Patch Width', dims.W, 'mm'],
      ['Patch Length', dims.L, 'mm'],
      ['Ground Width', dims.gWid, 'mm'],
      ['Ground Length', dims.gLen, 'mm'],
      ['Feed X', dims.feed_x, 'mm'],
      ['Feed Y', dims.feed_y, 'mm'],
      ['Eff. Permittivity', dims.eff_er, ''],
      ['Bandwidth', bw.BW, 'MHz'],
      ['Q Factor', bw.Q, ''],
      ['Gain', gain.gain_dB, 'dBi'],
      ['Conductor Efficiency', loss.eta_c, '%'],
    ];
    const csv = rows.map(r => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `antenna_${freqGHz}GHz.csv`; a.click();
  }, [results, freqGHz, h_mm, substrate, conductor]);

  const commonFreqs = getCommonFrequencies();

  const tabs = [
    { id: 'calculator', label: 'CALCULATOR' },
    { id: 'analysis', label: 'RF ANALYSIS' },
    { id: 'patterns', label: 'PATTERNS' },
    { id: 'surrogate', label: 'ML SURROGATE' },
    { id: 'bio', label: 'BIO EXPOSURE' },
    { id: 'compare', label: `COMPARE (${compared.length})` },
    { id: 'materials', label: 'MATERIALS' },
  ];

  return (
    <div className="min-h-screen grid-bg" style={{ background: '#050A0E' }}>
      <BootSplash visible={booting} />
      {/* Header */}
      <header className="border-b" style={{ borderColor: '#1A3050', background: 'rgba(5,10,14,0.95)', backdropFilter: 'blur(10px)' }}>
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="relative">
              <svg width="36" height="36" viewBox="0 0 36 36">
                <circle cx="18" cy="18" r="16" fill="none" stroke="#1A3050" strokeWidth="1" />
                <circle cx="18" cy="18" r="11" fill="none" stroke="#00FFB340" strokeWidth="1" />
                <circle cx="18" cy="18" r="6" fill="none" stroke="#00FFB370" strokeWidth="1" />
                <line x1="18" y1="2" x2="18" y2="34" stroke="#00FFB330" strokeWidth="0.5" />
                <line x1="2" y1="18" x2="34" y2="18" stroke="#00FFB330" strokeWidth="0.5" />
                <line x1="18" y1="18" x2="30" y2="6" stroke="#00FFB3" strokeWidth="1.5"
                  style={{ transformOrigin: '18px 18px', animation: 'radar-sweep 3s linear infinite' }} />
                <circle cx="18" cy="18" r="2" fill="#00FFB3" />
              </svg>
            </div>
            <div>
              <h1 className="font-display font-black text-lg tracking-wider" style={{ color: '#00FFB3', textShadow: '0 0 15px rgba(0,255,179,0.4)' }}>
                ANTENNACRAFT
              </h1>
              <div className="text-xs" style={{ color: '#304050', fontFamily: 'Share Tech Mono' }}>
                MICROSTRIP PATCH ANTENNA DESIGNER v2.0
              </div>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden md:flex items-center gap-2 text-xs" style={{ fontFamily: 'Share Tech Mono', color: '#304050' }}>
              <GlowDot active={true} />
              <span style={{ color: '#506070' }}>SYSTEM NOMINAL</span>
            </div>
            <div className="hidden xl:flex items-center gap-2">
              <StatusPill label="Physics" value="TLM" />
              <StatusPill label="Surrogate" value="RBF" tone="yellow" />
            </div>
            <div className="text-xs px-3 py-1 rounded" style={{ background: '#0A2030', border: '1px solid #1A3050', fontFamily: 'Share Tech Mono', color: '#00FFB360' }}>
              CALC #{calcCount.toString().padStart(4, '0')}
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="max-w-7xl mx-auto px-4 flex gap-0 overflow-x-auto">
          {tabs.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`px-4 py-2 text-xs tracking-widest font-display transition-all whitespace-nowrap ${tab === t.id ? 'tab-active' : ''}`}
              style={{ color: tab === t.id ? '#00FFB3' : '#304050', background: 'transparent', border: 'none', borderBottom: tab === t.id ? '2px solid #00FFB3' : '2px solid transparent' }}>
              {t.label}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6">

        {/* ===== CALCULATOR TAB ===== */}
        {tab === 'calculator' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left: Inputs */}
            <div className="lg:col-span-1 flex flex-col gap-4">

              {/* Quick freq presets */}
              <div className="panel p-4">
                <SectionHeader label="Quick Presets" icon="⚡" />
                <div className="grid grid-cols-2 gap-2">
                  {commonFreqs.slice(0, 6).map(f => (
                    <button key={f.label} onClick={() => setFreqGHz(f.freq)}
                      className="text-left p-2 rounded transition-all text-xs"
                      style={{
                        background: freqGHz === f.freq ? 'rgba(0,255,179,0.08)' : 'rgba(0,102,255,0.04)',
                        border: `1px solid ${freqGHz === f.freq ? '#00FFB3' : '#1A3050'}`,
                        color: freqGHz === f.freq ? '#00FFB3' : '#506070',
                        fontFamily: 'Share Tech Mono',
                      }}>
                      <div style={{ color: freqGHz === f.freq ? '#00FFB3' : '#A0B0C0' }}>{f.label}</div>
                      <div style={{ color: '#304050', fontSize: 9 }}>{f.freq} GHz</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Mode toggle */}
              <div className="panel p-4">
                <SectionHeader label="Design Mode" icon="⚙️" />
                <div className="flex gap-2 mb-4">
                  {['standard', 'design'].map(m => (
                    <button key={m} onClick={() => setMode(m)}
                      className="flex-1 py-2 text-xs font-display tracking-widest uppercase transition-all"
                      style={{
                        background: mode === m ? 'rgba(0,255,179,0.1)' : 'transparent',
                        border: `1px solid ${mode === m ? '#00FFB3' : '#1A3050'}`,
                        color: mode === m ? '#00FFB3' : '#304050',
                      }}>
                      {m === 'standard' ? 'Standard' : 'Design'}
                    </button>
                  ))}
                </div>

                <div className="flex flex-col gap-3">
                  <TechInput label="OPERATING FREQUENCY" value={freqGHz} onChange={setFreqGHz}
                    min={0.1} max={100} step={0.05} unit="GHz"
                    tooltip="Center frequency of operation. Determines patch dimensions via half-wave resonance." />
                  <TechInput label="SUBSTRATE HEIGHT" value={h_mm} onChange={setH_mm}
                    min={0.1} max={10} step={0.05} unit="mm"
                    tooltip="Thickness of the dielectric substrate. Affects bandwidth and gain." />

                  <div className="flex flex-col gap-1">
                    <label className="text-xs" style={{ color: '#7090A0', fontFamily: 'Share Tech Mono' }}>SUBSTRATE MATERIAL</label>
                    <select value={substrateIdx} onChange={e => setSubstrateIdx(+e.target.value)}
                      className="tech-input px-3 py-2 text-xs rounded w-full">
                      {MATERIALS.substrates.map((m, i) => (
                        <option key={i} value={i}>{m.name}</option>
                      ))}
                    </select>
                    <div className="flex gap-3 mt-1 text-xs" style={{ fontFamily: 'Share Tech Mono', color: '#405060' }}>
                      <span>εr={substrate.epsilon}</span>
                      <span>tanδ={substrate.tand}</span>
                    </div>
                  </div>

                  {mode === 'design' && (
                    <div className="flex flex-col gap-1">
                      <label className="text-xs" style={{ color: '#7090A0', fontFamily: 'Share Tech Mono' }}>CONDUCTOR (PATCH/GND)</label>
                      <select value={conductorIdx} onChange={e => setConductorIdx(+e.target.value)}
                        className="tech-input px-3 py-2 text-xs rounded w-full">
                        {MATERIALS.conductors.map((m, i) => (
                          <option key={i} value={i}>{m.name}</option>
                        ))}
                      </select>
                      <div className="text-xs mt-1" style={{ fontFamily: 'Share Tech Mono', color: '#405060' }}>
                        σ={conductor.sigma.toExponential(2)} S/m
                      </div>
                    </div>
                  )}
                </div>

                <button onClick={calculate} className="btn-primary w-full py-3 mt-4 rounded">
                  ▶ CALCULATE ANTENNA
                </button>

                {results && (
                  <div className="flex gap-2 mt-2">
                    <input value={designLabel} onChange={e => setDesignLabel(e.target.value)}
                      className="tech-input flex-1 px-2 py-1 text-xs rounded"
                      placeholder="Design label..." />
                    <button onClick={saveToCompare} className="btn-export px-3 py-1 rounded text-xs">SAVE</button>
                  </div>
                )}
              </div>

              {/* Frequency band */}
              {results && (
                <div className="panel p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>FREQUENCY BAND</span>
                    <span className="font-display text-sm font-bold" style={{ color: '#FFD700', textShadow: '0 0 8px rgba(255,215,0,0.5)' }}>
                      {results.band}
                    </span>
                  </div>
                  <div className="text-xs mt-1" style={{ color: '#304050', fontFamily: 'Share Tech Mono' }}>
                    λ = {results.dims.wavelength} mm in free space
                  </div>
                </div>
              )}
            </div>

            {/* Center: Visualization */}
            <div className="lg:col-span-1 flex flex-col gap-4">
              <div className="panel p-4">
                <SectionHeader label="Antenna Geometry (Top View)" icon="📐" />
                <AntennaCanvas dims={results?.dims} />
                <div className="flex gap-4 mt-3 justify-center text-xs" style={{ fontFamily: 'Share Tech Mono' }}>
                  <span className="flex items-center gap-1">
                    <span className="w-3 h-3 inline-block rounded-sm" style={{ background: 'rgba(0,255,179,0.8)' }} /> Patch
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-3 h-3 inline-block rounded-sm" style={{ background: '#0A2040', border: '1px solid #1A3050' }} /> Ground
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-3 h-3 inline-block rounded-full" style={{ background: '#FF3366' }} /> Feed
                  </span>
                </div>
              </div>

              {/* Export */}
              {results && (
                <div className="panel p-3">
                  <SectionHeader label="Export" icon="💾" />
                  <div className="flex gap-2">
                    <button onClick={exportJSON} className="btn-export flex-1 py-2 px-3 rounded">⬇ JSON</button>
                    <button onClick={exportCSV} className="btn-export flex-1 py-2 px-3 rounded">⬇ CSV</button>
                    <button onClick={() => window.print()} className="btn-export flex-1 py-2 px-3 rounded">🖨 PRINT</button>
                  </div>
                </div>
              )}
            </div>

            {/* Right: Results */}
            <div className="lg:col-span-1 flex flex-col gap-4">
              {results ? (
                <>
                  <div>
                    <SectionHeader label="Patch Dimensions" icon="📏" />
                    <div className="grid grid-cols-2 gap-3">
                      <MetricCard label="PATCH WIDTH (W)" value={results.dims.W} unit="mm" color="signal" highlight />
                      <MetricCard label="PATCH LENGTH (L)" value={results.dims.L} unit="mm" color="signal" highlight />
                      <MetricCard label="GROUND WIDTH" value={results.dims.gWid} unit="mm" color="wave" />
                      <MetricCard label="GROUND LENGTH" value={results.dims.gLen} unit="mm" color="wave" />
                      <MetricCard label="FEED X" value={results.dims.feed_x} unit="mm" color="plasma" />
                      <MetricCard label="FEED Y (INSET Y₀)" value={results.dims.y0} unit="mm" color="plasma" sub="For 50Ω match" />
                    </div>
                  </div>

                  <div>
                    <SectionHeader label="Electrical Parameters" icon="⚡" />
                    <div className="grid grid-cols-2 gap-3">
                      <MetricCard label="EFF. PERMITTIVITY" value={results.dims.eff_er} color="yellow" />
                      <MetricCard label="EDGE IMPEDANCE" value={results.dims.Rin} unit="Ω" color="orange" />
                      <MetricCard label="BANDWIDTH" value={results.bw.BW} unit="MHz" color="signal" highlight />
                      <MetricCard label="Q FACTOR" value={results.bw.Q} color="wave" />
                      <MetricCard label="ESTIMATED GAIN" value={results.gain.gain_dB} unit="dBi" color="yellow" />
                      {results.loss.eta_c && (
                        <MetricCard label="CONDUCTOR η" value={results.loss.eta_c} unit="%" color="orange" />
                      )}
                    </div>
                  </div>

                  {results.loss.Rs && (
                    <div className="panel p-4">
                      <SectionHeader label="Loss Analysis" icon="🔬" />
                      <div className="grid grid-cols-2 gap-2 text-xs" style={{ fontFamily: 'Share Tech Mono' }}>
                        <div style={{ color: '#506070' }}>Surface Resistance (Rs)</div>
                        <div style={{ color: '#E0F0FF' }}>{results.loss.Rs} Ω</div>
                        <div style={{ color: '#506070' }}>Radiation Resistance</div>
                        <div style={{ color: '#E0F0FF' }}>{results.loss.Rr} Ω</div>
                        <div style={{ color: '#506070' }}>Dielectric Loss</div>
                        <div style={{ color: '#E0F0FF' }}>{results.loss.dielectric_loss}</div>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="panel p-8 text-center flex flex-col items-center gap-4">
                  <div style={{ color: '#1A3050', fontSize: 60 }}>📡</div>
                  <div style={{ color: '#304050', fontFamily: 'Share Tech Mono', fontSize: 12 }}>
                    AWAITING PARAMETERS<span className="blink">_</span>
                  </div>
                  <div style={{ color: '#203040', fontFamily: 'Share Tech Mono', fontSize: 10 }}>
                    Configure inputs and press CALCULATE
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===== RF ANALYSIS TAB ===== */}
        {tab === 'analysis' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="panel p-5">
              <SectionHeader label="S11 Return Loss vs Frequency" icon="📉" />
              {results?.s11 ? (
                <>
                  <S11Chart data={results.s11} freqGHz={freqGHz} />
                  <div className="flex gap-4 mt-3 text-xs" style={{ fontFamily: 'Share Tech Mono' }}>
                    <span style={{ color: '#FF3366' }}>— S11 (dB)</span>
                    <span style={{ color: '#FFD700' }}>- - -10dB threshold</span>
                  </div>
                  <div className="mt-3 p-3 rounded text-xs" style={{ background: 'rgba(0,255,179,0.04)', border: '1px solid #1A3050', fontFamily: 'Share Tech Mono' }}>
                    <div style={{ color: '#506070' }}>Bandwidth @ -10dB: <span style={{ color: '#00FFB3' }}>{results.bw.BW} MHz</span></div>
                    <div style={{ color: '#506070' }}>Center freq: <span style={{ color: '#00FFB3' }}>{freqGHz} GHz</span></div>
                    <div style={{ color: '#506070' }}>Q factor: <span style={{ color: '#00FFB3' }}>{results.bw.Q}</span></div>
                  </div>
                </>
              ) : (
                <div className="text-center py-12 text-xs" style={{ color: '#304050', fontFamily: 'Share Tech Mono' }}>
                  Run a calculation first
                </div>
              )}
            </div>

            <div className="panel p-5">
              <SectionHeader label="Design Summary" icon="📋" />
              {results ? (
                <div className="space-y-3">
                  {[
                    ['Frequency', `${freqGHz} GHz`, results.band],
                    ['Substrate', substrate.name, `εr=${substrate.epsilon}, tanδ=${substrate.tand}`],
                    ['Conductor', conductor.name, `σ=${conductor.sigma.toExponential(2)} S/m`],
                    ['Patch Width', `${results.dims.W} mm`, `≈ λ/2 = ${results.dims.lambda_eff/2} mm eff.`],
                    ['Patch Length', `${results.dims.L} mm`, `Leff=${results.dims.Leff} mm`],
                    ['Fringing ΔL', `${results.dims.delta_L} mm`, 'Each edge'],
                    ['Eff. εr', `${results.dims.eff_er}`, 'Hammerstad model'],
                    ['Bandwidth', `${results.bw.BW} MHz`, `${((results.bw.BW / (freqGHz * 1000)) * 100).toFixed(2)}% fractional BW`],
                    ['Gain', `${results.gain.gain_dB} dBi`, 'Broadside estimated'],
                  ].map(([label, val, sub]) => (
                    <div key={label} className="flex items-start justify-between py-2" style={{ borderBottom: '1px solid #0F2030' }}>
                      <span style={{ color: '#506070', fontFamily: 'Share Tech Mono', fontSize: 11 }}>{label}</span>
                      <div className="text-right">
                        <div style={{ color: '#E0F0FF', fontFamily: 'Share Tech Mono', fontSize: 12 }}>{val}</div>
                        <div style={{ color: '#304050', fontFamily: 'Share Tech Mono', fontSize: 9 }}>{sub}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-12 text-xs" style={{ color: '#304050', fontFamily: 'Share Tech Mono' }}>Run a calculation first</div>
              )}
            </div>

            {/* Frequency sensitivity sweep */}
            <div className="panel p-5 lg:col-span-2">
              <SectionHeader label="Frequency Sensitivity — Common Bands" icon="📊" />
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                {getCommonFrequencies().map(f => {
                  const dims = calcPatchDimensions(f.freq, h_mm, substrate.epsilon);
                  const bw = calcBandwidth(f.freq, h_mm, substrate.epsilon, substrate.tand);
                  return (
                    <div key={f.label} className="panel p-3 cursor-pointer hover:border-signal transition-all"
                      onClick={() => { setFreqGHz(f.freq); setTab('calculator'); }}
                      style={{ borderColor: freqGHz === f.freq ? '#00FFB3' : '#1A3050' }}>
                      <div className="text-xs font-bold mb-1" style={{ color: '#00FFB3', fontFamily: 'Share Tech Mono' }}>{f.label}</div>
                      <div className="text-xs" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>{f.freq} GHz</div>
                      <div className="mt-2 text-xs" style={{ color: '#E0F0FF', fontFamily: 'Share Tech Mono' }}>{dims.W}×{dims.L}</div>
                      <div className="text-xs" style={{ color: '#FFD700', fontFamily: 'Share Tech Mono' }}>BW {bw.BW} MHz</div>
                      <div className="text-xs" style={{ color: '#304050', fontFamily: 'Share Tech Mono', fontSize: 9 }}>{f.desc}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ===== PATTERNS TAB ===== */}
        {tab === 'patterns' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="panel p-5">
              <SectionHeader label="Far-Field Radiation Pattern" icon="📡" />
              {results?.pattern ? (
                <>
                  <RadiationPatternChart data={results.pattern} />
                  <div className="mt-3 text-xs p-3 rounded" style={{ background: 'rgba(0,102,255,0.04)', border: '1px solid #1A3050', fontFamily: 'Share Tech Mono', color: '#506070' }}>
                    <div>E-plane: broadside radiation, narrower in elevation</div>
                    <div>H-plane: wider beamwidth along patch width</div>
                  </div>
                </>
              ) : (
                <div className="text-center py-16 text-xs" style={{ color: '#304050', fontFamily: 'Share Tech Mono' }}>Run a calculation first</div>
              )}
            </div>

            {/* Polar-style SVG radiation plot */}
            <div className="panel p-5">
              <SectionHeader label="Polar Radiation Plot" icon="🎯" />
              {results?.pattern ? (
                <div className="flex justify-center">
                  <PolarRadiationPlot data={results.pattern} />
                </div>
              ) : (
                <div className="text-center py-16 text-xs" style={{ color: '#304050', fontFamily: 'Share Tech Mono' }}>Run a calculation first</div>
              )}
            </div>

            <div className="panel p-5 lg:col-span-2">
              <SectionHeader label="3D Radiation Pattern (Normalized)" icon="🌐" />
              <div className="text-xs mb-3" style={{ color: '#506070', fontFamily: 'Share Tech Mono' }}>
                Cross-section of 3D donut-shaped pattern. Patch antennas radiate primarily broadside (θ=0°).
              </div>
              {results?.pattern ? <ThreeDPattern dims={results.dims} freqGHz={freqGHz} /> :
                <div className="text-center py-8 text-xs" style={{ color: '#304050', fontFamily: 'Share Tech Mono' }}>Run a calculation first</div>}
            </div>
          </div>
        )}

        {/* ===== ML SURROGATE TAB ===== */}
        {tab === 'surrogate' && (
          <SurrogateTab freqGHz={freqGHz} h_mm={h_mm} substrate={substrate} />
        )}

        {/* ===== BIO EXPOSURE TAB ===== */}
        {tab === 'bio' && (
          <BioExposureTab freqGHz={freqGHz} gainEstimate={results?.gain?.gain_dB} />
        )}

        {/* ===== COMPARE TAB ===== */}
        {tab === 'compare' && (
          <div className="flex flex-col gap-6">
            <div className="panel p-5">
              <SectionHeader label={`Design Comparison (${compared.length}/5 saved)`} icon="⚖️" />
              <ComparisonTable entries={compared} />
              {compared.length > 0 && (
                <button onClick={() => setCompared([])} className="btn-export mt-4 px-4 py-2 rounded text-xs">
                  CLEAR ALL
                </button>
              )}
            </div>
            {compared.length > 1 && (
              <div className="panel p-5">
                <SectionHeader label="BW vs Frequency Chart" icon="📊" />
                <ResponsiveContainer width="100%" height={200}>
                  <LineChart data={compared.map(c => ({ name: c.label, BW: c.bw.BW, Gain: c.gain.gain_dB, freq: c.freqGHz }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1A3050" />
                    <XAxis dataKey="name" tick={{ fill: '#506070', fontSize: 10, fontFamily: 'Share Tech Mono' }} />
                    <YAxis tick={{ fill: '#506070', fontSize: 10, fontFamily: 'Share Tech Mono' }} />
                    <Tooltip contentStyle={{ background: '#0A1520', border: '1px solid #1A3050', fontFamily: 'Share Tech Mono', fontSize: 11 }} />
                    <Legend wrapperStyle={{ fontFamily: 'Share Tech Mono', fontSize: 10 }} />
                    <Line type="monotone" dataKey="BW" stroke="#00FFB3" strokeWidth={2} />
                    <Line type="monotone" dataKey="Gain" stroke="#FFD700" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        )}

        {/* ===== MATERIALS TAB ===== */}
        {tab === 'materials' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="panel p-5">
              <SectionHeader label="Substrate Materials Database" icon="🧱" />
              <div className="space-y-2">
                {MATERIALS.substrates.map((m, i) => (
                  <div key={i} className="p-3 rounded cursor-pointer transition-all"
                    onClick={() => setSubstrateIdx(i)}
                    style={{ background: substrateIdx === i ? 'rgba(0,255,179,0.06)' : 'rgba(0,102,255,0.02)', border: `1px solid ${substrateIdx === i ? '#00FFB3' : '#1A3050'}` }}>
                    <div className="flex justify-between items-center">
                      <div>
                        <div className="text-xs font-bold" style={{ color: substrateIdx === i ? '#00FFB3' : '#A0B0C0', fontFamily: 'Share Tech Mono' }}>{m.name}</div>
                        <div className="text-xs mt-1" style={{ color: '#405060', fontFamily: 'Share Tech Mono' }}>{m.desc}</div>
                      </div>
                      <div className="text-right text-xs" style={{ fontFamily: 'Share Tech Mono' }}>
                        <div style={{ color: '#506070' }}>εr = <span style={{ color: '#E0F0FF' }}>{m.epsilon}</span></div>
                        <div style={{ color: '#506070' }}>tanδ = <span style={{ color: '#FFD700' }}>{m.tand}</span></div>
                      </div>
                    </div>
                    <div className="mt-2 h-1 rounded" style={{ background: `linear-gradient(90deg, ${m.color}40, transparent)` }} />
                  </div>
                ))}
              </div>
            </div>

            <div className="panel p-5">
              <SectionHeader label="Conductor Materials Database" icon="⚡" />
              <div className="space-y-2">
                {MATERIALS.conductors.map((m, i) => (
                  <div key={i} className="p-3 rounded cursor-pointer transition-all"
                    onClick={() => setConductorIdx(i)}
                    style={{ background: conductorIdx === i ? 'rgba(255,140,0,0.06)' : 'rgba(0,102,255,0.02)', border: `1px solid ${conductorIdx === i ? '#FF8C00' : '#1A3050'}` }}>
                    <div className="flex justify-between items-center">
                      <div>
                        <div className="text-xs font-bold" style={{ color: conductorIdx === i ? '#FF8C00' : '#A0B0C0', fontFamily: 'Share Tech Mono' }}>{m.name}</div>
                        <div className="text-xs mt-1" style={{ color: '#405060', fontFamily: 'Share Tech Mono' }}>{m.desc}</div>
                      </div>
                      <div className="text-right text-xs" style={{ fontFamily: 'Share Tech Mono' }}>
                        <div style={{ color: '#506070' }}>σ = <span style={{ color: '#E0F0FF' }}>{m.sigma.toExponential(2)}</span></div>
                        <div style={{ color: '#506070' }}>S/m</div>
                      </div>
                    </div>
                    <div className="mt-2 h-1 rounded" style={{ background: `linear-gradient(90deg, ${m.color}60, transparent)` }} />
                  </div>
                ))}
              </div>

              <div className="mt-6">
                <SectionHeader label="Substrate Effect on Dimensions" icon="📐" />
                <div className="text-xs" style={{ fontFamily: 'Share Tech Mono', color: '#506070', lineHeight: 2 }}>
                  <div className="grid grid-cols-2 gap-1">
                    {MATERIALS.substrates.slice(0, 6).map(m => {
                      const d = calcPatchDimensions(freqGHz, h_mm, m.epsilon);
                      return [
                        <span key={m.name + 'n'} style={{ color: '#405060' }}>{m.name.split(' ')[0]}</span>,
                        <span key={m.name + 'v'} style={{ color: '#00FFB3' }}>{d.W}×{d.L} mm</span>
                      ];
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="mt-12 border-t" style={{ borderColor: '#0F2030' }}>
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between text-xs" style={{ fontFamily: 'Share Tech Mono', color: '#203040' }}>
          <span>ANTENNACRAFT // MICROSTRIP PATCH ANTENNA DESIGNER // BASED ON TRANSMISSION LINE MODEL</span>
          <span>εr · tanδ · σ · λ/2</span>
        </div>
      </footer>
    </div>
  );
}

// ---- Polar Radiation Plot (SVG) ----
function PolarRadiationPlot({ data }) {
  const { eplane, hplane } = data;
  const cx = 150, cy = 150, r = 120;
  const maxE = Math.max(...eplane.map(d => d.gain));
  const maxH = Math.max(...hplane.map(d => d.gain));

  const toXY = (thetaDeg, gain, maxG) => {
    const norm = gain / maxG;
    const angle = (thetaDeg - 90) * Math.PI / 180;
    return [cx + norm * r * Math.cos(angle), cy + norm * r * Math.sin(angle)];
  };

  const pathE = eplane.map((d, i) => {
    const [x, y] = toXY(d.theta, d.gain, maxE);
    return `${i === 0 ? 'M' : 'L'}${x},${y}`;
  }).join(' ') + 'Z';

  const pathH = hplane.map((d, i) => {
    const [x, y] = toXY(d.theta, d.gain, maxH);
    return `${i === 0 ? 'M' : 'L'}${x},${y}`;
  }).join(' ') + 'Z';

  return (
    <svg width="300" height="300" viewBox="0 0 300 300">
      {[0.25, 0.5, 0.75, 1].map(v => (
        <circle key={v} cx={cx} cy={cy} r={r * v} fill="none" stroke="#1A3050" strokeWidth="0.5" />
      ))}
      {[-90, -45, 0, 45, 90].map(a => {
        const rad = (a - 90) * Math.PI / 180;
        return <line key={a} x1={cx} y1={cy} x2={cx + r * Math.cos(rad)} y2={cy + r * Math.sin(rad)} stroke="#1A3050" strokeWidth="0.5" />;
      })}
      <path d={pathE} fill="rgba(0,255,179,0.15)" stroke="#00FFB3" strokeWidth="1.5" />
      <path d={pathH} fill="rgba(0,102,255,0.15)" stroke="#0066FF" strokeWidth="1.5" />
      {[-90, -45, 0, 45, 90].map(a => {
        const rad = (a - 90) * Math.PI / 180;
        return <text key={a} x={cx + (r + 12) * Math.cos(rad)} y={cy + (r + 12) * Math.sin(rad)} fill="#405060" fontSize="9" textAnchor="middle" fontFamily="Share Tech Mono">{a}°</text>;
      })}
      <circle cx={cx} cy={cy} r="3" fill="#FFFFFF20" />
      <text x="10" y="285" fill="#00FFB3" fontSize="9" fontFamily="Share Tech Mono">— E-plane</text>
      <text x="80" y="285" fill="#0066FF" fontSize="9" fontFamily="Share Tech Mono">— H-plane</text>
    </svg>
  );
}

// ---- Simple 3D-ish pattern visualization ----
function ThreeDPattern({ dims, freqGHz }) {
  const points = [];
  for (let phi = 0; phi <= 360; phi += 5) {
    for (let theta = 0; theta <= 90; theta += 5) {
      const t = theta * Math.PI / 180;
      const p = phi * Math.PI / 180;
      const gain = Math.pow(Math.cos(t), 2);
      const x = gain * Math.sin(t) * Math.cos(p);
      const y = gain * Math.sin(t) * Math.sin(p);
      const z = gain * Math.cos(t);
      points.push({ x, y, z, gain });
    }
  }

  // Project to 2D (simple isometric)
  const project = (x, y, z) => {
    const iso_x = (x - y) * Math.cos(Math.PI / 6);
    const iso_y = (x + y) * Math.sin(Math.PI / 6) - z;
    return [300 + iso_x * 150, 160 + iso_y * 150];
  };

  const circles = [0.25, 0.5, 0.75, 1].map(r => {
    const pts = [];
    for (let a = 0; a <= 360; a += 10) {
      const rad = a * Math.PI / 180;
      pts.push(project(r * Math.cos(rad), r * Math.sin(rad), 0));
    }
    return pts;
  });

  return (
    <svg width="100%" height="220" viewBox="0 0 600 220" style={{ background: 'transparent' }}>
      {circles.map((pts, i) => (
        <polyline key={i} points={pts.map(p => p.join(',')).join(' ')}
          fill="none" stroke="#1A3050" strokeWidth="0.5" />
      ))}
      {/* Vertical axis */}
      <line x1="300" y1="170" x2="300" y2="20" stroke="#1A3050" strokeWidth="0.5" strokeDasharray="4 4" />
      <text x="305" y="18" fill="#405060" fontSize="9" fontFamily="Share Tech Mono">Broadside (z)</text>

      {/* Plot gain circles at different theta */}
      {[0, 15, 30, 45, 60, 75, 90].map(theta => {
        const t = theta * Math.PI / 180;
        const gain = Math.pow(Math.cos(t), 2);
        const pts = [];
        for (let phi = 0; phi <= 360; phi += 10) {
          const p = phi * Math.PI / 180;
          pts.push(project(gain * Math.sin(t) * Math.cos(p), gain * Math.sin(t) * Math.sin(p), gain * Math.cos(t)));
        }
        const opacity = 1 - theta / 120;
        return (
          <polyline key={theta} points={pts.map(p => p.join(',')).join(' ')}
            fill="none" stroke={`rgba(0,255,179,${opacity})`} strokeWidth={theta === 0 ? 2 : 0.8} />
        );
      })}
      <text x="10" y="210" fill="#304050" fontSize="9" fontFamily="Share Tech Mono">
        Cos²θ pattern — broadside maximum, null at θ=90°
      </text>
    </svg>
  );
}
