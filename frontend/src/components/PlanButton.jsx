import { useState } from 'react';
import { useAccount } from '../utils/account';
import FriendsSheet from './FriendsSheet';

/** Straight to a new date with the people who are here. Only for people who are signed in. */
export default function PlanButton({ className }) {
  const { status } = useAccount();
  const [open, setOpen] = useState(false);
  if (status !== 'in') return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <span aria-hidden="true">📅</span> Hẹn ván sau
      </button>
      {open && <FriendsSheet planning onClose={() => setOpen(false)} />}
    </>
  );
}
