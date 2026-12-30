import { joinRoom, selfId as trysteroSelfId } from 'trystero/mqtt';
import { AssetMeta } from '../core/types.ts';
import { TurnServerConfig } from '../storage/prefs.ts';
import { AssetTransfer, PeerMessage, RoomTransport } from './transport.ts';

const APP_ID = 'corkboard-p2p-v1';

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export function createTrysteroTransport(
  roomCode: string,
  turnServer: TurnServerConfig | null = null
): RoomTransport {
  const iceServers: RTCIceServer[] = [...DEFAULT_ICE_SERVERS];
  if (turnServer && turnServer.url) {
    iceServers.push({
      urls: turnServer.url,
      username: turnServer.username || undefined,
      credential: turnServer.credential || undefined,
    });
  }

  const room = joinRoom(
    {
      appId: APP_ID,
      rtcConfig: { iceServers },
    },
    roomCode
  );

  const [sendCtrlRaw, onCtrlRaw] = room.makeAction<string>('ctrl');
  const [sendAssetRaw, onAssetRaw] = room.makeAction<ArrayBuffer>('asset');

  const controlHandlers = new Set<(message: PeerMessage, fromPeerId: string) => void>();
  const assetHandlers = new Set<(transfer: AssetTransfer, fromPeerId: string) => void>();
  const joinHandlers = new Set<(peerId: string) => void>();
  const leaveHandlers = new Set<(peerId: string) => void>();

  onCtrlRaw((raw, peerId) => {
    try {
      const parsed = JSON.parse(raw) as PeerMessage;
      for (const h of controlHandlers) h(parsed, peerId);
    } catch {
      // Ignore malformed peer messages
    }
  });

  onAssetRaw((data, peerId, metadata) => {
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return;
    const m = metadata as Record<string, unknown>;
    if (
      typeof m.assetId !== 'string' ||
      typeof m.mimeType !== 'string' ||
      typeof m.width !== 'number' ||
      typeof m.height !== 'number' ||
      typeof m.byteLength !== 'number'
    ) {
      return;
    }
    const meta: AssetMeta = {
      assetId: m.assetId,
      mimeType: m.mimeType,
      width: m.width,
      height: m.height,
      byteLength: m.byteLength,
    };
    for (const h of assetHandlers) h({ meta, data }, peerId);
  });

  room.onPeerJoin((peerId) => {
    for (const h of joinHandlers) h(peerId);
  });

  room.onPeerLeave((peerId) => {
    for (const h of leaveHandlers) h(peerId);
  });

  return {
    selfId: trysteroSelfId,
    roomCode,
    async sendControl(message: PeerMessage, targetPeerId?: string) {
      await sendCtrlRaw(JSON.stringify(message), targetPeerId ?? null);
    },
    async sendAsset(transfer: AssetTransfer, targetPeerId?: string) {
      await sendAssetRaw(
        transfer.data,
        targetPeerId ?? null,
        {
          assetId: transfer.meta.assetId,
          mimeType: transfer.meta.mimeType,
          width: transfer.meta.width,
          height: transfer.meta.height,
          byteLength: transfer.meta.byteLength,
        }
      );
    },
    onControl(handler) {
      controlHandlers.add(handler);
      return () => controlHandlers.delete(handler);
    },
    onAsset(handler) {
      assetHandlers.add(handler);
      return () => assetHandlers.delete(handler);
    },
    onPeerJoin(handler) {
      joinHandlers.add(handler);
      return () => joinHandlers.delete(handler);
    },
    onPeerLeave(handler) {
      leaveHandlers.add(handler);
      return () => leaveHandlers.delete(handler);
    },
    async leave() {
      await room.leave();
    },
  };
}
