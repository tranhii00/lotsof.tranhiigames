import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { inviteUrl, useInvite } from '../utils/invite';
import styles from './InviteBar.module.css';

/** The room code and every way to hand it to a friend. */
export default function InviteBar({ roomId, qrOpen = false }) {
  const { done, send, copyCode } = useInvite(roomId);
  const [showQr, setShowQr] = useState(qrOpen);
  const [qr, setQr] = useState('');

  useEffect(() => {
    if (!showQr) return undefined;
    let active = true;
    QRCode.toString(inviteUrl(roomId), { type: 'svg', margin: 1, color: { dark: '#16102e', light: '#ffffff' } })
      .then((svg) => active && setQr(svg))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [roomId, showQr]);

  return (
    <div className={styles.box}>
      <div className={styles.row}>
        <button type="button" className={styles.code} onClick={copyCode} title="Chép mã phòng" aria-label={`Mã phòng ${roomId}, bấm để chép`}>
          <span className={styles.label}>{done === 'code' ? 'Đã chép mã' : 'Mã phòng'}</span>
          <strong className="tabular-nums">{roomId}</strong>
        </button>
        <button type="button" className={styles.send} onClick={send}>
          {done === 'link' ? 'Đã chép link' : done === 'failed' ? 'Không chép được' : 'Gửi link mời'}
        </button>
        <button type="button" className={styles.qrBtn} onClick={() => setShowQr((v) => !v)} aria-expanded={showQr}>
          {showQr ? 'Ẩn QR' : 'Mã QR'}
        </button>
      </div>
      {showQr && qr && (
        <div className={styles.qr}>
          <div className={styles.qrSvg} role="img" aria-label={`Mã QR vào phòng ${roomId}`} dangerouslySetInnerHTML={{ __html: qr }} />
          <span>Quét bằng điện thoại là vào thẳng phòng</span>
        </div>
      )}
    </div>
  );
}
