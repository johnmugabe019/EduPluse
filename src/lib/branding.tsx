import React, { useEffect, useState } from 'react';
import { School, UserProfile } from '../types/academic';
import { isPersonalDomain } from './policyEngine';

export const EDUPULSE_LOGO_SRC = '/edupulse-logo.png';
export const HOPEHAVEN_LOGO_SRC = '/assets/aistudio/image_25b2f2c2.png';

export type HomeLogoPreference = 'profile' | 'edupulse';

export interface ResolvedBrandLogo {
  src: string;
  alt: string;
  schoolName: string;
  isPartnerSchoolLogo: boolean;
  isHomeAccountLogo?: boolean;
  isProfilePhoto?: boolean;
}

export function isHomeAccountUser(
  user?: Pick<UserProfile, 'email' | 'orgDomain' | 'homeAccountMode' | 'externalOrgVerified'> | null
): boolean {
  if (!user) return false;
  if (user.externalOrgVerified) return false;
  if (user.homeAccountMode) return true;
  const emailDomain = user.email && user.email.includes('@') ? user.email.split('@')[1] : '';
  return isPersonalDomain(user.orgDomain || emailDomain);
}

export function getHomeLogoPreference(uid?: string): HomeLogoPreference {
  if (typeof window === 'undefined' || !uid) return 'profile';
  const saved = window.localStorage.getItem(`edupulse_home_logo_pref_${uid}`);
  return saved === 'edupulse' ? 'edupulse' : 'profile';
}

export function setHomeLogoPreference(uid: string, pref: HomeLogoPreference): void {
  if (typeof window === 'undefined' || !uid) return;
  window.localStorage.setItem(`edupulse_home_logo_pref_${uid}`, pref);
  window.dispatchEvent(new CustomEvent('edupulse-home-logo-change', { detail: { uid, pref } }));
}

export function toggleHomeLogoPreference(uid: string): HomeLogoPreference {
  const next: HomeLogoPreference = getHomeLogoPreference(uid) === 'profile' ? 'edupulse' : 'profile';
  setHomeLogoPreference(uid, next);
  return next;
}

export function isHopeHavenSchool(input?: {
  name?: string;
  code?: string;
  domain?: string;
  verifiedDomains?: string[];
} | null): boolean {
  if (!input) return false;
  const name = (input.name || '').toLowerCase();
  const code = (input.code || '').toUpperCase();
  const domain = (input.domain || '').toLowerCase();
  const verified = (input.verifiedDomains || []).map((d) => d.toLowerCase());
  return (
    name.includes('hope haven') ||
    name.includes('hopehaven') ||
    code === 'HHS' ||
    code === 'HOPE' ||
    domain.includes('hopehaven') ||
    verified.some((d) => d.includes('hopehaven'))
  );
}

const CREST_PALETTE = [
  ['#1e3a8a', '#2563eb'],
  ['#0f766e', '#14b8a6'],
  ['#4338ca', '#6366f1'],
  ['#0369a1', '#0ea5e9'],
  ['#6d28d9', '#8b5cf6'],
  ['#b45309', '#f59e0b'],
  ['#be123c', '#f43f5e'],
  ['#15803d', '#22c55e'],
];

const PERSONAL_LOGO_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
]);

