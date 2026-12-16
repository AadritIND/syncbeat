import { useEffect, useState } from 'react';
import { Music } from 'lucide-react';
import { art } from '../lib/util.js';

export default function Cover({ track, size = 'md', className = '' }) {
  const source = art(track);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [source]);

  return (
    <div className={`cover cover-${size} ${className}`.trim()}>
      {source && !failed ? (
        <img src={source} alt="" draggable="false" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <div className="cover-fallback" aria-hidden="true">
          <span className="cover-bars">
            <i />
            <i />
            <i />
            <i />
          </span>
          <Music size={size === 'xl' || size === 'lg' ? 22 : 16} strokeWidth={1.6} />
        </div>
      )}
    </div>
  );
}
