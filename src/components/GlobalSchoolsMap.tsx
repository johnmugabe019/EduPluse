import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
  MapMouseEvent,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Building2,
  CheckCircle2,
  Compass,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  MapPin,
  MousePointerClick,
  Plus,
  Radar,
  Search,
  Send,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import { BrandLogo, getSchoolLogoUrl, resolveSchoolLogo } from '../lib/branding';
import { GlobalSchoolResult, School, SchoolOwnershipCategory } from '../types/academic';

export type MapOwnershipFilter =
  | 'all'
  | 'public_national'
  | 'private_international'
  | 'university'
  | 'partners';

export interface MapSearchAreaPayload {
  lat: number;
  lng: number;
  radius: number;
  bounds?: {
    south: number;
    west: number;
    north: number;
    east: number;
  };
}

interface GlobalSchoolsMapProps {
  schools: GlobalSchoolResult[];
  partnerSchools?: School[];
  selectedSchool: GlobalSchoolResult | null;
  areaCenter?: { lat: number; lng: number } | null;
  areaLabel?: string;
  activeTypeFilter?: MapOwnershipFilter;
  onChangeTypeFilter?: (filter: MapOwnershipFilter) => void;
  onSelectSchool: (school: GlobalSchoolResult) => void;
  onClearSelection?: () => void;
  onRequestPartnership: (school: GlobalSchoolResult) => void;
  onConnectPartner: (school: GlobalSchoolResult) => void;
  onAddToPartnership?: (school: GlobalSchoolResult) => void | Promise<void>;
  onCrawlSchool?: (school: GlobalSchoolResult) => void;
  onSearchArea: (coords: MapSearchAreaPayload) => void;
  isAdmin?: boolean;
  addingPartnerId?: string | null;
  searchingArea?: boolean;
}

const DEFAULT_CENTER = { lat: -1.9441, lng: 30.0619 };

function inferFrameworkFromCountryCode(countryCode?: string): string {
  const code = (countryCode || '').trim().toUpperCase();
  if (code === 'RW') return 'RWANDA_DPL';
  if (code === 'US') return 'FERPA / COPPA';
  if (code === 'CA') return 'PIPEDA';
  if (code === 'AU') return 'AUSTRALIA_APP';
  if (
    ['GB', 'UK', 'FR', 'DE', 'ES', 'IT', 'NL', 'BE', 'SE', 'NO', 'DK', 'FI', 'IE', 'PT', 'PL'].includes(
      code
    )
  ) {
    return 'GDPR_K';
  }
  return 'GLOBAL_STANDARD';
}

function inferOwnershipFromPoi(name: string, types?: string[], primaryType?: string | null): SchoolOwnershipCategory {
  const joined = [primaryType || '', ...(types || [])].join(' ').toLowerCase();
  if (joined.includes('university') || /university|college|polytechnic|institute of technology/i.test(name)) {
    return 'UNIVERSITY_HIGHER_ED';
  }
  if (/private|international|academy|montessori|prep|notre dame|hope haven|green hills/i.test(name)) {
    return 'PRIVATE_INDEPENDENT';
  }
  return 'PUBLIC_NATIONAL';
}

function extractDomainFromUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function pinColorsForSchool(school: GlobalSchoolResult): {
  background: string;
  glyphColor: string;
  borderColor: string;
  label: string;
} {
  if (school.source === 'EDUPULSE_PARTNER' || school.partnerSchool) {
    return {
      background: '#2563EB',
      glyphColor: '#FFFFFF',
      borderColor: '#1E40AF',
      label: 'EduPulse Partner',
    };
  }
  if (school.ownershipCategory === 'PRIVATE_INDEPENDENT') {
    return {
      background: '#7C3AED',
      glyphColor: '#FFFFFF',
      borderColor: '#5B21B6',
      label: 'Private / International',
    };
  }
  if (school.ownershipCategory === 'UNIVERSITY_HIGHER_ED') {
    return {
      background: '#D97706',
      glyphColor: '#FFFFFF',
      borderColor: '#B45309',
      label: 'University / College',
    };
  }
  return {
    background: '#059669',
    glyphColor: '#FFFFFF',
    borderColor: '#047857',
    label: 'Public / National School',
  };
}

