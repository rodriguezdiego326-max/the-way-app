import { encoderHealth } from "../../../shared/churchEncoderHealth.ts";

function eq(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error("unexpected encoder status: " + String(actual));
}
const expectedSource = "church-feed-disposable-test";
Deno.test("ingress publishing state and exact unmuted audio track must both be present", () => {
  const active = [{ identity: expectedSource, tracks: [{ type: 0, muted: false }] }];
  for (const status of [0, 4]) eq(encoderHealth(status, active, expectedSource), "waiting");
  eq(encoderHealth(1, active, expectedSource), "buffering");
  eq(encoderHealth(2, active, expectedSource), "audio_track");
  eq(encoderHealth(2, [{ identity: expectedSource, tracks: [{ type: 1 }] }], expectedSource), "no_audio");
  eq(encoderHealth(2, [{ identity: expectedSource, tracks: [{ type: 0, muted: true }] }], expectedSource), "no_audio");
  eq(encoderHealth(2, [{ identity: "different-church-publisher", tracks: [{ type: 0 }] }], expectedSource), "no_audio");
  eq(encoderHealth(3, active, expectedSource), "unavailable");
  eq(encoderHealth(undefined, active, expectedSource), "unavailable");
});
