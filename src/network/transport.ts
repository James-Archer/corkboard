import { AssetMeta, BoardCommand, BoardEvent, BoardState, CommandRejection } from '../core/types.ts';

export interface PeerInfo {
  peerId: string;
  displayName: string;
  role: 'host' | 'guest';
}

export interface DragPreviewPayload {
  itemId: string;
  x: number;
  y: number;
  actorName: string;
}

export type PeerMessage =
  | {
      type: 'HOST_ANNOUNCE';
      hostPeerId: string;
      boardTitle: string;
      displayName: string;
    }
  | {
      type: 'PEER_HELLO';
      displayName: string;
    }
  | {
      type: 'PEER_ROSTER';
      peers: PeerInfo[];
    }
  | {
      type: 'SNAPSHOT';
      state: BoardState;
    }
  | {
      type: 'REQUEST_SNAPSHOT';
    }
  | {
      type: 'COMMAND_REQUEST';
      command: BoardCommand;
    }
  | {
      type: 'EVENT';
      event: BoardEvent;
    }
  | {
      type: 'COMMAND_REJECTED';
      rejection: CommandRejection;
    }
  | {
      type: 'REQUEST_ASSET';
      assetId: string;
    }
  | {
      type: 'DRAG_PREVIEW';
      preview: DragPreviewPayload;
    };

export interface AssetTransfer {
  meta: AssetMeta;
  data: ArrayBuffer;
}

export interface RoomTransport {
  readonly selfId: string;
  readonly roomCode: string;
  sendControl(message: PeerMessage, targetPeerId?: string): Promise<void>;
  sendAsset(transfer: AssetTransfer, targetPeerId?: string): Promise<void>;
  onControl(handler: (message: PeerMessage, fromPeerId: string) => void): () => void;
  onAsset(handler: (transfer: AssetTransfer, fromPeerId: string) => void): () => void;
  onPeerJoin(handler: (peerId: string) => void): () => void;
  onPeerLeave(handler: (peerId: string) => void): () => void;
  leave(): Promise<void>;
}
