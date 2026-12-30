import React from 'react';
import { BoardItem, BoardLink, LinkColor } from '../core/types.ts';
import { DragPreviewPayload } from '../network/transport.ts';
import styles from './CorkboardCanvas.module.css';

const LINK_COLOR_HEX: Record<LinkColor, string> = {
  red: '#c62828',
  blue: '#1565c0',
  gold: '#d48806',
  green: '#2e7d32',
  charcoal: '#37474f',
};

export function getPinAnchor(
  item: BoardItem,
  preview?: DragPreviewPayload
): { x: number; y: number } {
  const x = preview ? preview.x : item.x;
  const y = preview ? preview.y : item.y;
  const halfWidth = item.type === 'note' ? 110 : 120;
  return { x: x + halfWidth, y: y + 12 };
}

interface LinksLayerProps {
  items: Record<string, BoardItem>;
  links: Record<string, BoardLink>;
  dragPreviews: Record<string, DragPreviewPayload>;
  selectedLinkId: string | null;
  readOnly: boolean;
  onSelectLink: (linkId: string) => void;
  onDeleteLink: (linkId: string) => void;
}

export const LinksLayer: React.FC<LinksLayerProps> = ({
  items,
  links,
  dragPreviews,
  selectedLinkId,
  readOnly,
  onSelectLink,
  onDeleteLink,
}) => {
  const offset = 5000;

  return (
    <svg className={styles.linksSvg} aria-hidden="true">
      {Object.values(links).map((link) => {
        const fromItem = items[link.fromId];
        const toItem = items[link.toId];
        if (!fromItem || !toItem) return null;

        const p1 = getPinAnchor(fromItem, dragPreviews[fromItem.id]);
        const p2 = getPinAnchor(toItem, dragPreviews[toItem.id]);

        const x1 = p1.x + offset;
        const y1 = p1.y + offset;
        const x2 = p2.x + offset;
        const y2 = p2.y + offset;

        const dx = Math.abs(x2 - x1);
        const sag = Math.min(80, Math.max(18, dx * 0.16));
        const cx = (x1 + x2) / 2;
        const cy = (y1 + y2) / 2 + sag;
        const d = `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;

        const isSelected = selectedLinkId === link.id;
        const stroke = LINK_COLOR_HEX[link.color] ?? LINK_COLOR_HEX.red;

        const midX = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
        const midY = 0.25 * y1 + 0.5 * cy + 0.25 * y2;

        return (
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
              strokeWidth={isSelected ? 4 : 2.5}
              strokeLinecap="round"
              strokeDasharray={isSelected ? '6 4' : undefined}
            />
            {isSelected && !readOnly && (
              <g
                className={styles.linkHit}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onDeleteLink(link.id);
                }}
              >
                <circle cx={midX} cy={midY} r={11} fill="#fff" stroke={stroke} strokeWidth={2} />
                <text
                  x={midX}
                  y={midY + 4}
                  textAnchor="middle"
                  fontSize="13"
                  fontWeight="700"
                  fill={stroke}
                >
                  ×
                </text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
};
