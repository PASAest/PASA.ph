-- PASA database schema
-- Run this whole file once in Supabase → SQL Editor → New query → Run.
-- Safe to re-run: tables are kept, functions/triggers/policies are recreated.

-- ─────────────────────────────────────────────────────────────
-- Profiles (one per auth user, created automatically on sign-up)
-- ─────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  first_name text not null default '',
  last_name text not null default '',
  school text not null default '',
  program text not null default '',
  year_level int not null default 1,
  bio text not null default '',
  avatar_url text,
  is_tutor boolean not null default false,
  tutor_subjects text[] not null default '{}',
  tutor_rate int not null default 0,          -- PHP per hour
  tutor_about text not null default '',
  plus_until timestamptz,                     -- PASA Plus subscription
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, first_name, last_name, school, program, year_level)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'first_name', ''),
    coalesce(new.raw_user_meta_data->>'last_name', ''),
    coalesce(new.raw_user_meta_data->>'school', ''),
    coalesce(new.raw_user_meta_data->>'program', ''),
    coalesce((new.raw_user_meta_data->>'year_level')::int, 1)
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ─────────────────────────────────────────────────────────────
-- Home feed
-- ─────────────────────────────────────────────────────────────
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles on delete cascade,
  type text not null check (type in ('need_tutor', 'offer_tutoring', 'general')),
  subject text not null default '',
  body text not null,
  budget int,                                 -- PHP per hour, optional
  boosted_until timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts on delete cascade,
  listing_id uuid,                            -- FK added below
  author_id uuid not null references public.profiles on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────
-- Assets (books and calculators only)
-- ─────────────────────────────────────────────────────────────
create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles on delete cascade,
  category text not null check (category in ('book', 'calculator')),
  mode text not null check (mode in ('sale', 'rent')),
  title text not null,
  book_author text not null default '',
  description text not null default '',
  condition text not null default 'Good',
  price int not null,                         -- sale price, or rent per week
  deposit int not null default 0,             -- rent only
  photo_url text,
  meetup_spot text not null default '',
  status text not null default 'available'
    check (status in ('available', 'reserved', 'on_loan', 'sold')),
  boosted_until timestamptz,
  created_at timestamptz not null default now()
);

alter table public.comments drop constraint if exists comments_listing_id_fkey;
alter table public.comments add constraint comments_listing_id_fkey
  foreign key (listing_id) references public.listings on delete cascade;

create table if not exists public.favorites (
  user_id uuid not null references public.profiles on delete cascade,
  listing_id uuid not null references public.listings on delete cascade,
  primary key (user_id, listing_id)
);

-- ─────────────────────────────────────────────────────────────
-- Transactions: tutoring bookings and item orders
-- ─────────────────────────────────────────────────────────────
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles on delete cascade,
  tutor_id uuid not null references public.profiles on delete cascade,
  subject text not null,
  starts_at timestamptz not null,
  duration_min int not null default 60,
  location text not null,
  notes text not null default '',
  amount int not null,                        -- tutor's price
  fee int not null,                           -- PASA service fee
  status text not null default 'requested'
    check (status in ('requested', 'accepted', 'paid', 'completed', 'declined', 'cancelled')),
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings on delete cascade,
  buyer_id uuid not null references public.profiles on delete cascade,
  seller_id uuid not null references public.profiles on delete cascade,
  kind text not null check (kind in ('buy', 'rent')),
  weeks int not null default 0,
  amount int not null,
  deposit int not null default 0,
  fee int not null,
  status text not null default 'paid'
    check (status in ('paid', 'completed', 'returned', 'cancelled')),
  due_at timestamptz,                         -- rent return date
  created_at timestamptz not null default now()
);

-- Dummy payments: nothing real is charged. Shows the escrow and commission flow.
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  payer_id uuid not null references public.profiles on delete cascade,
  payee_id uuid references public.profiles on delete cascade,  -- null = paid to PASA (boost, Plus)
  ref_type text not null check (ref_type in ('booking', 'order', 'boost', 'plus')),
  ref_id uuid,
  method text not null check (method in ('gcash', 'maya', 'cash')),
  amount int not null,
  fee int not null default 0,
  reference_no text not null,
  status text not null default 'held' check (status in ('held', 'released', 'refunded', 'paid')),
  created_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────
-- Messaging
-- ─────────────────────────────────────────────────────────────
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references public.profiles on delete cascade,
  user_b uuid not null references public.profiles on delete cascade,
  last_message text not null default '',
  last_message_at timestamptz not null default now(),
  check (user_a < user_b),
  unique (user_a, user_b)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations on delete cascade,
  sender_id uuid not null references public.profiles on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────
-- Social, trust and safety
-- ─────────────────────────────────────────────────────────────
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  reviewer_id uuid not null references public.profiles on delete cascade,
  reviewee_id uuid not null references public.profiles on delete cascade,
  role text not null check (role in ('tutor', 'seller', 'student', 'buyer')),
  ref_type text not null check (ref_type in ('booking', 'order')),
  ref_id uuid not null,
  stars int not null check (stars between 1 and 5),
  comment text not null default '',
  created_at timestamptz not null default now(),
  unique (reviewer_id, ref_type, ref_id)
);

create table if not exists public.connections (
  follower_id uuid not null references public.profiles on delete cascade,
  following_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id)
);

create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles on delete cascade,
  blocked_id uuid not null references public.profiles on delete cascade,
  primary key (blocker_id, blocked_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles on delete cascade,
  target_type text not null check (target_type in ('user', 'post', 'listing', 'message')),
  target_id uuid not null,
  reason text not null,
  details text not null default '',
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  title text not null,
  body text not null default '',
  link text,                                  -- in-app route, e.g. /chat/<id>
  read boolean not null default false,
  created_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────
-- v2 amendments (group meeting): verification, online tutoring, more asset
-- categories, wallet, PASA Plus plans, chat attachments, status, admin settings
-- ─────────────────────────────────────────────────────────────
-- Student verification (ID + COR) and tutor approval (ID + COR + CV), reviewed by admins.
-- Document paths point into the private "documents" storage bucket.
alter table public.profiles add column if not exists verification_status text not null default 'unverified';
alter table public.profiles add column if not exists id_doc_path text;
alter table public.profiles add column if not exists cor_doc_path text;
alter table public.profiles add column if not exists cv_doc_path text;
alter table public.profiles add column if not exists tutor_status text not null default 'none';
alter table public.profiles add column if not exists tutor_modes text[] not null default '{online}';
alter table public.profiles alter column tutor_modes set default '{online}';
alter table public.profiles add column if not exists rejection_note text not null default '';
alter table public.profiles add column if not exists plus_trial_used boolean not null default false;
alter table public.profiles add column if not exists plus_boosts_left int not null default 0;
alter table public.profiles add column if not exists last_seen_at timestamptz;
alter table public.profiles drop constraint if exists profiles_verification_status_check;
alter table public.profiles add constraint profiles_verification_status_check
  check (verification_status in ('unverified', 'pending', 'verified', 'rejected'));
alter table public.profiles drop constraint if exists profiles_tutor_status_check;
alter table public.profiles add constraint profiles_tutor_status_check
  check (tutor_status in ('none', 'pending', 'approved', 'rejected'));
-- Accounts that already tutor keep their tutor status.
update public.profiles set tutor_status = 'approved' where is_tutor and tutor_status = 'none';

-- Tutoring is online only (Zoom / Google Meet / MS Teams). 'in_person' stays valid for older bookings.
alter table public.bookings add column if not exists mode text not null default 'online';
alter table public.bookings alter column mode set default 'online';
update public.profiles set tutor_modes = '{online}' where tutor_modes <> '{online}';
alter table public.bookings add column if not exists platform text not null default '';
alter table public.bookings add column if not exists meeting_link text not null default '';
alter table public.bookings alter column location set default '';
alter table public.bookings drop constraint if exists bookings_mode_check;
alter table public.bookings add constraint bookings_mode_check check (mode in ('in_person', 'online'));

-- More academic item categories; photo listings wait for admin approval.
alter table public.listings drop constraint if exists listings_category_check;
alter table public.listings add constraint listings_category_check
  check (category in ('book', 'calculator', 'school_supplies', 'lab_equipment', 'drafting_tools', 'uniform', 'gadget'));
alter table public.listings drop constraint if exists listings_status_check;
alter table public.listings add constraint listings_status_check
  check (status in ('pending_review', 'available', 'reserved', 'on_loan', 'sold', 'rejected'));
alter table public.listings add column if not exists review_note text not null default '';

-- What the tutor or seller actually earns from a payment (amount minus fee and deposit).
alter table public.payments add column if not exists payee_amount int;

-- Photo and video attachments in chat (stored in the private "chat" bucket).
alter table public.messages add column if not exists attachment_path text;
alter table public.messages add column if not exists attachment_type text;
alter table public.messages alter column body set default '';

-- Tutor/seller wallet withdrawals (demo: admins mark them as paid).
create table if not exists public.payouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  amount int not null check (amount > 0),
  method text not null check (method in ('gcash', 'maya')),
  account_name text not null,
  account_number text not null,
  status text not null default 'requested' check (status in ('requested', 'paid', 'rejected')),
  created_at timestamptz not null default now()
);

