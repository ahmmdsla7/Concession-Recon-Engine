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
        <div className="min-h-screen bg-[#EEF1F3] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#D7DDE2] rounded-lg p-6 text-center space-y-3 shadow-sm">
            <h1 className="text-base font-semibold text-[#0F1111]">
              Something went wrong
            </h1>
            <p className="text-xs text-[#565959] break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-9 px-4 rounded-md bg-[#FF9900] hover:bg-[#E47911] text-[#0F1111] text-xs font-semibold"
            >
              Reload app
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
