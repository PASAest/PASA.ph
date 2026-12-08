import { Ionicons } from '@expo/vector-icons';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { router } from 'expo-router';
import { useEffect, useState, type CSSProperties } from 'react';
import { ActivityIndicator, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { Logo } from '@/components/Logo';
import { Text } from '@/components/ui';
import { dateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { font } from '@/theme';
import type { MeetCallProps } from './MeetCall';

// PASA Meet: the built-in one-on-one video call for a tutoring session ("Meet now").
// Video and sound go straight between the two browsers (WebRTC). Supabase Realtime only passes the short
// setup messages between them, on a channel named after the booking's private meeting code.

type Info = {
  subject: string;
  starts_at: string;
  duration_min: number;
  status: string;
  tutor_id: string;
  student_id: string;
  tutor_name: string;
  student_name: string;
};
type Phase = 'loading' | 'invalid' | 'closed' | 'lobby' | 'call' | 'left';
type Link = 'waiting' | 'connecting' | 'connected' | 'lost' | 'failed';
type Signal = { from: string; to: string | null; type: 'offer' | 'answer' | 'ice' | 'bye' | 'restart'; data?: unknown };
type Facing = 'user' | 'environment';

// Public STUN servers let the two browsers find a direct route to each other. On mobile data and many school or
// home Wi-Fi networks there isn't one, so relay (TURN) servers from /api/turn are added when the session opens.
const STUN: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];

const C = {
  bg: '#0B1722',
  panel: '#13263A',
  line: '#22384F',
  text: '#F3F7FB',
  muted: '#9DB0C3',
  sky: '#4FB3E8',
  red: '#E5484D',
  green: '#3DBE7A',
};

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const time = (d: Date) => d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
const mediaSupported = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

type Events = {
  link: (l: Link) => void;
  remote: (s: MediaStream | null) => void;
  peerName: (name: string) => void;
  crowded: (b: boolean) => void;
};

/**
 * One person's side of the call. The two sides find each other through Realtime presence; the one whose id sorts
 * first sends the offer, so they never both start at once. A new person (or a rejoin) gets a fresh connection.
 */
class Call {
  me = newId();
  pc: RTCPeerConnection | null = null;
  peer: string | null = null;
  ch: RealtimeChannel | null = null;
  local: MediaStream | null = null;
  screen: MediaStreamTrack | null = null;
  queued: RTCIceCandidateInit[] = [];
  ice: RTCIceServer[] = STUN;

  constructor(
    private code: string,
    private on: Events,
  ) {}

  private send(type: Signal['type'], data?: unknown) {
    const payload: Signal = { from: this.me, to: this.peer, type, data };
    this.ch?.send({ type: 'broadcast', event: 'signal', payload });
  }

  /** A fresh connection for a new (or returning) other person. */
  private reset() {
    this.pc?.close();
    this.queued = [];
    this.on.remote(null);
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    const stream = this.local;
    for (const kind of ['audio', 'video'] as const) {
      const track = kind === 'video' && this.screen ? this.screen : stream?.getTracks().find((t) => t.kind === kind);
      if (track && stream) pc.addTrack(track, stream);
      else pc.addTransceiver(kind, { direction: 'recvonly' }); // still receive what the other person sends
    }
    pc.onicecandidate = (e) => e.candidate && this.send('ice', e.candidate.toJSON());
    pc.ontrack = (e) => this.on.remote(e.streams[0] ?? new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'connected') this.on.link('connected');
      else if (st === 'disconnected') this.on.link('lost');
      else if (st === 'failed') {
        this.on.link('failed');
        if (this.peer && this.me < this.peer) this.offer(true); // the one who started tries a new route
      }
    };
    this.pc = pc;
  }

  private async offer(iceRestart = false) {
    const pc = this.pc;
    if (!pc) return;
    const o = await pc.createOffer({ iceRestart });
    await pc.setLocalDescription(o);
    this.send('offer', { type: o.type, sdp: o.sdp });
  }

  private async flush(pc: RTCPeerConnection) {
    for (const c of this.queued.splice(0)) await pc.addIceCandidate(c).catch(() => {});
  }

  private async onSignal(msg: Signal) {
    if (msg.from === this.me || (msg.to && msg.to !== this.me)) return;
    try {
      if (msg.type === 'offer') {
        if (msg.from !== this.peer) {
          this.peer = msg.from;
          this.reset();
        }
        const pc = this.pc!;
        this.on.link('connecting');
        await pc.setRemoteDescription(msg.data as RTCSessionDescriptionInit);
        await this.flush(pc);
        const a = await pc.createAnswer();
        await pc.setLocalDescription(a);
        this.send('answer', { type: a.type, sdp: a.sdp });
      } else if (msg.type === 'answer') {
        const pc = this.pc;
        if (msg.from !== this.peer || pc?.signalingState !== 'have-local-offer') return;
        await pc.setRemoteDescription(msg.data as RTCSessionDescriptionInit);
        await this.flush(pc);
      } else if (msg.type === 'ice') {
        if (msg.from !== this.peer) return;
        const pc = this.pc;
        if (pc?.remoteDescription) await pc.addIceCandidate(msg.data as RTCIceCandidateInit).catch(() => {});
        else this.queued.push(msg.data as RTCIceCandidateInit);
      } else if (msg.type === 'bye' && msg.from === this.peer) {
        this.peer = null;
        this.reset();
        this.on.link('waiting');
      } else if (msg.type === 'restart' && msg.from === this.peer && this.me < this.peer) {
        await this.offer(true);
      }
    } catch {
      this.on.link('failed');
    }
  }

  join(name: string) {
    this.me = newId();
    this.peer = null;
    this.reset();
    this.on.link('waiting');
    const ch = supabase.channel(`meet-${this.code}`, { config: { broadcast: { self: false }, presence: { key: this.me } } });
    ch.on('broadcast', { event: 'signal' }, ({ payload }) => this.onSignal(payload as Signal));
    ch.on('presence', { event: 'sync' }, () => {
      const state = ch.presenceState<{ name: string }>();
      const others = Object.keys(state)
        .filter((k) => k !== this.me)
        .sort();
      this.on.crowded(others.length > 1);
      const peer = others[0] ?? null;
      this.on.peerName(peer ? (state[peer]?.[0]?.name ?? '') : '');
      if (peer === this.peer) return;
      this.peer = peer;
      this.reset();
      if (!peer) return this.on.link('waiting');
      this.on.link('connecting');
      if (this.me < peer) this.offer();
    });
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') ch.track({ name });
    });
    this.ch = ch;
  }

  leave() {
    if (this.ch) {
      this.send('bye');
      this.ch.untrack();
      supabase.removeChannel(this.ch);
      this.ch = null;
    }
    this.pc?.close();
    this.pc = null;
    this.peer = null;
  }

  /** The camera and mic stream to send once the call starts. */
  attachMedia(stream: MediaStream) {
    this.local = stream;
  }

  /** Adds relay servers. A connection that's already open uses them the next time it reconnects. */
  setRelays(servers: RTCIceServer[]) {
    this.ice = [...STUN, ...servers];
    try {
      this.pc?.setConfiguration({ ...this.pc.getConfiguration(), iceServers: this.ice });
    } catch {}
  }

  /** Back on the page (a phone that switched apps can lose the connection): reconnect if it dropped. */
  resume() {
    const st = this.pc?.connectionState;
    if (!this.peer || (st !== 'disconnected' && st !== 'failed')) return;
    if (this.me < this.peer) this.offer(true);
    else this.send('restart'); // the one who started the call makes the new offer
  }

  /**
   * Switches between the front and back camera on a phone. Returns the new camera and mic stream and the camera that
   * actually opened (if the other one can't, the current one is reopened), or null if no camera could be opened.
   */
  async switchCamera(facing: Facing): Promise<{ stream: MediaStream; facing: Facing } | null> {
    const local = this.local;
    const old = local?.getVideoTracks()[0];
    if (!local || !old) return null;
    const enabled = old.enabled;
    old.stop(); // many phones can't open two cameras at once
    const open = async (f: Facing) =>
      (await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: f }, width: 1280, height: 720 } })).getVideoTracks()[0];
    let opened = facing;
    let track: MediaStreamTrack | null;
    try {
      track = await open(facing);
    } catch {
      opened = facing === 'user' ? 'environment' : 'user';
      track = await open(opened).catch(() => null);
    }
    if (!track) return null;
    track.enabled = enabled;
    if (!this.screen) await this.videoSender()?.replaceTrack(track);
    this.local = new MediaStream([...local.getAudioTracks(), track]);
    return { stream: this.local, facing: opened };
  }

  /** Turns everything off for good (closing the page). */
  stop() {
    this.leave();
    this.local?.getTracks().forEach((t) => t.stop());
    this.screen?.stop();
  }

  private videoSender() {
    return this.pc?.getSenders().find((s) => s.track?.kind === 'video');
  }

  /** Sends the screen instead of the camera. Returns the screen track, or null if the picker was closed. */
  async shareScreen(onEnded: () => void) {
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const track = s.getVideoTracks()[0];
      this.screen = track;
      await this.videoSender()?.replaceTrack(track);
      track.onended = onEnded;
      return track;
    } catch {
      return null;
    }
  }

  async stopShare() {
    await this.videoSender()?.replaceTrack(this.local?.getVideoTracks()[0] ?? null);
    this.screen?.stop();
    this.screen = null;
  }
}

