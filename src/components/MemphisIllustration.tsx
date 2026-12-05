import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';

export type MemphisScene =
  | 'campus'
  | 'classes_roster'
  | 'study'
  | 'home_hub'
  | 'timetable'
  | 'todos'
  | 'wellbeing'
  | 'makers'
  | 'teaching'
  | 'global_schools'
  | 'arcade'
  | 'arcade_legacy'
  | 'trust'
  | 'audit_governance'
  | 'library'
  | 'assessment'
  | 'gradebook_studio'
  | 'calendar'
  | 'comms'
  | 'class_chat'
  | 'actions'
  | 'academics'
  | 'reports'
  | 'governance'
  | 'welcome'
  | 'drive_hero'
  | 'drive_empty'
  | 'drive_network'
  | 'drive_copilot'
  | 'drive_welcome'
  | 'attendance';

const SCENE_ASSETS: Record<
  MemphisScene,
  {
    src: string;
    alt: string;
    caption: string;
  }
> = {
  campus: {
    src: '/src/assets/images/alegria_student_learning_1796477272172.jpg',
    alt: 'Students collaborating with laptops and books in crisp Alegria Corporate Memphis flat art',
    caption: 'Inter-school student learning & collaboration',
  },
  classes_roster: {
    src: '/src/assets/images/memphis_campus_collab_1795608060170.jpg',
    alt: 'Teachers and students organizing classroom cohorts in Corporate Memphis flat art',
    caption: 'Domain-scoped classes, rosters & invite codes',
  },
  study: {
    src: '/src/assets/images/memphis_academic_study_1795608061249.jpg',
    alt: 'Learners reviewing assignments and study dashboards in Corporate Memphis flat art',
    caption: 'Assignments, coursework & guided study',
  },
  home_hub: {
    src: '/src/assets/images/alegria_home_hub_dashboard_1796479754614.jpg',
    alt: 'Student organizing personal timetable, report chart, and to-do goals in Alegria flat art',
    caption: 'Personal Home Hub, progress charts & daily goals',
  },
  timetable: {
    src: '/src/assets/images/campus_welcome_banner_1796298355725.jpg',
    alt: 'Students and faculty coordinating weekly campus timetables in Corporate Memphis flat art',
    caption: 'Weekly class timetable and room synchronization',
  },
  todos: {
    src: '/src/assets/images/portal_student_flat_1796323341585.jpg',
    alt: 'Student managing personal study checklist and notebooks in flat Corporate Memphis art',
    caption: 'Personal student task tracker and study goals',
  },
  wellbeing: {
    src: '/src/assets/images/memphis_student_wellbeing_1795608062982.jpg',
    alt: 'Student practicing calm mindfulness and botanical balance in Corporate Memphis flat art',
    caption: 'Student wellbeing and mindful study balance',
  },
  makers: {
    src: '/src/assets/images/memphis_innovation_makers_1795608062027.jpg',
    alt: 'Campus innovators building STEM ideas together in Corporate Memphis flat art',
    caption: 'Student innovation makers & robotics lab',
  },
  teaching: {
    src: '/src/assets/images/alegria_ai_study_copilot_1796477274502.jpg',
    alt: 'Educator and learners collaborating with EduPulse AI Studio in Alegria flat art',
    caption: 'EduPulse AI Studio & Socratic instruction',
  },
  attendance: {
    src: '/src/assets/images/alegria_smartattend_qr_1796479752328.jpg',
    alt: 'Students scanning classroom QR attendance codes with teacher checklist in Alegria flat art',
    caption: 'SmartAttend QR check-in & live class roster',
  },
  global_schools: {
    src: '/src/assets/images/memphis_global_schools_1795702772118.jpg',
    alt: 'School leaders connecting global partner campuses in Corporate Memphis flat art',
    caption: 'Worldwide inter-school network and shared policy',
  },
  arcade: {
    src: '/src/assets/images/alegria_studyflow_arcade_1796479753356.jpg',
    alt: 'Students solving interactive StudyFlow puzzles and STEM arcade challenges in Alegria flat art',
    caption: 'StudyFlow Planner & interactive challenge hub',
  },
  arcade_legacy: {
    src: '/src/assets/images/memphis_stem_arcade_1795702773696.jpg',
    alt: 'Students competing on math equations and STEM arcade tablets in Corporate Memphis flat art',
    caption: 'Interactive STEM Learning Arcade',
  },
  trust: {
    src: '/src/assets/images/alegria_trust_compliance_1796479754811.jpg',
    alt: 'Administrators inspecting security shield and institutional domain keys in Alegria flat art',
    caption: 'Trust Center institutional security & compliance',
  },
  audit_governance: {
    src: '/src/assets/images/memphis_trust_center_1795702773065.jpg',
    alt: 'Administrators auditing institutional logs and attendance thresholds in Corporate Memphis flat art',
    caption: 'Governance audit trail & threshold oversight',
  },
  library: {
    src: '/src/assets/images/memphis_digital_library_1795702774110.jpg',
    alt: 'Students exploring digital textbooks and chemistry glassware in Corporate Memphis flat art',
    caption: 'Digital library and science labs',
  },
  assessment: {
    src: '/src/assets/images/alegria_teacher_assessments_1796477273333.jpg',
    alt: 'Educators evaluating class performance metrics and rubrics in Alegria flat art',
    caption: 'Assessment Studio and rubric mastery',
  },
  gradebook_studio: {
    src: '/src/assets/images/alegria_gradebooks_studio_1796479752794.jpg',
    alt: 'Educators and students reviewing named gradebook columns and percentage bars in Alegria flat art',
    caption: 'Named gradebooks, work columns & transcripts',
  },
  calendar: {
    src: '/src/assets/images/memphis_campus_calendar_1795704151380.jpg',
    alt: 'Campus members arranging monthly academic calendar blocks in Corporate Memphis flat art',
    caption: 'Multi-layer campus calendar and events',
  },
  comms: {
    src: '/src/assets/images/memphis_comms_dispatch_1795704152460.jpg',
    alt: 'School coordinators dispatching verified campus notices in Corporate Memphis flat art',
    caption: 'Notice Bot & SchoolConnect dispatches',
  },
  class_chat: {
    src: '/src/assets/images/memphis_ai_teaching_1795608062091.jpg',
    alt: 'Educator and students discussing coursework ideas together in Corporate Memphis flat art',
    caption: 'Real-time Class Chat & faculty discussions',
  },
  actions: {
    src: '/src/assets/images/memphis_admin_governance_1795704153514.jpg',
    alt: 'School coordinators orchestrating chained workflows across campuses in Corporate Memphis flat art',
    caption: 'Multi-Function Action Engine & chained workflows',
  },
  academics: {
    src: '/src/assets/images/portal_teacher_flat_1796323340043.jpg',
    alt: 'Academic leadership organizing curriculum terms and subjects in Corporate Memphis flat art',
    caption: 'Academic years, terms & subject setup',
  },
  reports: {
    src: '/src/assets/images/portal_admin_flat_1796323343410.jpg',
    alt: 'Administrators reviewing institutional analytics and operations metrics in flat art',
    caption: 'School-wide analytics & executive brief',
  },
  governance: {
    src: '/src/assets/images/alegria_admin_governance_1796477272902.jpg',
    alt: 'Administrators coordinating inter-school governance oversight in Alegria flat art',
    caption: 'Inter-school governance and policy oversight',
  },
  welcome: {
    src: '/src/assets/images/alegria_wellbeing_makers_1796477275026.jpg',
    alt: 'Educator and students welcoming campus members in Alegria Corporate Memphis flat art',
    caption: 'Welcome to EduPulse Inter-School Network',
  },
  drive_hero: {
    src: '/src/assets/images/alegria_hope_drive_1796477274867.jpg',
    alt: 'Educators and learners organizing cloud study folios in Hope Drive Alegria flat art',
    caption: 'Hope Drive collaborative workspace',
  },
  drive_empty: {
    src: '/src/assets/images/hope_drive_empty_1796400608801.jpg',
    alt: 'Organized folders and study documents in Hope Drive Corporate Memphis flat art',
    caption: 'Ready for study documents and shared folders',
  },
  drive_network: {
    src: '/src/assets/images/hope_drive_network_1796400611361.jpg',
    alt: 'Connected campus resource network in Hope Drive Corporate Memphis flat art',
    caption: 'Connected school notes and departmental networks',
  },
  drive_copilot: {
    src: '/src/assets/images/alegria_hope_drive_copilot_1796479753040.jpg',
    alt: 'Student inspecting documents with interactive AI companion in Alegria flat art',
    caption: 'Hope AI interactive reader companion',
  },
  drive_welcome: {
    src: '/src/assets/images/hope_drive_studio_1796400612323.jpg',
    alt: 'Multi-format slides, sheets, and documents in Hope Drive Corporate Memphis flat art',
    caption: 'Hope Drive built-in multi-format document studio',
  },
};

