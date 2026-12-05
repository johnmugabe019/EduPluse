import React from 'react';
import { CampusNetworkErrorCard } from './PortalStatusOverlays';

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
          <CampusNetworkErrorCard
            title="Application Attention Required"
            message={this.state.message}
            code="APP_RUNTIME_ERR"
            source="Root Portal Shell"
            onRetry={() => this.setState({ hasError: false, message: '' })}
            onReload={() => window.location.reload()}
          />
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
        <div className="flex justify-center py-4">
          <CampusNetworkErrorCard
            compact
            title={`${this.props.moduleName} Interrupted`}
            message={this.state.message}
            code="MODULE_ERR"
            source={this.props.moduleName}
            onRetry={() => {
              this.setState({ hasError: false, message: '' });
              if (this.props.onReset) this.props.onReset();
            }}
            onDismiss={() => {
              this.setState({ hasError: false, message: '' });
              if (this.props.onReset) this.props.onReset();
            }}
          />
        </div>
      );
    }

    return this.props.children;
  }
}
