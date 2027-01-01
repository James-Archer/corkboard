import {
    ApplyCommandResult,
    BoardCommand,
    BoardEvent,
    BoardItem,
    BoardLink,
    BoardState,
    CommandRejection,
    LinkColor,
    NoteColor,
} from './types.ts';

const VALID_NOTE_COLORS = new Set<NoteColor>(['yellow', 'pink', 'blue', 'green', 'orange']);
const VALID_LINK_COLORS = new Set<LinkColor>(['red', 'blue', 'gold', 'green', 'charcoal']);
const MAX_NOTE_TEXT_LENGTH = 5000;
const MAX_CAPTION_LENGTH = 500;
const MAX_LINK_LABEL_LENGTH = 80;
const MAX_TITLE_LENGTH = 120;
const MAX_COORD = 50000;

export function createEmptyBoard(id: string, title = 'Untitled Corkboard', now = Date.now()): BoardState {
  return {
    id,
    title,
    revision: 0,
    createdAt: now,
    updatedAt: now,
    items: {},
    links: {},
    assets: {},
  };
}

function reject(
  commandId: string,
  code: CommandRejection['code'],
  reason: string
): ApplyCommandResult {
  return {
    ok: false,
    rejection: { commandId, code, reason },
  };
}

function isValidCoord(n: number): boolean {
  return Number.isFinite(n) && Math.abs(n) <= MAX_COORD;
}

function isValidId(id: string): boolean {
  return typeof id === 'string' && id.trim().length > 0 && id.length <= 128;
}

export interface CommandContext {
  actorId: string;
  timestamp?: number;
  hasAsset?: (assetId: string) => boolean;
}

/**
 * Pure host-authoritative command validator and state reducer.
 * Every host and guest mutation must pass through this function.
 */
