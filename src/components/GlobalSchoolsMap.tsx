import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  Compass,
  ExternalLink,
  Globe,
  Link2,
  MapPin,
  Search,
  Star,
} from 'lucide-react';
import { BrandLogo, getSchoolLogoUrl, resolveSchoolLogo } from '../lib/branding';
import { GlobalSchoolResult } from '../types/academic';

interface GlobalSchoolsMapProps {
  schools: GlobalSchoolResult[];
  selectedSchool: GlobalSchoolResult | null;
  areaCenter?: { lat: number; lng: number } | null;
  areaLabel?: string;
  onSelectSchool: (school: GlobalSchoolResult) => void;
  onRequestPartnership: (school: GlobalSchoolResult) => void;
  onConnectPartner: (school: GlobalSchoolResult) => void;
  onCrawlSchool?: (school: GlobalSchoolResult) => void;
  onSearchArea: (coords: { lat: number; lng: number; radius: number }) => void;
  searchingArea?: boolean;
}

const DEFAULT_CENTER = { lat: -1.9441, lng: 30.0619 };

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
}> = ({ selectedSchool, firstMappedSchool, areaCenter }) => {
  const map = useMap();
  const lastCenteredId = useRef<string>('');
  const lastAreaKey = useRef<string>('');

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
    const target = selectedSchool && typeof selectedSchool.latitude === 'number' && typeof selectedSchool.longitude === 'number'
      ? selectedSchool
      : firstMappedSchool;
    if (!target || typeof target.latitude !== 'number' || typeof target.longitude !== 'number') return;
    if (lastCenteredId.current === target.externalId && selectedSchool?.externalId !== target.externalId) return;
    lastCenteredId.current = target.externalId;
    map.panTo({ lat: target.latitude, lng: target.longitude });
    if (selectedSchool?.externalId === target.externalId && (map.getZoom() || 0) < 12) {
      map.setZoom(13);
    }
  }, [map, selectedSchool, firstMappedSchool]);

  return null;
};

