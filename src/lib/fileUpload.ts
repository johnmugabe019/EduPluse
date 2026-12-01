import { DriveFileType } from '../types/academic';
import { getWorkspaceAccessToken } from './firebase';
import {
  computeBufferFingerprint,
  parseDocxArrayBuffer,
  parsePptxArrayBuffer,
  parseWorkbookArrayBuffer,
  saveBlobToVault,
} from './hopeDriveVault';
import { uploadBinaryToGoogleDrive } from './workspace';

export const MAX_INLINE_DATA_URL_LEN = 240_000;
export const MAX_RAW_EMBED_BYTES = 175_000;

export interface AttachedUploadItem {
  source: 'DEVICE' | 'DRIVE';
  name: string;
  mimeType: string;
  sizeBytes?: number;
  sizeLabel: string;
  fileType: DriveFileType;
  url?: string;
  driveFileId?: string;
  localBlobKey?: string;
  contentHash?: string;
  textContent?: string;
  dataUrl?: string;
}

export function formatBytesLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '1 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function detectDriveFileType(name: string, mimeType: string): DriveFileType {
  const n = name.toLowerCase();
  const m = (mimeType || '').toLowerCase();
  if (n.endsWith('.html') || n.endsWith('.htm') || m.includes('text/html')) return 'HTML';
  if (n.endsWith('.zip') || n.endsWith('.rar') || n.endsWith('.7z') || n.endsWith('.tar') || n.endsWith('.gz') || m.includes('zip') || m.includes('archive')) return 'ARCHIVE';
  if (n.endsWith('.mp4') || n.endsWith('.webm') || n.endsWith('.mov') || n.endsWith('.m4v') || n.endsWith('.ogv') || m.startsWith('video/')) return 'VIDEO';
  if (n.endsWith('.png') || n.endsWith('.jpg') || n.endsWith('.jpeg') || n.endsWith('.webp') || n.endsWith('.gif') || m.startsWith('image/')) return 'IMAGE';
  if (n.endsWith('.pdf') || m.includes('application/pdf')) return 'PDF';
  if (n.endsWith('.ppt') || n.endsWith('.pptx') || n.endsWith('.odp') || m.includes('presentation') || m.includes('powerpoint')) return 'SLIDE';
  if (n.endsWith('.csv') || n.endsWith('.tsv') || n.endsWith('.xlsx') || n.endsWith('.xls') || n.endsWith('.xlsm') || n.endsWith('.ods') || m.includes('spreadsheet') || m.includes('excel') || m.includes('csv')) return 'CSV';
  if (/\.(ts|tsx|js|jsx|py|java|c|cpp|h|css|json|xml|yml|yaml|sql|sh|md)$/i.test(n) || m.includes('javascript') || m.includes('json')) return 'CODE';
  return 'DOC';
}

export function isTextReadableFile(file: File): boolean {
  const name = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript'
  ) {
    return true;
  }
  return /\.(txt|md|markdown|csv|json|ts|tsx|js|jsx|py|java|c|cpp|h|css|html|htm|xml|yml|yaml|sql|sh|svg)$/i.test(
    name
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file contents.'));
      }
    };
    reader.onerror = () => reject(new Error('Unable to read file from device.'));
    reader.readAsDataURL(file);
  });
}

