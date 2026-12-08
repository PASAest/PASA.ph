import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { confirm, notify, openChat } from '@/lib/actions';
import { useMe } from '@/lib/auth';
import { toast } from '@/lib/toast';
import { isPlus, paidTotal, peso, shortDate, takeHome, yearLabel } from '@/lib/format';
import { PRESENCE_LABEL, useStatuses } from '@/lib/presence';
import { supabase } from '@/lib/supabase';
import type { Listing, Order, Post, Profile, Rating, Review } from '@/lib/types';
import { useFocusLoad } from '@/lib/useFocusLoad';
import { colors, font, space, themed } from '@/theme';
import { ListingCard, ListingPhoto } from './ListingCard';
import { MenuSheet } from './MenuSheet';
import { PostCard } from './PostCard';
import { useGridColumns } from '@/lib/layout';
import { StatusDot } from './StatusDot';
import { Avatar, Badge, Button, Card, Empty, Loading, Row, Stars, Text } from './ui';
import { Name } from './Name';

type Data = {
  profile: Profile;
  ratings: Rating[];
  reviews: Review[];
  listings: Listing[];
  /** My own item orders, as buyer or seller (empty on other people's profiles). */
  orders: Order[];
  connections: number;
  /** Their "Offering tutoring" posts, newest first. */
  tutoringPosts: Post[];
  /** Between me and this student: none, a request I sent, a request they sent, or connected. */
  link: 'none' | 'sent' | 'received' | 'connected';
};

// 3.4 · Profile (yours or another student's)
export function useProfileData(userId: string) {
  const { me } = useMe();
  const [data, setData] = useState<Data | null>(null);
  const load = async () => {
    const [p, r, rv, l, ord, c, mine, tp] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', userId).single(),
      supabase.from('profile_ratings').select('*').eq('user_id', userId),
      supabase.from('reviews').select('*, reviewer:profiles!reviews_reviewer_id_fkey(*)').eq('reviewee_id', userId).order('created_at', { ascending: false }).limit(5),
      supabase.from('listings').select('*').eq('seller_id', userId).order('created_at', { ascending: false }),
      userId === me.id
        ? supabase
            .from('orders')
            .select('*, listing:listings(*), buyer:profiles!orders_buyer_id_fkey(*), seller:profiles!orders_seller_id_fkey(*)')
            .or(`buyer_id.eq.${me.id},seller_id.eq.${me.id}`)
            .order('created_at', { ascending: false })
            .limit(20)
        : Promise.resolve({ data: [] as Order[] }),
      supabase.from('connections').select('follower_id', { count: 'exact', head: true }).eq('status', 'accepted').or(`follower_id.eq.${userId},following_id.eq.${userId}`),
      supabase
        .from('connections')
        .select('follower_id, status')
        .or(`and(follower_id.eq.${me.id},following_id.eq.${userId}),and(follower_id.eq.${userId},following_id.eq.${me.id})`)
        .limit(1)
        .maybeSingle(),
      supabase
        .from('posts')
        .select('*, author:profiles!posts_author_id_fkey(*), comments(count)')
        .eq('author_id', userId)
        .eq('type', 'offer_tutoring')
        .order('created_at', { ascending: false })
        .limit(10),
    ]);
    if (!p.data) return;
    setData({
      profile: p.data,
      ratings: (r.data as Rating[]) ?? [],
      reviews: (rv.data as Review[]) ?? [],
      listings: (l.data as Listing[]) ?? [],
      orders: (ord.data as Order[]) ?? [],
      connections: c.count ?? 0,
      tutoringPosts: (tp.data as Post[]) ?? [],
      link: !mine.data ? 'none' : mine.data.status === 'accepted' ? 'connected' : mine.data.follower_id === me.id ? 'sent' : 'received',
    });
  };
  const state = useFocusLoad(load, [userId]);
  return { data, reload: load, ...state };
}