-- One row of settings the admin can change from the panel.
create table if not exists public.app_settings (
  id int primary key default 1 check (id = 1),
  commission_rate numeric not null default 10,     -- % added on top of the tutor's/seller's price
  plus_discount numeric not null default 5,        -- percentage points off the fee for PASA Plus
  min_tutor_rate int not null default 150,         -- PHP per hour
  boost_price int not null default 20,
  boost_days int not null default 3,
  plus_boosts int not null default 10,             -- boosts included per Plus period
  plus_price_1m int not null default 49,
  plus_price_3m int not null default 129,
  plus_price_6m int not null default 239,
  plus_price_12m int not null default 449,
  updated_at timestamptz not null default now()
);
insert into public.app_settings (id) values (1) on conflict do nothing;

-- Connections are requests the other student accepts (like LinkedIn). follower_id sent the request,
-- following_id received it. Connections made before this change stay accepted.
alter table public.connections add column if not exists status text not null default 'accepted';
alter table public.connections alter column status set default 'pending';
alter table public.connections drop constraint if exists connections_status_check;
alter table public.connections add constraint connections_status_check check (status in ('pending', 'accepted'));

-- ─────────────────────────────────────────────────────────────
-- Admins and bans (managed from the /admin web panel)
-- ─────────────────────────────────────────────────────────────
-- Add an admin from the SQL Editor:
--   insert into public.admins (user_id) select id from auth.users where email = 'admin@pasa.test';
create table if not exists public.admins (
  user_id uuid primary key references auth.users on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.bans (
  user_id uuid primary key references public.profiles on delete cascade,
  reason text not null default '',
  banned_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid());
$$;

create or replace function public.is_banned()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from bans where user_id = auth.uid());
$$;

-- Users list for the admin panel, including email and last sign-in from auth.users.
drop function if exists public.admin_list_users();
create or replace function public.admin_list_users()
returns table (
  id uuid, email text, first_name text, last_name text, program text, year_level int,
  is_tutor boolean, plus_until timestamptz, created_at timestamptz, last_sign_in_at timestamptz,
  banned boolean, ban_reason text, is_admin boolean, school text, verification_status text, tutor_status text,
  warnings int, restricted_until timestamptz
) language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'admins only'; end if;
  return query
    select p.id, u.email::text, p.first_name, p.last_name, p.program, p.year_level,
           p.is_tutor, p.plus_until, p.created_at, u.last_sign_in_at,
           b.user_id is not null, coalesce(b.reason, ''), a.user_id is not null,
           p.school, p.verification_status, p.tutor_status,
           (select count(*)::int from warnings w where w.user_id = p.id), p.restricted_until
    from profiles p
    join auth.users u on u.id = p.id
    left join bans b on b.user_id = p.id
    left join admins a on a.user_id = p.id
    order by p.created_at desc;
end $$;

-- Online / offline / on session for a list of users (green dot in chat and profiles).
create or replace function public.user_statuses(ids uuid[])
returns table (id uuid, status text) language sql stable security definer set search_path = public as $$
  select p.id,
    case
      when exists (
        select 1 from bookings b
        where b.status = 'paid' and p.id in (b.student_id, b.tutor_id)
          and now() between b.starts_at and b.starts_at + make_interval(mins => b.duration_min)
      ) then 'on_session'
      when p.last_seen_at > now() - interval '2 minutes' then 'online'
      else 'offline'
    end
  from profiles p where p.id = any(ids);
$$;

-- Students can't approve themselves: only admins change verification, tutor approval or ban-related fields.
create or replace function public.guard_profile()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- auth.uid() is null in the SQL Editor and seed scripts run by the project owner.
  if auth.uid() is null or is_admin() then return new; end if;
  if new.verification_status is distinct from old.verification_status
     and not (new.verification_status = 'pending' and old.verification_status in ('unverified', 'rejected')) then
    raise exception 'Only admins can change verification status';
  end if;
  if new.tutor_status is distinct from old.tutor_status
     and not (new.tutor_status = 'pending' or (new.tutor_status = 'none' and old.tutor_status <> 'none')) then
    raise exception 'Only admins can approve tutors';
  end if;
  if new.restricted_until is distinct from old.restricted_until then
    raise exception 'Only admins can change account restrictions';
  end if;
  -- Tutor rates can't go below the minimum the admin set (checked when applying or changing the rate).
  if new.tutor_status in ('pending', 'approved')
     and (new.tutor_rate is distinct from old.tutor_rate or new.tutor_status is distinct from old.tutor_status)
     and new.tutor_rate < (select min_tutor_rate from app_settings where id = 1) then
    raise exception 'The minimum tutor rate is ₱% per hour', (select min_tutor_rate from app_settings where id = 1);
  end if;
  -- is_tutor follows tutor_status: you're listed as a tutor only once approved.
  if new.is_tutor and new.tutor_status <> 'approved' then new.is_tutor := false; end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile();

-- A budget or rate on a tutoring post can't be below the minimum tutor rate (blank is fine).
create or replace function public.guard_post_rate()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  min_rate int := (select min_tutor_rate from app_settings where id = 1);
begin
  if new.type <> 'general' and new.budget is not null and new.budget < min_rate then
    raise exception 'The minimum rate is ₱% per hour', min_rate;
  end if;
  if new.type = 'offer_tutoring' and (tg_op = 'INSERT' or old.type <> 'offer_tutoring') and restricted(new.author_id) then
    raise exception 'Your account is restricted for now, so you can''t offer tutoring';
  end if;
  return new;
end $$;
drop trigger if exists posts_rate_guard on public.posts;
create trigger posts_rate_guard before insert or update of budget, type on public.posts
  for each row execute function public.guard_post_rate();

-- Every new listing waits for an admin to check it (no answer keys, quizzes, uniforms or gadgets). Changing the
-- photo, title or description sends it back for review. Items can't be priced below the minimum the admin set.
create or replace function public.guard_listing()
returns trigger language plpgsql security definer set search_path = public as $$
declare min_price int := (select min_asset_price from app_settings where id = 1);
begin
  -- auth.uid() is null in the SQL Editor and seed scripts run by the project owner.
  if auth.uid() is null or is_admin() then return new; end if;
  if new.category in ('uniform', 'gadget') and (tg_op = 'INSERT' or new.category <> old.category) then
    raise exception 'Uniforms and gadgets can''t be sold on PASA';
  end if;
  if new.price < min_price and (tg_op = 'INSERT' or new.price <> old.price) then
    raise exception 'The minimum price is ₱%', min_price;
  end if;
  if tg_op = 'INSERT' then
    if restricted(new.seller_id) then raise exception 'Your account is restricted for now, so you can''t list items'; end if;
    new.status := 'pending_review';
  elsif old.status in ('available', 'rejected', 'pending_review')
        and (new.photo_url is distinct from old.photo_url or new.title <> old.title or new.description <> old.description) then
    new.status := 'pending_review';
  elsif new.status is distinct from old.status and new.status = 'available' and old.status in ('pending_review', 'rejected') then
    raise exception 'Only admins can approve listings';
  end if;
  return new;
