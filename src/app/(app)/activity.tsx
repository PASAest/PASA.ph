import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { Avatar, Badge, Button, Card, Chip, Empty, Loading, Row, Text, type IconName } from '@/components/ui';
import { CANCEL_CUTOFF_MIN, MEET_PLATFORM, ORDER_CANCEL_ANSWER_MIN, SESSION_CANCEL_ANSWER_MIN } from '@/config';
import { confirm, notify, openChat } from '@/lib/actions';
import { useMe } from '@/lib/auth';
import { dateTime, fullName, paidTotal, peso, takeHome } from '@/lib/format';
import { openMeet } from '@/lib/meet';
import { supabase } from '@/lib/supabase';
import { toast } from '@/lib/toast';
import type { Booking, BookingStatus, Order, Profile } from '@/lib/types';
import { useFocusLoad } from '@/lib/useFocusLoad';
import { useNow } from '@/lib/useNow';
import { colors, font } from '@/theme';

type Tab = 'sessions' | 'orders';

type Tone = 'yellow' | 'blue' | 'green' | 'gray' | 'red';

const BOOKING_STATUS: Record<BookingStatus, { label: string; tone: Tone }> = {
  requested: { label: 'Waiting for tutor', tone: 'yellow' },
  accepted: { label: 'Accepted · pay to confirm', tone: 'blue' },
  paid: { label: 'Confirmed', tone: 'green' },
  completed: { label: 'Completed', tone: 'gray' },
  declined: { label: 'Declined', tone: 'red' },
  cancelled: { label: 'Cancelled', tone: 'red' },
};

const ORDER_STATUS: Record<Order['status'], { label: string; tone: Tone }> = {
  paid: { label: 'Paid · coordinate via chat', tone: 'blue' },
  completed: { label: 'Completed', tone: 'green' },
  returned: { label: 'Returned', tone: 'gray' }, // older rentals only
  declined: { label: 'Declined', tone: 'red' },
  cancelled: { label: 'Cancelled', tone: 'red' },
};

const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });

// 3.6 · My Activity: tutoring sessions and item orders, with the next step for each
export default function Activity() {
  const { me } = useMe();
  const { tab: startTab } = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(startTab === 'orders' ? 'orders' : 'sessions');
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());

  const load = async () => {
    // Cancellation requests nobody answered in time are cancelled (and refunded) first.
    await supabase.rpc('expire_cancel_requests');
    // Only your own: an admin account can read everyone's, but this screen is for your sessions and items.
    const [b, o, r] = await Promise.all([
      supabase
        .from('bookings')
        .select('*, student:profiles!bookings_student_id_fkey(*), tutor:profiles!bookings_tutor_id_fkey(*)')
        .or(`student_id.eq.${me.id},tutor_id.eq.${me.id}`)
        .order('starts_at', { ascending: false }),
      supabase
        .from('orders')
        .select('*, listing:listings(*), buyer:profiles!orders_buyer_id_fkey(*), seller:profiles!orders_seller_id_fkey(*)')
        .or(`buyer_id.eq.${me.id},seller_id.eq.${me.id}`)
        .order('created_at', { ascending: false }),
      supabase.from('reviews').select('ref_id').eq('reviewer_id', me.id),
    ]);
    setBookings((b.data as Booking[]) ?? []);
    setOrders((o.data as Order[]) ?? []);
    setReviewed(new Set((r.data ?? []).map((x) => x.ref_id)));
    // Seeing your activity clears activity notifications.
    supabase.from('notifications').update({ read: true }).eq('user_id', me.id).eq('link', '/activity').then();
  };
  const { refreshing, refresh, loaded } = useFocusLoad(load, [], ['orders', 'bookings', 'payments']);

  return (
    <Screen back title="My Activity" refreshing={refreshing} onRefresh={refresh}>
      <ScrollView horizontal contentContainerStyle={{ gap: 8 }} showsHorizontalScrollIndicator={false}>
        <Chip label="Tutoring sessions" icon="school-outline" selected={tab === 'sessions'} onPress={() => setTab('sessions')} />
        <Chip label="Items" icon="library-outline" selected={tab === 'orders'} onPress={() => setTab('orders')} />
      </ScrollView>
      {!loaded ? (
        <Loading />
      ) : tab === 'sessions' ? (
        bookings.length === 0 ? (
          <Empty
            icon="calendar-outline"
            title="No sessions yet"
            text="Find a tutor from the Home tab and book an online session."
            action={<Button title="Find tutors" small onPress={() => router.back()} />}
          />
        ) : (
          bookings.map((b) => <BookingCard key={b.id} booking={b} me={me} reviewed={reviewed.has(b.id)} onChange={load} />)
        )
      ) : orders.length === 0 ? (
        <Empty icon="bag-outline" title="No items yet" text="Books and calculators you buy or sell show up here." />
      ) : (
        orders.map((o) => <OrderCard key={o.id} order={o} me={me} reviewed={reviewed.has(o.id)} onChange={load} />)
      )}
    </Screen>
  );
}

