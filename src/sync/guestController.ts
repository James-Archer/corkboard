import { applyEvent } from '../core/engine.ts';
import {
    AssetMeta,
    BoardCommand,
    BoardState,
    CommandRejection,
} from '../core/types.ts';
import {
    AssetTransfer,
    DragPreviewPayload,
    PeerInfo,
    PeerMessage,
    RoomTransport,
} from '../network/transport.ts';
import { CorkboardStorage } from '../storage/db.ts';

export type GuestConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface GuestSessionSnapshot {
  status: GuestConnectionStatus;
  hostPeerId: string | null;
  state: BoardState | null;
  peers: PeerInfo[];
  dragPreviews: Record<string, DragPreviewPayload>;
}

export class GuestSessionController {
  private transport: RoomTransport;
  private displayName: string;
  private status: GuestConnectionStatus = 'connecting';
  private hostPeerId: string | null;
  private state: BoardState | null = null;
  private peers: PeerInfo[] = [];
  private assetCache = new Map<string, Blob>();
  private requestedAssets = new Set<string>();
  private dragPreviews: Record<string, DragPreviewPayload> = {};
  private listeners = new Set<(snap: GuestSessionSnapshot) => void>();
  private rejectionListeners = new Set<(rejection: CommandRejection) => void>();
  private assetListeners = new Set<(assetId: string) => void>();
  private unsubscribers: (() => void)[] = [];
  private helloSent = false;
  private disposed = false;

  constructor(
    transport: RoomTransport,
    displayName: string,
    expectedHostPeerId: string | null = null
  ) {
    this.transport = transport;
    this.displayName = displayName;
    this.hostPeerId = expectedHostPeerId;
    this.bindTransport();
    queueMicrotask(() => {
      if (!this.disposed && !this.helloSent) {
        this.helloSent = true;
        void this.transport.sendControl(
          { type: 'PEER_HELLO', displayName: this.displayName },
          this.hostPeerId ?? undefined
        );
      }
    });
  }

  private bindTransport(): void {
    this.unsubscribers.push(
      this.transport.onPeerJoin((peerId) => {
        if (this.hostPeerId && peerId === this.hostPeerId) {
          this.helloSent = true;
          void this.transport.sendControl(
            { type: 'PEER_HELLO', displayName: this.displayName },
            this.hostPeerId
          );
          if (!this.state) {
            void this.transport.sendControl({ type: 'REQUEST_SNAPSHOT' }, this.hostPeerId);
          }
        }
      })
    );

    this.unsubscribers.push(
      this.transport.onPeerLeave((peerId) => {
        if (this.hostPeerId && peerId === this.hostPeerId) {
          this.status = 'disconnected';
          this.dragPreviews = {};
          this.emit();
        }
      })
    );

    this.unsubscribers.push(
      this.transport.onControl((message, fromPeerId) => {
        this.handleControlMessage(message, fromPeerId);
      })
    );

    this.unsubscribers.push(
      this.transport.onAsset((transfer) => {
        const blob = new Blob([transfer.data], { type: transfer.meta.mimeType });
        this.assetCache.set(transfer.meta.assetId, blob);
        this.requestedAssets.delete(transfer.meta.assetId);
        for (const l of this.assetListeners) l(transfer.meta.assetId);
        this.emit();
      })
    );
  }

