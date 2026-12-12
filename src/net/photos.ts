import { isPhoto, photosAllowed } from '../profile';
import type { Mesh } from './mesh';

/**
 * Profile photos over the connection. Every browser sends its own photo
 * straight to each peer it connects to (and again when it changes), on the
 * reliable channel. Nothing here goes through the host or the rollback sim:
 * photos are only drawn, never simulated, so peers can't desync over them.
 */
export class PhotoShare {
  private byPeer = new Map<string, string>();
  private unsub: () => void;

  constructor(private mesh: Mesh, private mine: string | null, private onChange: () => void = () => {}) {
    this.unsub = mesh.onMessage((from, m) => {
      if (m.t !== 'photo') return;
      if (isPhoto(m.photo)) this.byPeer.set(from, m.photo);
      else this.byPeer.delete(from);
      this.onChange();
    });
    mesh.onPeerJoin((id) => this.sendTo(id));
    mesh.onPeerLeave((id) => { if (this.byPeer.delete(id)) this.onChange(); });
    for (const id of mesh.peers()) this.sendTo(id);
  }

  /** A peer's photo, or ours for our own id. */
  get(peer: string | null | undefined): string | null {
    if (!peer) return null;
    if (peer === this.mesh.selfId) return this.mine;
    if (!photosAllowed()) return null; // the apps never show other players' photos
    return this.byPeer.get(peer) ?? null;
  }

  /** Our photo changed: tell everyone. */
  set(photo: string | null) {
    this.mine = photo;
    for (const id of this.mesh.peers()) this.sendTo(id);
    this.onChange();
  }

  close() { this.unsub(); }

  private sendTo(id: string) {
    // An empty photo still goes out, so a removed photo disappears for the others.
    this.mesh.sendReliable(id, { t: 'photo', photo: this.mine });
  }
}
