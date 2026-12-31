export type DialOption = {
  /** Sent to the server, so it stays English. */
  name: string
  dial: string
  iso: string
}

export const LOGIN_DIAL_OPTIONS: DialOption[] = [
  { name: 'India', dial: '91', iso: 'IN' },
  { name: 'United States', dial: '1', iso: 'US' },
  { name: 'Canada', dial: '1', iso: 'CA' },
  { name: 'United Kingdom', dial: '44', iso: 'GB' },
  { name: 'Australia', dial: '61', iso: 'AU' },
  { name: 'Germany', dial: '49', iso: 'DE' },
  { name: 'France', dial: '33', iso: 'FR' },
  { name: 'United Arab Emirates', dial: '971', iso: 'AE' },
  { name: 'Singapore', dial: '65', iso: 'SG' },
  { name: 'Pakistan', dial: '92', iso: 'PK' },
  { name: 'Bangladesh', dial: '880', iso: 'BD' },
  { name: 'China', dial: '86', iso: 'CN' },
  { name: 'Japan', dial: '81', iso: 'JP' },
  { name: 'South Korea', dial: '82', iso: 'KR' },
  { name: 'Saudi Arabia', dial: '966', iso: 'SA' },
  { name: 'Qatar', dial: '974', iso: 'QA' },
  { name: 'Kuwait', dial: '965', iso: 'KW' },
  { name: 'Oman', dial: '968', iso: 'OM' },
  { name: 'Bahrain', dial: '973', iso: 'BH' },
  { name: 'Nepal', dial: '977', iso: 'NP' },
  { name: 'Sri Lanka', dial: '94', iso: 'LK' },
  { name: 'Malaysia', dial: '60', iso: 'MY' },
  { name: 'Indonesia', dial: '62', iso: 'ID' },
  { name: 'Philippines', dial: '63', iso: 'PH' },
  { name: 'Thailand', dial: '66', iso: 'TH' },
  { name: 'Vietnam', dial: '84', iso: 'VN' },
  { name: 'Hong Kong', dial: '852', iso: 'HK' },
  { name: 'New Zealand', dial: '64', iso: 'NZ' },
  { name: 'South Africa', dial: '27', iso: 'ZA' },
  { name: 'Nigeria', dial: '234', iso: 'NG' },
  { name: 'Kenya', dial: '254', iso: 'KE' },
  { name: 'Brazil', dial: '55', iso: 'BR' },
  { name: 'Mexico', dial: '52', iso: 'MX' },
  { name: 'Argentina', dial: '54', iso: 'AR' },
  { name: 'Italy', dial: '39', iso: 'IT' },
  { name: 'Spain', dial: '34', iso: 'ES' },
  { name: 'Netherlands', dial: '31', iso: 'NL' },
  { name: 'Switzerland', dial: '41', iso: 'CH' },
  { name: 'Sweden', dial: '46', iso: 'SE' },
  { name: 'Norway', dial: '47', iso: 'NO' },
  { name: 'Denmark', dial: '45', iso: 'DK' },
  { name: 'Ireland', dial: '353', iso: 'IE' },
  { name: 'Russia', dial: '7', iso: 'RU' },
  { name: 'Turkey', dial: '90', iso: 'TR' },
  { name: 'Israel', dial: '972', iso: 'IL' },
  { name: 'Egypt', dial: '20', iso: 'EG' },
]

export function dialOption(iso: string): DialOption {
  return LOGIN_DIAL_OPTIONS.find((o) => o.iso === iso) ?? LOGIN_DIAL_OPTIONS[0]!
}

export function countryName(opt: DialOption, localeTag: string): string {
  return new Intl.DisplayNames([localeTag], { type: 'region' }).of(opt.iso) ?? opt.name
}

export type MobileProblem = 'empty' | 'tenDigits' | 'invalid'

/** The server also wants ten digits or more, country code included. */
export function mobileProblem(opt: DialOption, local: string): MobileProblem | null {
  const digits = local.replace(/\D/g, '')
  if (!digits) return 'empty'
  if (opt.dial === '91' || opt.dial === '1') return digits.length === 10 ? null : 'tenDigits'
  return digits.length < 6 || digits.length > 12 || opt.dial.length + digits.length < 10 ? 'invalid' : null
}
