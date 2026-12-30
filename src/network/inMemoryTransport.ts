import { AssetMeta } from '../core/types.ts';
import { AssetTransfer, PeerMessage, RoomTransport } from './transport.ts';

/**
 * Deterministic in-memory room hub for automated multi-peer sync tests.
 */
export class InMemoryRoomHub {
  private peers = new Map<string, InMemoryRoomTransport>();

  connect(peerId: string, roomCode: string): InMemoryRoomTransport {
    const transport = new InMemoryRoomTransport(this, peerId, roomCode);
    const existingIds = Array.from(this.peers.keys());
    this.peers.set(peerId, transport);

    // Notify existing peers and the newly joined peer
    for (const existingId of existingIds) {
      const existing = this.peers.get(existingId);
      existing?.emitPeerJoin(peerId);
      transport.emitPeerJoin(existingId);
    }

    return transport;
  }

  disconnect(peerId: string): void {
    const removed = this.peers.delete(peerId);
    if (!removed) return;
    for (const peer of this.peers.values()) {
      peer.emitPeerLeave(peerId);
    }
  }

  deliverControl(fromPeerId: string, message: PeerMessage, targetPeerId?: string): void {
    const cloned = structuredClone(message);
    if (targetPeerId) {
      this.peers.get(targetPeerId)?.emitControl(cloned, fromPeerId);
      return;
    }
    for (const [id, peer] of this.peers.entries()) {
      if (id !== fromPeerId) {
        peer.emitControl(structuredClone(cloned), fromPeerId);
      }
    }
  }

  deliverAsset(fromPeerId: string, transfer: AssetTransfer, targetPeerId?: string): void {
    const copy = (t: AssetTransfer): AssetTransfer => ({
      meta: { ...t.meta } as AssetMeta,
      data: t.data.slice(0),
    });

    if (targetPeerId) {
      this.peers.get(targetPeerId)?.emitAsset(copy(transfer), fromPeerId);
      return;
    }
    for (const [id, peer] of this.peers.entries()) {
      if (id !== fromPeerId) {
        peer.emitAsset(copy(transfer), fromPeerId);
      }
    }
  }
}

export class InMemoryRoomTransport implements RoomTransport {
  readonly selfId: string;
  readonly roomCode: string;
  private hub: InMemoryRoomHub;
  private controlHandlers = new Set<(message: PeerMessage, fromPeerId: string) => void>();
  private assetHandlers = new Set<(transfer: AssetTransfer, fromPeerId: string) => void>();
  private joinHandlers = new Set<(peerId: string) => void>();
  private leaveHandlers = new Set<(peerId: string) => void>();
  private left = false;

  constructor(hub: InMemoryRoomHub, selfId: string, roomCode: string) {
    this.hub = hub;
    this.selfId = selfId;
    this.roomCode = roomCode;
  }

  async sendControl(message: PeerMessage, targetPeerId?: string): Promise<void> {
    if (this.left) return;
    this.hub.deliverControl(this.selfId, message, targetPeerId);
  }

  async sendAsset(transfer: AssetTransfer, targetPeerId?: string): Promise<void> {
    if (this.left) return;
    this.hub.deliverAsset(this.selfId, transfer, targetPeerId);
  }

  onControl(handler: (message: PeerMessage, fromPeerId: string) => void): () => void {
    this.controlHandlers.add(handler);
    return () => this.controlHandlers.delete(handler);
  }

  onAsset(handler: (transfer: AssetTransfer, fromPeerId: string) => void): () => void {
    this.assetHandlers.add(handler);
    return () => this.assetHandlers.delete(handler);
  }

  onPeerJoin(handler: (peerId: string) => void): () => void {
    this.joinHandlers.add(handler);
    return () => this.joinHandlers.delete(handler);
  }

  onPeerLeave(handler: (peerId: string) => void): () => void {
    this.leaveHandlers.add(handler);
    return () => this.leaveHandlers.delete(handler);
  }

  async leave(): Promise<void> {
    if (this.left) return;
    this.left = true;
    this.hub.disconnect(this.selfId);
  }

  emitControl(message: PeerMessage, fromPeerId: string): void {
    for (const h of this.controlHandlers) h(message, fromPeerId);
  }

  emitAsset(transfer: AssetTransfer, fromPeerId: string): void {
    for (const h of this.assetHandlers) h(transfer, fromPeerId);
  }

  emitPeerJoin(peerId: string): void {
    for (const h of this.joinHandlers) h(peerId);
  }

  emitPeerLeave(peerId: string): void {
    for (const h of this.leaveHandlers) h(peerId);
  }
}