end $$;
drop trigger if exists listings_guard on public.listings;
create trigger listings_guard before insert or update on public.listings
  for each row execute function public.guard_listing();

-- ─────────────────────────────────────────────────────────────
-- Rentals were removed: items are sold only. Older rental rows stay as they are, but nothing new can be a rental.
-- ─────────────────────────────────────────────────────────────
create or replace function public.guard_no_rentals()
returns trigger language plpgsql as $$
begin
  if tg_table_name = 'listings' then
    if new.mode = 'rent' and (tg_op = 'INSERT' or old.mode <> 'rent') then raise exception 'Items can only be sold'; end if;
  elsif tg_op = 'INSERT' and new.kind = 'rent' then
    raise exception 'Items can only be bought';
  end if;
  return new;
end $$;
drop trigger if exists listings_no_rent on public.listings;
create trigger listings_no_rent before insert or update of mode on public.listings
  for each row execute function public.guard_no_rentals();
drop trigger if exists orders_no_rent on public.orders;
create trigger orders_no_rent before insert on public.orders
  for each row execute function public.guard_no_rentals();

-- Remove the rental listings nobody has rented (demo data).
delete from public.listings l
where l.mode = 'rent' and not exists (select 1 from public.orders o where o.listing_id = l.id);

-- The commission is now taken out of the tutor's or seller's pay instead of being added on top of the price.
-- Records made before this change keep the old behaviour (fee_on_top = true); new ones are saved with false.
--   fee_on_top = true   buyer pays amount + fee, the seller receives amount
--   fee_on_top = false  buyer pays amount, the seller receives amount - fee
alter table public.orders add column if not exists fee_on_top boolean not null default true;
alter table public.bookings add column if not exists fee_on_top boolean not null default true;

-- Withdrawals to a bank also record which bank. (The allowed payment and withdrawal methods are set once, further
-- down, so a re-run never checks today's QR Ph records against an older list.)
alter table public.payouts add column if not exists bank text;

-- The seller confirms they handed the item over ("Delivery confirmed"). After that the buyer can't cancel any more:
-- they confirm they received it, or report a problem to the PASA team.
alter table public.orders add column if not exists delivered_at timestamptz;
-- Same for tutoring: the tutor confirms the session took place ("Session completed"). The student can't cancel after that.
alter table public.bookings add column if not exists delivered_at timestamptz;

-- Two-way confirmation (November 2026). An order or session is completed only when both sides confirm:
--   orders:   the seller accepts the order, then "Delivery confirmed" (seller, delivered_at) + "I received it" (buyer, received_at)
--   bookings: "Confirm session complete" (tutor, delivered_at) + "Session done" (student, received_at)
-- After the seller or tutor accepts, the buyer or student can only request a cancellation (cancel_requested_at).
-- The other side accepts or declines it; with no answer it's cancelled automatically (1 hour for orders,
-- 30 minutes for sessions).
alter table public.orders add column if not exists accepted_at timestamptz;
alter table public.orders add column if not exists received_at timestamptz;
alter table public.orders add column if not exists cancel_requested_at timestamptz;
alter table public.bookings add column if not exists received_at timestamptz;
alter table public.bookings add column if not exists cancel_requested_at timestamptz;
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check check (status in ('paid', 'completed', 'returned', 'cancelled', 'declined'));
-- Orders placed before this change were already going ahead, so they count as accepted.
update public.orders set accepted_at = created_at where status = 'paid' and accepted_at is null and created_at < '2026-11-28';

-- Sessions happen inside PASA ("Meet now"): each booking gets a private meeting code instead of a Zoom/Meet/Teams link.
alter table public.bookings add column if not exists meeting_code text not null default replace(gen_random_uuid()::text, '-', '');

-- QR Ph replaces Online Banking for new payments and withdrawals (older Online Banking records stay valid).
alter table public.payments drop constraint if exists payments_method_check;
alter table public.payments add constraint payments_method_check check (method in ('gcash', 'maya', 'qrph', 'online_banking', 'cash'));
alter table public.payouts drop constraint if exists payouts_method_check;
alter table public.payouts add constraint payouts_method_check check (method in ('gcash', 'maya', 'qrph', 'online_banking'));

-- Separate commissions for tutoring and items, PASA Plus as a percentage off, and a minimum item price.
alter table public.app_settings add column if not exists tutor_commission numeric not null default 10;
alter table public.app_settings add column if not exists seller_commission numeric not null default 5;
alter table public.app_settings add column if not exists plus_discount_pct numeric not null default 50;  -- % off the commission
alter table public.app_settings add column if not exists min_asset_price int not null default 75;

-- Admin warnings: up to 3 warnings; the 4th (and any after it) restricts the account for a week from listing
-- items and offering tutoring.
alter table public.profiles add column if not exists restricted_until timestamptz;
create table if not exists public.warnings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  reason text not null default '',
  report_id uuid references public.reports on delete set null,
  issued_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);

-- "Not interested": posts a student hid from their feed.
create table if not exists public.hidden_posts (
  user_id uuid not null references public.profiles on delete cascade,
  post_id uuid not null references public.posts on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

-- Uniforms and academic gadgets are no longer sold on PASA. Remove the ones nobody ordered; hide the rest.
delete from public.listings l
where l.category in ('uniform', 'gadget') and not exists (select 1 from public.orders o where o.listing_id = l.id);
update public.listings set status = 'rejected', review_note = 'Uniforms and gadgets are no longer sold on PASA.'
where category in ('uniform', 'gadget') and status in ('available', 'pending_review');

create or replace function public.restricted(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select restricted_until > now() from profiles where id = uid), false);
$$;

