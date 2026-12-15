import { z } from 'zod'

export const catalogSchema = z.object({
  id: z.string().uuid().optional(),
  provider: z.enum(['itunes', 'manual']),
  externalId: z.string(),
  kind: z.enum(['track', 'artist', 'album']),
  title: z.string(),
  artist: z.string().optional(),
  album: z.string().optional(),
  url: z.string(),
  durationMs: z.number().optional(),
})

export const resultSchema = catalogSchema.extend({ artwork: z.string().optional() })
export type CatalogItem = z.infer<typeof catalogSchema>
export type MusicResult = z.infer<typeof resultSchema>

export type ManualTrack = { title: string; artist: string; url: string }
export type MusicChoice = { catalog: MusicResult; manual?: never } | { catalog?: never; manual: ManualTrack }
