import { Sun, CloudSun, Cloud, CloudFog, CloudDrizzle, CloudRain, CloudSnow, CloudLightning, type LucideProps } from 'lucide-react'

// WMO weather code → one Lucide glyph. Replaces the emoji the forecast used to
// render: emoji paint in each OS's own colours and style, so the weather row was
// the only full-colour thing on a gold-on-black screen.
export function WeatherIcon({ code, ...props }: { code: number } & LucideProps) {
  const Icon = code === 0 ? Sun
    : code <= 2 ? CloudSun
    : code === 3 ? Cloud
    : code <= 48 ? CloudFog
    : code <= 57 ? CloudDrizzle
    : code <= 67 ? CloudRain
    : code <= 77 ? CloudSnow
    : code <= 82 ? CloudRain
    : CloudLightning
  return <Icon strokeWidth={1.6} aria-hidden {...props} />
}
