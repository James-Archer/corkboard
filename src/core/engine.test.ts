import { describe, expect, it } from 'vitest';
import { applyCommand, applyEvent, createEmptyBoard } from './engine.ts';

describe('corkboard core engine', () => {
  it('creates, updates, moves, and deletes notes', () => {
    let board = createEmptyBoard('b1', 'Test Board', 100);

    const c1 = applyCommand(
      board,
      {
        commandId: 'cmd-1',
        type: 'CREATE_NOTE',
        itemId: 'n1',
        x: 100,
        y: 200,
        text: 'Hello',
        color: 'yellow',
      },
      { actorId: 'host', timestamp: 101 }
    );
    expect(c1.ok).toBe(true);
    if (!c1.ok) return;
    board = c1.state;
    expect(board.revision).toBe(1);
    expect(board.items['n1']?.version).toBe(1);

    const c2 = applyCommand(
      board,
      {
        commandId: 'cmd-2',
        type: 'UPDATE_NOTE',
        itemId: 'n1',
        text: 'Updated',
        color: 'pink',
        expectedVersion: 1,
      },
      { actorId: 'guest-1', timestamp: 102 }
    );
    expect(c2.ok).toBe(true);
    if (!c2.ok) return;
    board = c2.state;
    expect(board.revision).toBe(2);
    const note = board.items['n1'];
    expect(note?.type).toBe('note');
    if (note?.type === 'note') {
      expect(note.text).toBe('Updated');
      expect(note.color).toBe('pink');
      expect(note.version).toBe(2);
    }

    const c3 = applyCommand(
      board,
      {
        commandId: 'cmd-3',
        type: 'MOVE_ITEM',
        itemId: 'n1',
        x: 300,
        y: 400,
        expectedVersion: 2,
      },
      { actorId: 'guest-1', timestamp: 103 }
    );
    expect(c3.ok).toBe(true);
    if (!c3.ok) return;
    board = c3.state;
    expect(board.items['n1']?.x).toBe(300);
    expect(board.items['n1']?.version).toBe(3);
  });

  it('rejects stale version conflicts', () => {
    const board0 = createEmptyBoard('b1');
    const c1 = applyCommand(
      board0,
      {
        commandId: 'cmd-1',
        type: 'CREATE_NOTE',
        itemId: 'n1',
        x: 0,
        y: 0,
        text: 'Initial',
        color: 'blue',
      },
      { actorId: 'host' }
    );
    if (!c1.ok) throw new Error('expected ok');

    const c2 = applyCommand(
      c1.state,
      {
        commandId: 'cmd-2',
        type: 'MOVE_ITEM',
        itemId: 'n1',
        x: 50,
        y: 50,
        expectedVersion: 1,
      },
      { actorId: 'host' }
    );
    if (!c2.ok) throw new Error('expected ok');

    const staleEdit = applyCommand(
      c2.state,
      {
        commandId: 'cmd-3',
        type: 'UPDATE_NOTE',
        itemId: 'n1',
        text: 'Stale edit',
        expectedVersion: 1,
      },
      { actorId: 'guest-2' }
    );
    expect(staleEdit.ok).toBe(false);
    if (!staleEdit.ok) {
      expect(staleEdit.rejection.code).toBe('VERSION_CONFLICT');
    }
  });

  it('validates links and cascade-deletes links when an item is removed', () => {
    let board = createEmptyBoard('b1');
    const r1 = applyCommand(
      board,
      {
        commandId: 'c1',
        type: 'CREATE_NOTE',
        itemId: 'n1',
        x: 10,
        y: 10,
        text: 'A',
        color: 'yellow',
      },
      { actorId: 'host' }
    );
    if (!r1.ok) throw new Error('r1');
    board = r1.state;

    const r2 = applyCommand(
      board,
      {
        commandId: 'c2',
        type: 'CREATE_NOTE',
        itemId: 'n2',
        x: 100,
        y: 100,
        text: 'B',
        color: 'green',
      },
      { actorId: 'host' }
    );
    if (!r2.ok) throw new Error('r2');
    board = r2.state;

    const selfLink = applyCommand(
      board,
      {
        commandId: 'c-self',
        type: 'CREATE_LINK',
        linkId: 'l-self',
        fromId: 'n1',
        toId: 'n1',
      },
      { actorId: 'host' }
    );
    expect(selfLink.ok).toBe(false);
    if (!selfLink.ok) expect(selfLink.rejection.code).toBe('SELF_LINK_NOT_ALLOWED');

    const linkOk = applyCommand(
      board,
      {
        commandId: 'c-link',
        type: 'CREATE_LINK',
        linkId: 'l1',
        fromId: 'n1',
        toId: 'n2',
        color: 'red',
      },
      { actorId: 'host' }
    );
    expect(linkOk.ok).toBe(true);
    if (!linkOk.ok) return;
    board = linkOk.state;

    const dupLink = applyCommand(
      board,
      {
        commandId: 'c-dup',
        type: 'CREATE_LINK',
        linkId: 'l2',
        fromId: 'n2',
        toId: 'n1',
      },
      { actorId: 'guest' }
    );
    expect(dupLink.ok).toBe(false);
    if (!dupLink.ok) expect(dupLink.rejection.code).toBe('DUPLICATE_LINK');

    const labelOk = applyCommand(
      board,
      {
        commandId: 'c-label',
        type: 'UPDATE_LINK_LABEL',
        linkId: 'l1',
        label: 'suspect met here',
        expectedVersion: 1,
      },
      { actorId: 'guest' }
    );
    expect(labelOk.ok).toBe(true);
    if (!labelOk.ok) return;
    board = labelOk.state;
    expect(board.links['l1']?.label).toBe('suspect met here');
    expect(board.links['l1']?.version).toBe(2);

    const staleLabel = applyCommand(
      board,
      {
        commandId: 'c-label-stale',
        type: 'UPDATE_LINK_LABEL',
        linkId: 'l1',
        label: 'stale',
        expectedVersion: 1,
      },
      { actorId: 'host' }
    );
    expect(staleLabel.ok).toBe(false);
    if (!staleLabel.ok) expect(staleLabel.rejection.code).toBe('VERSION_CONFLICT');

    const del = applyCommand(
      board,
      {
        commandId: 'c-del',
        type: 'DELETE_ITEM',
        itemId: 'n1',
      },
      { actorId: 'host' }
    );
    expect(del.ok).toBe(true);
    if (!del.ok) return;
    expect(Object.keys(del.state.links)).toHaveLength(0);
    expect(del.state.items['n2']).toBeDefined();
  });

  it('requires asset presence for CREATE_PHOTO and detects event revision gaps', () => {
    const board = createEmptyBoard('b1');
    const missingAsset = applyCommand(
      board,
      {
        commandId: 'p1',
        type: 'CREATE_PHOTO',
        itemId: 'photo-1',
        x: 10,
        y: 20,
        asset: {
          assetId: 'sha-missing',
          mimeType: 'image/webp',
          width: 400,
          height: 300,
          byteLength: 1024,
        },
        caption: 'Cat',
      },
      { actorId: 'guest', hasAsset: () => false }
    );
    expect(missingAsset.ok).toBe(false);
    if (!missingAsset.ok) expect(missingAsset.rejection.code).toBe('ASSET_NOT_FOUND');

    const gapResult = applyEvent(board, {
      revision: 3,
      commandId: 'x',
      actorId: 'host',
      timestamp: 10,
      command: {
        commandId: 'x',
        type: 'RENAME_BOARD',
        title: 'New Title',
      },
    });
    expect(gapResult.status).toBe('gap');
  });
});