-- ─────────────────────────────────────────────────────────────
-- Orders, bookings and payments follow fixed steps, so nobody can cancel or change a deal after it's done.
-- Orders (the buyer pays at checkout; the money is held):
--   seller accepts (accepted_at) or declines (status declined, refunded)
--   before the seller accepts, the buyer can cancel; after it, the buyer can only request a cancellation
--   the seller can cancel until the handover is confirmed (that also answers a cancellation request)
--   handover: "Delivery confirmed" (seller) + "I received it" (buyer); with both, the order completes and pays out
--   completed / cancelled / declined orders can't change again, and their money fields can never be edited.
-- Admins, the SQL Editor and PASA's own jobs (pasa.system) are not limited by these.
-- ─────────────────────────────────────────────────────────────
create or replace function public.guard_order()
returns trigger language plpgsql as $$
declare me uuid := auth.uid();
begin
  if me is not null and not is_admin() and coalesce(current_setting('pasa.system', true), '') <> 'on' then
    if new.buyer_id <> old.buyer_id or new.seller_id <> old.seller_id or new.listing_id <> old.listing_id or new.kind <> old.kind
       or new.amount <> old.amount or new.fee <> old.fee or new.deposit <> old.deposit or new.weeks <> old.weeks
       or new.fee_on_top <> old.fee_on_top then
      raise exception 'An order can''t be edited after it''s placed';
    end if;
    if old.status <> 'paid' and (new.status is distinct from old.status or new.accepted_at is distinct from old.accepted_at
       or new.delivered_at is distinct from old.delivered_at or new.received_at is distinct from old.received_at
       or new.cancel_requested_at is distinct from old.cancel_requested_at) then
      raise exception 'This order is already %, so it can''t be changed', old.status;
    end if;
    -- "Accept order": the seller, once.
    if new.accepted_at is distinct from old.accepted_at then
      if old.accepted_at is not null then raise exception 'This order was already accepted'; end if;
      if me <> old.seller_id then raise exception 'Only the seller can accept the order'; end if;
      new.accepted_at := now();
    end if;
    -- "Request cancellation": the buyer, after the seller accepted and before the handover. Either side can clear it
    -- (the buyer withdraws it, or the seller declines it).
    if new.cancel_requested_at is distinct from old.cancel_requested_at and new.cancel_requested_at is not null then
      if old.cancel_requested_at is not null then raise exception 'A cancellation was already requested'; end if;
      if me <> old.buyer_id then raise exception 'Only the buyer can request a cancellation'; end if;
      if old.accepted_at is null then raise exception 'The seller hasn''t accepted yet, so you can cancel the order directly'; end if;
      if old.delivered_at is not null or old.received_at is not null then
        raise exception 'The handover was already confirmed, so the order can''t be cancelled. Report a problem instead.';
      end if;
      new.cancel_requested_at := now();
    end if;
    -- "Delivery confirmed": the seller, once, after accepting.
    if new.delivered_at is distinct from old.delivered_at then
      if old.delivered_at is not null then raise exception 'Delivery was already confirmed'; end if;
      if me <> old.seller_id then raise exception 'Only the seller can confirm the delivery'; end if;
      if coalesce(new.accepted_at, old.accepted_at) is null then raise exception 'Accept the order first'; end if;
      if new.cancel_requested_at is not null then raise exception 'Answer the buyer''s cancellation request first'; end if;
      new.delivered_at := now();
    end if;
    -- "I received it": the buyer, once, after the seller accepted. It withdraws any cancellation request.
    if new.received_at is distinct from old.received_at then
      if old.received_at is not null then raise exception 'You already confirmed you received it'; end if;
      if me <> old.buyer_id then raise exception 'Only the buyer can confirm they received the item'; end if;
      if old.accepted_at is null then raise exception 'The seller hasn''t accepted the order yet'; end if;
      new.received_at := now();
      new.cancel_requested_at := null;
    end if;
    if new.status is distinct from old.status then
      if new.status = 'declined' then
        if me <> old.seller_id then raise exception 'Only the seller can decline the order'; end if;
        if old.accepted_at is not null then raise exception 'You already accepted this order. Cancel it instead.'; end if;
      elsif new.status = 'cancelled' then
        if old.delivered_at is not null or old.received_at is not null then
          raise exception 'The handover was already confirmed, so the order can''t be cancelled. Report a problem instead.';
        end if;
        if me = old.buyer_id and old.accepted_at is not null then
          raise exception 'The seller already accepted. Request a cancellation instead.';
        end if;
      elsif new.status = 'completed' then
        raise exception 'The order completes once the buyer and the seller both confirm the handover';
      else
        raise exception 'This order can''t be changed that way';
      end if;
    end if;
  end if;
  -- Both sides confirmed the handover: the order is done and the payment is released (see on_order).
  if new.status = 'paid' and new.delivered_at is not null and new.received_at is not null then
    new.status := 'completed';
    new.cancel_requested_at := null;
  end if;
  return new;
end $$;
drop trigger if exists orders_guard on public.orders;
create trigger orders_guard before update on public.orders
  for each row execute function public.guard_order();

-- Tutoring bookings follow fixed steps too:
--   the tutor accepts or declines a request; the student pays an accepted one
--   the student can cancel until they pay; after that they can only request a cancellation, until 30 minutes before
--   the start. The tutor accepts it (cancels) or declines it; with no answer in 30 minutes it's cancelled.
--   the tutor can cancel until the session is confirmed
--   after the start: "Confirm session complete" (tutor) + "Session done" (student); with both, it completes and pays out
--   finished, cancelled or declined bookings can't change. A restricted tutor can't accept new requests.
create or replace function public.guard_booking()
returns trigger language plpgsql as $$
declare me uuid := auth.uid();
begin
  if me is not null and not is_admin() and coalesce(current_setting('pasa.system', true), '') <> 'on' then
    if old.status in ('completed', 'cancelled', 'declined') and (new.status is distinct from old.status
       or new.delivered_at is distinct from old.delivered_at or new.received_at is distinct from old.received_at
       or new.cancel_requested_at is distinct from old.cancel_requested_at) then
      raise exception 'This booking is already %, so it can''t be changed', old.status;
    end if;
    -- "Confirm session complete": the tutor, once, after the start time.
    if new.delivered_at is distinct from old.delivered_at then
      if old.delivered_at is not null then raise exception 'The session was already confirmed'; end if;
      if me <> old.tutor_id then raise exception 'Only the tutor can confirm the session took place'; end if;
      if old.status <> 'paid' or new.status <> old.status then raise exception 'This booking is %, so it can''t be changed', old.status; end if;
      if now() < old.starts_at then raise exception 'The session hasn''t started yet'; end if;
      new.delivered_at := now();
      new.cancel_requested_at := null;
    end if;
    -- "Session done": the student, once, after the start time.
    if new.received_at is distinct from old.received_at then
      if old.received_at is not null then raise exception 'You already marked the session as done'; end if;
      if me <> old.student_id then raise exception 'Only the student can mark the session as done'; end if;
      if old.status <> 'paid' or new.status <> old.status then raise exception 'This booking is %, so it can''t be changed', old.status; end if;
      if now() < old.starts_at then raise exception 'The session hasn''t started yet'; end if;
      new.received_at := now();
      new.cancel_requested_at := null;
    end if;
    -- "Request cancellation": the student, on a paid session, until 30 minutes before it starts.
    if new.cancel_requested_at is distinct from old.cancel_requested_at and new.cancel_requested_at is not null then
      if old.cancel_requested_at is not null then raise exception 'A cancellation was already requested'; end if;
      if me <> old.student_id then raise exception 'Only the student can request a cancellation'; end if;
      if old.status <> 'paid' then raise exception 'You can cancel this booking directly'; end if;
      if old.delivered_at is not null or old.received_at is not null then raise exception 'The session was already confirmed'; end if;
      if now() > old.starts_at - interval '30 minutes' then
        raise exception 'Cancellations close 30 minutes before the session starts';
      end if;
      new.cancel_requested_at := now();
    end if;
    if new.status is distinct from old.status then
      if new.status in ('accepted', 'declined') then
        if me <> old.tutor_id or old.status <> 'requested' then raise exception 'Only the tutor can accept or decline a request'; end if;
        if new.status = 'accepted' and restricted(me) then
          raise exception 'Your account is restricted for now, so you can''t take new sessions';
        end if;
      elsif new.status = 'paid' then
        if me <> old.student_id or old.status <> 'accepted' then raise exception 'Only the student can pay for an accepted session'; end if;
      elsif new.status = 'completed' then
        raise exception 'The session completes once the student and the tutor both confirm it';
      elsif new.status = 'cancelled' then
        if old.status = 'paid' then
          if old.delivered_at is not null or old.received_at is not null then
            raise exception 'The session was already confirmed, so it can''t be cancelled. Report a problem instead.';
          end if;
          if me = old.student_id then
            raise exception 'This session is paid. Request a cancellation instead, and the tutor will answer.';
          end if;
        end if;
      else
        raise exception 'This booking can''t be changed that way';
      end if;
    end if;
  end if;
  -- Both sides confirmed: the session is done and the payment is released (see on_booking).
  if new.status = 'paid' and new.delivered_at is not null and new.received_at is not null then
    new.status := 'completed';
    new.cancel_requested_at := null;
  end if;
  return new;
end $$;
drop trigger if exists bookings_guard on public.bookings;
create trigger bookings_guard before update on public.bookings
  for each row execute function public.guard_booking();

