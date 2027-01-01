import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BoardCommand, BoardState, NoteColor } from '../core/types.ts';
import { processImageFile } from '../media/imageProcessor.ts';
import { DragPreviewPayload, PeerInfo } from '../network/transport.ts';
import { GuestConnectionStatus } from '../sync/guestController.ts';
import { BoardToolbar } from './BoardToolbar.tsx';
import styles from './CorkboardCanvas.module.css';
import { LinksLayer } from './LinksLayer.tsx';
import { NoteCard } from './NoteCard.tsx';
import { PhotoCard } from './PhotoCard.tsx';
import { SessionBanner } from './SessionBanner.tsx';

interface CorkboardCanvasProps {
  role: 'host' | 'guest';
  roomCode: string;
  hostPeerId: string | null;
  guestStatus?: GuestConnectionStatus;
  state: BoardState | null;
  peers: PeerInfo[];
  dragPreviews: Record<string, DragPreviewPayload>;
  toastMessage: string | null;
  getAssetBlob: (assetId: string) => Blob | undefined;
  onDispatchCommand: (command: BoardCommand) => void;
  onUploadPhoto: (file: File, x: number, y: number) => Promise<void>;
  onSendDragPreview: (itemId: string, x: number, y: number) => void;
  onSaveLocalCopy?: () => void;
  onNotify: (msg: string) => void;
  onBack: () => void;
}

