import { useEffect, useId, useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { prepareImage } from '../services/images'

export function useBlobUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) return
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return blob ? url : undefined
}

export function ImageInput({ label, url, present, maxDimension = 720, onChange, onBusy }: {
  label: string; url?: string; present: boolean; maxDimension?: number;
  onChange: (image: Blob | null) => void; onBusy: (busy: boolean) => void
}) {
  const id = useId()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  return <div className="image-input">
    <div className="image-input-preview">
      {url ? <img src={url} alt="" /> : <ImagePlus size={21} />}
    </div>
    <div className="image-input-main">
      <label htmlFor={id} className="field-label">{label}</label>
      <input id={id} type="file" accept="image/jpeg,image/png,image/webp,image/avif"
        disabled={busy} aria-describedby={error ? `${id}-error` : undefined}
        onChange={async (event) => {
          const input = event.currentTarget
          const file = input.files?.[0]
          if (!file) return
          setError('')
          setBusy(true)
          onBusy(true)
          try {
            onChange(await prepareImage(file, maxDimension))
          } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Изображение недоступно.')
          } finally {
            input.value = ''
            setBusy(false)
            onBusy(false)
          }
        }} />
      {busy && <small role="status">Подготавливаем изображение…</small>}
      {error && <small className="error-text" role="alert" id={`${id}-error`}>{error}</small>}
    </div>
    {present && <button type="button" className="icon-button" disabled={busy}
      aria-label={`Убрать изображение: ${label}`} onClick={() => { setError(''); onChange(null) }}><Trash2 size={17} /></button>}
  </div>
}
