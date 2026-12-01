import React, { useEffect } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Circle,
  Compass,
  Link2,
  Sparkles,
  X,
} from 'lucide-react';
import { RolePalette } from '../lib/roleTheme';
import { EffectivePermissions, PortalTab, UserProfile } from '../types/academic';

export interface OnboardingChecklistStep {
  id: string;
  title: string;
  description: string;
  completed: boolean;
  actionLabel: string;
  onAction: () => void;
}

export function getOnboardingStorageKey(uid: string): string {
  return `edupulse_onboarding_done_${uid}`;
}

export const OnboardingTour: React.FC<{
  open: boolean;
  onClose: (markDismissed: boolean) => void;
  user: UserProfile;
  palette: RolePalette;
  permissions: EffectivePermissions;
  hasWorkspaceTier1: boolean;
  classesCount: number;
  studyPlansCount: number;
  assignmentsCount: number;
  creationsCount: number;
  schoolsCount: number;
  onNavigateTab: (tab: PortalTab) => void;
  onConnectWorkspace: () => void;
}> = ({
  open,
  onClose,
  user,
  palette,
  permissions,
  hasWorkspaceTier1,
  classesCount,
  studyPlansCount,
  assignmentsCount,
  creationsCount,
  schoolsCount,
  onNavigateTab,
  onConnectWorkspace,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const steps: OnboardingChecklistStep[] = [
    {
      id: 'school',
      title: 'Confirm Partner School & Domain Policy',
      description: user.schoolName
        ? `Affiliated with ${user.schoolName} (${permissions.policyMode}).`
        : 'Link your profile to your partner school so rosters and SmartAttend filter automatically.',
      completed: Boolean(user.schoolId),
      actionLabel: user.schoolId ? 'Review Profile' : 'Select School',
      onAction: () => {
        onNavigateTab('profile');
        onClose(false);
      },
    },
    {
      id: 'workspace',
      title: 'Connect Tier 1 Google Workspace Tools',
      description: permissions.canConnectWorkspaceTier1
        ? 'Unlock Drive Picker, Docs export, Classroom sync, Calendar, and Tasks with least-privilege OAuth.'
        : 'Your school policy restricts Google Workspace sync.',
      completed: hasWorkspaceTier1 || !permissions.canConnectWorkspaceTier1,
      actionLabel: hasWorkspaceTier1 ? 'Workspace Center' : 'Connect Tier 1',
      onAction: () => {
        if (hasWorkspaceTier1) {
          onNavigateTab('actions');
          onClose(false);
        } else {
          onConnectWorkspace();
        }
      },
    },
    ...(user.role === 'STUDENT'
      ? [
          {
            id: 'studyflow',
            title: 'Create Your First StudyFlow Revision Plan',
            description: 'Set a target exam date, start a 25-minute focus sprint, and practice STEM terms.',
            completed: studyPlansCount > 0,
            actionLabel: 'Open StudyFlow',
            onAction: () => {
              onNavigateTab('studyflow');
              onClose(false);
            },
          },
        ]
      : user.role === 'TEACHER'
      ? [
          {
            id: 'classroom',
            title: 'Verify Class Rosters & Publish Coursework',
            description: 'Sync Google Classroom courses or launch Assessment Studio quizzes and SmartAttend QR.',
            completed: classesCount > 0 && assignmentsCount > 0,
            actionLabel: 'Open Assessment Studio',
            onAction: () => {
              onNavigateTab('gradebook');
              onClose(false);
            },
          },
        ]
      : [
          {
            id: 'governance',
            title: 'Audit Partner Schools & Domain Policies',
            description: 'Configure school domain policies, inspect role assignments, and seed starter academic terms.',
            completed: schoolsCount > 0 && classesCount > 0,
            actionLabel: 'Open Users & Schools',
            onAction: () => {
              onNavigateTab('users');
              onClose(false);
            },
          },
        ]),
    {
      id: 'aistudio',
      title: 'Explore Gemini AI Studio or SmartAttend',
      description:
        user.role === 'STUDENT'
          ? 'Try Socratic concept coaching or generate study diagrams.'
          : 'Draft lesson guides, rubrics, or exportable class materials aligned to school directives.',
      completed: creationsCount > 0,
      actionLabel: 'Launch AI Studio',
      onAction: () => {
        onNavigateTab('ai_studio');
        onClose(false);
      },
    },
  ];

  const completedTotal = steps.filter((s) => s.completed).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Interactive Onboarding Checklist"
      onClick={() => onClose(false)}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-6 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className={`flex h-10 w-10 items-center justify-center rounded-xl text-white ${palette.primaryBg}`}>
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Getting Started in {palette.label}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Live progress synced to your verified account · Press{' '}
                <kbd className="rounded border border-slate-300 px-1 py-0.5 font-mono text-[10px] dark:border-slate-700">
                  Ctrl/Cmd+K
                </kbd>{' '}
                anytime to jump
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onClose(false)}
            aria-label="Close onboarding tour"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6">
          <div className="mb-4 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Setup Readiness: <span className="font-mono tabular-nums">{completedTotal}/{steps.length}</span> steps complete
            </span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {permissions.orgDomain}
            </span>
          </div>
          <div className="mb-5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full transition-all duration-300 ${palette.primaryBg}`}
              style={{ width: `${Math.round((completedTotal / steps.length) * 100)}%` }}
            />
          </div>

          <div className="space-y-3">
            {steps.map((step, index) => (
              <div
                key={step.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  {step.completed ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-300 dark:text-slate-600" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {index + 1}. {step.title}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{step.description}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={step.onAction}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    step.completed
                      ? 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                      : `${palette.primaryBg} text-white ${palette.primaryHover}`
                  }`}
                >
                  {step.id === 'school' ? (
                    <Building2 className="h-3.5 w-3.5" />
                  ) : step.id === 'workspace' ? (
                    <Link2 className="h-3.5 w-3.5" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>{step.actionLabel}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5 text-xs dark:border-slate-800 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => onClose(true)}
            className="font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
          >
            Don&apos;t show automatically on sign-in
          </button>
          <button
            type="button"
            onClick={() => onClose(false)}
            className={`rounded-xl px-4 py-2 font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
          >
            Continue to Workspace
          </button>
        </div>
      </div>
    </div>
  );
};
