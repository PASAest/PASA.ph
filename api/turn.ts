// GET /api/turn?code=<meeting code>
// Relay (TURN) servers for PASA Meet. On mobile data and on many school or home Wi-Fi networks, two phones can't
// reach each other directly, so the call goes through a relay instead. Runs on Vercel, so the TURN key never
// reaches the browser.
//
// Vercel → Project → Settings → Environment Variables, then redeploy:
//   CLOUDFLARE_TURN_KEY_ID, CLOUDFLARE_TURN_KEY_API_TOKEN   (Cloudflare dashboard → Realtime → TURN Server → Create)
// or, for another TURN provider with fixed credentials:
//   TURN_URLS (comma-separated, e.g. turn:relay.example.com:3478), TURN_USERNAME, TURN_CREDENTIAL
// With neither set, calls still work wherever a direct connection is possible.

type IceServer = { urls: string | string[]; username?: string; credential?: string };

const TTL_SECONDS = 6 * 60 * 60; // longer than any session, extensions included
const env = process.env as Record<string, string | undefined>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// Only a real, paid session gets relay servers, so the link can't be used to spend PASA's relay allowance.
async function paidSession(code: string) {
  const url = env.EXPO_PUBLIC_SUPABASE_URL;
  const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return true; // can't check without the project's settings
  const r = await fetch(`${url}/rest/v1/rpc/meeting_info`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!r.ok) return false;
  const rows = (await r.json()) as { status: string }[];
  return rows[0]?.status === 'paid';
}

async function cloudflare(keyId: string, token: string): Promise<IceServer[]> {
  const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: TTL_SECONDS }),
  });
  if (!r.ok) throw new Error(`Cloudflare TURN answered ${r.status}`);
  const { iceServers } = (await r.json()) as { iceServers: IceServer[] };
  // Browsers refuse port 53, and trying it only slows the connection down.
  return iceServers.map((s) => ({ ...s, urls: [s.urls].flat().filter((u) => !/:53(\?|$)/.test(u)) }));
}

export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get('code') ?? '';
  if (!(await paidSession(code))) return json({ iceServers: [] }, 404);

  const { CLOUDFLARE_TURN_KEY_ID, CLOUDFLARE_TURN_KEY_API_TOKEN, TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL } = env;
  try {
    if (CLOUDFLARE_TURN_KEY_ID && CLOUDFLARE_TURN_KEY_API_TOKEN) {
      return json({ iceServers: await cloudflare(CLOUDFLARE_TURN_KEY_ID, CLOUDFLARE_TURN_KEY_API_TOKEN) });
    }
    if (TURN_URLS) {
      const urls = TURN_URLS.split(',').map((u) => u.trim()).filter(Boolean);
      return json({ iceServers: [{ urls, username: TURN_USERNAME, credential: TURN_CREDENTIAL }] });
    }
    return json({ iceServers: [] });
  } catch (e) {
    console.error(e);
    return json({ iceServers: [] }, 502);
  }
}
