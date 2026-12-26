// Direction math for Earshot. Pure functions, no browser APIs.
// Convention: degrees clockwise seen from above, 0 = straight ahead, 90 = right,
// 180 = behind, 270 = left.

const DEG = Math.PI / 180;

/** Wrap any angle into [0, 360). */
export function wrapDeg(a) {
  const w = ((a % 360) + 360) % 360;
  return w === 0 ? 0 : w; // no -0
}

/** Shortest turn from truth to guess, in (-180, 180]. Positive means the guess is clockwise. */
export function signedDiff(guess, truth) {
  const d = wrapDeg(guess - truth);
  return d > 180 ? d - 360 : d;
}

/** Unsigned angular error in [0, 180]. */
export function absError(guess, truth) {
  return Math.abs(signedDiff(guess, truth));
}

/** Reflect a direction across the left-right axis: ahead-right (30) <-> behind-right (150). */
export function mirrorFrontBack(a) {
  return wrapDeg(180 - a);
}

/**
 * True when a wrong guess sits near the front/back mirror image of the true direction.
 * This is the classic headphone localization error. Directions close to pure left or
 * right are excluded, because there the mirror image is too close to the truth to tell
 * a mix-up from an ordinary near miss.
 */
export function isFrontBackMixup(guess, truth, tolerance = 30) {
  const mirror = mirrorFrontBack(truth);
  if (absError(mirror, truth) <= 2 * tolerance) return false;
  return absError(guess, mirror) <= tolerance && absError(guess, truth) > tolerance;
}

/** Screen offset from the ring centre (y grows downward) to a compass angle. */
export function pointToAngle(dx, dy) {
  return wrapDeg(Math.atan2(dx, -dy) / DEG);
}

/** Compass angle to a Web Audio position. The listener faces -z and +x is to the right. */
export function angleToVector(deg, radius = 1) {
  return { x: radius * Math.sin(deg * DEG), y: 0, z: -radius * Math.cos(deg * DEG) };
}
