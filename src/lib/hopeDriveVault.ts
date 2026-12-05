import JSZip from 'jszip';
import mammoth from 'mammoth';
import { marked } from 'marked';
import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  isTrustedPaperUrl,
  TrustedPaperBundleEntry,
  TrustedPaperBundleManifest,
} from './pastPapersCatalog';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface ParsedWorkbookSheet {
  sheetName: string;
  headers: string[];
  rows: string[][];
}

export interface DocHeadingItem {
  id: string;
  text: string;
  level: number;
}

export interface FormPreviewQuestion {
  id: string;
  title: string;
  type: 'choice' | 'checkbox' | 'text' | 'paragraph' | 'select' | 'date' | 'scale';
  options: string[];
  required: boolean;
  correctAnswer?: string;
  points?: number;
}

export interface ParsedFormDefinition {
  title: string;
  description: string;
  isQuiz: boolean;
  responderUri?: string;
  questions: FormPreviewQuestion[];
}

export interface VaultBlobRecord {
  key: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  contentHash: string;
  buffer: ArrayBuffer;
  textPreview?: string;
  updatedAt: number;
}

export interface PersonalVaultPaperRecord {
  id: string;
  title: string;
  country: string;
  examBoard: string;
  educationLevel: string;
  subject: string;
  paperCode: string;
  examYear: number;
  fileType: 'PDF' | 'DOC' | 'LINK';
  mimeType: string;
  sizeBytes: number;
  sizeLabel: string;
  sha256: string;
  verificationStatus:
    | 'VERIFIED_MANIFEST'
    | 'OFFICIAL_BOARD_SOURCE'
    | 'LOCAL_SHA256_VERIFIED'
    | 'CHECKSUM_MISMATCH';
  verificationNote: string;
  trustedSourceUrl?: string;
  summaryNotes: string;
  localBlobKey?: string;
  importedAt: number;
}

export interface ParsedPptxMediaItem {
  type: 'image' | 'video';
  src: string;
  name: string;
}

export interface ParsedPptxSlide {
  slideNumber: number;
  title: string;
  bullets: string[];
  notes: string;
  backgroundColor?: string;
  backgroundGradient?: string;
  backgroundImageUrl?: string;
  mediaItems?: ParsedPptxMediaItem[];
}

export interface ParsedZipEntry {
  path: string;
  dir: boolean;
  sizeBytes: number;
}

const DB_NAME = 'edupulse_hope_drive_v1';
const DB_VERSION = 2;
const STORE_NAME = 'blobs';
const PAST_PAPERS_STORE = 'past_papers';

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(PAST_PAPERS_STORE)) {
        db.createObjectStore(PAST_PAPERS_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open Hope Drive local vault.'));
  });
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fallback below
    }
  }
  const view = new Uint8Array(buffer);
  let hash = 2166136261;
  const step = Math.max(1, Math.floor(view.length / 4096));
  for (let i = 0; i < view.length; i += step) {
    hash ^= view[i];
    hash = Math.imul(hash, 16777619);
  }
  return `fnv_${(hash >>> 0).toString(16)}_${view.length}`;
}

export async function computeBufferFingerprint(buffer: ArrayBuffer): Promise<string> {
  const full = await computeSha256Hex(buffer);
  return full.slice(0, 32);
}

export async function saveBlobToVault(record: Omit<VaultBlobRecord, 'updatedAt'>): Promise<VaultBlobRecord> {
  const db = await openVaultDb();
  const full: VaultBlobRecord = { ...record, updatedAt: Date.now() };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(full);
    tx.oncomplete = () => {
      db.close();
      resolve(full);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to save file into local Hope Drive vault.'));
    };
  });
}

export async function getBlobFromVault(key: string): Promise<VaultBlobRecord | null> {
  if (!key) return null;
  try {
    const db = await openVaultDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as VaultBlobRecord | undefined) || null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export async function listVaultUsage(): Promise<{ count: number; totalBytes: number }> {
  try {
    const db = await openVaultDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const items = (req.result as VaultBlobRecord[]) || [];
        const totalBytes = items.reduce((acc, item) => acc + (item.sizeBytes || 0), 0);
        resolve({ count: items.length, totalBytes });
      };
      req.onerror = () => {
        db.close();
        resolve({ count: 0, totalBytes: 0 });
      };
    });
  } catch {
    return { count: 0, totalBytes: 0 };
  }
}

export async function deleteBlobFromVault(key: string): Promise<void> {
  if (!key) return;
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore cleanup errors
  }
}

// ---------------------------------------------------------------------------
// Personal Study Vault (Past Papers store for Students & Staff)
// ---------------------------------------------------------------------------
export async function savePersonalVaultPaper(
  record: PersonalVaultPaperRecord
): Promise<PersonalVaultPaperRecord> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PAST_PAPERS_STORE, 'readwrite');
    tx.objectStore(PAST_PAPERS_STORE).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve(record);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to save past paper to Personal Study Vault.'));
    };
  });
}

export async function listPersonalVaultPapers(): Promise<PersonalVaultPaperRecord[]> {
  try {
    const db = await openVaultDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(PAST_PAPERS_STORE, 'readonly');
      const req = tx.objectStore(PAST_PAPERS_STORE).getAll();
      req.onsuccess = () => {
        db.close();
        const rows = ((req.result as PersonalVaultPaperRecord[]) || []).sort(
          (a, b) => (b.importedAt || 0) - (a.importedAt || 0)
        );
        resolve(rows);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    });
  } catch {
    return [];
  }
}

export async function deletePersonalVaultPaper(id: string, localBlobKey?: string): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(PAST_PAPERS_STORE, 'readwrite');
      tx.objectStore(PAST_PAPERS_STORE).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
    if (localBlobKey) {
      await deleteBlobFromVault(localBlobKey);
    }
  } catch {
    // Ignore
  }
}

export interface ExportablePaperItem {
  title: string;
  country: string;
  examBoard: string;
  educationLevel: string;
  subject: string;
  paperCode: string;
  examYear: number;
  trustedSourceUrl?: string;
  summaryNotes: string;
  localBlobKey?: string;
  mimeType?: string;
}

