import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BoardManager } from './components/BoardManager.tsx';
import { CorkboardCanvas, processImageFile } from './components/CorkboardCanvas.tsx';
import { BoardCommand } from './core/types.ts';
import { createTrysteroTransport } from './network/trysteroTransport.ts';
import { BoardSummary, CorkboardStorage } from './storage/db.ts';
import { loadPreferences, savePreferences, UserPreferences } from './storage/prefs.ts';
import {
    GuestSessionController,
    GuestSessionSnapshot,
} from './sync/guestController.ts';
import {
    generateRoomCode,
    HostSessionController,
    HostSessionSnapshot,
} from './sync/hostController.ts';

type ActiveSession =
  | {
      role: 'host';
      roomCode: string;
      hostPeerId: string;
      controller: HostSessionController;
    }
  | {
      role: 'guest';
      roomCode: string;
      controller: GuestSessionController;
    };

function parseJoinHash(): { roomCode: string; hostPeerId: string | null } | null {
  const hash = window.location.hash;
  if (!hash.startsWith('#')) return null;
  const params = new URLSearchParams(hash.slice(1));
  const code = params.get('join')?.trim().toUpperCase();
  if (!code) return null;
  const host = params.get('host')?.trim() || null;
  return { roomCode: code, hostPeerId: host };
}

