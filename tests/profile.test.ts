import { describe, expect, it } from 'vitest'
import { demoProfile } from '../src/features/profile/defaults'
import { decodeSnapshot, maxShareLength, publicSnapshot, shareUrl } from '../src/features/profile/snapshot'
import { createLocalRepository, storageKey } from '../src/services/profileRepository'
import { readableInk, themes, themeStyle } from '../src/themes/themes'

function memoryRepository() {
  const storage = new Map<string, string>()
  return { storage, repository: createLocalRepository(() => ({
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => { storage.set(key, value) },
  })) }
}

describe('локальный профиль', () => {
  it('загружает демо при первом запуске и восстанавливает изменённые данные', () => {
    const { repository } = memoryRepository()
    expect(repository.load().profile.name).toBe('Void')
    const changed = { ...demoProfile(), name: 'Мира', coverId: 'photo', theme: { name: 'Void' } as const }
    repository.save(changed)
    expect(repository.load().profile).toEqual(changed)
  })

  it('восстанавливается после ошибки чтения, сохраняя повреждённую запись до явного сохранения', () => {
    const { repository, storage } = memoryRepository()
    storage.set(storageKey, '{broken')
    expect(repository.load()).toMatchObject({ profile: { name: 'Void' }, warning: expect.any(String) })
    expect(storage.get(storageKey)).toBe('{broken')
  })

  it('сообщает о переполнении и снимает ссылку на удалённый трек дня', () => {
    const repository = createLocalRepository(() => ({
      getItem: () => null,
      setItem: () => { throw new DOMException('quota', 'QuotaExceededError') },
    }))
    expect(() => repository.save(demoProfile())).toThrow('закончилось место')
    expect(memoryRepository().repository.save({ ...demoProfile(), music: [] }).trackOfDay).toBeUndefined()
  })
})

describe('темы профиля', () => {
  it('меняет базовые цвета у всех четырёх тем', () => {
    const styles = (Object.keys(themes) as (keyof typeof themes)[]).map((name) => themeStyle({ name }))
    expect(new Set(styles.map((style) => Reflect.get(style, '--background'))).size).toBe(4)
    expect(new Set(styles.map((style) => Reflect.get(style, '--accent'))).size).toBe(4)
  })

  it('сохраняет контраст текста на светлых и тёмных гранях стеклянной кнопки', () => {
    const relative = (hex: string) => [1, 3, 5].map((offset) => {
      const shade = parseInt(hex.slice(offset, offset + 2), 16) / 255
      return shade <= .04045 ? shade / 12.92 : ((shade + .055) / 1.055) ** 2.4
    }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0)
    const mix = (from: string, channel: number, alpha: number) => '#' + [1, 3, 5].map((offset) => (
      Math.round(parseInt(from.slice(offset, offset + 2), 16) * (1 - alpha) + channel * alpha).toString(16).padStart(2, '0')
    )).join('')
    for (const name of Object.keys(themes) as (keyof typeof themes)[]) {
      for (const accent of [themes[name].accent, '#777777', '#757575', '#000000', '#FFFFFF']) {
        for (const background of [themes[name].background, '#FFFFFF']) {
          const style = themeStyle({ name, accent, background })
          const fill = String(Reflect.get(style, '--glass-accent'))
          const ink = String(Reflect.get(style, '--glass-accent-ink'))
          for (const edge of [mix(fill, 255, .14), mix(fill, 0, .06)]) {
            const [low, high] = [relative(edge), relative(ink)].sort((a, b) => a - b)
            expect((high + .05) / (low + .05)).toBeGreaterThanOrEqual(4.5)
          }
          expect(Reflect.get(style, '--accent')).toBe(accent)
        }
      }
    }
  })

  it('применяет собственные цвета и подбирает читаемый текст', () => {
    expect(themeStyle({ name: 'Phantom', accent: '#ffffff', background: '#000000' })).toMatchObject({
      '--accent': '#ffffff', '--background': '#000000', '--accent-ink': '#000000', '--page-ink': '#FFFFFF',
    })
    expect(readableInk('#777777')).toBe('#000000')
  })
})

describe('публичный снимок', () => {
  const base = 'https://example.com/afterglow/?private=query#/editor'
  it('передаёт UTF-8 и публичные поля при размещении в подкаталоге', () => {
    const original = {
      ...demoProfile(), name: 'Моя музыка ✨', avatarId: 'avatar-private', coverId: 'cover-private',
      music: demoProfile().music.map((item) => ({ ...item, imageId: 'track-private' })),
      initData: 'fake-private-data',
    }
    const url = new URL(shareUrl(base, original))
    expect(url.pathname).toBe('/afterglow/')
    expect(url.search).toBe('')
    expect(url.hash).toMatch(/^#\/profile\/void~/)
    const decoded = decodeSnapshot(url.hash)
    expect(decoded?.name).toBe(original.name)
    expect(decoded).not.toHaveProperty('avatarId')
    expect(decoded).not.toHaveProperty('coverId')
    expect(JSON.stringify(decoded)).not.toMatch(/private|initData|imageId/)
  })

  it('исключает скрытые и снятые с публикации данные', () => {
    const profile = demoProfile()
    profile.visibility.artist = false
    expect(publicSnapshot(profile, true, false).music.every((item) => item.kind !== 'artist')).toBe(true)
    expect(publicSnapshot(profile, false, false)).toMatchObject({ music: [], socials: [], trackOfDay: undefined })
  })

  it('отклоняет длинные, повреждённые и подменённые ссылки', () => {
    const profile = demoProfile()
    profile.music = Array.from({ length: 115 }, (_, index) => ({
      id: String(index), kind: 'album', title: 'a'.repeat(80), url: `https://example.com/${'a'.repeat(570)}`,
    }))
    expect(() => shareUrl(base, profile)).toThrow('Ссылка слишком длинная')
    expect(decodeSnapshot(`#/profile/void~${'A'.repeat(maxShareLength)}`)).toBeUndefined()
    expect(decodeSnapshot('#/profile/void~$$$')).toBeUndefined()
    expect(decodeSnapshot(new URL(shareUrl(base, demoProfile())).hash.replace('/void~', '/other~'))).toBeUndefined()
    expect(decodeSnapshot('#/profile/void')?.handle).toBe('void')
  })
})
