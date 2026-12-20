/**
 * SFZ 零 DAW 渲染器：调用 assets/bin/sfizz_render.exe 将 MIDI 渲染为纯干声分轨 WAV
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export function renderSfzToWav({
  sfizzBin,
  sfzPath,
  midiPath,
  wavPath,
  sampleRate = 48000,
  quality = 2,
  polyphony = 128,
}) {
  fs.mkdirSync(path.dirname(wavPath), { recursive: true });

  const args = [
    "--sfz", path.resolve(sfzPath),
    "--midi", path.resolve(midiPath),
    "--wav", path.resolve(wavPath),
    "-s", String(sampleRate),
    "-q", String(quality),
    "-p", String(polyphony),
    "--use-eot",
  ];

  const t0 = Date.now();
  execFileSync(path.resolve(sfizzBin), args, {
    stdio: ["ignore", "inherit", "inherit"],
  });
  const elapsedMs = Date.now() - t0;
  const stat = fs.statSync(wavPath);
  return { wavPath, bytes: stat.size, elapsedMs };
}
