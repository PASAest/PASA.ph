import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { confirm, notify } from '@/lib/actions';
import { useAuth } from '@/lib/auth';
import { peso, timeAgo, yearLabel } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { toast } from '@/lib/toast';
import type { Post } from '@/lib/types';
import { colors, space, themed } from '@/theme';
import { MenuSheet, type MenuItem } from './MenuSheet';
import { Avatar, Badge, Card, Row, Text } from './ui';
import { Name } from './Name';

export const POST_TYPES = {
  need_tutor: { label: 'Needs a tutor', tone: 'yellow', icon: 'help-buoy-outline' },
  offer_tutoring: { label: 'Offering tutoring', tone: 'green', icon: 'school-outline' },
  general: { label: 'General', tone: 'blue', icon: 'chatbubble-ellipses-outline' },
} as const;

/**
 * A feed post. In the feed (not `full`), the ••• button opens: Not interested / Report for other people's posts,
 * Boost / Delete for your own. `onRemove` takes the post out of the list right away.
 */
export function PostCard({ post, full, onRemove }: { post: Post; full?: boolean; onRemove?: (id: string) => void }) {
  const { session } = useAuth();
  const [menu, setMenu] = useState(false);
  const type = POST_TYPES[post.type];
  const boosted = post.boosted_until && new Date(post.boosted_until) > new Date();
  const commentCount = post.comments?.[0]?.count ?? 0;
  const mine = post.author_id === session?.user.id;

  const notInterested = async () => {
    onRemove?.(post.id);
    const { error } = await supabase.from('hidden_posts').upsert({ user_id: session!.user.id, post_id: post.id });
    if (error) return notify('Could not hide the post', error.message);
    toast('Got it. You won’t see this post again.');
  };
  const items: MenuItem[] = mine
    ? [
        { label: 'Boost this post', icon: 'flash-outline', onPress: () => router.push({ pathname: '/plus', params: { boost: 'post', id: post.id } }) },
        {
          label: 'Delete post',
          icon: 'trash-outline',
          danger: true,
          onPress: async () => {
            if (!(await confirm('Delete this post?', 'This cannot be undone.', 'Delete'))) return;
            const { error } = await supabase.from('posts').delete().eq('id', post.id);
            if (error) return notify('Could not delete', error.message);
            onRemove?.(post.id);
          },
        },
      ]
    : [
        { label: 'Not interested', icon: 'eye-off-outline', onPress: notInterested },
        { label: 'Report post', icon: 'flag-outline', onPress: () => router.push({ pathname: '/report', params: { type: 'post', id: post.id } }) },
      ];

  return (
    <>
      <Card onPress={full ? undefined : () => router.push(`/post/${post.id}`)} style={{ gap: space(3) }}>
        <Row>
          <Pressable onPress={() => router.push(`/user/${post.author_id}`)} accessibilityLabel="View profile">
            <Avatar profile={post.author} size={42} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Name profile={post.author} variant="label" />
            <Text variant="muted" style={{ fontSize: 12 }}>
              {post.author ? `${yearLabel(post.author.year_level)} · ${post.author.program}` : ''} · {timeAgo(post.created_at)}
            </Text>
          </View>
          {boosted && <Badge label="Boosted" tone="yellow" icon="flash" />}
          {!full && !!session && (
            <Pressable onPress={() => setMenu(true)} hitSlop={10} accessibilityLabel="More options" style={styles.more}>
              <Ionicons name="ellipsis-horizontal" size={20} color={colors.muted} />
            </Pressable>
          )}
        </Row>
        <Row style={{ flexWrap: 'wrap' }}>
          <Badge label={type.label} tone={type.tone} icon={type.icon} />
          {!!post.subject && <Badge label={post.subject} tone="gray" />}
          {post.budget != null && <Badge label={`${peso(post.budget)}/hr`} tone="gray" icon="cash-outline" />}
        </Row>
        <Text numberOfLines={full ? undefined : 5} style={{ lineHeight: 21 }}>
          {post.body}
        </Text>
        {!full && (
          <Row style={styles.footer}>
            <Ionicons name="chatbubble-outline" size={16} color={colors.muted} />
            <Text variant="muted">{commentCount === 1 ? '1 comment' : `${commentCount} comments`}</Text>
          </Row>
        )}
      </Card>
      {/* Outside the card, so tapping a menu item doesn't also open the post. */}
      {!full && <MenuSheet visible={menu} onClose={() => setMenu(false)} items={items} />}
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  footer: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space(3) },
  more: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginRight: -6 },
}));
