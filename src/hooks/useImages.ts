import { useEffect, useMemo, useState } from 'react'
import { readImages } from '../services/images'
import type { Profile } from '../types/profile'

export function imageIds(profile: Profile) {
  return [...new Set([profile.coverId, profile.avatarId, profile.backgroundId, ...profile.music.map((item) => item.imageId)]
    .filter((id): id is string => Boolean(id)))]
}

export function useImages(profile: Profile | undefined, onFailure: (message: string) => void) {
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map())
  const key = profile ? JSON.stringify(imageIds(profile).sort()) : ''
  const ids = useMemo(() => key ? JSON.parse(key) as string[] : [], [key])

  useEffect(() => {
    let active = true
    const urls = new Map<string, string>()
    if (ids.length) {
      void readImages(ids).then((images) => {
        if (!active) return
        for (const [id, blob] of images) urls.set(id, URL.createObjectURL(blob))
        setUrls(urls)
        if (images.size !== ids.length) onFailure('Некоторые изображения недоступны в этом браузере.')
      }).catch(() => {
        if (active) onFailure('Хранилище изображений недоступно.')
      })
    }
    return () => {
      active = false
      for (const url of urls.values()) URL.revokeObjectURL(url)
    }
  }, [ids, onFailure])

  return ids.length ? urls : new Map<string, string>()
}
