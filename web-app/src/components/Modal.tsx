import { useEffect, useRef, type ReactNode } from 'react'
import clsx from 'clsx'

/** Native <dialog> as a modal: focus trap, Esc and inert background for free.
 *  Render it only while open; it calls showModal() on mount. */
export function Modal({
  onClose, labelledBy, children, className,
}: { onClose: () => void; labelledBy: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
    return () => d?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose() // click on the backdrop
      }}
      className={clsx(
        'm-auto max-h-[90vh] w-[calc(100%-2rem)] overflow-auto rounded-tile border border-line bg-card p-6 text-text sm:p-7',
        'backdrop:bg-[#0E0A24]/55 backdrop:backdrop-blur-[2px]',
        className ?? 'max-w-lg',
      )}
    >
      {children}
    </dialog>
  )
}

export function ConfirmDialog({
  title, body, confirmLabel, cancelLabel, danger, onConfirm, onCancel, onDismiss,
}: {
  title: string
  body?: string
  confirmLabel: string
  cancelLabel: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
  /** Esc / backdrop. Defaults to onCancel; set it when "cancel" is itself an action. */
  onDismiss?: () => void
}) {
  return (
    <Modal onClose={onDismiss ?? onCancel} labelledBy="confirm-title" className="max-w-sm">
      <h2 id="confirm-title" className="font-display text-xl font-bold">{title}</h2>
      {body && <p className="mt-2 text-[15px] text-muted">{body}</p>}
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} className={buttonClass.ghost}>{cancelLabel}</button>
        <button
          type="button"
          onClick={onConfirm}
          className={danger ? buttonClass.danger : buttonClass.primary}
          autoFocus
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  )
}

export const buttonClass = {
  primary:
    'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-nav-on px-5 text-[15px] font-semibold text-on-nav-on disabled:opacity-60',
  outline:
    'inline-flex h-11 items-center justify-center gap-2 rounded-full border-2 border-brand px-5 text-[15px] font-semibold text-brand disabled:opacity-60',
  ghost:
    'inline-flex h-11 items-center justify-center gap-2 rounded-full px-4 text-[15px] font-semibold text-muted hover:text-text disabled:opacity-60',
  dangerGhost:
    'inline-flex h-11 items-center justify-center gap-2 rounded-full px-4 text-[15px] font-semibold text-danger hover:bg-tint-2 disabled:opacity-60',
  danger:
    'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-danger px-5 text-[15px] font-semibold text-white dark:text-[#1A1238] disabled:opacity-60',
}

export const fieldClass =
  'mt-1.5 w-full rounded-2xl border border-line bg-bg px-4 py-2.5 text-[15px] text-text outline-none focus:border-brand focus:ring-2 focus:ring-brand/25'

export const labelClass = 'block text-sm font-semibold'
