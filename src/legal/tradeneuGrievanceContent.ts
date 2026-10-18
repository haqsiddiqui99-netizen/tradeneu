/** Tradeneu Grievance Redressal — where customers register a complaint. */

export const TRADENEU_GRIEVANCE_UPDATED = 'October 18, 2026'

export const TRADENEU_GRIEVANCE_TITLE = 'Grievance Redressal for Tradeneu'

export const TRADENEU_GRIEVANCE_EMAIL = 'grievance@tradeneu.com'

/** Response targets. Keep these to what the team can actually meet. */
export const GRIEVANCE_ACK_HOURS = 48
export const GRIEVANCE_RESOLVE_DAYS = 15

/**
 * Grievance Officer details. Fill these in before relying on the page as a formal notice;
 * empty values are simply left out of the text.
 */
export const GRIEVANCE_OFFICER_NAME = ''
export const GRIEVANCE_OFFICER_ADDRESS = ''

function officerHtml(): string {
  const parts = [
    GRIEVANCE_OFFICER_NAME ? `<li>Grievance Officer: ${GRIEVANCE_OFFICER_NAME}</li>` : '',
    GRIEVANCE_OFFICER_ADDRESS ? `<li>Address: ${GRIEVANCE_OFFICER_ADDRESS}</li>` : '',
  ].join('')
  return `<ul>
  <li>Email: <a href="mailto:${TRADENEU_GRIEVANCE_EMAIL}">${TRADENEU_GRIEVANCE_EMAIL}</a></li>
  ${parts}
</ul>`
}

/** Short paragraph reused inside the Terms, Privacy and Refund pages. */
export function grievanceNoteHtml(): string {
  return `<p>To register a complaint, email <a href="mailto:${TRADENEU_GRIEVANCE_EMAIL}">${TRADENEU_GRIEVANCE_EMAIL}</a>. We acknowledge complaints within ${GRIEVANCE_ACK_HOURS} hours and aim to resolve them within ${GRIEVANCE_RESOLVE_DAYS} days. See our <a href="/en-US/grievance" target="_blank" rel="noopener">Grievance Redressal</a> page for the full process.</p>`
}

export function getTradeneuGrievanceHtml(): string {
  return `
<p class="sx-legal__lead"><strong>Grievance Redressal</strong><br/>Last updated: ${TRADENEU_GRIEVANCE_UPDATED}</p>

<p class="sx-legal__tldr"><strong>In short:</strong> email <a href="mailto:${TRADENEU_GRIEVANCE_EMAIL}">${TRADENEU_GRIEVANCE_EMAIL}</a>. We confirm receipt within ${GRIEVANCE_ACK_HOURS} hours and aim to resolve your complaint within ${GRIEVANCE_RESOLVE_DAYS} days.</p>

<p>If something has gone wrong with Tradeneu, such as a billing problem, a refund, a technical fault, how your data is handled, or the conduct of our team, we want to hear about it and put it right. This page explains how to register a complaint and what happens next.</p>

<h3>1. How to Register a Complaint</h3>
<p>Email <a href="mailto:${TRADENEU_GRIEVANCE_EMAIL}">${TRADENEU_GRIEVANCE_EMAIL}</a> from the address on Your Tradeneu account, and include:</p>
<ul>
  <li>Your name and account email;</li>
  <li>a clear description of the problem and when it happened;</li>
  <li>any invoice number, payment ID, or screenshots that help us look into it;</li>
  <li>what outcome You are asking for.</li>
</ul>
<p>For ordinary help with using the product, <a href="mailto:support@tradeneu.com">support@tradeneu.com</a> is usually quicker. For refund requests, follow the steps in the <a href="/en-US/refund-policy" target="_blank" rel="noopener">Cancellation &amp; Refund Policy</a>. If You are not happy with how a request was handled, use this page.</p>

<h3>2. What Happens Next</h3>
<ul>
  <li><strong>Acknowledgement.</strong> We confirm receipt and give You a reference within ${GRIEVANCE_ACK_HOURS} hours.</li>
  <li><strong>Review.</strong> We look into the complaint and may ask You for more information.</li>
  <li><strong>Resolution.</strong> We aim to send You a written outcome within ${GRIEVANCE_RESOLVE_DAYS} days of receiving the complaint. If it needs longer, we tell You why and when to expect an answer.</li>
</ul>

<h3>3. Escalation</h3>
<p>If You are not satisfied with the outcome, reply to the same email and ask for it to be escalated to the Grievance Officer. We will review the decision again and reply in writing.</p>

<h3>4. Grievance Officer</h3>
${officerHtml()}

<h3>5. Privacy and Legal Requests</h3>
<p>Requests about Your personal data go to <a href="mailto:privacy@tradeneu.com">privacy@tradeneu.com</a>. Legal notices go to <a href="mailto:legal@tradeneu.com">legal@tradeneu.com</a>. This page does not limit any right You have under applicable law, including the right to approach a consumer forum or regulator.</p>
`
}
