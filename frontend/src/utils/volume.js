/** A volume (0 to 100) saved on this device. Merely touching localStorage throws where the browser blocks it. */
export function loadVolume(key, fallback) {
  try {
    const saved = Number(localStorage.getItem(key) ?? fallback);
    return Number.isFinite(saved) ? Math.max(0, Math.min(100, saved)) : fallback;
  } catch {
    return fallback;
  }
}
