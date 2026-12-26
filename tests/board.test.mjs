import { test } from "node:test";
import assert from "node:assert/strict";
import { dayKey, cleanInitials, qualifies, insertScore, createStore, BOARD_SIZE } from "../js/board.js";

test("dayKey uses the local calendar date", () => {
  assert.equal(dayKey(new Date(2027, 0, 5, 23, 59)), "2027-01-05");
  assert.equal(dayKey(new Date(2026, 11, 31, 0, 1)), "2026-12-31");
});

test("cleanInitials keeps up to three letters and digits, upper case", () => {
  assert.equal(cleanInitials("ab"), "AB");
  assert.equal(cleanInitials(" x-y_z9 "), "XYZ");
  assert.equal(cleanInitials("q1w2"), "Q1W");
  assert.equal(cleanInitials("!!"), "");
});

test("insertScore keeps the board sorted, capped, and reports the rank", () => {
  let board = [];
  for (let i = 0; i < BOARD_SIZE; i++) ({ board } = insertScore(board, { initials: "P" + i, score: (i + 1) * 100, at: i }));
  assert.equal(board.length, BOARD_SIZE);
  assert.equal(board[0].score, BOARD_SIZE * 100);
  const res = insertScore(board, { initials: "NEW", score: 550, at: 99 });
  assert.equal(res.rank, 6);
  assert.equal(res.board.length, BOARD_SIZE);
  assert.equal(res.board.at(-1).score, 200);
  const low = insertScore(res.board, { initials: "LOW", score: 50, at: 100 });
  assert.equal(low.rank, null);
  assert.deepEqual(low.board, res.board);
});

test("ties go to the earlier score", () => {
  let { board } = insertScore([], { initials: "AAA", score: 300, at: 1 });
  const res = insertScore(board, { initials: "BBB", score: 300, at: 2 });
  assert.equal(res.board[0].initials, "AAA");
  assert.equal(res.rank, 2);
});

test("qualifies matches insertScore", () => {
  const full = Array.from({ length: BOARD_SIZE }, (_, i) => ({ initials: "X", score: 1000 - i * 10, at: i }));
  assert.equal(qualifies(full, 915), true);
  assert.equal(qualifies(full, 910), false); // equal to the last place loses the tie
  assert.equal(qualifies(full, 905), false);
  assert.equal(qualifies([], 0), true);
});

function memoryStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}

test("store saves per day, survives bad data, and notifies subscribers", () => {
  const storage = memoryStorage();
  const sent = [];
  const listeners = [];
  const channel = { postMessage: msg => { sent.push(msg); }, addEventListener: (_, fn) => listeners.push(fn) };
  const store = createStore({ storage, channel });
  const seen = [];
  store.subscribe(day => seen.push(day));

  assert.deepEqual(store.load("2027-01-05"), []);
  const res = store.add("2027-01-05", { initials: "abc", score: 420, at: 5 });
  assert.equal(res.rank, 1);
  assert.equal(store.load("2027-01-05")[0].initials, "ABC");
  assert.deepEqual(store.load("2027-01-06"), []);
  assert.deepEqual(sent.at(-1), { type: "board", day: "2027-01-05" });

  listeners.forEach(fn => fn({ data: { type: "board", day: "2027-01-05" } }));
  assert.deepEqual(seen, ["2027-01-05"]);

  storage.setItem("earshot.board.2027-01-07", "{not json");
  assert.deepEqual(store.load("2027-01-07"), []);

  store.reset("2027-01-05");
  assert.deepEqual(store.load("2027-01-05"), []);
});