export const GlobalSchoolsMap: React.FC<GlobalSchoolsMapProps> = ({
  schools,
  selectedSchool,
  areaCenter,
  areaLabel,
  onSelectSchool,
  onRequestPartnership,
  onConnectPartner,
  onCrawlSchool,
  onSearchArea,
  searchingArea = false,
}) => {
  const envKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
  const [apiKey, setApiKey] = useState<string>(envKey);
  const [keyLoading, setKeyLoading] = useState(!envKey);
  const [cameraCenter, setCameraCenter] = useState<{ lat: number; lng: number }>(DEFAULT_CENTER);
  const [cameraZoom, setCameraZoom] = useState<number>(3);
  const [openInfoId, setOpenInfoId] = useState<string | null>(null);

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

  const mappedSchools = useMemo(
    () =>
      schools.filter(
        (s) => typeof s.latitude === 'number' && Number.isFinite(s.latitude) && typeof s.longitude === 'number' && Number.isFinite(s.longitude)
      ),
    [schools]
  );

  useEffect(() => {
    if (selectedSchool && typeof selectedSchool.latitude === 'number' && typeof selectedSchool.longitude === 'number') {
      setOpenInfoId(selectedSchool.externalId);
    }
  }, [selectedSchool]);

  const activeInfoSchool = useMemo(
    () => mappedSchools.find((s) => s.externalId === openInfoId) || null,
    [mappedSchools, openInfoId]
  );

  const estimatedRadiusMeters = useMemo(() => {
    if (cameraZoom >= 14) return 4500;
    if (cameraZoom >= 12) return 12000;
    if (cameraZoom >= 10) return 25000;
    return 45000;
  }, [cameraZoom]);

  const handleLocateMe = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onSearchArea({ lat: cameraCenter.lat, lng: cameraCenter.lng, radius: estimatedRadiusMeters });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCameraCenter(next);
        onSearchArea({ ...next, radius: 18000 });
      },
      () => {
        onSearchArea({ lat: cameraCenter.lat, lng: cameraCenter.lng, radius: estimatedRadiusMeters });
      },
      { timeout: 6000 }
    );
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Interactive Worldwide School Map (Public, Private, National &amp; Universities)
            </h3>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Showing {mappedSchools.length} geocoded schools{areaLabel ? ` near ${areaLabel}` : ' on map'} · Google Places + OpenStreetMap + Curated Directory · Pan anywhere and click Search This Area.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleLocateMe}
            disabled={searchingArea}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Compass className="h-3.5 w-3.5" />
            <span>Near My Location</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onSearchArea({
                lat: cameraCenter.lat,
                lng: cameraCenter.lng,
                radius: estimatedRadiusMeters,
              })
            }
            disabled={searchingArea}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            <Search className="h-3.5 w-3.5" />
            <span>{searchingArea ? 'Scanning Area...' : 'Search This Area'}</span>
          </button>
        </div>
      </div>

      {/* Color-coded Pin Legend */}
      <div className="mb-3 flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> EduPulse Partner
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" /> Public / National School
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-violet-600" /> Private / International
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-600" /> University / College
        </span>
      </div>

      <div className="relative h-[440px] lg:h-[520px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-950">
        {keyLoading ? (
          <div className="flex h-full items-center justify-center text-xs text-slate-500 dark:text-slate-400">
            Loading Google Maps Platform interactive globe...
          </div>
        ) : !apiKey ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <MapPin className="h-8 w-8 text-blue-600 dark:text-blue-400" />
            <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
              Google Maps Interactive Canvas Ready After Key Configuration
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
              Use the global school search bar to discover public, private, national schools and universities via OpenAlex &amp; HipoLabs, or attach your Google Maps API key to render live Places map pins.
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
              <MapViewportController
                selectedSchool={selectedSchool}
                firstMappedSchool={mappedSchools[0] || null}
                areaCenter={areaCenter}
              />

              {mappedSchools.map((school) => {
                const palette = pinColorsForSchool(school);
                return (
                  <AdvancedMarker
                    key={school.externalId}
                    position={{
                      lat: school.latitude as number,
                      lng: school.longitude as number,
                    }}
                    title={school.name}
                    onClick={() => {
                      setOpenInfoId(school.externalId);
                      onSelectSchool(school);
                    }}
                  >
                    <Pin
                      background={palette.background}
                      glyphColor={palette.glyphColor}
                      borderColor={palette.borderColor}
                      scale={selectedSchool?.externalId === school.externalId ? 1.2 : 1.0}
                    />
                  </AdvancedMarker>
                );
              })}

              {activeInfoSchool &&
                typeof activeInfoSchool.latitude === 'number' &&
                typeof activeInfoSchool.longitude === 'number' && (
                  <InfoWindow
                    position={{
                      lat: activeInfoSchool.latitude,
                      lng: activeInfoSchool.longitude,
                    }}
                    onCloseClick={() => setOpenInfoId(null)}
                  >
                    <div className="max-w-xs p-1 text-slate-900">
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                          {pinColorsForSchool(activeInfoSchool).label}
                        </span>
                        {typeof activeInfoSchool.rating === 'number' && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-amber-600 tabular-nums">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                            {activeInfoSchool.rating.toFixed(1)}
                            {activeInfoSchool.userRatingCount
                              ? ` (${activeInfoSchool.userRatingCount})`
                              : ''}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <BrandLogo
                          src={
                            activeInfoSchool.partnerSchool
                              ? resolveSchoolLogo({ school: activeInfoSchool.partnerSchool }).src
                              : getSchoolLogoUrl(activeInfoSchool.domain, activeInfoSchool.name)
                          }
                          alt={activeInfoSchool.name}
                          schoolName={activeInfoSchool.name}
                          schoolCode={activeInfoSchool.partnerSchool?.code}
                          className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 bg-white p-0.5 object-contain"
                        />
                        <h4 className="text-sm font-bold leading-snug text-slate-900">
                          {activeInfoSchool.name}
                        </h4>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600">
                        {activeInfoSchool.formattedAddress ||
                          [activeInfoSchool.city, activeInfoSchool.country]
                            .filter(Boolean)
                            .join(', ')}
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {activeInfoSchool.partnerSchool ? (
                          <button
                            type="button"
                            onClick={() => onConnectPartner(activeInfoSchool)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                          >
                            <Link2 className="h-3 w-3" />
                            <span>Connect Campus</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onRequestPartnership(activeInfoSchool)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                          >
                            <Link2 className="h-3 w-3" />
                            <span>Request Partnership</span>
                          </button>
                        )}
                        {(activeInfoSchool.homepageUrl || activeInfoSchool.domain) && onCrawlSchool && (
                          <button
                            type="button"
                            onClick={() => onCrawlSchool(activeInfoSchool)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                          >
                            <Globe className="h-3 w-3" />
                            <span>Crawl Portal</span>
                          </button>
                        )}
                        {activeInfoSchool.googleMapsUri && (
                          <a
                            href={activeInfoSchool.googleMapsUri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <span>Maps</span>
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  </InfoWindow>
                )}
            </GoogleMap>
          </APIProvider>
        )}
      </div>
    </div>
  );
};