function hashSchoolKey(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function generateDeterministicCrestDataUrl(name: string, code?: string): string {
  const cleanName = (name || 'School').trim();
  const initials =
    (code || '')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 4) ||
    cleanName
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 3) ||
    'SCH';
  const [c1, c2] = CREST_PALETTE[hashSchoolKey(cleanName.toLowerCase()) % CREST_PALETTE.length];
  const fontSize = initials.length >= 4 ? '24' : initials.length === 3 ? '28' : '32';
  const safeText = initials.replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="96" height="96" rx="22" fill="url(#g)"/><path d="M48 14L76 24V48C76 65 63.5 78.5 48 83C32.5 78.5 20 65 20 48V24L48 14Z" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.42)" stroke-width="2"/><text x="48" y="55" text-anchor="middle" dominant-baseline="middle" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-weight="700" font-size="${fontSize}" letter-spacing="0.5">${safeText}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function getSchoolLogoUrl(domain?: string, name?: string, code?: string): string {
  const cleanName = (name || 'Campus').trim();
  const cleanCode = (code || '').trim();
  if (isHopeHavenSchool({ name: cleanName, code: cleanCode, domain })) {
    return HOPEHAVEN_LOGO_SRC;
  }
  const cleanDomain = (domain || '').trim().toLowerCase().replace(/^@/, '');
  if (
    cleanDomain &&
    !PERSONAL_LOGO_DOMAINS.has(cleanDomain) &&
    /^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleanDomain)
  ) {
    const params = new URLSearchParams({
      domain: cleanDomain,
      name: cleanName.slice(0, 80),
      ...(cleanCode ? { code: cleanCode.slice(0, 10) } : {}),
    });
    return `/api/schools/logo?${params.toString()}`;
  }
  return generateDeterministicCrestDataUrl(cleanName, cleanCode);
}

/**
 * Resolves a guaranteed, non-broken logo for every institution:
 * 1. Custom uploaded/configured `logoUrl` on the school record
 * 2. Hope Haven emblem when Hope Haven School is matched
 * 3. Same-origin cached institution favicon/logo proxy when a non-personal domain is present
 * 4. Deterministic SVG crest data URI so every school has its own unique emblem
 * 5. EduPulse global brand mark when no school context exists
 */
export function resolveSchoolLogo(options?: {
  school?: School | null;
  schoolId?: string;
  schoolName?: string;
  schools?: School[];
}): ResolvedBrandLogo {
  const { school, schoolId, schoolName, schools = [] } = options || {};

  const matched =
    school ||
    (schoolId ? schools.find((s) => s.id === schoolId) : undefined) ||
    (schoolName
      ? schools.find(
          (s) => s.name.trim().toLowerCase() === schoolName.trim().toLowerCase()
        )
      : undefined);

  if (matched) {
    const customLogo = (matched.logoUrl || '').trim();
    if (customLogo) {
      return {
        src: customLogo,
        alt: `${matched.name} Logo`,
        schoolName: matched.name,
        isPartnerSchoolLogo: true,
      };
    }
    if (isHopeHavenSchool(matched)) {
      return {
        src: HOPEHAVEN_LOGO_SRC,
        alt: `${matched.name} Logo`,
        schoolName: matched.name,
        isPartnerSchoolLogo: true,
      };
    }
    return {
      src: getSchoolLogoUrl(matched.domain || matched.verifiedDomains?.[0], matched.name, matched.code),
      alt: `${matched.name} Logo`,
      schoolName: matched.name,
      isPartnerSchoolLogo: true,
    };
  }

  if (schoolName && isHopeHavenSchool({ name: schoolName })) {
    return {
      src: HOPEHAVEN_LOGO_SRC,
      alt: `${schoolName} Logo`,
      schoolName,
      isPartnerSchoolLogo: true,
    };
  }

  if (schoolName && schoolName.trim() && !schoolName.toLowerCase().includes('edupulse')) {
    return {
      src: generateDeterministicCrestDataUrl(schoolName),
      alt: `${schoolName} Logo`,
      schoolName,
      isPartnerSchoolLogo: true,
    };
  }

  return {
    src: EDUPULSE_LOGO_SRC,
    alt: 'EduPulse',
    schoolName: schoolName || 'EduPulse Inter-School Network',
    isPartnerSchoolLogo: false,
  };
}

/**
 * Resolves the primary brand logo for the signed-in account:
 * - On Home / personal accounts (.gmail.com, etc.), displays either the user's Profile Photo
 *   (with EduPulse Logo fallback) or the EduPulse Logo directly — never a random school crest.
 * - On institutional (.edu/.org) school accounts, displays that school's verified logo/crest.
 */
