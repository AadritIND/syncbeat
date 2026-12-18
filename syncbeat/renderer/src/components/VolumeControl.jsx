import { useState } from 'react';
import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { Tooltip } from './ui.jsx';

export default function VolumeControl({ className = '' }) {
  const app = useApp();
  const { storeData, player, store } = app;
  const [hover, setHover] = useState(false);
  const level = storeData.muted ? 0 : Number(storeData.volume) || 0;
  const VolumeIcon = level <= 0 ? VolumeX : level < 0.5 ? Volume1 : Volume2;
  const fill = Math.round(level * 100);

  const toggleMute = () => {
    const muted = !storeData.muted;
    player.setVolume(storeData.volume, { muted });
    store.set({ muted });
  };

  const change = (event) => {
    const value = Number(event.target.value) / 100;
    player.setVolume(value, { muted: false });
    store.set({ volume: value, muted: false });
  };

  return (
    <div
      className={`volume-control ${className}`.trim()}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      <Tooltip label={storeData.muted ? 'Unmute' : 'Mute'}>
        <button
          type="button"
          className="icon-btn volume-btn"
          onClick={toggleMute}
          aria-label={storeData.muted ? 'Unmute' : 'Mute'}
        >
          <VolumeIcon size={17} strokeWidth={1.8} />
        </button>
      </Tooltip>
      <span className="volume-slider-wrap">
        <input
          type="range"
          className="volume-slider"
          min="0"
          max="100"
          step="1"
          value={fill}
          aria-label="Volume"
          aria-valuetext={`${fill}%`}
          style={{ '--fill': `${fill}%` }}
          onChange={change}
        />
        {hover ? (
          <span className="volume-tip" aria-hidden="true">
            {storeData.muted ? 'Muted' : `${fill}%`}
          </span>
        ) : null}
      </span>
    </div>
  );
}
