import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#f8fafc] p-6 dark:bg-[#0b1220]">
          <div className="w-full max-w-lg rounded-3xl border border-rose-200 bg-white p-8 shadow-sm dark:border-rose-900/50 dark:bg-slate-900">
            <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <h2 className="font-display text-xl font-semibold">Application Attention Required</h2>
            </div>
            <p className="mt-3 break-words rounded-xl bg-slate-50 p-3 font-mono text-xs text-slate-700 dark:bg-slate-950 dark:text-slate-300">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
            >
              <RotateCcw className="h-4 w-4" />
              Reload EduPulse
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

interface ModuleBoundaryProps {
  moduleName: string;
  onReset?: () => void;
  children: React.ReactNode;
}

export class ModuleErrorBoundary extends React.Component<ModuleBoundaryProps, State> {
  constructor(props: ModuleBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'This module encountered an unexpected error.',
    };
  }

  componentDidUpdate(prevProps: ModuleBoundaryProps) {
    if (prevProps.moduleName !== this.props.moduleName && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl border border-rose-200 bg-white p-6 shadow-xs dark:border-rose-900/50 dark:bg-slate-900">
          <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {this.props.moduleName} paused to protect your workspace
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Your session and navigation remain safe. Recover this module or switch tabs anytime.
              </p>
            </div>
          </div>
          <p className="mt-3 break-words rounded-xl bg-slate-50 p-3 font-mono text-xs text-slate-700 dark:bg-slate-950 dark:text-slate-300">
            {this.state.message}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                if (this.props.onReset) this.props.onReset();
              }}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Recover Module</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
