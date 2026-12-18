/** Every interface event that has a sound. */
export const SOUND_IDS = [
  'click',
  'tab',
  'loaded',
  'exported',
  'error',
  'warning',
  'panelOpen',
  'panelClose',
] as const;
/** One interface sound. */
export type SoundId = (typeof SOUND_IDS)[number];

/** Gain that counts as silence: exponential ramps cannot reach 0. */
const SILENT = 0.0001;
/** Seconds between the call and the first scheduled event, so no event lands in the past. */
const LEAD = 0.005;
/** Seconds a source keeps running after its envelope reaches silence. */
const TAIL = 0.02;

interface Bus {
  readonly ctx: AudioContext;
  readonly master: GainNode;
  readonly noise: AudioBuffer;
}

/** One playing sound: the voice helpers schedule into it, and it releases every node once all sources end. */
interface Play {
  readonly ctx: AudioContext;
  /** Context time of the sound's start. */
  readonly t0: number;
  readonly out: AudioNode;
  readonly noise: AudioBuffer;
  node<T extends AudioNode>(node: T): T;
  source(node: AudioScheduledSourceNode, start: number, end: number): void;
}

type Recipe = (play: Play) => void;

/** A filter whose cutoff glides from `from` to `to` Hz over the voice's life. */
interface Sweep {
  readonly type: BiquadFilterType;
  readonly from: number;
  readonly to: number;
  readonly q: number;
}

interface Envelope {
  /** Seconds after the sound's start. */
  readonly at: number;
  /** Seconds from the start of the voice to silence. */
  readonly dur: number;
  readonly gain: number;
  /** Seconds to reach the peak. Short attacks click; a few milliseconds reads as a soft touch. */
  readonly attack?: number;
  readonly filter?: Sweep;
}

interface ToneVoice extends Envelope {
  /** Pitch glide, start and end Hz. */
  readonly freq: readonly [number, number];
  readonly wave?: OscillatorType;
}

type NoiseVoice = Envelope & { readonly filter: Sweep };

let bus: Bus | null = null;

