import { applyCommand } from '../core/engine.ts';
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

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6): string {
  let code = '';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < length; i += 1) {
    const idx = (bytes[i] ?? 0) % ROOM_CODE_ALPHABET.length;
    code += ROOM_CODE_ALPHABET[idx];
  }
  return code;
}

export interface HostSessionSnapshot {
  state: BoardState;
  peers: PeerInfo[];
  dragPreviews: Record<string, DragPreviewPayload>;
}

export class HostSessionController {
  private transport: RoomTransport;
  private storage: CorkboardStorage;
  private state: BoardState;
  private displayName: string;
  private peersMap = new Map<string, PeerInfo>();
  private assetCache = new Map<string, Blob>();
  private dragPreviews: Record<string, DragPreviewPayload> = {};
  private listeners = new Set<(snap: HostSessionSnapshot) => void>();
  private unsubscribers: (() => void)[] = [];
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(
    transport: RoomTransport,
    storage: CorkboardStorage,
    initialState: BoardState,
    displayName: string
  ) {
    this.transport = transport;
    this.storage = storage;
    this.state = initialState;
    this.displayName = displayName;

    this.peersMap.set(transport.selfId, {
      peerId: transport.selfId,
      displayName,
      role: 'host',
    });

    this.bindTransport();
  }

  async initAssets(): Promise<void> {
    for (const assetId of Object.keys(this.state.assets)) {
      if (!this.assetCache.has(assetId)) {
        const blob = await this.storage.getAsset(assetId);
        if (blob) {
          this.assetCache.set(assetId, blob);
        }
      }
    }
  }

  private bindTransport(): void {
    this.unsubscribers.push(
      this.transport.onPeerJoin((peerId) => {
        if (!this.peersMap.has(peerId)) {
          this.peersMap.set(peerId, {
            peerId,
            displayName: `Guest ${peerId.slice(0, 4)}`,
            role: 'guest',
          });
        }

        void this.transport.sendControl(
          {
            type: 'HOST_ANNOUNCE',
            hostPeerId: this.transport.selfId,
            boardTitle: this.state.title,
            displayName: this.displayName,
          },
          peerId
        );

        void this.transport.sendControl(
          {
            type: 'SNAPSHOT',
            state: this.state,
          },
          peerId
        );

        this.broadcastRoster();
        this.emit();
      })
    );

    this.unsubscribers.push(
      this.transport.onPeerLeave((peerId) => {
        if (this.peersMap.delete(peerId)) {
          this.broadcastRoster();
          this.emit();
        }
      })
    );

    this.unsubscribers.push(
      this.transport.onControl((message, fromPeerId) => {
        void this.handleControlMessage(message, fromPeerId);
      })
    );

    this.unsubscribers.push(
      this.transport.onAsset((transfer) => {
        void this.handleIncomingAsset(transfer);
      })
    );
  }

  private async handleIncomingAsset(transfer: AssetTransfer): Promise<void> {
    const blob = new Blob([transfer.data], { type: transfer.meta.mimeType });
    this.assetCache.set(transfer.meta.assetId, blob);
    await this.storage.putAsset(transfer.meta, blob);
  }

  private async handleControlMessage(message: PeerMessage, fromPeerId: string): Promise<void> {
    switch (message.type) {
      case 'PEER_HELLO': {
        this.peersMap.set(fromPeerId, {
          peerId: fromPeerId,
          displayName: message.displayName.slice(0, 40) || `Guest ${fromPeerId.slice(0, 4)}`,
          role: 'guest',
        });
        await this.transport.sendControl(
          {
            type: 'HOST_ANNOUNCE',
            hostPeerId: this.transport.selfId,
            boardTitle: this.state.title,
            displayName: this.displayName,
          },
          fromPeerId
        );
        this.broadcastRoster();
        this.emit();
        break;
      }

      case 'REQUEST_SNAPSHOT': {
        await this.transport.sendControl({ type: 'SNAPSHOT', state: this.state }, fromPeerId);
        break;
      }

      case 'REQUEST_ASSET': {
        let blob = this.assetCache.get(message.assetId);
        if (!blob) {
          blob = await this.storage.getAsset(message.assetId);
          if (blob) this.assetCache.set(message.assetId, blob);
        }
        const meta = this.state.assets[message.assetId];
        if (blob && meta) {
          const data = await blob.arrayBuffer();
          await this.transport.sendAsset({ meta, data }, fromPeerId);
        }
        break;
      }

      case 'COMMAND_REQUEST': {
        const result = this.processCommand(message.command, fromPeerId);
        if (!result.ok) {
          await this.transport.sendControl(
            { type: 'COMMAND_REJECTED', rejection: result.rejection },
            fromPeerId
          );
        }
        break;
      }

      case 'DRAG_PREVIEW': {
        this.dragPreviews = {
          ...this.dragPreviews,
          [message.preview.itemId]: message.preview,
        };
        this.emit();
        // Relay to other guests
        for (const peerId of this.peersMap.keys()) {
          if (peerId !== this.transport.selfId && peerId !== fromPeerId) {
            void this.transport.sendControl(message, peerId);
          }
        }
        break;
      }

      default:
        break;
    }
  }

  private processCommand(
    command: BoardCommand,
    actorId: string
  ): { ok: true } | { ok: false; rejection: CommandRejection } {
    const res = applyCommand(this.state, command, {
      actorId,
      hasAsset: (assetId) =>
        this.assetCache.has(assetId) || Boolean(this.state.assets[assetId]),
    });

    if (!res.ok) {
      return { ok: false, rejection: res.rejection };
    }

    this.state = res.state;
    if (command.type === 'MOVE_ITEM' || command.type === 'DELETE_ITEM') {
      const nextPreviews = { ...this.dragPreviews };
      delete nextPreviews[command.itemId];
      this.dragPreviews = nextPreviews;
    }

    this.scheduleSave();
    this.emit();
    void this.transport.sendControl({ type: 'EVENT', event: res.event });
    return { ok: true };
  }

  dispatchLocalCommand(
    command: BoardCommand
  ): { ok: true } | { ok: false; rejection: CommandRejection } {
    return this.processCommand(command, this.transport.selfId);
  }

  async storeLocalAsset(meta: AssetMeta, blob: Blob): Promise<void> {
    this.assetCache.set(meta.assetId, blob);
    await this.storage.putAsset(meta, blob);
  }

  getAssetBlob(assetId: string): Blob | undefined {
    return this.assetCache.get(assetId);
  }

  sendDragPreview(itemId: string, x: number, y: number): void {
    const preview: DragPreviewPayload = {
      itemId,
      x,
      y,
      actorName: this.displayName,
    };
    void this.transport.sendControl({ type: 'DRAG_PREVIEW', preview });
  }

  private broadcastRoster(): void {
    const peers = Array.from(this.peersMap.values());
    void this.transport.sendControl({ type: 'PEER_ROSTER', peers });
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.storage.saveBoard(this.state);
    }, 250);
  }

  async flushSave(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    await this.storage.saveBoard(this.state);
  }

  getSnapshot(): HostSessionSnapshot {
    return {
      state: this.state,
      peers: Array.from(this.peersMap.values()),
      dragPreviews: this.dragPreviews,
    };
  }

  subscribe(listener: (snap: HostSessionSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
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
    await this.flushSave();
    await this.transport.leave();
  }
}