export interface DomainCharacterBrand {
  schoolName?: string;
  domain?: string;
  code?: string;
  accentColor?: string;
  isCustomDomain?: boolean;
}

export type CorporateMemphisPose =
  | 'welcome'
  | 'login'
  | 'campus_gate'
  | 'drive'
  | 'drive_pdf'
  | 'drive_slide'
  | 'drive_sheet'
  | 'drive_doc'
  | 'drive_code'
  | 'drive_form'
  | 'drive_media'
  | 'drive_network'
  | 'notes'
  | 'graders'
  | 'global_map'
  | 'ai_tutor';

const DOMAIN_CHARACTER_PALETTES = [
  { primary: '#2563EB', secondary: '#0EA5E9', soft: '#DBEAFE', warm: '#F59E0B' },
  { primary: '#0F766E', secondary: '#10B981', soft: '#CCFBF1', warm: '#F59E0B' },
  { primary: '#4338CA', secondary: '#6366F1', soft: '#E0E7FF', warm: '#F97316' },
  { primary: '#0369A1', secondary: '#06B6D4', soft: '#E0F2FE', warm: '#EAB308' },
  { primary: '#6D28D9', secondary: '#A855F7', soft: '#F3E8FF', warm: '#EC4899' },
  { primary: '#B45309', secondary: '#F59E0B', soft: '#FEF3C7', warm: '#0D9488' },
  { primary: '#BE123C', secondary: '#F43F5E', soft: '#FFE4E6', warm: '#2563EB' },
];

