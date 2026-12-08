// PASA serves tertiary-level students in Santa Rosa, Laguna. Edit these lists to match.

// The schools PASA is open to (as set by the group). "Other" lets students type a school that isn't listed.
export const SCHOOLS = [
  'Polytechnic University of the Philippines – Sta. Rosa',
  'Our Lady of Fatima University – Laguna Campus',
  'STI College – Santa Rosa',
  'St. Ignatius – Santa Rosa Campus',
  'Asia Technological School of Science and Arts (ASIATECH)',
  'Other',
];

// Only emails ending in this domain can sign up. Leave empty ('') to allow any email.
export const SCHOOL_EMAIL_DOMAIN = '';

export const PROGRAMS = [
  // Business and accountancy
  'BS Accountancy', 'BS Management Accounting', 'BS Accounting Information System', 'BS Internal Auditing',
  'BSBA Financial Management', 'BSBA Marketing Management', 'BSBA Human Resource Management',
  'BSBA Operations Management', 'BS Entrepreneurship', 'BS Office Administration', 'BS Real Estate Management',
  'BS Customs Administration',
  // Hospitality and tourism
  'BS Hospitality Management', 'BS Tourism Management',
  // Computing
  'BS Information Technology', 'BS Computer Science', 'BS Information Systems', 'BS Entertainment and Multimedia Computing',
  // Engineering and architecture
  'BS Civil Engineering', 'BS Mechanical Engineering', 'BS Electrical Engineering', 'BS Electronics Engineering',
  'BS Computer Engineering', 'BS Industrial Engineering', 'BS Chemical Engineering', 'BS Architecture',
  // Health sciences
  'BS Nursing', 'BS Pharmacy', 'BS Medical Technology', 'BS Physical Therapy', 'BS Radiologic Technology',
  'BS Psychology', 'BS Nutrition and Dietetics', 'Doctor of Dental Medicine',
  // Education
  'Bachelor of Elementary Education', 'BSEd English', 'BSEd Mathematics', 'BSEd Science', 'BSEd Filipino',
  'BSEd Social Studies', 'Bachelor of Physical Education', 'Bachelor of Technical-Vocational Teacher Education',
  // Arts, sciences and communication
  'AB Communication', 'AB Journalism', 'AB English Language Studies', 'AB Political Science', 'AB Psychology',
  'BS Biology', 'BS Mathematics', 'BS Applied Mathematics', 'BS Chemistry', 'BS Criminology',
  'BS Social Work', 'BS Public Administration', 'Bachelor of Multimedia Arts',
  // Others
  'Diploma / Associate program', 'Graduate studies', 'Other',
];

export const YEAR_LEVELS = [1, 2, 3, 4, 5];

export const SUBJECTS = [
  // Accounting and business
  'Financial Accounting', 'Intermediate Accounting', 'Advanced Accounting', 'Cost Accounting',
  'Management Accounting', 'Auditing', 'Taxation', 'Business Law', 'Economics', 'Microeconomics',
  'Macroeconomics', 'Business Math', 'Business Finance', 'Marketing', 'Management', 'Entrepreneurship',
  // Math and science
  'Algebra', 'Trigonometry', 'Calculus', 'Differential Equations', 'Statistics', 'Discrete Mathematics',
  'Mathematics in the Modern World', 'Physics', 'Chemistry', 'Organic Chemistry', 'Biology',
  'Anatomy and Physiology', 'Biochemistry', 'Microbiology', 'Pharmacology',
  // Computing
  'Programming', 'Data Structures and Algorithms', 'Web Development', 'Database Systems',
  'Networking', 'Mobile Development',
  // Engineering
  'Engineering Mechanics', 'Strength of Materials', 'Thermodynamics', 'Electrical Circuits',
  'Technical Drawing / Drafting', 'AutoCAD',
  // Languages and general education
  'English', 'Purposive Communication', 'Filipino', 'Readings in Philippine History',
  'The Contemporary World', 'Understanding the Self', 'Ethics', 'Art Appreciation',
  'Science, Technology and Society', 'Research / Thesis Writing', 'Psychology',
  'Criminology', 'Nursing Concepts',
];

// Academic items students can sell in Assets.
export const CATEGORIES = [
  { key: 'book', label: 'Books', icon: 'book' },
  { key: 'calculator', label: 'Calculators', icon: 'calculator' },
  { key: 'school_supplies', label: 'School supplies', icon: 'pencil' },
  { key: 'lab_equipment', label: 'Lab equipment', icon: 'flask' },
  { key: 'drafting_tools', label: 'Drafting tools', icon: 'construct' },
] as const;
export type CategoryKey = (typeof CATEGORIES)[number]['key'];
// Uniforms and gadgets are no longer sold; these labels only show on older orders.
const OLD_CATEGORIES = [
  { key: 'uniform', label: 'Uniforms', icon: 'shirt' },
  { key: 'gadget', label: 'Academic gadgets', icon: 'laptop' },
] as const;
export const categoryOf = (key: string) => [...CATEGORIES, ...OLD_CATEGORIES].find((c) => c.key === key) ?? CATEGORIES[0];

// Online tutoring happens inside PASA ("Meet now"). Older bookings kept the Zoom / Meet / Teams name.
export const MEET_PLATFORM = 'PASA Meet';

// The website. "Meet now" on Android opens the call here, in the phone's browser.
export const SITE_URL = 'https://pasaph.vercel.app';

export const CANCEL_CUTOFF_MIN = 30; // a paid session can be cancelled (by request) until 30 minutes before it starts
export const SESSION_CANCEL_ANSWER_MIN = 30; // the tutor has 30 minutes to answer, or it's cancelled automatically
export const ORDER_CANCEL_ANSWER_MIN = 60; // the seller has 1 hour to answer, or it's cancelled automatically
export const DELIVERY_NOTE = 'Delivery is by internal arrangement. Agree on how and where with the seller in chat.';

// Landing page links. Fill these in once the group creates them (business email, Facebook page, APK link).
export const CONTACT_EMAIL = 'pasa.phservices@gmail.com';
export const FACEBOOK_PAGE_NAME = 'PASA: Peer Academic Services and Assets';
export const INSTAGRAM_URL = 'https://www.instagram.com/pasaofficial.2026/';
export const FACEBOOK_URL = 'https://www.facebook.com/profile.php?id=61594780997769';

// Banks and e-wallets that accept QR Ph, for withdrawals.
export const BANKS = [
  'BDO Unibank', 'BPI', 'Metrobank', 'UnionBank', 'Landbank', 'PNB', 'Security Bank', 'RCBC', 'China Bank', 'EastWest Bank',
  'GoTyme Bank', 'Maribank', 'ShopeePay', 'GrabPay',
];
// EAS deletes build files two weeks after the build, so rebuild and update this link before then (this one: 16 Dec 2026).
export const ANDROID_APK_URL = 'https://expo.dev/artifacts/eas/Y2rNHwB68RtJCUEvAuhdLePOYZJ1lzz6kcsQ3vWoyQs.apk';
// Store badges on the landing page. PASA isn't listed yet: the Google Play badge downloads ANDROID_APK_URL while it's set,
// and the App Store badge opens the App Store itself.
// Swap in the app's own store pages once it's published.
export const PLAY_STORE_URL = 'https://play.google.com/store/apps';
export const APP_STORE_URL = 'https://www.apple.com/app-store/';
