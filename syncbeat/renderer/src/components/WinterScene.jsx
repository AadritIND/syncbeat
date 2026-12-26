import { memo } from 'react';

// Everything stays behind the controls. Fixed positions keep the scenery
// still when track progress or room updates cause a render.
const trees = [
  [0, 127, 1.4], [27, 131, 1], [51, 137, 0.65], [80, 141, 0.78],
  [105, 143, 0.42], [125, 146, 0.35], [402, 142, 0.45], [419, 137, 0.68],
  [452, 135, 0.87], [477, 135, 0.72], [495, 138, 1.36], [525, 125, 1.08],
];

function WinterScene() {
  return (
    <div className="winter-scene" aria-hidden="true">
      <svg className="winter-sky" viewBox="0 0 520 140" fill="none">
        <defs>
          <path id="winter-star" d="M0 -7 Q.6 -.7 5 0 Q.6 .7 0 7 Q-.6 .7 -5 0 Q-.6 -.7 0 -7" />
        </defs>
        <g transform="translate(164 61)" strokeLinecap="round">
          {Array.from({ length: 18 }, (_, i) => (
            <path key={i} transform={`rotate(${20 * i})`}
              d={i % 2 ? 'M0 -11V-19' : 'M0 -17V-30 M0 -36v1'}
              stroke={i % 2 ? '#fff' : '#f7c060'} strokeWidth="2" />
          ))}
          <use href="#winter-star" fill="#fff" />
        </g>
        <g fill="#fff">
          <use href="#winter-star" x="55" y="82" />
          <use href="#winter-star" x="240" y="35" />
          <use href="#winter-star" x="382" y="63" />
          <use href="#winter-star" x="473" y="81" />
          <use href="#winter-star" x="294" y="83" />
        </g>
        <path fill="#fff6d8" d="M332 28a20 20 0 1 0 18 29 23 23 0 0 1-18-29" />
      </svg>
      <svg className="winter-hills" viewBox="0 0 520 160" preserveAspectRatio="none">
        <defs>
          <g id="winter-fir">
            <path fill="currentColor" d="M0 -79L-11 -48l5 -2 -12 25 8 -3 -14 26Q0 3 24 -2L10 -28l8 3 -12 -25 5 2Z" />
            <path fill="#f6fcff" d="M0 -79l-8 23 6 -4 3 3 3 -5 4 6ZM-6 -49l-8 17 10 -6 4 2 4 -5 9 7 -6 -14 1 5 -8 -3 -8 4Z" />
          </g>
        </defs>
        <path fill="#b1d2ec" d="M0 60L57 25 147 87 232 51 341 95 453 29 520 56V160H0Z" />
        <path fill="#eaf7ff" d="M14 52L57 25 107 60 66 43 62 48 49 39ZM397 62L453 29 500 48 459 41 451 49 445 43Z" />
        <path fill="#96bedc" d="M0 82L42 69 109 101 161 84 232 112 291 88 369 106 467 68 520 83V160H0Z" />
        <path fill="#ebf8ff" d="M0 91Q118 103 253 137Q383 84 520 96V160H0Z" />
        <g color="#669ab9">
          {trees.map(([x, y, scale]) => (
            <use key={x} href="#winter-fir" transform={`translate(${x} ${y}) scale(${scale})`} />
          ))}
        </g>
        <path fill="#fff" d="M0 119Q95 130 190 144T396 138T520 123V160H0Z" />
        <g color="#397895">
          <use href="#winter-fir" transform="translate(39 148) scale(.84)" />
          <use href="#winter-fir" transform="translate(465 145) scale(.91)" />
          <use href="#winter-fir" transform="translate(516 154) scale(.7)" />
        </g>
        <path fill="#dceff9" d="M0 135Q122 169 261 151T520 141V160H0Z" />
      </svg>
      <div className="winter-snow" />
    </div>
  );
}

export default memo(WinterScene);
