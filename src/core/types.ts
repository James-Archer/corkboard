export type NoteColor = 'yellow' | 'pink' | 'blue' | 'green' | 'orange';

export type LinkColor = 'red' | 'blue' | 'gold' | 'green' | 'charcoal';

export interface AssetMeta {
  assetId: string;
  mimeType: string;
  width: number;
  height: number;
  byteLength: number;
}

export interface NoteItem {
  id: string;
  type: 'note';
  x: number;
  y: number;
  text: string;
  color: NoteColor;
  version: number;
  updatedAt: number;
  updatedBy: string;
}

export interface PhotoItem {
  id: string;
  type: 'photo';
  x: number;
  y: number;
  assetId: string;
  caption: string;
  width: number;
  height: number;
  version: number;
  updatedAt: number;
  updatedBy: string;
}

export type BoardItem = NoteItem | PhotoItem;

export interface BoardLink {
  id: string;
  fromId: string;
  toId: string;
  color: LinkColor;
  label?: string;
  version: number;
}

export interface BoardState {
  id: string;
  title: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  items: Record<string, BoardItem>;
  links: Record<string, BoardLink>;
  assets: Record<string, AssetMeta>;
}

export type BoardCommand =
  | {
      commandId: string;
      type: 'CREATE_NOTE';
      itemId: string;
      x: number;
      y: number;
      text: string;
      color: NoteColor;
    }
  | {
      commandId: string;
      type: 'UPDATE_NOTE';
      itemId: string;
      text: string;
      color?: NoteColor;
      expectedVersion: number;
    }
  | {
      commandId: string;
      type: 'CREATE_PHOTO';
      itemId: string;
      x: number;
      y: number;
      asset: AssetMeta;
      caption: string;
    }
  | {
      commandId: string;
      type: 'UPDATE_PHOTO_CAPTION';
      itemId: string;
      caption: string;
      expectedVersion: number;
    }
  | {
      commandId: string;
      type: 'MOVE_ITEM';
      itemId: string;
      x: number;
      y: number;
      expectedVersion: number;
    }
  | {
      commandId: string;
      type: 'DELETE_ITEM';
      itemId: string;
      expectedVersion?: number;
    }
  | {
      commandId: string;
      type: 'CREATE_LINK';
      linkId: string;
      fromId: string;
      toId: string;
      color?: LinkColor;
      label?: string;
    }
  | {
      commandId: string;
      type: 'UPDATE_LINK_LABEL';
      linkId: string;
      label: string;
      expectedVersion: number;
    }
  | {
      commandId: string;
      type: 'DELETE_LINK';
      linkId: string;
    }
  | {
      commandId: string;
      type: 'RENAME_BOARD';
      title: string;
    };

export type RejectionCode =
  | 'ITEM_NOT_FOUND'
  | 'LINK_NOT_FOUND'
  | 'DUPLICATE_ITEM'
  | 'DUPLICATE_LINK'
  | 'SELF_LINK_NOT_ALLOWED'
  | 'INVALID_LINK_ENDPOINT'
  | 'VERSION_CONFLICT'
  | 'ASSET_NOT_FOUND'
  | 'INVALID_PAYLOAD';

export interface CommandRejection {
  commandId: string;
  code: RejectionCode;
  reason: string;
}

export interface BoardEvent {
  revision: number;
  commandId: string;
  actorId: string;
  timestamp: number;
  command: BoardCommand;
}

export type ApplyCommandResult =
  | {
      ok: true;
      state: BoardState;
      event: BoardEvent;
    }
  | {
      ok: false;
      rejection: CommandRejection;
    };
