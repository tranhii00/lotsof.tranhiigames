import { useRef } from 'react';
import { useDialog } from '../hooks/useDialog';

/** The dark layer behind a window; touching it closes the window when there is an onClose. */
export default function Dialog({ onClose, children, ...rest }) {
  const ref = useRef(null);
  useDialog(ref, onClose);
  return (
    <div ref={ref} role="dialog" aria-modal="true" tabIndex={-1} style={{ outline: 'none' }} onClick={onClose ? (e) => e.target === e.currentTarget && onClose() : undefined} {...rest}>
      {children}
    </div>
  );
}
