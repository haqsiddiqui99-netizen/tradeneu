/** The light or dark choice, shared by the login page and the dashboard. */
export type DashboardThemeMode = 'dark' | 'light'

export const DASH_THEME_KEY = 'suplexity-dash-theme-v3'

export function readDashTheme(): DashboardThemeMode {
  try {
    const v = localStorage.getItem(DASH_THEME_KEY)
    if (v === 'light' || v === 'dark') return v
  } catch {
    /* noop */
  }
  return 'light'
}

export function writeDashTheme(mode: DashboardThemeMode): void {
  try {
    localStorage.setItem(DASH_THEME_KEY, mode)
  } catch {
    /* noop */
  }
}
