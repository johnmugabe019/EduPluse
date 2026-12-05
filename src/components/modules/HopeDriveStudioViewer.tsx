import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  Bot,
  Columns2,
  Download,
  ExternalLink,
  HardDrive,
  Maximize,
  Maximize2,
  Minimize,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { callServerAI, callServerAIStream, connectWorkspaceScopes } from '../../lib/firebase';
import { optimizeScanImageDataUrl } from '../../lib/imageOptimizer';
import {
  DocHeadingItem,
  dataUrlToArrayBuffer,
  extractHtmlHeadings,
  extractPdfTextPreview,
  extractZipEntryBlob,
  getBlobFromVault,
  inspectZipArrayBuffer,
  loadPdfDocumentFromSource,
  parseDocxArrayBuffer,
  parseHopeDriveSlideDeck,
  parsePptxArrayBuffer,
  parseWorkbookArrayBuffer,
  ParsedFormDefinition,
  ParsedPptxMediaItem,
  ParsedPptxSlide,
  ParsedWorkbookSheet,
  ParsedZipEntry,
  renderMarkdownToSanitizedHtml,
  renderPlainTextToDocHtml,
  sanitizeRenderedHtmlRich,
  serializeHopeDriveSlideDeck,
  tryParseFormDefinition,
} from '../../lib/hopeDriveVault';
import {
  readGoogleDocRichHtml,
  readGoogleDriveFileBuffer,
  readGoogleFormFull,
  readGooglePresentation,
  readGoogleSpreadsheetValues,
} from '../../lib/workspace';
import { isPersonalDomain } from '../../lib/policyEngine';
import { DriveResource, UserProfile } from '../../types/academic';
import { FlatArtPreviewLoader, HopeDriveSmartFigure } from '../MemphisIllustration';
import { FillableFormPreviewer } from './hopeDrivePreviewers/FillableFormPreviewer';
import { HtmlSandboxPreviewer } from './hopeDrivePreviewers/HtmlSandboxPreviewer';
import {
  ArchivePreviewer,
  ImagePreviewer,
  OriginalAppEmbedPreviewer,
  SlideDeckPreviewer,
  VideoPreviewer,
  WelcomePreviewer,
} from './hopeDrivePreviewers/MediaAndWelcomePreviewer';
import { PdfCanvasPreviewer } from './hopeDrivePreviewers/PdfCanvasPreviewer';
import { SpreadsheetPreviewer } from './hopeDrivePreviewers/SpreadsheetPreviewer';
import { TextCodePreviewer } from './hopeDrivePreviewers/TextCodePreviewer';
import { EmbeddedDocVideo, WordDocPreviewer } from './hopeDrivePreviewers/WordDocPreviewer';

type StudioKind =
  | 'pdf'
  | 'workbook'
  | 'document'
  | 'form'
  | 'html'
  | 'code'
  | 'slide'
  | 'archive'
  | 'image'
  | 'video'
  | 'welcome';

export interface HopeDriveStudioViewerProps {
  resource: DriveResource;
  initialMode?: 'preview' | 'edit';
  /** 'modal' = Normal full-screen reader; 'inline-split' = Embedded Split-Screen beside Hope Drive list */
  presentation?: 'modal' | 'inline-split';
  onTogglePresentation?: () => void;
  user: UserProfile;
  isStaff: boolean;
  canEditInCatalog: boolean;
  aiConsentEnabled: boolean;
  onClose: () => void;
  onDownload: (res: DriveResource) => Promise<void>;
  onSaveToGoogleDrive: () => void;
  exportingToGDrive: boolean;
  onShareToChat?: (res: DriveResource) => void;
  onSaveTextEdit: (
    resource: DriveResource,
    newText: string
  ) => Promise<{ localBlobKey: string; contentHash: string; sizeBytes: number; sizeLabel: string }>;
  onExtractZipEntry: (buffer: ArrayBuffer, entryPath: string) => Promise<void>;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

function extractGoogleId(
  url?: string,
  driveFileId?: string
): { kind: 'doc' | 'slide' | 'sheet' | 'form' | 'drive' | null; id: string } {
  const cleanUrl = url || '';
  const formMatch = cleanUrl.match(/docs\.google\.com\/forms\/d\/([a-zA-Z0-9_-]+)/i);
  if (formMatch?.[1]) return { kind: 'form', id: formMatch[1] };
  const slideMatch = cleanUrl.match(/docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]+)/i);
  if (slideMatch?.[1]) return { kind: 'slide', id: slideMatch[1] };
  const sheetMatch = cleanUrl.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/i);
  if (sheetMatch?.[1]) return { kind: 'sheet', id: sheetMatch[1] };
  const docMatch = cleanUrl.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/i);
  if (docMatch?.[1]) return { kind: 'doc', id: docMatch[1] };
  if (driveFileId) return { kind: 'drive', id: driveFileId };
  const driveMatch = cleanUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (driveMatch?.[1]) return { kind: 'drive', id: driveMatch[1] };
  return { kind: null, id: '' };
}

function buildGoogleEmbedUrl(kind: 'doc' | 'slide' | 'sheet' | 'form' | 'drive' | null, id: string): string {
  if (!kind || !id) return '';
  const safeId = encodeURIComponent(id);
  if (kind === 'doc') return `https://docs.google.com/document/d/${safeId}/preview`;
  if (kind === 'slide') return `https://docs.google.com/presentation/d/${safeId}/preview`;
  if (kind === 'sheet') return `https://docs.google.com/spreadsheets/d/${safeId}/preview`;
  if (kind === 'form') return `https://docs.google.com/forms/d/${safeId}/viewform?embedded=true`;
  return `https://drive.google.com/file/d/${safeId}/preview`;
}

