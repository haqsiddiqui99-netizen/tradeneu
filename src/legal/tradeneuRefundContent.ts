import { grievanceNoteHtml } from './tradeneuGrievanceContent'

/** Tradeneu Cancellation & Refund Policy — product legal copy for in-app and public display. */

export const TRADENEU_REFUND_UPDATED = 'October 17, 2026'

export const TRADENEU_REFUND_TITLE = 'Cancellation & Refund Policy for Tradeneu'

/** First-purchase money-back window. Change here and the policy text updates everywhere. */
export const TRADENEU_REFUND_WINDOW_DAYS = 7

export function getTradeneuRefundHtml(): string {
  const days = TRADENEU_REFUND_WINDOW_DAYS
  return `
<p class="sx-legal__lead"><strong>Cancellation &amp; Refund Policy</strong><br/>Last updated: ${TRADENEU_REFUND_UPDATED}</p>

<p class="sx-legal__tldr"><strong>In short:</strong> you can cancel any time and keep access until your paid period ends. If you are not happy with your <em>first</em> paid plan, ask us within ${days} days of payment and we will refund it. Duplicate or failed charges are always refunded.</p>

<p>This policy explains how cancellations and refunds work for paid Tradeneu plans. It forms part of, and should be read together with, the <a href="/en-US/terms" target="_blank" rel="noopener">Terms &amp; Conditions</a> and the <a href="/en-US/privacy" target="_blank" rel="noopener">Privacy Policy</a>. Capitalized words have the meaning given in the Terms.</p>

<h3>1. What You Pay For</h3>
<p>Tradeneu is a digital service. Paid plans (for example Premium and Ultra) unlock features immediately after payment is confirmed, so there is no physical delivery and nothing to return.</p>

<h3>2. Cancelling Your Plan</h3>
<ul>
  <li>You can cancel at any time from <strong>Billing</strong> inside the app.</li>
  <li>After you cancel, your plan stays active until the end of the period you already paid for. You will not be charged again.</li>
  <li>If you have auto-pay switched on, cancel before the next renewal date to avoid being charged for the next period.</li>
  <li>Cancelling does not by itself create a refund for the current period (see below).</li>
</ul>

<h3>3. When You Are Eligible for a Refund</h3>
<p>We will refund the amount You paid in these cases:</p>
<ul>
  <li><strong>First purchase, ${days}-day window.</strong> If this is Your first ever paid plan on Tradeneu and You ask for a refund within ${days} days of the payment date, we will refund it in full. This applies once per account.</li>
  <li><strong>Duplicate charge.</strong> You were charged more than once for the same plan and period.</li>
  <li><strong>Payment taken, plan not activated.</strong> Your payment succeeded but Your plan was not activated and we could not fix it within 48 hours of Your report.</li>
  <li><strong>Unresolved technical fault.</strong> A fault on our side stopped You from using the core paid features and we could not resolve it within a reasonable time after You reported it.</li>
  <li><strong>Where the law requires it.</strong> Any refund that applicable consumer law entitles You to.</li>
</ul>

<h3>4. When a Refund Is Not Available</h3>
<ul>
  <li>Requests made after the ${days}-day window, other than the cases listed in section 3.</li>
  <li>Renewal payments, if You did not cancel before the renewal date and You have already used the plan in the renewed period.</li>
  <li>Partially used subscription periods. We do not give pro-rata refunds or credits for unused time after a cancellation.</li>
  <li>Accounts suspended or terminated for breaching the Terms.</li>
  <li>Dissatisfaction with trading results. Tradeneu is a practice and analysis tool. It is not investment advice and does not promise any trading outcome.</li>
  <li>Charges made by Your bank, card issuer, or Your own foreign-exchange conversion, which are outside our control.</li>
</ul>

<h3>5. How to Request a Refund</h3>
<p>Email <a href="mailto:support@tradeneu.com">support@tradeneu.com</a> from the address on Your Tradeneu account and include:</p>
<ul>
  <li>Your account email;</li>
  <li>the invoice number or payment ID shown on Your receipt (Billing, then Billing history);</li>
  <li>a short description of why You are asking for a refund.</li>
</ul>
<p>We aim to reply within 2 business days and to decide within 5 business days of receiving everything we need.</p>

<h3>6. How Refunds Are Paid</h3>
<ul>
  <li>Approved refunds go back to the <strong>original payment method</strong> (card, UPI, or net banking) through our payment partner, Razorpay. We cannot pay to a different account or method.</li>
  <li>After we approve a refund, it usually appears within <strong>5 to 7 business days</strong>. Some banks and card issuers take longer to post it.</li>
  <li>We email You once the refund has been issued.</li>
</ul>

<h3>7. Currency and Taxes</h3>
<ul>
  <li>Plan prices are listed in US dollars (USD). At checkout the total is converted to Indian rupees (INR) at the rate shown to You, and You pay that INR amount.</li>
  <li>A refund returns the <strong>INR amount You were actually charged</strong>. Because exchange rates change, the amount in Your own currency can differ slightly from what You paid, and we are not responsible for that difference or for bank conversion fees.</li>
  <li>Taxes (GST) charged on the plan are refunded in proportion to the amount refunded, and we issue a credit note where required.</li>
</ul>

<h3>8. Chargebacks</h3>
<p>Please contact us before raising a dispute with Your bank. We resolve most issues quickly, and a chargeback can delay Your refund. If a chargeback is raised, we may suspend the account while it is investigated.</p>

<h3>9. Changes to This Policy</h3>
<p>We may update this policy from time to time. The version in force at the time of Your payment applies to that payment. The date at the top shows when it was last changed.</p>

<h3>10. Complaints</h3>
<p>If You are unhappy with how a refund or cancellation request was handled, You can register a complaint.</p>
${grievanceNoteHtml()}

<h3>Contact Us</h3>
<p>Questions about cancellations or refunds:</p>
<ul>
  <li>By email: <a href="mailto:support@tradeneu.com">support@tradeneu.com</a></li>
  <li>Complaints: <a href="mailto:grievance@tradeneu.com">grievance@tradeneu.com</a></li>
</ul>
`
}
