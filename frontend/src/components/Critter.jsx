import { useEffect, useRef } from 'react';
import { FACING_CAMERA, drawCritter, drawCritterHead } from '../canvas/critters';

const SHARP = 3; // Canvas pixels per CSS pixel: crisp on every phone, and these pictures are small

/** One of the eight characters, standing. `head`: only the face. */
export default function Critter({ kind, color, size, head = false, cheer = false, className }) {
  const ref = useRef(null);
  const h = head ? size : Math.round(size * 1.36);
  useEffect(() => {
    const g = ref.current.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, ref.current.width, ref.current.height);
    const unit = (size * SHARP) / 56;
    if (head) {
      g.setTransform(unit, 0, 0, unit, (size * SHARP) / 2, size * SHARP * 0.6);
      drawCritterHead(g, kind, color, {});
    } else {
      g.setTransform(unit, 0, 0, unit, (size * SHARP) / 2, h * SHARP - 3 * unit);
      drawCritter(g, kind, color, { face: FACING_CAMERA, walk: 0, moving: false, cheer });
    }
  }, [kind, color, size, head, cheer, h]);
  return <canvas ref={ref} width={size * SHARP} height={h * SHARP} style={{ width: size, height: h }} className={className} aria-hidden="true" />;
}
