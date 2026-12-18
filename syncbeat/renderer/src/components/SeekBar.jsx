import { useRef, useState } from 'react';
import { clamp, fmtTime } from '../lib/util.js';

export default function SeekBar({
  position = 0,
  duration = 0,
  onSeek,
  disabled = false,
  showTimes = true,
  className = '',
}) {
  const draggingRef = useRef(false);
  const trackRef = useRef(null);
  const [preview, setPreview] = useState(null);
  const [hover, setHover] = useState(null);
  const safeDuration = Number(duration) || 0;
  const shownPosition = preview != null ? preview : Math.max(0, Number(position) || 0);
  const ratio = safeDuration > 0 ? clamp(shownPosition / safeDuration, 0, 1) : 0;
  const previewRatio = preview != null ? clamp(preview / safeDuration, 0, 1) : hover;
  const showPreview = !disabled && safeDuration > 0 && previewRatio != null;

  const commit = (value) => {
    if (!safeDuration || disabled) return;
    const next = (Number(value) / 1000) * safeDuration;
    onSeek?.(next);
  };

  const updateHover = (event) => {
    if (disabled || !safeDuration || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    if (!rect.width) return;
    setHover(clamp((event.clientX - rect.left) / rect.width, 0, 1));
  };

  return (
    <div className={`seekbar ${disabled ? 'is-disabled' : ''} ${className}`.trim()}>
      {showTimes ? <span className="seek-time">{fmtTime(shownPosition)}</span> : null}
      <div
        className="seek-track"
        ref={trackRef}
        onPointerMove={updateHover}
        onPointerLeave={() => setHover(null)}
      >
        <input
          type="range"
          min="0"
          max="1000"
          step="1"
          value={Math.round(ratio * 1000)}
          disabled={disabled || !safeDuration}
          aria-label="Seek"
          aria-valuetext={`${fmtTime(shownPosition)} of ${fmtTime(safeDuration)}`}
          style={{ '--fill': `${(ratio * 100).toFixed(2)}%` }}
          onPointerDown={() => {
            draggingRef.current = true;
          }}
          onChange={(event) => {
            const value = Number(event.target.value);
            const nextPosition = safeDuration > 0 ? (value / 1000) * safeDuration : 0;
            if (draggingRef.current) {
              setPreview(nextPosition);
            } else {
              setPreview(null);
              commit(value);
            }
          }}
          onPointerUp={(event) => {
            if (!draggingRef.current) return;
            draggingRef.current = false;
            const value = Number(event.currentTarget.value);
            setPreview(null);
            commit(value);
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
            setPreview(null);
          }}
        />
        {showPreview ? (
          <span
            className="seek-preview"
            style={{ left: `clamp(18px, ${(previewRatio * 100).toFixed(2)}%, calc(100% - 18px))` }}
            aria-hidden="true"
          >
            {fmtTime(previewRatio * safeDuration)}
          </span>
        ) : null}
      </div>
      {showTimes ? <span className="seek-time right">{fmtTime(safeDuration)}</span> : null}
    </div>
  );
}
