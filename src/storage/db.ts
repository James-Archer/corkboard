import { DBSchema, IDBPDatabase, openDB } from 'idb';
import { createEmptyBoard } from '../core/engine.ts';
import { AssetMeta, BoardState } from '../core/types.ts';

export interface StoredAsset {
  assetId: string;
  blob: Blob;
  mimeType: string;
  byteLength: number;
  createdAt: number;
}

export interface BoardSummary {
  id: string;
  title: string;
  revision: number;
  updatedAt: number;
  itemCount: number;
  linkCount: number;
}

interface CorkboardDBSchema extends DBSchema {
  boards: {
    key: string;
    value: BoardState;
    indexes: { 'by-updatedAt': number };
  };
  assets: {
    key: string;
    value: StoredAsset;
  };
}

const DEFAULT_DB_NAME = 'corkboard-local-db';
const DB_VERSION = 1;

export async function openCorkboardDB(dbName = DEFAULT_DB_NAME): Promise<IDBPDatabase<CorkboardDBSchema>> {
  return openDB<CorkboardDBSchema>(dbName, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('boards')) {
        const boardStore = db.createObjectStore('boards', { keyPath: 'id' });
        boardStore.createIndex('by-updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains('assets')) {
        db.createObjectStore('assets', { keyPath: 'assetId' });
      }
    },
  });
}

export class CorkboardStorage {
  private dbPromise: Promise<IDBPDatabase<CorkboardDBSchema>>;

  constructor(dbName = DEFAULT_DB_NAME) {
    this.dbPromise = openCorkboardDB(dbName);
  }

  async listBoards(): Promise<BoardSummary[]> {
    const db = await this.dbPromise;
    const all = await db.getAll('boards');
    return all
      .map((b) => ({
        id: b.id,
        title: b.title,
        revision: b.revision,
        updatedAt: b.updatedAt,
        itemCount: Object.keys(b.items).length,
        linkCount: Object.keys(b.links).length,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async createBoard(title: string, id: string = crypto.randomUUID()): Promise<BoardState> {
    const db = await this.dbPromise;
    const board = createEmptyBoard(id, title.trim() || 'Untitled Corkboard');
    await db.put('boards', board);
    return board;
  }

  async getBoard(boardId: string): Promise<BoardState | undefined> {
    const db = await this.dbPromise;
    return db.get('boards', boardId);
  }

  async saveBoard(board: BoardState): Promise<void> {
    const db = await this.dbPromise;
    await db.put('boards', board);
  }

  async deleteBoard(boardId: string): Promise<void> {
    const db = await this.dbPromise;
    await db.delete('boards', boardId);
    await this.cleanupOrphanAssets();
  }

  async putAsset(meta: AssetMeta, blob: Blob): Promise<void> {
    const db = await this.dbPromise;
    const existing = await db.get('assets', meta.assetId);
    if (existing) return; // Deduplicated by content hash
    await db.put('assets', {
      assetId: meta.assetId,
      blob,
      mimeType: meta.mimeType,
      byteLength: meta.byteLength,
      createdAt: Date.now(),
    });
  }

  async getAsset(assetId: string): Promise<Blob | undefined> {
    const db = await this.dbPromise;
    const rec = await db.get('assets', assetId);
    return rec?.blob;
  }

  async hasAsset(assetId: string): Promise<boolean> {
    const db = await this.dbPromise;
    const key = await db.getKey('assets', assetId);
    return key !== undefined;
  }

  async saveSnapshotAsNewBoard(
    snapshot: BoardState,
    assetBlobs: Map<string, Blob>,
    customTitle?: string
  ): Promise<BoardState> {
    const db = await this.dbPromise;
    const now = Date.now();
    const newId = crypto.randomUUID();
    const copy: BoardState = {
      ...snapshot,
      id: newId,
      title: customTitle ?? `${snapshot.title} (Copy)`,
      createdAt: now,
      updatedAt: now,
    };

    for (const [assetId, meta] of Object.entries(copy.assets)) {
      const blob = assetBlobs.get(assetId);
      if (blob) {
        await this.putAsset(meta, blob);
      }
    }

    await db.put('boards', copy);
    return copy;
  }

  async cleanupOrphanAssets(): Promise<number> {
    const db = await this.dbPromise;
    const boards = await db.getAll('boards');
    const referenced = new Set<string>();
    for (const board of boards) {
      for (const item of Object.values(board.items)) {
        if (item.type === 'photo') {
          referenced.add(item.assetId);
        }
      }
    }

    const assetKeys = await db.getAllKeys('assets');
    let deleted = 0;
    for (const key of assetKeys) {
      if (!referenced.has(key)) {
        await db.delete('assets', key);
        deleted += 1;
      }
    }
    return deleted;
  }

  async close(): Promise<void> {
    const db = await this.dbPromise;
    db.close();
  }
}