export const App: React.FC = () => {
  const storageRef = useRef<CorkboardStorage | null>(null);
  if (!storageRef.current) {
    storageRef.current = new CorkboardStorage();
  }
  const storage = storageRef.current;

  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [hostSnap, setHostSnap] = useState<HostSessionSnapshot | null>(null);
  const [guestSnap, setGuestSnap] = useState<GuestSessionSnapshot | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3500);
  }, []);

  const refreshBoards = useCallback(async () => {
    const list = await storage.listBoards();
    setBoards(list);
  }, [storage]);

  useEffect(() => {
    void refreshBoards();
  }, [refreshBoards]);

  const closeCurrentSession = useCallback(async () => {
    if (!session) return;
    await session.controller.dispose();
    setSession(null);
    setHostSnap(null);
    setGuestSnap(null);
    if (window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    await refreshBoards();
  }, [refreshBoards, session]);

  const startHostSession = useCallback(
    async (boardId: string) => {
      const board = await storage.getBoard(boardId);
      if (!board) {
        notify('Board not found in local storage.');
        return;
      }

      const roomCode = generateRoomCode();
      const transport = createTrysteroTransport(roomCode, prefs.turnServer);
      const controller = new HostSessionController(
        transport,
        storage,
        board,
        prefs.displayName
      );
      await controller.initAssets();

      const nextPrefs = { ...prefs, lastBoardId: board.id };
      setPrefs(nextPrefs);
      savePreferences(nextPrefs);

      setSession({
        role: 'host',
        roomCode,
        hostPeerId: transport.selfId,
        controller,
      });
    },
    [notify, prefs, storage]
  );

  const handleCreateAndHost = useCallback(
    async (title: string) => {
      const board = await storage.createBoard(title);
      await refreshBoards();
      await startHostSession(board.id);
    },
    [refreshBoards, startHostSession, storage]
  );

  const startGuestSession = useCallback(
    (roomCode: string, expectedHostPeerId: string | null = null) => {
      const transport = createTrysteroTransport(roomCode, prefs.turnServer);
      const controller = new GuestSessionController(
        transport,
        prefs.displayName,
        expectedHostPeerId
      );
      setSession({
        role: 'guest',
        roomCode,
        controller,
      });
    },
    [prefs.displayName, prefs.turnServer]
  );

  // Auto-join from #join=... hash on initial load
  useEffect(() => {
    const parsed = parseJoinHash();
    if (parsed) {
      startGuestSession(parsed.roomCode, parsed.hostPeerId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Subscribe to active controller updates
  useEffect(() => {
    if (!session) return;
    if (session.role === 'host') {
      return session.controller.subscribe((snap) => setHostSnap(snap));
    }
    const unsubSnap = session.controller.subscribe((snap) => setGuestSnap(snap));
    const unsubRej = session.controller.onRejection((rej) => {
      notify(rej.reason);
    });
    return () => {
      unsubSnap();
      unsubRej();
    };
  }, [notify, session]);

  const handleDispatchCommand = useCallback(
    (command: BoardCommand) => {
      if (!session) return;
      if (session.role === 'host') {
        const res = session.controller.dispatchLocalCommand(command);
        if (!res.ok) notify(res.rejection.reason);
      } else {
        void session.controller.dispatchCommand(command).catch((err) => {
          notify(err instanceof Error ? err.message : 'Failed to send update.');
        });
      }
    },
    [notify, session]
  );

  const handleUploadPhoto = useCallback(
    async (file: File, x: number, y: number) => {
      if (!session) return;
      const processed = await processImageFile(file);
      if (session.role === 'host') {
        await session.controller.storeLocalAsset(processed.meta, processed.blob);
        const res = session.controller.dispatchLocalCommand({
          commandId: crypto.randomUUID(),
          type: 'CREATE_PHOTO',
          itemId: crypto.randomUUID(),
          x,
          y,
          asset: processed.meta,
          caption: '',
        });
        if (!res.ok) notify(res.rejection.reason);
      } else {
        await session.controller.uploadAsset(processed.meta, processed.blob);
        await session.controller.dispatchCommand({
          commandId: crypto.randomUUID(),
          type: 'CREATE_PHOTO',
          itemId: crypto.randomUUID(),
          x,
          y,
          asset: processed.meta,
          caption: '',
        });
      }
    },
    [notify, session]
  );

  const handleSaveLocalCopy = useCallback(async () => {
    if (!session || session.role !== 'guest') return;
    try {
      const saved = await session.controller.saveSnapshotToLocal(storage);
      await refreshBoards();
      notify(`Saved local copy: "${saved.title}"`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save local copy.');
    }
  }, [notify, refreshBoards, session, storage]);

  if (!session) {
    return (
      <BoardManager
        boards={boards}
        prefs={prefs}
        onCreateAndHost={(title) => void handleCreateAndHost(title)}
        onHostBoard={(id) => void startHostSession(id)}
        onDeleteBoard={(id) =>
          void storage.deleteBoard(id).then(() => refreshBoards())
        }
        onJoinByCode={(code) => startGuestSession(code, null)}
        onSavePrefs={(next) => {
          setPrefs(next);
          savePreferences(next);
        }}
      />
    );
  }

  const activeState = session.role === 'host' ? hostSnap?.state ?? null : guestSnap?.state ?? null;
  const activePeers = session.role === 'host' ? hostSnap?.peers ?? [] : guestSnap?.peers ?? [];
  const activePreviews =
    session.role === 'host' ? hostSnap?.dragPreviews ?? {} : guestSnap?.dragPreviews ?? {};
  const hostPeerId =
    session.role === 'host' ? session.hostPeerId : guestSnap?.hostPeerId ?? null;

  return (
    <CorkboardCanvas
      role={session.role}
      roomCode={session.roomCode}
      hostPeerId={hostPeerId}
      guestStatus={session.role === 'guest' ? guestSnap?.status : undefined}
      state={activeState}
      peers={activePeers}
      dragPreviews={activePreviews}
      toastMessage={toast}
      getAssetBlob={(assetId) => session.controller.getAssetBlob(assetId)}
      onDispatchCommand={handleDispatchCommand}
      onUploadPhoto={handleUploadPhoto}
      onSendDragPreview={(itemId, x, y) => session.controller.sendDragPreview(itemId, x, y)}
      onSaveLocalCopy={
        session.role === 'guest' ? () => void handleSaveLocalCopy() : undefined
      }
      onNotify={notify}
      onBack={() => void closeCurrentSession()}
    />
  );
};
