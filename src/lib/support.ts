import { useEffect, useState } from 'react';
import { supabase } from './supabase';

// "PASA Support" is a chat with the PASA team's account (the first admin, see support_user_id() in schema.sql).
let cached: Promise<string | null> | null = null;

export function getSupportId() {
  cached ??= Promise.resolve(supabase.rpc('support_user_id')).then(({ data, error }) => {
    if (error) cached = null; // try again next time (e.g. the database wasn't updated yet)
    return (data as string | null) ?? null;
  });
  return cached;
}

/** The PASA team's user id, or null while loading or if there's no admin yet. */
export function useSupportId() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getSupportId().then((v) => alive && setId(v));
    return () => {
      alive = false;
    };
  }, []);
  return id;
}

export const SUPPORT_NAME = 'PASA Support';
