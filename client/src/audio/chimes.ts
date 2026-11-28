/**
 * McGraw Tower on the hour: a short change rung down the chime's eight lowest bells (F G A B♭ C D E♭ F, as in
 * activities/games/chimes.ts), a closing cadence, then the hour struck on the low hour bell.
 * Notes are [seconds from start, midi, velocity]; the engine (ambient.ts) schedules them on the audio clock.
 */
export type Note = [number, number, number];

const BELLS = [65, 67, 69, 70, 72, 74, 75, 77];
const HOUR_BELL = 53; // the low F, an octave under the chime's lowest bell

/** The hourly tune + `hour` strikes (12-hour clock). At night (0–6) only the strikes. */
export function hourTune(hour24: number): Note[] {
  const out: Note[] = [];
  let t = 0;
  const night = hour24 < 7;
  if (!night) {
    // rounds: treble to tenor, twice; then a "change" (pairs swapped) and a cadence
    const rounds = [7, 6, 5, 4, 3, 2, 1, 0], change = [6, 7, 4, 5, 2, 3, 0, 1];
    for (const row of [rounds, change, rounds]) { for (const b of row) { out.push([t, BELLS[b], 0.75]); t += 0.34; } t += 0.34; }
    for (const [b, d] of [[4, 0.7], [2, 0.7], [3, 0.7], [0, 1.6]] as const) { out.push([t, BELLS[b], 0.9]); t += d; }
    t += 1.4;
  }
  const n = hour24 % 12 || 12;
  for (let i = 0; i < n; i++) { out.push([t, HOUR_BELL, 1]); t += 2.2; }
  return out;
}

/** A tune from [lane, beats] (activities' concert format) to timed notes. */
export function laneTune(notes: [number, number][], midi: number[], bpm: number): Note[] {
  const out: Note[] = []; let t = 0;
  for (const [lane, beats] of notes) { if (lane >= 0) out.push([t, midi[lane], 0.85]); t += (beats * 60) / bpm; }
  return out;
}

