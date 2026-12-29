import { useState } from 'react';
import { sanitizeAvatar } from '../constants';
import { useAccount } from '../utils/account';
import AccountSheet from './AccountSheet';

/** Opens my own page. Only for people who are signed in. */
export default function AccountButton({ className }) {
  const { status, user } = useAccount();
  const [open, setOpen] = useState(false);
  if (status !== 'in') return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <span aria-hidden="true">{sanitizeAvatar({ id: user.avatar }).emoji}</span> Hồ sơ
      </button>
      {open && <AccountSheet onClose={() => setOpen(false)} />}
    </>
  );
}
