// Daily leaderboard. The model is pure; createStore wires it to localStorage and to a
// BroadcastChannel so a second window (the booth's leaderboard monitor) updates live
// without any network.

export const BOARD_SIZE = 10;
const KEY = "earshot.board.";

export function dayKey(date = new Date()) {
  const p = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** Arcade initials: up to three letters or digits, upper case. */
export function cleanInitials(text) {
  return String(text).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
}

const better = (a, b) => b.score - a.score || a.at - b.at;

/** Would this score make the board? A tie with last place does not (earlier score wins). */
export function qualifies(board, score, size = BOARD_SIZE) {
  return board.length < size || score > board[board.length - 1].score;
}

/** Insert an entry. Returns the new board and the 1-based rank, or rank null if it missed. */
export function insertScore(board, entry, size = BOARD_SIZE) {
  if (!qualifies(board, entry.score, size)) return { board, rank: null };
  const next = [...board, entry].sort(better).slice(0, size);
  return { board: next, rank: next.indexOf(entry) + 1 };
}

function parse(raw) {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter(e => e && typeof e.score === "number" && typeof e.initials === "string") : [];
  } catch { return []; }
}

/**
 * storage: a Storage-like object (localStorage). channel: a BroadcastChannel-like object.
 * onStorage: optional (handler) => void to hook the window "storage" event, which fires in
 * other windows when localStorage changes (a second path in case BroadcastChannel is absent).
 */
export function createStore({ storage, channel = null, onStorage = null }) {
  const subs = new Set();
  const notify = day => subs.forEach(fn => fn(day));
  channel?.addEventListener("message", e => { if (e.data?.type === "board") notify(e.data.day); });
  onStorage?.(e => { if (e.key?.startsWith(KEY)) notify(e.key.slice(KEY.length)); });

  const load = day => (storage.getItem(KEY + day) == null ? [] : parse(storage.getItem(KEY + day)));
  const save = (day, board) => {
    storage.setItem(KEY + day, JSON.stringify(board));
    channel?.postMessage({ type: "board", day });
  };

  return {
    load,
    qualifies: (day, score) => qualifies(load(day), score),
    add(day, { initials, score, at }) {
      const res = insertScore(load(day), { initials: cleanInitials(initials) || "???", score, at });
      if (res.rank) save(day, res.board);
      return res;
    },
    reset(day) {
      storage.removeItem(KEY + day);
      channel?.postMessage({ type: "board", day });
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
