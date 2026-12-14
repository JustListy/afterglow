import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function Dialog({ title, children, onClose, busy = false }: {
  title: string; children: ReactNode; onClose: () => void; busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return <dialog ref={ref} aria-labelledby={titleId} className="dialog" onCancel={(event) => {
    event.preventDefault()
    if (!busy) onClose()
  }} onClick={(event) => {
    if (!busy && event.target === event.currentTarget) onClose()
  }}>
    <div className="dialog-body">
      <div className="section-heading"><h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-button" aria-label="Закрыть" onClick={onClose} disabled={busy}><X size={19} /></button>
      </div>
      {children}
    </div>
  </dialog>
}