function hashBrandSeed(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function resolveCharacterPalette(brand?: DomainCharacterBrand) {
  const customHex = (brand?.accentColor || '').trim();
  const key = (brand?.domain || brand?.schoolName || 'edupulse').toLowerCase();
  const base = DOMAIN_CHARACTER_PALETTES[hashBrandSeed(key) % DOMAIN_CHARACTER_PALETTES.length];
  if (brand?.isCustomDomain && /^#[0-9a-f]{6}$/i.test(customHex)) {
    return {
      primary: customHex,
      secondary: base.secondary,
      soft: `${customHex}1f`,
      warm: base.warm,
    };
  }
  if (brand?.isCustomDomain) return base;
  return DOMAIN_CHARACTER_PALETTES[0];
}

function deriveCrestMonogram(brand?: DomainCharacterBrand): string {
  const cleanCode = (brand?.code || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 3);
  if (cleanCode) return cleanCode;
  const cleanName = (brand?.schoolName || '').trim();
  if (cleanName && !cleanName.toLowerCase().includes('edupulse')) {
    const words = cleanName.split(/\s+/).filter(Boolean);
    const letters = words.map((w) => w[0]).join('').toUpperCase().slice(0, 3);
    if (letters) return letters;
  }
  const cleanDom = (brand?.domain || '').split('.')[0] || '';
  return cleanDom.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 3) || 'EDU';
}

