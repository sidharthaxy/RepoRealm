import type { ClientAction, VoiceIce, VoicePeer, VoiceSignal, VoiceSignalIn } from "@reporealm/shared";
import { useUi, type VoiceUi } from "../store/ui.ts";
import { diffPeers, isSpeaking, makesOffer, micErrorMessage, micLive, nodeGain, rmsOf, SPEAKING_RMS, voiceState } from "./logic.ts";

/**
 * Proximity voice in the browser (Requirement 25): one RTCPeerConnection per peer the Server's
 * simulation pairs us with, a WebAudio GainNode per remote stream set from the simulation's
 * gains, and the microphone only after the Player clicks "Join voice". Audio goes browser to
 * browser (or through TURN); the Server only relays signalling. Nothing is recorded, and who
 * is speaking is worked out here from audio levels and never sent anywhere.
 */

/** What the voice code needs from the world connection. */
export interface VoiceTransport {
  selfId(): string;
  /** A signed-in Player on the Server: Guests and the offline demo get no voice. */
  allowed(): boolean;
  act(a: ClientAction): void;
  signal(m: VoiceSignal): void;
  ice(): Promise<VoiceIce | null>;
}

const FALLBACK_ICE: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302"] }];
const METER_MS = 120;
const RETRY_MS = 1500;

interface Peer {
  id: string;
  name: string;
  simGain: number;
  pc: RTCPeerConnection;
  offerer: boolean;
  /** ICE candidates that arrived before the remote description. */
  pending: RTCIceCandidateInit[];
  audio?: HTMLAudioElement;
  source?: MediaStreamAudioSourceNode;
  gain: GainNode;
  analyser: AnalyserNode;
  loudAt: number;
}

const ui = () => useUi.getState();
const setVoice = (p: Partial<VoiceUi>) => ui().set({ voice: { ...ui().voice, ...p } });

class VoiceManager {
  private transport: VoiceTransport | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private peers = new Map<string, Peer>();
  /** The latest peer list from the simulation (kept even before joining). */
  private wanted: VoicePeer[] = [];
  private iceServers: RTCIceServer[] = FALLBACK_ICE;
  private iceUntil = 0;
  private sealed = false;
  private meter: ReturnType<typeof setInterval> | null = null;
  private local: { source: MediaStreamAudioSourceNode; analyser: AnalyserNode; loudAt: number } | null = null;
  /** Bumped by every join and leave, so a slow microphone prompt can't resurrect a call. */
  private epoch = 0;
  private buf = new Uint8Array(512);
  /** Who is speaking right now (this browser's level detection only). */
  readonly speaking = new Set<string>();

  bind(t: VoiceTransport | null): void {
    this.transport = t;
  }

  get joined(): boolean {
    return ui().voice.status === "on";
  }