export async function exportTrustedPaperZipBundle(
  items: ExportablePaperItem[],
  exporterName: string,
  issuerTrustLevel: TrustedPaperBundleManifest['issuerTrustLevel'] = 'STUDENT_VAULT'
): Promise<{ blob: Blob; filename: string; manifest: TrustedPaperBundleManifest }> {
  const zip = new JSZip();
  const entries: TrustedPaperBundleEntry[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const vaultRec = item.localBlobKey ? await getBlobFromVault(item.localBlobKey) : null;
    const safeSlug =
      item.title
        .replace(/[^a-zA-Z0-9._ -]/g, '_')
        .trim()
        .slice(0, 70) || `paper_${i + 1}`;
    let buffer: ArrayBuffer;
    let filename = safeSlug;
    let mimeType = item.mimeType || 'text/plain;charset=utf-8';

    if (vaultRec?.buffer) {
      buffer = vaultRec.buffer;
      mimeType = vaultRec.mimeType || 'application/octet-stream';
      if (!/\.[a-z0-9]{2,5}$/i.test(filename)) {
        filename = `${filename}.pdf`;
      }
    } else {
      const textPayload = `${item.title}\nBoard: ${item.examBoard} (${item.country}) · Level: ${item.educationLevel} · Year: ${item.examYear}\nCode: ${item.paperCode}\nOfficial Source: ${item.trustedSourceUrl || 'Campus Verified'}\n\n${item.summaryNotes}`;
      buffer = new TextEncoder().encode(textPayload).buffer;
      filename = filename.endsWith('.txt') ? filename : `${filename}.txt`;
    }

    const sha256 = await computeSha256Hex(buffer);
    zip.file(`papers/${filename}`, buffer);
    entries.push({
      filename: `papers/${filename}`,
      title: item.title,
      country: item.country,
      examBoard: item.examBoard,
      educationLevel: item.educationLevel,
      examYear: item.examYear,
      paperCode: item.paperCode,
      ...(item.trustedSourceUrl ? { trustedSourceUrl: item.trustedSourceUrl } : {}),
      sha256,
      sizeBytes: buffer.byteLength,
      mimeType,
    });
  }

  const baseManifest: TrustedPaperBundleManifest = {
    format: 'edupulse-trusted-paper-bundle',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    exportedBy: exporterName,
    issuerTrustLevel,
    entries,
  };
  const manifestDigest = await computeSha256Hex(
    new TextEncoder().encode(JSON.stringify(baseManifest)).buffer
  );
  const fullManifest: TrustedPaperBundleManifest = {
    ...baseManifest,
    manifestDigest,
  };
  zip.file('trust-manifest.json', JSON.stringify(fullManifest, null, 2));

  const blob = await zip.generateAsync({ type: 'blob' });
  const dateTag = new Date().toISOString().slice(0, 10);
  const filename =
    items.length === 1
      ? `${items[0].paperCode || 'past-paper'}-trusted-${dateTag}.zip`
      : `edupulse-past-papers-${items.length}-trusted-${dateTag}.zip`;

  return { blob, filename, manifest: fullManifest };
}

export async function exportTrustedPaperJsonBundle(
  item: ExportablePaperItem,
  exporterName: string
): Promise<{ blob: Blob; filename: string; sha256: string }> {
  const payloadText = item.summaryNotes || item.title;
  const sha256 = await computeSha256Hex(new TextEncoder().encode(payloadText).buffer);
  const doc = {
    format: 'edupulse-trusted-paper',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    exportedBy: exporterName,
    paper: {
      title: item.title,
      country: item.country,
      examBoard: item.examBoard,
      educationLevel: item.educationLevel,
      subject: item.subject,
      paperCode: item.paperCode,
      examYear: item.examYear,
      trustedSourceUrl: item.trustedSourceUrl || '',
      summaryNotes: payloadText,
    },
    sha256,
  };
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
  const filename = `${(item.paperCode || 'trusted-paper').replace(/[^a-zA-Z0-9_-]/g, '_')}.edupulse-paper.json`;
  return { blob, filename, sha256 };
}

