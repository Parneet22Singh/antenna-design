# AntennaCraft - MIC / Antenna Bio-Exposure Designer + ML Surrogates

A Next.js web application for microwave/RF antenna design and biological exposure screening. It keeps the original calculator/design/visual-analysis workflow, adds reproducible surrogate modeling, and extends the pipeline toward MIC effects on living organisms through SAR, power-density, thermal-rise, and tissue-compatibility analysis.

## Features

- Standard calculator mode for patch dimensions, ground plane, feed point, and effective permittivity.
- Design-oriented mode with conductor selection, dielectric/conductor loss estimates, bandwidth, gain, and 3D-style geometry/pattern visuals.
- RF analysis with S11 sweep, -10 dB reference, bandwidth, Q factor, and design summary.
- Radiation pattern views with E-plane/H-plane plots, polar plot, and normalized 3D-style pattern.
- Material database, quick frequency presets, design comparison, JSON/CSV export.
- ML Surrogate tab with synthetic dataset generation, train/test metrics, parity plot, residual plot, frequency sweep, live prediction, and dataset CSV export.
- Animated RF boot sequence and richer glass-panel UI for a more polished demo/presentation experience.
- Explainable AI report for the surrogate, including local sensitivity, engineered-feature rationale, nearest RBF activations, and a plain-language model story.
- Bio-Exposure mode for MIC/antenna source parameters, tissue/organism medium selection, SAR, power density, electric field, absorbed power, temperature-rise estimate, and reference-ratio screening.
- Tissue Compatibility Checker restored in web form, comparing measured permittivity, conductivity, and density against reference tissue/organism presets.
- Bio surrogate baseline for SAR/exposure metrics, explicitly labeled as a transparent physics-embedded screening baseline.

## Surrogate Method

The surrogate is intentionally scoped and auditable:

- Data generator: the local JavaScript transmission-line physics engine in `lib/physics.js`.
- Inputs: frequency, substrate height, relative permittivity, and loss tangent.
- Internal physics-informed features: inverse frequency and dielectric-scaled terms such as `1/f` and `1/(f * sqrt(epsilon_r))`.
- Model: radial-basis-function ridge regression with deterministic seed, fixed 80/20 holdout split, and browser-side training.
- Outputs: patch length, patch width, effective permittivity, fractional bandwidth, estimated gain, and minimum S11.
- Validation: RMSE, MAE, and R2 are reported against held-out analytical physics outputs.
- Explainability: the UI reports which input perturbations most affect the current target, why each engineered feature exists, and how close the current design is to trained RBF centers.

Important limitation: this validates the surrogate against the analytical transmission-line model only. It does not claim agreement with CST, HFSS, measurements, or other full-wave solvers unless you later add those datasets and report the comparison.

## Bio-Exposure Method

The biological-effects layer converts the RF/MIC source into exposure-screening metrics:

- Source parameters: frequency, input power, antenna/MIC gain, distance, exposure duration.
- Medium parameters: tissue/organism permittivity, conductivity, density, heat capacity, and coupling factor.
- Power density estimate: far-field EIRP spreading approximation.
- Electric field estimate: plane-wave impedance relationship.
- SAR estimate: `SAR = sigma * E_internal^2 / rho`.
- First-order thermal rise: `Delta T = SAR * exposure_time / heat_capacity`.
- Reference ratio: comparison against configurable public/occupational screening references.

Important limitation: this mode is a screening and hypothesis-generation layer. It does not model near-field geometry, full-wave tissue coupling, blood perfusion, thermoregulation, organism-specific anatomy, or non-thermal biological mechanisms. For a final biological-effects paper, this should be validated against phantom measurements, CST/HFSS/COMSOL simulations, or experimental organism/tissue data.

## Run Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Verify

```bash
npm run build
npm audit --omit=dev
```

Both commands were run successfully after the integration.

## Key Files

- `app/page.js` - main UI, tabs, plots, exports, surrogate workflow.
- `lib/physics.js` - analytical antenna calculations and material database.
- `lib/surrogate.js` - synthetic dataset generation, RBF ridge training, metrics, live predictions.
- `next.config.js` - Next.js config, including dev-origin support for `127.0.0.1`.
