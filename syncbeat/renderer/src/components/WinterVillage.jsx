import { memo, useState } from 'react';
import { CloudSnow, Lightbulb, PartyPopper } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';

export const Village = memo(function Village() {
  return (
    <svg className="village-art" viewBox="0 0 380 80" aria-hidden="true">
      <defs>
        <g id="chalet">
          <path fill="#a45350" d="M-21 0v-22L0-40l21 18V0Z"/>
          <path fill="#623b4c" d="M10-28v-14h6v20ZM-5 0v-16H5V0Z"/>
          <path fill="none" stroke="#f9fdff" strokeWidth="6" strokeLinecap="round" d="M-24-20L0-42l24 22"/>
          <path fill="var(--bulb)" d="M-17-17h8v9h-8zm26 0h8v9H9zM-3-29h6v6h-6z"/>
        </g>
        <g id="spruce">
          <path fill="#164958" d="M-2 0v-8h-15l9-17h-5l9-17h-5L0-61l9 19H4l9 17H8l9 17H2v8Z"/>
          <path fill="#e4f8ff" d="M0-61l-7 15 6-4 8 4ZM-10-30l7-8 13 8-11-3Z"/>
          <path fill="none" stroke="#ebbd6b" d="M-7-38q5 7 14 4M-10-24q9 7 20 5"/>
          <circle cy="-60" r="3" fill="var(--bulb)"/>
          <circle cx="3" cy="-35" r="2.4" fill="var(--berry)"/>
          <circle cx="-6" cy="-21" r="2.4" fill="var(--bulb)"/>
          <circle cx="7" cy="-16" r="2.4" fill="var(--berry)"/>
        </g>
      </defs>
      <path fill="#7faacc" opacity=".45" d="M0 80L65 37l15 6 50-35 61 44 63-30 25 19 37-23 64 62Z"/>
      <path fill="#f1faff" d="M102 28l28-20 30 22-27-11-6 5-5-3Z"/>
      <path fill="#b5d4e8" d="M0 80Q79 24 186 53T380 80Z"/>
      {[32,56,87,160,182,270,306,325].map((x,i) =>
        <use key={x} href="#spruce" transform={`translate(${x} 75) scale(${0.5 + (i%3)*0.18})`}/>)}
      <use href="#chalet" transform="translate(122 70) scale(.86)"/>
      <use href="#chalet" transform="translate(224 71) scale(1.18)"/>
      <use href="#spruce" transform="translate(266 78) scale(1.17)"/>
      <path fill="#f7fcff" d="M0 80Q50 57 150 70T271 65Q321 61 380 80Z"/>
      <g transform="translate(285 57)">
        <path fill="#bd4257" d="M0 5h15v10H0z"/>
        <path stroke="#ffd782" strokeWidth="2" fill="none" d="M7 15V5C-6-4 6-3 7 5c1-8 12-9 0 0Z"/>
      </g>
    </svg>
  );
});

function burst(event) {
  event.currentTarget.dispatchEvent(new Event('winter-burst', { bubbles: true }));
}

export function WinterControls() {
  const { store, storeData: { winterSnow, winterLights } } = useApp();
  const [show, setShow] = useState(0);
  return <div className="frost-controls">
    <button type="button" className="frost-bulb" aria-label="Festive lights" aria-pressed={winterLights}
      title="Toggle festive lights" onClick={() => store.set({ winterLights: !winterLights })}><Lightbulb size={17}/></button>
    <button type="button" aria-label="Snowfall" aria-pressed={winterSnow}
      title={winterSnow ? 'Pause snowfall' : 'Let it snow'}
      onClick={() => store.set({ winterSnow: !winterSnow })}><CloudSnow size={17}/></button>
    <button type="button" className="frost-party" aria-label="Launch fireworks" title="Launch fireworks"
      onClick={event => { burst(event); setShow(n => n + 1); }}>
      <PartyPopper size={16}/>
      <span>{new Date().getFullYear() + Number(new Date().getMonth() === 11)}</span>
      {show > 0 && <i key={show} className="frost-pop" aria-hidden="true">✦</i>}
    </button>
  </div>;
}

export function Garland() {
  return <svg className="frost-string" viewBox="0 0 480 36" preserveAspectRatio="none" aria-hidden="true">
    <path stroke="currentColor" fill="none" d="M0 0q80 38 160 0q80 38 160 0q80 38 160 0"/>
    {Array.from({length: 18}, (_, i) => {
      const f = ((i % 6) + .5) / 6;
      return <g key={i} transform={`translate(${160*(Math.floor(i / 6)+f)},${76*f*(1-f)}) rotate(${(f-.5)*44})`}>
        <path fill="currentColor" d="M-2 0h4v4h-4z"/>
        <ellipse rx="3.1" ry="4.5" cy="7" style={{animationDelay: `${-.61*i}s`}}/>
      </g>;
    })}
  </svg>;
}

export function Cabin() {
  const { store, storeData: { winterLights } } = useApp();
  return <button type="button" className="frost-cabin" aria-label="Christmas lights" aria-pressed={winterLights}
    title={winterLights ? 'Turn off the lights' : 'Light up the cabins'}
    onClick={() => store.set({ winterLights: !winterLights })}>
    <Village />
  </button>;
}

export function Snowman() {
  const [wave, setWave] = useState(0);
  return <button className="frost-friend" type="button" aria-label="Play with the snowman"
    title="Tap me or brush the snow" onClick={event => { burst(event); setWave(n => n + 1); }}>
    <svg key={wave} viewBox="0 0 52 52" aria-hidden="true">
      <g stroke="#844938" strokeWidth="2" strokeLinecap="round" fill="none">
        <path d="M15 37L4 29m4 3v-6"/>
        <path className="frost-arm" d="M37 37l10-12m-4 5 6-1"/>
      </g>
      <g fill="#fbfeff" stroke="#86b6d5">
        <ellipse cx="26" cy="40" rx="14" ry="12"/>
        <circle cx="26" cy="21" r="11"/>
      </g>
      <path fill="#d84b55" d="M15 17Q17 0 32 6l7 6-8-1 4 5zM15 28q10 5 21 0l1 5-4 1 4 10-5 1-3-10q-9 0-15-3z"/>
      <path stroke="#ffd891" strokeWidth="4" strokeLinecap="round" d="M15 16q10-4 21-1"/>
      <circle cx="39" cy="11" r="3.8" fill="#fff" stroke="#a8c9da"/>
      <path fill="#f98a28" d="M25 22l-10 3 10 1z"/>
      <g fill="#19344c"><circle cx="20" cy="20" r="1.4"/><circle cx="29" cy="20" r="1.4"/>
        <circle cx="24" cy="39" r="1.6"/><circle cx="24" cy="45" r="1.6"/></g>
      <circle cx="32" cy="24" r="2" fill="#ffb2a5"/>
    </svg>
  </button>;
}