export function resolveAccountBrandLogo(
  user?: Pick<
    UserProfile,
    'uid' | 'displayName' | 'email' | 'photoURL' | 'orgDomain' | 'schoolId' | 'schoolName' | 'homeAccountMode' | 'externalOrgVerified'
  > | null,
  schools: School[] = [],
  prefOverride?: HomeLogoPreference
): ResolvedBrandLogo {
  if (user && isHomeAccountUser(user)) {
    const pref = prefOverride || getHomeLogoPreference(user.uid);
    const hasPhoto = Boolean(user.photoURL && user.photoURL.trim());
    if (pref === 'profile' && hasPhoto) {
      return {
        src: user.photoURL!.trim(),
        alt: `${user.displayName || 'User'} Profile Logo`,
        schoolName: 'EduPulse Home Account',
        isPartnerSchoolLogo: false,
        isHomeAccountLogo: true,
        isProfilePhoto: true,
      };
    }
    return {
      src: EDUPULSE_LOGO_SRC,
      alt: 'EduPulse Logo',
      schoolName: 'EduPulse Home Account',
      isPartnerSchoolLogo: false,
      isHomeAccountLogo: true,
      isProfilePhoto: false,
    };
  }

  return resolveSchoolLogo({
    schoolId: user?.schoolId,
    schoolName: user?.schoolName,
    schools,
  });
}

export function useHomeLogoPreference(uid?: string): [HomeLogoPreference, (next: HomeLogoPreference) => void] {
  const [pref, setPrefState] = useState<HomeLogoPreference>(() => getHomeLogoPreference(uid));

  useEffect(() => {
    setPrefState(getHomeLogoPreference(uid));
    if (typeof window === 'undefined' || !uid) return;
    const handler = (evt: Event) => {
      const detail = (evt as CustomEvent<{ uid?: string; pref?: HomeLogoPreference }>).detail;
      if (detail?.uid === uid && detail.pref) {
        setPrefState(detail.pref);
      }
    };
    window.addEventListener('edupulse-home-logo-change', handler);
    return () => window.removeEventListener('edupulse-home-logo-change', handler);
  }, [uid]);

  const updatePref = (next: HomeLogoPreference) => {
    if (uid) setHomeLogoPreference(uid, next);
    setPrefState(next);
  };

  return [pref, updatePref];
}

export const BrandLogo: React.FC<{
  src: string;
  alt: string;
  className?: string;
  fallbackSrc?: string;
  schoolName?: string;
  schoolCode?: string;
  title?: string;
  onClick?: () => void;
}> = ({ src, alt, className = '', fallbackSrc, schoolName, schoolCode, title, onClick }) => {
  const computedFallback =
    fallbackSrc ||
    (schoolName ? generateDeterministicCrestDataUrl(schoolName, schoolCode) : EDUPULSE_LOGO_SRC);
  const [imgSrc, setImgSrc] = useState(src || computedFallback);

  useEffect(() => {
    setImgSrc(src || computedFallback);
  }, [src, computedFallback]);

  return (
    <img
      src={imgSrc}
      alt={alt}
      title={title}
      onClick={onClick}
      referrerPolicy="no-referrer"
      onError={() => {
        if (imgSrc !== computedFallback) {
          setImgSrc(computedFallback);
        } else if (imgSrc !== EDUPULSE_LOGO_SRC) {
          setImgSrc(EDUPULSE_LOGO_SRC);
        }
      }}
      className={className}
    />
  );
};

/**
 * Resizes and compresses an uploaded partner school logo file on an offscreen canvas
 * so it fits comfortably within Firestore document & security-rule size limits.
 */
