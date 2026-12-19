import { Download, X } from "lucide-react";
import type { UpdateState } from "../lib/updater";
import { Modal } from "./modal";

interface UpdateDialogProps {
  update: UpdateState;
  onInstall: () => void;
  onSkip: () => void;
  onLater: () => void;
}

export function UpdateDialog({ update, onInstall, onSkip, onLater }: UpdateDialogProps) {
  const busy = update.status === "downloading";

  return (
    <Modal onClose={busy ? () => {} : onLater} labelledBy="update-dialog-title" width={440}>
      <div className="dialog-form">
        <header className="dialog-head">
          <div>
            <h2 id="update-dialog-title" className="dialog-title">
              OneCosa {update.version} is available
            </h2>
          </div>
          {busy ? null : (
            <button type="button" className="icon-button" aria-label="Close" title="Close" onClick={onLater}>
              <X size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          )}
        </header>

        <div className="dialog-body">
          <p className="confirm-copy">
            {update.status === "error"
              ? "The update couldn't be installed. Check your connection and try again."
              : busy
                ? "Downloading the update. OneCosa will restart when it's ready."
                : "Restart OneCosa to start using the new version. Your tasks are kept."}
          </p>

          {update.notes && !busy ? <pre className="update-notes">{update.notes}</pre> : null}

          {busy ? (
            <div
              className="update-progress"
              role="progressbar"
              aria-label="Downloading update"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={update.progress === null ? undefined : Math.round(update.progress * 100)}
            >
              <div
                className={`update-progress-bar ${update.progress === null ? "is-indeterminate" : ""}`.trim()}
                style={update.progress === null ? undefined : { width: `${update.progress * 100}%` }}
              />
            </div>
          ) : null}
        </div>

        <footer className="dialog-foot">
          <button type="button" className="button-secondary" disabled={busy} onClick={onSkip}>
            Skip this version
          </button>
          <div className="dialog-foot-right">
            <button type="button" className="button-secondary" disabled={busy} onClick={onLater}>
              Later
            </button>
            <button type="button" className="button-primary" data-autofocus disabled={busy} onClick={onInstall}>
              <Download size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>{update.status === "error" ? "Try again" : "Update & restart"}</span>
            </button>
          </div>
        </footer>
      </div>
    </Modal>
  );
}
