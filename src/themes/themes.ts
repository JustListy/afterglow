import type { CSSProperties } from 'react'
import type { ThemeName, ThemeSettings } from '../types/profile'

export const themes = {
  Midnight: { background: '#0D0D12', surface: '#17171F', subtle: '#20202A', text: '#F0EDF5', muted: '#9693A3', accent: '#B8A0E8', line: '#292833', sky: '#58457B', horizon: '#A77B96', description: 'Лаванда в сумерках' },
  Void: { background: '#0D0D0D', surface: '#161616', subtle: '#232323', text: '#F6F5F5', muted: '#AEACAC', accent: '#E2E0E0', line: '#333333', sky: '#3E3D41', horizon: '#8F8A8D', description: 'Чёрный и белый' },
  Nostalgia: { background: '#17120F', surface: '#231A15', subtle: '#32251F', text: '#FAEDDE', muted: '#C2AA99', accent: '#E0B791', line: '#403127', sky: '#81594A', horizon: '#D69B6D', description: 'Тёплые оттенки плёнки' },
  Phantom: { background: '#120C11', surface: '#20131A', subtle: '#301D26', text: '#FAEBF1', muted: '#C1A4AF', accent: '#FF889B', line: '#3E2632', sky: '#722943', horizon: '#D96573', description: 'Красные огни в темноте' },
} satisfies Record<ThemeName, Record<string, string>>

export const isHex = (value: unknown): value is string =>
  typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)

export function readableInk(hex: string) {
  const [red, green, blue] = [1, 3, 5].map((offset) => {
    const shade = parseInt(hex.slice(offset, offset + 2), 16) / 255
    return shade <= 0.04045 ? shade / 12.92 : ((shade + 0.055) / 1.055) ** 2.4
  })
  return red * 0.2126 + green * 0.7152 + blue * 0.0722 > 0.179 ? '#000000' : '#FFFFFF'
}

export function themeStyle(settings: ThemeSettings): CSSProperties {
  const palette = themes[settings.name]
  const accent = isHex(settings.accent) ? settings.accent : palette.accent
  const background = isHex(settings.background) ? settings.background : palette.background
  return Object.fromEntries(
    Object.entries({ ...palette, accent, background, 'accent-ink': readableInk(accent), 'page-ink': settings.background ? readableInk(background) : palette.text }).filter(([name]) => name !== 'description')
      .map(([name, value]) => [`--${name}`, value]),
  )
}
