import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function Dialog({ title, children, onClose, busy = false }: {
  title: string; children: ReactNode; onClose: () => void; busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const closing = useRef(false)
  const closeTimer = useRef<number | undefined>(undefined)
  const latestClose = useRef(onClose)
  latestClose.current = onClose

  function requestClose() {
    if (busy || closing.current) return
    closing.current = true
    const dialog = ref.current
    if (!dialog || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      latestClose.current()
      return
    }
    dialog.setAttribute('data-closing', '')
    closeTimer.current = window.setTimeout(() => latestClose.current(), 145)
  }
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => {
      window.clearTimeout(closeTimer.current)
      dialog?.close()
    }
  }, [])

  return <dialog ref={ref} aria-labelledby={titleId} className="dialog" onCancel={(event) => {
    event.preventDefault()
    requestClose()
  }} onClick={(event) => {
    if (event.target === event.currentTarget) requestClose()
  }}>
    <div className="dialog-body">
      <div className="section-heading"><h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-button" aria-label="Закрыть" onClick={requestClose} disabled={busy}><X size={19} /></button>
      </div>
      {children}
    </div>
  </dialog>
}