export function MeetCall({ code, as }: MeetCallProps) {
  const { width } = useWindowDimensions();
  const narrow = width < 640;
  const [phase, setPhase] = useState<Phase>('loading');
  const [info, setInfo] = useState<Info | null>(null);
  const [role, setRole] = useState<'tutor' | 'student' | null>(as ?? null);
  const [signedIn, setSignedIn] = useState(false);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [mediaNote, setMediaNote] = useState(mediaSupported() ? '' : 'This browser can’t use your camera or mic. Try Chrome, Safari or Edge.');
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [screen, setScreen] = useState<MediaStream | null>(null);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [remoteName, setRemoteName] = useState('');
  const [link, setLink] = useState<Link>('waiting');
  const [crowded, setCrowded] = useState(false);
  const [facing, setFacing] = useState<Facing>('user');
  const [canFlip, setCanFlip] = useState(false);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [call] = useState(() => new Call(code, { link: setLink, remote: setRemote, peerName: setRemoteName, crowded: setCrowded }));
  const sharing = !!screen;

  // Which session this is, and who's joining.
  useEffect(() => {
    let alive = true;
    (async () => {
      const [{ data }, { data: auth }] = await Promise.all([supabase.rpc('meeting_info', { code }), supabase.auth.getSession()]);
      if (!alive) return;
      const row = (data as Info[] | null)?.[0];
      if (!row) return setPhase('invalid');
      setInfo(row);
      const uid = auth.session?.user.id;
      setSignedIn(!!uid);
      if (uid === row.tutor_id) setRole('tutor');
      else if (uid === row.student_id) setRole('student');
      setPhase(row.status === 'paid' ? 'lobby' : 'closed');
      if (row.status !== 'paid') return;
      // Relay servers, so the call also connects on mobile data. Fetched while in the lobby, before joining.
      try {
        const r = await fetch(`/api/turn?code=${encodeURIComponent(code)}`);
        const d = r.ok ? ((await r.json()) as { iceServers?: RTCIceServer[] }) : null;
        if (d?.iceServers?.length) call.setRelays(d.iceServers);
      } catch {} // the local dev server has no /api; calls still connect wherever a direct route exists
    })();
    return () => {
      alive = false;
    };
  }, [code, call]);

  // Camera and microphone. Falls back to sound only, then to watching and listening only.
  useEffect(() => {
    if (phase !== 'lobby' || call.local || !mediaSupported()) return;
    let alive = true;
    (async () => {
      const md = navigator.mediaDevices;
      let stream: MediaStream | null = null;
      let note = '';
      try {
        stream = await md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: { width: 1280, height: 720, facingMode: 'user' } });
      } catch {
        try {
          stream = await md.getUserMedia({ audio: true });
          note = 'No camera found or it’s blocked, so you’ll join with sound only.';
        } catch {
          note = 'Your camera and mic are blocked. Allow them in the browser’s address bar, then reload. You can still join to watch and listen.';
        }
      }
      if (!alive) return stream?.getTracks().forEach((t) => t.stop());
      setMediaNote(note);
      if (stream) {
        call.attachMedia(stream);
        setLocal(stream);
        setCamOn(stream.getVideoTracks().length > 0);
        // Phones have a front and a back camera: offer a flip button.
        if (stream.getVideoTracks().length) {
          const cams = (await md.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput');
          if (alive) setCanFlip(cams.length > 1);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [phase, call]);

  // Leaving the page (or closing the tab) ends the call and turns off the camera.
  useEffect(() => {
    const bye = () => call.leave();
    window.addEventListener('pagehide', bye);
    return () => {
      window.removeEventListener('pagehide', bye);
      call.stop();
    };
  }, [call]);

  // During the call: keep the phone's screen on, and on coming back to this page (after switching apps) reconnect
  // if the connection dropped. The end time is re-read too, in case the student extended the session meanwhile.
  useEffect(() => {
    if (phase !== 'call') return;
    let lock: WakeLockSentinel | null = null;
    const keepAwake = () => {
      navigator.wakeLock
        ?.request('screen')
        .then((l) => (lock = l))
        .catch(() => {});
    };
    const refresh = async () => {
      const { data } = await supabase.rpc('meeting_info', { code });
      const row = (data as Info[] | null)?.[0];
      if (row) setInfo(row);
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      call.resume();
      keepAwake();
      refresh();
    };
    keepAwake();
    const timer = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      lock?.release().catch(() => {});
    };
  }, [phase, call, code]);

  const myName = info ? (role === 'tutor' ? info.tutor_name : role === 'student' ? info.student_name : 'Guest') : '';
  const otherName = info ? (role === 'tutor' ? info.student_name : role === 'student' ? info.tutor_name : 'the other person') : '';
  const shownOther = remoteName && remoteName !== 'Guest' ? remoteName : otherName;
  const ends = info ? new Date(new Date(info.starts_at).getTime() + info.duration_min * 60000) : null;
  const home = () => (signedIn ? router.replace('/activity') : router.replace('/'));

  const join = () => {
    call.join(myName);
    setPhase('call');
  };
  const leave = () => {
    call.leave();
    setRemote(null);
    setPhase('left');
  };
  const toggleMic = () => {
    const t = local?.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setMicOn(t.enabled);
  };
  const toggleCam = () => {
    const t = local?.getVideoTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setCamOn(t.enabled);
  };
  const stopShare = async () => {
    await call.stopShare();
    setScreen(null);
  };
  const share = async () => {
    if (sharing) return stopShare();
    const track = await call.shareScreen(stopShare);
    if (track) setScreen(new MediaStream([track]));
  };
  const canShare = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia && !narrow && !!local?.getVideoTracks().length;
  const flip = async () => {
    const r = await call.switchCamera(facing === 'user' ? 'environment' : 'user');
    if (!r) return setCamOn(false);
    setFacing(r.facing);
    setLocal(r.stream);
  };
  // Some phones won't start the other person's sound until you tap the page.
  const unblockSound = () => {
    document.querySelectorAll('video').forEach((v) => v.play().catch(() => {}));
    setSoundBlocked(false);
  };
  const blocked = () => setSoundBlocked(true);

  // ── Screens ──────────────────────────────────────────
  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}>
      <Logo size={30} variant="dark" />
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.text, fontFamily: font.black, fontSize: 16 }}>PASA Meet</Text>
        {info && (
          <Text style={{ color: C.muted, fontSize: 13 }} numberOfLines={1}>
            {info.subject}
            {ends ? ` · until ${time(ends)}` : ''}
          </Text>
        )}
      </View>
      {phase === 'call' && <LinkPill link={link} />}
    </View>
  );

  if (phase === 'loading')
    return (
      <Shell>
        {header}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={C.sky} />
        </View>
      </Shell>
    );

  if (phase === 'invalid' || phase === 'closed' || phase === 'left') {
    const msg =
      phase === 'invalid'
        ? { icon: 'link-outline' as const, title: 'This meeting link isn’t valid', text: 'Open the session from My Activity in PASA and tap “Meet now”.' }
        : phase === 'left'
          ? { icon: 'call-outline' as const, title: 'You left the call', text: `${info?.subject} with ${otherName}. Rejoin if you left by mistake.` }
          : info?.status === 'completed'
            ? { icon: 'checkmark-circle-outline' as const, title: 'This session is finished', text: 'Both of you confirmed it. Leave a rating in My Activity.' }
            : info?.status === 'cancelled' || info?.status === 'declined'
              ? { icon: 'close-circle-outline' as const, title: 'This session was cancelled', text: 'There’s no call for a cancelled session.' }
              : { icon: 'time-outline' as const, title: 'This session isn’t confirmed yet', text: 'Meet now opens once the tutor accepts and the student pays.' };
    return (
      <Shell>
        {header}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 }}>
          <Ionicons name={msg.icon} size={48} color={C.sky} />
          <Text style={{ color: C.text, fontFamily: font.black, fontSize: 22, textAlign: 'center' }}>{msg.title}</Text>
          <Text style={{ color: C.muted, textAlign: 'center', maxWidth: 420 }}>{msg.text}</Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
            {phase === 'left' && <Pill label="Rejoin" icon="videocam" onPress={join} primary />}
            <Pill label={signedIn ? 'Back to My Activity' : 'Back to PASA'} icon="arrow-back" onPress={home} />
          </View>
        </View>
      </Shell>
    );
  }

  if (phase === 'lobby')
    return (
      <Shell>
        {header}
        <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 16, gap: 16 }}>
          <View style={{ width: '100%', maxWidth: 640, aspectRatio: 16 / 9, borderRadius: 18, overflow: 'hidden', backgroundColor: C.panel }}>
            {local && local.getVideoTracks().length > 0 && camOn ? (
              <Video stream={local} muted mirror={facing === 'user'} />
            ) : (
              <Placeholder name={myName || 'You'} note={local ? 'Camera off' : mediaNote ? 'No camera' : 'Starting camera…'} />
            )}
          </View>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <RoundButton icon={micOn ? 'mic' : 'mic-off'} off={!micOn} onPress={toggleMic} disabled={!local?.getAudioTracks().length} label="Mic" />
            <RoundButton icon={camOn ? 'videocam' : 'videocam-off'} off={!camOn} onPress={toggleCam} disabled={!local?.getVideoTracks().length} label="Camera" />
            {canFlip && <RoundButton icon="camera-reverse-outline" onPress={flip} disabled={!camOn} label="Flip" />}
          </View>
          <View style={{ alignItems: 'center', gap: 6, maxWidth: 480 }}>
            <Text style={{ color: C.text, fontFamily: font.black, fontSize: 22, textAlign: 'center' }}>Ready to join?</Text>
            {info && (
              <Text style={{ color: C.muted, textAlign: 'center' }}>
                {info.subject} with {otherName} · {dateTime(info.starts_at)}
              </Text>
            )}
            {!!mediaNote && <Text style={{ color: '#F5B94A', textAlign: 'center', fontSize: 13 }}>{mediaNote}</Text>}
          </View>
          <Pill label="Join now" icon="videocam" onPress={join} primary />
          <Text style={{ color: C.muted, fontSize: 12, textAlign: 'center', maxWidth: 420 }}>
            The call is just between you and your {role === 'tutor' ? 'student' : 'tutor'}. Don’t share this link. Keep this page open during the session.
          </Text>
        </ScrollView>
      </Shell>
    );

  // In the call
  const remoteHasVideo = !!remote?.getVideoTracks().some((t) => t.readyState === 'live');
  const pipW = narrow ? 104 : 220;
  return (
    <Shell>
      {header}
      <View style={{ flex: 1, marginHorizontal: narrow ? 0 : 16, borderRadius: narrow ? 0 : 18, overflow: 'hidden', backgroundColor: C.panel }}>
        {remote && remoteHasVideo && link !== 'waiting' ? (
          <Video stream={remote} contain onBlocked={blocked} />
        ) : (
          <Placeholder
            name={shownOther || 'Other'}
            note={
              link === 'waiting'
                ? `Waiting for ${shownOther} to join…`
                : link === 'failed'
                  ? 'Couldn’t connect. Try Wi-Fi or another network, then rejoin.'
                  : link === 'connected'
                    ? `${shownOther}’s camera is off`
                    : link === 'lost'
                      ? 'Reconnecting…'
                      : 'Connecting…'
            }
          />
        )}
        {/* Sound plays even when the other person's camera is off. */}
        {remote && !remoteHasVideo && <Video stream={remote} hidden onBlocked={blocked} />}
        {soundBlocked && remote && (
          <Pressable
            onPress={unblockSound}
            style={{
              position: 'absolute',
              left: 12,
              right: 12,
              top: crowded ? 70 : 12,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              backgroundColor: C.sky,
              borderRadius: 12,
              padding: 12,
            }}
          >
            <Ionicons name="volume-high" size={18} color="#06243A" />
            <Text style={{ color: '#06243A', fontFamily: font.black }}>Tap to hear {shownOther || 'the other person'}</Text>
          </Pressable>
        )}
        {crowded && (
          <View style={{ position: 'absolute', top: 12, left: 12, right: 12, backgroundColor: '#3A2D14', borderRadius: 10, padding: 10 }}>
            <Text style={{ color: '#F5B94A', fontSize: 13 }}>Someone else opened this link too. PASA Meet is one-on-one, so only one other person is shown.</Text>
          </View>
        )}
        <View
          style={{
            position: 'absolute',
            right: 12,
            bottom: 12,
            width: pipW,
            aspectRatio: narrow ? 3 / 4 : 16 / 9,
            borderRadius: 12,
            overflow: 'hidden',
            backgroundColor: '#0E1E2E',
            borderWidth: 2,
            borderColor: C.line,
          }}
        >
          {local && (camOn || sharing) && local.getVideoTracks().length > 0 ? (
            <Video stream={screen ?? local} muted mirror={!sharing && facing === 'user'} />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="videocam-off" size={22} color={C.muted} />
            </View>
          )}
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: narrow ? 14 : 18, paddingVertical: 14 }}>
        <RoundButton icon={micOn ? 'mic' : 'mic-off'} off={!micOn} onPress={toggleMic} disabled={!local?.getAudioTracks().length} label="Mic" />
        <RoundButton icon={camOn ? 'videocam' : 'videocam-off'} off={!camOn} onPress={toggleCam} disabled={!local?.getVideoTracks().length} label="Camera" />
        {canFlip && <RoundButton icon="camera-reverse-outline" onPress={flip} disabled={!camOn || sharing} label="Flip" />}
        {canShare && <RoundButton icon="desktop-outline" off={sharing} onPress={share} label={sharing ? 'Stop sharing' : 'Share screen'} />}
        <RoundButton icon="call" danger onPress={leave} label="Leave" />
      </View>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <View style={{ flex: 1, backgroundColor: C.bg }}>{children}</View>;
}

