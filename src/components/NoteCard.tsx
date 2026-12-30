import React, { useEffect, useState } from 'react';
import { NoteColor, NoteItem } from '../core/types.ts';
import styles from './CorkboardCanvas.module.css';

const NOTE_COLORS: { id: NoteColor; hex: string; cls: string }[] = [
  { id: 'yellow', hex: '#fff6a9', cls: styles.noteYellow ?? '' },
  { id: 'pink', hex: '#ffd1dc', cls: styles.notePink ?? '' },
  { id: 'blue', hex: '#cce8ff', cls: styles.noteBlue ?? '' },
  { id: 'green', hex: '#d3f5c8', cls: styles.noteGreen ?? '' },
  { id: 'orange', hex: '#ffe0b2', cls: styles.noteOrange ?? '' },
];

interface NoteCardProps {
  item: NoteItem;
  x: number;
  y: number;
  selected: boolean;
  isLinkSource: boolean;
  linkModeActive: boolean;
  readOnly: boolean;
  onSelect: () => void;
  onStartDrag: (e: React.PointerEvent) => void;
  onUpdateText: (text: string, color?: NoteColor) => void;
  onStartLink: () => void;
  onCompleteLink: () => void;
  onDelete: () => void;
}

export const NoteCard: React.FC<NoteCardProps> = ({
  item,
  x,
  y,
  selected,
  isLinkSource,
  linkModeActive,
  readOnly,
  onSelect,
  onStartDrag,
  onUpdateText,
  onStartLink,
  onCompleteLink,
  onDelete,
}) => {
  const [draft, setDraft] = useState(item.text);

  useEffect(() => {
    setDraft(item.text);
  }, [item.text, item.version]);

  const colorClass = NOTE_COLORS.find((c) => c.id === item.color)?.cls ?? styles.noteYellow;

  const commitIfChanged = () => {
    if (!readOnly && draft !== item.text) {
      onUpdateText(draft);
    }
  };

  return (
    <div
      className={`${styles.card} ${styles.noteCard} ${colorClass} ${
        selected ? styles.cardSelected : ''
      } ${isLinkSource ? styles.cardLinkSource : ''}`}
      style={{ left: x, top: y }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (linkModeActive && !readOnly) {
          onCompleteLink();
          return;
        }
        onSelect();
      }}
    >
      <div className={styles.pin} />
      <div
        className={styles.cardHeader}
        onPointerDown={(e) => {
          if (linkModeActive || readOnly) return;
          e.stopPropagation();
          onSelect();
          onStartDrag(e);
        }}
      >
        <span style={{ fontSize: 11, color: 'rgba(42,33,24,0.55)', fontWeight: 600 }}>Note</span>
        {!readOnly && (
          <div className={styles.cardHeaderActions} onPointerDown={(e) => e.stopPropagation()}>
            <button
              type="button"
              className={styles.iconBtn}
              title="Link to another item"
              onClick={onStartLink}
            >
              Link
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              title="Delete note"
              onClick={onDelete}
            >
              ×
            </button>
          </div>
        )}
      </div>

      <textarea
        className={styles.noteTextarea}
        value={draft}
        placeholder="Write a note..."
        disabled={readOnly}
        maxLength={5000}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitIfChanged}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            (e.currentTarget as HTMLTextAreaElement).blur();
          }
        }}
      />

      {!readOnly && (
        <div className={styles.noteColors} onPointerDown={(e) => e.stopPropagation()}>
          {NOTE_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              className={styles.colorDot}
              style={{
                backgroundColor: c.hex,
                outline: item.color === c.id ? '2px solid #2a2118' : 'none',
              }}
              aria-label={`Set note color ${c.id}`}
              onClick={() => {
                if (c.id !== item.color) {
                  onUpdateText(draft, c.id);
                }
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};