function Person({ label, person }: { label: string; person?: Profile }) {
  return (
    <Row>
      <Avatar profile={person} size={30} />
      <Text variant="muted">
        {label} <Text style={{ fontFamily: font.bold }}>{fullName(person)}</Text>
      </Text>
    </Row>
  );
}

function Line({ icon, text, color = colors.muted }: { icon: IconName; text: string; color?: string }) {
  return (
    <Row>
      <Ionicons name={icon} size={16} color={color} />
      <Text variant="muted" style={{ flex: 1 }}>
        {text}
      </Text>
    </Row>
  );
}

function Notice({ icon, text, tone = 'warning' }: { icon: IconName; text: string; tone?: 'warning' | 'danger' }) {
  const fg = tone === 'danger' ? colors.danger : colors.warning;
  const bg = tone === 'danger' ? colors.dangerSoft : colors.warningSoft;
  return (
    <View style={{ backgroundColor: bg, borderRadius: 10, padding: 10, flexDirection: 'row', gap: 8 }}>
      <Ionicons name={icon} size={18} color={fg} />
      <Text style={{ color: fg, fontFamily: font.bold, flex: 1 }}>{text}</Text>
    </View>
  );
}

/** Runs one step (an update on the order or booking), then shows a message or the error. */
async function step(table: 'orders' | 'bookings', id: string, values: Record<string, unknown>, done: string, onChange: () => void) {
  const { data, error } = await supabase.from(table).update(values).eq('id', id).select('id');
  if (error) return notify('Something went wrong', error.message);
  // No error but nothing saved: the account signed in now isn't part of this one (for example, another tab
  // signed in to a different account), so the database skipped it.
  if (!data?.length) {
    notify('Nothing was saved', 'The account signed in now isn’t part of this. Refresh the page and check which account you’re using.');
    return onChange();
  }
  if (done) toast(done);
  onChange();
}

const NOW = () => new Date().toISOString();