export function applyCommand(
  state: BoardState,
  command: BoardCommand,
  ctx: CommandContext
): ApplyCommandResult {
  const timestamp = ctx.timestamp ?? Date.now();
  const nextRevision = state.revision + 1;

  if (!isValidId(command.commandId)) {
    return reject(command.commandId || 'unknown', 'INVALID_PAYLOAD', 'Missing commandId.');
  }

  switch (command.type) {
    case 'CREATE_NOTE': {
      if (!isValidId(command.itemId)) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Invalid note ID.');
      }
      if (state.items[command.itemId]) {
        return reject(command.commandId, 'DUPLICATE_ITEM', 'Item already exists.');
      }
      if (!isValidCoord(command.x) || !isValidCoord(command.y)) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Invalid note coordinates.');
      }
      if (typeof command.text !== 'string' || command.text.length > MAX_NOTE_TEXT_LENGTH) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Note text exceeds allowed length.');
      }
      if (!VALID_NOTE_COLORS.has(command.color)) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Invalid note color.');
      }

      const newItem: BoardItem = {
        id: command.itemId,
        type: 'note',
        x: Math.round(command.x),
        y: Math.round(command.y),
        text: command.text,
        color: command.color,
        version: 1,
        updatedAt: timestamp,
        updatedBy: ctx.actorId,
      };

      return {
        ok: true,
        state: {
          ...state,
          revision: nextRevision,
          updatedAt: timestamp,
          items: { ...state.items, [newItem.id]: newItem },
        },
        event: {
          revision: nextRevision,
          commandId: command.commandId,
          actorId: ctx.actorId,
          timestamp,
          command,
        },
      };
    }

    case 'UPDATE_NOTE': {
      const existing = state.items[command.itemId];
      if (!existing || existing.type !== 'note') {
        return reject(command.commandId, 'ITEM_NOT_FOUND', 'Note no longer exists.');
      }
      if (existing.version !== command.expectedVersion) {
        return reject(
          command.commandId,
          'VERSION_CONFLICT',
          'Note was modified by another user. Please review and try again.'
        );
      }
      if (typeof command.text !== 'string' || command.text.length > MAX_NOTE_TEXT_LENGTH) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Note text exceeds allowed length.');
      }
      if (command.color !== undefined && !VALID_NOTE_COLORS.has(command.color)) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Invalid note color.');
      }

      const updated: BoardItem = {
        ...existing,
        text: command.text,
        color: command.color ?? existing.color,
        version: existing.version + 1,
        updatedAt: timestamp,
        updatedBy: ctx.actorId,
      };

      return {
        ok: true,
        state: {
          ...state,
          revision: nextRevision,
          updatedAt: timestamp,
          items: { ...state.items, [updated.id]: updated },
        },
        event: {
          revision: nextRevision,
          commandId: command.commandId,
          actorId: ctx.actorId,
          timestamp,
          command,
        },
      };
    }

    case 'CREATE_PHOTO': {
      if (!isValidId(command.itemId)) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Invalid photo ID.');
      }
      if (state.items[command.itemId]) {
        return reject(command.commandId, 'DUPLICATE_ITEM', 'Item already exists.');
      }
      if (!isValidCoord(command.x) || !isValidCoord(command.y)) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Invalid photo coordinates.');
      }
      if (!command.asset || !isValidId(command.asset.assetId)) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Missing photo asset metadata.');
      }
      if (
        !Number.isFinite(command.asset.width) ||
        !Number.isFinite(command.asset.height) ||
        command.asset.width <= 0 ||
        command.asset.height <= 0
      ) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Invalid photo dimensions.');
      }
      if (typeof command.caption !== 'string' || command.caption.length > MAX_CAPTION_LENGTH) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Caption exceeds allowed length.');
      }
      if (ctx.hasAsset && !ctx.hasAsset(command.asset.assetId)) {
        return reject(
          command.commandId,
          'ASSET_NOT_FOUND',
          'Photo image data has not arrived on host yet.'
        );
      }

      const newItem: BoardItem = {
        id: command.itemId,
        type: 'photo',
        x: Math.round(command.x),
        y: Math.round(command.y),
        assetId: command.asset.assetId,
        caption: command.caption,
        width: command.asset.width,
        height: command.asset.height,
        version: 1,
        updatedAt: timestamp,
        updatedBy: ctx.actorId,
      };

      return {
        ok: true,
        state: {
          ...state,
          revision: nextRevision,
          updatedAt: timestamp,
          items: { ...state.items, [newItem.id]: newItem },
          assets: { ...state.assets, [command.asset.assetId]: command.asset },
        },
        event: {
          revision: nextRevision,
          commandId: command.commandId,
          actorId: ctx.actorId,
          timestamp,
          command,
        },
      };
    }

    case 'UPDATE_PHOTO_CAPTION': {
      const existing = state.items[command.itemId];
      if (!existing || existing.type !== 'photo') {
        return reject(command.commandId, 'ITEM_NOT_FOUND', 'Photo no longer exists.');
      }
      if (existing.version !== command.expectedVersion) {
        return reject(
          command.commandId,
          'VERSION_CONFLICT',
          'Photo caption was modified by another user.'
        );
      }
      if (typeof command.caption !== 'string' || command.caption.length > MAX_CAPTION_LENGTH) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Caption exceeds allowed length.');
      }

      const updated: BoardItem = {
        ...existing,
        caption: command.caption,
        version: existing.version + 1,
        updatedAt: timestamp,
        updatedBy: ctx.actorId,
      };

      return {
        ok: true,
        state: {
          ...state,
          revision: nextRevision,
          updatedAt: timestamp,
          items: { ...state.items, [updated.id]: updated },
        },
        event: {
          revision: nextRevision,
          commandId: command.commandId,
          actorId: ctx.actorId,
          timestamp,
          command,
        },
      };
    }

    case 'MOVE_ITEM': {
      const existing = state.items[command.itemId];
      if (!existing) {
        return reject(command.commandId, 'ITEM_NOT_FOUND', 'Item no longer exists.');
      }
      if (existing.version !== command.expectedVersion) {
        return reject(
          command.commandId,
          'VERSION_CONFLICT',
          'Item was moved or edited by another user.'
        );
      }
      if (!isValidCoord(command.x) || !isValidCoord(command.y)) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Invalid coordinates.');
      }

      const updated: BoardItem = {
        ...existing,
        x: Math.round(command.x),
        y: Math.round(command.y),
        version: existing.version + 1,
        updatedAt: timestamp,
        updatedBy: ctx.actorId,
      };

      return {
        ok: true,
        state: {
          ...state,
          revision: nextRevision,
          updatedAt: timestamp,
          items: { ...state.items, [updated.id]: updated },
        },
        event: {
          revision: nextRevision,
          commandId: command.commandId,
          actorId: ctx.actorId,
          timestamp,
          command,
        },
      };
    }

    case 'DELETE_ITEM': {
      const existing = state.items[command.itemId];
      if (!existing) {
        return reject(command.commandId, 'ITEM_NOT_FOUND', 'Item was already deleted.');
      }
      if (command.expectedVersion !== undefined && existing.version !== command.expectedVersion) {
        return reject(
          command.commandId,
          'VERSION_CONFLICT',
          'Item changed before it could be deleted.'
        );
      }

      const nextItems = { ...state.items };
      delete nextItems[command.itemId];

      // Cascade-delete any links connected to this item
      const nextLinks: Record<string, BoardLink> = {};
      for (const [linkId, link] of Object.entries(state.links)) {
        if (link.fromId !== command.itemId && link.toId !== command.itemId) {
          nextLinks[linkId] = link;
        }
      }

      return {
        ok: true,
        state: {
          ...state,
          revision: nextRevision,
          updatedAt: timestamp,
          items: nextItems,
          links: nextLinks,
        },
        event: {
          revision: nextRevision,
          commandId: command.commandId,
          actorId: ctx.actorId,
          timestamp,
          command,
        },
      };
    }

    case 'CREATE_LINK': {
      if (!isValidId(command.linkId)) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Invalid link ID.');
      }
      if (state.links[command.linkId]) {
        return reject(command.commandId, 'DUPLICATE_LINK', 'Link ID already exists.');
      }
      if (command.fromId === command.toId) {
        return reject(command.commandId, 'SELF_LINK_NOT_ALLOWED', 'Cannot link an item to itself.');
      }
      if (!state.items[command.fromId] || !state.items[command.toId]) {
        return reject(
          command.commandId,
          'INVALID_LINK_ENDPOINT',
          'One or both linked items no longer exist.'
        );
      }

      const color = command.color ?? 'red';
      if (!VALID_LINK_COLORS.has(color)) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Invalid link color.');
      }

      // Check for duplicate undirected link between the same pair
      const duplicate = Object.values(state.links).some(
        (l) =>
          (l.fromId === command.fromId && l.toId === command.toId) ||
          (l.fromId === command.toId && l.toId === command.fromId)
      );
      if (duplicate) {
        return reject(command.commandId, 'DUPLICATE_LINK', 'These two items are already linked.');
      }

      const newLink: BoardLink = {
        id: command.linkId,
        fromId: command.fromId,
        toId: command.toId,
        color,
        label: command.label?.slice(0, MAX_LINK_LABEL_LENGTH),
        version: 1,
      };

      return {
        ok: true,
        state: {
          ...state,
          revision: nextRevision,
          updatedAt: timestamp,
          links: { ...state.links, [newLink.id]: newLink },
        },
        event: {
          revision: nextRevision,
          commandId: command.commandId,
          actorId: ctx.actorId,
          timestamp,
          command,
        },
      };
    }

    case 'UPDATE_LINK_LABEL': {
      const existing = state.links[command.linkId];
      if (!existing) {
        return reject(command.commandId, 'LINK_NOT_FOUND', 'Link no longer exists.');
      }
      if (existing.version !== command.expectedVersion) {
        return reject(
          command.commandId,
          'VERSION_CONFLICT',
          'Link label was modified by another user.'
        );
      }
      if (typeof command.label !== 'string' || command.label.length > MAX_LINK_LABEL_LENGTH) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Link label exceeds allowed length.');
      }

      const trimmed = command.label.trim();
      const updated: BoardLink = {
        ...existing,
        label: trimmed || undefined,
        version: existing.version + 1,
      };

      return {
        ok: true,
        state: {
          ...state,
          revision: nextRevision,
          updatedAt: timestamp,
          links: { ...state.links, [updated.id]: updated },
        },
        event: {
          revision: nextRevision,
          commandId: command.commandId,
          actorId: ctx.actorId,
          timestamp,
          command,
        },
      };
    }

    case 'DELETE_LINK': {
      if (!state.links[command.linkId]) {
        return reject(command.commandId, 'LINK_NOT_FOUND', 'Link no longer exists.');
      }

      const nextLinks = { ...state.links };
      delete nextLinks[command.linkId];

      return {
        ok: true,
        state: {
          ...state,
          revision: nextRevision,
          updatedAt: timestamp,
          links: nextLinks,
        },
        event: {
          revision: nextRevision,
          commandId: command.commandId,
          actorId: ctx.actorId,
          timestamp,
          command,
        },
      };
    }

    case 'RENAME_BOARD': {
      const trimmed = typeof command.title === 'string' ? command.title.trim() : '';
      if (!trimmed || trimmed.length > MAX_TITLE_LENGTH) {
        return reject(command.commandId, 'INVALID_PAYLOAD', 'Board title must be 1–120 characters.');
      }

      return {
        ok: true,
        state: {
          ...state,
          title: trimmed,
          revision: nextRevision,
          updatedAt: timestamp,
        },
        event: {
          revision: nextRevision,
          commandId: command.commandId,
          actorId: ctx.actorId,
          timestamp,
          command,
        },
      };
    }
  }
}

export type ApplyEventResult =
  | { status: 'applied'; state: BoardState }
  | { status: 'duplicate' }
  | { status: 'gap'; expectedRevision: number; receivedRevision: number };

/**
 * Deterministic event replay used by guests receiving accepted events from the host.
 */
export function applyEvent(state: BoardState, event: BoardEvent): ApplyEventResult {
  if (event.revision <= state.revision) {
    return { status: 'duplicate' };
  }
  if (event.revision !== state.revision + 1) {
    return {
      status: 'gap',
      expectedRevision: state.revision + 1,
      receivedRevision: event.revision,
    };
  }

  const res = applyCommand(state, event.command, {
    actorId: event.actorId,
    timestamp: event.timestamp,
  });

  if (!res.ok) {
    // Host accepted this event; if local state diverged, treat as a gap to force resync
    return {
      status: 'gap',
      expectedRevision: state.revision + 1,
      receivedRevision: event.revision,
    };
  }

  return { status: 'applied', state: res.state };
}
