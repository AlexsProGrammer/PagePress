// The pictures of the starter layouts: simple shapes drawn for PagePress, free to use and change

const svg = (width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`;

const hills = (sky: string, sun: string, far: string, near: string) => svg(1200, 800,
  `<rect width="1200" height="800" fill="${sky}"/><circle cx="900" cy="220" r="90" fill="${sun}"/>`
  + `<path d="M0 560C200 420 360 420 560 540S940 640 1200 440V800H0Z" fill="${far}"/>`
  + `<path d="M0 680C260 560 480 620 700 700S1040 720 1200 640V800H0Z" fill="${near}"/>`);

const shapes = (background: string, one: string, two: string, three: string) => svg(800, 600,
  `<rect width="800" height="600" fill="${background}"/><circle cx="260" cy="270" r="160" fill="${one}"/>`
  + `<rect x="330" y="200" width="300" height="300" rx="36" fill="${two}" opacity="0.85"/>`
  + `<path d="M560 80 700 320H420Z" fill="${three}" opacity="0.85"/>`);

const person = (background: string, body: string) => svg(400, 400,
  `<rect width="400" height="400" fill="${background}"/><circle cx="200" cy="155" r="80" fill="${body}"/>`
  + `<path d="M60 400c0-90 62-145 140-145s140 55 140 145Z" fill="${body}"/>`);

export const STARTER_IMAGES: Record<string, string> = {
  'landscape': hills('#dbeafe', '#fbbf24', '#60a5fa', '#1d4ed8'),
  'evening': hills('#fde68a', '#f97316', '#a78bfa', '#4c1d95'),
  'meadow': hills('#e0f2fe', '#fde047', '#86efac', '#166534'),
  'shapes-blue': shapes('#eff6ff', '#3b82f6', '#8b5cf6', '#22d3ee'),
  'shapes-warm': shapes('#fff7ed', '#fb923c', '#f43f5e', '#facc15'),
  'shapes-green': shapes('#f0fdf4', '#22c55e', '#0d9488', '#a3e635'),
  'person-one': person('#e0e7ff', '#4f46e5'),
  'person-two': person('#ffe4e6', '#be123c'),
  'person-three': person('#ccfbf1', '#0f766e'),
};

export const starterImage = (name: string): string => `/pp-starter/${name}.svg`;
