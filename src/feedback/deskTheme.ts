/** The dashboard, or the login page. Both carry `data-dashboard-theme`. */
const shell = () => document.querySelector('#sx-app-root, .sx-login')

/** Theme the user is looking at. The chart overlay covers the desk, so it wins. */
export function activeDeskTheme(): 'light' | 'dark' {
  const chart = document.getElementById('view-chart')
  if (chart && !chart.hidden) {
    const tone = chart.getAttribute('data-chart-theme')
    if (tone === 'light' || tone === 'dark') return tone
  }
  const app = shell()?.getAttribute('data-dashboard-theme')
  if (app === 'light' || app === 'dark') return app
  return 'dark'
}

let stopWatch: (() => void) | null = null

/** Paint a portaled dialog with the live desk theme, and keep it in step if the theme changes. */
export function bindDeskTheme(root: HTMLElement): void {
  stopWatch?.()
  const apply = () => root.setAttribute('data-dashboard-theme', activeDeskTheme())
  apply()
  const obs = new MutationObserver(apply)
  const app = shell()
  const chart = document.getElementById('view-chart')
  if (app) obs.observe(app, { attributes: true, attributeFilter: ['data-dashboard-theme'] })
  if (chart) obs.observe(chart, { attributes: true, attributeFilter: ['data-chart-theme', 'hidden'] })
  stopWatch = () => obs.disconnect()
}

export function unbindDeskTheme(): void {
  stopWatch?.()
  stopWatch = null
}
