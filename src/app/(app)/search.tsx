import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Name } from '@/components/Name';
import { PostCard } from '@/components/PostCard';
import { Screen } from '@/components/Screen';
import { Avatar, Button, Chip, Empty, Field, Loading, Text } from '@/components/ui';
import { notify } from '@/lib/actions';
import { useMe } from '@/lib/auth';
import { peso, yearLabel } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { toast } from '@/lib/toast';
import type { Post, Profile } from '@/lib/types';
import { colors, elevation, font, radius, space, themed } from '@/theme';

type Tab = 'all' | 'tutors' | 'people' | 'posts';
type Link = 'none' | 'sent' | 'received' | 'connected';

const TABS: { key: Tab; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'all', label: 'All', icon: 'search-outline' },
  { key: 'tutors', label: 'Tutors', icon: 'school-outline' },
  { key: 'people', label: 'Students', icon: 'people-outline' },
  { key: 'posts', label: 'Posts', icon: 'newspaper-outline' },
];
const SUGGESTIONS = ['Accounting', 'Architecture', 'Calculus', 'Programming', 'Nursing', 'Statistics', 'Physics', 'AutoCAD'];
const POST_SELECT = '*, author:profiles!posts_author_id_fkey(*), comments(count)';

// Characters that would break a PostgREST filter are dropped from the search text.
const clean = (s: string) => s.replace(/[%,()*\\:"']/g, ' ').trim();
const matches = (q: string, ...fields: (string | null | undefined)[]) => fields.some((f) => !!f && f.toLowerCase().includes(q.toLowerCase()));

// Search PASA: tutors by subject or name (e.g. "accounting", "architecture"), students to connect with, and posts.
export default function Search() {
  const { me } = useMe();
  const [text, setText] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  // Results, with the search text they're for (so a newer search shows as loading until its results arrive).
  const [res, setRes] = useState<{ q: string; tutors: Profile[]; people: Profile[]; posts: Post[] }>({ q: '', tutors: [], people: [], posts: [] });
  const [links, setLinks] = useState<Record<string, Link>>({});
  const q = clean(text);
  const busy = q.length >= 2 && res.q !== q;
  const { tutors, people, posts } = res;
  const setPosts = (f: (ps: Post[]) => Post[]) => setRes((r) => ({ ...r, posts: f(r.posts) }));

  useEffect(() => {
    if (q.length < 2) return;
    let alive = true;
    const t = setTimeout(async () => {
      const like = `%${q}%`;
      const [tu, pe, po, co] = await Promise.all([
        // Tutors are few, so their subjects (a list) are matched here.
        supabase.from('profiles').select('*').eq('is_tutor', true).neq('id', me.id).limit(300),
        supabase
          .from('profiles')
          .select('*')
          .neq('id', me.id)
          .or(`first_name.ilike.${like},last_name.ilike.${like},program.ilike.${like},school.ilike.${like}`)
          .limit(30),
        supabase.from('posts').select(POST_SELECT).or(`body.ilike.${like},subject.ilike.${like}`).order('created_at', { ascending: false }).limit(30),
        supabase.from('connections').select('follower_id, following_id, status').or(`follower_id.eq.${me.id},following_id.eq.${me.id}`),
      ]);
      if (!alive) return;
      const next: Record<string, Link> = {};
      for (const c of co.data ?? []) {
        const other = c.follower_id === me.id ? c.following_id : c.follower_id;
        next[other] = c.status === 'accepted' ? 'connected' : c.follower_id === me.id ? 'sent' : 'received';
      }
      setLinks(next);
      setRes({
        q,
        tutors: ((tu.data as Profile[]) ?? []).filter((p) =>
          matches(q, p.first_name, p.last_name, p.program, p.school, p.tutor_about, (p.tutor_subjects ?? []).join(' ')),
        ),
        people: (pe.data as Profile[]) ?? [],
        posts: (po.data as Post[]) ?? [],
      });
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, me.id]);

  const connect = async (p: Profile) => {
    const link = links[p.id] ?? 'none';
    if (link === 'connected' || link === 'sent') return router.push(`/user/${p.id}`);
    setLinks((l) => ({ ...l, [p.id]: link === 'received' ? 'connected' : 'sent' }));
    const { error } =
      link === 'received'
        ? await supabase.from('connections').update({ status: 'accepted' }).eq('follower_id', p.id).eq('following_id', me.id)
        : await supabase.from('connections').insert({ follower_id: me.id, following_id: p.id });
    if (error) {
      setLinks((l) => ({ ...l, [p.id]: link }));
      return notify('Something went wrong', error.message);
    }
    toast(link === 'received' ? `You're now connected with ${p.first_name}` : `Connection request sent to ${p.first_name}`);
  };

  const showTutors = tab === 'all' || tab === 'tutors';
  const showPeople = tab === 'all' || tab === 'people';
  const showPosts = tab === 'all' || tab === 'posts';
  const limit = (n: number) => (tab === 'all' ? n : 100);
  const nothing = !busy && q.length >= 2 && ![showTutors && tutors.length, showPeople && people.length, showPosts && posts.length].some(Boolean);

  return (
    <Screen back title="Search">
      <Field
        placeholder="Accounting, architecture, a name…"
        value={text}
        onChangeText={setText}
        icon="search-outline"
        autoFocus
        autoCapitalize="none"
        returnKeyType="search"
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {TABS.map((t) => (
          <Chip key={t.key} label={t.label} icon={t.icon} selected={tab === t.key} onPress={() => setTab(t.key)} />
        ))}
      </ScrollView>

      {q.length < 2 ? (
        <View style={{ gap: 10 }}>
          <Text variant="label">Try</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {SUGGESTIONS.map((s) => (
              <Chip key={s} label={s} onPress={() => setText(s)} />
            ))}
          </View>
          <Text variant="muted">Find tutors by subject or course, classmates to connect with, and posts asking for help.</Text>
        </View>
      ) : busy ? (
        <Loading />
      ) : nothing ? (
        <Empty icon="search-outline" title={`Nothing for “${q}”`} text="Try a subject, a course like Accountancy, or someone's name." />
      ) : (
        <>
          {showTutors && tutors.length > 0 && (
            <Section title="Tutors" count={tutors.length} more={tab === 'all' && tutors.length > 3} onMore={() => setTab('tutors')}>
              {tutors.slice(0, limit(3)).map((p) => (
                <Pressable key={p.id} onPress={() => router.push(`/user/${p.id}`)} style={styles.row}>
                  <Avatar profile={p} size={48} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Name profile={p} />
                    <Text variant="muted" numberOfLines={1}>
                      {(p.tutor_subjects ?? []).join(' · ')}
                    </Text>
                    <Text style={{ fontFamily: font.bold, color: colors.primaryDark }}>
                      {peso(p.tutor_rate)}/hr<Text variant="muted"> · Online</Text>
                    </Text>
                  </View>
                  <Button title="Book" small onPress={() => router.push(`/book/${p.id}`)} />
                </Pressable>
              ))}
            </Section>
          )}
          {showPeople && people.length > 0 && (
            <Section title="Students" count={people.length} more={tab === 'all' && people.length > 4} onMore={() => setTab('people')}>
              {people.slice(0, limit(4)).map((p) => {
                const link = links[p.id] ?? 'none';
                return (
                  <Pressable key={p.id} onPress={() => router.push(`/user/${p.id}`)} style={styles.row}>
                    <Avatar profile={p} size={48} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Name profile={p} />
                      <Text variant="muted" numberOfLines={1}>
                        {yearLabel(p.year_level)} · {p.program}
                      </Text>
                      <Text variant="muted" numberOfLines={1} style={{ fontSize: 12.5 }}>
                        {p.school}
                      </Text>
                    </View>
                    <Button
                      title={link === 'connected' ? 'Connected' : link === 'sent' ? 'Requested' : link === 'received' ? 'Accept' : 'Connect'}
                      icon={link === 'connected' ? 'checkmark' : link === 'sent' ? 'time-outline' : 'person-add-outline'}
                      small
                      variant={link === 'none' || link === 'received' ? 'primary' : 'outline'}
                      onPress={() => connect(p)}
                    />
                  </Pressable>
                );
              })}
            </Section>
          )}
          {showPosts && posts.length > 0 && (
            <Section title="Posts" count={posts.length} more={tab === 'all' && posts.length > 3} onMore={() => setTab('posts')}>
              {posts.slice(0, limit(3)).map((p) => (
                <PostCard key={p.id} post={p} onRemove={(id) => setPosts((ps) => ps.filter((x) => x.id !== id))} />
              ))}
            </Section>
          )}
        </>
      )}
    </Screen>
  );
}

function Section({ title, count, more, onMore, children }: { title: string; count: number; more: boolean; onMore: () => void; children: React.ReactNode }) {
  return (
    <View style={{ gap: space(3) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="label">
          {title} ({count})
        </Text>
        {more && (
          <Pressable onPress={onMore} hitSlop={8}>
            <Text style={{ color: colors.primary, fontFamily: font.bold }}>See all</Text>
          </Pressable>
        )}
      </View>
      {children}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      padding: space(3),
      ...elevation(),
    },
  }),
);
