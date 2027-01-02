import { AlertTriangle, RotateCcw } from 'lucide-react';
import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Uncaught app error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F3F5F8] dark:bg-[#0D1218] text-[#151C24] dark:text-[#F1F5F9] flex items-center justify-center p-6">
          <div className="max-w-md w-full card-surface rounded-[24px] p-7 text-center space-y-4">
            <div className="mx-auto w-12 h-12 rounded-full bg-[#FFDAD6] dark:bg-[#5C1414] text-[#BA1A1A] dark:text-[#FECACA] flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-heading text-[18px] font-bold text-[#151C24] dark:text-[#F1F5F9]">
                Something went wrong
              </h1>
              <p className="text-[13px] text-[#44474B] dark:text-[#B8C1CE] break-words">
                {this.state.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="spring-press h-9 px-5 rounded-full bg-[#FF9900] hover:bg-[#E47911] text-[#131A22] text-[13px] font-semibold inline-flex items-center gap-1.5 shadow-sm"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reload app</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
