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
