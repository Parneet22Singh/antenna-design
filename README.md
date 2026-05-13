# 📡 AntennaCraft — Microstrip Patch Antenna Designer

A professional-grade web application for designing and analyzing microstrip patch antennas. Built with Next.js, deployable in one click to Vercel.

## ✨ Features

### Core Calculations (ported from original Python app)
- **Patch dimensions** — Width, Length using transmission line model
- **Ground plane sizing** — Optimal ground plane dimensions  
- **Feed point location** — Inset feed for 50Ω impedance matching
- **Effective permittivity** — Hammerstad-Jensen formula

### New Features
- **S11 Return Loss sweep** — Visualized vs frequency
- **Bandwidth estimation** — Q-factor based (radiation, dielectric, conductor losses)
- **Conductor & dielectric loss analysis** — Surface resistance, radiation resistance, efficiency
- **Gain estimation** — Broadside gain approximation
- **Radiation pattern** — E-plane and H-plane (normalized), polar plot, 3D visualization
- **10 substrate materials** — FR4, Rogers, RT/duroid, Alumina, GaAs, Silicon, PTFE, etc.
- **5 conductor materials** — Copper, Silver, Gold, Aluminum, Brass
- **Design comparison** — Save up to 5 designs, compare side-by-side
- **Quick frequency presets** — WiFi, 5G, GPS, LTE, Bluetooth, etc.
- **Frequency sensitivity table** — All common bands computed simultaneously
- **Export** — JSON and CSV download of full design parameters
- **Two modes** — Standard (substrate only) and Design-Oriented (substrate + conductor)
- **Frequency band identifier** — Auto-identifies L/S/C/X/Ku/Ka band

## 🚀 Deploy to Vercel (2 minutes)

### Option A: GitHub + Vercel (Recommended)
1. Push this folder to a new GitHub repository
2. Go to [vercel.com](https://vercel.com) → "Add New Project"
3. Import your GitHub repo
4. Vercel auto-detects Next.js — click **Deploy**
5. Done! Live in ~60 seconds.

### Option B: Vercel CLI
```bash
npm install -g vercel
cd antenna-designer
npm install
vercel
```

### Option C: Local Dev
```bash
cd antenna-designer
npm install
npm run dev
# Open http://localhost:3000
```

## 🛠 Tech Stack
- **Next.js 14** (App Router)
- **Tailwind CSS** — utility-first styling
- **Recharts** — S11 and pattern charts
- **Custom Canvas** — 2D antenna geometry visualization
- **Custom SVG** — Polar radiation pattern, 3D pattern
- Pure JavaScript physics engine (no Python runtime needed)

## 📐 Physics Model
- Transmission Line Model (Pozar)
- Hammerstad-Jensen effective permittivity
- Carver-Mink Q-factor bandwidth estimate
- Fringing field correction (Bahl-Trivedi)
- Conductor efficiency via surface resistance

## 📁 Project Structure
```
antenna-designer/
├── app/
│   ├── globals.css      # Design tokens, animations
│   ├── layout.js        # Root layout
│   └── page.js          # Main application (all components)
├── lib/
│   └── physics.js       # All antenna physics calculations
├── package.json
├── next.config.js
├── tailwind.config.js
└── vercel.json
```

## 🎨 Design
- Radar/RF aesthetic — dark mode, terminal-green accents
- Orbitron display font for tech feel
- Share Tech Mono for data values
- Animated scanline, glow effects, panel borders
- Fully responsive (mobile + desktop)
