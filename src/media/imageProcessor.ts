import { AssetMeta } from '../core/types.ts';

const MAX_EDGE_PX = 1280;
const MAX_BYTE_SIZE = 500 * 1024; // 500 KB

export interface ProcessedImage {
  meta: AssetMeta;
  blob: Blob;
}

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(hashBuffer);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file.'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

export async function processImageFile(file: Blob): Promise<ProcessedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selected file is not an image.');
  }

  const img = await loadImageFromBlob(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;

  if (!srcWidth || !srcHeight) {
    throw new Error('Image has invalid dimensions.');
  }

  const scale = Math.min(1, MAX_EDGE_PX / Math.max(srcWidth, srcHeight));
  let targetWidth = Math.max(1, Math.round(srcWidth * scale));
  let targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  const render = (w: number, h: number) => {
    canvas.width = w;
    canvas.height = h;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
  };

  render(targetWidth, targetHeight);

  // Prefer WebP; fall back to JPEG if WebP encoding isn't supported
  let outBlob = await canvasToBlob(canvas, 'image/webp', 0.84);
  if (!outBlob || (outBlob.type !== 'image/webp' && outBlob.size > 0)) {
    outBlob = await canvasToBlob(canvas, 'image/jpeg', 0.84);
  }

  // Step down quality if still above 500 KB
  if (outBlob && outBlob.size > MAX_BYTE_SIZE) {
    const mime = outBlob.type || 'image/jpeg';
    for (const q of [0.7, 0.55, 0.42]) {
      const candidate = await canvasToBlob(canvas, mime, q);
      if (candidate) {
        outBlob = candidate;
        if (outBlob.size <= MAX_BYTE_SIZE) break;
      }
    }
  }

  // If still oversized, scale down dimensions once more
  if (outBlob && outBlob.size > MAX_BYTE_SIZE) {
    targetWidth = Math.max(1, Math.round(targetWidth * 0.65));
    targetHeight = Math.max(1, Math.round(targetHeight * 0.65));
    render(targetWidth, targetHeight);
    const mime = outBlob.type || 'image/jpeg';
    const candidate = await canvasToBlob(canvas, mime, 0.72);
    if (candidate) outBlob = candidate;
  }

  if (!outBlob) {
    throw new Error('Failed to compress image.');
  }

  const arrayBuffer = await outBlob.arrayBuffer();
  const assetId = await sha256Hex(arrayBuffer);

  return {
    blob: outBlob,
    meta: {
      assetId,
      mimeType: outBlob.type || 'image/webp',
      width: targetWidth,
      height: targetHeight,
      byteLength: outBlob.size,
    },
  };
}
