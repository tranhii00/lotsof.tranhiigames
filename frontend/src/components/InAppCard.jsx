import { useState } from 'react';
import { copyText } from '../utils/invite';
import { outsideUrl } from '../utils/inApp';
import Dialog from './Dialog';
import styles from './AccountSheet.module.css';

/** How to get from an app's own browser into the real one. The steps stay visible: some apps ignore the button. */
function OpenOutside({ app }) {
  const [copied, setCopied] = useState('');
  const url = outsideUrl(window.location.href, app.phone);
  const browser = app.phone === 'ios' ? 'Safari' : app.phone === 'android' ? 'Chrome' : 'trình duyệt';
  return (
    <>
      {url && (
        <a className={styles.main} href={url} target="_top">
          Mở bằng {browser}
        </a>
      )}
      <p className={styles.text}>
        {url ? 'Bấm mà không thấy gì thì chạm' : 'Chạm'} dấu <b>ba chấm</b> ở góc màn hình, chọn <b>Mở bằng trình duyệt</b>. Hoặc chép link rồi dán vào {browser}.
      </p>
      <button type="button" className={styles.quiet} onClick={async () => setCopied((await copyText(window.location.href)) ? 'Đã chép link' : 'Không chép được')}>
        {copied || 'Chép link'}
      </button>
    </>
  );
}

/** Shown first to people who opened the link inside Zalo, Messenger and the like. */
export default function InAppCard({ app, onStay }) {
  return (
    <Dialog className={styles.backdrop} aria-labelledby="in-app-title">
      <div className={styles.sheet}>
        <h2 id="in-app-title">Mở bằng trình duyệt để chơi nha</h2>
        <p className={styles.text}>
          Bạn đang mở game ngay trong {app.app || 'một ứng dụng khác'}. Ở đây không đăng nhập Google được, sao và kỷ lục cũng không theo bạn ra ngoài.
        </p>
        <OpenOutside app={app} />
        <button type="button" className={styles.stay} onClick={onStay}>
          Chơi luôn ở đây
        </button>
      </div>
    </Dialog>
  );
}
