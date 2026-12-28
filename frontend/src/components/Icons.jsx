// The few icons the sound and voice buttons share. The button around them carries the label.
function Icon({ size = 20, children }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const Slash = () => <path d="M4 3.5 20.5 20" />;

export function MusicIcon({ off, size }) {
  return (
    <Icon size={size}>
      <path d="M9 17.5V5.2L19 3.4v12" />
      <circle cx="6.4" cy="17.6" r="2.6" fill="currentColor" />
      <circle cx="16.4" cy="15.6" r="2.6" fill="currentColor" />
      {off && <Slash />}
    </Icon>
  );
}

/** level 0..100: none, one or two waves. */
export function SpeakerIcon({ level = 100, off = level <= 0, size }) {
  return (
    <Icon size={size}>
      <path d="M4 9.4v5.2h3.4l4.8 4V5.4l-4.8 4z" fill="currentColor" />
      {!off && <path d="M15.6 9.2a4 4 0 0 1 0 5.6" />}
      {!off && level > 45 && <path d="M18.3 6.6a7.8 7.8 0 0 1 0 10.8" />}
      {off && <path d="m16 9.4 5 5.2m0-5.2-5 5.2" />}
    </Icon>
  );
}

export function MicIcon({ off, size }) {
  return (
    <Icon size={size}>
      <rect x="9" y="2.8" width="6" height="11.4" rx="3" fill="currentColor" />
      <path d="M5.4 11.4a6.6 6.6 0 0 0 13.2 0M12 18v3.2M8.8 21.2h6.4" />
      {off && <Slash />}
    </Icon>
  );
}
