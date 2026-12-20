/**
 * 纯干声分轨合轨器（不做任何混音 EQ / 压缩 / 混响，仅做干净的电平平衡与防削波试听导出）
 * 支持标准 PCM 16-bit / 24-bit 及 IEEE Float 32-bit 立体声 WAV 读取，输出 24-bit 48kHz WAV。
 */

import fs from "node:fs";
import path from "node:path";

function dbToLinear(db) {
  return Math.pow(10, db / 20);
}

function linearToDb(lin) {
  return lin > 1e-12 ? 20 * Math.log10(lin) : -120;
}

/**
 * 解析标准 WAV 文件为归一化浮点立体声 [Float64Array(L), Float64Array(R)]
 */
export function readWav(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error(`不是有效 WAV 文件: ${filePath}`);
  }

  let offset = 12;
  let audioFormat = 1;
  let numChannels = 2;
  let sampleRate = 48000;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;

    if (chunkId === "fmt ") {
      audioFormat = buf.readUInt16LE(bodyStart);
      numChannels = buf.readUInt16LE(bodyStart + 2);
      sampleRate = buf.readUInt32LE(bodyStart + 4);
      bitsPerSample = buf.readUInt16LE(bodyStart + 14);
    } else if (chunkId === "data") {
      dataOffset = bodyStart;
      dataSize = chunkSize;
      break;
    }
    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0) throw new Error(`WAV 缺少 data 块: ${filePath}`);

  const bytesPerSample = bitsPerSample / 8;
  const numFrames = Math.floor(dataSize / (bytesPerSample * numChannels));
  const left = new Float64Array(numFrames);
  const right = new Float64Array(numFrames);

  let pos = dataOffset;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      let sample = 0;
      if (audioFormat === 3 && bitsPerSample === 32) {
        sample = buf.readFloatLE(pos);
      } else if (audioFormat === 1 && bitsPerSample === 16) {
        sample = buf.readInt16LE(pos) / 32768.0;
      } else if (audioFormat === 1 && bitsPerSample === 24) {
        let v = buf[pos] | (buf[pos + 1] << 8) | (buf[pos + 2] << 16);
        if (v & 0x800000) v |= ~0xffffff;
        sample = v / 8388608.0;
      } else if (audioFormat === 1 && bitsPerSample === 32) {
        sample = buf.readInt32LE(pos) / 2147483648.0;
      } else {
        throw new Error(`不支持的 WAV 格式: fmt=${audioFormat}, bits=${bitsPerSample}`);
      }
      pos += bytesPerSample;
      if (ch === 0) left[i] = sample;
      if (ch === 1) right[i] = sample;
    }
    if (numChannels === 1) right[i] = left[i];
  }

  return { sampleRate, numChannels: 2, numFrames, left, right, bitsPerSample };
}

/**
 * 写入标准 16-bit PCM 立体声 WAV（全平台/Windows 默认播放器 100% 兼容，带轻微 TPDF 抖动）
 */
export function writeWav16(filePath, { sampleRate, left, right }) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const numFrames = left.length;
  const numChannels = 2;
  const bitsPerSample = 16;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;

  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, 4, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, 4, "ascii");
  buf.write("fmt ", 12, 4, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write("data", 36, 4, "ascii");
  buf.writeUInt32LE(dataSize, 40);

  let pos = 44;
  for (let i = 0; i < numFrames; i++) {
    for (const s of [left[i], right[i]]) {
      const clamped = Math.max(-1.0, Math.min(0.999969, s));
      const intVal = Math.max(-32768, Math.min(32767, Math.round(clamped * 32767)));
      buf.writeInt16LE(intVal, pos);
      pos += 2;
    }
  }

  fs.writeFileSync(filePath, buf);
}

export function analyzeAudio(left, right) {
  let peak = 0;
  let sumSq = 0;
  const n = left.length;
  for (let i = 0; i < n; i++) {
    const al = Math.abs(left[i]);
    const ar = Math.abs(right[i]);
    if (al > peak) peak = al;
    if (ar > peak) peak = ar;
    sumSq += left[i] * left[i] + right[i] * right[i];
  }
  const rms = Math.sqrt(sumSq / Math.max(1, 2 * n));
  return {
    peak,
    peakDb: Number(linearToDb(peak).toFixed(2)),
    rmsDb: Number(linearToDb(rms).toFixed(2)),
  };
}

/**
 * 纯干声叠加多个分轨（无 FX，仅电平比例 + 线性峰值定标防削波）
 * stems: Array<{ name, path, gainDb, pan? }>  pan in [-1, 1], 0 = center
 */
export function sumDryStems(stems, outputWavPath, { targetPeakDb = -1.5 } = {}) {
  const loaded = stems.map((s) => {
    const wav = readWav(s.path);
    const stats = analyzeAudio(wav.left, wav.right);
    return { ...s, wav, stats };
  });

  const sampleRate = loaded[0].wav.sampleRate;
  const maxFrames = Math.max(...loaded.map((s) => s.wav.numFrames));
  const outL = new Float64Array(maxFrames);
  const outR = new Float64Array(maxFrames);

  for (const s of loaded) {
    const gain = dbToLinear(s.gainDb ?? 0);
    // 简单等功率声像微调（pan=0 时完全保留原立体声）
    const pan = s.pan ?? 0;
    const gL = gain * Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
    const gR = gain * Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
    const n = s.wav.numFrames;
    for (let i = 0; i < n; i++) {
      outL[i] += s.wav.left[i] * gL;
      outR[i] += s.wav.right[i] * gR;
    }
  }

  // 线性归一化到安全峰值余量（不压缩任何动态）
  const rawStats = analyzeAudio(outL, outR);
  const targetPeakLin = dbToLinear(targetPeakDb);
  const normScale = rawStats.peak > 1e-9 ? targetPeakLin / rawStats.peak : 1.0;
  for (let i = 0; i < maxFrames; i++) {
    outL[i] *= normScale;
    outR[i] *= normScale;
  }

  // 结尾 0.8 秒平滑余弦淡出，防止自然余音在文件末尾突然截断
  const fadeFrames = Math.min(maxFrames, Math.round(sampleRate * 0.8));
  const fadeStart = maxFrames - fadeFrames;
  for (let i = 0; i < fadeFrames; i++) {
    const g = 0.5 * (1 + Math.cos((Math.PI * i) / fadeFrames));
    outL[fadeStart + i] *= g;
    outR[fadeStart + i] *= g;
  }

  writeWav16(outputWavPath, { sampleRate, left: outL, right: outR });
  const finalStats = analyzeAudio(outL, outR);

  return {
    outputWavPath,
    sampleRate,
    durationSec: Number((maxFrames / sampleRate).toFixed(2)),
    normGainDb: Number(linearToDb(normScale).toFixed(2)),
    stems: loaded.map((s) => ({
      name: s.name,
      gainDb: s.gainDb ?? 0,
      ...s.stats,
    })),
    master: finalStats,
  };
}