function BookingCard({ booking: b, me, reviewed, onChange }: { booking: Booking; me: Profile; reviewed: boolean; onChange: () => void }) {
  const isTutor = b.tutor_id === me.id;
  const other = isTutor ? b.student : b.tutor;
  const now = useNow();
  const minutesToStart = (new Date(b.starts_at).getTime() - now) / 60000;
  const started = minutesToStart <= 0;
  const paid = b.status === 'paid';
  const tutorDone = !!b.delivered_at;
  const studentDone = !!b.received_at;
  const confirmed = tutorDone || studentDone;
  const requested = paid && !!b.cancel_requested_at;
  const answerBy = requested ? new Date(b.cancel_requested_at!).getTime() + SESSION_CANCEL_ANSWER_MIN * 60000 : 0;
  const onPasa = !b.meeting_link; // older bookings kept a Zoom / Meet / Teams link
  const where = onPasa ? `Online on PASA (${MEET_PLATFORM})` : `Online via ${b.platform}`;
  // "Meet now" opens 15 minutes before the start and stays until an hour after the planned end.
  const meetOpen = paid && !!b.meeting_code && minutesToStart <= 15 && minutesToStart > -(b.duration_min + 60);
  const startsSoon = paid && !requested && minutesToStart <= 60 && minutesToStart > -b.duration_min;

  const status = requested
    ? { label: 'Cancellation requested', tone: 'yellow' as const }
    : paid && tutorDone && !studentDone
      ? { label: isTutor ? 'Waiting for student' : 'Tutor confirmed · your turn', tone: 'blue' as const }
      : paid && studentDone && !tutorDone
        ? { label: isTutor ? 'Student confirmed · your turn' : 'Waiting for tutor', tone: 'blue' as const }
        : BOOKING_STATUS[b.status];

  const set = (values: Record<string, unknown>, done = '') => step('bookings', b.id, values, done, onChange);

  const cancelDirect = async () => {
    const refund = paid ? ` ${other?.first_name}'s payment will be refunded.` : '';
    const title = isTutor && b.status === 'requested' ? 'Decline this request?' : 'Cancel this session?';
    if (await confirm(title, `${b.subject} on ${dateTime(b.starts_at)}.${refund}`, 'Cancel session')) set({ status: 'cancelled' }, 'Session cancelled');
  };

  return (
    <Card style={{ gap: 10 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Badge label={isTutor ? 'You are tutoring' : 'You are learning'} tone={isTutor ? 'green' : 'blue'} />
        <Badge label={status.label} tone={status.tone} />
      </Row>
      <Text variant="title">{b.subject}</Text>
      <Person label={isTutor ? 'Student:' : 'Tutor:'} person={other} />
      <Line icon="time-outline" text={`${dateTime(b.starts_at)} · ${b.duration_min} min`} />
      <Line icon="videocam-outline" text={where} />
      <Line
        icon="cash-outline"
        text={isTutor ? `You earn ${peso(takeHome(b))}${b.fee_on_top === false ? ` (after PASA’s ${peso(b.fee)} commission)` : ''}` : `${peso(paidTotal(b))} total`}
      />
      {!!b.notes && <Text variant="muted">“{b.notes}”</Text>}
      {tutorDone && <Line icon="checkmark-circle" color={colors.success} text={`Tutor confirmed the session · ${dateTime(b.delivered_at!)}`} />}
      {studentDone && <Line icon="checkmark-circle" color={colors.success} text={`Student marked it done · ${dateTime(b.received_at!)}`} />}

      {requested && (
        <Notice
          icon="alert-circle-outline"
          text={
            isTutor
              ? `${other?.first_name} asked to cancel. Answer by ${clock(answerBy)}, or it's cancelled and refunded automatically.`
              : `You asked to cancel. ${other?.first_name} has until ${clock(answerBy)} to answer, or it's cancelled and refunded automatically.`
          }
        />
      )}
      {startsSoon && <Notice icon="alarm-outline" text={`${started ? 'Happening now' : `Starts in ${Math.ceil(minutesToStart)} min`} · ${where}`} />}
      {paid && onPasa && !meetOpen && !confirmed && minutesToStart > 15 && (
        <Text variant="muted">“Meet now” opens here 15 minutes before the session.</Text>
      )}

      <Row style={{ flexWrap: 'wrap' }}>
        {meetOpen && onPasa && <Button title="Meet now" small icon="videocam" onPress={() => openMeet(b.meeting_code, isTutor ? 'tutor' : 'student')} />}
        {paid && !onPasa && <Button title={`Join ${b.platform}`} small icon="videocam" onPress={() => Linking.openURL(b.meeting_link)} />}

        {/* The tutor answers a request */}
        {isTutor && b.status === 'requested' && (
          <>
            <Button title="Accept" small icon="checkmark" onPress={() => set({ status: 'accepted' }, 'Accepted. The student was asked to pay.')} />
            <Button
              title="Decline"
              small
              variant="danger"
              onPress={async () => {
                if (await confirm('Decline this request?', `${other?.first_name} will be told you can't make it.`, 'Decline')) set({ status: 'declined' });
              }}
            />
          </>
        )}
        {!isTutor && b.status === 'accepted' && (
          <Button title="Pay now" small icon="wallet-outline" onPress={() => router.push({ pathname: '/checkout', params: { type: 'booking', id: b.id } })} />
        )}

        {/* The tutor answers a cancellation request */}
        {isTutor && requested && (
          <>
            <Button
              title="Accept cancellation"
              small
              variant="danger"
              onPress={async () => {
                if (await confirm('Accept the cancellation?', `The session is cancelled and ${other?.first_name} is refunded.`, 'Accept')) set({ status: 'cancelled' }, 'Session cancelled');
              }}
            />
            <Button title="Decline cancellation" small variant="outline" onPress={() => set({ cancel_requested_at: null }, 'The session goes ahead')} />
          </>
        )}
        {!isTutor && requested && (
          <Button title="Withdraw request" small variant="outline" onPress={() => set({ cancel_requested_at: null }, 'Request withdrawn. The session goes ahead.')} />
        )}

        {/* After the start, both confirm the session took place */}
        {isTutor && paid && !tutorDone && started && (
          <Button
            title="Confirm session complete"
            small
            icon="checkmark-circle-outline"
            onPress={async () => {
              if (await confirm('Session took place?', 'Only confirm after you tutored the student. Neither of you can cancel after this.', 'Yes, completed'))
                set({ delivered_at: NOW() }, studentDone ? 'Session completed. Your pay is in your wallet.' : 'Confirmed. The student was asked to confirm too.');
            }}
          />
        )}
        {!isTutor && paid && !studentDone && started && (
          <Button
            title="Session done"
            small
            icon="checkmark-done"
            onPress={async () => {
              if (await confirm('Mark the session as done?', `${peso(takeHome(b))} is released to ${other?.first_name} once you both confirm. You can't cancel after this.`, 'Yes, done'))
                set({ received_at: NOW() }, tutorDone ? 'Session completed. Thanks!' : 'Marked as done. The tutor was asked to confirm too.');
            }}
          />
        )}
        {!isTutor && paid && !requested && !confirmed && (
          <Button title="Extend +30 min" small variant="outline" onPress={() => router.push({ pathname: '/checkout', params: { type: 'extend', id: b.id } })} />
        )}
        {!isTutor && paid && confirmed && other && (
          <Button
            title="Report a problem"
            small
            variant="outline"
            icon="flag-outline"
            onPress={() => router.push({ pathname: '/report', params: { type: 'user', id: other.id } })}
          />
        )}
        {b.status === 'completed' && !reviewed && other && (
          <Button
            title={`Rate ${other.first_name}`}
            small
            icon="star-outline"
            onPress={() =>
              router.push({ pathname: '/review', params: { refType: 'booking', refId: b.id, userId: other.id, role: isTutor ? 'student' : 'tutor' } })
            }
          />
        )}
        {other && ['requested', 'accepted', 'paid'].includes(b.status) && (
          <Button title="Message" small variant="outline" icon="chatbubble-outline" onPress={() => openChat(other.id)} />
        )}

        {/* Cancelling: the student cancels until they pay, then can only ask; the tutor can cancel until it's confirmed */}
        {!isTutor && ['requested', 'accepted'].includes(b.status) && <Button title="Cancel" small variant="ghost" onPress={cancelDirect} />}
        {!isTutor && paid && !requested && !confirmed && minutesToStart > CANCEL_CUTOFF_MIN && (
          <Button
            title="Request cancellation"
            small
            variant="ghost"
            onPress={async () => {
              if (
                await confirm(
                  'Ask to cancel?',
                  `${other?.first_name} has ${SESSION_CANCEL_ANSWER_MIN} minutes to accept or decline. If they don't answer, it's cancelled and you're refunded.`,
                  'Request cancellation',
                )
              )
                set({ cancel_requested_at: NOW() }, 'Cancellation requested');
            }}
          />
        )}
        {isTutor && ['accepted', 'paid'].includes(b.status) && !requested && !confirmed && (
          <Button title="Cancel session" small variant="ghost" onPress={cancelDirect} />
        )}
      </Row>
    </Card>
  );
}

function OrderCard({ order: o, me, reviewed, onChange }: { order: Order; me: Profile; reviewed: boolean; onChange: () => void }) {
  const isSeller = o.seller_id === me.id;
  const other = isSeller ? o.buyer : o.seller;
  const open = o.status === 'paid';
  const accepted = !!o.accepted_at;
  const delivered = !!o.delivered_at;
  const received = !!o.received_at;
  const handedOver = delivered || received;
  const requested = open && !!o.cancel_requested_at;
  const answerBy = requested ? new Date(o.cancel_requested_at!).getTime() + ORDER_CANCEL_ANSWER_MIN * 60000 : 0;

  const status = !open
    ? ORDER_STATUS[o.status]
    : requested
      ? { label: 'Cancellation requested', tone: 'yellow' as const }
      : !accepted
        ? { label: isSeller ? 'New order · accept or decline' : 'Paid · waiting for seller', tone: 'yellow' as const }
        : delivered && !received
          ? { label: isSeller ? 'Delivered · waiting for buyer' : 'Delivered · confirm you got it', tone: 'blue' as const }
          : received && !delivered
            ? { label: isSeller ? 'Buyer got it · your turn' : 'Received · waiting for seller', tone: 'blue' as const }
            : ORDER_STATUS.paid;

  const set = (values: Record<string, unknown>, done = '') => step('orders', o.id, values, done, onChange);

  return (
    <Card style={{ gap: 10 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Badge label={isSeller ? 'Sold' : 'Bought'} tone={isSeller ? 'green' : 'blue'} />
        <Badge label={status.label} tone={status.tone} />
      </Row>
      <Text variant="title" onPress={() => router.push(`/listing/${o.listing_id}`)}>
        {o.listing?.title}
      </Text>
      <Person label={isSeller ? 'Buyer:' : 'Seller:'} person={other} />
      <Line icon="chatbubbles-outline" text="Coordinate the handover via chat" />
      <Line
        icon="cash-outline"
        text={isSeller ? `You earn ${peso(takeHome(o))}${o.fee_on_top === false ? ` (after PASA’s ${peso(o.fee)} commission)` : ''}` : `${peso(paidTotal(o))} total`}
      />
      {accepted && <Line icon="checkmark-circle" color={colors.success} text={`Seller accepted · ${dateTime(o.accepted_at!)}`} />}
      {delivered && <Line icon="checkmark-circle" color={colors.success} text={`Seller confirmed delivery · ${dateTime(o.delivered_at!)}`} />}
      {received && <Line icon="checkmark-circle" color={colors.success} text={`Buyer received it · ${dateTime(o.received_at!)}`} />}

      {requested && (
        <Notice
          icon="alert-circle-outline"
          text={
            isSeller
              ? `${other?.first_name} asked to cancel. Answer by ${clock(answerBy)}, or it's cancelled and refunded automatically.`
              : `You asked to cancel. ${other?.first_name} has until ${clock(answerBy)} to answer, or it's cancelled and refunded automatically.`
          }
        />
      )}

      <Row style={{ flexWrap: 'wrap' }}>
        {/* The seller accepts or declines a new order */}
        {isSeller && open && !accepted && !handedOver && (
          <>
            <Button title="Accept order" small icon="checkmark" onPress={() => set({ accepted_at: NOW() }, 'Order accepted. Coordinate the handover via chat.')} />
            <Button
              title="Decline"
              small
              variant="danger"
              onPress={async () => {
                if (await confirm('Decline this order?', `${other?.first_name} is refunded and the item is listed again.`, 'Decline order')) set({ status: 'declined' });
              }}
            />
          </>
        )}

        {/* The seller answers a cancellation request */}
        {isSeller && requested && (
          <>
            <Button
              title="Accept cancellation"
              small
              variant="danger"
              onPress={async () => {
                if (await confirm('Accept the cancellation?', `${other?.first_name} is refunded and the item is listed again.`, 'Accept')) set({ status: 'cancelled' }, 'Order cancelled');
              }}
            />
            <Button title="Decline cancellation" small variant="outline" onPress={() => set({ cancel_requested_at: null }, 'The order goes ahead')} />
          </>
        )}
        {!isSeller && requested && (
          <Button title="Withdraw request" small variant="outline" onPress={() => set({ cancel_requested_at: null }, 'Request withdrawn. The order goes ahead.')} />
        )}

        {/* Both confirm the handover */}
        {isSeller && open && accepted && !delivered && !requested && (
          <Button
            title="Delivery confirmed"
            small
            icon="cube-outline"
            onPress={async () => {
              if (await confirm('Item handed over?', 'Only confirm after the buyer has the item. Neither of you can cancel after this.', 'Yes, delivered'))
                set({ delivered_at: NOW() }, received ? 'Order completed. Your pay is in your wallet.' : 'Delivery confirmed. The buyer was asked to confirm too.');
            }}
          />
        )}
        {!isSeller && open && accepted && !received && (
          <Button
            title="I received it"
            small
            icon="checkmark-done"
            onPress={async () => {
              if (await confirm('Got the item?', `${peso(takeHome(o))} is released to ${other?.first_name} once you both confirm. You can't cancel after this.`, 'Yes, received'))
                set({ received_at: NOW() }, delivered ? 'Order completed. Thanks!' : 'Thanks! The seller was asked to confirm too.');
            }}
          />
        )}
        {o.status === 'completed' && !reviewed && other && (
          <Button
            title={`Rate ${other.first_name}`}
            small
            icon="star-outline"
            onPress={() => router.push({ pathname: '/review', params: { refType: 'order', refId: o.id, userId: other.id, role: isSeller ? 'buyer' : 'seller' } })}
          />
        )}
        {other && open && <Button title="Message" small variant="outline" icon="chatbubble-outline" onPress={() => openChat(other.id)} />}
        {!isSeller && open && handedOver && other && (
          <Button
            title="Report a problem"
            small
            variant="outline"
            icon="flag-outline"
            onPress={() => router.push({ pathname: '/report', params: { type: 'user', id: other.id } })}
          />
        )}

        {/* Cancelling: the buyer cancels until the seller accepts, then can only ask; the seller can cancel until the handover */}
        {!isSeller && open && !accepted && !handedOver && (
          <Button
            title="Cancel order"
            small
            variant="ghost"
            onPress={async () => {
              if (await confirm('Cancel this order?', 'Your payment is refunded and the item is listed again.', 'Cancel order')) set({ status: 'cancelled' }, 'Order cancelled');
            }}
          />
        )}
        {!isSeller && open && accepted && !handedOver && !requested && (
          <Button
            title="Request cancellation"
            small
            variant="ghost"
            onPress={async () => {
              if (
                await confirm(
                  'Ask to cancel?',
                  `${other?.first_name} has ${ORDER_CANCEL_ANSWER_MIN / 60} hour to accept or decline. If they don't answer, it's cancelled and you're refunded.`,
                  'Request cancellation',
                )
              )
                set({ cancel_requested_at: NOW() }, 'Cancellation requested');
            }}
          />
        )}
        {isSeller && open && accepted && !handedOver && !requested && (
          <Button
            title="Cancel order"
            small
            variant="ghost"
            onPress={async () => {
              if (await confirm('Cancel this order?', `${other?.first_name} is refunded and the item is listed again.`, 'Cancel order')) set({ status: 'cancelled' }, 'Order cancelled');
            }}
          />
        )}
      </Row>
    </Card>
  );
}