  /** Join voice: ask for the microphone (only ever from a click or key press), then pair. */
  async join(): Promise<void> {
    const t = this.transport;
    const status = ui().voice.status;
    if (status === "on" || status === "joining") return;
    if (!t?.allowed()) {
      setVoice({ message: "Voice is for signed-in Players." });
      ui().toast("Voice is for signed-in Players.", "chat");
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") return this.fail({ name: "Insecure" });
    const epoch = ++this.epoch;
    setVoice({ status: "joining", message: null, peers: [] });
    // Made inside the click, so the browser lets it play.
    const ctx = new AudioContext();
    void ctx.resume().catch(() => undefined);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: this.constraints(), video: false });
      if (epoch !== this.epoch) {
        for (const tr of stream.getTracks()) tr.stop();
        void ctx.close();
        return;
      }
      this.stream = stream;
      this.ctx = ctx;
      await this.loadIce();
      if (epoch !== this.epoch) return;
      this.meterLocal();
      this.applyMic();
      setVoice({ status: "on", message: null });
      t.act({ type: "voice", state: voiceState(true, ui().voice.muted) });
      this.meter ??= setInterval(() => this.measure(), METER_MS);
      this.onPeers(this.wanted);
    } catch (err) {
      if (epoch !== this.epoch) return;
      void ctx.close().catch(() => undefined);
      this.release();
      this.fail(err);
    }
  }

  /** Leave voice: hang up everyone and release the microphone. */
  leave(): void {
    const was = ui().voice.status;
    this.epoch++;
    for (const id of [...this.peers.keys()]) this.hangUp(id, true);
    this.release();
    if (was === "on" || was === "joining") this.transport?.act({ type: "voice", state: "off" });
    setVoice({ status: "off", peers: [], message: null });
  }

  /** A new world (another Realm, back to the title): out of voice without a word to the old one. */
  reset(): void {
    this.epoch++;
    for (const id of [...this.peers.keys()]) this.hangUp(id, false);
    this.release();
    this.wanted = [];
    this.sealed = false;
    setVoice({ status: "off", peers: [], message: null });
  }

  toggleMute(): void {
    this.setMuted(!ui().voice.muted);
  }

  setMuted(muted: boolean): void {
    setVoice({ muted });
    this.applyMic();
    if (this.joined) this.transport?.act({ type: "voice", state: voiceState(true, muted) });
  }

  /** In a Sealed_Chamber nothing is sent (the Server also unpairs sealed Players). */
  setSealed(sealed: boolean): void {
    this.sealed = sealed;
    this.applyMic();
  }

  setVolume(volume: number): void {
    setVoice({ volume });
    for (const p of this.peers.values()) this.setGain(p, p.simGain);
  }

  /** Switch microphones; a live call swaps the track without hanging up. */
  async setDevice(device: string): Promise<void> {
    setVoice({ device });
    if (!this.joined || !this.stream) return;
    const epoch = this.epoch;
    try {
      const next = await navigator.mediaDevices.getUserMedia({ audio: this.constraints(), video: false });
      if (epoch !== this.epoch || !this.joined) {
        for (const tr of next.getTracks()) tr.stop();
        return;
      }
      const track = next.getAudioTracks()[0] ?? null;
      for (const p of this.peers.values()) for (const s of p.pc.getSenders()) if (s.track?.kind === "audio" || (!s.track && track)) await s.replaceTrack(track);
      for (const tr of this.stream.getTracks()) tr.stop();
      this.stream = next;
      this.meterLocal();
      this.applyMic();
    } catch (err) {
      ui().toast(micErrorMessage(err).message, "chat");
    }
  }

  /** Microphones the browser knows (names appear once the Player has allowed one). */
  async microphones(): Promise<{ id: string; label: string }[]> {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    return all.filter((d) => d.kind === "audioinput").map((d, k) => ({ id: d.deviceId, label: d.label || `Microphone ${k + 1}` }));
  }

  /** The simulation's pairing for this Player: connect, hang up, and set volumes to match. */
  onPeers(peers: VoicePeer[]): void {
    this.wanted = peers;
    if (!this.joined || !this.ctx || !this.stream) return;
    const d = diffPeers(this.peers.keys(), peers);
    for (const id of d.remove) this.hangUp(id, false);
    for (const p of d.keep) {
      const peer = this.peers.get(p.id)!;
      peer.name = p.name;
      this.setGain(peer, p.gain);
    }
    for (const p of d.add) this.call(p);
    this.publish();
  }

  /** Signalling from a peer, already checked by the Server (it relays only between current peers). */
  onSignal(m: VoiceSignalIn): void {
    if (!this.joined || !this.ctx || !this.stream || !this.transport) return;
    void this.handle(m).catch((err) => console.warn("[voice]", m.kind, err));
  }

  /** The connection came back: the Server forgot our voice socket, so join again with fresh calls. */
  onReconnect(): void {
    if (!this.joined) return;
    for (const id of [...this.peers.keys()]) this.hangUp(id, false);
    this.wanted = [];
    this.transport?.act({ type: "voice", state: voiceState(true, ui().voice.muted) });
    this.publish();
  }

  /** A debugging view (development builds only): `window.__voice.state()`. */
  debugState(): { status: string; muted: boolean; sealed: boolean; micLive: boolean; peers: { id: string; connection: string; ice: string; gain: number }[]; speaking: string[] } {
    return {
      status: ui().voice.status,
      muted: ui().voice.muted,
      sealed: this.sealed,
      micLive: !!this.stream?.getAudioTracks().some((t) => t.enabled),
      peers: [...this.peers.values()].map((p) => ({ id: p.id, connection: p.pc.connectionState, ice: p.pc.iceConnectionState, gain: p.gain.gain.value })),
      speaking: [...this.speaking],
    };
  }

  /* ---------------- Calls ---------------- */

  private async handle(m: VoiceSignalIn): Promise<void> {
    const self = this.transport!.selfId();
    let peer = this.peers.get(m.from);
    switch (m.kind) {
      case "offer": {
        // The lower id offers; an offer the other way round is a bug or a race, so ignore it.
        if (makesOffer(self, m.from)) return;
        // A fresh offer to a call that already had one is a restart: start over.
        if (peer && (peer.pc.remoteDescription || peer.pc.signalingState !== "stable")) {
          this.hangUp(m.from, false);
          peer = undefined;
        }
        if (!peer) {
          const w = this.wanted.find((p) => p.id === m.from);
          peer = this.createPeer(m.from, w?.name ?? "", w?.gain ?? 1);
        }
        const pc = peer.pc;
        await pc.setRemoteDescription({ type: "offer", sdp: m.sdp });
        await this.flush(peer);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (this.peers.get(m.from) === peer && pc.localDescription) this.transport?.signal({ to: m.from, kind: "answer", sdp: pc.localDescription.sdp });
        this.publish();
        break;
      }
      case "answer":
        if (!peer || peer.pc.signalingState !== "have-local-offer") return;
        await peer.pc.setRemoteDescription({ type: "answer", sdp: m.sdp });
        await this.flush(peer);
        break;
      case "ice":
        if (!peer) return;
        if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(m.candidate).catch(() => undefined);
        else peer.pending.push(m.candidate);
        break;
      case "bye":
        if (peer) this.hangUp(m.from, false);
        this.publish();
        break;
    }
  }

  private call(p: VoicePeer): void {
    const peer = this.createPeer(p.id, p.name, p.gain);
    if (peer.offerer) void this.offer(peer).catch((err) => console.warn("[voice] offer", err));
  }

  private async offer(peer: Peer): Promise<void> {
    const pc = peer.pc;
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    if (this.peers.get(peer.id) === peer && pc.localDescription) this.transport?.signal({ to: peer.id, kind: "offer", sdp: pc.localDescription.sdp });
  }

  private createPeer(id: string, name: string, simGain: number): Peer {
    const ctx = this.ctx!;
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const gain = ctx.createGain();
    gain.gain.value = nodeGain(simGain, ui().voice.volume);
    gain.connect(ctx.destination);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    const peer: Peer = { id, name, simGain, pc, offerer: makesOffer(this.transport!.selfId(), id), pending: [], gain, analyser, loudAt: -1e9 };
    for (const track of this.stream?.getAudioTracks() ?? []) pc.addTrack(track, this.stream!);
    pc.onicecandidate = (e) => {
      if (!e.candidate || this.peers.get(id) !== peer) return;
      const c = e.candidate.toJSON();
      this.transport?.signal({ to: id, kind: "ice", candidate: { candidate: c.candidate ?? "", sdpMid: c.sdpMid ?? null, sdpMLineIndex: c.sdpMLineIndex ?? null, usernameFragment: c.usernameFragment ?? null } });
    };
    pc.ontrack = (e) => this.attach(peer, e.streams[0] ?? new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      if (this.peers.get(id) !== peer) return;
      this.publish();
      if (pc.connectionState === "failed") this.restart(peer);
    };
    this.peers.set(id, peer);
    return peer;
  }

  /** Play a remote stream through its GainNode. Chrome needs the stream on a (muted) element too. */
  private attach(peer: Peer, stream: MediaStream): void {
    const ctx = this.ctx;
    if (!ctx || this.peers.get(peer.id) !== peer) return;
    if (!peer.audio) {
      peer.audio = new Audio();
      peer.audio.muted = true;
    }
    peer.audio.srcObject = stream;
    void peer.audio.play().catch(() => undefined);
    peer.source?.disconnect();
    peer.source = ctx.createMediaStreamSource(stream);
    peer.source.connect(peer.gain);
    peer.source.connect(peer.analyser);
  }

  private async flush(peer: Peer): Promise<void> {
    for (const c of peer.pending.splice(0)) await peer.pc.addIceCandidate(c).catch(() => undefined);
  }

  /** A failed call: the offerer tries again shortly; the answerer waits for its new offer. */
  private restart(peer: Peer): void {
    const { id, name, simGain, offerer } = peer;
    this.hangUp(id, false);
    if (!offerer) {
      if (this.wanted.some((p) => p.id === id)) this.createPeer(id, name, simGain);
      return;
    }
    const epoch = this.epoch;
    setTimeout(() => {
      const w = this.wanted.find((p) => p.id === id);
      if (epoch === this.epoch && this.joined && w && !this.peers.has(id)) this.call(w);
      this.publish();
    }, RETRY_MS);
  }

  private hangUp(id: string, bye: boolean): void {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    if (bye) this.transport?.signal({ to: id, kind: "bye" });
    p.pc.onicecandidate = null;
    p.pc.ontrack = null;
    p.pc.onconnectionstatechange = null;
    p.pc.close();
    p.source?.disconnect();
    p.gain.disconnect();
    if (p.audio) p.audio.srcObject = null;
    this.speaking.delete(id);
  }

  private setGain(p: Peer, simGain: number): void {
    p.simGain = simGain;
    const ctx = this.ctx;
    const v = nodeGain(simGain, ui().voice.volume);
    if (ctx) p.gain.gain.setTargetAtTime(v, ctx.currentTime, 0.1);
    else p.gain.gain.value = v;
  }

  /* ---------------- Microphone ---------------- */

  private constraints(): MediaTrackConstraints {
    const device = ui().voice.device;
    return { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(device ? { deviceId: { exact: device } } : {}) };
  }

  /** The microphone sends only while joined, unmuted, and not sealed (Requirement 25.3). */
  private applyMic(): void {
    const live = micLive(ui().voice.muted, this.sealed);
    for (const t of this.stream?.getAudioTracks() ?? []) t.enabled = live;
  }

  private meterLocal(): void {
    if (!this.ctx || !this.stream) return;
    this.local?.source.disconnect();
    const source = this.ctx.createMediaStreamSource(this.stream);
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 512;
    // Measured only, never played back.
    source.connect(analyser);
    this.local = { source, analyser, loudAt: -1e9 };
  }

  private measure(): void {
    const now = performance.now();
    const level = (a: AnalyserNode) => {
      a.getByteTimeDomainData(this.buf);
      return rmsOf(this.buf);
    };
    for (const p of this.peers.values()) {
      if (!p.source) continue;
      const rms = level(p.analyser);
      if (rms >= SPEAKING_RMS) p.loudAt = now;
      if (isSpeaking(rms, now, p.loudAt)) this.speaking.add(p.id);
      else this.speaking.delete(p.id);
    }
    const self = this.transport?.selfId() ?? "";
    if (this.local && self) {
      const live = micLive(ui().voice.muted, this.sealed);
      const rms = live ? level(this.local.analyser) : 0;
      if (rms >= SPEAKING_RMS) this.local.loudAt = now;
      if (live && isSpeaking(rms, now, this.local.loudAt)) this.speaking.add(self);
      else this.speaking.delete(self);
    }
  }

  private release(): void {
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
    this.local?.source.disconnect();
    this.local = null;
    if (this.meter) clearInterval(this.meter);
    this.meter = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.speaking.clear();
  }

  private async loadIce(): Promise<void> {
    if (Date.now() < this.iceUntil) return;
    const got = await this.transport?.ice().catch(() => null);
    if (got?.iceServers.length) {
      this.iceServers = got.iceServers;
      // Refresh well before TURN credentials expire.
      this.iceUntil = Date.now() + (got.ttlSeconds * 1000) / 2;
    } else this.iceServers = FALLBACK_ICE;
  }

  private fail(err: unknown): void {
    const e = micErrorMessage(err);
    setVoice({ status: e.status, message: e.message, peers: [] });
    ui().toast(e.message, "chat");
  }

  private publish(): void {
    setVoice({ peers: [...this.peers.values()].map((p) => ({ id: p.id, name: p.name, state: p.pc.connectionState })) });
  }
}

export const voice = new VoiceManager();

if (import.meta.env?.DEV && typeof window !== "undefined") {
  (window as unknown as { __voice: unknown }).__voice = { state: () => voice.debugState(), join: () => voice.join(), leave: () => voice.leave(), mute: (m: boolean) => voice.setMuted(m) };
}
