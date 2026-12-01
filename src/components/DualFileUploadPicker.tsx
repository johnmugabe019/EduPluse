import React, { useRef, useState } from 'react';
import { ExternalLink, FileCheck2, HardDrive, Upload, UploadCloud, X, ZoomIn } from 'lucide-react';
import { connectWorkspaceScopes, getWorkspaceAccessToken } from '../lib/firebase';
import { AttachedUploadItem, detectDriveFileType, processDeviceFile } from '../lib/fileUpload';
import { openGoogleDrivePicker, uploadBinaryToGoogleDrive } from '../lib/workspace';
import { ImageLightboxModal } from './ImageLightboxModal';

export const DualFileUploadPicker: React.FC<{
  value: AttachedUploadItem | null;
  onChange: (item: AttachedUploadItem | null) => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  driveMode?: 'all' | 'docs' | 'forms';
  accept?: string;
  deviceLabel?: string;
  driveLabel?: string;
  allowSaveDeviceCopyToDrive?: boolean;
  maxTextChars?: number;
  compact?: boolean;
}> = ({
  value,
  onChange,
  notify,
  driveMode = 'all',
  accept = '.pdf,.doc,.docx,.txt,.md,.csv,.tsv,.xlsx,.xls,.xlsm,.ods,.json,.form.json,.ppt,.pptx,.html,.htm,.zip,.png,.jpg,.jpeg,.webp,.gif,.ts,.tsx,.py',
  deviceLabel = 'Upload from Device',
  driveLabel = 'Choose from Google Drive',
  allowSaveDeviceCopyToDrive = true,
  maxTextChars = 8000,
  compact = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastDeviceFileRef = useRef<File | null>(null);
  const [busyDevice, setBusyDevice] = useState(false);
  const [busyDrive, setBusyDrive] = useState(false);
  const [pushingToDrive, setPushingToDrive] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const imagePreviewSrc =
    value &&
    (value.dataUrl?.startsWith('data:image/')
      ? value.dataUrl
      : value.url?.startsWith('data:image/') ||
        (value.fileType === 'IMAGE' && value.url && /\.(png|jpe?g|webp|gif)(\?|$)/i.test(value.url))
      ? value.url
      : '');

  const handleDeviceSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyDevice(true);
    try {
      const processed = await processDeviceFile(file, {
        preferDriveWhenLarge: true,
        maxTextChars,
      });
      lastDeviceFileRef.current = file;
      onChange(processed);
      notify(
        processed.driveFileId
          ? `Uploaded "${processed.name}" (${processed.sizeLabel}) to Google Drive.`
          : `Attached "${processed.name}" (${processed.sizeLabel}) from your device.`,
        'success'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to attach file from device.';
      if (msg.includes('Connect Google Drive')) {
        lastDeviceFileRef.current = file;
        try {
          await connectWorkspaceScopes('picker_drive');
          const processed = await processDeviceFile(file, {
            preferDriveWhenLarge: true,
            maxTextChars,
          });
          onChange(processed);
          notify(`Uploaded "${processed.name}" to Google Drive.`, 'success');
          return;
        } catch (connErr: unknown) {
          notify(
            connErr instanceof Error ? connErr.message : msg,
            'error'
          );
          return;
        }
      }
      notify(msg, 'error');
    } finally {
      setBusyDevice(false);
    }
  };

  const handlePickDrive = async () => {
    setBusyDrive(true);
    try {
      const picked = await openGoogleDrivePicker(driveMode);
      if (picked) {
        lastDeviceFileRef.current = null;
        onChange({
          source: 'DRIVE',
          name: picked.name,
          mimeType: picked.mimeType,
          sizeLabel: 'Google Drive',
          fileType: detectDriveFileType(picked.name, picked.mimeType),
          url: picked.url,
          driveFileId: picked.id,
        });
        notify(`Attached "${picked.name}" from Google Drive.`, 'success');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to open Google Drive Picker.';
      if (msg === 'WORKSPACE_AUTH_REQUIRED') {
        try {
          await connectWorkspaceScopes('picker_drive');
          notify('Google Drive connected. Click Choose from Google Drive again.', 'info');
        } catch (connErr: unknown) {
          notify(connErr instanceof Error ? connErr.message : 'Google Drive connection cancelled.', 'error');
        }
      } else {
        notify(msg, 'error');
      }
    } finally {
      setBusyDrive(false);
    }
  };

  const handlePushDeviceFileToDrive = async () => {
    const file = lastDeviceFileRef.current;
    if (!file || !value) return;
    setPushingToDrive(true);
    try {
      if (!getWorkspaceAccessToken()) {
        await connectWorkspaceScopes('picker_drive');
      }
      const uploaded = await uploadBinaryToGoogleDrive(file);
      onChange({
        ...value,
        source: 'DRIVE',
        driveFileId: uploaded.id,
        url: uploaded.webViewLink || value.url,
      });
      notify(`Saved "${file.name}" to your Google Drive.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not upload file to Google Drive.', 'error');
    } finally {
      setPushingToDrive(false);
    }
  };

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        onChange={handleDeviceSelect}
        className="hidden"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busyDevice}
          onClick={() => inputRef.current?.click()}
          className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
          }`}
        >
          <Upload className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
          <span>{busyDevice ? 'Reading...' : deviceLabel}</span>
        </button>

        <button
          type="button"
          disabled={busyDrive}
          onClick={handlePickDrive}
          className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
          }`}
        >
          <HardDrive className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>{busyDrive ? 'Opening...' : driveLabel}</span>
        </button>
      </div>

      {value && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950/60">
          <div className="flex min-w-0 items-center gap-2.5">
            {imagePreviewSrc ? (
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                className="group relative h-11 w-14 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700"
                title="Preview attached image"
              >
                <img
                  src={imagePreviewSrc}
                  alt={value.name}
                  className="h-full w-full object-cover transition group-hover:scale-105"
                />
                <span className="absolute inset-0 flex items-center justify-center bg-slate-950/35 opacity-0 transition group-hover:opacity-100">
                  <ZoomIn className="h-3.5 w-3.5 text-white" />
                </span>
              </button>
            ) : (
              <FileCheck2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            )}
            <div className="min-w-0">
              <div className="truncate font-semibold text-slate-800 dark:text-slate-100">
                {value.name}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {value.source === 'DRIVE' ? 'Google Drive' : 'Device file'} · {value.sizeLabel} · {value.fileType}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {imagePreviewSrc && (
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
              >
                <ZoomIn className="h-3 w-3 text-blue-600" />
                <span>Preview</span>
              </button>
            )}
            {allowSaveDeviceCopyToDrive && value.source === 'DEVICE' && lastDeviceFileRef.current && !value.driveFileId && (
              <button
                type="button"
                disabled={pushingToDrive}
                onClick={handlePushDeviceFileToDrive}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
              >
                <UploadCloud className="h-3 w-3 text-blue-600" />
                <span>{pushingToDrive ? 'Saving...' : 'Save to Drive'}</span>
              </button>
            )}
            {value.url && !imagePreviewSrc && (
              <a
                href={value.url}
                target="_blank"
                rel="noreferrer"
                download={value.url.startsWith('data:') ? value.name : undefined}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
              >
                <ExternalLink className="h-3 w-3" />
                <span>Open</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                lastDeviceFileRef.current = null;
                onChange(null);
              }}
              aria-label="Remove attached file"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-rose-600 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {lightboxOpen && imagePreviewSrc && (
        <ImageLightboxModal
          src={imagePreviewSrc}
          title={value?.name || 'Attached Image'}
          subtitle={`${value?.sizeLabel || ''} · ${value?.source === 'DRIVE' ? 'Google Drive' : 'Device upload'}`}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </div>
  );
};