export const CampusEditorialArtwork: React.FC<{
  variant: 'signin' | 'welcome';
  role?: 'STUDENT' | 'TEACHER' | 'ADMINISTRATOR';
  domainBrand?: DomainCharacterBrand;
  className?: string;
  alt?: string;
}> = ({ variant, role, domainBrand, className = '', alt }) => {
  const [failed, setFailed] = useState(false);
  const pal = resolveCharacterPalette(domainBrand);
  const isCustom = Boolean(domainBrand?.isCustomDomain);
  const crestCode = deriveCrestMonogram(domainBrand);

  const src =
    variant === 'signin'
      ? '/src/assets/images/campus_signin_flat_1796323342939.jpg'
      : role === 'ADMINISTRATOR'
      ? '/src/assets/images/portal_admin_flat_1796323343410.jpg'
      : role === 'TEACHER'
      ? '/src/assets/images/portal_teacher_flat_1796323340043.jpg'
      : '/src/assets/images/portal_student_flat_1796323341585.jpg';

  const defaultAlt =
    variant === 'signin'
      ? 'Students and faculty signing into verified EduPulse campus network in Corporate Memphis flat art'
      : role === 'ADMINISTRATOR'
      ? 'School administrators reviewing campus governance insights in Corporate Memphis flat art'
      : role === 'TEACHER'
      ? 'Teachers guiding students with curriculum tools in Corporate Memphis flat art'
      : 'Students organizing digital study goals in Corporate Memphis flat art';

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50 shadow-xs dark:border-slate-700/80 dark:bg-slate-900 ${className}`}
    >
      {!failed ? (
        <img
          src={src}
          alt={alt || defaultAlt}
          referrerPolicy="no-referrer"
          loading="eager"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div
          className="flex h-full w-full flex-col items-center justify-center p-4 text-center"
          style={{ backgroundColor: pal.soft }}
        >
          <Sparkles className="h-5 w-5" style={{ color: pal.primary }} />
          <p className="mt-1.5 font-display text-xs font-bold text-slate-900">
            {isCustom ? domainBrand?.schoolName || 'Verified Campus' : 'EduPulse Inter-School Commons'}
          </p>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-11 bg-gradient-to-t from-slate-950/60 via-slate-950/20 to-transparent" />
      <div className="pointer-events-none absolute inset-x-2.5 bottom-1.5 flex items-center justify-between gap-2 text-[10px] font-semibold text-white">
        <span className="truncate drop-shadow-xs">
          {isCustom
            ? domainBrand?.schoolName || 'Verified Campus'
            : role === 'ADMINISTRATOR'
            ? 'Governance Studio'
            : role === 'TEACHER'
            ? 'Educator Studio'
            : 'EduPulse Commons'}
        </span>
        {isCustom && (
          <span
            className="shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wide text-white shadow-xs"
            style={{ backgroundColor: pal.primary }}
          >
            {crestCode}
          </span>
        )}
      </div>
    </div>
  );
};

const POSE_ASSET_MAP: Record<CorporateMemphisPose, { src: string; label: string }> = {
  welcome: {
    src: '/src/assets/images/alegria_wellbeing_makers_1796477275026.jpg',
    label: 'EduPulse Welcome Commons',
  },
  login: {
    src: '/src/assets/images/campus_signin_flat_1796323342939.jpg',
    label: 'Verified Campus Access',
  },
  campus_gate: {
    src: '/src/assets/images/memphis_onboarding_welcome_1795704153320.jpg',
    label: 'Inter-School Campus Gate',
  },
  drive: {
    src: '/src/assets/images/alegria_hope_drive_1796477274867.jpg',
    label: 'Hope Drive Studio',
  },
  drive_pdf: {
    src: '/src/assets/images/memphis_digital_library_1795702774110.jpg',
    label: 'PDF Study Reader',
  },
  drive_slide: {
    src: '/src/assets/images/hope_drive_studio_1796400612323.jpg',
    label: 'Interactive Slide Deck',
  },
  drive_sheet: {
    src: '/src/assets/images/alegria_gradebooks_studio_1796479752794.jpg',
    label: 'Workbook Grid Studio',
  },
  drive_doc: {
    src: '/src/assets/images/memphis_academic_study_1795608061249.jpg',
    label: 'Document Reader',
  },
  drive_code: {
    src: '/src/assets/images/memphis_innovation_makers_1795608062027.jpg',
    label: 'HTML & Code Sandbox',
  },
  drive_form: {
    src: '/src/assets/images/memphis_assessment_studio_1795704151161.jpg',
    label: 'Interactive Form Studio',
  },
  drive_media: {
    src: '/src/assets/images/hope_drive_hero_1796400609759.jpg',
    label: 'Media Study Canvas',
  },
  drive_network: {
    src: '/src/assets/images/hope_drive_network_1796400611361.jpg',
    label: 'Departmental Note Network',
  },
  notes: {
    src: '/src/assets/images/alegria_hope_drive_copilot_1796479753040.jpg',
    label: 'Private Notes Pad',
  },
  graders: {
    src: '/src/assets/images/alegria_gradebooks_studio_1796479752794.jpg',
    label: 'Gradebooks & Assessments',
  },
  global_map: {
    src: '/src/assets/images/global_network_flat_1796323343881.jpg',
    label: 'Global Partner Directory',
  },
  ai_tutor: {
    src: '/src/assets/images/alegria_ai_study_copilot_1796477274502.jpg',
    label: 'EduPulse AI Copilot',
  },
};

export const FlatCampusArtScene: React.FC<{
  pose?: CorporateMemphisPose;
  domainBrand?: DomainCharacterBrand;
  className?: string;
  ariaLabel?: string;
}> = ({ pose = 'welcome', domainBrand, className = '', ariaLabel }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const pal = resolveCharacterPalette(domainBrand);
  const isCustom = Boolean(domainBrand?.isCustomDomain);
  const crestCode = deriveCrestMonogram(domainBrand);
  const cleanDomainLabel = (domainBrand?.domain || '').replace(/^https?:\/\//, '').slice(0, 26);
  const mapped = POSE_ASSET_MAP[pose] || POSE_ASSET_MAP.welcome;

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50 shadow-xs dark:border-slate-700/80 dark:bg-slate-900 ${className}`}
      role="img"
      aria-label={
        ariaLabel ||
        `${mapped.label} Alegria Corporate Memphis flat art${
          isCustom && domainBrand?.schoolName ? ` for ${domainBrand.schoolName}` : ''
        }`
      }
    >
      {!imgFailed ? (
        <img
          src={mapped.src}
          alt={ariaLabel || `${mapped.label} Alegria Corporate Memphis flat art`}
          referrerPolicy="no-referrer"
          loading="eager"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div
          className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-4 text-center"
          style={{ backgroundColor: pal.soft }}
        >
          <Sparkles className="h-5 w-5" style={{ color: pal.primary }} />
          <div className="font-display text-xs font-bold text-slate-900">
            {isCustom ? domainBrand?.schoolName || mapped.label : mapped.label}
          </div>
          {cleanDomainLabel && (
            <div className="font-mono text-[10px] font-medium text-slate-600">@{cleanDomainLabel}</div>
          )}
        </div>
      )}

      {isCustom && (
        <div className="pointer-events-none absolute right-2 top-2 flex items-center gap-1.5 rounded-lg border border-white/60 bg-white/90 px-2 py-0.5 text-[9px] font-bold text-slate-900 shadow-xs backdrop-blur-xs">
          <span
            className="rounded px-1 py-0.5 font-mono text-[8px] font-extrabold text-white"
            style={{ backgroundColor: pal.primary }}
          >
            {crestCode}
          </span>
          <span className="max-w-[110px] truncate">{domainBrand?.schoolName || cleanDomainLabel}</span>
        </div>
      )}
    </div>
  );
};

