import { AnimatePresence, motion } from 'motion/react';
import { Download, X } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { IconButton } from './ui.jsx';

export default function UpdatePopup() {
  const app = useApp();
  const next = app.updateState;
  if (!next) return null;

  const failed = next.status === 'error' && Boolean(next.version);
  const visible =
    next.status === 'available' || next.status === 'downloading' || next.status === 'ready' || failed;
  if (!visible) return null;
  if (next.status !== 'ready' && !failed && app.updateDismissed && app.updateDismissed === next.version) {
    return null;
  }

  const percent = Math.min(100, Math.max(0, Math.round(Number(next.percent) || 0)));
  const label = `SyncBeat ${next.version || ''}`.trim();
  let title = label;
  let sub = next.portable ? 'Portable build' : 'New version · Windows';
  let text =
    next.notes ||
    'A newer build is on the update server. Download it now — it installs the next time SyncBeat restarts.';
  let primary = next.portable ? 'Open download page' : 'Download update';
  let later = 'Later';

  if (next.status === 'downloading') {
    sub = `${percent}% downloaded`;
    text = 'The update downloads in the background. Keep listening — install it whenever you like.';
    primary = null;
    later = 'Hide';
  } else if (next.status === 'ready') {
    title = `${label} is ready`;
    sub = 'Restart to install';
    text = 'The new version is downloaded. Restart now, or it installs the next time you close SyncBeat.';
    primary = 'Restart & update';
    later = 'Not now';
  } else if (failed) {
    title = 'Update failed';
    sub = next.error || 'Could not download the update';
    text = 'Check your connection, then try again.';
    primary = 'Try again';
  }

  return (
    <AnimatePresence>
      <motion.div
        className="modal-scrim update-scrim"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) app.dismissUpdate();
        }}
      >
        <motion.section
          className="update-card"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          initial={{ opacity: 0, y: 14, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.985 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="update-top">
            <span className="update-icon">
              <Download size={18} strokeWidth={1.8} />
            </span>
            <IconButton label="Dismiss" onClick={() => app.dismissUpdate()}>
              <X size={17} />
            </IconButton>
          </div>
          <span className="eyebrow">New version</span>
          <h2>{title}</h2>
          <p className="update-sub">{sub}</p>
          <p className="update-text">{text}</p>
          {next.status === 'downloading' ? (
            <div className="update-progress" aria-label={`${percent}% downloaded`}>
              <span style={{ width: `${percent}%` }} />
            </div>
          ) : null}
          <div className="update-actions">
            <button type="button" className="btn btn-ghost" onClick={() => app.dismissUpdate()}>
              {later}
            </button>
            {primary ? (
              <button type="button" className="btn btn-primary" onClick={() => app.handleUpdatePrimary()}>
                {primary}
              </button>
            ) : null}
          </div>
        </motion.section>
      </motion.div>
    </AnimatePresence>
  );
}