function Video({
  stream,
  muted,
  mirror,
  contain,
  hidden,
  onBlocked,
}: {
  stream: MediaStream;
  muted?: boolean;
  mirror?: boolean;
  contain?: boolean;
  hidden?: boolean;
  /** Called when the browser won't start the sound without a tap. */
  onBlocked?: () => void;
}) {
  const style: CSSProperties = hidden
    ? { width: 1, height: 1, opacity: 0, position: 'absolute' }
    : { width: '100%', height: '100%', objectFit: contain ? 'contain' : 'cover', transform: mirror ? 'scaleX(-1)' : undefined, background: '#000' };
  return (
    <video
      ref={(el) => {
        if (!el || el.srcObject === stream) return;
        el.srcObject = stream;
        // autoPlay alone can silently fail on phones, so start it here and notice when it's refused.
        el.play().catch((e: DOMException) => {
          if (e.name === 'NotAllowedError') onBlocked?.();
        });
      }}
      autoPlay
      playsInline
      muted={muted}
      style={style}
    />
  );
}

function Placeholder({ name, note }: { name: string; note: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20 }}>
      <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: C.sky, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#06243A', fontFamily: font.black, fontSize: 34 }}>{(name || '?').charAt(0).toUpperCase()}</Text>
      </View>
      <Text style={{ color: C.muted, textAlign: 'center' }}>{note}</Text>
    </View>
  );
}

