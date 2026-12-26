import { memo, useState } from 'react';
import { CloudSnow, Lightbulb, PartyPopper } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';

const Village = memo(function Village() {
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

export default function WinterVillage() {
  const { store, storeData: { winterLights, winterSnow } } = useApp();
  const [burst, setBurst] = useState(0);
  return (
    <section className="village" aria-label="Winter village">
      <div className="village-sky" aria-hidden="true">
        <Village />
        <div className="winter-snow" />
        <div className="village-garland">
          {Array.from({length: 12}, (_, i) => <i key={i}/>)}
        </div>
        {burst > 0 && <div key={burst} className="village-fireworks">
          <i/><i/><i/>
        </div>}
      </div>
      <div className="village-title">
        <span>Christmas lights</span>
        <strong>New Year nights</strong>
      </div>
      <div className="village-controls">
        <button type="button" aria-label="Christmas lights" aria-pressed={winterLights}
          title={winterLights ? 'Turn off lights' : 'Light up the village'}
          onClick={() => store.set({ winterLights: !winterLights })}><Lightbulb size={17}/></button>
        <button type="button" aria-label="Snowfall" aria-pressed={winterSnow}
          title={winterSnow ? 'Stop the snow' : 'Let it snow'}
          onClick={() => store.set({ winterSnow: !winterSnow })}><CloudSnow size={18}/></button>
        <button type="button" aria-label="Launch fireworks" title="Launch fireworks"
          onClick={() => setBurst(n => n + 1)}><PartyPopper size={17}/></button>
      </div>
    </section>
  );
}