-- Payments: only held money can move. It's released once its order or session is completed (both sides confirmed,
-- whoever confirmed last), and refunded only when it's cancelled or declined.
create or replace function public.guard_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare ref_status text;
begin
  if auth.uid() is null or is_admin() or coalesce(current_setting('pasa.system', true), '') = 'on' then return new; end if;
  if new.payer_id <> old.payer_id or new.payee_id is distinct from old.payee_id or new.ref_type <> old.ref_type
     or new.ref_id is distinct from old.ref_id or new.method <> old.method or new.amount <> old.amount
     or new.fee <> old.fee or new.payee_amount is distinct from old.payee_amount or new.reference_no <> old.reference_no then
    raise exception 'A payment can''t be edited';
  end if;
  if new.status is distinct from old.status then
    if old.status <> 'held' then raise exception 'This payment is already %, so it can''t be changed', old.status; end if;
    -- Held money only moves after its order or booking did (and those have their own rules above).
    select case old.ref_type
             when 'order' then (select status from orders where id = old.ref_id)
             when 'booking' then (select status from bookings where id = old.ref_id)
           end into ref_status;
    if new.status = 'released' then
      if ref_status is distinct from 'completed' then raise exception 'The payment is released once the item is received or the session is done'; end if;
    elsif new.status = 'refunded' then
      if ref_status is null or ref_status not in ('cancelled', 'declined') then
        raise exception 'A payment is only refunded when its order or booking is cancelled';
      end if;
    else
      raise exception 'A payment can only be released or refunded';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists payments_guard on public.payments;
create trigger payments_guard before update on public.payments
  for each row execute function public.guard_payment();

-- Notify the student/tutor when an admin reviews them, and sellers when a listing is reviewed.
create or replace function public.on_profile_review()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.verification_status is distinct from old.verification_status and new.verification_status in ('verified', 'rejected') then
    perform notify(new.id,
      case when new.verification_status = 'verified' then 'You''re verified! 🎉' else 'Verification needs another look' end,
      case when new.verification_status = 'verified' then 'You can now book tutors, buy, and sell on PASA.'
           else coalesce(nullif(new.rejection_note, ''), 'Please re-upload a clear ID and COR.') end,
      '/settings');
  end if;
  if new.tutor_status is distinct from old.tutor_status and new.tutor_status in ('approved', 'rejected') then
    perform notify(new.id,
      case when new.tutor_status = 'approved' then 'You''re now a PASA tutor!' else 'Tutor application not approved' end,
      case when new.tutor_status = 'approved' then 'Students can now find and book you.'
           else coalesce(nullif(new.rejection_note, ''), 'Check your documents and apply again.') end,
      '/become-tutor');
  end if;
  return new;
end $$;
drop trigger if exists profiles_after_review on public.profiles;
create trigger profiles_after_review after update on public.profiles
  for each row execute function public.on_profile_review();