export const CorporateMemphisCharacterScene = FlatCampusArtScene;

export const HopeDriveSmartFigure: React.FC<{
  mode?: 'hero' | 'copilot' | 'empty' | 'network' | 'welcome';
  studioKind?: string;
  domainBrand?: DomainCharacterBrand;
  className?: string;
}> = ({ mode = 'hero', studioKind, domainBrand, className = '' }) => {
  const [imgFailed, setImgFailed] = useState(false);

  const sceneKey: MemphisScene =
    mode === 'copilot'
      ? 'drive_copilot'
      : mode === 'empty'
      ? 'drive_empty'
      : mode === 'network'
      ? 'drive_network'
      : mode === 'welcome'
      ? 'drive_welcome'
      : 'drive_hero';

  const asset = SCENE_ASSETS[sceneKey];

  const badgeText =
    studioKind === 'slide'
      ? 'Slide Studio'
      : studioKind === 'pdf'
      ? 'PDF Reader'
      : studioKind === 'workbook'
      ? 'Workbook Grid'
      : studioKind === 'form'
      ? 'Interactive Form'
      : studioKind === 'html' || studioKind === 'code'
      ? 'Code Sandbox'
      : studioKind === 'image' || studioKind === 'video'
      ? 'Media Canvas'
      : mode === 'copilot'
      ? 'Hope AI Copilot'
      : mode === 'network'
      ? 'Campus Network'
      : 'Hope Drive';

  const resolvedSrc =
    studioKind === 'slide'
      ? '/src/assets/images/hope_drive_studio_1796400612323.jpg'
      : studioKind === 'pdf'
      ? '/src/assets/images/memphis_digital_library_1795702774110.jpg'
      : studioKind === 'workbook'
      ? '/src/assets/images/alegria_gradebooks_studio_1796479752794.jpg'
      : studioKind === 'form'
      ? '/src/assets/images/memphis_assessment_studio_1795704151161.jpg'
      : studioKind === 'html' || studioKind === 'code'
      ? '/src/assets/images/memphis_innovation_makers_1795608062027.jpg'
      : studioKind === 'image' || studioKind === 'video'
      ? '/src/assets/images/hope_drive_hero_1796400609759.jpg'
      : studioKind === 'document'
      ? '/src/assets/images/memphis_academic_study_1795608061249.jpg'
      : asset.src;

  if (imgFailed) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center dark:border-slate-700/80 dark:bg-slate-900 ${className}`}
      >
        <Sparkles className="h-5 w-5 text-blue-600 dark:text-blue-400" />
        <span className="mt-1.5 font-display text-xs font-bold text-slate-900 dark:text-white">
          {badgeText}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs dark:border-slate-700/80 dark:bg-slate-900 ${className}`}
    >
      <img
        src={resolvedSrc}
        alt={asset.alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="h-full w-full object-cover"
      />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-slate-950/75 via-slate-950/35 to-transparent px-2.5 pb-1.5 pt-5 text-[10px] font-semibold text-white">
        <span className="truncate">{badgeText}</span>
        {domainBrand?.isCustomDomain && domainBrand.schoolName && (
          <span className="truncate rounded bg-white/20 px-1.5 py-0.5 text-[9px] backdrop-blur-xs">
            {domainBrand.schoolName}
          </span>
        )}
      </div>
    </div>
  );
};