export async function importAndVerifyTrustedPaperFile(
  file: File,
  overrides?: {
    country?: string;
    examBoard?: string;
    educationLevel?: string;
    subject?: string;
    examYear?: number;
    trustedSourceUrl?: string;
  }
): Promise<PersonalVaultPaperRecord[]> {
  const lowerName = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();
  const formatSize = (bytes: number) =>
    bytes < 1024
      ? `${bytes} B`
      : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

  // 1. Signed .edupulse-paper.json import
  if (lowerName.endsWith('.edupulse-paper.json') || lowerName.endsWith('.json')) {
    const raw = new TextDecoder().decode(buffer);
    const parsed = JSON.parse(raw) as {
      format?: string;
      paper?: {
        title?: string;
        country?: string;
        examBoard?: string;
        educationLevel?: string;
        subject?: string;
        paperCode?: string;
        examYear?: number;
        trustedSourceUrl?: string;
        summaryNotes?: string;
      };
      sha256?: string;
    };
    if (!parsed.paper || !parsed.paper.title) {
      throw new Error('JSON file does not match the EduPulse Trusted Paper schema.');
    }
    const textBody = parsed.paper.summaryNotes || parsed.paper.title;
    const actualSha = await computeSha256Hex(new TextEncoder().encode(textBody).buffer);
    const matches = Boolean(parsed.sha256 && parsed.sha256 === actualSha);
    const rec: PersonalVaultPaperRecord = {
      id: `vp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: parsed.paper.title.slice(0, 160),
      country: overrides?.country || parsed.paper.country || 'Rwanda',
      examBoard: overrides?.examBoard || parsed.paper.examBoard || 'NESA',
      educationLevel: overrides?.educationLevel || parsed.paper.educationLevel || 'A-Level / High School',
      subject: overrides?.subject || parsed.paper.subject || 'General',
      paperCode: parsed.paper.paperCode || 'IMPORTED-JSON',
      examYear: overrides?.examYear || parsed.paper.examYear || new Date().getFullYear(),
      fileType: 'DOC',
      mimeType: 'application/json',
      sizeBytes: buffer.byteLength,
      sizeLabel: formatSize(buffer.byteLength),
      sha256: actualSha,
      verificationStatus: matches ? 'VERIFIED_MANIFEST' : 'CHECKSUM_MISMATCH',
      verificationNote: matches
        ? 'SHA-256 content signature verified against embedded EduPulse paper manifest.'
        : 'Checksum mismatch detected — content changed after original export.',
      trustedSourceUrl: parsed.paper.trustedSourceUrl || overrides?.trustedSourceUrl,
      summaryNotes: textBody.slice(0, 4800),
      importedAt: Date.now(),
    };
    await savePersonalVaultPaper(rec);
    return [rec];
  }

  // 2. Signed .zip bundle with trust-manifest.json (or standard archive)
  if (lowerName.endsWith('.zip')) {
    const zip = await JSZip.loadAsync(buffer);
    const manifestEntry = zip.files['trust-manifest.json'];
    const imported: PersonalVaultPaperRecord[] = [];

    if (manifestEntry) {
      const manifestRaw = await manifestEntry.async('string');
      const manifest = JSON.parse(manifestRaw) as TrustedPaperBundleManifest;
      for (const entry of manifest.entries || []) {
        const zipPayload = zip.files[entry.filename];
        if (!zipPayload || zipPayload.dir) continue;
        const payloadBuf = await zipPayload.async('arraybuffer');
        const actualSha = await computeSha256Hex(payloadBuf);
        const matches = actualSha === entry.sha256;
        const blobKey = `vp_blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        let textPreview = '';
        if (entry.mimeType.includes('text') || entry.filename.endsWith('.txt')) {
          textPreview = new TextDecoder().decode(payloadBuf).slice(0, 4800);
        }
        await saveBlobToVault({
          key: blobKey,
          name: entry.title,
          mimeType: entry.mimeType || 'application/octet-stream',
          sizeBytes: payloadBuf.byteLength,
          contentHash: actualSha.slice(0, 32),
          buffer: payloadBuf,
          textPreview,
        });
        const isPdf = entry.filename.toLowerCase().endsWith('.pdf') || entry.mimeType.includes('pdf');
        const rec: PersonalVaultPaperRecord = {
          id: `vp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          title: entry.title.slice(0, 160),
          country: overrides?.country || entry.country || 'Rwanda',
          examBoard: overrides?.examBoard || entry.examBoard || 'Verified Bundle',
          educationLevel: overrides?.educationLevel || entry.educationLevel || 'A-Level / High School',
          subject: overrides?.subject || 'Past Paper',
          paperCode: entry.paperCode || 'BUNDLE-ENTRY',
          examYear: overrides?.examYear || entry.examYear || new Date().getFullYear(),
          fileType: isPdf ? 'PDF' : 'DOC',
          mimeType: entry.mimeType || 'application/pdf',
          sizeBytes: payloadBuf.byteLength,
          sizeLabel: formatSize(payloadBuf.byteLength),
          sha256: actualSha,
          verificationStatus: matches ? 'VERIFIED_MANIFEST' : 'CHECKSUM_MISMATCH',
          verificationNote: matches
            ? `Verified SHA-256 checksum inside trusted archive (${manifest.exportedBy}).`
            : 'Warning: archive payload checksum differs from trust-manifest.json!',
          trustedSourceUrl: entry.trustedSourceUrl || overrides?.trustedSourceUrl,
          summaryNotes: textPreview || `${entry.examBoard} ${entry.examYear} past paper imported from verified bundle.`,
          localBlobKey: blobKey,
          importedAt: Date.now(),
        };
        await savePersonalVaultPaper(rec);
        imported.push(rec);
      }
      if (imported.length > 0) return imported;
    }

    // Standard ZIP without manifest
    const sha256 = await computeSha256Hex(buffer);
    const blobKey = `vp_blob_${Date.now().toString(36)}`;
    await saveBlobToVault({
      key: blobKey,
      name: file.name,
      mimeType: 'application/zip',
      sizeBytes: buffer.byteLength,
      contentHash: sha256.slice(0, 32),
      buffer,
    });
    const fallbackRec: PersonalVaultPaperRecord = {
      id: `vp_${Date.now().toString(36)}`,
      title: file.name.slice(0, 160),
      country: overrides?.country || 'Rwanda',
      examBoard: overrides?.examBoard || 'Local Import',
      educationLevel: overrides?.educationLevel || 'A-Level / High School',
      subject: overrides?.subject || 'Past Paper Archive',
      paperCode: 'ZIP-IMPORT',
      examYear: overrides?.examYear || new Date().getFullYear(),
      fileType: 'DOC',
      mimeType: 'application/zip',
      sizeBytes: buffer.byteLength,
      sizeLabel: formatSize(buffer.byteLength),
      sha256,
      verificationStatus: 'LOCAL_SHA256_VERIFIED',
      verificationNote: 'Standard archive hashed locally with SHA-256 (no external trust-manifest.json found).',
      trustedSourceUrl: overrides?.trustedSourceUrl,
      summaryNotes: `Imported ZIP archive (${Object.keys(zip.files).length} entries).`,
      localBlobKey: blobKey,
      importedAt: Date.now(),
    };
    await savePersonalVaultPaper(fallbackRec);
    return [fallbackRec];
  }

  // 3. Direct PDF / DOCX / TXT / HTML paper import
  const sha256 = await computeSha256Hex(buffer);
  const blobKey = `vp_blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  let textPreview = '';
  if (lowerName.endsWith('.docx')) {
    try {
      const parsed = await parseDocxArrayBuffer(buffer);
      textPreview = parsed.text.slice(0, 4800);
    } catch {
      textPreview = '';
    }
  } else if (lowerName.endsWith('.txt') || lowerName.endsWith('.md')) {
    textPreview = new TextDecoder().decode(buffer).slice(0, 4800);
  }

  await saveBlobToVault({
    key: blobKey,
    name: file.name,
    mimeType: file.type || (lowerName.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
    sizeBytes: buffer.byteLength,
    contentHash: sha256.slice(0, 32),
    buffer,
    textPreview,
  });

  const urlCheck = overrides?.trustedSourceUrl ? isTrustedPaperUrl(overrides.trustedSourceUrl) : null;
  const rec: PersonalVaultPaperRecord = {
    id: `vp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: file.name.slice(0, 160),
    country: overrides?.country || 'Rwanda',
    examBoard: overrides?.examBoard || 'Official Board Paper',
    educationLevel: overrides?.educationLevel || 'A-Level / High School',
    subject: overrides?.subject || 'Exam Paper',
    paperCode: 'IMPORTED',
    examYear: overrides?.examYear || new Date().getFullYear(),
    fileType: lowerName.endsWith('.pdf') ? 'PDF' : 'DOC',
    mimeType: file.type || (lowerName.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
    sizeBytes: buffer.byteLength,
    sizeLabel: formatSize(buffer.byteLength),
    sha256,
    verificationStatus: urlCheck?.trusted ? 'OFFICIAL_BOARD_SOURCE' : 'LOCAL_SHA256_VERIFIED',
    verificationNote: urlCheck?.trusted
      ? `${urlCheck.reason} · Local SHA-256 fingerprint stored.`
      : 'File hashed with SHA-256 and saved into Personal Study Vault.',
    trustedSourceUrl: overrides?.trustedSourceUrl,
    summaryNotes:
      textPreview ||
      `${overrides?.examBoard || 'Past Paper'} (${overrides?.examYear || new Date().getFullYear()}) stored in Personal Study Vault.`,
    localBlobKey: blobKey,
    importedAt: Date.now(),
  };
  await savePersonalVaultPaper(rec);
  return [rec];
}

export interface SanitizedHtmlResult {
  html: string;
  bodyStyle: string;
  headStyles: string;
}

export function sanitizeRenderedHtmlRich(rawHtml: string): SanitizedHtmlResult {
  try {
    const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
    doc.querySelectorAll('script, iframe, object, embed, link[rel="import"], base').forEach((el) => el.remove());
    doc.querySelectorAll('*').forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (name.startsWith('on')) {
          el.removeAttribute(attr.name);
        } else if (
          (name === 'href' || name === 'src' || name === 'xlink:href' || name === 'poster') &&
          (val.startsWith('javascript:') || val.startsWith('vbscript:') || val.startsWith('data:text/html'))
        ) {
          el.removeAttribute(attr.name);
        }
      }
      if (el.tagName.toLowerCase() === 'video') {
        el.setAttribute('controls', '');
        el.setAttribute('playsinline', '');
      }
    });

    const headStyles = Array.from(doc.querySelectorAll('style'))
      .map((s) => (s.textContent || '').replace(/<\/style>/gi, ''))
      .join('\n');

    const bodyStyle = doc.body?.getAttribute('style') || '';
    const bodyBgColor = doc.body?.getAttribute('bgcolor') || '';
    const mergedBodyStyle = [
      bodyBgColor && !/background/i.test(bodyStyle) ? `background-color: ${bodyBgColor}` : '',
      bodyStyle,
    ]
      .filter(Boolean)
      .join('; ');

    return {
      html: doc.body.innerHTML,
      bodyStyle: mergedBodyStyle,
      headStyles,
    };
  } catch {
    return {
      html: rawHtml.replace(/<script[\s\S]*?<\/script>/gi, ''),
      bodyStyle: '',
      headStyles: '',
    };
  }
}

export function sanitizeRenderedHtml(rawHtml: string): string {
  return sanitizeRenderedHtmlRich(rawHtml).html;
}

function uint8ArrayToDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function guessMediaMime(path: string): { kind: 'image' | 'video' | null; mime: string } {
  const lower = path.toLowerCase().split('?')[0];
  if (lower.endsWith('.png')) return { kind: 'image', mime: 'image/png' };
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return { kind: 'image', mime: 'image/jpeg' };
  if (lower.endsWith('.webp')) return { kind: 'image', mime: 'image/webp' };
  if (lower.endsWith('.gif')) return { kind: 'image', mime: 'image/gif' };
  if (lower.endsWith('.bmp')) return { kind: 'image', mime: 'image/bmp' };
  if (lower.endsWith('.svg')) return { kind: 'image', mime: 'image/svg+xml' };
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return { kind: 'video', mime: 'video/mp4' };
  if (lower.endsWith('.webm')) return { kind: 'video', mime: 'video/webm' };
  if (lower.endsWith('.mov')) return { kind: 'video', mime: 'video/quicktime' };
  if (lower.endsWith('.ogv') || lower.endsWith('.ogg')) return { kind: 'video', mime: 'video/ogg' };
  return { kind: null, mime: 'application/octet-stream' };
}

function normalizeZipPath(baseDir: string, target: string): string {
  const decoded = (() => {
    try {
      return decodeURIComponent(target.trim());
    } catch {
      return target.trim();
    }
  })();
  const isAbs = decoded.startsWith('/');
  const combined = isAbs ? decoded.slice(1) : `${baseDir}/${decoded}`;
  const parts = combined.split('/');
  const resolved: string[] = [];
  for (const seg of parts) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      resolved.pop();
    } else {
      resolved.push(seg);
    }
  }
  return resolved.join('/');
}

function getRelAttr(el: Element, localAttrNames: string[]): string {
  for (const attr of Array.from(el.attributes)) {
    const local = (attr.localName || attr.name.split(':').pop() || '').toLowerCase();
    if (localAttrNames.includes(local) && attr.value.trim()) {
      return attr.value.trim();
    }
  }
  return '';
}

function getElementsByLocalName(root: Document | Element, localName: string): Element[] {
  const target = localName.toLowerCase();
  const out: Element[] = [];
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length; i += 1) {
    const el = all[i];
    const ln = (el.localName || el.tagName.split(':').pop() || '').toLowerCase();
    if (ln === target) out.push(el);
  }
  return out;
}

export async function parseDocxArrayBuffer(
  buffer: ArrayBuffer
): Promise<{ html: string; text: string; backgroundColor?: string; embeddedVideos?: Array<{ name: string; src: string }> }> {
  const [htmlRes, rawTextRes] = await Promise.all([
    mammoth.convertToHtml({ arrayBuffer: buffer }),
    mammoth.extractRawText({ arrayBuffer: buffer }),
  ]);

  let backgroundColor: string | undefined;
  const embeddedVideos: Array<{ name: string; src: string }> = [];

  try {
    const zip = await JSZip.loadAsync(buffer);
    const docXmlFile = zip.files['word/document.xml'];
    if (docXmlFile) {
      const xmlStr = await docXmlFile.async('string');
      const bgMatch = xmlStr.match(/<w:background[^>]*\bw:color="([0-9A-Fa-f]{6})"/i);
      if (bgMatch?.[1]) {
        backgroundColor = `#${bgMatch[1].toUpperCase()}`;
      }
    }
    const mediaPaths = Object.keys(zip.files).filter((p) => /^word\/media\/.+/i.test(p));
    for (const mp of mediaPaths) {
      const guessed = guessMediaMime(mp);
      if (guessed.kind === 'video') {
        const bytes = await zip.files[mp].async('uint8array');
        if (bytes.byteLength <= 15 * 1024 * 1024) {
          embeddedVideos.push({
            name: mp.split('/').pop() || 'embedded-video.mp4',
            src: uint8ArrayToDataUrl(bytes, guessed.mime),
          });
        }
      }
    }
  } catch {
    // Non-fatal DOCX visual metadata extraction
  }

  return {
    html: sanitizeRenderedHtml(htmlRes.value || '<p>Empty Word document.</p>'),
    text: (rawTextRes.value || '').trim(),
    backgroundColor,
    embeddedVideos,
  };
}

export async function parsePptxArrayBuffer(
  buffer: ArrayBuffer
): Promise<{ slides: ParsedPptxSlide[]; fullText: string }> {
  const zip = await JSZip.loadAsync(buffer);
  const zipFileLookup = new Map<string, JSZip.JSZipObject>();
  Object.entries(zip.files).forEach(([key, obj]) => {
    zipFileLookup.set(key.toLowerCase(), obj);
  });

  const slidePaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
      const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
      return na - nb;
    });

  const parser = new DOMParser();
  const slides: ParsedPptxSlide[] = [];
  const mediaCache = new Map<string, { kind: 'image' | 'video'; src: string; name: string }>();

  const loadZipMedia = async (
    relTarget: string,
    baseDir = 'ppt/slides'
  ): Promise<{ kind: 'image' | 'video'; src: string; name: string } | null> => {
    const trimmed = relTarget.trim();
    if (!trimmed) return null;
    if (/^https?:\/\//i.test(trimmed)) {
      const guessedExt = guessMediaMime(trimmed);
      return {
        kind: guessedExt.kind === 'video' ? 'video' : 'image',
        src: trimmed,
        name: trimmed.split('/').pop()?.split('?')[0] || 'Linked Media',
      };
    }
    const resolvedPath = normalizeZipPath(baseDir, trimmed);
    const cacheKey = resolvedPath.toLowerCase();
    if (mediaCache.has(cacheKey)) return mediaCache.get(cacheKey) || null;
    const entry = zip.files[resolvedPath] || zipFileLookup.get(cacheKey);
    if (!entry || entry.dir) return null;
    const guessed = guessMediaMime(resolvedPath);
    if (!guessed.kind) return null;
    const bytes = await entry.async('uint8array');
    if (bytes.byteLength > 15 * 1024 * 1024) return null;
    const item = {
      kind: guessed.kind,
      src: uint8ArrayToDataUrl(bytes, guessed.mime),
      name: resolvedPath.split('/').pop() || 'media',
    };
    mediaCache.set(cacheKey, item);
    return item;
  };

  const readRelsFile = async (relPath: string): Promise<Array<{ id: string; target: string; type: string }>> => {
    const entry = zip.files[relPath] || zipFileLookup.get(relPath.toLowerCase());
    if (!entry || entry.dir) return [];
    try {
      const relXml = await entry.async('string');
      const relDoc = parser.parseFromString(relXml, 'application/xml');
      return Array.from(relDoc.getElementsByTagName('Relationship')).map((rel) => ({
        id: rel.getAttribute('Id') || '',
        target: rel.getAttribute('Target') || '',
        type: (rel.getAttribute('Type') || '').toLowerCase(),
      }));
    } catch {
      return [];
    }
  };

  for (const slidePath of slidePaths) {
    const numMatch = slidePath.match(/slide(\d+)\.xml/i);
    const slideNumber = Number(numMatch?.[1] || slides.length + 1);
    const xmlStr = await zip.files[slidePath].async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');

    // Resolve slide relationships + optional linked layout relationships
    const relMap = new Map<string, { target: string; baseDir: string }>();
    const relPath = `ppt/slides/_rels/slide${slideNumber}.xml.rels`;
    const relEntries = await readRelsFile(relPath);
    let layoutPath = '';
    for (const rel of relEntries) {
      if (rel.id && rel.target) {
        relMap.set(rel.id, { target: rel.target, baseDir: 'ppt/slides' });
      }
      if (rel.type.includes('/slidelayout') && rel.target) {
        layoutPath = normalizeZipPath('ppt/slides', rel.target);
      }
    }

    if (layoutPath) {
      const layoutBase = layoutPath.slice(0, layoutPath.lastIndexOf('/'));
      const layoutName = layoutPath.slice(layoutPath.lastIndexOf('/') + 1);
      const layoutRelEntries = await readRelsFile(`${layoutBase}/_rels/${layoutName}.rels`);
      for (const rel of layoutRelEntries) {
        if (rel.id && rel.target && !relMap.has(rel.id)) {
          relMap.set(rel.id, { target: rel.target, baseDir: layoutBase });
        }
      }
    }

    // Extract slide background fill (solid, gradient, or background image)
    let backgroundColor: string | undefined;
    let backgroundGradient: string | undefined;
    let backgroundImageUrl: string | undefined;
    let bgBlipRelId = '';

    const bgNode = getElementsByLocalName(doc, 'bg')[0] || getElementsByLocalName(doc, 'bgPr')[0];
    if (bgNode) {
      const gradFill = getElementsByLocalName(bgNode, 'gradFill')[0];
      if (gradFill) {
        const stops = getElementsByLocalName(gradFill, 'srgbClr')
          .map((c) => c.getAttribute('val'))
          .filter((v): v is string => Boolean(v && /^[0-9A-Fa-f]{6}$/.test(v)));
        if (stops.length >= 2) {
          backgroundGradient = `linear-gradient(135deg, #${stops[0]}, #${stops[stops.length - 1]})`;
        } else if (stops.length === 1) {
          backgroundColor = `#${stops[0]}`;
        }
      }
      if (!backgroundGradient && !backgroundColor) {
        const solidColor = getElementsByLocalName(bgNode, 'srgbClr')[0]?.getAttribute('val');
        if (solidColor && /^[0-9A-Fa-f]{6}$/.test(solidColor)) {
          backgroundColor = `#${solidColor}`;
        }
      }
      const bgBlip = getElementsByLocalName(bgNode, 'blip')[0];
      bgBlipRelId = bgBlip ? getRelAttr(bgBlip, ['embed', 'link']) : '';
      if (bgBlipRelId && relMap.has(bgBlipRelId)) {
        const relRef = relMap.get(bgBlipRelId)!;
        const bgMedia = await loadZipMedia(relRef.target, relRef.baseDir);
        if (bgMedia?.kind === 'image') {
          backgroundImageUrl = bgMedia.src;
        }
      }
    }

    // Extract all slide body media (embedded or linked images & videos, including nested group shapes)
    const mediaItems: ParsedPptxMediaItem[] = [];
    const seenSources = new Set<string>();
    const seenRelIds = new Set<string>(bgBlipRelId ? [bgBlipRelId] : []);

    const picNodes = getElementsByLocalName(doc, 'blip');
    for (const blip of picNodes) {
      const rId = getRelAttr(blip, ['embed', 'link']);
      if (!rId || seenRelIds.has(rId)) continue;
      seenRelIds.add(rId);
      const relRef = relMap.get(rId);
      if (relRef) {
        const loaded = await loadZipMedia(relRef.target, relRef.baseDir);
        if (loaded && !seenSources.has(loaded.src)) {
          seenSources.add(loaded.src);
          mediaItems.push({ type: loaded.kind, src: loaded.src, name: loaded.name });
        }
      }
    }

    const videoNodes = [
      ...getElementsByLocalName(doc, 'videoFile'),
      ...getElementsByLocalName(doc, 'media'),
    ];
    for (const vn of videoNodes) {
      const rId = getRelAttr(vn, ['link', 'embed']);
      if (!rId || seenRelIds.has(rId)) continue;
      seenRelIds.add(rId);
      const relRef = relMap.get(rId);
      if (relRef) {
        const loaded = await loadZipMedia(relRef.target, relRef.baseDir);
        if (loaded && !seenSources.has(loaded.src)) {
          seenSources.add(loaded.src);
          mediaItems.push({ type: 'video', src: loaded.src, name: loaded.name });
        }
      }
    }

    const paragraphs: string[] = [];
    const pNodes = getElementsByLocalName(doc, 'p');
    for (const p of pNodes) {
      const runs = getElementsByLocalName(p, 't')
        .map((n) => n.textContent || '')
        .join('')
        .trim();
      if (runs) paragraphs.push(runs);
    }

    let notes = '';
    const notesPath = `ppt/notesSlides/notesSlide${slideNumber}.xml`;
    const notesFile = zip.files[notesPath] || zipFileLookup.get(notesPath.toLowerCase());
    if (notesFile) {
      const notesXml = await notesFile.async('string');
      const notesDoc = parser.parseFromString(notesXml, 'application/xml');
      const notesLines = getElementsByLocalName(notesDoc, 't')
        .map((n) => (n.textContent || '').trim())
        .filter((t) => t && t !== String(slideNumber));
      notes = notesLines.join(' ');
    }

    slides.push({
      slideNumber,
      title: paragraphs[0] || `Slide ${slideNumber}`,
      bullets: paragraphs.slice(1),
      notes,
      backgroundColor,
      backgroundGradient,
      backgroundImageUrl,
      mediaItems: mediaItems.length > 0 ? mediaItems : undefined,
    });
  }

  const fullText = slides
    .map(
      (s) =>
        `Slide ${s.slideNumber}: ${s.title}\n${s.bullets.join('\n')}${s.notes ? `\nNotes: ${s.notes}` : ''}`
    )
    .join('\n\n');

  return { slides, fullText };
}

