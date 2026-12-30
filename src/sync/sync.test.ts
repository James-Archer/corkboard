import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createEmptyBoard } from '../core/engine.ts';
import { AssetMeta, CommandRejection } from '../core/types.ts';
import { InMemoryRoomHub } from '../network/inMemoryTransport.ts';
import { CorkboardStorage } from '../storage/db.ts';
import { GuestSessionController } from './guestController.ts';
import { HostSessionController } from './hostController.ts';

const flushAsync = () => new Promise((r) => setTimeout(r, 10));

describe('Host & Guest WebRTC Sync Protocol', () => {
  it('syncs snapshot, accepts valid commands, rejects bad states, transfers photo assets, and saves snapshot on host disconnect', async () => {
    const hub = new InMemoryRoomHub();
    const hostStorage = new CorkboardStorage(`host-db-${crypto.randomUUID()}`);
    const guestStorage = new CorkboardStorage(`guest-db-${crypto.randomUUID()}`);

    const initialBoard = createEmptyBoard('b-host', 'Team Corkboard');
    await hostStorage.saveBoard(initialBoard);

    const hostTransport = hub.connect('peer-host', 'ABC234');
    const host = new HostSessionController(hostTransport, hostStorage, initialBoard, 'Alice');

    // Host creates a note before guest joins
    const n1Res = host.dispatchLocalCommand({
      commandId: 'c1',
      type: 'CREATE_NOTE',
      itemId: 'note-1',
      x: 50,
      y: 60,
      text: 'Host note',
      color: 'yellow',
    });
    expect(n1Res.ok).toBe(true);

    // Guest joins by room code only (no hostPeerId preset)
    const guestTransport = hub.connect('peer-guest', 'ABC234');
    const guest = new GuestSessionController(guestTransport, 'Bob', null);
    const rejections: CommandRejection[] = [];
    guest.onRejection((r) => rejections.push(r));

    await flushAsync();

    // Guest should have received snapshot with note-1
    expect(guest.getSnapshot().status).toBe('connected');
    expect(guest.getSnapshot().state?.items['note-1']).toBeDefined();

    // Guest creates note-2 and links note-1 -> note-2
    await guest.dispatchCommand({
      commandId: 'g1',
      type: 'CREATE_NOTE',
      itemId: 'note-2',
      x: 250,
      y: 120,
      text: 'Guest note',
      color: 'blue',
    });
    await guest.dispatchCommand({
      commandId: 'g2',
      type: 'CREATE_LINK',
      linkId: 'link-1',
      fromId: 'note-1',
      toId: 'note-2',
      color: 'red',
    });
    await flushAsync();

    expect(host.getSnapshot().state.items['note-2']).toBeDefined();
    expect(host.getSnapshot().state.links['link-1']).toBeDefined();
    expect(guest.getSnapshot().state?.revision).toBe(3);

    // Simulate conflict: host deletes note-2 while guest tries to update note-2
    host.dispatchLocalCommand({
      commandId: 'h-del',
      type: 'DELETE_ITEM',
      itemId: 'note-2',
    });
    await guest.dispatchCommand({
      commandId: 'g-stale',
      type: 'UPDATE_NOTE',
      itemId: 'note-2',
      text: 'Should be rejected',
      expectedVersion: 1,
    });
    await flushAsync();

    expect(rejections).toHaveLength(1);
    expect(rejections[0]?.code).toBe('ITEM_NOT_FOUND');
    expect(guest.getSnapshot().state?.items['note-2']).toBeUndefined();
    expect(guest.getSnapshot().state?.links['link-1']).toBeUndefined();

    // Guest uploads a photo and creates a photo item
    const photoMeta: AssetMeta = {
      assetId: 'photo-hash-1',
      mimeType: 'image/webp',
      width: 800,
      height: 600,
      byteLength: 5,
    };
    const photoBlob = new Blob([new Uint8Array([10, 20, 30, 40, 50])], { type: 'image/webp' });
    await guest.uploadAsset(photoMeta, photoBlob);
    await guest.dispatchCommand({
      commandId: 'g-photo',
      type: 'CREATE_PHOTO',
      itemId: 'photo-1',
      x: 400,
      y: 200,
      asset: photoMeta,
      caption: 'Whiteboard',
    });
    await flushAsync();

    expect(host.getSnapshot().state.items['photo-1']).toBeDefined();
    expect(await hostStorage.hasAsset('photo-hash-1')).toBe(true);

    // Second guest joins and lazily receives the photo asset
    const guest2Transport = hub.connect('peer-guest-2', 'ABC234');
    const guest2 = new GuestSessionController(guest2Transport, 'Cara', null);
    await flushAsync();

    expect(guest2.getSnapshot().state?.items['photo-1']).toBeDefined();
    expect(guest2.getAssetBlob('photo-hash-1')).toBeDefined();

    // Host disconnects -> guests go read-only and can save local copy
    await host.dispose();
    await flushAsync();

    expect(guest.getSnapshot().status).toBe('disconnected');
    expect(guest.getSnapshot().state?.items['photo-1']).toBeDefined();

    const savedCopy = await guest.saveSnapshotToLocal(guestStorage);
    expect(savedCopy.items['photo-1']).toBeDefined();
    expect(await guestStorage.hasAsset('photo-hash-1')).toBe(true);

    await guest.dispose();
    await guest2.dispose();
    await hostStorage.close();
    await guestStorage.close();
  });
});
