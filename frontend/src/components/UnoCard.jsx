import { memo } from 'react';
import { CARD_COLORS, cardName } from '../utils/unoPlayback';

const QUARTERS = [
  ['r', 'M0 0 H-60 V-60 H0Z'],
  ['b', 'M0 0 V-60 H60 V0Z'],
  ['g', 'M0 0 H60 V60 H0Z'],
  ['y', 'M0 0 V60 H-60 V0Z'],
];

function Label({ children, size = 44, underline = false, fill = 'currentColor' }) {
  return (
    <>
      <text textAnchor="middle" dominantBaseline="central" y="2" fontSize={size} fontWeight="900" fill={fill} stroke="#0b0d14" strokeWidth={size / 16} paintOrder="stroke" strokeLinejoin="round">
        {children}
      </text>
      {underline && <rect x="-13" y="23" width="26" height="4.5" rx="2" fill={fill} stroke="#0b0d14" strokeWidth="1.2" />}
    </>
  );
}

const Arrow = () => <path d="M-15 9 V-3 a9 9 0 0 1 9-9 H6 V-20 L22 -7 L6 6 V-2 H-4 V9Z" />;

/** The sign of a card around (0,0), about 56 units high. */
function Sign({ v }) {
  const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 8 };
  if (/^\d$/.test(v)) return <Label size={62} underline={v === '6' || v === '9'}>{v}</Label>;
  if (v === 'skip') {
    return (
      <g {...line}>
        <circle r="20" />
        <path d="M-14 14 L14 -14" />
      </g>
    );
  }
  if (v === 'rev') {
    return (
      <g fill="currentColor" stroke="#0b0d14" strokeWidth="1.6" transform="rotate(-40)">
        <g transform="translate(2 -7)"><Arrow /></g>
        <g transform="translate(-2 9) rotate(180)"><Arrow /></g>
      </g>
    );
  }
  if (v === 'skipall') {
    return (
      <g {...line} strokeLinecap="round">
        <path d="M17 -12 A21 21 0 1 0 21 5" />
        <path d="M20 -24 V-10 H6" fill="none" />
      </g>
    );
  }
  if (v === 'all') {
    return (
      <g stroke="#0b0d14" strokeWidth="1.8" fill="currentColor">
        {[-26, 0, 26].map((a) => (
          <rect key={a} x="-9" y="-27" width="18" height="28" rx="3.5" transform={`rotate(${a} 0 14)`} />
        ))}
        <path d="M0 8 V24 M-8 17 L0 26 L8 17" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
      </g>
    );
  }
  if (v === 'roulette') return <Label size={52}>?</Label>;
  if (v === 'wild') return null;
  if (v === 'wr4') return <Label size={36}>⇄4</Label>;
  return <Label size={v === 'w10' ? 38 : 46}>{`+${{ d2: 2, d4: 4, w4: 4, w6: 6, w10: 10 }[v]}`}</Label>;
}

/** Face of a card. Everything is drawn here, so it stays sharp at any size. */
export const UnoFace = memo(function UnoFace({ card, color = null }) {
  const wild = card.c === 'w';
  const base = CARD_COLORS[card.c];
  return (
    <svg viewBox="0 0 100 150" role="img" aria-label={cardName(card)} style={{ display: 'block', width: '100%', height: '100%' }}>
      <rect x="0.6" y="0.6" width="98.8" height="148.8" rx="12" fill="#fdfcf7" stroke="#0b0d14" strokeOpacity="0.35" strokeWidth="1.2" />
      <rect x="6" y="6" width="88" height="138" rx="8" fill={base} />
      <path d="M6 100 Q50 60 94 74 V136 a8 8 0 0 1 -8 8 H14 a8 8 0 0 1 -8 -8Z" fill="#000" opacity="0.1" />
      <g transform="translate(50 75) rotate(24)">
        <ellipse rx="33" ry="56" fill={wild ? '#0b0d14' : '#fdfcf7'} stroke={wild ? '#fdfcf7' : 'none'} strokeWidth="4" />
        {wild && (
          <g clipPath="url(#unoOval)">
            {QUARTERS.map(([c, d]) => (
              <path key={c} d={d} fill={CARD_COLORS[c]} opacity={color && color !== c ? 0.22 : 1} />
            ))}
          </g>
        )}
      </g>
      <g transform="translate(50 75)" style={{ color: wild ? '#fdfcf7' : base }}>
        <Sign v={card.v} />
      </g>
      <g style={{ color: '#fdfcf7' }}>
        <g transform="translate(18.5 22) scale(0.36)">{card.v === 'wild' ? <circle r="20" fill="#fdfcf7" /> : <Sign v={card.v} />}</g>
        <g transform="translate(81.5 128) rotate(180) scale(0.36)">{card.v === 'wild' ? <circle r="20" fill="#fdfcf7" /> : <Sign v={card.v} />}</g>
      </g>
    </svg>
  );
});

/** One clip path for every wild card on the page. */
export const UnoDefs = () => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
    <defs>
      <clipPath id="unoOval">
        <ellipse rx="30" ry="53" />
      </clipPath>
    </defs>
  </svg>
);

const BACK_SVG = `<svg viewBox="0 0 100 150" aria-hidden="true" style="display:block;width:100%;height:100%"><rect x=".6" y=".6" width="98.8" height="148.8" rx="12" fill="#fdfcf7" stroke="#0b0d14" stroke-opacity=".35" stroke-width="1.2"/><rect x="6" y="6" width="88" height="138" rx="8" fill="#171a24"/><g transform="translate(50 75) rotate(24)"><ellipse rx="33" ry="56" fill="#e2342f"/></g><text x="50" y="77" text-anchor="middle" dominant-baseline="central" transform="rotate(-24 50 75)" font-size="31" font-weight="900" font-style="italic" fill="#ffd84a" stroke="#0b0d14" stroke-width="5" paint-order="stroke" stroke-linejoin="round">UNO</text></svg>`;

export const unoBackHtml = () => BACK_SVG;
export const UnoBack = () => <span style={{ display: 'block', width: '100%', height: '100%' }} dangerouslySetInnerHTML={{ __html: BACK_SVG }} />;