export const FlatArtPreviewLoader: React.FC<{
  title?: string;
  subtitle?: string;
  compact?: boolean;
}> = ({
  title = 'Preparing study workspace...',
  subtitle = 'Rendering high-clarity document pages and study metadata locally.',
  compact = false,
}) => {
  const [videoFailed, setVideoFailed] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900/90">
      <div
        className={`overflow-hidden rounded-xl border border-slate-200/90 bg-[#F5F6F8] ${
          compact ? 'aspect-video w-52' : 'aspect-video w-72'
        }`}
      >
        {!videoFailed ? (
          <video
            src="/assets/aistudio/Untitled_video__2__627d79b5.mp4"
            autoPlay
            muted
            loop
            playsInline
            onError={() => setVideoFailed(true)}
            className="h-full w-full object-contain"
          />
        ) : !imgFailed ? (
          <img
            src="/src/assets/images/alegria_hope_drive_1796477274867.jpg"
            alt="Hope Drive document study workspace"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-3">
            <Sparkles className="h-5 w-5 text-blue-600" />
            <span className="font-display text-xs font-bold text-slate-800">EduPulse Study Studio</span>
          </div>
        )}
      </div>
      <p className="mt-4 font-display text-sm font-bold text-slate-900 dark:text-white">{title}</p>
      <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
      <div className="mt-4 w-52 space-y-2">
        <div className="h-2 w-full animate-pulse rounded-full bg-blue-100 dark:bg-blue-950/60" />
        <div className="mx-auto h-2 w-3/4 animate-pulse rounded-full bg-teal-100 dark:bg-teal-950/50" />
      </div>
    </div>
  );
};