const MapViewportController: React.FC<{
  selectedSchool: GlobalSchoolResult | null;
  firstMappedSchool: GlobalSchoolResult | null;
  areaCenter?: { lat: number; lng: number } | null;
  locateTarget?: { lat: number; lng: number; seq: number } | null;
}> = ({ selectedSchool, firstMappedSchool, areaCenter, locateTarget }) => {
  const map = useMap();
  const lastCenteredId = useRef<string>('');
  const lastAreaKey = useRef<string>('');
  const lastLocateSeq = useRef<number>(0);

  useEffect(() => {
    if (!map || !locateTarget || locateTarget.seq === lastLocateSeq.current) return;
    lastLocateSeq.current = locateTarget.seq;
    map.panTo({ lat: locateTarget.lat, lng: locateTarget.lng });
    if ((map.getZoom() || 0) < 13) {
      map.setZoom(13);
    }
  }, [map, locateTarget]);

  useEffect(() => {
    if (!map || !areaCenter) return;
    const key = `${areaCenter.lat.toFixed(4)},${areaCenter.lng.toFixed(4)}`;
    if (lastAreaKey.current === key) return;
    lastAreaKey.current = key;
    map.panTo(areaCenter);
    if ((map.getZoom() || 0) < 11) {
      map.setZoom(12);
    }
  }, [map, areaCenter]);

  useEffect(() => {
    if (!map) return;
    const target =
      selectedSchool &&
      typeof selectedSchool.latitude === 'number' &&
      typeof selectedSchool.longitude === 'number'
        ? selectedSchool
        : firstMappedSchool;
    if (!target || typeof target.latitude !== 'number' || typeof target.longitude !== 'number') {
      return;
    }
    if (
      lastCenteredId.current === target.externalId &&
      selectedSchool?.externalId !== target.externalId
    ) {
      return;
    }
    lastCenteredId.current = target.externalId;
    map.panTo({ lat: target.latitude, lng: target.longitude });
    if (selectedSchool?.externalId === target.externalId && (map.getZoom() || 0) < 12) {
      map.setZoom(13);
    }
  }, [map, selectedSchool, firstMappedSchool]);

  return null;
};

const MapBoundsWatcher: React.FC<{
  autoScan: boolean;
  onViewportSearch: (coords: MapSearchAreaPayload) => void;
  onBoundsChanged?: (bounds: { south: number; west: number; north: number; east: number }) => void;
}> = ({ autoScan, onViewportSearch, onBoundsChanged }) => {
  const map = useMap();
  const lastBoundsKeyRef = useRef<string>('');
  const debounceTimerRef = useRef<number | null>(null);
  const onSearchRef = useRef(onViewportSearch);
  const onBoundsRef = useRef(onBoundsChanged);

  useEffect(() => {
    onSearchRef.current = onViewportSearch;
    onBoundsRef.current = onBoundsChanged;
  }, [onViewportSearch, onBoundsChanged]);

  useEffect(() => {
    if (!map) return;
    const gMaps = (
      window as unknown as {
        google?: {
          maps?: {
            event?: {
              addListener: (inst: unknown, ev: string, cb: () => void) => unknown;
              removeListener: (listener: unknown) => void;
            };
          };
        };
      }
    ).google?.maps;
    if (!gMaps?.event) return;

    const listener = gMaps.event.addListener(map, 'idle', () => {
      const bounds = map.getBounds();
      const center = map.getCenter();
      if (!bounds || !center) return;

      const sw = bounds.getSouthWest();
      const ne = bounds.getNorthEast();
      const south = sw.lat();
      const west = sw.lng();
      const north = ne.lat();
      const east = ne.lng();
      const lat = center.lat();
      const lng = center.lng();

      onBoundsRef.current?.({ south, west, north, east });

      if (!autoScan) return;
      const zoom = map.getZoom() || 0;
      if (zoom < 8) return;

      const key = `${zoom}:${south.toFixed(2)},${west.toFixed(2)},${north.toFixed(2)},${east.toFixed(2)}`;
      if (lastBoundsKeyRef.current === key) return;

      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        lastBoundsKeyRef.current = key;
        const radius =
          zoom >= 14 ? 4500 : zoom >= 12 ? 12000 : zoom >= 10 ? 25000 : 42000;
        onSearchRef.current({
          lat,
          lng,
          radius,
          bounds: { south, west, north, east },
        });
      }, 650);
    });

    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
      gMaps.event?.removeListener(listener);
    };
  }, [map, autoScan]);

  return null;
};

