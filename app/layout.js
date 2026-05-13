import './globals.css'

export const metadata = {
  title: 'AntennaCraft — Microstrip Patch Antenna Designer',
  description: 'Professional microstrip patch antenna design tool with real-time calculations, 2D/3D visualization, radiation patterns, and material database.',
}

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
