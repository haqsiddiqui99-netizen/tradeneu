import './sessionEndDialog.css'

export type SessionEndInfo = {
  /** True when the session runs past today, so only the newest candle was reached. */
  latestOnly: boolean
  endLabel: string
  /** Closed and open trades together, in account currency. */
  result: number
  closedTrades: number
  wins: number
  openTrades: number
  openResult: number
  note: string | null
}

export type SessionEndDialogHandle = {
  show: () => void
  isOpen: () => boolean
  dispose: () => void
}

/** Tells the trader that the replay has run out of candles, how it went, and what they can do next. */
export function mountSessionEndDialog(
  root: HTMLElement,
  opts: {
    read: () => SessionEndInfo
    formatMoney: (n: number) => string
    onCloseOpenTrades: () => void
    onSeeTrades?: () => void
    onNewSession?: () => void
  },
): SessionEndDialogHandle {
  const dlg = document.createElement('dialog')
  dlg.className = 'rw-end-dlg'
  dlg.tabIndex = -1
  dlg.setAttribute('aria-labelledby', 'rw-end-dlg-title')
  root.append(dlg)

  function paint() {
    const s = opts.read()
    const tone = s.result > 0.004 ? 'up' : s.result < -0.004 ? 'down' : ''
    const money = (n: number) => `${n > 0.004 ? '+' : ''}${opts.formatMoney(n)}`
    const any = s.closedTrades + s.openTrades > 0
    const open =
      s.openTrades === 1
        ? '1 trade is still open'
        : `${s.openTrades} trades are still open`
    dlg.innerHTML = `
      <h2 id="rw-end-dlg-title">${s.latestOnly ? 'You reached the latest candle' : 'Session finished'}</h2>
      <p>${
        s.latestOnly
          ? `This session ends on ${s.endLabel}. New candles appear as the market moves.`
          : `You replayed every candle up to ${s.endLabel}.`
      }${any ? '' : ' You placed no trades in this session.'}${s.note ? ` ${s.note}` : ''}</p>
      ${
        any
          ? `<dl>
              <div><dt>Result</dt><dd data-tone="${tone}">${money(s.result)}</dd></div>
              <div><dt>Closed trades</dt><dd>${s.closedTrades}</dd></div>
              <div><dt>Won</dt><dd>${s.closedTrades ? `${Math.round((s.wins / s.closedTrades) * 100)}%` : 'None yet'}</dd></div>
            </dl>`
          : ''
      }
      ${
        s.openTrades
          ? `<div class="rw-end-dlg__open"><p>${open} (${money(s.openResult)})</p><button type="button" data-end="close">${
              s.openTrades === 1 ? 'Close it' : 'Close all'
            }</button></div>`
          : ''
      }
      <div class="rw-end-dlg__actions">
        ${any ? '<button type="button" class="rw-end-dlg__main" data-end="trades">See my trades</button>' : ''}
        <button type="button" class="${any ? '' : 'rw-end-dlg__main rw-end-dlg__wide'}" data-end="new">New session</button>
        <button type="button" class="rw-end-dlg__stay" data-end="stay">Stay on the chart</button>
      </div>`
  }

  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) {
      const r = dlg.getBoundingClientRect()
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
      if (!inside) dlg.close()
      return
    }
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-end]')?.dataset.end
    if (!act) return
    if (act === 'close') {
      opts.onCloseOpenTrades()
      paint()
      dlg.focus()
      return
    }
    dlg.close()
    if (act === 'trades') opts.onSeeTrades?.()
    if (act === 'new') opts.onNewSession?.()
  })

  return {
    show() {
      if (dlg.open) return
      paint()
      dlg.showModal()
      // Space plays the replay, so a button must not be waiting for the next press.
      dlg.focus()
    },
    isOpen: () => dlg.open,
    dispose() {
      if (dlg.open) dlg.close()
      dlg.remove()
    },
  }
}