interface PlacesInstanceHandle {
  id?: string;
  displayName?: string | null;
  formattedAddress?: string | null;
  addressComponents?: Array<{
    longText?: string | null;
    shortText?: string | null;
    types?: string[];
  }>;
  location?: { lat: () => number; lng: () => number } | null;
  websiteURI?: string | null;
  googleMapsURI?: string | null;
  types?: string[];
  primaryType?: string | null;
  rating?: number | null;
  userRatingCount?: number | null;
  fetchFields: (opts: { fields: string[] }) => Promise<unknown>;
}

interface PlacesLibraryHandle {
  Place: new (opts: { id: string }) => PlacesInstanceHandle;
}

const PlacesLibraryBridge: React.FC<{
  onReady: (placesLib: PlacesLibraryHandle | null) => void;
}> = ({ onReady }) => {
  const placesLib = useMapsLibrary('places') as unknown as PlacesLibraryHandle | null;
  useEffect(() => {
    onReady(placesLib);
  }, [placesLib, onReady]);
  return null;
};

export const GlobalSchoolsMap: React.FC<GlobalSchoolsMapProps> = ({
  schools,
  partnerSchools = [],
  selectedSchool,
  areaCenter,
  areaLabel,
  activeTypeFilter,
  onChangeTypeFilter,
  onSelectSchool,
  onClearSelection,
  onRequestPartnership,
  onConnectPartner,
  onAddToPartnership,
  onCrawlSchool,
  onSearchArea,
  isAdmin = false,
  addingPartnerId = null,
  searchingArea = false,
}) => {
  const envKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
  const [apiKey, setApiKey] = useState<string>(envKey);
  const [keyLoading, setKeyLoading] = useState(!envKey);
  const [cameraCenter, setCameraCenter] = useState<{ lat: number; lng: number }>(DEFAULT_CENTER);
  const [cameraZoom, setCameraZoom] = useState<number>(3);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerMode, setDrawerMode] = useState<'selected' | 'list'>('selected');
  const [tappedCoord, setTappedCoord] = useState<{ lat: number; lng: number } | null>(null);
  const [customPoiSchool, setCustomPoiSchool] = useState<GlobalSchoolResult | null>(null);
  const [poiLoading, setPoiLoading] = useState<boolean>(false);
  const [poiError, setPoiError] = useState<string | null>(null);
  const [autoScan, setAutoScan] = useState<boolean>(true);
  const [locateTarget, setLocateTarget] = useState<{ lat: number; lng: number; seq: number } | null>(
    null
  );
  const [locating, setLocating] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const latestBoundsRef = useRef<{ south: number; west: number; north: number; east: number } | undefined>(
    undefined
  );
  const placesLibRef = useRef<PlacesLibraryHandle | null>(null);

  useEffect(() => {
    if (envKey) {
      setApiKey(envKey);
      setKeyLoading(false);
      return;
    }
    let cancelled = false;
    fetch('/api/maps/config')
      .then((r) => r.json())
      .then((data: { apiKey?: string }) => {
        if (!cancelled) {
          setApiKey(data.apiKey || '');
          setKeyLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setKeyLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [envKey]);

  const matchPartnerSchool = useCallback(
    (item: GlobalSchoolResult): School | undefined => {
      if (item.partnerSchool) return item.partnerSchool;
      const dom = (item.domain || '').trim().toLowerCase();
      const nameLower = item.name.trim().toLowerCase();
      return partnerSchools.find(
        (p) =>
          p.status !== 'ARCHIVED' &&
          ((dom && (p.domain || '').toLowerCase() === dom) || p.name.trim().toLowerCase() === nameLower)
      );
    },
    [partnerSchools]
  );

  const mappedSchools = useMemo(
    () =>
      schools.filter(
        (s) =>
          typeof s.latitude === 'number' &&
          Number.isFinite(s.latitude) &&
          typeof s.longitude === 'number' &&
          Number.isFinite(s.longitude)
      ),
    [schools]
  );

  useEffect(() => {
    if (selectedSchool) {
      setDrawerOpen(true);
      setDrawerMode('selected');
      setPoiError(null);
      if (
        !mappedSchools.some((s) => s.externalId === selectedSchool.externalId) &&
        selectedSchool.externalId.startsWith('gpoi_')
      ) {
        setCustomPoiSchool(selectedSchool);
      }
    }
  }, [selectedSchool, mappedSchools]);

  const activePickedSchool = useMemo<GlobalSchoolResult | null>(() => {
    if (!drawerOpen || drawerMode === 'list') return null;
    const rawTarget =
      (selectedSchool &&
        (mappedSchools.find((s) => s.externalId === selectedSchool.externalId) || selectedSchool)) ||
      customPoiSchool;
    if (!rawTarget) return null;
    const livePartner = matchPartnerSchool(rawTarget);
    if (livePartner && !rawTarget.partnerSchool) {
      return { ...rawTarget, partnerSchool: livePartner };
    }
    return rawTarget;
  }, [drawerOpen, drawerMode, selectedSchool, mappedSchools, customPoiSchool, matchPartnerSchool]);

  const showTempPoiPin = Boolean(
    customPoiSchool &&
      typeof customPoiSchool.latitude === 'number' &&
      typeof customPoiSchool.longitude === 'number' &&
      !mappedSchools.some((s) => s.externalId === customPoiSchool.externalId)
  );

  const estimatedRadiusMeters = useMemo(() => {
    if (cameraZoom >= 14) return 4500;
    if (cameraZoom >= 12) return 12000;
    if (cameraZoom >= 10) return 25000;
    return 45000;
  }, [cameraZoom]);

  const handleLocateMe = () => {
    setGeoNotice(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoNotice('Browser geolocation unavailable — scanning visible map area instead.');
      onSearchArea({
        lat: cameraCenter.lat,
        lng: cameraCenter.lng,
        radius: estimatedRadiusMeters,
        bounds: latestBoundsRef.current,
      });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCameraCenter(next);
        setLocateTarget({ ...next, seq: Date.now() });
        setLocating(false);
        setGeoNotice('Centered near your current location — loading nearby schools.');
        onSearchArea({
          ...next,
          radius: 18000,
          bounds: {
            south: next.lat - 0.12,
            west: next.lng - 0.12,
            north: next.lat + 0.12,
            east: next.lng + 0.12,
          },
        });
      },
      () => {
        setLocating(false);
        setGeoNotice('Location permission denied or timed out — scanning visible map area.');
        onSearchArea({
          lat: cameraCenter.lat,
          lng: cameraCenter.lng,
          radius: estimatedRadiusMeters,
          bounds: latestBoundsRef.current,
        });
      },
      { timeout: 6000 }
    );
  };

  const handleCloseDrawer = () => {
    setDrawerOpen(false);
    setDrawerMode('selected');
    setTappedCoord(null);
    setCustomPoiSchool(null);
    setPoiError(null);
    onClearSelection?.();
  };

  const handleMapClick = async (ev: MapMouseEvent) => {
    const placeId = ev.detail?.placeId;
    if (!placeId) {
      const latLng = ev.detail?.latLng;
      if (!latLng) return;
      const lat = latLng.lat;
      const lng = latLng.lng;
      setTappedCoord({ lat, lng });
      setDrawerOpen(true);

      // Check if user tapped right beside an existing mapped school pin
      const nearest = mappedSchools
        .map((s) => ({
          school: s,
          distSq:
            Math.pow((s.latitude as number) - lat, 2) +
            Math.pow((s.longitude as number) - lng, 2),
        }))
        .sort((a, b) => a.distSq - b.distSq)[0];

      if (nearest && nearest.distSq < 0.0004) {
        setCustomPoiSchool(null);
        setDrawerMode('selected');
        onSelectSchool(nearest.school);
        return;
      }

      setDrawerMode('list');
      setGeoNotice('Scanning schools near tapped map spot — pick one from the drawer.');
      onSearchArea({
        lat,
        lng,
        radius: 8000,
        bounds: {
          south: lat - 0.06,
          west: lng - 0.06,
          north: lat + 0.06,
          east: lng + 0.06,
        },
      });
      return;
    }

    ev.stop();
    setPoiError(null);
    setTappedCoord(null);

    const existing = mappedSchools.find(
      (s) => s.placeId === placeId || s.externalId === placeId || s.externalId === `gpoi_${placeId}`
    );
    if (existing) {
      setCustomPoiSchool(null);
      setDrawerMode('selected');
      setDrawerOpen(true);
      onSelectSchool(existing);
      return;
    }

    const placesLib = placesLibRef.current;
    if (!placesLib?.Place) {
      setPoiError('Google Places inspector is still initializing — click the pin again in a moment.');
      return;
    }

    setPoiLoading(true);
    setDrawerOpen(true);
    try {
      const place = new placesLib.Place({ id: placeId });
      await place.fetchFields({
        fields: [
          'id',
          'displayName',
          'formattedAddress',
          'addressComponents',
          'location',
          'websiteURI',
          'googleMapsURI',
          'types',
          'primaryType',
          'rating',
          'userRatingCount',
        ],
      });

      const name = place.displayName || 'Selected Campus';
      const loc = place.location;
      const lat = typeof loc?.lat === 'function' ? loc.lat() : ev.detail.latLng?.lat;
      const lng = typeof loc?.lng === 'function' ? loc.lng() : ev.detail.latLng?.lng;

      let city = '';
      let country = '';
      let countryCode = '';
      for (const comp of place.addressComponents || []) {
        const compTypes = comp.types || [];
        if (!city && (compTypes.includes('locality') || compTypes.includes('administrative_area_level_2'))) {
          city = comp.longText || comp.shortText || '';
        }
        if (compTypes.includes('country')) {
          country = comp.longText || '';
          countryCode = comp.shortText || '';
        }
      }

      const homepageUrl = place.websiteURI || undefined;
      const domain = extractDomainFromUrl(homepageUrl);
      const ownershipCategory = inferOwnershipFromPoi(name, place.types, place.primaryType);
      const result: GlobalSchoolResult = {
        externalId: `gpoi_${place.id || placeId}`,
        placeId: place.id || placeId,
        name,
        city,
        country: country || 'Global',
        countryCode: countryCode || undefined,
        formattedAddress: place.formattedAddress || undefined,
        domain,
        homepageUrl,
        googleMapsUri: place.googleMapsURI || undefined,
        latitude: lat,
        longitude: lng,
        rating: typeof place.rating === 'number' ? place.rating : undefined,
        userRatingCount: typeof place.userRatingCount === 'number' ? place.userRatingCount : undefined,
        types: place.types || undefined,
        ownershipCategory,
        institutionType: place.primaryType || (ownershipCategory === 'UNIVERSITY_HIGHER_ED' ? 'university' : 'school'),
        source: 'GOOGLE_PLACES',
        recommendedPrivacyFramework: inferFrameworkFromCountryCode(countryCode),
      };

      const matchedPartner = matchPartnerSchool(result);
      const enriched = matchedPartner ? { ...result, partnerSchool: matchedPartner } : result;
      setCustomPoiSchool(enriched);
      onSelectSchool(enriched);
    } catch {
      setPoiError('Could not load details for that Google Maps label right now.');
    } finally {
      setPoiLoading(false);
    }
  };

  const isAddingThisSchool = Boolean(
    activePickedSchool && addingPartnerId && addingPartnerId === activePickedSchool.externalId
  );

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Interactive Google Maps Campus Picker &amp; Pin-to-Connect
            </h3>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Showing {mappedSchools.length} mapped schools{areaLabel ? ` near ${areaLabel}` : ''} · Click any colored school pin or click a Google Maps school label directly on the map to open the School Picker drawer.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (drawerOpen && drawerMode === 'list') {
                setDrawerOpen(false);
              } else {
                setDrawerMode('list');
                setDrawerOpen(true);
              }
            }}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              drawerOpen
                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            <MapPin className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            <span>School Picker ({mappedSchools.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setAutoScan((v) => !v)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              autoScan
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <Radar className="h-3.5 w-3.5" />
            <span>{autoScan ? 'Auto-Load Bounds: On' : 'Auto-Load Bounds: Off'}</span>
          </button>
          <button
            type="button"
            onClick={handleLocateMe}
            disabled={searchingArea || locating}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Compass className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            <span>{locating ? 'Locating...' : 'Locate Me'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setGeoNotice(null);
              onSearchArea({
                lat: cameraCenter.lat,
                lng: cameraCenter.lng,
                radius: estimatedRadiusMeters,
                bounds: latestBoundsRef.current,
              });
            }}
            disabled={searchingArea}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            <Search className="h-3.5 w-3.5" />
            <span>{searchingArea ? 'Scanning Bounds...' : 'Scan Visible Area'}</span>
          </button>
        </div>
      </div>

      {(geoNotice || poiError) && (
        <div
          className={`mb-2.5 rounded-xl border px-3 py-1.5 text-[11px] font-medium ${
            poiError
              ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200'
              : 'border-blue-200 bg-blue-50/70 text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200'
          }`}
        >
          {poiError || geoNotice}
        </div>
      )}

      {/* Interactive Pin Ownership Filters + Color Legend */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        {onChangeTypeFilter && activeTypeFilter && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All Area Schools' },
                { id: 'public_national', label: 'Public / National' },
                { id: 'private_international', label: 'Private / International' },
                { id: 'university', label: 'Universities' },
                { id: 'partners', label: 'EduPulse Partners' },
              ] as Array<{ id: MapOwnershipFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeTypeFilter(opt.id)}
                className={`whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  activeTypeFilter === opt.id
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-blue-600" /> Partner
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" /> Public
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-violet-600" /> Private / Intl
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-600" /> University
          </span>
        </div>
      </div>

      <div className="relative h-[480px] lg:h-[560px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-950">
        {/* Persistent Top-Left Interactive Guidance Bar */}
        <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-24px)] items-center gap-2 rounded-xl border border-slate-200/90 bg-white/92 px-3 py-1.5 text-[11px] font-medium text-slate-700 shadow-sm backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-200">
          <MousePointerClick className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
          <span className="truncate">
            Press any pin, Google Maps school label, or map spot to pick &amp; add/request partnership
          </span>
        </div>

        {keyLoading ? (
          <div className="flex h-full items-center justify-center text-xs text-slate-500 dark:text-slate-400">
            Loading Google Maps Platform interactive explorer...
          </div>
        ) : !apiKey ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <MapPin className="h-8 w-8 text-blue-600 dark:text-blue-400" />
            <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
              Google Maps Interactive Canvas Ready After Key Configuration
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
              Use the global school search bar to discover public, private, national schools and universities via OpenAlex &amp; OpenStreetMap, or attach your Google Maps API key to render live Places map pins.
            </p>
          </div>
        ) : (
          <APIProvider apiKey={apiKey} language="en" region="US">
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={DEFAULT_CENTER}
              defaultZoom={3}
              gestureHandling="greedy"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              onClick={(ev) => {
                void handleMapClick(ev);
              }}
              onCameraChanged={(ev) => {
                if (ev.detail?.center) {
                  setCameraCenter(ev.detail.center);
                }
                if (typeof ev.detail?.zoom === 'number') {
                  setCameraZoom(ev.detail.zoom);
                }
              }}
              className="h-full w-full"
            >
              <PlacesLibraryBridge
                onReady={(lib) => {
                  placesLibRef.current = lib;
                }}
              />

              <MapViewportController
                selectedSchool={activePickedSchool || selectedSchool}
                firstMappedSchool={mappedSchools[0] || null}
                areaCenter={areaCenter}
                locateTarget={locateTarget}
              />

              <MapBoundsWatcher
                autoScan={autoScan}
                onViewportSearch={onSearchArea}
                onBoundsChanged={(b) => {
                  latestBoundsRef.current = b;
                }}
              />

              {mappedSchools.map((school) => {
                const palette = pinColorsForSchool(school);
                const isSelected = activePickedSchool?.externalId === school.externalId;
                return (
                  <AdvancedMarker
                    key={school.externalId}
                    position={{
                      lat: school.latitude as number,
                      lng: school.longitude as number,
                    }}
                    title={school.name}
                    onClick={() => {
                      setCustomPoiSchool(null);
                      setPoiError(null);
                      setTappedCoord(null);
                      setDrawerMode('selected');
                      setDrawerOpen(true);
                      onSelectSchool(school);
                    }}
                  >
                    <Pin
                      background={palette.background}
                      glyphColor={palette.glyphColor}
                      borderColor={isSelected ? '#0F172A' : palette.borderColor}
                      scale={isSelected ? 1.3 : 1.0}
                    />
                  </AdvancedMarker>
                );
              })}

              {showTempPoiPin && customPoiSchool && (
                <AdvancedMarker
                  key={customPoiSchool.externalId}
                  position={{
                    lat: customPoiSchool.latitude as number,
                    lng: customPoiSchool.longitude as number,
                  }}
                  title={customPoiSchool.name}
                  onClick={() => {
                    setDrawerMode('selected');
                    setDrawerOpen(true);
                    onSelectSchool(customPoiSchool);
                  }}
                >
                  <Pin
                    background="#0EA5E9"
                    glyphColor="#FFFFFF"
                    borderColor="#0F172A"
                    scale={1.3}
                  />
                </AdvancedMarker>
              )}

              {tappedCoord && !activePickedSchool && (
                <AdvancedMarker
                  position={tappedCoord}
                  title="Scanned Map Point"
                >
                  <Pin
                    background="#0284C7"
                    glyphColor="#FFFFFF"
                    borderColor="#0F172A"
                    scale={1.15}
                  />
                </AdvancedMarker>
              )}
            </GoogleMap>
          </APIProvider>
        )}

        {/* Persistent Floating School Picker Drawer Overlaid on Map */}
        {drawerOpen && (poiLoading || activePickedSchool || drawerMode === 'list') && (
          <aside
            aria-label="Floating School Picker"
            className="absolute bottom-3 left-3 right-3 z-20 flex max-h-[82%] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white/95 shadow-2xl backdrop-blur-md sm:left-auto sm:top-3 sm:bottom-auto sm:max-h-[calc(100%-24px)] sm:w-84 lg:w-96 dark:border-slate-700 dark:bg-slate-900/95"
          >
            {poiLoading && !activePickedSchool ? (
              <div className="flex flex-col items-center justify-center gap-2.5 p-6 text-center">
                <Loader2 className="h-6 w-6 animate-spin text-blue-600 dark:text-blue-400" />
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Loading Google Maps school details...
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Fetching verified campus address, domain, and compliance defaults.
                </p>
              </div>
            ) : drawerMode === 'list' ? (
              <>
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 p-4 dark:border-slate-800">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                      Floating Map School Picker
                    </div>
                    <h4 className="mt-0.5 truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                      {tappedCoord ? 'Schools Near Tapped Point' : 'Pick a School on the Map'}
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={handleCloseDrawer}
                    aria-label="Close school picker drawer"
                    className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex-1 space-y-2 overflow-y-auto p-3.5 text-xs">
                  {searchingArea && (
                    <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2 text-[11px] font-medium text-blue-700 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-300">
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                      <span>Scanning nearby institutions around selected map area...</span>
                    </div>
                  )}

                  {mappedSchools.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      No mapped schools loaded in this viewport yet. Click a Google Maps school label on the map or click &ldquo;Scan Visible Area&rdquo;.
                    </div>
                  ) : (
                    [...mappedSchools]
                      .sort((a, b) => {
                        if (!tappedCoord) return 0;
                        const da =
                          Math.pow((a.latitude as number) - tappedCoord.lat, 2) +
                          Math.pow((a.longitude as number) - tappedCoord.lng, 2);
                        const db =
                          Math.pow((b.latitude as number) - tappedCoord.lat, 2) +
                          Math.pow((b.longitude as number) - tappedCoord.lng, 2);
                        return da - db;
                      })
                      .slice(0, 18)
                      .map((school) => {
                        const palette = pinColorsForSchool(school);
                        return (
                          <button
                            key={school.externalId}
                            type="button"
                            onClick={() => {
                              setCustomPoiSchool(null);
                              setDrawerMode('selected');
                              onSelectSchool(school);
                            }}
                            className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white p-2.5 text-left transition hover:border-blue-400 hover:bg-blue-50/50 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-blue-700 dark:hover:bg-blue-950/30"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-bold text-slate-900 dark:text-white">
                                {school.name}
                              </div>
                              <div className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
                                {[school.city, school.country].filter(Boolean).join(', ') || 'Campus'} ·{' '}
                                <span style={{ color: palette.background }} className="font-semibold">
                                  {palette.label}
                                </span>
                              </div>
                            </div>
                            <span className="shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-semibold text-blue-700 dark:bg-slate-800 dark:text-blue-300">
                              Select
                            </span>
                          </button>
                        );
                      })
                  )}
                </div>
              </>
            ) : activePickedSchool ? (
              <>
                {/* Drawer Header */}
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 p-4 dark:border-slate-800">
                  <div className="flex min-w-0 items-center gap-3">
                    <BrandLogo
                      src={
                        activePickedSchool.partnerSchool
                          ? resolveSchoolLogo({ school: activePickedSchool.partnerSchool }).src
                          : getSchoolLogoUrl(activePickedSchool.domain, activePickedSchool.name)
                      }
                      alt={activePickedSchool.name}
                      schoolName={activePickedSchool.name}
                      schoolCode={activePickedSchool.partnerSchool?.code}
                      className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide">
                        <span
                          className={
                            activePickedSchool.partnerSchool
                              ? 'text-blue-700 dark:text-blue-400'
                              : activePickedSchool.ownershipCategory === 'PRIVATE_INDEPENDENT'
                              ? 'text-violet-700 dark:text-violet-400'
                              : activePickedSchool.ownershipCategory === 'UNIVERSITY_HIGHER_ED'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }
                        >
                          {pinColorsForSchool(activePickedSchool).label}
                        </span>
                        {typeof activePickedSchool.rating === 'number' && (
                          <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 tabular-nums">
                            · <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                            {activePickedSchool.rating.toFixed(1)}
                            {activePickedSchool.userRatingCount
                              ? ` (${activePickedSchool.userRatingCount})`
                              : ''}
                          </span>
                        )}
                      </div>
                      <h4 className="mt-0.5 truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                        {activePickedSchool.name}
                      </h4>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {mappedSchools.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setDrawerMode('list')}
                        className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        List
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCloseDrawer}
                      aria-label="Close school picker drawer"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Drawer Body */}
                <div className="space-y-3 overflow-y-auto p-4 text-xs">
                  <div className="space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/90 p-3 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-300">
                    <div className="flex items-start gap-2">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span>
                        {activePickedSchool.formattedAddress ||
                          [activePickedSchool.city, activePickedSchool.country]
                            .filter(Boolean)
                            .join(', ') ||
                          'Global Campus'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-slate-500 dark:text-slate-400">Domain</span>
                      <span className="truncate font-mono font-semibold text-slate-900 dark:text-white">
                        {activePickedSchool.domain || 'Not listed'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Compliance</span>
                      <span className="font-semibold text-blue-700 dark:text-blue-400">
                        {activePickedSchool.recommendedPrivacyFramework || 'GLOBAL_STANDARD'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Source</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {activePickedSchool.partnerSchool
                          ? `EduPulse Partner (${activePickedSchool.partnerSchool.code})`
                          : activePickedSchool.source === 'GOOGLE_PLACES'
                          ? 'Google Maps Places'
                          : activePickedSchool.source.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </div>

                  {activePickedSchool.partnerSchool && (
                    <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-[11px] font-semibold text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>Verified EduPulse Partner School — Ready to Connect</span>
                    </div>
                  )}

                  {/* Picker Actions */}
                  <div className="space-y-2">
                    {activePickedSchool.partnerSchool ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onConnectPartner(activePickedSchool)}
                          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
                        >
                          <ShieldCheck className="h-4 w-4" />
                          <span>Pick &amp; Connect Campus</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestPartnership(activePickedSchool)}
                          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>Ask for Partnership / Outreach</span>
                        </button>
                      </>
                    ) : (
                      <>
                        {isAdmin && onAddToPartnership && (
                          <button
                            type="button"
                            disabled={isAddingThisSchool}
                            onClick={() => void onAddToPartnership(activePickedSchool)}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-60"
                          >
                            {isAddingThisSchool ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Plus className="h-4 w-4" />
                            )}
                            <span>
                              {isAddingThisSchool ? 'Adding Partnership...' : 'Add Partnership'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onRequestPartnership(activePickedSchool)}
                          className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition ${
                            isAdmin && onAddToPartnership
                              ? 'border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800'
                              : 'bg-blue-600 text-white shadow-xs hover:bg-blue-700'
                          }`}
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>Ask for Partnership</span>
                        </button>
                      </>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      {(activePickedSchool.homepageUrl || activePickedSchool.domain) && onCrawlSchool && (
                        <button
                          type="button"
                          onClick={() => onCrawlSchool(activePickedSchool)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-300"
                        >
                          <Globe className="h-3.5 w-3.5" />
                          <span>Crawl Portal</span>
                        </button>
                      )}
                      {activePickedSchool.googleMapsUri && (
                        <a
                          href={activePickedSchool.googleMapsUri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 ${
                            !(activePickedSchool.homepageUrl || activePickedSchool.domain) || !onCrawlSchool
                              ? 'col-span-2'
                              : ''
                          }`}
                        >
                          <Building2 className="h-3.5 w-3.5" />
                          <span>Google Maps</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {activePickedSchool.homepageUrl && !activePickedSchool.googleMapsUri && (
                        <a
                          href={activePickedSchool.homepageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          <span>Website</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              </>
            ) : null}
          </aside>
        )}
      </div>
    </div>
  );
};

