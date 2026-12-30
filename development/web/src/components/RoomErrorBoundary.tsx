import { Component, type ErrorInfo, type ReactNode } from "react";
import "./RoomErrorBoundary.css";

type RoomErrorBoundaryProps = {
  children: ReactNode;
  onReset: () => void;
  roomCode: string;
  solo: boolean;
  fight?: boolean;
  setup?: "Free Play" | "Campaign";
};

type RoomErrorBoundaryState = {
  hasError: boolean;
  message: string;
};

export class RoomErrorBoundary extends Component<RoomErrorBoundaryProps, RoomErrorBoundaryState> {
  state: RoomErrorBoundaryState = {
    hasError: false,
    message: "",
  };

  static getDerivedStateFromError(error: Error): RoomErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || "The room view hit a render problem.",
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Room render crashed", error, errorInfo);
  }

  componentDidUpdate(previousProps: RoomErrorBoundaryProps) {
    if (previousProps.roomCode !== this.props.roomCode && this.state.hasError) {
      this.setState({ hasError: false, message: "" });
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.setup) {
      // React.lazy caches rejected imports until the page loads a fresh module graph.
      const reload = /dynamically imported module|importing a module script failed|unable to preload css/i.test(this.state.message);
      return (
        <main className="room-layout">
          <section className="room-crash-panel" role="alert" style={{ color: "var(--icing)" }}>
            <h2>{this.props.setup} couldn’t open</h2>
            <p>{reload ? "Some game files couldn’t load. Try again to reload the game." : this.state.message}</p>
            <div className="room-crash-actions">
              <button type="button" className="room-ticket" onClick={this.props.onReset}>Main menu</button>
              <button type="button" className="room-ticket berry-ticket"
                onClick={() => reload ? window.location.reload() : this.setState({ hasError: false, message: "" })}>Try again</button>
            </div>
          </section>
        </main>
      );
    }

    return (
      <main className="room-layout room-recovery">
        <section className="room-crash-panel">
          <div role="alert">
            <h2>{this.props.solo ? "Game View Reset" : "Room View Reset"}</h2>
            <p>We couldn’t display the table{this.props.solo ? "" : ` in room ${this.props.roomCode}`}. Resume to reopen the current game.</p>
          </div>
          <div className="room-crash-actions">
            <button
              type="button"
              autoFocus
              onClick={() => this.setState({ hasError: false, message: "" })}
            >
              {this.props.fight ? "Resume fight" : this.props.solo ? "Resume game" : "Resume room"}
            </button>
            <button type="button" onClick={this.props.onReset}>
              Return to Landing
            </button>
          </div>
          <details><summary>Technical details</summary>{this.state.message}</details>
        </section>
      </main>
    );
  }
}
