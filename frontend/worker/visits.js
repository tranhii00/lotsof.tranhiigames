// When people with an account came and went. Lives in the storage of the friends hub, so it costs nothing of the daily
// quota of the accounts database. Only the owner of the site can read it, and it is gone after 30 days.
export const VISIT_KEEP_MS = 30 * 86_400_000;
export const VISIT_BREAK_MS = 150_000; // Away for less than this (F5, a tunnel, another tab) is still the same visit

export class Visits {
  constructor(sql) {
    this.sql = sql;
    // open: 1 while somebody is here. seen: the last sign of them, and the end of the visit once it is over
    sql('CREATE TABLE IF NOT EXISTS visits (id INTEGER PRIMARY KEY, pub TEXT NOT NULL, came INTEGER NOT NULL, seen INTEGER NOT NULL, open INTEGER NOT NULL)');
    sql('CREATE INDEX IF NOT EXISTS visits_pub ON visits (pub, came)');
  }

  /** heard: the last sign of this person before now, as far as anybody knows. */
  arrive(pub, now, heard = 0) {
    const last = this.sql('SELECT id, seen, open FROM visits WHERE pub = ? ORDER BY came DESC LIMIT 1', pub)[0];
    if (last) {
      const seen = last.open ? Math.max(last.seen, Math.min(heard, now)) : last.seen;
      if (now - seen <= VISIT_BREAK_MS) {
        this.sql('UPDATE visits SET seen = ?, open = 1 WHERE id = ?', now, last.id);
        return;
      }
      if (last.open) this.sql('UPDATE visits SET seen = ?, open = 0 WHERE id = ?', seen, last.id); // The connection broke without a word
    }
    this.sql('INSERT INTO visits (pub, came, seen, open) VALUES (?, ?, ?, 1)', pub, now, now);
  }

  leave(pub, when) {
    this.sql('UPDATE visits SET seen = MAX(seen, ?), open = 0 WHERE pub = ? AND open = 1', when, pub);
  }

  forget(pub) {
    this.sql('DELETE FROM visits WHERE pub = ?', pub);
  }

  purge(now) {
    this.sql('DELETE FROM visits WHERE open = 0 AND seen <= ?', now - VISIT_KEEP_MS);
  }

  /** When the next one is old enough to go, or null. */
  nextPurge() {
    const first = this.sql('SELECT MIN(seen) AS seen FROM visits WHERE open = 0')[0]?.seen;
    return first ? first + VISIT_KEEP_MS : null;
  }

  /** { [pub]: { came, seen } } of everybody's last visit. */
  latest() {
    return Object.fromEntries(this.sql('SELECT pub, MAX(came) AS came, MAX(seen) AS seen FROM visits GROUP BY pub').map(({ pub, ...v }) => [pub, v]));
  }

  of(pub) {
    return this.sql('SELECT came, seen, open FROM visits WHERE pub = ? ORDER BY came DESC LIMIT 200', pub);
  }
}
