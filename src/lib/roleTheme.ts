import { ConfirmDialogState } from '../components/ConfirmModal';
import { UserProfile, UserRole } from '../types/academic';

export interface RolePalette {
  label: string;
  badgeText: string;
  primaryBg: string;
  primaryHover: string;
  primaryText: string;
  softBg: string;
  softBorder: string;
  activeNav: string;
  ring: string;
}

export const ROLE_PALETTES: Record<UserRole, RolePalette> = {
  STUDENT: {
    label: 'Student Academic Workspace',
    badgeText: 'Student',
    primaryBg: 'bg-emerald-700',
    primaryHover: 'hover:bg-emerald-800',
    primaryText: 'text-emerald-700 dark:text-emerald-400',
    softBg: 'bg-emerald-50 dark:bg-emerald-950/35',
    softBorder: 'border-emerald-200 dark:border-emerald-800/70',
    activeNav: 'bg-emerald-700 text-white shadow-xs',
    ring: 'focus:ring-emerald-600',
  },
  TEACHER: {
    label: 'Faculty Academic Studio',
    badgeText: 'Teacher',
    primaryBg: 'bg-teal-700',
    primaryHover: 'hover:bg-teal-800',
    primaryText: 'text-teal-700 dark:text-teal-400',
    softBg: 'bg-teal-50 dark:bg-teal-950/35',
    softBorder: 'border-teal-200 dark:border-teal-800/70',
    activeNav: 'bg-teal-700 text-white shadow-xs',
    ring: 'focus:ring-teal-600',
  },
  ADMINISTRATOR: {
    label: 'Executive Governance Console',
    badgeText: 'Administrator',
    primaryBg: 'bg-blue-800 dark:bg-blue-600',
    primaryHover: 'hover:bg-blue-900 dark:hover:bg-blue-700',
    primaryText: 'text-blue-800 dark:text-blue-400',
    softBg: 'bg-blue-50 dark:bg-blue-950/35',
    softBorder: 'border-blue-200 dark:border-blue-800/70',
    activeNav: 'bg-blue-800 text-white dark:bg-blue-600 shadow-xs',
    ring: 'focus:ring-blue-600',
  },
};

export type ToastKind = 'success' | 'error' | 'info';

export interface ModuleContextProps {
  user: UserProfile;
  palette: RolePalette;
  notify: (message: string, kind?: ToastKind) => void;
  askConfirm: (dialog: ConfirmDialogState) => void;
}