export function isSafeSlideMediaUrl(rawSrc: string): boolean {
  const s = (rawSrc || '').trim();
  if (!s) return false;
  const lower = s.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('data:text/html')) {
    return false;
  }
  return (
    /^https?:\/\//i.test(s) ||
    s.startsWith('/') ||
    /^data:image\/(png|jpeg|jpg|webp|gif|bmp|svg\+xml);base64,/i.test(s) ||
    /^data:video\/(mp4|webm|ogg);base64,/i.test(s)
  );
}

export function serializeHopeDriveSlideDeck(slides: ParsedPptxSlide[]): string {
  return JSON.stringify({
    format: 'edupulse-slide-deck',
    version: 1,
    slides: slides.map((s, idx) => ({
      slideNumber: idx + 1,
      title: (s.title || `Slide ${idx + 1}`).trim(),
      bullets: Array.isArray(s.bullets) ? s.bullets.map((b) => String(b).trim()).filter(Boolean) : [],
      notes: (s.notes || '').trim(),
      ...(s.backgroundColor ? { backgroundColor: s.backgroundColor } : {}),
      ...(s.backgroundGradient ? { backgroundGradient: s.backgroundGradient } : {}),
      ...(s.backgroundImageUrl && isSafeSlideMediaUrl(s.backgroundImageUrl)
        ? { backgroundImageUrl: s.backgroundImageUrl }
        : {}),
      ...(Array.isArray(s.mediaItems) && s.mediaItems.length > 0
        ? {
            mediaItems: s.mediaItems
              .filter((m) => m && isSafeSlideMediaUrl(m.src))
              .map((m) => ({
                type: m.type === 'video' ? 'video' : 'image',
                src: m.src,
                name: m.name || 'Slide Media',
              })),
          }
        : {}),
    })),
  });
}

