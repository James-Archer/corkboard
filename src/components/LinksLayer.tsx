import React, { useEffect, useState } from 'react';
import { BoardItem, BoardLink, LinkColor } from '../core/types.ts';
import { DragPreviewPayload } from '../network/transport.ts';
import styles from './CorkboardCanvas.module.css';

const LINK_COLOR_HEX: Record<LinkColor, string> = {
  red: '#9a261c',
  blue: '#264d6b',
  gold: '#9e6b1d',
  green: '#335c37',
  charcoal: '#3c352f',
};

function getTagTilt(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 29 + id.charCodeAt(i)) | 0;
  }
  return ((Math.abs(hash) % 31) - 15) / 10; // -1.5 to +1.5 deg
}

export function getPinAnchor(
  item: BoardItem,
  preview?: DragPreviewPayload
): { x: number; y: number } {
  const x = preview ? preview.x : item.x;
  const y = preview ? preview.y : item.y;
  const halfWidth = item.type === 'note' ? 110 : 122;
  return { x: x + halfWidth, y: y + 14 };
}

interface LinkLabelTagProps {
  link: BoardLink;
  x: number;
  y: number;
  selected: boolean;
  readOnly: boolean;
  onSelect: () => void;
  onUpdateLabel: (label: string) => void;
  onDelete: () => void;
}

const LinkLabelTag: React.FC<LinkLabelTagProps> = ({
  link,
  x,
  y,
  selected,
  readOnly,
  onSelect,
  onUpdateLabel,
  onDelete,
}) => {
  const [draft, setDraft] = useState(link.label ?? '');

  useEffect(() => {
    setDraft(link.label ?? '');
  }, [link.label, link.version]);

  const commit = () => {
    if (readOnly) return;
    const trimmed = draft.trim();
    if (trimmed !== (link.label ?? '')) {
      onUpdateLabel(trimmed);
    } else if (draft !== trimmed) {
      setDraft(trimmed);
    }
  };

  const tilt = getTagTilt(link.id);

  return (
    <div
      className={`${styles.linkTag} ${selected ? styles.linkTagSelected : ''}`}
      style={{
        left: x,
        top: y,
        transform: `translate(-50%, -50%) rotate(${tilt}deg)`,
      }}
      tabIndex={0}
      onFocus={onSelect}
      onPointerDown={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      <input
        className={styles.linkTagInput}
        type="text"
        value={draft}
        placeholder="Label..."
        disabled={readOnly}
        maxLength={80}
        size={Math.max(7, Math.min(26, (draft || 'Label...').length + 1))}
        onFocus={onSelect}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
      />
      {!readOnly && (
        <button
          type="button"
          className={styles.linkTagDelete}
          title="Delete link"
          aria-label="Delete link"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          ×
        </button>
      )}
    </div>
  );
};

interface LinksLayerProps {
  items: Record<string, BoardItem>;
  links: Record<string, BoardLink>;
  dragPreviews: Record<string, DragPreviewPayload>;
  selectedLinkId: string | null;
  readOnly: boolean;
  onSelectLink: (linkId: string) => void;
  onUpdateLinkLabel: (linkId: string, label: string, expectedVersion: number) => void;
  onDeleteLink: (linkId: string) => void;
}

export const LinksLayer: React.FC<LinksLayerProps> = ({
  items,
  links,
  dragPreviews,
  selectedLinkId,
  readOnly,
  onSelectLink,
  onUpdateLinkLabel,
  onDeleteLink,
}) => {
  const offset = 5000;

  const renderedLinks = Object.values(links)
    .map((link) => {
      const fromItem = items[link.fromId];
      const toItem = items[link.toId];
      if (!fromItem || !toItem) return null;

      const p1 = getPinAnchor(fromItem, dragPreviews[fromItem.id]);
      const p2 = getPinAnchor(toItem, dragPreviews[toItem.id]);

      const dx = Math.abs(p2.x - p1.x);
      const sag = Math.min(80, Math.max(18, dx * 0.16));
      const cx = (p1.x + p2.x) / 2;
      const cy = (p1.y + p2.y) / 2 + sag;

      const midX = 0.25 * p1.x + 0.5 * cx + 0.25 * p2.x;
      const midY = 0.25 * p1.y + 0.5 * cy + 0.25 * p2.y;

      return {
        link,
        d: `M ${p1.x + offset} ${p1.y + offset} Q ${cx + offset} ${cy + offset} ${p2.x + offset} ${p2.y + offset}`,
        midX,
        midY,
        isSelected: selectedLinkId === link.id,
        stroke: LINK_COLOR_HEX[link.color] ?? LINK_COLOR_HEX.red,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  return (
    <>
      <svg className={styles.linksSvg} aria-hidden="true">
        {renderedLinks.map(({ link, d, isSelected, stroke }) => (
          <g key={link.id}>
            <path
              d={d}
              fill="none"
              stroke="transparent"
              strokeWidth={16}
              className={styles.linkHit}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectLink(link.id);
              }}
            />
            <path
              d={d}
              fill="none"
              stroke={stroke}
              strokeWidth={isSelected ? 3.5 : 2.5}
              strokeLinecap="round"
              strokeDasharray={isSelected ? '6 4' : undefined}
            />
          </g>
        ))}
      </svg>

      {renderedLinks.map(({ link, midX, midY, isSelected }) => (
        <LinkLabelTag
          key={`tag-${link.id}`}
          link={link}
          x={midX}
          y={midY}
          selected={isSelected}
          readOnly={readOnly}
          onSelect={() => onSelectLink(link.id)}
          onUpdateLabel={(label) => onUpdateLinkLabel(link.id, label, link.version)}
          onDelete={() => onDeleteLink(link.id)}
        />
      ))}
    </>
  );
};