create or replace function public.on_listing_review()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'pending_review' and new.status in ('available', 'rejected') then
    perform notify(new.seller_id,
      case when new.status = 'available' then 'Listing approved' else 'Listing not approved' end,
      case when new.status = 'available' then '"' || new.title || '" is now live in Assets.'
           else '"' || new.title || '": ' || coalesce(nullif(new.review_note, ''), 'it breaks the Assets rules.') end,
      '/listing/' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists listings_after_review on public.listings;
create trigger listings_after_review after update on public.listings
  for each row execute function public.on_listing_review();

-- Average ratings per user and role
create or replace view public.profile_ratings with (security_invoker = true) as
  select reviewee_id as user_id, role, round(avg(stars)::numeric, 1) as avg_stars, count(*)::int as review_count
  from public.reviews group by reviewee_id, role;

-- ─────────────────────────────────────────────────────────────
-- Helpers
-- ─────────────────────────────────────────────────────────────
-- Message receipts: delivered when the other person's app receives it, seen when they open the chat.
alter table public.messages add column if not exists delivered_at timestamptz;
alter table public.messages add column if not exists seen_at timestamptz;

-- Marks everything sent to me as delivered (called when the app is open and when a message arrives).
create or replace function public.mark_messages_delivered()
returns void language sql security definer set search_path = public as $$
  update messages m set delivered_at = now()
  from conversations c
  where m.conversation_id = c.id and auth.uid() in (c.user_a, c.user_b)
    and m.sender_id <> auth.uid() and m.delivered_at is null;
$$;

-- Marks the messages sent to me in one conversation as seen (called while the chat is open).
create or replace function public.mark_messages_seen(conv uuid)
returns void language sql security definer set search_path = public as $$
  update messages m set seen_at = now(), delivered_at = coalesce(m.delivered_at, now())
  from conversations c
  where m.conversation_id = conv and c.id = conv and auth.uid() in (c.user_a, c.user_b)
    and m.sender_id <> auth.uid() and m.seen_at is null;
$$;

-- Wallet PIN: 4 digits, stored hashed in a table nobody can read directly (no policies). The app only asks
-- these functions whether a PIN is right, so the hash can't be copied and guessed offline.
create table if not exists public.wallet_pins (
  user_id uuid primary key references public.profiles on delete cascade,
  pin_hash text not null,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.wallet_pins enable row level security;

-- {status: 'none' | 'set' | 'locked', locked_until}
create or replace function public.wallet_pin_status()
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'status', case when p.user_id is null then 'none' when p.locked_until > now() then 'locked' else 'set' end,
    'locked_until', case when p.locked_until > now() then p.locked_until end)
  from (select auth.uid() as uid) me left join wallet_pins p on p.user_id = me.uid;
$$;

-- Checks a PIN. 5 wrong tries lock it for 5 minutes. Returns {ok, attempts_left, locked_until}.
create or replace function public.verify_wallet_pin(pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare r wallet_pins;
begin
  select * into r from wallet_pins where user_id = auth.uid() for update;
  if not found then return jsonb_build_object('ok', false, 'attempts_left', 0); end if;
  if r.locked_until > now() then return jsonb_build_object('ok', false, 'attempts_left', 0, 'locked_until', r.locked_until); end if;
  if extensions.crypt(pin, r.pin_hash) = r.pin_hash then
    update wallet_pins set failed_attempts = 0, locked_until = null where user_id = r.user_id;
    return jsonb_build_object('ok', true);
  end if;
  if r.failed_attempts + 1 >= 5 then
    update wallet_pins set failed_attempts = 0, locked_until = now() + interval '5 minutes' where user_id = r.user_id;
    return jsonb_build_object('ok', false, 'attempts_left', 0, 'locked_until', now() + interval '5 minutes');
  end if;
  update wallet_pins set failed_attempts = r.failed_attempts + 1 where user_id = r.user_id;
  return jsonb_build_object('ok', false, 'attempts_left', 5 - (r.failed_attempts + 1));
end $$;

-- Sets the PIN. Allowed when there's no PIN yet, with the current PIN (counted like any other try, so it can't
-- be used to guess), or within 10 minutes of signing in with the account password ("Forgot PIN").
-- Returns {ok} or {ok: false, error, attempts_left, locked_until}.
create or replace function public.set_wallet_pin(new_pin text, current_pin text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare signed_in_at bigint; check_result jsonb;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if new_pin !~ '^[0-9]{4}$' then return jsonb_build_object('ok', false, 'error', 'The PIN must be 4 digits'); end if;
  if exists (select 1 from wallet_pins where user_id = auth.uid()) then
    select max((a->>'timestamp')::bigint) into signed_in_at
    from jsonb_array_elements(coalesce(auth.jwt()->'amr', '[]'::jsonb)) a where a->>'method' = 'password';
    if signed_in_at is null or to_timestamp(signed_in_at) < now() - interval '10 minutes' then
      if current_pin is null then
        return jsonb_build_object('ok', false, 'error', 'Enter your current PIN, or confirm your password to reset it');
      end if;
      check_result := verify_wallet_pin(current_pin);
      if not (check_result->>'ok')::boolean then
        return check_result || jsonb_build_object('error', 'Your current PIN is wrong');
      end if;
    end if;
  end if;
  insert into wallet_pins (user_id, pin_hash) values (auth.uid(), extensions.crypt(new_pin, extensions.gen_salt('bf')))
  on conflict (user_id) do update set pin_hash = excluded.pin_hash, failed_attempts = 0, locked_until = null, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- Get or create the 1:1 conversation between the caller and another user.
create or replace function public.start_conversation(other uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare a uuid; b uuid; cid uuid;
begin
  if auth.uid() is null or other = auth.uid() then raise exception 'invalid'; end if;
  a := least(auth.uid(), other); b := greatest(auth.uid(), other);
  select id into cid from conversations where user_a = a and user_b = b;
  if cid is null then
    insert into conversations (user_a, user_b) values (a, b) returning id into cid;
  end if;
  return cid;
end $$;

create or replace function public.notify(uid uuid, t text, b text, l text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, title, body, link) values (uid, t, b, l);
$$;

create or replace function public.display_name(uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(first_name, ''), 'Someone') from profiles where id = uid;
$$;

-- Keep conversation preview fresh and notify the other person on a new message
create or replace function public.on_message()
returns trigger language plpgsql security definer set search_path = public as $$
declare c conversations; recipient uuid;
begin
  update conversations
    set last_message = case when new.body <> '' then left(new.body, 120)
                            when new.attachment_type = 'video' then '🎬 Video' else '📷 Photo' end,
        last_message_at = new.created_at
    where id = new.conversation_id returning * into c;
  recipient := case when c.user_a = new.sender_id then c.user_b else c.user_a end;
  perform notify(recipient, display_name(new.sender_id) || ' sent you a message', c.last_message, '/chat/' || c.id);
  return new;
end $$;
drop trigger if exists messages_after_insert on public.messages;
create trigger messages_after_insert after insert on public.messages
  for each row execute function public.on_message();

create or replace function public.on_booking()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform notify(new.tutor_id, 'New tutoring request',
      display_name(new.student_id) || ' wants help in ' || new.subject, '/activity');
    return new;
  end if;
  if new.status = old.status and new.status = 'paid' then
    if new.delivered_at is not null and old.delivered_at is null then
      perform notify(new.student_id, 'Session completed', display_name(new.tutor_id) || ' confirmed the ' || new.subject
        || ' session. Tap "Session done" to confirm it too and pay them.', '/activity');
    end if;
    if new.received_at is not null and old.received_at is null then
      perform notify(new.tutor_id, 'Session marked done', display_name(new.student_id) || ' marked the ' || new.subject
        || ' session as done. Tap "Confirm session complete" to get paid.', '/activity');
    end if;
    if new.cancel_requested_at is not null and old.cancel_requested_at is null then
      perform notify(new.tutor_id, 'Cancellation requested', display_name(new.student_id) || ' wants to cancel the '
        || new.subject || ' session. Accept or decline within 30 minutes, or it''s cancelled automatically.', '/activity');
    elsif new.cancel_requested_at is null and old.cancel_requested_at is not null and auth.uid() = new.tutor_id then
      perform notify(new.student_id, 'Cancellation declined', display_name(new.tutor_id) || ' is keeping the '
        || new.subject || ' session.', '/activity');
    end if;
  elsif new.status <> old.status then
    if new.status = 'accepted' then
      perform notify(new.student_id, 'Booking accepted',
        display_name(new.tutor_id) || ' accepted. Pay to confirm your ' || new.subject || ' session.', '/activity');
    elsif new.status = 'declined' then
      perform notify(new.student_id, 'Booking declined', display_name(new.tutor_id) || ' can''t make it this time.', '/activity');
    elsif new.status = 'paid' then
      perform notify(new.tutor_id, 'Session confirmed',
        display_name(new.student_id) || ' paid. Join with "Meet now" in My Activity at the session time.', '/activity');
    elsif new.status = 'completed' then
      update payments set status = 'released' where ref_type = 'booking' and ref_id = new.id and status = 'held';
      perform notify(new.tutor_id, 'Payment released',
        'Your pay for ' || new.subject || ' is now in your wallet. Leave a review!', '/activity');
    elsif new.status = 'cancelled' then
      update payments set status = 'refunded' where ref_type = 'booking' and ref_id = new.id and status = 'held';
      if auth.uid() is null or auth.uid() not in (new.student_id, new.tutor_id) or old.cancel_requested_at is not null then
        -- Cancelled after the student asked (accepted by the tutor, or automatically): tell both.
        perform notify(new.student_id, 'Session cancelled', new.subject || ' session was cancelled.'
          || case when old.status = 'paid' then ' Your payment was refunded.' else '' end, '/activity');
        if auth.uid() is distinct from new.tutor_id then
          perform notify(new.tutor_id, 'Session cancelled', new.subject || ' session was cancelled.', '/activity');
        end if;
      else
        perform notify(case when auth.uid() = new.tutor_id then new.student_id else new.tutor_id end,
          'Booking cancelled', new.subject || ' session was cancelled.'
          || case when old.status = 'paid' and auth.uid() = new.tutor_id then ' Your payment was refunded.' else '' end, '/activity');
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists bookings_after_change on public.bookings;
create trigger bookings_after_change after insert or update on public.bookings
  for each row execute function public.on_booking();

create or replace function public.on_order()
returns trigger language plpgsql security definer set search_path = public as $$
declare t text;
begin
  select title into t from listings where id = new.listing_id;
  if tg_op = 'INSERT' then
    update listings set status = case when new.kind = 'rent' then 'on_loan' else 'reserved' end where id = new.listing_id;
    perform notify(new.seller_id, 'New order: accept or decline',
      display_name(new.buyer_id) || ' paid for "' || t || '". Accept the order, then coordinate the handover via chat.', '/activity');
    return new;
  end if;
  if new.status = old.status and new.status = 'paid' then
    if new.accepted_at is not null and old.accepted_at is null then
      perform notify(new.buyer_id, 'Order accepted', display_name(new.seller_id) || ' accepted your order for "' || t
        || '". Coordinate the handover via chat.', '/activity');
    end if;
    if new.delivered_at is not null and old.delivered_at is null then
      perform notify(new.buyer_id, 'Delivery confirmed', display_name(new.seller_id) || ' says "' || t
        || '" was handed over. Tap "I received it" once you have it.', '/activity');
    end if;
    if new.received_at is not null and old.received_at is null then
      perform notify(new.seller_id, 'Buyer received the item', display_name(new.buyer_id) || ' got "' || t
        || '". Tap "Delivery confirmed" to get paid.', '/activity');
    end if;
    if new.cancel_requested_at is not null and old.cancel_requested_at is null then
      perform notify(new.seller_id, 'Cancellation requested', display_name(new.buyer_id) || ' wants to cancel the order for "'
        || t || '". Accept or decline within 1 hour, or it''s cancelled automatically.', '/activity');
    elsif new.cancel_requested_at is null and old.cancel_requested_at is not null and auth.uid() = new.seller_id then
      perform notify(new.buyer_id, 'Cancellation declined', display_name(new.seller_id) || ' is going ahead with "' || t || '".', '/activity');
    end if;
  elsif new.status <> old.status then
    if new.status = 'completed' then
      update payments set status = 'released' where ref_type = 'order' and ref_id = new.id and status = 'held';
      update listings set status = 'sold' where id = new.listing_id;
      perform notify(new.seller_id, 'Payment released', 'Your pay for "' || t || '" is now in your wallet.', '/activity');
    elsif new.status in ('cancelled', 'declined') then
      update payments set status = 'refunded' where ref_type = 'order' and ref_id = new.id and status = 'held';
      update listings set status = 'available' where id = new.listing_id and status in ('reserved', 'on_loan');
      if new.status = 'declined' then
        perform notify(new.buyer_id, 'Order declined', display_name(new.seller_id) || ' can''t sell "' || t || '" right now. Your payment was refunded.', '/activity');
      else
        if auth.uid() is distinct from new.buyer_id then
          perform notify(new.buyer_id, 'Order cancelled', 'Your order for "' || t || '" was cancelled. Your payment was refunded.', '/activity');
        end if;
        if auth.uid() is distinct from new.seller_id then
          perform notify(new.seller_id, 'Order cancelled', 'The order for "' || t || '" was cancelled. The item is listed again.', '/activity');
        end if;
      end if;
    elsif new.status = 'returned' then
      update listings set status = 'available' where id = new.listing_id;
      perform notify(new.buyer_id, 'Deposit refunded', '"' || t || '" was returned. Your deposit is back.', '/activity');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists orders_after_change on public.orders;
create trigger orders_after_change after insert or update on public.orders
  for each row execute function public.on_order();

create or replace function public.on_comment()
returns trigger language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  if new.post_id is not null then
    select author_id into owner from posts where id = new.post_id;
    if owner <> new.author_id then
      perform notify(owner, display_name(new.author_id) || ' commented on your post', left(new.body, 80), '/post/' || new.post_id);
    end if;
  elsif new.listing_id is not null then
    select seller_id into owner from listings where id = new.listing_id;
    if owner <> new.author_id then
      perform notify(owner, display_name(new.author_id) || ' commented on your listing', left(new.body, 80), '/listing/' || new.listing_id);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists comments_after_insert on public.comments;
create trigger comments_after_insert after insert on public.comments
  for each row execute function public.on_comment();

create or replace function public.on_connection()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    perform notify(new.following_id, display_name(new.follower_id) || ' wants to connect with you',
      'Open their profile to accept or ignore.', '/user/' || new.follower_id);
  elsif tg_op = 'UPDATE' and new.status = 'accepted' and old.status = 'pending' then
    perform notify(new.follower_id, display_name(new.following_id) || ' accepted your connection request', '', '/user/' || new.following_id);
  end if;
  return new;
end $$;
-- Accepting only changes the status, never who the connection is between.
create or replace function public.guard_connection()
returns trigger language plpgsql as $$
begin
  if new.follower_id <> old.follower_id or new.following_id <> old.following_id then
    raise exception 'A connection can only be accepted, not changed';
  end if;
  return new;
end $$;
drop trigger if exists connections_guard on public.connections;
create trigger connections_guard before update on public.connections
  for each row execute function public.guard_connection();
drop trigger if exists connections_after_insert on public.connections;
create trigger connections_after_insert after insert or update on public.connections
  for each row execute function public.on_connection();

-- ─────────────────────────────────────────────────────────────
-- Row level security
-- ─────────────────────────────────────────────────────────────
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.listings enable row level security;
alter table public.favorites enable row level security;
alter table public.bookings enable row level security;
alter table public.orders enable row level security;
alter table public.payments enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.reviews enable row level security;
alter table public.connections enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.notifications enable row level security;
alter table public.admins enable row level security;
alter table public.bans enable row level security;
alter table public.payouts enable row level security;
alter table public.app_settings enable row level security;

do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- Readable by any signed-in student
create policy "read" on public.profiles for select to authenticated using (true);
create policy "read" on public.posts for select to authenticated using (true);
create policy "read" on public.comments for select to authenticated using (true);
create policy "read" on public.listings for select to authenticated
  using (status not in ('pending_review', 'rejected') or seller_id = auth.uid() or is_admin());
create policy "read" on public.reviews for select to authenticated using (true);
-- Accepted connections are public; pending requests only to the two students involved.
create policy "read" on public.connections for select to authenticated using (status = 'accepted' or auth.uid() in (follower_id, following_id));

-- Own rows
create policy "update own" on public.profiles for update to authenticated using (id = auth.uid());
create policy "write own" on public.posts for all to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid() and not is_banned());
create policy "write own" on public.comments for all to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid() and not is_banned());
create policy "write own" on public.listings for all to authenticated using (seller_id = auth.uid()) with check (seller_id = auth.uid() and not is_banned());
create policy "own" on public.favorites for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Send a request (always pending), accept one sent to you, and either side can cancel, ignore or remove.
create policy "own" on public.connections for insert to authenticated
  with check (follower_id = auth.uid() and following_id <> auth.uid() and status = 'pending' and not is_banned());
create policy "accept" on public.connections for update to authenticated
  using (following_id = auth.uid()) with check (following_id = auth.uid() and status = 'accepted');
create policy "delete own" on public.connections for delete to authenticated using (auth.uid() in (follower_id, following_id));
create policy "either side reads" on public.blocks for select to authenticated using (auth.uid() in (blocker_id, blocked_id));
create policy "own" on public.blocks for insert to authenticated with check (blocker_id = auth.uid());
create policy "delete own" on public.blocks for delete to authenticated using (blocker_id = auth.uid());
create policy "own" on public.reports for insert to authenticated with check (reporter_id = auth.uid());
create policy "write own" on public.reviews for insert to authenticated with check (reviewer_id = auth.uid() and not is_banned());
create policy "own" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "update own" on public.notifications for update to authenticated using (user_id = auth.uid());

-- Transactions: only the two people involved
create policy "parties" on public.bookings for select to authenticated using (auth.uid() in (student_id, tutor_id));
create policy "student creates" on public.bookings for insert to authenticated with check (student_id = auth.uid() and not is_banned());
create policy "parties update" on public.bookings for update to authenticated using (auth.uid() in (student_id, tutor_id));

create policy "parties" on public.orders for select to authenticated using (auth.uid() in (buyer_id, seller_id));
create policy "buyer creates" on public.orders for insert to authenticated with check (buyer_id = auth.uid() and not is_banned());
create policy "parties update" on public.orders for update to authenticated using (auth.uid() in (buyer_id, seller_id));

create policy "parties" on public.payments for select to authenticated using (auth.uid() in (payer_id, payee_id));
create policy "payer creates" on public.payments for insert to authenticated with check (payer_id = auth.uid());
create policy "parties update" on public.payments for update to authenticated using (auth.uid() in (payer_id, payee_id));

create policy "members" on public.conversations for select to authenticated using (auth.uid() in (user_a, user_b));
create policy "members" on public.messages for select to authenticated using (
  exists (select 1 from conversations c where c.id = conversation_id and auth.uid() in (c.user_a, c.user_b)));
create policy "members send" on public.messages for insert to authenticated with check (
  sender_id = auth.uid() and not is_banned()
  and exists (select 1 from conversations c where c.id = conversation_id and auth.uid() in (c.user_a, c.user_b)));

-- Wallet withdrawals and settings
create policy "own or admin" on public.payouts for select to authenticated using (user_id = auth.uid() or is_admin());
create policy "own" on public.payouts for insert to authenticated with check (user_id = auth.uid() and not is_banned());
create policy "admin update" on public.payouts for update to authenticated using (is_admin());
create policy "read" on public.app_settings for select using (true);
create policy "admin update" on public.app_settings for update to authenticated using (is_admin());

-- Admin panel: read everything except private chats, moderate content, manage bans
create policy "self" on public.admins for select to authenticated using (user_id = auth.uid());
create policy "own or admin" on public.bans for select to authenticated using (user_id = auth.uid() or is_admin());
create policy "admin" on public.bans for insert to authenticated with check (is_admin());
create policy "admin delete" on public.bans for delete to authenticated using (is_admin());
create policy "admin" on public.reports for select to authenticated using (is_admin());
create policy "admin update" on public.reports for update to authenticated using (is_admin());
create policy "admin" on public.bookings for select to authenticated using (is_admin());
create policy "admin" on public.orders for select to authenticated using (is_admin());
create policy "admin" on public.payments for select to authenticated using (is_admin());
create policy "admin delete" on public.posts for delete to authenticated using (is_admin());
create policy "admin delete" on public.comments for delete to authenticated using (is_admin());
create policy "admin delete" on public.listings for delete to authenticated using (is_admin());
create policy "admin update" on public.listings for update to authenticated using (is_admin());
create policy "admin update" on public.profiles for update to authenticated using (is_admin());
create policy "admin update" on public.payments for update to authenticated using (is_admin());

-- ─────────────────────────────────────────────────────────────
-- Realtime (live chat, notification badge, orders, sessions, wallet)
-- ─────────────────────────────────────────────────────────────
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.bans;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.orders;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.bookings;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.payments;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.payouts;
exception when duplicate_object then null; end $$;

-- ─────────────────────────────────────────────────────────────
-- November 2026: warnings, "Not interested", support chat, Meet now, automatic cancellations
-- ─────────────────────────────────────────────────────────────
-- A restricted tutor can't be booked.
create or replace function public.guard_new_booking()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_admin() and restricted(new.tutor_id) then
    raise exception 'This tutor can''t take bookings right now';
  end if;
  return new;
end $$;
drop trigger if exists bookings_new_guard on public.bookings;
create trigger bookings_new_guard before insert on public.bookings
  for each row execute function public.guard_new_booking();

-- Each warning notifies the student. From the 4th, the account is restricted for 7 days.
create or replace function public.on_warning()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from warnings where user_id = new.user_id;
  if n >= 4 then
    update profiles set restricted_until = now() + interval '7 days' where id = new.user_id;
    perform notify(new.user_id, 'Your account is restricted for 7 days',
      'This is warning ' || n || '. You can''t list items or offer tutoring until '
      || to_char((now() + interval '7 days') at time zone 'Asia/Manila', 'Mon DD, HH12:MI AM') || '. '
      || coalesce(nullif(new.reason, ''), ''), '/notifications');
  else
    perform notify(new.user_id, 'Warning ' || n || ' of 3 from PASA',
      coalesce(nullif(new.reason, ''), 'You were reported for breaking the community rules.')
      || ' After 3 warnings, the next one restricts your account for a week.', '/notifications');
  end if;
  return new;
end $$;
drop trigger if exists warnings_after_insert on public.warnings;
create trigger warnings_after_insert after insert on public.warnings
  for each row execute function public.on_warning();

-- The PASA team's account for the pinned "PASA Support" chat: the first admin.
create or replace function public.support_user_id()
returns uuid language sql stable security definer set search_path = public as $$
  select a.user_id from admins a join profiles p on p.id = a.user_id order by a.created_at, a.user_id limit 1;
$$;

-- What the Meet now page shows. The meeting code is private to the student and tutor (they see it on the booking),
-- so the page can open in a phone's browser without signing in.
drop function if exists public.meeting_info(text);
create or replace function public.meeting_info(code text)
returns table (subject text, starts_at timestamptz, duration_min int, status text, tutor_id uuid, student_id uuid,
  tutor_name text, student_name text)
language sql stable security definer set search_path = public as $$
  select b.subject, b.starts_at, b.duration_min, b.status, b.tutor_id, b.student_id,
    display_name(b.tutor_id), display_name(b.student_id)
  from bookings b where b.meeting_code = code and length(code) >= 24;
$$;

-- Cancellation requests nobody answered: orders after 1 hour, sessions after 30 minutes.
-- The app calls this when My Activity opens; pg_cron (if enabled) also runs it every minute.
create or replace function public.expire_cancel_requests()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('pasa.system', 'on', true);
  update orders set status = 'cancelled' where status = 'paid' and cancel_requested_at < now() - interval '1 hour';
  update bookings set status = 'cancelled' where status = 'paid' and cancel_requested_at < now() - interval '30 minutes';
  perform set_config('pasa.system', 'off', true);
end $$;

-- "Extend +30 min": the student pays for 30 more minutes at the session's own rate. The longer session and its
-- payment are saved together, so the time can't be added without the payment (or the other way round).
-- `expected` is the total the student saw at checkout; if the price changed since, nothing is saved.
create or replace function public.extend_booking(booking uuid, method text, reference_no text, expected int)
returns int language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  s app_settings;
  tutor_plus boolean;
  v_extra int;
  v_fee int;
  v_total int;
  v_payee int;
begin
  select * into b from bookings where id = booking for update;
  if b.id is null or b.student_id is distinct from auth.uid() then raise exception 'Only the student can extend this session'; end if;
  if b.status <> 'paid' then raise exception 'Only a paid session can be extended'; end if;
  if b.delivered_at is not null or b.received_at is not null then raise exception 'The session was already confirmed, so it can''t be extended'; end if;
  if b.cancel_requested_at is not null then raise exception 'A cancellation was requested for this session'; end if;

  select * into s from app_settings where id = 1;
  select coalesce(plus_until > now(), false) into tutor_plus from profiles where id = b.tutor_id;
  v_extra := round(b.amount * 30.0 / b.duration_min);
  -- Same commission as the app's serviceFee(): the tutor rate, less the Plus discount for Plus tutors.
  v_fee := round(v_extra * case when tutor_plus then greatest(0, s.tutor_commission * (1 - s.plus_discount_pct / 100))
                                else s.tutor_commission end / 100);
  -- Older bookings added the fee on top; newer ones take it from the tutor's pay.
  if b.fee_on_top is distinct from false then
    v_total := v_extra + v_fee;
    v_payee := v_extra;
  else
    v_total := v_extra;
    v_payee := v_extra - v_fee;
  end if;
  if expected is distinct from v_total then
    raise exception 'The price changed to ₱%. Go back and try again.', v_total;
  end if;

  update bookings set duration_min = b.duration_min + 30, amount = b.amount + v_extra, fee = b.fee + v_fee where id = b.id;
  insert into payments (payer_id, payee_id, ref_type, ref_id, method, amount, fee, payee_amount, reference_no, status)
    values (b.student_id, b.tutor_id, 'booking', b.id, extend_booking.method, v_total, v_fee, v_payee, extend_booking.reference_no, 'held');
  perform notify(b.tutor_id, 'Session extended by 30 minutes',
    display_name(b.student_id) || ' added 30 minutes to the ' || b.subject || ' session and paid for it. You get ₱'
    || v_payee || ' more once you both confirm.', '/activity');
  return v_total;
end $$;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pasa-expire-cancel-requests', '* * * * *', 'select public.expire_cancel_requests()');
  end if;
exception when others then null; end $$;

alter table public.warnings enable row level security;
alter table public.hidden_posts enable row level security;
create policy "own or admin" on public.warnings for select to authenticated using (user_id = auth.uid() or is_admin());
create policy "admin" on public.warnings for insert to authenticated with check (is_admin() and issued_by = auth.uid());
create policy "admin delete" on public.warnings for delete to authenticated using (is_admin());
create policy "own" on public.hidden_posts for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

do $$ begin
  alter publication supabase_realtime add table public.listings;
exception when duplicate_object then null; end $$;

-- ─────────────────────────────────────────────────────────────
-- Photo storage (public bucket, users upload into their own folder)
-- ─────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public) values ('photos', 'photos', true)
  on conflict (id) do nothing;