export const MemphisIllustration: React.FC<{
  scene: MemphisScene;
  alt?: string;
  className?: string;
  imgClassName?: string;
}> = ({ scene, alt, className = '', imgClassName = 'h-full w-full object-cover' }) => {
  const asset = SCENE_ASSETS[scene];
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4 text-center dark:border-slate-800 dark:bg-slate-900 ${className}`}
        aria-label={alt || asset.alt}
      >
        <Sparkles className="h-6 w-6 text-blue-600 dark:text-blue-400" />
        <span className="mt-2 text-xs font-medium text-slate-600 dark:text-slate-300">
          {asset.caption}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700/80 ${className}`}
    >
      <img
        src={asset.src}
        alt={alt || asset.alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className={imgClassName}
      />
    </div>
  );
};

export const IllustratedEmptyState: React.FC<{
  scene?: MemphisScene;
  characterPose?: CorporateMemphisPose;
  domainBrand?: DomainCharacterBrand;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}> = ({ scene = 'study', characterPose, domainBrand, title, description, action, className = '' }) => (
  <div
    className={`flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-8 text-center dark:border-slate-800 dark:bg-slate-900 ${className}`}
  >
    {characterPose ? (
      <FlatCampusArtScene
        pose={characterPose}
        domainBrand={domainBrand}
        className="h-40 w-68 shadow-xs"
      />
    ) : (
      <MemphisIllustration
        scene={scene}
        className="h-36 w-52 shadow-xs"
        imgClassName="h-full w-full object-cover"
      />
    )}
    <h4 className="mt-4 font-display text-sm font-bold text-slate-900 dark:text-white">{title}</h4>
    <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
      {description}
    </p>
    {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
  </div>
);

export const SkeletonCardGrid: React.FC<{ count?: number; columnsClass?: string }> = ({
  count = 6,
  columnsClass = 'md:grid-cols-2 xl:grid-cols-3',
}) => (
  <div className={`grid gap-3 ${columnsClass}`} aria-busy="true" aria-label="Loading cards">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="animate-pulse rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/60"
      >
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 shrink-0 rounded-xl bg-slate-200 dark:bg-slate-800" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3.5 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-2.5 w-1/2 rounded bg-slate-100 dark:bg-slate-800/70" />
          </div>
        </div>
        <div className="mt-4 space-y-2">
          <div className="h-2.5 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-2.5 w-2/3 rounded bg-slate-100 dark:bg-slate-800/70" />
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="h-3 w-20 rounded bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-7 w-28 rounded-xl bg-slate-200 dark:bg-slate-800" />
        </div>
      </div>
    ))}
  </div>
);

export const SkeletonListRows: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div className="space-y-2.5" aria-busy="true" aria-label="Loading records">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="flex animate-pulse items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60"
      >
        <div className="flex-1 space-y-2">
          <div className="h-3.5 w-1/3 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-2.5 w-2/3 rounded bg-slate-100 dark:bg-slate-800/70" />
        </div>
        <div className="h-7 w-24 shrink-0 rounded-xl bg-slate-200 dark:bg-slate-800" />
      </div>
    ))}
  </div>
);

