import { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import { sanitizeAvatar } from '../constants';
import styles from './WaitingScreen.module.css';

async function copyTextSafe(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export default function WaitingScreen({ myName, myAvatar, roomId, notice, onCancel }) {
  const [copiedType, setCopiedType] = useState(null); // 'id' | 'link' | null
  const [qrSvg, setQrSvg] = useState('');
  const [showQr, setShowQr] = useState(false);

  const av = sanitizeAvatar(myAvatar);
  const inviteUrl = `${window.location.origin}/?room=${roomId}`;
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(() => {
    let active = true;
    QRCode.toString(inviteUrl, {
      type: 'svg',
      margin: 1,
      width: 180,
      color: { dark: '#f1f5f9', light: '#00000000' },
    })
      .then((svg) => {
        if (active) setQrSvg(svg);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [inviteUrl]);

  const handleCopy = async (type, value) => {
    const ok = await copyTextSafe(value);
    if (ok) {
      setCopiedType(type);
      setTimeout(() => setCopiedType((cur) => (cur === type ? null : cur)), 2000);
    }
  };

  const handleShare = async () => {
    try {
      await navigator.share({
        title: 'Đấu Trường Mini — Mời bạn vào phòng!',
        text: `${myName || 'Mình'} mời bạn chơi game! Mã phòng: ${roomId}`,
        url: inviteUrl,
      });
    } catch {
      // user cancelled
    }
  };

  return (
    <div className={styles.screen}>
      <div className={styles.card}>
        <div className={styles.statusPill}>
          <span className={styles.pulseDot} aria-hidden="true" />
          <span>Đang chờ bạn bè tham gia (2–4 người)</span>
        </div>

        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        )}

        <div className={styles.hostBadge}>
          <span className={styles.avatar} style={{ background: av.color }} aria-hidden="true">
            {av.emoji}
          </span>
          <div className={styles.hostMeta}>
            <span className={styles.hostName}>{myName || 'Chủ phòng'}</span>
            <span className={styles.hostRole}>Chủ phòng</span>
          </div>
        </div>

        <div className={styles.codeSection}>
          <span className={styles.sectionLabel}>Mã phòng của bạn</span>
          <div className={`${styles.codeValue} tabular-nums`}>{roomId}</div>
          <div className={styles.urlPreview} title={inviteUrl}>
            {inviteUrl}
          </div>
        </div>

        <div className={styles.actionsGrid}>
          <button
            type="button"
            className={`${styles.copyBtn} ${copiedType === 'id' ? styles.copied : ''}`}
            onClick={() => handleCopy('id', roomId)}
          >
            {copiedType === 'id' ? 'Đã sao chép mã' : 'Copy mã phòng'}
          </button>

          <button
            type="button"
            className={`${styles.copyBtn} ${styles.linkBtn} ${copiedType === 'link' ? styles.copied : ''}`}
            onClick={() => handleCopy('link', inviteUrl)}
          >
            {copiedType === 'link' ? 'Đã sao chép link' : 'Copy link mời'}
          </button>
        </div>

        <div className={styles.secondaryRow}>
          {canNativeShare && (
            <button type="button" className={styles.utilBtn} onClick={handleShare}>
              Chia sẻ nhanh
            </button>
          )}
          <button
            type="button"
            className={styles.utilBtn}
            onClick={() => setShowQr((v) => !v)}
            aria-expanded={showQr}
          >
            {showQr ? 'Ẩn mã QR' : 'Hiện mã QR'}
          </button>
        </div>

        {showQr && qrSvg && (
          <div className={styles.qrBox}>
            <div
              className={styles.qrSvg}
              dangerouslySetInnerHTML={{ __html: qrSvg }}
              aria-label={`Mã QR vào phòng ${roomId}`}
            />
            <span className={styles.qrHint}>Quét bằng điện thoại để vào thẳng phòng</span>
          </div>
        )}

        <button type="button" className={styles.cancelBtn} onClick={onCancel}>
          Hủy phòng & quay lại
        </button>
      </div>
    </div>
  );
}