function LinkPill({ link }: { link: Link }) {
  const map: Record<Link, { label: string; color: string }> = {
    waiting: { label: 'Waiting', color: C.muted },
    connecting: { label: 'Connecting', color: '#F5B94A' },
    connected: { label: 'Connected', color: C.green },
    lost: { label: 'Reconnecting', color: '#F5B94A' },
    failed: { label: 'Not connected', color: C.red },
  };
  const m = map[link];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99, backgroundColor: C.panel }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: m.color }} />
      <Text style={{ color: C.text, fontSize: 12.5, fontFamily: font.bold }}>{m.label}</Text>
    </View>
  );
}

function RoundButton({
  icon,
  label,
  onPress,
  off,
  danger,
  disabled,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  off?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  const bg = danger ? C.red : off ? '#F3F7FB' : C.panel;
  const fg = danger ? '#fff' : off ? C.bg : C.text;
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityLabel={label} style={{ alignItems: 'center', gap: 4, opacity: disabled ? 0.4 : 1 }}>
      <View
        style={{
          width: 52,
          height: 52,
          borderRadius: 26,
          backgroundColor: bg,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: danger || off ? 0 : 1,
          borderColor: C.line,
        }}
      >
        <Ionicons name={icon} size={22} color={fg} style={danger ? { transform: [{ rotate: '135deg' }] } : undefined} />
      </View>
      <Text style={{ color: C.muted, fontSize: 11.5 }}>{label}</Text>
    </Pressable>
  );
}

function Pill({ label, icon, onPress, primary }: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 22,
        paddingVertical: 13,
        borderRadius: 99,
        backgroundColor: primary ? C.sky : 'transparent',
        borderWidth: primary ? 0 : 1.5,
        borderColor: C.line,
      }}
    >
      <Ionicons name={icon} size={18} color={primary ? '#06243A' : C.text} />
      <Text style={{ color: primary ? '#06243A' : C.text, fontFamily: font.black, fontSize: 15 }}>{label}</Text>
    </Pressable>
  );
}