function createBus(): Bus {
  const ctx = new AudioContext();
  // A gentle bus: a soft knee that only catches stacked sounds, and a lowpass that takes the digital edge off.
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.knee.value = 18;
  compressor.ratio.value = 3;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.15;
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 7000;
  tone.Q.value = 0.5;
  const master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(tone).connect(compressor).connect(ctx.destination);
  const noise = ctx.createBuffer(1, Math.round(ctx.sampleRate / 2), ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return { ctx, master, noise };
}

function glide(param: AudioParam, start: number, end: number, from: number, to: number): void {
  param.setValueAtTime(from, start);
  if (from === to) return;
  param.exponentialRampToValueAtTime(to, end);
}

/** The chain a voice's source feeds: an optional swept filter, then an attack-decay envelope into the sound's output. */
function voiceInput(p: Play, v: Envelope): AudioNode {
  const start = p.t0 + v.at;
  const attack = Math.min(v.attack ?? 0.004, v.dur / 3);
  const envelope = p.node(p.ctx.createGain());
  envelope.gain.setValueAtTime(SILENT, start);
  envelope.gain.exponentialRampToValueAtTime(v.gain, start + attack);
  envelope.gain.exponentialRampToValueAtTime(SILENT, start + v.dur);
  envelope.connect(p.out);
  if (!v.filter) return envelope;
  const biquad = p.node(p.ctx.createBiquadFilter());
  biquad.type = v.filter.type;
  biquad.Q.value = v.filter.q;
  glide(biquad.frequency, start, start + v.dur, v.filter.from, v.filter.to);
  biquad.connect(envelope);
  return biquad;
}

function tone(p: Play, v: ToneVoice): void {
  const start = p.t0 + v.at;
  const osc = p.ctx.createOscillator();
  osc.type = v.wave ?? 'sine';
  glide(osc.frequency, start, start + v.dur, v.freq[0], v.freq[1]);
  osc.connect(voiceInput(p, v));
  p.source(osc, start, start + v.dur);
}

/**
 * A soft, bell-like note: a sine fundamental with a quiet octave that dies first, the way a struck
 * glass or a muted marimba bar sounds. No vibrato, no detune, no bright harmonics.
 */
function chime(p: Play, at: number, freq: number, dur: number, gain: number): void {
  tone(p, { at, dur, freq: [freq, freq], gain, attack: 0.006 });
  tone(p, { at, dur: dur * 0.45, freq: [freq * 2, freq * 2], gain: gain * 0.18, attack: 0.004 });
}

function noise(p: Play, v: NoiseVoice): void {
  const start = p.t0 + v.at;
  const src = p.ctx.createBufferSource();
  src.buffer = p.noise;
  src.loop = true;
  src.connect(voiceInput(p, v));
  p.source(src, start, start + v.dur);
}

/** A short, dry tick: a burst of band-limited noise with a faint pitched body, like a key on a good keyboard. */
function tick(p: Play, centre: number, body: number, gain: number): void {
  noise(p, {
    at: 0,
    dur: 0.022,
    gain,
    attack: 0.001,
    filter: { type: 'bandpass', from: centre, to: centre * 0.8, q: 1.4 },
  });
  tone(p, { at: 0, dur: 0.04, freq: [body, body * 0.92], gain: gain * 0.45, attack: 0.002 });
}

/** A quiet breath of air whose colour glides from `from` to `to` Hz. */
function air(from: number, to: number): Recipe {
  return (p) =>
    noise(p, { at: 0, dur: 0.17, gain: 0.03, attack: 0.05, filter: { type: 'bandpass', from, to, q: 0.9 } });
}

const RECIPES: Record<SoundId, Recipe> = {
  click: (p) => tick(p, 3200, 1500, 0.06),
  tab: (p) => tick(p, 2400, 1100, 0.055),
  // Rising perfect fifth, soft and short: "ready".
  loaded: (p) => {
    chime(p, 0, 659.25, 0.32, 0.05);
    chime(p, 0.075, 987.77, 0.4, 0.042);
  },
  // Rising fourth an octave up, with a longer ring: "done".
  exported: (p) => {
    chime(p, 0, 1046.5, 0.38, 0.042);
    chime(p, 0.07, 1396.91, 0.5, 0.036);
  },
  // Two low, rounded notes a minor third down: noticeable without a buzzer.
  error: (p) => {
    const filter: Sweep = { type: 'lowpass', from: 1400, to: 500, q: 0.7 };
    tone(p, { at: 0, dur: 0.2, freq: [392, 388], gain: 0.07, wave: 'triangle', attack: 0.006, filter });
    tone(p, {
      at: 0.11,
      dur: 0.26,
      freq: [329.63, 324],
      gain: 0.07,
      wave: 'triangle',
      attack: 0.006,
      filter,
    });
  },
  // One mid note with a little body: "look here".
  warning: (p) => {
    const filter: Sweep = { type: 'lowpass', from: 2200, to: 900, q: 0.7 };
    tone(p, {
      at: 0,
      dur: 0.28,
      freq: [587.33, 587.33],
      gain: 0.06,
      wave: 'triangle',
      attack: 0.008,
      filter,
    });
  },
  panelOpen: air(700, 1900),
  panelClose: air(1900, 700),
};

/**
 * Creates or resumes the audio context. Call it from a user gesture (the first pointerdown or keydown):
 * a context created earlier starts suspended and makes the browser log a warning.
 */
export function unlockAudio(): void {
  if (!bus) {
    if (typeof AudioContext === 'undefined') return;
    bus = createBus();
  }
  if (bus.ctx.state !== 'running') bus.ctx.resume().catch(() => undefined);
}

/** Plays `id` at `volume` (0..1). Does nothing before `unlockAudio`, at volume 0, or without Web Audio. */
export function playSound(id: SoundId, volume: number): void {
  if (bus?.ctx.state !== 'running' || !(volume > 0)) return;
  const { ctx, master } = bus;
  const nodes: AudioNode[] = [];
  let live = 0;
  const node = <T extends AudioNode>(n: T): T => {
    nodes.push(n);
    return n;
  };
  const out = node(ctx.createGain());
  out.gain.value = Math.min(volume, 1);
  out.connect(master);
  RECIPES[id]({
    ctx,
    out,
    noise: bus.noise,
    t0: ctx.currentTime + LEAD,
    node,
    source(src, start, end) {
      node(src);
      live += 1;
      src.onended = () => {
        live -= 1;
        if (live === 0) for (const n of nodes) n.disconnect();
      };
      src.start(start);
      src.stop(end + TAIL);
    },
  });
}