drop policy if exists "photos read" on storage.objects;
drop policy if exists "photos upload own" on storage.objects;
drop policy if exists "photos update own" on storage.objects;
create policy "photos read" on storage.objects for select using (bucket_id = 'photos');
create policy "photos upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos update own" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Private: verification documents (ID, COR, CV). Owner uploads into their folder; only owner and admins can view.
insert into storage.buckets (id, name, public) values ('documents', 'documents', false)
  on conflict (id) do nothing;
drop policy if exists "documents upload own" on storage.objects;
drop policy if exists "documents update own" on storage.objects;
drop policy if exists "documents read own or admin" on storage.objects;
create policy "documents upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "documents update own" on storage.objects for update to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "documents read own or admin" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- Private: chat photos and videos, stored under the conversation id; only its two members can read or upload.
insert into storage.buckets (id, name, public) values ('chat', 'chat', false)
  on conflict (id) do nothing;
drop policy if exists "chat members upload" on storage.objects;
drop policy if exists "chat members read" on storage.objects;
create policy "chat members upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat' and exists (
    select 1 from public.conversations c
    where c.id::text = (storage.foldername(name))[1] and auth.uid() in (c.user_a, c.user_b)));
create policy "chat members read" on storage.objects for select to authenticated
  using (bucket_id = 'chat' and exists (
    select 1 from public.conversations c
    where c.id::text = (storage.foldername(name))[1] and auth.uid() in (c.user_a, c.user_b)));
