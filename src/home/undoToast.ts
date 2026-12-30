import { te } from '../i18n'

const TOAST_MS = 12_000

export type UndoToast = { show: (text: string, onUndo: () => void) => void }

/** The "deleted" message with an Undo button. `text` is plain text; `onHide(undone)` runs when it is answered. */
export function mountUndoToast(host: HTMLElement, onHide: (undone: boolean) => void): UndoToast {
  let timer = 0
  let undo: (() => void) | null = null

  function hide() {
    window.clearTimeout(timer)
    host.innerHTML = ''
    undo = null
  }

  host.addEventListener('click', (e) => {
    const el = e.target as Element
    const undone = el.closest('[data-ss-undo]') != null
    if (!undone && !el.closest('[data-ss-hide]')) return
    const run = undo
    hide()
    if (undone) run?.()
    onHide(undone)
  })

  return {
    show(text, onUndo) {
      window.clearTimeout(timer)
      undo = onUndo
      host.innerHTML = `<div class="ss-toast"><span></span><button type="button" data-ss-undo>${te('sessions.undo')}</button><button type="button" data-ss-hide aria-label="${te('common.close')}">×</button></div>`
      host.querySelector('span')!.textContent = text
      host.querySelector<HTMLElement>('[data-ss-undo]')?.focus()
      const wait = () => {
        // Never take the button away while someone is on it.
        if (host.matches(':hover') || host.contains(document.activeElement)) timer = window.setTimeout(wait, 2_000)
        else hide()
      }
      timer = window.setTimeout(wait, TOAST_MS)
    },
  }
}
