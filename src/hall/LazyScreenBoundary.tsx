import { Component, type ErrorInfo, type ReactNode } from "react";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import type { MessageKey } from "@/i18n";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

interface Props {
  t: T;
  children: ReactNode;
}

interface State {
  failed: boolean;
}

/**
 * Catches a failed lazy chunk (for example a precache that dropped an old asset).
 * Keeps the shell (and PWA notices) mounted and offers a full reload.
 */
export class LazyScreenBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // The UI is the recovery path; nothing to report to a hosted backend.
  }

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <div className="chunk-load-error" data-testid="chunk-load-error">
          <Banner
            tone="danger"
            role="alert"
            title={this.props.t("chunkLoadTitle")}
            action={
              <Button type="button" size="sm" variant="primary" onClick={() => window.location.reload()}>
                {this.props.t("chunkLoadReload")}
              </Button>
            }
          >
            {this.props.t("chunkLoadBody")}
          </Banner>
        </div>
      );
    }
    return this.props.children;
  }
}
