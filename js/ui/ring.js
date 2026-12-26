// The direction ring: input (pointer, touch, keyboard) and the marks that build up into
// the player's hearing map. SVG coordinates: centre (0, 0), y grows downward.
import { pointToAngle, signedDiff, wrapDeg } from "../angles.js";

const NS = "http://www.w3.org/2000/svg";
const R = 360; // outer lane radius (and the pointer's reach)
const INNER = 120; // innermost lane
const LANES = 40; // one lane per trial, outside in, like tree rings
const HEAD = 70; // clicks inside the head are ignored

const el = (name, attrs = {}, parent) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.appendChild(n);
  return n;
};
const at = (deg, r) => {
  const a = deg * Math.PI / 180;
  return [r * Math.sin(a), -r * Math.cos(a)];
};

export function createRing(svg, { onPick }) {
  svg.textContent = "";
  el("circle", { class: "face", r: R + 110 }, svg);
  for (const r of [INNER - 12, R + 12]) el("circle", { class: "band", r }, svg);
  for (let d = 0; d < 360; d += 15) {
    const major = d % 90 === 0;
    const [x1, y1] = at(d, R + (major ? 22 : 32));
    const [x2, y2] = at(d, R + 46);
    el("line", { class: "tick" + (major ? " major" : ""), x1, y1, x2, y2 }, svg);
  }
  for (const [d, text] of [[0, "AHEAD"], [90, "RIGHT"], [180, "BEHIND"], [270, "LEFT"]]) {
    const [x, y] = at(d, R + 80);
    el("text", { class: "label", x, y }, svg).textContent = text;
  }
  el("circle", { class: "listen", r: 80 }, svg);
  const marks = el("g", { class: "marks" }, svg);
  // Top-down head: nose points ahead (up), ears left and right.
  const head = el("g", { class: "head-g", "aria-hidden": "true" }, svg);
  el("ellipse", { class: "ear", cx: -HEAD - 4, cy: 0, rx: 12, ry: 22 }, head);
  el("ellipse", { class: "ear", cx: HEAD + 4, cy: 0, rx: 12, ry: 22 }, head);
  el("circle", { class: "head", r: HEAD }, head);
  el("path", { class: "nose", d: `M -14 ${-HEAD + 6} L 0 ${-HEAD - 22} L 14 ${-HEAD + 6} Z` }, head);
  const pointer = el("g", { class: "pointer-g", visibility: "hidden" }, svg);
  const pLine = el("line", { class: "pointer", x1: 0, y1: 0, x2: 0, y2: 0 }, pointer);
  const pDot = el("circle", { class: "pointer-dot", r: 16 }, pointer);

  let enabled = false;
  let aim = 0;

  function local(evt) {
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX; pt.y = evt.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }
  function setPointer(deg) {
    if (deg == null) { pointer.setAttribute("visibility", "hidden"); return; }
    const [x1, y1] = at(deg, HEAD + 30);
    const [x2, y2] = at(deg, R);
    pLine.setAttribute("x1", x1); pLine.setAttribute("y1", y1);
    pLine.setAttribute("x2", x2); pLine.setAttribute("y2", y2);
    pDot.setAttribute("cx", x2); pDot.setAttribute("cy", y2);
    pointer.setAttribute("visibility", "visible");
  }
  function angleFrom(evt) {
    const p = local(evt);
    return Math.hypot(p.x, p.y) < HEAD ? null : Math.round(pointToAngle(p.x, p.y));
  }

  svg.addEventListener("pointermove", e => {
    if (!enabled || e.pointerType === "touch") return;
    const a = angleFrom(e);
    if (a != null) { aim = a; setPointer(a); }
  });
  svg.addEventListener("pointerleave", () => { if (enabled) setPointer(null); });
  svg.addEventListener("pointerdown", e => {
    if (!enabled) return;
    const a = angleFrom(e);
    if (a == null) return;
    e.preventDefault();
    aim = a;
    onPick(a);
  });
  svg.addEventListener("keydown", e => {
    if (!enabled) return;
    const step = e.shiftKey ? 5 : 15;
    if (e.key === "ArrowLeft") aim = wrapDeg(aim - step);
    else if (e.key === "ArrowRight") aim = wrapDeg(aim + step);
    else if (e.key === "ArrowUp") aim = 0;
    else if (e.key === "ArrowDown") aim = 180;
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(aim); return; }
    else return;
    e.preventDefault();
    setPointer(aim);
  });

  function arcPath(from, to, r) {
    const d = signedDiff(to, from);
    const [x1, y1] = at(from, r);
    const [x2, y2] = at(from + d, r);
    return `M ${x1} ${y1} A ${r} ${r} 0 0 ${d >= 0 ? 1 : 0} ${x2} ${y2}`;
  }

  return {
    setEnabled(on) {
      enabled = on;
      svg.classList.toggle("armed", on);
      if (!on) setPointer(null);
    },
    setListening(on) { svg.classList.toggle("listening", on); },
    focus() { svg.focus({ preventScroll: true }); },
    /** Draw one answer: the true direction, the guess, and the arc of error between them. */
    addMark({ truth, guess, grade, mixup }) {
      marks.querySelectorAll(".mark.fresh").forEach(m => { m.classList.remove("fresh"); m.classList.add("old"); });
      const lane = marks.childElementCount;
      const r = R - (Math.min(lane, LANES - 1) * (R - INNER)) / (LANES - 1);
      const g = el("g", { class: `mark fresh g-${grade}${mixup ? " mixup" : ""}` }, marks);
      el("path", { class: "err", d: arcPath(truth, guess, r) }, g);
      const [tx, ty] = at(truth, r);
      const [gx, gy] = at(guess, r);
      el("circle", { class: "guess", cx: gx, cy: gy, r: 5.5 }, g);
      el("circle", { class: "truth", cx: tx, cy: ty, r: 5.5 }, g);
    },
    clearMarks() { marks.textContent = ""; },
    /** Mark every answer as settled (used on the results screen). */
    settle() { marks.querySelectorAll(".mark").forEach(m => { m.classList.remove("fresh", "old"); }); },
    setPointer,
  };
}