export const HopeDriveStudioViewer: React.FC<HopeDriveStudioViewerProps> = ({
  resource,
  initialMode = 'preview',
  presentation = 'modal',
  onTogglePresentation,
  user,
  isStaff,
  canEditInCatalog,
  aiConsentEnabled,
  onClose,
  onDownload,
  onSaveToGoogleDrive,
  exportingToGDrive,
  onShareToChat,
  onSaveTextEdit,
  onExtractZipEntry,
  notify,
}) => {
  const [loading, setLoading] = useState(true);
  const [studioKind, setStudioKind] = useState<StudioKind>('welcome');
  const [copilotOpen, setCopilotOpen] = useState(true);

  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [extractedText, setExtractedText] = useState(resource.summaryNotes || '');

  // PDF state
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pdfEmbedFallbackUrl, setPdfEmbedFallbackUrl] = useState('');

  // Workbook state
  const [sheets, setSheets] = useState<ParsedWorkbookSheet[]>([]);

  // Document state
  const [docHtml, setDocHtml] = useState('');
  const [docHeadings, setDocHeadings] = useState<DocHeadingItem[]>([]);
  const [docBackgroundColor, setDocBackgroundColor] = useState<string | undefined>(undefined);
  const [docBodyStyle, setDocBodyStyle] = useState<string | undefined>(undefined);
  const [docEmbeddedVideos, setDocEmbeddedVideos] = useState<EmbeddedDocVideo[]>([]);

  // Form state
  const [formDef, setFormDef] = useState<ParsedFormDefinition | null>(null);

  // HTML / Code / Slides / Archive / Image / Video state
  const [htmlSrc, setHtmlSrc] = useState('');
  const [textSrc, setTextSrc] = useState('');
  const [slides, setSlides] = useState<ParsedPptxSlide[]>([]);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [zipEntries, setZipEntries] = useState<ParsedZipEntry[]>([]);
  const [imageUrl, setImageUrl] = useState('');
  const [imageZoom, setImageZoom] = useState<'fit' | number>('fit');
  const [imageRotation, setImageRotation] = useState(0);
  const [videoUrl, setVideoUrl] = useState('');
  const [googleViewMode, setGoogleViewMode] = useState<'native' | 'embed'>('native');

  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [savingSlideMedia, setSavingSlideMedia] = useState(false);

  // Hope AI Copilot state
  const [copilotQuestion, setCopilotQuestion] = useState('');
  const [copilotBusy, setCopilotBusy] = useState(false);
  const [copilotMessages, setCopilotMessages] = useState<
    Array<{ role: 'user' | 'ai'; text: string; keyPoints?: string[] }>
  >([]);

  const googleRef = useMemo(
    () => extractGoogleId(resource.url, resource.driveFileId),
    [resource.url, resource.driveFileId]
  );
  const googleEmbedUrl = useMemo(
    () => buildGoogleEmbedUrl(googleRef.kind, googleRef.id),
    [googleRef.kind, googleRef.id]
  );

  useEffect(() => {
    if (presentation !== 'modal') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, presentation]);

  useEffect(() => {
    return () => {
      if (imageUrl.startsWith('blob:')) URL.revokeObjectURL(imageUrl);
      if (videoUrl.startsWith('blob:')) URL.revokeObjectURL(videoUrl);
      if (pdfEmbedFallbackUrl.startsWith('blob:')) URL.revokeObjectURL(pdfEmbedFallbackUrl);
    };
  }, [imageUrl, videoUrl, pdfEmbedFallbackUrl]);

  // Decode file into its dedicated previewer
  useEffect(() => {
    let cancelled = false;
    let activePdf: PDFDocumentProxy | null = null;

    const loadResource = async () => {
      setLoading(true);
      setPdfDoc(null);
      setPdfEmbedFallbackUrl('');
      setSheets([]);
      setDocHtml('');
      setDocHeadings([]);
      setDocBackgroundColor(undefined);
      setDocBodyStyle(undefined);
      setDocEmbeddedVideos([]);
      setFormDef(null);
      setHtmlSrc('');
      setTextSrc('');
      setSlides([]);
      setActiveSlideIdx(0);
      setZipEntries([]);
      setImageUrl('');
      setImageZoom('fit');
      setImageRotation(0);
      setVideoUrl('');
      setGoogleViewMode('native');
      setCopilotMessages([]);
      setCopilotQuestion('');

      try {
        const vaultRecord = resource.localBlobKey
          ? await getBlobFromVault(resource.localBlobKey)
          : null;
        let buf: ArrayBuffer | null = vaultRecord?.buffer || null;
        if (!buf && resource.url?.startsWith('data:')) {
          buf = dataUrlToArrayBuffer(resource.url);
        }
        if (cancelled) return;
        setBuffer(buf);

        const lowerTitle = resource.title.toLowerCase();
        const mime = (resource.mimeType || vaultRecord?.mimeType || '').toLowerCase();
        const rawNotes = resource.summaryNotes || vaultRecord?.textPreview || '';
        const decodedFromBuf = buf ? new TextDecoder().decode(buf) : '';
        const bestText = decodedFromBuf || rawNotes;

        // 1. Interactive Fillable Form
        const looksLikeForm =
          lowerTitle.endsWith('.form.json') ||
          mime.includes('google-apps.form') ||
          googleRef.kind === 'form';
        const parsedForm =
          looksLikeForm || lowerTitle.endsWith('.json')
            ? tryParseFormDefinition(bestText, resource.title)
            : null;
        if (parsedForm) {
          setFormDef(parsedForm);
          setTextSrc(bestText);
          setExtractedText(
            `${parsedForm.title}\n${parsedForm.description}\n` +
              parsedForm.questions
                .map((q, i) => `${i + 1}. ${q.title} (${q.options.join(', ')})`)
                .join('\n')
          );
          setStudioKind('form');
          return;
        }
        if (looksLikeForm) {
          setExtractedText(rawNotes);
          setStudioKind('welcome');
          return;
        }

        // 2. PDF Engine
        if (
          resource.fileType === 'PDF' ||
          lowerTitle.endsWith('.pdf') ||
          mime.includes('application/pdf')
        ) {
          const isRealBinaryUrl = Boolean(
            resource.url &&
              !resource.url.includes('drive.google.com') &&
              !resource.url.includes('edupulse.edu')
          );
          if (buf || isRealBinaryUrl) {
            try {
              const doc = await loadPdfDocumentFromSource({
                buffer: buf,
                url: !buf ? resource.url : undefined,
              });
              if (cancelled) {
                await Promise.resolve(
                  (doc as unknown as { destroy?: () => Promise<void> }).destroy?.()
                ).catch(() => {});
                return;
              }
              activePdf = doc;
              setPdfDoc(doc);
              setStudioKind('pdf');
              const extracted = await extractPdfTextPreview(doc, 12);
              if (!cancelled) {
                setExtractedText(extracted || rawNotes || resource.title);
              }
              return;
            } catch {
              // Fall back to structured sheet or Drive embed below
            }
          }
          if (buf) {
            setPdfEmbedFallbackUrl(
              URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }))
            );
          } else if (resource.driveFileId) {
            setPdfEmbedFallbackUrl(
              `https://drive.google.com/file/d/${encodeURIComponent(resource.driveFileId)}/preview`
            );
          }
          setExtractedText(rawNotes || resource.title);
          setStudioKind('pdf');
          return;
        }

        // 3. Excel / Sheets / CSV / TSV Engine
        const isWorkbook =
          resource.fileType === 'CSV' ||
          /\.(xlsx|xls|xlsm|ods|csv|tsv)$/i.test(lowerTitle) ||
          mime.includes('spreadsheet') ||
          mime.includes('excel') ||
          mime.includes('csv');
        if (isWorkbook) {
          const parsedWb = parseWorkbookArrayBuffer(buf, resource.title, rawNotes);
          if (parsedWb.sheets.length > 0) {
            setSheets(parsedWb.sheets);
            setExtractedText(parsedWb.fullText || rawNotes || resource.title);
            setStudioKind('workbook');
            return;
          }
        }

        // 4. Image Engine
        if (resource.fileType === 'IMAGE' || mime.startsWith('image/')) {
          if (buf) {
            setImageUrl(
              URL.createObjectURL(new Blob([buf], { type: mime || 'image/png' }))
            );
            setExtractedText(rawNotes || resource.title);
            setStudioKind('image');
            return;
          }
          if (resource.url) {
            setImageUrl(resource.url);
            setExtractedText(rawNotes || resource.title);
            setStudioKind('image');
            return;
          }
        }

        // 4b. Video Engine (.mp4, .webm, .mov, standalone or Drive media)
        const isVideo =
          resource.fileType === 'VIDEO' ||
          mime.startsWith('video/') ||
          /\.(mp4|webm|mov|m4v|ogv)$/i.test(lowerTitle);
        if (isVideo) {
          if (buf) {
            setVideoUrl(
              URL.createObjectURL(new Blob([buf], { type: mime || 'video/mp4' }))
            );
            setExtractedText(rawNotes || resource.title);
            setStudioKind('video');
            return;
          }
          if (resource.url && !resource.url.includes('drive.google.com')) {
            setVideoUrl(resource.url);
            setExtractedText(rawNotes || resource.title);
            setStudioKind('video');
            return;
          }
        }

        // 5. Sandboxed HTML Engine
        if (
          resource.fileType === 'HTML' ||
          /\.(html|htm)$/i.test(lowerTitle) ||
          (mime.includes('text/html') && resource.fileType !== 'DOC')
        ) {
          if (bestText.trim()) {
            setHtmlSrc(bestText);
            setExtractedText(bestText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
            setStudioKind('html');
            return;
          }
        }

        // 6. Slide Deck (JSON Slide Deck / PPTX / Markdown Slides with preserved images)
        if (resource.fileType === 'SLIDE' || /\.(pptx|ppt|odp)$/i.test(lowerTitle)) {
          const looksStructuredSlideJson =
            bestText.trim().startsWith('{') && bestText.includes('edupulse-slide-deck');
          if (looksStructuredSlideJson) {
            const deckSlides = parseHopeDriveSlideDeck(bestText, resource.title);
            if (deckSlides.length > 0) {
              setSlides(deckSlides);
              setExtractedText(
                deckSlides
                  .map((s) => `Slide ${s.slideNumber}: ${s.title}\n${s.bullets.join('\n')}`)
                  .join('\n\n')
              );
              setStudioKind('slide');
              return;
            }
          }
          if (buf && lowerTitle.endsWith('.pptx')) {
            try {
              const deck = await parsePptxArrayBuffer(buf);
              if (!cancelled && deck.slides.length > 0) {
                setSlides(deck.slides);
                setExtractedText(deck.fullText || rawNotes);
                setStudioKind('slide');
                return;
              }
            } catch {
              // Fall through to authored slide deck parser below
            }
          }
          const fallbackText = bestText.trim() || rawNotes.trim();
          if (fallbackText) {
            const parsedSlides = parseHopeDriveSlideDeck(fallbackText, resource.title);
            if (parsedSlides.length > 0) {
              setSlides(parsedSlides);
              setExtractedText(
                parsedSlides
                  .map((s) => `Slide ${s.slideNumber}: ${s.title}\n${s.bullets.join('\n')}`)
                  .join('\n\n')
              );
              setStudioKind('slide');
              return;
            }
          }
        }

        // 7. Archive (.zip)
        if (resource.fileType === 'ARCHIVE' || lowerTitle.endsWith('.zip')) {
          if (buf) {
            try {
              const entries = await inspectZipArrayBuffer(buf);
              if (!cancelled && entries.length > 0) {
                setZipEntries(entries);
                setExtractedText(entries.map((e) => e.path).join('\n'));
                setStudioKind('archive');
                return;
              }
            } catch {
              // Fall through
            }
          }
        }

        // 8. Word / Docs / Markdown (preserving backgrounds, inline images & videos)
        const isDocx = lowerTitle.endsWith('.docx') || mime.includes('wordprocessingml');
        if (isDocx && buf) {
          try {
            const converted = await parseDocxArrayBuffer(buf);
            if (!cancelled) {
              const withHeadings = extractHtmlHeadings(converted.html);
              setDocHtml(withHeadings.html);
              setDocHeadings(withHeadings.headings);
              setDocBackgroundColor(converted.backgroundColor);
              setDocEmbeddedVideos(converted.embeddedVideos || []);
              setExtractedText(converted.text || rawNotes);
              setStudioKind('document');
              return;
            }
          } catch {
            // Fallback below
          }
        }

        const isMarkdownOrDoc =
          resource.fileType === 'DOC' ||
          /\.(md|markdown|doc|docx|rtf)$/i.test(lowerTitle) ||
          mime.includes('markdown') ||
          mime.includes('google-apps.document') ||
          mime.includes('msword');
        if (isMarkdownOrDoc) {
          if (bestText.trim()) {
            const looksRichHtml =
              mime.includes('text/html') ||
              /<(article|div|section|img|video|h1|h2|p|table|figure)\b/i.test(bestText);
            if (looksRichHtml) {
              const rich = sanitizeRenderedHtmlRich(bestText);
              const withHeadings = extractHtmlHeadings(rich.html);
              const bgMatch = rich.bodyStyle.match(/background(?:-color)?\s*:\s*([^;]+)/i);
              setDocHtml(withHeadings.html);
              setDocHeadings(withHeadings.headings);
              setDocBackgroundColor(bgMatch?.[1]?.trim());
              setDocBodyStyle(rich.bodyStyle || undefined);
              setTextSrc(bestText);
              setExtractedText(
                bestText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || resource.title
              );
              setStudioKind('document');
              return;
            }
            const looksMarkdown =
              lowerTitle.endsWith('.md') ||
              lowerTitle.endsWith('.markdown') ||
              /^#{1,4}\s/m.test(bestText) ||
              /!\[[^\]]*\]\([^)]+\)/.test(bestText);
            const rendered = looksMarkdown
              ? renderMarkdownToSanitizedHtml(bestText)
              : renderPlainTextToDocHtml(bestText);
            setDocHtml(rendered.html);
            setDocHeadings(rendered.headings);
            setTextSrc(bestText);
            setExtractedText(bestText);
            setStudioKind('document');
            return;
          }
        }

        // 9. Plain Text / Code
        if (bestText.trim()) {
          setTextSrc(bestText);
          setExtractedText(bestText);
          setStudioKind('code');
          return;
        }

        // 10. Welcome / External Workspace Connector
        setExtractedText(rawNotes || resource.title);
        setStudioKind('welcome');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadResource();
    return () => {
      cancelled = true;
      if (activePdf) {
        void Promise.resolve(
          (activePdf as unknown as { destroy?: () => Promise<void> }).destroy?.()
        ).catch(() => {});
      }
    };
  }, [resource, googleRef.kind]);

  const handleLoadFromWorkspace = async () => {
    setWorkspaceBusy(true);
    try {
      if (googleRef.kind === 'form') {
        try {
          await readGoogleFormFull(googleRef.id);
        } catch (err) {
          if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
            await connectWorkspaceScopes('docs_forms');
          } else {
            throw err;
          }
        }
        const form = await readGoogleFormFull(googleRef.id);
        const mapped: ParsedFormDefinition = {
          title: form.title,
          description: form.description || 'Live Google Form loaded into Hope Drive.',
          isQuiz: Boolean(form.isQuiz),
          responderUri: form.responderUri,
          questions: form.questions.map((q) => ({
            id: q.id || `gq_${Math.random().toString(36).slice(2, 6)}`,
            title: q.title,
            type:
              q.type === 'checkbox'
                ? 'checkbox'
                : q.type === 'choice'
                ? 'choice'
                : 'text',
            options: q.options || [],
            required: q.required,
          })),
        };
        setFormDef(mapped);
        setStudioKind('form');
        notify(`Loaded live Google Form "${form.title}".`, 'success');
        return;
      }

      if (googleRef.kind === 'doc') {
        try {
          await readGoogleDocRichHtml(googleRef.id);
        } catch (err) {
          if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
            await connectWorkspaceScopes('picker_drive');
          } else {
            throw err;
          }
        }
        const docData = await readGoogleDocRichHtml(googleRef.id);
        const rich = sanitizeRenderedHtmlRich(docData.html);
        const withHeadings = extractHtmlHeadings(rich.html);
        const bgMatch = rich.bodyStyle.match(/background(?:-color)?\s*:\s*([^;]+)/i);
        setDocHtml(withHeadings.html);
        setDocHeadings(withHeadings.headings);
        setDocBackgroundColor(bgMatch?.[1]?.trim());
        setDocBodyStyle(rich.bodyStyle || undefined);
        setExtractedText(docData.text);
        setStudioKind('document');
        notify('Loaded rich Google Doc preview.', 'success');
        return;
      }

      if (googleRef.kind === 'sheet' && googleRef.id) {
        try {
          let sheetData;
          try {
            sheetData = await readGoogleSpreadsheetValues(googleRef.id);
          } catch (err) {
            if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
              await connectWorkspaceScopes('sheets');
              sheetData = await readGoogleSpreadsheetValues(googleRef.id);
            } else {
              throw err;
            }
          }
          const rows = sheetData.values || [];
          const headers = rows[0] ? rows[0].map((c) => String(c ?? '')) : ['Column A'];
          const dataRows = rows.slice(1).map((r) => headers.map((_, i) => String(r[i] ?? '')));
          setSheets([{ sheetName: sheetData.title || 'Sheet1', headers, rows: dataRows }]);
          setExtractedText(
            rows
              .slice(0, 40)
              .map((r) => r.join(' | '))
              .join('\n')
              .slice(0, 12000) || resource.title
          );
          setStudioKind('workbook');
          notify('Loaded live Google Sheet.', 'success');
          return;
        } catch {
          // Fall back to Drive binary export below
        }
      }

      if (googleRef.kind === 'slide' && googleRef.id) {
        try {
          let deckData;
          try {
            deckData = await readGooglePresentation(googleRef.id);
          } catch (err) {
            if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
              await connectWorkspaceScopes('slides');
              deckData = await readGooglePresentation(googleRef.id);
            } else {
              throw err;
            }
          }
          const mappedSlides: ParsedPptxSlide[] = (deckData.slides || []).map((s, idx) => ({
            slideNumber: idx + 1,
            title: s.title || `Slide ${idx + 1}`,
            bullets: s.bodyLines.flatMap((line) =>
              line
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean)
            ),
            notes: s.notes || '',
            backgroundColor: s.backgroundColor,
            backgroundImageUrl: s.backgroundImageUrl,
            mediaItems: s.mediaItems,
          }));
          if (mappedSlides.length > 0) {
            setSlides(mappedSlides);
            setActiveSlideIdx(0);
            setExtractedText(
              mappedSlides
                .map((s) => `${s.title}\n${s.bullets.join('\n')}`)
                .join('\n\n')
                .slice(0, 12000)
            );
            setStudioKind('slide');
            notify('Loaded live Google Slides deck.', 'success');
            return;
          }
        } catch {
          // Fall back to Drive PDF/PPTX export below
        }
      }

      if (googleRef.kind && googleRef.id) {
        const mimeHint =
          googleRef.kind === 'slide'
            ? 'application/vnd.google-apps.presentation'
            : googleRef.kind === 'sheet'
            ? 'application/vnd.google-apps.spreadsheet'
            : resource.mimeType || '';
        let fileRes: { buffer: ArrayBuffer; mimeType: string };
        try {
          fileRes = await readGoogleDriveFileBuffer(googleRef.id, mimeHint);
        } catch (err) {
          if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
            await connectWorkspaceScopes('picker_drive');
            fileRes = await readGoogleDriveFileBuffer(googleRef.id, mimeHint);
          } else {
            throw err;
          }
        }
        setBuffer(fileRes.buffer);
        if (fileRes.mimeType.includes('pdf')) {
          const doc = await loadPdfDocumentFromSource({ buffer: fileRes.buffer });
          setPdfDoc(doc);
          setStudioKind('pdf');
        } else if (fileRes.mimeType.includes('spreadsheet')) {
          const wb = parseWorkbookArrayBuffer(fileRes.buffer, `${resource.title}.xlsx`);
          setSheets(wb.sheets);
          setStudioKind('workbook');
        } else if (fileRes.mimeType.includes('presentation') || googleRef.kind === 'slide') {
          const deck = await parsePptxArrayBuffer(fileRes.buffer);
          setSlides(deck.slides);
          setExtractedText(deck.fullText || resource.title);
          setStudioKind('slide');
        } else if (fileRes.mimeType.includes('wordprocessingml')) {
          const converted = await parseDocxArrayBuffer(fileRes.buffer);
          const withHeadings = extractHtmlHeadings(converted.html);
          setDocHtml(withHeadings.html);
          setDocHeadings(withHeadings.headings);
          setDocBackgroundColor(converted.backgroundColor);
          setDocEmbeddedVideos(converted.embeddedVideos || []);
          setExtractedText(converted.text || resource.title);
          setStudioKind('document');
        } else {
          const text = new TextDecoder().decode(fileRes.buffer);
          setTextSrc(text);
          setExtractedText(text.slice(0, 10000));
          setStudioKind('code');
        }
        notify('Downloaded live file from Google Drive.', 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load Google Workspace file.', 'error');
    } finally {
      setWorkspaceBusy(false);
    }
  };

  const handleCopyText = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      notify('Copied to clipboard.', 'success');
    } catch {
      notify('Clipboard unavailable.', 'error');
    }
  };

  const captureVisualSnapshotForAI = async (): Promise<string | undefined> => {
    try {
      if (studioKind === 'image' && imageUrl) {
        if (imageUrl.startsWith('data:image/')) {
          return await optimizeScanImageDataUrl(imageUrl, { maxDim: 896, quality: 0.68 });
        }
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.crossOrigin = 'anonymous';
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Image snapshot load failed'));
          el.src = imageUrl;
        });
        const maxDim = 896;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((img.naturalWidth || 512) * scale));
        canvas.height = Math.max(1, Math.round((img.naturalHeight || 512) * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return undefined;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.68);
      }

      if (studioKind === 'pdf' && pdfDoc && (!extractedText || extractedText.trim().length < 220)) {
        const page = await pdfDoc.getPage(1);
        const rawViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(1.35, 896 / Math.max(rawViewport.width, rawViewport.height));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) return undefined;
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        return canvas.toDataURL('image/jpeg', 0.68);
      }
    } catch {
      // Cross-origin canvas taint or render failure; proceed with text-only context
    }
    return undefined;
  };

  const handleAskCopilot = async (questionOverride?: string) => {
    const q = (questionOverride ?? copilotQuestion).trim();
    if (!q || copilotBusy) return;
    if (!aiConsentEnabled) {
      notify('AI assistance is disabled by campus policy.', 'info');
      return;
    }
    if (!questionOverride) setCopilotQuestion('');
    setCopilotBusy(true);

    let streamedBubbleCreated = false;
    const insertOrAppendAssistant = (delta: string) => {
      if (!delta) return;
      if (!streamedBubbleCreated) {
        streamedBubbleCreated = true;
        setCopilotMessages((prev) => [...prev, { role: 'ai', text: delta }]);
      } else {
        setCopilotMessages((prev) => {
          const copy = [...prev];
          const lastIdx = copy.length - 1;
          if (lastIdx >= 0 && copy[lastIdx].role === 'ai') {
            copy[lastIdx] = { ...copy[lastIdx], text: copy[lastIdx].text + delta };
          }
          return copy;
        });
      }
    };

    setCopilotMessages((prev) => [...prev, { role: 'user', text: q }]);

    try {
      const imageDataUrl = await captureVisualSnapshotForAI();
      await callServerAIStream(
        '/api/ai/hope-drive-stream',
        {
          action: 'summarize_qa',
          fileTitle: resource.title,
          fileType: resource.fileType,
          question: q,
          fileContent: (extractedText || resource.summaryNotes || resource.title).slice(0, 12000),
          ...(imageDataUrl ? { imageDataUrl } : {}),
        },
        {
          suppressGlobalVideo: true,
          taskLabel: 'Scanning file with Hope AI...',
          onDelta: insertOrAppendAssistant,
        }
      );
      if (!streamedBubbleCreated) {
        const res = await callServerAI<{
          reply?: { summary?: string; keyPoints?: string[]; answer?: string };
        }>(
          '/api/ai/hope-drive',
          {
            action: 'summarize_qa',
            fileTitle: resource.title,
            fileType: resource.fileType,
            question: q,
            fileContent: (extractedText || resource.summaryNotes || resource.title).slice(0, 12000),
            ...(imageDataUrl ? { imageDataUrl } : {}),
          },
          { timeoutMs: 18_000, suppressGlobalVideo: true, cacheTtlMs: 45_000 }
        );
        const replyObj = res.reply || {};
        const replyText = replyObj.answer || replyObj.summary || 'Analysis completed.';
        setCopilotMessages((prev) => [
          ...prev,
          { role: 'ai', text: replyText, keyPoints: replyObj.keyPoints },
        ]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Hope AI is unavailable right now.';
      if (!streamedBubbleCreated) {
        setCopilotMessages((prev) => [...prev, { role: 'ai', text: msg }]);
      } else {
        notify(msg, 'error');
      }
    } finally {
      setCopilotBusy(false);
    }
  };

  const viewerContainerRef = useRef<HTMLDivElement>(null);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleNativeFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (viewerContainerRef.current?.requestFullscreen) {
        await viewerContainerRef.current.requestFullscreen();
      }
    } catch {
      notify('Fullscreen mode is not allowed by this browser frame.', 'info');
    }
  };

  const canEditCode =
    canEditInCatalog &&
    (isStaff || resource.ownerId === user.uid) &&
    (studioKind === 'code' || studioKind === 'html');

  const canEditSlides =
    canEditInCatalog &&
    isStaff &&
    (user.role === 'ADMINISTRATOR' || resource.ownerId === user.uid) &&
    studioKind === 'slide';

  const persistSlidesDeck = async (nextSlides: ParsedPptxSlide[], successMsg: string) => {
    setSlides(nextSlides);
    setExtractedText(
      nextSlides
        .map((s) => `Slide ${s.slideNumber}: ${s.title}\n${s.bullets.join('\n')}`)
        .join('\n\n')
    );
    if (!canEditSlides) return;
    setSavingSlideMedia(true);
    try {
      await onSaveTextEdit(resource, serializeHopeDriveSlideDeck(nextSlides));
      notify(successMsg, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to persist slide update.', 'error');
    } finally {
      setSavingSlideMedia(false);
    }
  };

  const handleInsertSlideImage = async (slideIdx: number, media: ParsedPptxMediaItem) => {
    const nextSlides = slides.map((s, idx) =>
      idx === slideIdx
        ? {
            ...s,
            mediaItems: [...(s.mediaItems || []), media],
          }
        : s
    );
    await persistSlidesDeck(nextSlides, `Saved image onto Slide #${slideIdx + 1}.`);
  };

  const handleRemoveSlideImage = async (slideIdx: number, mediaIdx: number) => {
    const nextSlides = slides.map((s, idx) => {
      if (idx !== slideIdx) return s;
      const remaining = (s.mediaItems || []).filter((_, i) => i !== mediaIdx);
      return {
        ...s,
        mediaItems: remaining.length > 0 ? remaining : undefined,
      };
    });
    await persistSlidesDeck(nextSlides, `Updated media on Slide #${slideIdx + 1}.`);
  };

  const handleAddSlide = async () => {
    const nextNumber = slides.length + 1;
    const nextSlides: ParsedPptxSlide[] = [
      ...slides,
      {
        slideNumber: nextNumber,
        title: `Slide ${nextNumber}`,
        bullets: ['Click "Insert Slide Image" above to attach diagrams or photos to this slide.'],
        notes: '',
      },
    ];
    setActiveSlideIdx(nextSlides.length - 1);
    await persistSlidesDeck(nextSlides, `Added Slide #${nextNumber} to deck.`);
  };

  const containerCls = isNativeFullscreen
    ? 'flex h-screen w-screen flex-col overflow-hidden bg-white dark:bg-slate-900'
    : presentation === 'modal'
    ? 'fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 dark:bg-slate-950/75 p-2 sm:p-4 backdrop-blur-[2px]'
    : 'flex h-[calc(100vh-12rem)] min-h-[620px] max-h-[920px] w-full flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs';

  const innerCls = isNativeFullscreen
    ? 'flex h-full w-full flex-col overflow-hidden bg-white dark:bg-slate-900'
    : presentation === 'modal'
    ? 'flex h-full max-h-[95vh] w-full max-w-[1680px] flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl'
    : 'flex h-full w-full flex-col overflow-hidden bg-white dark:bg-slate-900';

  const body = (
    <div className={innerCls}>
      {/* Unified Studio Header Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
            <HardDrive className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              {resource.title}
            </h2>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {resource.fileType} · {resource.sizeLabel} · {resource.className || 'Campus Drive'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {googleEmbedUrl && (
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setGoogleViewMode('native')}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition ${
                  googleViewMode === 'native'
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Native Rich Preview
              </button>
              <button
                type="button"
                onClick={() => setGoogleViewMode('embed')}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition ${
                  googleViewMode === 'embed'
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Original App Embed
              </button>
            </div>
          )}
          {onTogglePresentation && (
            <button
              type="button"
              onClick={onTogglePresentation}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              {presentation === 'modal' ? (
                <>
                  <Columns2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Split Screen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Full Reader</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleToggleNativeFullscreen()}
            title={isNativeFullscreen ? 'Exit Browser Fullscreen' : 'Enter Browser Fullscreen'}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            {isNativeFullscreen ? (
              <>
                <Minimize className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Exit Fullscreen</span>
              </>
            ) : (
              <>
                <Maximize className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Fullscreen</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => void onDownload(resource)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download</span>
          </button>
          <button
            type="button"
            disabled={exportingToGDrive}
            onClick={onSaveToGoogleDrive}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{exportingToGDrive ? 'Saving...' : 'Save to Google Drive'}</span>
          </button>
          {onShareToChat && (
            <button
              type="button"
              onClick={() => onShareToChat(resource)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Share</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setCopilotOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
              copilotOpen
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {copilotOpen ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" />
            )}
            <span>Hope AI</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close file previewer"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
          >
            {presentation === 'modal' ? <X className="h-4 w-4" /> : <Minimize2 className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Split Body: Built-In Previewer + Optional Hope AI Copilot */}
      <div
        className={`flex min-h-0 flex-1 overflow-hidden ${
          presentation === 'inline-split' ? 'flex-col xl:flex-row' : 'flex-col md:flex-row'
        }`}
      >
        <div className="min-w-0 flex-1 overflow-hidden">
          {loading ? (
            <FlatArtPreviewLoader
              title={`Opening ${resource.title}...`}
              subtitle="Preparing built-in reader and side-by-side Hope AI study assistant..."
            />
          ) : googleViewMode === 'embed' && googleEmbedUrl ? (
            <OriginalAppEmbedPreviewer
              title={resource.title}
              embedUrl={googleEmbedUrl}
              externalUrl={resource.url}
            />
          ) : studioKind === 'form' && formDef ? (
            <FillableFormPreviewer
              resource={resource}
              formDef={formDef}
              user={user}
              notify={notify}
            />
          ) : studioKind === 'pdf' ? (
            <PdfCanvasPreviewer
              resource={resource}
              pdfDoc={pdfDoc}
              fallbackText={extractedText}
              embedFallbackUrl={pdfEmbedFallbackUrl}
              onDownload={() => void onDownload(resource)}
            />
          ) : studioKind === 'workbook' && sheets.length > 0 ? (
            <SpreadsheetPreviewer resource={resource} sheets={sheets} />
          ) : studioKind === 'document' ? (
            <WordDocPreviewer
              resource={resource}
              docHtml={docHtml}
              docHeadings={docHeadings}
              plainText={extractedText}
              backgroundColor={docBackgroundColor}
              bodyStyle={docBodyStyle}
              embeddedVideos={docEmbeddedVideos}
              onCopyText={(t) => void handleCopyText(t)}
            />
          ) : studioKind === 'html' ? (
            <HtmlSandboxPreviewer title={resource.title} htmlSrc={htmlSrc} />
          ) : studioKind === 'code' ? (
            <TextCodePreviewer
              resource={resource}
              textSrc={textSrc}
              canEdit={canEditCode}
              initialMode={initialMode}
              onSaveEdit={async (newText) => {
                await onSaveTextEdit(resource, newText);
                setTextSrc(newText);
                setExtractedText(newText);
              }}
              onCopyText={(t) => void handleCopyText(t)}
            />
          ) : studioKind === 'slide' && slides.length > 0 ? (
            <SlideDeckPreviewer
              slides={slides}
              activeSlideIdx={activeSlideIdx}
              onSelectSlide={setActiveSlideIdx}
              canEditSlides={canEditSlides}
              savingSlideMedia={savingSlideMedia}
              onInsertSlideImage={handleInsertSlideImage}
              onRemoveSlideImage={handleRemoveSlideImage}
              onAddSlide={handleAddSlide}
            />
          ) : studioKind === 'archive' && zipEntries.length > 0 ? (
            <ArchivePreviewer
              entries={zipEntries}
              onExtractEntry={async (entryPath) => {
                if (!buffer) return;
                const extracted = await extractZipEntryBlob(buffer, entryPath);
                if (extracted) {
                  await onExtractZipEntry(await extracted.arrayBuffer(), entryPath);
                }
              }}
            />
          ) : studioKind === 'image' && imageUrl ? (
            <ImagePreviewer
              title={resource.title}
              imageUrl={imageUrl}
              zoom={imageZoom}
              rotation={imageRotation}
              onZoomChange={setImageZoom}
              onRotateChange={setImageRotation}
            />
          ) : studioKind === 'video' && videoUrl ? (
            <VideoPreviewer
              title={resource.title}
              videoUrl={videoUrl}
              sizeLabel={resource.sizeLabel}
              onDownload={() => void onDownload(resource)}
            />
          ) : (
            <WelcomePreviewer
              resource={resource}
              workspaceBusy={workspaceBusy}
              googleKind={googleRef.kind}
              onLoadGoogleWorkspace={() => void handleLoadFromWorkspace()}
              onDownload={() => void onDownload(resource)}
            />
          )}
        </div>

        {/* Hope AI Copilot Side Pane */}
        {copilotOpen && (
          <aside
            className={`flex shrink-0 flex-col border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${
              presentation === 'inline-split'
                ? 'h-64 w-full border-t xl:h-auto xl:w-72 xl:border-t-0 xl:border-l'
                : 'h-72 w-full border-t md:h-auto md:w-80 md:border-t-0 md:border-l'
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-3">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                <span className="truncate font-display text-xs font-bold text-slate-900 dark:text-slate-100">
                  Hope AI Reader Copilot
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCopilotOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Hide Hope AI panel"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
              {copilotMessages.length === 0 ? (
                <div className="space-y-3 text-center">
                  <HopeDriveSmartFigure
                    mode="copilot"
                    studioKind={studioKind}
                    domainBrand={{
                      schoolName: user.schoolName,
                      domain: user.orgDomain,
                      isCustomDomain: Boolean(user.orgDomain && !isPersonalDomain(user.orgDomain)),
                    }}
                    className="mx-auto h-32 w-56"
                  />
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Ask Hope AI to summarize key points, build revision flashcards, or explain formulas from this file.
                  </p>
                  <div className="flex flex-wrap justify-center gap-1.5">
                    {(studioKind === 'workbook'
                      ? [
                          'Summarize sheet trends & metrics',
                          'Spot outliers or missing entries',
                          'Explain calculations & formulas',
                        ]
                      : studioKind === 'slide'
                      ? [
                          'Summarize deck takeaways',
                          'Draft presenter talking points',
                          'Create 3 slide quiz questions',
                        ]
                      : studioKind === 'code' || studioKind === 'html'
                      ? [
                          'Explain logic step by step',
                          'Find bugs or improvements',
                          'Summarize structure & APIs',
                        ]
                      : studioKind === 'image'
                      ? [
                          'Describe visual diagram clearly',
                          'Extract labeled concepts',
                          'Create 3 visual quiz questions',
                        ]
                      : [
                          'Summarize key takeaways',
                          'Create 3 practice questions',
                          'Explain technical terms',
                        ]
                    ).map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void handleAskCopilot(prompt)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-300 dark:hover:border-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950/60 hover:text-blue-700 dark:hover:text-blue-300"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                copilotMessages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`rounded-xl p-3 leading-relaxed ${
                      msg.role === 'user'
                        ? 'ml-4 bg-blue-600 text-white'
                        : 'mr-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase opacity-75">
                      {msg.role === 'ai' && <Bot className="h-3 w-3 text-blue-600 dark:text-blue-400" />}
                      <span>{msg.role === 'user' ? user.displayName : 'Hope AI'}</span>
                    </div>
                    <p className="whitespace-pre-wrap [overflow-wrap:break-word]">{msg.text}</p>
                    {msg.keyPoints && msg.keyPoints.length > 0 && (
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px]">
                        {msg.keyPoints.map((kp, kIdx) => (
                          <li key={kIdx}>{kp}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))
              )}
              {copilotBusy && (
                <div className="mr-2 space-y-2 rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/30 p-3 text-[11px] text-slate-600 dark:text-slate-300">
                  <div className="flex items-center justify-between font-medium">
                    <span>Scanning &amp; streaming with Hope AI...</span>
                  </div>
                  <div className="scan-sweep-bar h-1.5 w-full bg-blue-100 dark:bg-slate-800" />
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAskCopilot();
              }}
              className="border-t border-slate-200 dark:border-slate-800 p-3"
            >
              <div className="flex gap-1.5">
                <input
                  value={copilotQuestion}
                  onChange={(e) => setCopilotQuestion(e.target.value)}
                  placeholder="Ask about this file..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900"
                />
                <button
                  type="submit"
                  disabled={copilotBusy || !copilotQuestion.trim()}
                  className="inline-flex shrink-0 items-center justify-center rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
          </aside>
        )}
      </div>
    </div>
  );

  return (
    <div ref={viewerContainerRef} className={containerCls}>
      {body}
    </div>
  );
};