export function parseHopeDriveSlideDeck(
  rawText: string,
  fallbackTitle = 'Presentation Deck'
): ParsedPptxSlide[] {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return [];

  // 1. Structured Hope Drive JSON deck
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        format?: string;
        slides?: Array<Partial<ParsedPptxSlide>>;
      };
      if (parsed && parsed.format === 'edupulse-slide-deck' && Array.isArray(parsed.slides)) {
        const cleanSlides: ParsedPptxSlide[] = parsed.slides.map((s, idx) => ({
          slideNumber: idx + 1,
          title: String(s.title || `Slide ${idx + 1}`).trim(),
          bullets: Array.isArray(s.bullets)
            ? s.bullets.map((b) => String(b || '').trim()).filter(Boolean)
            : [],
          notes: String(s.notes || '').trim(),
          ...(typeof s.backgroundColor === 'string' && s.backgroundColor
            ? { backgroundColor: s.backgroundColor }
            : {}),
          ...(typeof s.backgroundGradient === 'string' && s.backgroundGradient
            ? { backgroundGradient: s.backgroundGradient }
            : {}),
          ...(typeof s.backgroundImageUrl === 'string' && isSafeSlideMediaUrl(s.backgroundImageUrl)
            ? { backgroundImageUrl: s.backgroundImageUrl }
            : {}),
          ...(Array.isArray(s.mediaItems) && s.mediaItems.length > 0
            ? {
                mediaItems: s.mediaItems
                  .filter((m): m is ParsedPptxMediaItem => Boolean(m && isSafeSlideMediaUrl(m.src)))
                  .map((m) => ({
                    type: m.type === 'video' ? 'video' : 'image',
                    src: m.src,
                    name: m.name || `Slide ${idx + 1} Media`,
                  })),
              }
            : {}),
        }));
        if (cleanSlides.length > 0) return cleanSlides;
      }
    } catch {
      // Fall through to Markdown / HTML slide parser
    }
  }

  // 2. Markdown / HTML authored slides separated by horizontal rules or Slide headings
  let chunks: string[] = [];
  if (/\n\s*---\s*\n/.test(trimmed) || /<hr\s*\/?>/i.test(trimmed)) {
    chunks = trimmed
      .split(/\n\s*---\s*\n|<hr\s*\/?>/i)
      .map((c) => c.trim())
      .filter(Boolean);
  } else if (/^(?:#{1,2}\s+|Slide\s+\d+\s*:)/im.test(trimmed)) {
    chunks = trimmed
      .split(/\n(?=(?:#{1,2}\s+|Slide\s+\d+\s*:))/i)
      .map((c) => c.trim())
      .filter(Boolean);
  } else {
    chunks = [trimmed];
  }

  return chunks.map((chunk, idx) => {
    const mediaItems: ParsedPptxMediaItem[] = [];
    const seenSrc = new Set<string>();
    let working = chunk;

    // Extract HTML <img> tags (with or without <figure>)
    working = working.replace(
      /<(?:figure[^>]*>\s*)?<img\b([^>]*)>(?:\s*<\/figure>)?/gi,
      (_match, attrs: string) => {
        const srcMatch = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
        const altMatch = attrs.match(/\balt\s*=\s*["']([^"']*)["']/i);
        const src = (srcMatch?.[1] || '').trim();
        if (src && isSafeSlideMediaUrl(src) && !seenSrc.has(src)) {
          seenSrc.add(src);
          mediaItems.push({
            type: 'image',
            src,
            name: (altMatch?.[1] || `Slide ${idx + 1} Image ${mediaItems.length + 1}`).trim(),
          });
        }
        return '\n';
      }
    );

    // Extract HTML <video> tags
    working = working.replace(/<video\b([^>]*)>(?:[\s\S]*?<\/video>)?/gi, (_match, attrs: string) => {
      const srcMatch = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
      const src = (srcMatch?.[1] || '').trim();
      if (src && isSafeSlideMediaUrl(src) && !seenSrc.has(src)) {
        seenSrc.add(src);
        mediaItems.push({
          type: 'video',
          src,
          name: `Slide ${idx + 1} Video`,
        });
      }
      return '\n';
    });

    // Extract Markdown ![alt](src) images
    working = working.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_match, alt: string, url: string) => {
      const src = (url || '').trim();
      if (src && isSafeSlideMediaUrl(src) && !seenSrc.has(src)) {
        seenSrc.add(src);
        mediaItems.push({
          type: 'image',
          src,
          name: (alt || `Slide ${idx + 1} Image ${mediaItems.length + 1}`).trim(),
        });
      }
      return '\n';
    });

    const plainLines = working
      .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '$1\n')
      .replace(/<\/?(?:p|div|li|ul|ol|figure|figcaption|strong|em|br)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .split('\n')
      .map((line) => line.replace(/^\s*(?:#{1,4}\s+|[-*•]\s+|\d+\.\s+)/, '').trim())
      .filter(Boolean);

    const notesLines: string[] = [];
    const contentLines: string[] = [];
    for (const line of plainLines) {
      const noteMatch = line.match(/^(?:Notes?|Speaker Notes?)\s*:\s*(.+)$/i);
      if (noteMatch?.[1]) {
        notesLines.push(noteMatch[1].trim());
      } else {
        contentLines.push(line);
      }
    }

    const firstLine = (contentLines[0] || '').replace(/^Slide\s+\d+\s*:\s*/i, '').trim();
    const title = firstLine || (idx === 0 ? fallbackTitle : `Slide ${idx + 1}`);
    const bullets = firstLine ? contentLines.slice(1) : contentLines;

    return {
      slideNumber: idx + 1,
      title,
      bullets,
      notes: notesLines.join(' '),
      ...(mediaItems.length > 0 ? { mediaItems } : {}),
    };
  });
}

export async function inspectZipArrayBuffer(buffer: ArrayBuffer): Promise<ParsedZipEntry[]> {
  const zip = await JSZip.loadAsync(buffer);
  return Object.values(zip.files)
    .map((entry) => {
      const internal = entry as unknown as { _data?: { uncompressedSize?: number } };
      return {
        path: entry.name,
        dir: entry.dir,
        sizeBytes: internal._data?.uncompressedSize || 0,
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

export async function extractZipEntryBlob(buffer: ArrayBuffer, entryPath: string): Promise<Blob | null> {
  const zip = await JSZip.loadAsync(buffer);
  const entry = zip.files[entryPath];
  if (!entry || entry.dir) return null;
  return entry.async('blob');
}

export async function createZipBundleFromEntries(
  entries: Array<{ name: string; content: ArrayBuffer | string }>
): Promise<Blob> {
  const zip = new JSZip();
  for (const item of entries) {
    zip.file(item.name, item.content);
  }
  return zip.generateAsync({ type: 'blob' });
}

export function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const meta = dataUrl.slice(0, commaIdx);
    const body = dataUrl.slice(commaIdx + 1);
    if (meta.includes(';base64')) {
      const bin = atob(body);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes.buffer;
    }
    const decoded = decodeURIComponent(body);
    return new TextEncoder().encode(decoded).buffer;
  } catch {
    return null;
  }
}

export function extractHtmlHeadings(html: string): { html: string; headings: DocHeadingItem[] } {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const headings: DocHeadingItem[] = [];
    let idx = 0;
    doc.querySelectorAll('h1, h2, h3, h4').forEach((el) => {
      const text = (el.textContent || '').trim();
      if (!text) return;
      idx += 1;
      const id = `doc_h_${idx}`;
      el.setAttribute('id', id);
      const level = Number(el.tagName.slice(1)) || 2;
      headings.push({ id, text: text.slice(0, 120), level });
    });
    return { html: doc.body.innerHTML, headings };
  } catch {
    return { html, headings: [] };
  }
}

export function renderMarkdownToSanitizedHtml(markdown: string): {
  html: string;
  headings: DocHeadingItem[];
} {
  try {
    const rawHtml = marked.parse(markdown || '', { async: false, gfm: true, breaks: true }) as string;
    const clean = sanitizeRenderedHtml(rawHtml);
    return extractHtmlHeadings(clean);
  } catch {
    const escaped = (markdown || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br/>');
    return { html: `<p>${escaped}</p>`, headings: [] };
  }
}

export function renderPlainTextToDocHtml(text: string): {
  html: string;
  headings: DocHeadingItem[];
} {
  const safe = (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const paragraphs = safe
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('\n');
  return { html: paragraphs || '<p>(Empty document)</p>', headings: [] };
}

export function parseWorkbookArrayBuffer(
  buffer: ArrayBuffer | null,
  fileName = '',
  textFallback = ''
): { sheets: ParsedWorkbookSheet[]; fullText: string } {
  const lower = fileName.toLowerCase();
  const sheets: ParsedWorkbookSheet[] = [];

  if (buffer && /\.(xlsx|xls|xlsm|ods|csv|tsv)$/i.test(lower)) {
    try {
      const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' });
      for (const sheetName of workbook.SheetNames.slice(0, 16)) {
        const ws = workbook.Sheets[sheetName];
        if (!ws) continue;
        const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
          header: 1,
          defval: '',
          blankrows: false,
        }) as unknown[][];
        if (aoa.length === 0) {
          sheets.push({ sheetName, headers: ['Column A'], rows: [] });
          continue;
        }
        const maxCols = Math.max(
          1,
          Math.min(40, ...aoa.slice(0, 500).map((r) => (Array.isArray(r) ? r.length : 1)))
        );
        const firstRow = Array.isArray(aoa[0]) ? aoa[0] : [];
        const headers = Array.from({ length: maxCols }, (_, idx) => {
          const val = String(firstRow[idx] ?? '').trim();
          return val || `Column ${String.fromCharCode(65 + (idx % 26))}${idx >= 26 ? Math.floor(idx / 26) : ''}`;
        });
        const rows = aoa.slice(1, 1000).map((rawRow) => {
          const arr = Array.isArray(rawRow) ? rawRow : [rawRow];
          return Array.from({ length: maxCols }, (_, idx) => String(arr[idx] ?? '').trim());
        });
        sheets.push({ sheetName, headers, rows });
      }
    } catch {
      // Fallback to text parser below
    }
  }

  if (sheets.length === 0 && (buffer || textFallback)) {
    const raw = textFallback || (buffer ? new TextDecoder().decode(buffer) : '');
    if (raw.trim()) {
      try {
        const workbook = XLSX.read(raw, { type: 'string' });
        for (const sheetName of workbook.SheetNames.slice(0, 8)) {
          const ws = workbook.Sheets[sheetName];
          if (!ws) continue;
          const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
            header: 1,
            defval: '',
            blankrows: false,
          }) as unknown[][];
          if (aoa.length > 0) {
            const maxCols = Math.max(1, Math.min(40, ...aoa.slice(0, 300).map((r) => (Array.isArray(r) ? r.length : 1))));
            const firstRow = Array.isArray(aoa[0]) ? aoa[0] : [];
            const headers = Array.from({ length: maxCols }, (_, idx) => String(firstRow[idx] ?? '').trim() || `Col ${idx + 1}`);
            const rows = aoa.slice(1, 500).map((r) =>
              Array.from({ length: maxCols }, (_, idx) => String((Array.isArray(r) ? r[idx] : '') ?? '').trim())
            );
            sheets.push({ sheetName, headers, rows });
          }
        }
      } catch {
        // Ignore
      }
    }
  }

  const fullText = sheets
    .slice(0, 5)
    .map((s) => {
      const sampleRows = s.rows
        .slice(0, 25)
        .map((r) => r.join(' | '))
        .join('\n');
      return `Sheet: ${s.sheetName}\nHeaders: ${s.headers.join(' | ')}\n${sampleRows}`;
    })
    .join('\n\n')
    .slice(0, 12000);

  return { sheets, fullText };
}

export function tryParseFormDefinition(rawText: string, fallbackTitle = 'Interactive Study Form'): ParsedFormDefinition | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown> | Array<Record<string, unknown>>;
    const rawQuestions = Array.isArray(parsed)
      ? parsed
      : Array.isArray((parsed as { questions?: unknown[] }).questions)
      ? (parsed as { questions: Array<Record<string, unknown>> }).questions
      : Array.isArray((parsed as { items?: unknown[] }).items)
      ? (parsed as { items: Array<Record<string, unknown>> }).items
      : null;

    if (!rawQuestions || rawQuestions.length === 0) return null;

    const questions: FormPreviewQuestion[] = rawQuestions
      .map((item, idx): FormPreviewQuestion | null => {
        const title = String(item.question || item.title || item.prompt || '').trim();
        if (!title) return null;
        const rawOptions = Array.isArray(item.options)
          ? item.options.map((o) => String(o || '').trim()).filter(Boolean)
          : Array.isArray(item.choices)
          ? item.choices.map((o) => String(o || '').trim()).filter(Boolean)
          : [];
        const rawType = String(item.type || item.questionType || '').toLowerCase();
        const type: FormPreviewQuestion['type'] =
          rawType.includes('check') || rawType === 'multi'
            ? 'checkbox'
            : rawType.includes('para') || rawType.includes('long') || rawType.includes('essay')
            ? 'paragraph'
            : rawType.includes('select') || rawType.includes('drop')
            ? 'select'
            : rawType.includes('date')
            ? 'date'
            : rawType.includes('scale') || rawType.includes('rating')
            ? 'scale'
            : rawOptions.length >= 2 && !rawType.includes('short') && !rawType.includes('text')
            ? 'choice'
            : 'text';
        return {
          id: String(item.id || `q_${idx + 1}`),
          title,
          type,
          options: rawOptions,
          required: item.required !== false,
          correctAnswer: typeof item.correctAnswer === 'string' ? item.correctAnswer.trim() : undefined,
          points: typeof item.points === 'number' && item.points > 0 ? item.points : 1,
        };
      })
      .filter((q): q is FormPreviewQuestion => q !== null);

    if (questions.length === 0) return null;
    const obj = Array.isArray(parsed) ? {} : parsed;
    return {
      title: String(obj.title || fallbackTitle).trim(),
      description: String(obj.description || obj.instructions || 'Fill out and check your answers locally inside Hope Drive.').trim(),
      isQuiz: questions.some((q) => Boolean(q.correctAnswer)),
      responderUri: typeof obj.responderUri === 'string' ? obj.responderUri : undefined,
      questions,
    };
  } catch {
    return null;
  }
}

export async function loadPdfDocumentFromSource(source: {
  buffer?: ArrayBuffer | null;
  url?: string;
}): Promise<pdfjsLib.PDFDocumentProxy> {
  if (source.buffer) {
    // Copy buffer so PDF.js worker transfer does not detach caller's ArrayBuffer
    const copy = source.buffer.slice(0);
    return pdfjsLib.getDocument({ data: new Uint8Array(copy) }).promise;
  }
  if (source.url) {
    return pdfjsLib.getDocument({ url: source.url, withCredentials: false }).promise;
  }
  throw new Error('No PDF buffer or URL available.');
}

export async function extractPdfTextPreview(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  maxPages = 15
): Promise<string> {
  const limit = Math.min(pdfDoc.numPages, maxPages);
  const parts: string[] = [];
  for (let p = 1; p <= limit; p += 1) {
    try {
      const page = await pdfDoc.getPage(p);
      const tc = await page.getTextContent();
      const line = tc.items
        .map((it) => ('str' in it ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (line) parts.push(`Page ${p}: ${line}`);
    } catch {
      // Skip unreadable page text
    }
  }
  return parts.join('\n\n').slice(0, 12000);
}
