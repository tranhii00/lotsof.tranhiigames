// Games played alone whose column is at most 620px wide. Beside it a wide screen has room for a note (see
// RoomCall.module.css); in the wider games the note stays below the bar, where it only hides the title.
const NARROW = new Set(['2048', 'kem', 'jungle', 'walls']);

export const noteBeside = (solo) => NARROW.has(solo);