async function compressImageToSafeDataUrl(file: File): Promise<string | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file.'));
      el.src = objectUrl;
    });
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(32, Math.round((img.width || maxDim) * scale));
    canvas.height = Math.max(32, Math.round((img.height || maxDim) * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let out = canvas.toDataURL('image/webp', 0.82);
    if (!out.startsWith('data:image/webp') || out.length > MAX_INLINE_DATA_URL_LEN) {
      out = canvas.toDataURL('image/jpeg', 0.78);
    }
    if (out.length <= MAX_INLINE_DATA_URL_LEN) return out;
    const tighter = canvas.toDataURL('image/jpeg', 0.55);
    return tighter.length <= MAX_INLINE_DATA_URL_LEN ? tighter : null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function processDeviceFile(
  file: File,
  options?: {
    preferDriveWhenLarge?: boolean;
    storeInLocalVault?: boolean;
    maxTextChars?: number;
  }
): Promise<AttachedUploadItem> {
  const { preferDriveWhenLarge = true, storeInLocalVault = true, maxTextChars = 8000 } = options || {};
  const sizeLabel = formatBytesLabel(file.size);
  const mimeType = file.type || 'application/octet-stream';
  const fileType = detectDriveFileType(file.name, mimeType);
  const lowerName = file.name.toLowerCase();

  let buffer: ArrayBuffer | null = null;
  let contentHash = '';
  let localBlobKey = '';

  if (storeInLocalVault && file.size <= 35 * 1024 * 1024) {
    try {
      buffer = await file.arrayBuffer();
      contentHash = await computeBufferFingerprint(buffer);
    } catch {
      buffer = null;
    }
  }

  let textContent: string | undefined;
  if (isTextReadableFile(file) && file.size <= 512_000) {
    try {
      const raw = await file.text();
      textContent = raw.slice(0, maxTextChars);
    } catch {
      // Fall through to binary / Drive handling
    }
  } else if (buffer && lowerName.endsWith('.docx')) {
    try {
      const parsed = await parseDocxArrayBuffer(buffer);
      if (parsed.text) textContent = parsed.text.slice(0, maxTextChars);
    } catch {
      // Ignore DOCX parse preview failure
    }
  } else if (buffer && /\.(xlsx|xls|xlsm|ods|tsv)$/i.test(lowerName)) {
    try {
      const parsed = parseWorkbookArrayBuffer(buffer, file.name);
      if (parsed.fullText) textContent = parsed.fullText.slice(0, maxTextChars);
    } catch {
      // Ignore spreadsheet parse preview failure
    }
  } else if (buffer && lowerName.endsWith('.pptx')) {
    try {
      const parsed = await parsePptxArrayBuffer(buffer);
      if (parsed.fullText) textContent = parsed.fullText.slice(0, maxTextChars);
    } catch {
      // Ignore PPTX parse preview failure
    }
  }

  if (storeInLocalVault && buffer) {
    localBlobKey = `vault_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      await saveBlobToVault({
        key: localBlobKey,
        name: file.name,
        mimeType,
        sizeBytes: file.size,
        contentHash,
        buffer,
        textPreview: textContent?.slice(0, 2000),
      });
    } catch {
      localBlobKey = '';
    }
  }

  // Never store executable HTML/SVG data URIs in clickable attachment links
  const isUnsafeDataUriType =
    mimeType.includes('html') ||
    mimeType.includes('svg') ||
    lowerName.endsWith('.html') ||
    lowerName.endsWith('.htm') ||
    lowerName.endsWith('.svg');

  let dataUrl: string | undefined;
  let driveFileId: string | undefined;
  let url: string | undefined;

  if (!isUnsafeDataUriType) {
    if (mimeType.startsWith('image/')) {
      if (file.size <= MAX_RAW_EMBED_BYTES) {
        const rawUrl = await readFileAsDataUrl(file);
        if (rawUrl.length <= MAX_INLINE_DATA_URL_LEN) {
          dataUrl = rawUrl;
        }
      }
      if (!dataUrl) {
        const compressed = await compressImageToSafeDataUrl(file);
        if (compressed) dataUrl = compressed;
      }
    } else if (file.size <= MAX_RAW_EMBED_BYTES) {
      const rawUrl = await readFileAsDataUrl(file);
      if (rawUrl.length <= MAX_INLINE_DATA_URL_LEN) {
        dataUrl = rawUrl;
      }
    }
  }

  // Upload to Google Drive when already connected and large, or keep local IndexedDB vault binary
  if (!dataUrl && preferDriveWhenLarge && getWorkspaceAccessToken()) {
    try {
      const uploaded = await uploadBinaryToGoogleDrive(file);
      driveFileId = uploaded.id;
      url = uploaded.webViewLink;
    } catch {
      // Fall back to local IndexedDB vault if present
    }
  } else if (dataUrl) {
    url = dataUrl;
  }

  if (!dataUrl && !textContent && !driveFileId && !localBlobKey) {
    throw new Error(
      `"${file.name}" (${sizeLabel}) is larger than 175 KB and browser vault storage is unavailable. Connect Google Drive to upload directly.`
    );
  }

  return {
    source: driveFileId ? 'DRIVE' : 'DEVICE',
    name: file.name,
    mimeType,
    sizeBytes: file.size,
    sizeLabel,
    fileType,
    url,
    driveFileId,
    localBlobKey: localBlobKey || undefined,
    contentHash: contentHash || undefined,
    textContent,
    dataUrl,
  };
}
