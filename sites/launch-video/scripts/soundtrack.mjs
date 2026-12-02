import { mkdir, writeFile } from "node:fs/promises";

const sampleRate = 48_000;

const duration = 18;

const samples = sampleRate * duration;

const left = new Float64Array(samples);

const right = new Float64Array(samples);

let randomState = 28_041;

const noise = () => {
  randomState = Math.imul(randomState ^ (randomState >>> 16), 0x4_5d_9f_3b);

  return (randomState >>> 0) / 2_147_483_648 - 1;
};

const add = (start, length, amplitude, signal, pan = 0) => {
  const offset = Math.floor(start * sampleRate);

  const count = Math.min(Math.ceil(length * sampleRate), samples - offset);

  for (let index = 0; index < count; index++) {
    const time = index / sampleRate;

    const value = signal(time, index) * amplitude;

    left[offset + index] += value * Math.sqrt((1 - pan) / 2);
    right[offset + index] += value * Math.sqrt((1 + pan) / 2);
  }
};

const kick = (time, strength = 1) =>
  add(
    time,
    0.42,
    0.67 * strength,
    (t) =>
      Math.sin(2 * Math.PI * (48 * t + 85 * 0.035 * (1 - Math.exp(-t / 0.035)))) *
      Math.exp(-t * 13),
  );

const snare = (time) =>
  add(
    time,
    0.17,
    0.22,
    (t) => (noise() * 0.7 + Math.sin(t * 2 * Math.PI * 185) * 0.3) * Math.exp(-t * 24),
  );

const hat = (time, open = false, pan = 0.25) =>
  add(
    time,
    open ? 0.14 : 0.05,
    open ? 0.055 : 0.035,
    (t) => noise() * Math.exp(-t * (open ? 32 : 95)),
    pan,
  );

const pluck = (time, frequency, length, amplitude, pan = 0) =>
  add(
    time,
    length,
    amplitude,
    (t) => {
      const tone =
        Math.sin(2 * Math.PI * frequency * t) +
        0.27 * Math.sin(2 * Math.PI * frequency * 2 * t) +
        0.09 * Math.sin(2 * Math.PI * frequency * 3 * t);

      return tone * Math.min(1, t * 150) * Math.exp(-t * 7);
    },
    pan,
  );

const sweep = (time, length, amplitude, reverse = false) => {
  let previous = 0;

  add(
    time,
    length,
    amplitude,
    (t) => {
      const progress = t / length;

      const envelope = Math.sin(Math.PI * progress) ** 2;

      previous += (noise() - previous) * (reverse ? 0.6 - progress * 0.5 : 0.05 + progress * 0.6);

      return previous * envelope;
    },
    -0.15,
  );
};

const bassNotes = [73.416, 73.416, 87.307, 65.406, 73.416, 110, 98, 65.406];

for (let beat = 0; beat < 30; beat++) {
  const time = beat / 2;

  kick(time, beat % 4 === 0 ? 1 : 0.72);

  if (beat % 2 === 1) {
    snare(time);
  }

  hat(time + 0.25, beat % 4 === 3);
  hat(time + 0.375, false, -0.35);
  pluck(time + 0.02, bassNotes[beat % bassNotes.length], 0.47, 0.19);

  if (beat > 5 && beat % 2 === 0) {
    pluck(
      time + 0.25,
      bassNotes[beat % bassNotes.length] * 4,
      0.34,
      0.055,
      beat % 4 === 0 ? -0.45 : 0.45,
    );
  }
}

for (const time of [0, 3, 5.5, 9.5, 12, 15]) {
  kick(time, 1.18);
  sweep(Math.max(0, time - 0.15), 0.32, 0.19);
}

sweep(1.72, 0.55, 0.48);

for (const time of [2.08, 2.18, 2.28]) {
  add(time, 0.09, 0.1, (t) => noise() * Math.exp(-t * 52), -0.45);
}

sweep(14.55, 0.6, 0.26, true);

for (const [index, frequency] of [146.832, 220, 293.665, 349.228].entries()) {
  pluck(15 + index * 0.085, frequency, 2.8, 0.21, (index - 1.5) * 0.25);
}

for (let i = 0; i < samples; i++) {
  const time = i / sampleRate;

  const fade = Math.min(1, time * 150, Math.max(0, (duration - time) / 0.65));

  left[i] = Math.tanh(left[i] * 1.2) * fade;
  right[i] = Math.tanh(right[i] * 1.2) * fade;
}

let peak = 0;

for (let i = 0; i < samples; i++) {
  peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
}

const wav = Buffer.alloc(44 + samples * 4);

wav.write("RIFF", 0);

wav.writeUInt32LE(wav.length - 8, 4);

wav.write("WAVEfmt ", 8);

wav.writeUInt32LE(16, 16);

wav.writeUInt16LE(1, 20);

wav.writeUInt16LE(2, 22);

wav.writeUInt32LE(sampleRate, 24);

wav.writeUInt32LE(sampleRate * 4, 28);

wav.writeUInt16LE(4, 32);

wav.writeUInt16LE(16, 34);

wav.write("data", 36);

wav.writeUInt32LE(samples * 4, 40);

for (let i = 0; i < samples; i++) {
  wav.writeInt16LE(Math.round((left[i] / peak) * 28_500), 44 + i * 4);
  wav.writeInt16LE(Math.round((right[i] / peak) * 28_500), 46 + i * 4);
}

await mkdir(new URL("../public/audio/", import.meta.url), { recursive: true });

await writeFile(new URL("../public/audio/podstead-launch.wav", import.meta.url), wav);

process.stdout.write("Created original 18-second stereo soundtrack.\n");
