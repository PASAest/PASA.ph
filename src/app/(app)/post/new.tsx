import { router } from 'expo-router';
import { useState } from 'react';
import { POST_TYPES } from '@/components/PostCard';
import { Screen } from '@/components/Screen';
import { SelectField } from '@/components/SelectField';
import { Button, Field, Text } from '@/components/ui';
import { SUBJECTS } from '@/config';
import { notify } from '@/lib/actions';
import { useMe } from '@/lib/auth';
import { dateTime, peso, restrictedUntil } from '@/lib/format';
import { checkText } from '@/lib/moderation';
import { useSettings } from '@/lib/settings';
import { supabase } from '@/lib/supabase';
import type { PostType } from '@/lib/types';

const TYPES: PostType[] = ['need_tutor', 'offer_tutoring', 'general'];
const PROMPTS: Record<PostType, string> = {
  need_tutor: 'e.g. Need help with Cost Accounting (job order costing) before Friday\'s quiz. Free Thu 3–5pm.',
  offer_tutoring: 'e.g. Dean\'s lister, can teach FAR and Cost Accounting. Available MWF afternoons at the library.',
  general: 'Share an announcement, tip, or question with your campus…',
};

const HINTS: Record<PostType, string> = {
  need_tutor: 'Ask classmates to help you with a subject',
  offer_tutoring: 'Let students know you can teach a subject',
  general: 'Announcements, tips and questions',
};

// 3a · Create post
export default function NewPost() {
  const { me } = useMe();
  const { settings } = useSettings();
  const [type, setType] = useState<PostType>('need_tutor');
  const [subject, setSubject] = useState<string | null>(null);
  const [budget, setBudget] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const tutoring = type !== 'general';

  const submit = async () => {
    const until = restrictedUntil(me);
    if (type === 'offer_tutoring' && until) {
      return notify('Your account is restricted', `After 4 warnings, you can't offer tutoring until ${dateTime(until)}.`);
    }
    if (tutoring && !subject) return notify('Pick a subject');
    if (tutoring && budget && Number(budget) < settings.min_tutor_rate) {
      return notify('Rate too low', `The minimum is ${peso(settings.min_tutor_rate)} per hour. Leave it blank if you're not sure.`);
    }
    if (body.trim().length < 10) return notify('Tell us a bit more', 'Write at least 10 characters.');
    const check = checkText(body);
    if (!check.ok) return notify('Post not published', check.reason);
    setSaving(true);
    const { error } = await supabase.from('posts').insert({
      author_id: me.id,
      type,
      subject: tutoring ? subject : '',
      body: body.trim(),
      budget: tutoring && budget ? Number(budget) : null,
    });
    setSaving(false);
    if (error) return notify('Could not post', error.message);
    router.back();
  };

  return (
    <Screen back title="Create post" footer={<Button title="Post" onPress={submit} loading={saving} />}>
      <SelectField
        label="What kind of post?"
        value={type}
        onChange={setType}
        options={TYPES.map((t) => ({ value: t, label: POST_TYPES[t].label, icon: POST_TYPES[t].icon, hint: HINTS[t] }))}
      />
      {tutoring && (
        <SelectField
          label="Subject"
          icon="book-outline"
          placeholder="Choose a subject"
          searchable
          value={subject}
          onChange={setSubject}
          options={SUBJECTS.map((s) => ({ value: s, label: s }))}
        />
      )}
      {tutoring && (
        <Field
          label={`${type === 'need_tutor' ? 'Budget' : 'Your rate'} per hour (optional, minimum ${peso(settings.min_tutor_rate)})`}
          placeholder={`₱${settings.min_tutor_rate}`}
          value={budget}
          onChangeText={(v) => setBudget(v.replace(/\D/g, ''))}
          keyboardType="number-pad"
          icon="cash-outline"
        />
      )}
      <Field label="Details" placeholder={PROMPTS[type]} value={body} onChangeText={setBody} multiline maxLength={1000} />
      <Text variant="muted">Keep it respectful. Posts with harsh or flirtatious words are blocked.</Text>
    </Screen>
  );
}
