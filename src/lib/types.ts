export type Profile = {
  id: string;
  first_name: string;
  last_name: string;
  school: string;
  program: string;
  year_level: number;
  bio: string;
  avatar_url: string | null;
  is_tutor: boolean;
  tutor_subjects: string[];
  tutor_rate: number;
  tutor_about: string;
  plus_until: string | null;
  created_at: string;
  verification_status: 'unverified' | 'pending' | 'verified' | 'rejected';
  id_doc_path: string | null;
  cor_doc_path: string | null;
  cv_doc_path: string | null;
  tutor_status: 'none' | 'pending' | 'approved' | 'rejected';
  tutor_modes: TutorMode[];
  rejection_note: string;
  plus_trial_used: boolean;
  plus_boosts_left: number;
  last_seen_at: string | null;
  /** Set by an admin after a 4th warning: no new listings or tutoring until then. */
  restricted_until: string | null;
};

// Tutoring is online only. 'in_person' remains only so older bookings still display.
export type TutorMode = 'in_person' | 'online';
export type Presence = 'online' | 'offline' | 'on_session';

export type PostType = 'need_tutor' | 'offer_tutoring' | 'general';

export type Post = {
  id: string;
  author_id: string;
  type: PostType;
  subject: string;
  body: string;
  budget: number | null;
  boosted_until: string | null;
  created_at: string;
  author?: Profile;
  comments?: { count: number }[];
};

export type Comment = {
  id: string;
  post_id: string | null;
  listing_id: string | null;
  author_id: string;
  body: string;
  created_at: string;
  author?: Profile;
};

export type ListingStatus = 'pending_review' | 'available' | 'reserved' | 'on_loan' | 'sold' | 'rejected';

export type Listing = {
  id: string;
  seller_id: string;
  category: string;
  mode: 'sale' | 'rent'; // 'rent' only on older listings; new ones are always 'sale'
  title: string;
  book_author: string;
  description: string;
  condition: string;
  price: number;
  deposit: number;
  photo_url: string | null;
  meetup_spot: string;
  status: ListingStatus;
  boosted_until: string | null;
  review_note: string;
  created_at: string;
  seller?: Profile;
};

export type BookingStatus = 'requested' | 'accepted' | 'paid' | 'completed' | 'declined' | 'cancelled';

export type Booking = {
  id: string;
  student_id: string;
  tutor_id: string;
  subject: string;
  starts_at: string;
  duration_min: number;
  location: string;
  mode: TutorMode;
  platform: string;
  meeting_link: string;
  notes: string;
  amount: number;
  fee: number;
  status: BookingStatus;
  /** "Confirm session complete" (tutor) and "Session done" (student). With both, the session completes. */
  delivered_at: string | null;
  received_at: string | null;
  /** The student asked to cancel a paid session; the tutor accepts or declines (cancelled automatically after 30 min). */
  cancel_requested_at: string | null;
  /** Private code for the built-in "Meet now" call. */
  meeting_code: string;
  /** true on older records (the fee was added on top of the price); false when the fee is taken from the tutor's pay. */
  fee_on_top: boolean;
  created_at: string;
  student?: Profile;
  tutor?: Profile;
};

export type Order = {
  id: string;
  listing_id: string;
  buyer_id: string;
  seller_id: string;
  kind: 'buy' | 'rent'; // 'rent' only on older orders
  weeks: number;
  amount: number;
  deposit: number;
  fee: number;
  status: 'paid' | 'completed' | 'returned' | 'cancelled' | 'declined';
  due_at: string | null;
  /** When the seller accepted the order. Before that the buyer can cancel; after it they can only request it. */
  accepted_at: string | null;
  /** "Delivery confirmed" (seller) and "I received it" (buyer). With both, the order completes. */
  delivered_at: string | null;
  received_at: string | null;
  /** The buyer asked to cancel; the seller accepts or declines (cancelled automatically after 1 hour). */
  cancel_requested_at: string | null;
  /** true on older records (the fee was added on top of the price); false when the fee is taken from the seller's pay. */
  fee_on_top: boolean;
  created_at: string;
  listing?: Listing;
  buyer?: Profile;
  seller?: Profile;
};

export type Conversation = {
  id: string;
  user_a: string;
  user_b: string;
  last_message: string;
  last_message_at: string;
};

export type Message = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  attachment_path: string | null;
  attachment_type: 'image' | 'video' | null;
  created_at: string;
  /** Set when the other person's app received it, and when they opened the chat. */
  delivered_at: string | null;
  seen_at: string | null;
};

export type Payout = {
  id: string;
  user_id: string;
  amount: number;
  method: 'gcash' | 'maya' | 'qrph' | 'online_banking'; // online_banking: older withdrawals only
  /** Which bank or e-wallet, for QR Ph (and older Online Banking) withdrawals. */
  bank?: string | null;
  account_name: string;
  account_number: string;
  status: 'requested' | 'paid' | 'rejected';
  created_at: string;
  user?: Profile;
};

export type Warning = {
  id: string;
  user_id: string;
  reason: string;
  report_id: string | null;
  issued_by: string | null;
  created_at: string;
};

export type Notification = {
  id: string;
  user_id: string;
  title: string;
  body: string;
  link: string | null;
  read: boolean;
  created_at: string;
};

export type Rating = { user_id: string; role: string; avg_stars: number; review_count: number };

export type Review = {
  id: string;
  reviewer_id: string;
  reviewee_id: string;
  role: string;
  stars: number;
  comment: string;
  created_at: string;
  reviewer?: Profile;
};