export async function compressLogoFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (PNG, JPG, WebP, or SVG).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to read the selected logo image.'));
      el.src = objectUrl;
    });
    const maxDim = 200;
    const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
    const targetW = Math.max(24, Math.round((img.width || maxDim) * scale));
    const targetH = Math.max(24, Math.round((img.height || maxDim) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas image processing is unavailable in this browser.');
    }
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let dataUrl = canvas.toDataURL('image/webp', 0.82);
    if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 22000) {
      dataUrl = canvas.toDataURL('image/png');
    }
    if (dataUrl.length > 22000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    }
    if (dataUrl.length > 23500) {
      throw new Error('Logo image is too detailed to embed; please choose a simpler logo or paste an HTTPS URL.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface CampusAccentPalette {
  accent: string;
  hover: string;
  soft: string;
  text: string;
  border: string;
}

const DEFAULT_NEUTRAL_PALETTE: CampusAccentPalette = {
  accent: '#4f46e5',
  hover: '#4338ca',
  soft: 'rgba(79, 70, 229, 0.08)',
  text: '#3730a3',
  border: 'rgba(79, 70, 229, 0.25)',
};

function clampChannel(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function rgbToHex(r: number, g: number, b: number): string {
  const hex = (n: number) => clampChannel(n).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function buildPaletteFromRgb(r: number, g: number, b: number): CampusAccentPalette {
  // Normalize brightness into a subtle WCAG-AA-safe UI button shade (white text contrast >= 4.5:1)
  let rr = r;
  let gg = g;
  let bb = b;
  const luma = (0.2126 * rr + 0.7152 * gg + 0.0722 * bb) / 255;
  if (luma > 0.42) {
    const scale = 0.36 / Math.max(0.05, luma);
    rr = clampChannel(rr * scale);
    gg = clampChannel(gg * scale);
    bb = clampChannel(bb * scale);
  } else if (luma < 0.1) {
    rr = clampChannel(rr + 42);
    gg = clampChannel(gg + 48);
    bb = clampChannel(bb + 64);
  }
  const hoverR = clampChannel(rr * 0.84);
  const hoverG = clampChannel(gg * 0.84);
  const hoverB = clampChannel(bb * 0.84);

  return {
    accent: rgbToHex(rr, gg, bb),
    hover: rgbToHex(hoverR, hoverG, hoverB),
    soft: `rgba(${rr}, ${gg}, ${bb}, 0.09)`,
    text: rgbToHex(hoverR, hoverG, hoverB),
    border: `rgba(${rr}, ${gg}, ${bb}, 0.26)`,
  };
}

function hexToPalette(hex: string): CampusAccentPalette | null {
  const m = hex.trim().replace('#', '').match(/^([0-9a-f]{6})$/i);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return buildPaletteFromRgb((n >> 16) & 255, (n >> 8) & 255, n & 255);
}

/**
 * Extracts a calm, subtle, WCAG-contrast-safe accent tint from the signed-in school logo.
 */
export async function extractLogoAccentPalette(
  logoSrc?: string,
  schoolName?: string,
  presetHex?: string
): Promise<CampusAccentPalette> {
  if (presetHex) {
    const preset = hexToPalette(presetHex);
    if (preset) return preset;
  }

  if (typeof window !== 'undefined' && logoSrc && !logoSrc.includes('edupulse-logo')) {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image load failed'));
        el.src = logoSrc;
      });
      const canvas = document.createElement('canvas');
      canvas.width = 36;
      canvas.height = 36;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, 36, 36);
        const { data } = ctx.getImageData(0, 0, 36, 36);
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 120) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
          if (lum > 0.88 || lum < 0.08 || sat < 0.16) continue;
          sumR += r;
          sumG += g;
          sumB += b;
          count += 1;
        }
        if (count >= 4) {
          return buildPaletteFromRgb(sumR / count, sumG / count, sumB / count);
        }
      }
    } catch {
      // External CORS image or unsupported canvas read — fall back to school crest palette
    }
  }

  if (schoolName && schoolName.trim()) {
    const pair = CREST_PALETTE[hashSchoolKey(schoolName.trim().toLowerCase()) % CREST_PALETTE.length];
    const palette = hexToPalette(pair[0]);
    if (palette) return palette;
  }

  return DEFAULT_NEUTRAL_PALETTE;
}

