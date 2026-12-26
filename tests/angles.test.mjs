import { test } from "node:test";
import assert from "node:assert/strict";
import {
  wrapDeg, signedDiff, absError, mirrorFrontBack, isFrontBackMixup, pointToAngle, angleToVector,
} from "../js/angles.js";

// Convention: 0 = straight ahead, 90 = right, 180 = behind, 270 = left (clockwise from above).

test("wrapDeg keeps angles in [0, 360)", () => {
  assert.equal(wrapDeg(0), 0);
  assert.equal(wrapDeg(360), 0);
  assert.equal(wrapDeg(-90), 270);
  assert.equal(wrapDeg(725), 5);
});

test("signedDiff is the shortest turn from truth to guess, in (-180, 180]", () => {
  assert.equal(signedDiff(10, 350), 20);
  assert.equal(signedDiff(350, 10), -20);
  assert.equal(signedDiff(180, 0), 180);
  assert.equal(signedDiff(0, 180), 180);
  assert.equal(absError(90, 270), 180);
  assert.equal(absError(45, 40), 5);
});

test("mirrorFrontBack reflects across the left-right axis", () => {
  assert.equal(mirrorFrontBack(0), 180);
  assert.equal(mirrorFrontBack(30), 150);
  assert.equal(mirrorFrontBack(200), 340);
  assert.equal(mirrorFrontBack(90), 90);
});

test("a guess near the mirror image counts as a front/back mix-up", () => {
  assert.equal(isFrontBackMixup(150, 30), true); // sound ahead-right, heard behind-right
  assert.equal(isFrontBackMixup(20, 165), true); // sound behind, heard ahead
  assert.equal(isFrontBackMixup(35, 30), false); // correct
  assert.equal(isFrontBackMixup(300, 30), false); // wrong, but not a mirror error
});

test("no mix-up is possible for sounds near pure left or right", () => {
  // Mirror of 80 is 100: too close to tell a mix-up from a near miss.
  assert.equal(isFrontBackMixup(100, 80), false);
  assert.equal(isFrontBackMixup(260, 280), false);
});

test("pointToAngle maps screen offsets (y grows downward) to compass angles", () => {
  assert.equal(pointToAngle(0, -10), 0);
  assert.equal(pointToAngle(10, 0), 90);
  assert.equal(pointToAngle(0, 10), 180);
  assert.equal(pointToAngle(-10, 0), 270);
  assert.ok(Math.abs(pointToAngle(10, -10) - 45) < 1e-9);
});

test("angleToVector gives Web Audio coordinates (listener faces -z, right is +x)", () => {
  const close = (a, b) => Math.abs(a - b) < 1e-9;
  let v = angleToVector(0, 2);
  assert.ok(close(v.x, 0) && close(v.z, -2) && v.y === 0);
  v = angleToVector(90, 1);
  assert.ok(close(v.x, 1) && close(v.z, 0));
  v = angleToVector(180, 1);
  assert.ok(close(v.x, 0) && close(v.z, 1));
});
