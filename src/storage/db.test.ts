import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../core/engine.ts';
import { AssetMeta } from '../core/types.ts';
import { CorkboardStorage } from './db.ts';

describe('CorkboardStorage (IndexedDB)', () => {
  it('creates, lists, saves, and deletes boards with orphan asset cleanup', async () => {
    const dbName = `test-db-${crypto.randomUUID()}`;
    const storage = new CorkboardStorage(dbName);

    const board = await storage.createBoard('Project Ideas', 'board-1');
    const list1 = await storage.listBoards();
    expect(list1).toHaveLength(1);
    expect(list1[0]?.title).toBe('Project Ideas');

    const meta: AssetMeta = {
      assetId: 'asset-abc',
      mimeType: 'image/webp',
      width: 640,
      height: 480,
      byteLength: 12,
    };
    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' });
    await storage.putAsset(meta, blob);
    expect(await storage.hasAsset('asset-abc')).toBe(true);

    const added = applyCommand(
      board,
      {
        commandId: 'cmd-p',
        type: 'CREATE_PHOTO',
        itemId: 'p1',
        x: 10,
        y: 20,
        asset: meta,
        caption: 'Mockup',
      },
      { actorId: 'host', hasAsset: () => true }
    );
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    await storage.saveBoard(added.state);
    const loaded = await storage.getBoard('board-1');
    expect(loaded?.items['p1']?.type).toBe('photo');

    // Save snapshot copy as a new board
    const snapshotMap = new Map<string, Blob>([['asset-abc', blob]]);
    const copy = await storage.saveSnapshotAsNewBoard(added.state, snapshotMap, 'Copied Board');
    expect(copy.id).not.toBe('board-1');
    expect(copy.title).toBe('Copied Board');
    expect((await storage.listBoards())).toHaveLength(2);

    // Deleting first board keeps asset because copy still references it
    await storage.deleteBoard('board-1');
    expect(await storage.hasAsset('asset-abc')).toBe(true);

    // Deleting copy cleans up the unreferenced asset
    await storage.deleteBoard(copy.id);
    expect(await storage.hasAsset('asset-abc')).toBe(false);

    await storage.close();
  });
});
