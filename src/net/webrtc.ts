// WebRTC star around the host. The host offers to each player; players only answer.
// Signalling (offer / answer / ICE) is carried by the caller (hybrid.ts, over the Supabase relay).
// Two data channels per peer:
//   "rel"  reliable + ordered            state, events, reactions, host actions, hello ...
//   "fast" unordered, maxRetransmits 0   snapshots and inputs (stale data is useless, never retried)
// Where RTCPeerConnection does not exist (Node, old browsers) `WebRtcStar.supported()` is false and
// nothing here is ever instantiated.

import type { PlayerId } from '../core/types';
import type { Envelope, SigMsg } from './protocol';

export const ICE_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

/** Message types that are fine to lose and benefit from the unordered channel. */
// Only snapshots go unreliable: a newer one always supersedes a lost one. Inputs/progress must never be lost.
const FAST_TYPES = new Set(['snap']);

export interface WebRtcCallbacks {
  sendSignal(to: PlayerId, sig: Omit<SigMsg, 't'>): void;
  onMessage(env: Envelope): void;
  /** `open` = the reliable channel of this peer opened (true) or the link died (false). */
  onLink(peer: PlayerId, open: boolean): void;
}

interface Link {
  pc: RTCPeerConnection;
  rel: RTCDataChannel | null;
  fast: RTCDataChannel | null;
  pendingIce: RTCIceCandidateInit[];
  remoteSet: boolean;
  open: boolean;
}

export class WebRtcStar {
  private readonly links = new Map<PlayerId, Link>();

  constructor(private readonly cb: WebRtcCallbacks) {}

  static supported(): boolean {
    return typeof RTCPeerConnection !== 'undefined';
  }

  isOpen(peer: PlayerId): boolean {
    return this.links.get(peer)?.open === true;
  }

  /** Host side: start a connection to `peer` (replaces a previous attempt). */
  async offerTo(peer: PlayerId): Promise<void> {
    this.close(peer);
    const link = this.create(peer);
    link.rel = this.setupChannel(peer, link, link.pc.createDataChannel('rel', { ordered: true }), true);
    link.fast = this.setupChannel(peer, link, link.pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }), false);
    await link.pc.setLocalDescription(await link.pc.createOffer());
    this.cb.sendSignal(peer, { k: 'offer', d: link.pc.localDescription?.toJSON() });
  }

  /** Feed a signalling message received from `from`. */
  async handleSignal(from: PlayerId, sig: SigMsg): Promise<void> {
    if (sig.k === 'offer') {
      this.close(from);
      const link = this.create(from);
      link.pc.ondatachannel = (e) => {
        const isRel = e.channel.label === 'rel';
        const ch = this.setupChannel(from, link, e.channel, isRel);
        if (isRel) link.rel = ch;
        else link.fast = ch;
      };
      await link.pc.setRemoteDescription(sig.d as RTCSessionDescriptionInit);
      link.remoteSet = true;
      await this.flushIce(link);
      await link.pc.setLocalDescription(await link.pc.createAnswer());
      this.cb.sendSignal(from, { k: 'answer', d: link.pc.localDescription?.toJSON() });
      return;
    }
    const link = this.links.get(from);
    if (!link) return;
    if (sig.k === 'answer') {
      await link.pc.setRemoteDescription(sig.d as RTCSessionDescriptionInit);
      link.remoteSet = true;
      await this.flushIce(link);
    } else if (link.remoteSet) {
      await link.pc.addIceCandidate(sig.d as RTCIceCandidateInit).catch(() => {});
    } else {
      link.pendingIce.push(sig.d as RTCIceCandidateInit);
    }
  }

  /** Send over the best open channel. Returns false when no channel is open (caller uses the relay). */
  send(peer: PlayerId, env: Envelope): boolean {
    const link = this.links.get(peer);
    if (!link?.open) return false;
    const fast = FAST_TYPES.has(env.m.t) && link.fast?.readyState === 'open';
    const ch = fast ? link.fast : link.rel;
    if (!ch || ch.readyState !== 'open') return false;
    try {
      ch.send(JSON.stringify(env));
      return true;
    } catch {
      return false;
    }
  }

  close(peer: PlayerId): void {
    const link = this.links.get(peer);
    if (!link) return;
    this.links.delete(peer);
    link.rel?.close();
    link.fast?.close();
    link.pc.close();
    if (link.open) this.cb.onLink(peer, false);
  }

  closeAll(): void {
    [...this.links.keys()].forEach((p) => this.close(p));
  }

  // ------------------------------------------------------------ internals

  private create(peer: PlayerId): Link {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const link: Link = { pc, rel: null, fast: null, pendingIce: [], remoteSet: false, open: false };
    this.links.set(peer, link);
    pc.onicecandidate = (e) => {
      if (e.candidate) this.cb.sendSignal(peer, { k: 'ice', d: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'disconnected') this.markDown(peer, link);
    };
    return link;
  }

  private setupChannel(peer: PlayerId, link: Link, ch: RTCDataChannel, isRel: boolean): RTCDataChannel {
    ch.onmessage = (e) => {
      try {
        this.cb.onMessage(JSON.parse(String(e.data)) as Envelope);
      } catch {
        /* ignore malformed frames */
      }
    };
    if (isRel) {
      ch.onopen = () => {
        if (this.links.get(peer) !== link || link.open) return;
        link.open = true;
        this.cb.onLink(peer, true);
      };
      ch.onclose = () => this.markDown(peer, link);
    }
    return ch;
  }

  private markDown(peer: PlayerId, link: Link): void {
    if (this.links.get(peer) !== link) return;
    this.close(peer);
  }

  private async flushIce(link: Link): Promise<void> {
    for (const c of link.pendingIce.splice(0)) await link.pc.addIceCandidate(c).catch(() => {});
  }
}
