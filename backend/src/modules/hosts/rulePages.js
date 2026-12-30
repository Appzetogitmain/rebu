// Host Dashboard → Rules & guidelines. Ten policy pages, created once with
// starting text that matches how REBU works today. Admins edit them in
// Admin → Pages & policies; existing pages are never overwritten.
import { Page } from '../admin/content.models.js'
import { onStartup } from '../../hooks.js'

export const HOST_RULE_PAGES = [
  {
    slug: 'host-terms',
    title: 'Host Terms & Conditions',
    body: `By becoming a REBU host you agree to these terms, the REBU Terms of Service and the Community Guidelines.

• You must be 18 or older and the person in your profile photos.
• Your host account is personal. Don’t let anyone else use it.
• REBU pays you a share of what users spend on you (calls, messages, gifts and live tickets). The company commission and, if you joined through an agency, the agency’s cut are taken before your earnings are shown.
• REBU can hold, reverse or refuse earnings that come from fraud, fake calls, refunds or rule breaks.
• REBU can change prices, commissions and rules; the change is shown in the app before it applies.`,
  },
  {
    slug: 'host-code-of-conduct',
    title: 'Host Code of Conduct',
    body: `• Be respectful and friendly. No abuse, threats or hate speech.
• No nudity or sexual content on calls, lives or in chat.
• Never share your phone number, WhatsApp, Instagram, Telegram or any other contact, and never ask users for theirs.
• Never ask users to pay you outside REBU.
• Don’t record or screenshot users.
• Report users who break the rules from their profile or the call screen.`,
  },
  {
    slug: 'host-rules-audio-calls',
    title: 'Audio Call Rules',
    body: `• Turn on “Audio calls” in your Host Dashboard only when you can talk.
• Answer within the ring time. Missed and declined calls aren’t paid.
• You’re paid for every started minute of a connected call, at the price you set (up to the maximum for your level).
• Keep the conversation going; very short or silent calls can be reviewed.`,
  },
  {
    slug: 'host-rules-video-calls',
    title: 'Video Call Rules',
    body: `• Turn on “Video calls” only when you can be on camera.
• Your face must be clearly visible; no screens, photos or fake cameras.
• No nudity or sexual acts. Calls can be reviewed by the safety team.
• You’re paid for every started minute of a connected call, at your video price.`,
  },
  {
    slug: 'host-rules-live',
    title: 'Live Streaming Rules',
    body: `• Lives are public: keep them friendly and safe for everyone.
• No nudity, no sexual content, no contact details on screen or in comments.
• You earn from gifts during the live (and tickets for premium lives).
• The REBU team can warn you or end a live that breaks the rules. Warnings appear in your Account status.`,
  },
  {
    slug: 'host-rules-gifts',
    title: 'Gift Rules',
    body: `• Gifts are sent by users with coins. You receive your share of each gift’s value as earnings.
• Never ask a user to send gifts in exchange for anything against the rules.
• Gifts from refunded or fraudulent payments can be reversed.`,
  },
  {
    slug: 'host-rules-earnings',
    title: 'Earning Rules',
    body: `• Earnings come from audio calls, video calls, messages, gifts, live tickets and REBU bonuses.
• Each earning shows what users paid, the company commission, any agency cut, and what you get.
• If an earning looks wrong, report it from Transaction history. It is held while the team checks it.`,
  },
  {
    slug: 'host-rules-withdrawals',
    title: 'Withdrawal Rules',
    body: `• Add a bank account or UPI ID in your own name.
• You can withdraw your available balance once it reaches the minimum shown on the Withdraw screen.
• The REBU team checks every request. Once it’s approved, the Withdraw screen shows when to expect the money. A small fee may apply.
• When it arrives, tap “Payment received”. If it doesn’t, tap “Not received” and the team will check.
• Earnings under review are held and can’t be withdrawn until they’re cleared.`,
  },
  {
    slug: 'host-rules-penalties',
    title: 'Penalty Rules',
    body: `Breaking the rules can lead to:
• A warning (shown in Account status).
• Earnings from the rule-breaking call, live or gift being held or reversed.
• Losing access to lives or calls for a time.
• Suspension or a permanent ban for serious or repeated breaks (nudity, sharing contacts, fraud, harassment).`,
  },
  {
    slug: 'host-account-suspension',
    title: 'Account Suspension Policy',
    body: `• Your account can be suspended after serious or repeated rule breaks, many user reports, or suspected fraud.
• While suspended you can’t take calls, go live or withdraw. The reason and end date are shown in Account status.
• If you think it’s a mistake, contact support from Help & Support → Account issue.`,
  },
]

onStartup(async () => {
  for (const p of HOST_RULE_PAGES) {
    await Page.updateOne({ slug: p.slug }, { $setOnInsert: { ...p, updatedBy: 'REBU' } }, { upsert: true })
  }
})