export const CorkboardCanvas: React.FC<CorkboardCanvasProps> = ({
  role,
  roomCode,
  hostPeerId,
  guestStatus,
  state,
  peers,
  dragPreviews,
  toastMessage,
  getAssetBlob,
  onDispatchCommand,
  onUploadPhoto,
  onSendDragPreview,
  onSaveLocalCopy,
  onNotify,
  onBack,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [pan, setPan] = useState({ x: 80, y: 60 });
  const [zoom, setZoom] = useState(1);
  const [isPanning, setIsPanning] = useState(false);

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [linkModeActive, setLinkModeActive] = useState(false);
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);

  const [localDrag, setLocalDrag] = useState<{
    itemId: string;
    x: number;
    y: number;
  } | null>(null);

  const lastPreviewSentRef = useRef(0);
  const readOnly = role === 'guest' && guestStatus !== 'connected';

  const getViewportCenterWorld = useCallback(() => {
    const el = viewportRef.current;
    const w = el ? el.clientWidth : 800;
    const h = el ? el.clientHeight : 600;
    return {
      x: Math.round((w / 2 - pan.x) / zoom - 110),
      y: Math.round((h / 2 - pan.y) / zoom - 75),
    };
  }, [pan.x, pan.y, zoom]);

  const handleAddNote = useCallback(() => {
    if (readOnly) return;
    const center = getViewportCenterWorld();
    const jitter = () => Math.round((Math.random() - 0.5) * 40);
    onDispatchCommand({
      commandId: crypto.randomUUID(),
      type: 'CREATE_NOTE',
      itemId: crypto.randomUUID(),
      x: center.x + jitter(),
      y: center.y + jitter(),
      text: '',
      color: 'yellow',
    });
  }, [getViewportCenterWorld, onDispatchCommand, readOnly]);

  const handlePhotoAt = useCallback(
    async (file: File, clientX?: number, clientY?: number) => {
      if (readOnly) return;
      let worldX = 0;
      let worldY = 0;
      if (clientX !== undefined && clientY !== undefined && viewportRef.current) {
        const rect = viewportRef.current.getBoundingClientRect();
        worldX = Math.round((clientX - rect.left - pan.x) / zoom - 120);
        worldY = Math.round((clientY - rect.top - pan.y) / zoom - 100);
      } else {
        const center = getViewportCenterWorld();
        worldX = center.x;
        worldY = center.y;
      }
      try {
        await onUploadPhoto(file, worldX, worldY);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Failed to add photo.');
      }
    },
    [getViewportCenterWorld, onNotify, onUploadPhoto, pan.x, pan.y, readOnly, zoom]
  );

  // Paste image from clipboard
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (readOnly) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void handlePhotoAt(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handlePhotoAt, readOnly]);

  // Keyboard shortcuts: Escape cancels link mode, Delete removes selected item/link
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLinkModeActive(false);
        setLinkSourceId(null);
        setSelectedItemId(null);
        setSelectedLinkId(null);
        return;
      }

      if (readOnly) return;
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isEditingText) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedItemId && state?.items[selectedItemId]) {
          onDispatchCommand({
            commandId: crypto.randomUUID(),
            type: 'DELETE_ITEM',
            itemId: selectedItemId,
          });
          setSelectedItemId(null);
        } else if (selectedLinkId && state?.links[selectedLinkId]) {
          onDispatchCommand({
            commandId: crypto.randomUUID(),
            type: 'DELETE_LINK',
            linkId: selectedLinkId,
          });
          setSelectedLinkId(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDispatchCommand, readOnly, selectedItemId, selectedLinkId, state]);

  const startPanning = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setSelectedItemId(null);
    setSelectedLinkId(null);
    setIsPanning(true);

    const startX = e.clientX;
    const startY = e.clientY;
    const originPan = { ...pan };

    const onMove = (ev: PointerEvent) => {
      setPan({
        x: originPan.x + (ev.clientX - startX),
        y: originPan.y + (ev.clientY - startY),
      });
    };

    const onUp = () => {
      setIsPanning(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startItemDrag = (itemId: string, startItemX: number, startItemY: number, version: number, e: React.PointerEvent) => {
    if (readOnly || e.button !== 0) return;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    let latestX = startItemX;
    let latestY = startItemY;

    const onMove = (ev: PointerEvent) => {
      latestX = Math.round(startItemX + (ev.clientX - startClientX) / zoom);
      latestY = Math.round(startItemY + (ev.clientY - startClientY) / zoom);
      setLocalDrag({ itemId, x: latestX, y: latestY });

      const now = Date.now();
      if (now - lastPreviewSentRef.current >= 50) {
        lastPreviewSentRef.current = now;
        onSendDragPreview(itemId, latestX, latestY);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setLocalDrag(null);
      if (latestX !== startItemX || latestY !== startItemY) {
        onDispatchCommand({
          commandId: crypto.randomUUID(),
          type: 'MOVE_ITEM',
          itemId,
          x: latestX,
          y: latestY,
          expectedVersion: version,
        });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleCompleteLink = (targetItemId: string) => {
    if (readOnly) return;
    if (!linkSourceId) {
      setLinkSourceId(targetItemId);
      return;
    }
    if (linkSourceId === targetItemId) {
      onNotify('Pick a different item to connect.');
      return;
    }
    const newLinkId = crypto.randomUUID();
    onDispatchCommand({
      commandId: crypto.randomUUID(),
      type: 'CREATE_LINK',
      linkId: newLinkId,
      fromId: linkSourceId,
      toId: targetItemId,
      color: 'red',
    });
    setLinkModeActive(false);
    setLinkSourceId(null);
    setSelectedItemId(null);
    setSelectedLinkId(newLinkId);
  };

  const mergedPreviews: Record<string, DragPreviewPayload> = {
    ...dragPreviews,
    ...(localDrag
      ? {
          [localDrag.itemId]: {
            itemId: localDrag.itemId,
            x: localDrag.x,
            y: localDrag.y,
            actorName: 'You',
          },
        }
      : {}),
  };

  return (
    <div className={styles.shell}>
      <BoardToolbar
        title={state?.title ?? 'Connecting...'}
        role={role}
        roomCode={roomCode}
        hostPeerId={hostPeerId}
        peers={peers}
        zoom={zoom}
        linkModeActive={linkModeActive}
        readOnly={readOnly || !state}
        onBack={onBack}
        onRenameBoard={(title) =>
          onDispatchCommand({
            commandId: crypto.randomUUID(),
            type: 'RENAME_BOARD',
            title,
          })
        }
        onAddNote={handleAddNote}
        onAddPhotoFile={(file) => void handlePhotoAt(file)}
        onToggleLinkMode={() => {
          setLinkModeActive((prev) => !prev);
          setLinkSourceId(null);
        }}
        onZoomChange={setZoom}
      />

      <SessionBanner
        role={role}
        guestStatus={guestStatus}
        toastMessage={toastMessage}
        onSaveLocalCopy={onSaveLocalCopy}
      />

      <div
        ref={viewportRef}
        className={`${styles.viewport} ${isPanning ? styles.viewportPanning : ''} ${
          linkModeActive ? styles.viewportLinkMode : ''
        }`}
        onPointerDown={startPanning}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.08 : -0.08;
          setZoom((z) => Math.min(2.2, Math.max(0.35, Number((z + delta).toFixed(2)))));
        }}
        onDragOver={(e) => {
          if (!readOnly) e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (readOnly) return;
          const file = e.dataTransfer.files?.[0];
          if (file && file.type.startsWith('image/')) {
            void handlePhotoAt(file, e.clientX, e.clientY);
          }
        }}
      >
        {state && (
          <div
            className={styles.world}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
          >
            <LinksLayer
              items={state.items}
              links={state.links}
              dragPreviews={mergedPreviews}
              selectedLinkId={selectedLinkId}
              readOnly={readOnly}
              onSelectLink={(linkId) => {
                setSelectedLinkId(linkId);
                setSelectedItemId(null);
              }}
              onUpdateLinkLabel={(linkId, label, expectedVersion) =>
                onDispatchCommand({
                  commandId: crypto.randomUUID(),
                  type: 'UPDATE_LINK_LABEL',
                  linkId,
                  label,
                  expectedVersion,
                })
              }
              onDeleteLink={(linkId) => {
                onDispatchCommand({
                  commandId: crypto.randomUUID(),
                  type: 'DELETE_LINK',
                  linkId,
                });
                setSelectedLinkId(null);
              }}
            />

            {Object.values(state.items).map((item) => {
              const preview = mergedPreviews[item.id];
              const x = preview ? preview.x : item.x;
              const y = preview ? preview.y : item.y;

              if (item.type === 'note') {
                return (
                  <NoteCard
                    key={item.id}
                    item={item}
                    x={x}
                    y={y}
                    selected={selectedItemId === item.id}
                    isLinkSource={linkSourceId === item.id}
                    linkModeActive={linkModeActive}
                    readOnly={readOnly}
                    onSelect={() => {
                      setSelectedItemId(item.id);
                      setSelectedLinkId(null);
                    }}
                    onStartDrag={(e) => startItemDrag(item.id, item.x, item.y, item.version, e)}
                    onUpdateText={(text: string, color?: NoteColor) =>
                      onDispatchCommand({
                        commandId: crypto.randomUUID(),
                        type: 'UPDATE_NOTE',
                        itemId: item.id,
                        text,
                        color,
                        expectedVersion: item.version,
                      })
                    }
                    onStartLink={() => {
                      setLinkModeActive(true);
                      setLinkSourceId(item.id);
                    }}
                    onCompleteLink={() => handleCompleteLink(item.id)}
                    onDelete={() => {
                      onDispatchCommand({
                        commandId: crypto.randomUUID(),
                        type: 'DELETE_ITEM',
                        itemId: item.id,
                      });
                      setSelectedItemId(null);
                    }}
                  />
                );
              }

              return (
                <PhotoCard
                  key={item.id}
                  item={item}
                  x={x}
                  y={y}
                  blob={getAssetBlob(item.assetId)}
                  selected={selectedItemId === item.id}
                  isLinkSource={linkSourceId === item.id}
                  linkModeActive={linkModeActive}
                  readOnly={readOnly}
                  onSelect={() => {
                    setSelectedItemId(item.id);
                    setSelectedLinkId(null);
                  }}
                  onStartDrag={(e) => startItemDrag(item.id, item.x, item.y, item.version, e)}
                  onUpdateCaption={(caption) =>
                    onDispatchCommand({
                      commandId: crypto.randomUUID(),
                      type: 'UPDATE_PHOTO_CAPTION',
                      itemId: item.id,
                      caption,
                      expectedVersion: item.version,
                    })
                  }
                  onStartLink={() => {
                    setLinkModeActive(true);
                    setLinkSourceId(item.id);
                  }}
                  onCompleteLink={() => handleCompleteLink(item.id)}
                  onDelete={() => {
                    onDispatchCommand({
                      commandId: crypto.randomUUID(),
                      type: 'DELETE_ITEM',
                      itemId: item.id,
                    });
                    setSelectedItemId(null);
                  }}
                />
              );
            })}
          </div>
        )}

        {linkModeActive && (
          <div className={styles.hintOverlay}>
            {linkSourceId
              ? 'Click a second note or photo to create a link (Esc to cancel)'
              : 'Click the first note or photo to start a link (Esc to cancel)'}
          </div>
        )}
      </div>
    </div>
  );
};

// Re-export helper for App
export { processImageFile };