  private handleControlMessage(message: PeerMessage, fromPeerId: string): void {
    switch (message.type) {
      case 'HOST_ANNOUNCE': {
        if (!this.hostPeerId || this.hostPeerId === message.hostPeerId) {
          this.hostPeerId = message.hostPeerId;
          if (!this.helloSent) {
            this.helloSent = true;
            void this.transport.sendControl(
              { type: 'PEER_HELLO', displayName: this.displayName },
              this.hostPeerId
            );
          }
          if (!this.state) {
            void this.transport.sendControl({ type: 'REQUEST_SNAPSHOT' }, this.hostPeerId);
          }
        }
        break;
      }

      case 'PEER_ROSTER': {
        if (this.hostPeerId && fromPeerId !== this.hostPeerId) return;
        this.peers = message.peers;
        this.emit();
        break;
      }

      case 'SNAPSHOT': {
        if (!this.hostPeerId) {
          this.hostPeerId = fromPeerId;
        }
        if (fromPeerId !== this.hostPeerId) return;
        this.state = message.state;
        this.status = 'connected';
        this.dragPreviews = {};
        this.requestMissingAssets(this.state);
        this.emit();
        break;
      }

      case 'EVENT': {
        if (this.hostPeerId && fromPeerId !== this.hostPeerId) return;
        if (!this.state) {
          if (this.hostPeerId) {
            void this.transport.sendControl({ type: 'REQUEST_SNAPSHOT' }, this.hostPeerId);
          }
          return;
        }

        const res = applyEvent(this.state, message.event);
        if (res.status === 'applied') {
          this.state = res.state;
          if (
            message.event.command.type === 'MOVE_ITEM' ||
            message.event.command.type === 'DELETE_ITEM'
          ) {
            const nextPreviews = { ...this.dragPreviews };
            delete nextPreviews[message.event.command.itemId];
            this.dragPreviews = nextPreviews;
          }
          this.requestMissingAssets(this.state);
          this.emit();
        } else if (res.status === 'gap' && this.hostPeerId) {
          void this.transport.sendControl({ type: 'REQUEST_SNAPSHOT' }, this.hostPeerId);
        }
        break;
      }

      case 'COMMAND_REJECTED': {
        this.dragPreviews = {};
        this.emit();
        for (const l of this.rejectionListeners) l(message.rejection);
        break;
      }

      case 'DRAG_PREVIEW': {
        this.dragPreviews = {
          ...this.dragPreviews,
          [message.preview.itemId]: message.preview,
        };
        this.emit();
        break;
      }

      default:
        break;
    }
  }

  private requestMissingAssets(state: BoardState): void {
    if (!this.hostPeerId) return;
    for (const assetId of Object.keys(state.assets)) {
      if (!this.assetCache.has(assetId) && !this.requestedAssets.has(assetId)) {
        this.requestedAssets.add(assetId);
        void this.transport.sendControl(
          { type: 'REQUEST_ASSET', assetId },
          this.hostPeerId
        );
      }
    }
  }

  async dispatchCommand(command: BoardCommand): Promise<void> {
    if (!this.hostPeerId || this.status !== 'connected') {
      throw new Error('Not connected to host.');
    }
    await this.transport.sendControl(
      { type: 'COMMAND_REQUEST', command },
      this.hostPeerId
    );
  }

  async uploadAsset(meta: AssetMeta, blob: Blob): Promise<void> {
    if (!this.hostPeerId || this.status !== 'connected') {
      throw new Error('Not connected to host.');
    }
    this.assetCache.set(meta.assetId, blob);
    const data = await blob.arrayBuffer();
    const transfer: AssetTransfer = { meta, data };
    await this.transport.sendAsset(transfer, this.hostPeerId);
  }

  getAssetBlob(assetId: string): Blob | undefined {
    return this.assetCache.get(assetId);
  }

  sendDragPreview(itemId: string, x: number, y: number): void {
    if (!this.hostPeerId || this.status !== 'connected') return;
    const preview: DragPreviewPayload = {
      itemId,
      x,
      y,
      actorName: this.displayName,
    };
    void this.transport.sendControl({ type: 'DRAG_PREVIEW', preview }, this.hostPeerId);
  }

  async saveSnapshotToLocal(
    storage: CorkboardStorage,
    customTitle?: string
  ): Promise<BoardState> {
    if (!this.state) {
      throw new Error('No board snapshot available to save.');
    }
    return storage.saveSnapshotAsNewBoard(this.state, this.assetCache, customTitle);
  }

  getSnapshot(): GuestSessionSnapshot {
    return {
      status: this.status,
      hostPeerId: this.hostPeerId,
      state: this.state,
      peers: this.peers,
      dragPreviews: this.dragPreviews,
    };
  }

  subscribe(listener: (snap: GuestSessionSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  onRejection(listener: (rejection: CommandRejection) => void): () => void {
    this.rejectionListeners.add(listener);
    return () => this.rejectionListeners.delete(listener);
  }

  onAssetLoaded(listener: (assetId: string) => void): () => void {
    this.assetListeners.add(listener);
    return () => this.assetListeners.delete(listener);
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const l of this.listeners) l(snap);
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers = [];
    await this.transport.leave();
  }
}
