import { useCallback, useEffect, useRef, useState } from 'react';

export const inviteUrl = (roomId) => `${window.location.origin}/?room=${roomId}`;

/** Typed where the code of a room goes, it opens the owner's page. No secret: the server decides who may see anything. */
export const isAdminCode = (code) => code === '00';

/** Accepts a bare code as well as a whole invite link. */
export function extractRoomCode(raw) {
  const str = String(raw || '').trim();
  const fromUrl = str.match(/[?&]room=([A-Za-z0-9]{6})/i);
  if (fromUrl) return fromUrl[1].toUpperCase();
  return str.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Blocked, or a page without https: the old way still works there
  }
  const el = document.createElement('textarea');
  el.value = text;
  el.setAttribute('readonly', '');
  el.style.position = 'fixed';
  el.style.opacity = '0';
  document.body.appendChild(el);
  el.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    // ignore
  }
  el.remove();
  return ok;
}

// Phones have a proper share sheet (Zalo, Messenger...); on a laptop copying is what people expect
const hasShareSheet = () => typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches;

/** Hands a text to Zalo, Messenger... on a phone, otherwise copies it: 'shared' | 'copied' | 'failed' | 'closed' */
export async function shareText(text) {
  if (hasShareSheet()) {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'closed';
    }
  }
  return (await copyText(text)) ? 'copied' : 'failed';
}

/** done: 'link' | 'code' | 'failed' for a moment after copying, otherwise null. */
export function useInvite(roomId) {
  const [done, setDone] = useState(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(async (kind, text) => {
    const ok = await copyText(text);
    clearTimeout(timer.current);
    setDone(ok ? kind : 'failed');
    timer.current = setTimeout(() => setDone(null), 2000);
  }, []);

  const send = useCallback(async () => {
    const url = inviteUrl(roomId);
    if (hasShareSheet()) {
      try {
        await navigator.share({ title: 'Đấu Trường Mini', text: `Vào chơi chung nha! Mã phòng: ${roomId}`, url });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return; // Closed the share sheet on purpose
      }
    }
    copy('link', url);
  }, [copy, roomId]);

  return { done, send, copyLink: () => copy('link', inviteUrl(roomId)), copyCode: () => copy('code', roomId) };
}
