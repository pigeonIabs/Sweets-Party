import { Component, type ErrorInfo, type ReactNode } from "react";

type DebugErrorBoundaryProps = {
  children: ReactNode;
  onCrash: (error: Error) => void;
};

type DebugErrorBoundaryState = {
  hasError: boolean;
};

export class DebugErrorBoundary extends Component<DebugErrorBoundaryProps, DebugErrorBoundaryState> {
  state: DebugErrorBoundaryState = {
    hasError: false,
  };

  static getDerivedStateFromError(): DebugErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Debug overlay crashed", error, errorInfo);
    this.props.onCrash(error);
  }

  render() {
    return this.state.hasError ? null : this.props.children;
  }
}