export function ProfileView({ data, reload }: { data: Data | null; reload: () => Promise<void> }) {
  const { me } = useMe();
  const [menu, setMenu] = useState(false);
  const cols = Math.min(useGridColumns(), 3); // the profile is a narrower column
  const cardWidth = `${cols === 4 ? 23.5 : cols === 3 ? 31.5 : 48}%` as const;
  // Shown right away on tap, until the reload brings the saved state back.
  const [shownLink, setShownLink] = useState<Data['link'] | null>(null);
  const statuses = useStatuses([data?.profile.id]);
  if (!data) return <Loading />;
  const { profile: p, ratings, reviews, listings, orders, connections, tutoringPosts } = data;
  const link = shownLink ?? data.link;
  const refresh = async () => {
    await reload();
    setShownLink(null);
  };
  const isMe = p.id === me.id;
  const tutorRating = ratings.find((r) => r.role === 'tutor');
  const sellerRating = ratings.find((r) => r.role === 'seller');

  // Removes the connection or request between us, whichever direction it was sent.
  const removeLink = () =>
    supabase.from('connections').delete().or(`and(follower_id.eq.${me.id},following_id.eq.${p.id}),and(follower_id.eq.${p.id},following_id.eq.${me.id})`);

  const connect = async () => {
    if (link === 'none') {
      setShownLink('sent');
      const { error } = await supabase.from('connections').insert({ follower_id: me.id, following_id: p.id });
      if (error) {
        setShownLink(null);
        return notify('Could not send request', error.message);
      }
      toast(`Connection request sent to ${p.first_name}`);
    } else if (link === 'sent') {
      if (!(await confirm('Withdraw request?', `${p.first_name} won't see your connection request anymore.`, 'Withdraw'))) return;
      setShownLink('none');
      await removeLink();
    } else if (link === 'connected') {
      if (!(await confirm(`Remove ${p.first_name}?`, 'You can send a new request later.', 'Remove'))) return;
      setShownLink('none');
      await removeLink();
    }
    refresh();
  };

  const respond = async (accept: boolean) => {
    setShownLink(accept ? 'connected' : 'none');
    const { error } = accept
      ? await supabase.from('connections').update({ status: 'accepted' }).eq('follower_id', p.id).eq('following_id', me.id)
      : await removeLink();
    if (error) {
      setShownLink(null);
      return notify('Something went wrong', error.message);
    }
    if (accept) toast(`You're now connected with ${p.first_name}`);
    refresh();
  };

  const block = async () => {
    if (!(await confirm(`Block ${p.first_name}?`, "They won't be able to message you, and you won't see their posts.", 'Block'))) return;
    await supabase.from('blocks').insert({ blocker_id: me.id, blocked_id: p.id });
    notify('Blocked', `${p.first_name} has been blocked.`);
    router.back();
  };

  return (
    <View style={{ gap: space(4) }}>
      {/* Header: photo, name, badges, quick stats, actions */}
      <Card style={{ gap: space(3), paddingTop: 0, overflow: 'hidden' }}>
        <View style={{ height: 64, marginHorizontal: -space(4), backgroundColor: colors.brandSoft }} />
        <View style={{ marginTop: -50, alignItems: 'center', gap: 6 }}>
          <View>
            <View style={{ borderRadius: 999, borderWidth: 4, borderColor: colors.surface }}>
              <Avatar profile={p} size={92} />
            </View>
            <StatusDot status={statuses[p.id]} size={20} />
          </View>
          <Name profile={p} variant="h2" style={{ textAlign: 'center' }} rowStyle={{ justifyContent: 'center' }} />
          <Text variant="muted" style={{ textAlign: 'center' }}>
            {yearLabel(p.year_level)} · {p.program}
          </Text>
          <Text variant="muted" style={{ textAlign: 'center', fontSize: 12.5 }}>
            {p.school}
            {statuses[p.id] ? ` · ${PRESENCE_LABEL[statuses[p.id]]}` : ''}
          </Text>
          <Row style={{ flexWrap: 'wrap', justifyContent: 'center', marginTop: 2 }} gap={6}>
            {p.verification_status === 'verified' ? (
              <Badge label="Verified student" tone="green" icon="shield-checkmark" />
            ) : (
              <Badge label="Not verified" tone="gray" />
            )}
            {p.is_tutor && <Badge label="Tutor" tone="blue" icon="school" />}
            {isPlus(p) && <Badge label="PASA Plus" tone="yellow" icon="star" />}
          </Row>
        </View>
        {!!p.bio && <Text style={{ lineHeight: 21, textAlign: 'center' }}>{p.bio}</Text>}
        <View style={styles.stats}>
          <Stat value={tutorRating ? Number(tutorRating.avg_stars).toFixed(1) : sellerRating ? Number(sellerRating.avg_stars).toFixed(1) : '–'} label="Rating" />
          <Stat value={String((tutorRating?.review_count ?? 0) + (sellerRating?.review_count ?? 0))} label="Reviews" />
          <Stat value={String(connections)} label="Connections" />
          <Stat value={String(listings.length)} label="Listings" />
        </View>
        {isMe ? (
          <Row>
            <Button title="Edit profile" icon="create-outline" small style={{ flex: 1 }} onPress={() => router.push('/edit-profile')} />
            <Button title="Wallet" icon="wallet-outline" variant="outline" small style={{ flex: 1 }} onPress={() => router.push('/wallet')} />
            <Button title="" icon="settings-outline" variant="outline" small onPress={() => router.push('/settings')} />
          </Row>
        ) : (
          <View style={{ gap: space(2) }}>
            {link === 'received' && (
              <View style={styles.request}>
                <Text variant="label" style={{ textAlign: 'center' }}>
                  {p.first_name} wants to connect with you
                </Text>
                <Row>
                  <Button title="Accept" icon="checkmark" small style={{ flex: 1 }} onPress={() => respond(true)} />
                  <Button title="Ignore" variant="outline" small style={{ flex: 1 }} onPress={() => respond(false)} />
                </Row>
              </View>
            )}
            <Row>
              {link !== 'received' && (
                <Button
                  title={link === 'connected' ? 'Connected' : link === 'sent' ? 'Pending' : 'Connect'}
                  icon={link === 'connected' ? 'checkmark' : link === 'sent' ? 'time-outline' : 'person-add'}
                  variant={link === 'none' ? 'primary' : 'soft'}
                  small
                  style={{ flex: 1 }}
                  onPress={connect}
                />
              )}
              <Button title="Message" icon="paper-plane-outline" variant="outline" small style={{ flex: 1 }} onPress={() => openChat(p.id)} />
              <Button title="" icon="ellipsis-horizontal" variant="outline" small onPress={() => setMenu(true)} />
            </Row>
          </View>
        )}
        <Text variant="muted" style={{ textAlign: 'center', fontSize: 12 }}>
          Joined {shortDate(p.created_at)}
        </Text>
      </Card>

      {/* Ratings */}
      <Card style={{ gap: space(3) }}>
        <Text variant="title">Ratings</Text>
        {tutorRating || sellerRating ? (
          <Row gap={24}>
            {tutorRating && <RatingBlock label="As tutor" rating={tutorRating} />}
            {sellerRating && <RatingBlock label="As seller" rating={sellerRating} />}
          </Row>
        ) : (
          <Text variant="muted">No ratings yet.</Text>
        )}
        {reviews.map((r) => (
          <View key={r.id} style={styles.review}>
            <Row>
              <Avatar profile={r.reviewer} size={28} />
              <Name profile={r.reviewer} variant="label" rowStyle={{ flex: 1 }} />
              <Stars value={r.stars} size={12} />
            </Row>
            {!!r.comment && <Text variant="muted">{r.comment}</Text>}
          </View>
        ))}
      </Card>

      {/* About + tutoring services */}
      <Card style={{ gap: space(3) }}>
        <Text variant="title">Tutoring</Text>
        {p.is_tutor ? (
          <>
            {!!p.tutor_about && <Text style={{ lineHeight: 21 }}>{p.tutor_about}</Text>}
            <Row style={{ flexWrap: 'wrap' }} gap={6}>
              {p.tutor_subjects.map((s) => (
                <Badge key={s} label={s} tone="blue" />
              ))}
            </Row>
            <Row>
              <Ionicons name="cash-outline" size={18} color={colors.primary} />
              <Text style={{ fontFamily: font.bold }}>{peso(p.tutor_rate)} / hour</Text>
              <Text variant="muted">· Online on PASA</Text>
            </Row>
            {isMe ? (
              <Button title="Edit tutor profile" variant="outline" small onPress={() => router.push('/become-tutor')} />
            ) : (
              <Button title={`Book ${p.first_name}`} icon="calendar" onPress={() => router.push(`/book/${p.id}`)} />
            )}
          </>
        ) : isMe ? (
          <>
            <Text variant="muted">
              {p.tutor_status === 'pending'
                ? 'Your tutor application is being reviewed by the PASA team.'
                : "Share what you're good at and earn by tutoring classmates."}
            </Text>
            <Button title={p.tutor_status === 'pending' ? 'View application' : 'Become a tutor'} icon="school-outline" small onPress={() => router.push('/become-tutor')} />
          </>
        ) : (
          <Text variant="muted">{p.first_name} doesn't offer tutoring yet.</Text>
        )}
      </Card>

      {/* Their "Offering tutoring" posts */}
      {tutoringPosts.length > 0 && (
        <View style={{ gap: space(3) }}>
          <Text variant="title">{isMe ? 'My tutoring posts' : 'Tutoring posts'}</Text>
          {tutoringPosts.map((t) => (
            <PostCard key={t.id} post={t} onRemove={() => reload()} />
          ))}
        </View>
      )}

      {isMe && !isPlus(p) && (
        <Card onPress={() => router.push('/plus')} style={{ backgroundColor: colors.warningSoft, borderColor: colors.warningSoft }}>
          <Row>
            <Ionicons name="star" size={22} color={colors.warning} />
            <View style={{ flex: 1 }}>
              <Text variant="title">Get PASA Plus</Text>
              <Text variant="muted">50% lower commission, monthly boosts and a Plus badge.</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.warning} />
          </Row>
        </Card>
      )}

      {/* My orders: items I bought or sold, so they're easy to find */}
      {isMe && (
        <View style={{ gap: space(3) }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="title">My orders</Text>
            <Button title="See all" small variant="ghost" onPress={() => router.push({ pathname: '/activity', params: { tab: 'orders' } })} />
          </Row>
          {orders.length === 0 ? (
            <Text variant="muted">Items you buy or sell will show up here, with what to do next.</Text>
          ) : (
            orders.slice(0, 5).map((o) => <OrderRow key={o.id} order={o} meId={me.id} />)
          )}
        </View>
      )}

      {/* Listings */}
      <View style={{ gap: space(3) }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="title">{isMe ? 'My listings' : 'Listings'}</Text>
          {isMe && <Button title="Add" icon="add" small variant="ghost" onPress={() => router.push('/listing/new')} />}
        </Row>
        {listings.length === 0 ? (
          <Empty icon="library-outline" title="No listings" text={isMe ? 'Sell books, calculators and other school items you no longer need.' : undefined} />
        ) : (
          <View style={styles.grid}>
            {listings.map((l) => (
              <View key={l.id} style={{ width: cardWidth }}>
                <ListingCard listing={l} />
              </View>
            ))}
            {/* empty slots so a short last row lines up with the rows above */}
            {Array.from({ length: (cols - (listings.length % cols)) % cols }, (_, i) => (
              <View key={`pad-${i}`} style={{ width: cardWidth }} />
            ))}
          </View>
        )}
      </View>

      <MenuSheet
        visible={menu}
        onClose={() => setMenu(false)}
        items={[
          { label: 'Report', icon: 'flag-outline', onPress: () => router.push({ pathname: '/report', params: { type: 'user', id: p.id } }) },
          { label: 'Block', icon: 'ban-outline', onPress: block, danger: true },
        ]}
      />
    </View>
  );
}

/** One of my item orders, with whose it is and what happens next. */
function OrderRow({ order: o, meId }: { order: Order; meId: string }) {
  const buying = o.buyer_id === meId;
  const other = buying ? o.seller : o.buyer;
  const badge: { label: string; tone: 'yellow' | 'blue' | 'green' | 'red' } =
    o.status === 'completed'
      ? { label: buying ? 'Received' : 'Sold', tone: 'green' }
      : o.status === 'cancelled' || o.status === 'declined'
        ? { label: o.status === 'declined' ? 'Declined' : 'Cancelled', tone: 'red' }
        : o.cancel_requested_at
          ? { label: 'Cancellation requested', tone: 'yellow' }
          : !o.accepted_at
            ? { label: buying ? 'Waiting for seller' : 'Accept or decline', tone: 'yellow' }
            : buying
              ? o.received_at
                ? { label: 'Waiting for seller', tone: 'blue' }
                : { label: 'Confirm receipt', tone: 'blue' }
              : o.delivered_at
                ? { label: 'Waiting for buyer', tone: 'blue' }
                : { label: 'To deliver', tone: 'yellow' };
  return (
    <Card onPress={() => router.push({ pathname: '/activity', params: { tab: 'orders' } })} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: space(3) }}>
      <View style={{ width: 64, height: 64, borderRadius: 14, overflow: 'hidden' }}>{o.listing && <ListingPhoto listing={o.listing} height={64} />}</View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text variant="title" numberOfLines={1}>
          {o.listing?.title ?? 'Item'}
        </Text>
        <Text variant="muted" numberOfLines={1} style={{ fontSize: 13 }}>
          {buying ? 'Bought from' : 'Sold to'} {other?.first_name ?? 'a student'} · {peso(buying ? paidTotal(o) : takeHome(o))}
        </Text>
        <View style={{ flexDirection: 'row' }}>
          <Badge label={badge.label} tone={badge.tone} />
        </View>
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.muted} />
    </Card>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
      <Text style={{ fontFamily: font.display, fontSize: 20, color: colors.text }}>{value}</Text>
      <Text variant="muted" style={{ fontSize: 12 }}>
        {label}
      </Text>
    </View>
  );
}

function RatingBlock({ label, rating }: { label: string; rating: Rating }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ fontFamily: font.black, fontSize: 26 }}>{Number(rating.avg_stars).toFixed(1)}</Text>
      <Stars value={Number(rating.avg_stars)} />
      <Text variant="muted" style={{ fontSize: 12 }}>
        {label} · {rating.review_count} review{rating.review_count === 1 ? '' : 's'}
      </Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  request: { gap: space(2), padding: space(3), borderRadius: 12, backgroundColor: colors.brandSoft },
  review: { gap: 4, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space(3) },
  stats: { flexDirection: 'row', paddingVertical: space(3), borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space(3) },
}));
