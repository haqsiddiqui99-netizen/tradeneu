export type FeedbackCategory = 'idea' | 'bug' | 'praise' | 'other' | 'support' | 'sales'

export const FEEDBACK_MAX_MESSAGE = 2000
export const FEEDBACK_MIN_MESSAGE = 5

export type FeedbackInput = {
  category: FeedbackCategory
  rating: number | null
  message: string
  email?: string
}

export type FeedbackResult =
  | { ok: true }
  | { ok: false; error: 'too_short' | 'rate_limited' | 'failed' }

export async function submitFeedback(input: FeedbackInput): Promise<FeedbackResult> {
  try {
    const res = await fetch('/api/feedback', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: input.category,
        rating: input.rating,
        message: input.message,
        email: input.email || undefined,
        page: `${window.location.pathname}`.slice(0, 200),
      }),
    })
    if (res.ok) return { ok: true }
    if (res.status === 429) return { ok: false, error: 'rate_limited' }
    if (res.status === 400) return { ok: false, error: 'too_short' }
    return { ok: false, error: 'failed' }
  } catch {
    return { ok: false, error: 'failed' }
  }
}

export type AdminFeedbackStatus = 'new' | 'reviewed' | 'resolved'

export type AdminFeedbackRow = {
  id: string
  ts: number
  category: FeedbackCategory
  rating: number | null
  message: string
  email: string
  name: string
  kind: 'user' | 'guest' | 'anonymous'
  page: string
  country: string
  status: AdminFeedbackStatus
}

export type AdminFeedbackCounts = { total: number; new: number; reviewed: number; resolved: number }

export async function fetchAdminFeedback(): Promise<{
  counts: AdminFeedbackCounts
  feedback: AdminFeedbackRow[]
}> {
  const res = await fetch('/api/admin/feedback', { credentials: 'include', cache: 'no-store' })
  if (!res.ok) throw new Error('Could not load feedback')
  const body = (await res.json()) as {
    ok?: boolean
    counts?: AdminFeedbackCounts
    feedback?: AdminFeedbackRow[]
  }
  if (!body.ok || !Array.isArray(body.feedback)) throw new Error('Invalid feedback response')
  return {
    counts: body.counts ?? { total: body.feedback.length, new: 0, reviewed: 0, resolved: 0 },
    feedback: body.feedback,
  }
}

export type BugReportInput = {
  title: string
  description: string
  severity: string
  device: string
  browser: string
  features: string[]
  steps: string
  expected: string
  recordingUrl: string
  plan: string
  email: string
  shots: File[]
}

export async function submitBugReport(input: BugReportInput): Promise<FeedbackResult> {
  try {
    const body = new FormData()
    body.set('title', input.title)
    body.set('description', input.description)
    body.set('severity', input.severity)
    body.set('device', input.device)
    body.set('browser', input.browser)
    body.set('features', JSON.stringify(input.features))
    body.set('steps', input.steps)
    body.set('expected', input.expected)
    body.set('recordingUrl', input.recordingUrl)
    body.set('plan', input.plan)
    body.set('email', input.email)
    body.set('ack', 'yes')
    body.set('page', window.location.pathname.slice(0, 200))
    for (const file of input.shots.slice(0, 3)) body.append('shots', file)
    const res = await fetch('/api/bugs', { method: 'POST', credentials: 'include', body })
    if (res.ok) return { ok: true }
    if (res.status === 429) return { ok: false, error: 'rate_limited' }
    if (res.status === 400) {
      const payload = (await res.json().catch(() => null)) as { error?: string } | null
      if (payload?.error === 'upload_rejected') return { ok: false, error: 'failed' }
      if (payload?.error === 'invalid_email') return { ok: false, error: 'too_short' }
      return { ok: false, error: 'too_short' }
    }
    return { ok: false, error: 'failed' }
  } catch {
    return { ok: false, error: 'failed' }
  }
}

export type AdminBugShot = { name: string; mime: string }

export type AdminBugRow = {
  id: string
  ts: number
  status: AdminFeedbackStatus
  title: string
  description: string
  severity: string
  device: string
  browser: string
  features: string[]
  steps: string
  expected: string
  recordingUrl: string
  plan: string
  email: string
  shots: AdminBugShot[]
  page: string
}

export async function fetchAdminBugs(): Promise<AdminBugRow[]> {
  const res = await fetch('/api/admin/bugs', { credentials: 'include', cache: 'no-store' })
  if (!res.ok) throw new Error('Could not load bug reports')
  const body = (await res.json()) as { ok?: boolean; bugs?: AdminBugRow[] }
  if (!body.ok || !Array.isArray(body.bugs)) throw new Error('Invalid bug response')
  return body.bugs
}

export async function updateAdminBugStatus(id: string, status: AdminFeedbackStatus): Promise<boolean> {
  try {
    const res = await fetch(`/api/admin/bugs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    return res.ok
  } catch {
    return false
  }
}

export async function updateAdminFeedbackStatus(
  id: string,
  status: AdminFeedbackStatus,
): Promise<boolean> {
  try {
    const res = await fetch(`/api/admin/feedback/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    return res.ok
  } catch {
    return false
  }
}
