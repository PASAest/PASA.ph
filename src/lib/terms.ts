import { CANCEL_CUTOFF_MIN, CONTACT_EMAIL, FACEBOOK_PAGE_NAME, ORDER_CANCEL_ANSWER_MIN } from '@/config';
import { pct, type AppSettings } from '@/lib/settings';

/** Terms, community rules and privacy: shown in the app (/terms) and on the website (/legal). */
export const termsSections = (s: AppSettings): [string, string][] => [
  ['Who can join', 'PASA is for enrolled college students in Santa Rosa, Laguna. You verify with your school ID or COR (one is enough), and tutors also submit a CV.'],
  [
    'What you can list',
    'Academic items only: books, calculators, school supplies, and lab and drafting tools. Every listing is checked by an admin before it goes live, and answer keys, exercises, practice sets and quizzes are not allowed.',
  ],
  ['Delivery', 'Delivery is by internal arrangement between buyer and seller. Coordinate how and where via chat.'],
  [
    'Tutoring',
    `Sessions are conducted online. Free cancellation is available up to ${CANCEL_CUTOFF_MIN} minutes before tutoring sessions and ${ORDER_CANCEL_ANSWER_MIN / 60} hour for academic assets. No-shows can be reported.`,
  ],
  [
    'Payments and fees',
    `You pay with GCash or Maya, or QR Ph, through PASA so your money is protected. You pay the listed price. PASA keeps a ${pct(s.tutor_commission)} commission from the tutor's earnings and a ${pct(s.seller_commission)} commission from the seller's earnings (${pct(s.plus_discount_pct)} less for PASA Plus members), and holds the payment until both sides confirm the session or the handover, then releases the rest to their wallet.`,
  ],
  [
    'Respect',
    'Harsh, foul or flirtatious language and links are blocked. Breaking the rules gets you a warning from the PASA team. After 3 warnings, the next one restricts your account for a week (no new listings or tutoring offers), and serious cases can be suspended. Report anything that feels wrong.',
  ],
  ['Your data', 'We collect only what we need to run PASA and protect it under the Data Privacy Act of 2012 (RA 10173). You can ask us to delete your account at any time.'],
  ['Contact PASA', `Email: ${CONTACT_EMAIL}\nFacebook page: ${FACEBOOK_PAGE_NAME}`],
];
