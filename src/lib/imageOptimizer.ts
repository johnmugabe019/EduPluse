/**
 * Client-side scan image optimizer.
 * Downscales large camera/screenshot images into compact JPEG payloads (<= 960px, quality 0.72)
 * before sending over /api/ai/* so Gemini vision scans tokenize and respond noticeably faster.
 */

export async function optimizeScanImageDataUrl(
  dataUrl: string,
  options?: { maxDim?: number; quality?: number }
): Promise<string> {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return dataUrl;
  }

  const maxDim = options?.maxDim ?? 960;
  const quality = options?.quality ?? 0.72;

  // Skip canvas pass when already small JPEG or WebP
  if (
    dataUrl.length <= 160_000 &&
    (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/webp'))
  ) {
    return dataUrl;
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return dataUrl;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed during scan optimization'));
      el.src = dataUrl;
    });

    const natW = img.naturalWidth || img.width || 1;
    const natH = img.naturalHeight || img.height || 1;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const targetW = Math.max(1, Math.round(natW * scale));
    const targetH = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;

    // Fill white canvas backing in case source PNG/WebP has alpha transparency
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const compressed = canvas.toDataURL('image/jpeg', quality);
    // Keep original if JPEG ended up larger than a tiny PNG
    return compressed.length < dataUrl.length ? compressed : dataUrl;
  } catch {
    return dataUrl;
  }
}
