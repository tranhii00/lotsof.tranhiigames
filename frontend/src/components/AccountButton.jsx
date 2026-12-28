import { useState } from 'react';
import { sanitizeAvatar } from '../constants';
import { useAccount } from '../utils/account';
import AccountSheet from './AccountSheet';
import styles from './AccountSheet.module.css';

/** Opens the account window. Not there at all where accounts are switched off. */
export default function AccountButton({ className = '' }) {
  const { status, user } = useAccount();
  const [open, setOpen] = useState(false);
  if (status === 'off') return null;
  const face = user && sanitizeAvatar({ id: user.avatar });
  return (
    <>
      <button type="button" className={className || styles.open} onClick={() => setOpen(true)}>
        {face ? (
          <>
            <span aria-hidden="true">{face.emoji}</span> Hồ sơ
          </>
        ) : (
          'Lưu tiến trình'
        )}
      </button>
      {open && <AccountSheet onClose={() => setOpen(false)} />}
    </>
  );
}
