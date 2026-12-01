import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';

export type MemphisScene =
  | 'campus'
  | 'study'
  | 'wellbeing'
  | 'makers'
  | 'teaching'
  | 'global_schools'
  | 'arcade'
  | 'trust'
  | 'library'
  | 'assessment'
  | 'calendar'
  | 'comms'
  | 'governance'
  | 'welcome'
  | 'drive_hero'
  | 'drive_empty'
  | 'drive_network'
  | 'drive_welcome';

const SCENE_ASSETS: Record<
  MemphisScene,
  {
    src: string;
    alt: string;
    caption: string;
  }
> = {
  campus: {
    src: '/src/assets/images/memphis_campus_collab_1795608060170.jpg',
    alt: 'Students and faculty collaborating around a digital dashboard and textbook',
    caption: 'Inter-school academic collaboration',
  },
  study: {
    src: '/src/assets/images/memphis_academic_study_1795608061249.jpg',
    alt: 'Student and academic mentor reviewing study charts and coursework together',
    caption: 'Guided study and progress tracking',
  },
  wellbeing: {
    src: '/src/assets/images/memphis_student_wellbeing_1795608062982.jpg',
    alt: 'Student practicing calm breathing and balanced focus timing',
    caption: 'Student wellbeing and mindful study balance',
  },
  makers: {
    src: '/src/assets/images/memphis_innovation_makers_1795608062027.jpg',
    alt: 'Students building robotics hardware and coding prototypes together',
    caption: 'Student innovation and STEM prototyping',
  },
  teaching: {
    src: '/src/assets/images/memphis_ai_teaching_1795608062091.jpg',
    alt: 'Educator guiding students with visual diagrams and digital check-ins',
    caption: 'Interactive instruction and classroom engagement',
  },
  global_schools: {
    src: '/src/assets/images/memphis_global_schools_1795702772118.jpg',
    alt: 'Students and faculty connecting partner schools across a global network',
    caption: 'Worldwide inter-school connections and shared policy',
  },
  arcade: {
    src: '/src/assets/images/memphis_stem_arcade_1795702773696.jpg',
    alt: 'Students solving interactive STEM math, molecule, and puzzle challenges',
    caption: 'Interactive STEM Learning Arcade',
  },
  trust: {
    src: '/src/assets/images/memphis_trust_center_1795702773065.jpg',
    alt: 'School governance and cybersecurity verification shield',
    caption: 'Verified institutional security and data protection',
  },
  library: {
    src: '/src/assets/images/memphis_digital_library_1795702774110.jpg',
    alt: 'Students exploring digital textbooks and science laboratory gear',
    caption: 'Digital library and science exploration',
  },
  assessment: {
    src: '/src/assets/images/memphis_assessment_studio_1795704151161.jpg',
    alt: 'Students and teachers celebrating quiz feedback and academic grades',
    caption: 'Assessment Studio and rubric mastery',
  },
  calendar: {
    src: '/src/assets/images/memphis_campus_calendar_1795704151380.jpg',
    alt: 'Campus members coordinating events and assignment deadlines on a shared calendar',
    caption: 'Multi-layer campus calendar and events',
  },
  comms: {
    src: '/src/assets/images/memphis_comms_dispatch_1795704152460.jpg',
    alt: 'School coordinators exchanging verified notices and classroom messages',
    caption: 'Verified inter-school communications and notices',
  },
  governance: {
    src: '/src/assets/images/memphis_admin_governance_1795704153514.jpg',
    alt: 'School administrators reviewing campus policy charts and network permissions',
    caption: 'Inter-school governance and policy oversight',
  },
  welcome: {
    src: '/src/assets/images/memphis_onboarding_welcome_1795704153320.jpg',
    alt: 'Students and faculty welcoming new members to the EduPulse network',
    caption: 'Welcome to EduPulse Inter-School Network',
  },
  drive_hero: {
    src: '/src/assets/images/memphis_drive_hero_1795977819206.jpg',
    alt: 'Students and teacher happily organizing documents, spreadsheets, and folders in Hope Drive',
    caption: 'Hope Drive collaborative workspace',
  },
  drive_empty: {
    src: '/src/assets/images/memphis_drive_empty_1795977817766.jpg',
    alt: 'Friendly student looking into a minimalist folder next to stacked study notebooks',
    caption: 'Ready for study documents and shared folders',
  },
  drive_network: {
    src: '/src/assets/images/memphis_drive_network_1795977821440.jpg',
    alt: 'Students and educator sharing networked notes and study resources across campuses',
    caption: 'Connected school notes and departmental networks',
  },
  drive_welcome: {
    src: '/src/assets/images/memphis_drive_welcome_1795977820036.jpg',
    alt: 'Cheerful student reading an illuminated document alongside charts and study tools',
    caption: 'Hope Drive built-in multi-format document studio',
  },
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
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}> = ({ scene = 'study', title, description, action, className = '' }) => (
  <div
    className={`flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-8 text-center dark:border-slate-800 dark:bg-slate-900 ${className}`}
  >
    <MemphisIllustration
      scene={scene}
      className="h-36 w-52 shadow-xs"
      imgClassName="h-full w-full object-contain bg-white p-1"
    />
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

