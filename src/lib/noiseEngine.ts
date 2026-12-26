import { getSharedAudioContext, registerNoiseDuckHandler } from './sounds';
import { NOISE_BY_ID, type NoiseDefinition, type NoiseId, type NoiseMixTrack } from '../shared/noiseCatalog';

interface ActiveTrackNode {
  gain: GainNode;
  stop: () => void;
}

const LOOP_SECONDS = 10;

function createSeamlessStereoBuffer(
  ctx: AudioContext,
  durationSec: number,
  sampleFn: (channel: number, i: number, total: number, sr: number) => number
): AudioBuffer {
  const sr = ctx.sampleRate;
  const total = Math.floor(sr * durationSec);
  const fadeSamples = Math.floor(sr * 1.2);
  const rawTotal = total + fadeSamples;
  const buffer = ctx.createBuffer(2, total, sr);

  for (let ch = 0; ch < 2; ch++) {
    const raw = new Float32Array(rawTotal);
    for (let i = 0; i < rawTotal; i++) {
      raw[i] = sampleFn(ch, i, rawTotal, sr);
    }
    const out = buffer.getChannelData(ch);
    for (let i = 0; i < total; i++) {
      if (i < fadeSamples) {
        // Equal-power cosine crossfade wrap for completely inaudible loop seams.
        const t = i / fadeSamples;
        const a = Math.sin(t * Math.PI * 0.5);
        const b = Math.cos(t * Math.PI * 0.5);
        out[i] = raw[i] * a + raw[total + i] * b;
      } else {
        out[i] = raw[i];
      }
    }
  }
  return buffer;
}

function makePinkGenerator() {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  return () => {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    const out = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.08;
    b6 = w * 0.115926;
    return out;
  };
}

function makeBrownGenerator() {
  let last = 0;
  return () => {
    const w = Math.random() * 2 - 1;
    last = (last + 0.02 * w) / 1.02;
    return last * 2.4;
  };
}

class ProceduralNoiseEngine {
  private masterGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private activeTracks = new Map<NoiseId, ActiveTrackNode>();
  private bufferCache = new Map<string, AudioBuffer>();
  private masterVolume = 0.65;
  private duckRegistered = false;
  private fadeOutMultiplier = 1;

  private ensureGraph(): { ctx: AudioContext; bus: GainNode } | null {
    const ctx = getSharedAudioContext();
    if (!ctx) return null;

    if (!this.masterGain || this.masterGain.context !== ctx) {
      this.masterGain = ctx.createGain();
      this.duckGain = ctx.createGain();
      this.masterGain.gain.value = this.masterVolume * 0.55 * this.fadeOutMultiplier;
      this.duckGain.gain.value = 1;
      this.masterGain.connect(this.duckGain);
      this.duckGain.connect(ctx.destination);
    }

    if (!this.duckRegistered) {
      this.duckRegistered = true;
      registerNoiseDuckHandler((durationSec) => {
        this.duckFor(durationSec);
      });
    }

    return { ctx, bus: this.masterGain };
  }

  private duckFor(durationSec: number) {
    if (!this.duckGain || this.activeTracks.size === 0) return;
    const ctx = this.duckGain.context;
    const now = ctx.currentTime;
    const param = this.duckGain.gain;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(0.38, now, 0.05);
    param.setTargetAtTime(1, now + Math.max(0.25, durationSec) + 0.08, 0.25);
  }

  private getColorBuffer(ctx: AudioContext, key: string): AudioBuffer {
    const cached = this.bufferCache.get(key);
    if (cached && cached.sampleRate === ctx.sampleRate) return cached;

    let buf: AudioBuffer;
    if (key === 'branco') {
      buf = createSeamlessStereoBuffer(ctx, LOOP_SECONDS, () => (Math.random() * 2 - 1) * 0.28);
    } else if (key === 'rosa') {
      const gens = [makePinkGenerator(), makePinkGenerator()];
      buf = createSeamlessStereoBuffer(ctx, LOOP_SECONDS, (ch) => gens[ch]());
    } else if (key === 'marrom') {
      const gens = [makeBrownGenerator(), makeBrownGenerator()];
      buf = createSeamlessStereoBuffer(ctx, LOOP_SECONDS, (ch) => gens[ch]());
    } else if (key === 'azul') {
      const prev = [0, 0];
      buf = createSeamlessStereoBuffer(ctx, LOOP_SECONDS, (ch) => {
        const w = Math.random() * 2 - 1;
        const d = (w - prev[ch]) * 0.16;
        prev[ch] = w;
        return d;
      });
    } else if (key === 'violeta') {
      const p1 = [0, 0];
      const p2 = [0, 0];
      buf = createSeamlessStereoBuffer(ctx, LOOP_SECONDS, (ch) => {
        const w = Math.random() * 2 - 1;
        const d1 = w - p1[ch];
        const d2 = d1 - p2[ch];
        p1[ch] = w;
        p2[ch] = d1;
        return d2 * 0.08;
      });
    } else if (key === 'droplets_light') {
      buf = createSeamlessStereoBuffer(ctx, LOOP_SECONDS, () => {
        return Math.random() < 0.0022 ? (Math.random() * 2 - 1) * (0.25 + Math.random() * 0.45) : 0;
      });
    } else if (key === 'droplets_heavy') {
      buf = createSeamlessStereoBuffer(ctx, LOOP_SECONDS, () => {
        return Math.random() < 0.007 ? (Math.random() * 2 - 1) * (0.35 + Math.random() * 0.55) : 0;
      });
    } else if (key === 'fire_crackle') {
      buf = createSeamlessStereoBuffer(ctx, LOOP_SECONDS, () => {
        const r = Math.random();
        if (r < 0.00055) return (Math.random() * 2 - 1) * (0.55 + Math.random() * 0.45);
        if (r < 0.0018) return (Math.random() * 2 - 1) * 0.18;
        return 0;
      });
    } else {
      const gens = [makePinkGenerator(), makePinkGenerator()];
      buf = createSeamlessStereoBuffer(ctx, LOOP_SECONDS, (ch) => gens[ch]());
    }

    this.bufferCache.set(key, buf);
    return buf;
  }

  private startBufferLoop(
    ctx: AudioContext,
    dest: AudioNode,
    buffer: AudioBuffer,
    gainVal = 1,
    rate = 1
  ): { src: AudioBufferSourceNode; gain: GainNode } {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = gainVal;
    src.connect(gain);
    gain.connect(dest);
    src.start(ctx.currentTime + Math.random() * 0.01);
    return { src, gain };
  }

  private buildTrack(ctx: AudioContext, id: NoiseId, bus: AudioNode): ActiveTrackNode {
    const trackGain = ctx.createGain();
    trackGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    trackGain.connect(bus);

    const stoppers: Array<() => void> = [];
    const timers: number[] = [];
    const addSource = (s: { stop: () => void; disconnect: () => void }) => {
      stoppers.push(() => {
        try { s.stop(); } catch { /* ignore */ }
        try { s.disconnect(); } catch { /* ignore */ }
      });
    };
    const addNode = (n: AudioNode) => {
      stoppers.push(() => {
        try { n.disconnect(); } catch { /* ignore */ }
      });
    };

    if (id === 'branco') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 6500;
      lp.connect(trackGain);
      const { src, gain } = this.startBufferLoop(ctx, lp, this.getColorBuffer(ctx, 'branco'), 0.72);
      addSource(src); addNode(gain); addNode(lp);
    } else if (id === 'rosa') {
      const { src, gain } = this.startBufferLoop(ctx, trackGain, this.getColorBuffer(ctx, 'rosa'), 1.0);
      addSource(src); addNode(gain);
    } else if (id === 'marrom') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      lp.connect(trackGain);
      const { src, gain } = this.startBufferLoop(ctx, lp, this.getColorBuffer(ctx, 'marrom'), 1.1);
      addSource(src); addNode(gain); addNode(lp);
    } else if (id === 'azul') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 9200;
      lp.connect(trackGain);
      const { src, gain } = this.startBufferLoop(ctx, lp, this.getColorBuffer(ctx, 'azul'), 0.85);
      addSource(src); addNode(gain); addNode(lp);
    } else if (id === 'violeta') {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 900;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 8200;
      hp.connect(lp);
      lp.connect(trackGain);
      const { src, gain } = this.startBufferLoop(ctx, hp, this.getColorBuffer(ctx, 'violeta'), 0.65);
      addSource(src); addNode(gain); addNode(hp); addNode(lp);
    } else if (id === 'cinza') {
      // Gentle inverse A-weighting curve on white noise (perceived evenness).
      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = 'lowshelf';
      lowShelf.frequency.value = 260;
      lowShelf.gain.value = 11;
      const midDip = ctx.createBiquadFilter();
      midDip.type = 'peaking';
      midDip.frequency.value = 2200;
      midDip.Q.value = 0.7;
      midDip.gain.value = -9;
      const highShelf = ctx.createBiquadFilter();
      highShelf.type = 'highshelf';
      highShelf.frequency.value = 7500;
      highShelf.gain.value = 4;
      lowShelf.connect(midDip);
      midDip.connect(highShelf);
      highShelf.connect(trackGain);
      const { src, gain } = this.startBufferLoop(ctx, lowShelf, this.getColorBuffer(ctx, 'branco'), 0.62);
      addSource(src); addNode(gain); addNode(lowShelf); addNode(midDip); addNode(highShelf);
    } else if (id === 'verde') {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 950;
      bp.Q.value = 0.65;
      bp.connect(trackGain);
      const { src, gain } = this.startBufferLoop(ctx, bp, this.getColorBuffer(ctx, 'rosa'), 1.35);
      addSource(src); addNode(gain); addNode(bp);
    } else if (id === 'chuva_leve') {
      const bedBp = ctx.createBiquadFilter();
      bedBp.type = 'bandpass';
      bedBp.frequency.value = 1900;
      bedBp.Q.value = 0.45;
      bedBp.connect(trackGain);
      const bed = this.startBufferLoop(ctx, bedBp, this.getColorBuffer(ctx, 'rosa'), 0.85);
      const dropBp = ctx.createBiquadFilter();
      dropBp.type = 'bandpass';
      dropBp.frequency.value = 3400;
      dropBp.Q.value = 1.1;
      dropBp.connect(trackGain);
      const drops = this.startBufferLoop(ctx, dropBp, this.getColorBuffer(ctx, 'droplets_light'), 0.35);
      addSource(bed.src); addNode(bed.gain); addNode(bedBp);
      addSource(drops.src); addNode(drops.gain); addNode(dropBp);
    } else if (id === 'chuva_forte') {
      const roofLp = ctx.createBiquadFilter();
      roofLp.type = 'lowpass';
      roofLp.frequency.value = 1650;
      roofLp.connect(trackGain);
      const low = this.startBufferLoop(ctx, roofLp, this.getColorBuffer(ctx, 'marrom'), 0.72);
      const highBp = ctx.createBiquadFilter();
      highBp.type = 'bandpass';
      highBp.frequency.value = 2400;
      highBp.Q.value = 0.5;
      highBp.connect(trackGain);
      const mid = this.startBufferLoop(ctx, highBp, this.getColorBuffer(ctx, 'rosa'), 0.78);
      const dropBp = ctx.createBiquadFilter();
      dropBp.type = 'bandpass';
      dropBp.frequency.value = 3000;
      dropBp.Q.value = 0.8;
      dropBp.connect(trackGain);
      const drops = this.startBufferLoop(ctx, dropBp, this.getColorBuffer(ctx, 'droplets_heavy'), 0.32);
      addSource(low.src); addNode(low.gain); addNode(roofLp);
      addSource(mid.src); addNode(mid.gain); addNode(highBp);
      addSource(drops.src); addNode(drops.gain); addNode(dropBp);
    } else if (id === 'trovoada') {
      const rainBp = ctx.createBiquadFilter();
      rainBp.type = 'bandpass';
      rainBp.frequency.value = 1700;
      rainBp.Q.value = 0.48;
      rainBp.connect(trackGain);
      const rain = this.startBufferLoop(ctx, rainBp, this.getColorBuffer(ctx, 'rosa'), 0.72);
      addSource(rain.src); addNode(rain.gain); addNode(rainBp);

      const rumbleLp = ctx.createBiquadFilter();
      rumbleLp.type = 'lowpass';
      rumbleLp.frequency.value = 180;
      const rumbleGain = ctx.createGain();
      rumbleGain.gain.value = 0.0001;
      rumbleLp.connect(rumbleGain);
      rumbleGain.connect(trackGain);
      const rumble = this.startBufferLoop(ctx, rumbleLp, this.getColorBuffer(ctx, 'marrom'), 1.8);
      addSource(rumble.src); addNode(rumble.gain); addNode(rumbleLp); addNode(rumbleGain);

      const scheduleThunder = () => {
        const delayMs = 8500 + Math.random() * 11000;
        const tid = window.setTimeout(() => {
          const now = ctx.currentTime;
          rumbleGain.gain.cancelScheduledValues(now);
          rumbleGain.gain.setValueAtTime(0.0001, now);
          rumbleGain.gain.linearRampToValueAtTime(0.75 + Math.random() * 0.25, now + 0.9);
          rumbleGain.gain.exponentialRampToValueAtTime(0.28, now + 2.4);
          rumbleGain.gain.exponentialRampToValueAtTime(0.0001, now + 5.8);
          scheduleThunder();
        }, delayMs);
        timers.push(tid);
      };
      // Trigger first subtle distant roll quickly so user hears it right away.
      const firstId = window.setTimeout(() => {
        const now = ctx.currentTime;
        rumbleGain.gain.linearRampToValueAtTime(0.68, now + 0.8);
        rumbleGain.gain.exponentialRampToValueAtTime(0.0001, now + 5.0);
        scheduleThunder();
      }, 1400);
      timers.push(firstId);
    } else if (id === 'ondas') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 520;
      const waveGain = ctx.createGain();
      waveGain.gain.value = 0.55;
      lp.connect(waveGain);
      waveGain.connect(trackGain);
      const base = this.startBufferLoop(ctx, lp, this.getColorBuffer(ctx, 'rosa'), 1.15);

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.11;
      const lfoDepthFreq = ctx.createGain();
      lfoDepthFreq.gain.value = 420;
      const lfoDepthGain = ctx.createGain();
      lfoDepthGain.gain.value = 0.36;
      lfo.connect(lfoDepthFreq);
      lfo.connect(lfoDepthGain);
      lfoDepthFreq.connect(lp.frequency);
      lfoDepthGain.connect(waveGain.gain);
      lfo.start();
      addSource(base.src); addNode(base.gain); addNode(lp); addNode(waveGain);
      addSource(lfo); addNode(lfoDepthFreq); addNode(lfoDepthGain);
    } else if (id === 'vento') {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 460;
      bp.Q.value = 1.6;
      const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      if (panner) {
        bp.connect(panner);
        panner.connect(trackGain);
      } else {
        bp.connect(trackGain);
      }
      const bed = this.startBufferLoop(ctx, bp, this.getColorBuffer(ctx, 'rosa'), 1.35);

      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.14;
      const freqDepth = ctx.createGain();
      freqDepth.gain.value = 260;
      lfo.connect(freqDepth);
      freqDepth.connect(bp.frequency);
      lfo.start();
      addSource(bed.src); addNode(bed.gain); addNode(bp); addSource(lfo); addNode(freqDepth);

      if (panner) {
        const panLfo = ctx.createOscillator();
        panLfo.frequency.value = 0.08;
        const panDepth = ctx.createGain();
        panDepth.gain.value = 0.48;
        panLfo.connect(panDepth);
        panDepth.connect(panner.pan);
        panLfo.start();
        addSource(panLfo); addNode(panDepth); addNode(panner);
      }
    } else if (id === 'riacho') {
      const bp1 = ctx.createBiquadFilter();
      bp1.type = 'bandpass';
      bp1.frequency.value = 1400;
      bp1.Q.value = 1.1;
      const bp2 = ctx.createBiquadFilter();
      bp2.type = 'bandpass';
      bp2.frequency.value = 2900;
      bp2.Q.value = 2.0;
      bp1.connect(trackGain);
      bp2.connect(trackGain);
      const s1 = this.startBufferLoop(ctx, bp1, this.getColorBuffer(ctx, 'rosa'), 0.9);
      const s2 = this.startBufferLoop(ctx, bp2, this.getColorBuffer(ctx, 'rosa'), 0.55, 1.07);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.55;
      const d = ctx.createGain();
      d.gain.value = 420;
      lfo.connect(d);
      d.connect(bp2.frequency);
      lfo.start();
      addSource(s1.src); addNode(s1.gain); addNode(bp1);
      addSource(s2.src); addNode(s2.gain); addNode(bp2);
      addSource(lfo); addNode(d);
    } else if (id === 'fogueira') {
      const emberLp = ctx.createBiquadFilter();
      emberLp.type = 'lowpass';
      emberLp.frequency.value = 340;
      emberLp.connect(trackGain);
      const ember = this.startBufferLoop(ctx, emberLp, this.getColorBuffer(ctx, 'marrom'), 1.05);
      const popBp = ctx.createBiquadFilter();
      popBp.type = 'bandpass';
      popBp.frequency.value = 2600;
      popBp.Q.value = 1.8;
      popBp.connect(trackGain);
      const pops = this.startBufferLoop(ctx, popBp, this.getColorBuffer(ctx, 'fire_crackle'), 0.65);
      addSource(ember.src); addNode(ember.gain); addNode(emberLp);
      addSource(pops.src); addNode(pops.gain); addNode(popBp);
    } else if (id === 'ventilador') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 620;
      const amGain = ctx.createGain();
      amGain.gain.value = 0.85;
      lp.connect(amGain);
      amGain.connect(trackGain);
      const air = this.startBufferLoop(ctx, lp, this.getColorBuffer(ctx, 'marrom'), 1.15);
      const hissBp = ctx.createBiquadFilter();
      hissBp.type = 'bandpass';
      hissBp.frequency.value = 1100;
      hissBp.Q.value = 0.6;
      hissBp.connect(amGain);
      const hiss = this.startBufferLoop(ctx, hissBp, this.getColorBuffer(ctx, 'rosa'), 0.42);
      const bladeLfo = ctx.createOscillator();
      bladeLfo.frequency.value = 6.2;
      const bladeDepth = ctx.createGain();
      bladeDepth.gain.value = 0.1;
      bladeLfo.connect(bladeDepth);
      bladeDepth.connect(amGain.gain);
      bladeLfo.start();
      addSource(air.src); addNode(air.gain); addNode(lp);
      addSource(hiss.src); addNode(hiss.gain); addNode(hissBp);
      addSource(bladeLfo); addNode(bladeDepth); addNode(amGain);
    } else if (id === 'ar_condicionado') {
      const ventBp = ctx.createBiquadFilter();
      ventBp.type = 'bandpass';
      ventBp.frequency.value = 880;
      ventBp.Q.value = 0.55;
      ventBp.connect(trackGain);
      const vent = this.startBufferLoop(ctx, ventBp, this.getColorBuffer(ctx, 'rosa'), 0.82);
      const hum1 = ctx.createOscillator();
      hum1.type = 'sine';
      hum1.frequency.value = 58;
      const hum1G = ctx.createGain();
      hum1G.gain.value = 0.045;
      hum1.connect(hum1G);
      hum1G.connect(trackGain);
      hum1.start();
      const hum2 = ctx.createOscillator();
      hum2.type = 'triangle';
      hum2.frequency.value = 116;
      const hum2G = ctx.createGain();
      hum2G.gain.value = 0.014;
      hum2.connect(hum2G);
      hum2G.connect(trackGain);
      hum2.start();
      addSource(vent.src); addNode(vent.gain); addNode(ventBp);
      addSource(hum1); addNode(hum1G);
      addSource(hum2); addNode(hum2G);
    } else if (id === 'aviao') {
      const cabinLp = ctx.createBiquadFilter();
      cabinLp.type = 'lowpass';
      cabinLp.frequency.value = 380;
      cabinLp.connect(trackGain);
      const rumble = this.startBufferLoop(ctx, cabinLp, this.getColorBuffer(ctx, 'marrom'), 1.35);
      const airBp = ctx.createBiquadFilter();
      airBp.type = 'bandpass';
      airBp.frequency.value = 1200;
      airBp.Q.value = 0.7;
      airBp.connect(trackGain);
      const vent = this.startBufferLoop(ctx, airBp, this.getColorBuffer(ctx, 'rosa'), 0.34);
      const turbine = ctx.createOscillator();
      turbine.type = 'sine';
      turbine.frequency.value = 92;
      const turbG = ctx.createGain();
      turbG.gain.value = 0.032;
      turbine.connect(turbG);
      turbG.connect(trackGain);
      turbine.start();
      addSource(rumble.src); addNode(rumble.gain); addNode(cabinLp);
      addSource(vent.src); addNode(vent.gain); addNode(airBp);
      addSource(turbine); addNode(turbG);
    } else if (id === 'trem') {
      const bedLp = ctx.createBiquadFilter();
      bedLp.type = 'lowpass';
      bedLp.frequency.value = 420;
      bedLp.connect(trackGain);
      const bed = this.startBufferLoop(ctx, bedLp, this.getColorBuffer(ctx, 'marrom'), 1.0);
      addSource(bed.src); addNode(bed.gain); addNode(bedLp);

      const clackBp = ctx.createBiquadFilter();
      clackBp.type = 'bandpass';
      clackBp.frequency.value = 260;
      clackBp.Q.value = 1.6;
      const clackGain = ctx.createGain();
      clackGain.gain.value = 0.0001;
      clackBp.connect(clackGain);
      clackGain.connect(trackGain);
      const clackSrc = this.startBufferLoop(ctx, clackBp, this.getColorBuffer(ctx, 'rosa'), 2.2);
      addSource(clackSrc.src); addNode(clackSrc.gain); addNode(clackBp); addNode(clackGain);

      const pulseClack = () => {
        const now = ctx.currentTime;
        // Subtle "ta-dum... ta-dum..." rhythm
        for (const offset of [0, 0.22]) {
          clackGain.gain.setValueAtTime(0.0001, now + offset);
          clackGain.gain.linearRampToValueAtTime(0.68, now + offset + 0.02);
          clackGain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.14);
        }
      };
      pulseClack();
      const iid = window.setInterval(pulseClack, 1380);
      timers.push(iid);
    } else if (id === 'cafeteria') {
      // Soft room tone (subtle filtered pink noise)
      const roomLp = ctx.createBiquadFilter();
      roomLp.type = 'lowpass';
      roomLp.frequency.value = 1150;
      roomLp.connect(trackGain);
      const room = this.startBufferLoop(ctx, roomLp, this.getColorBuffer(ctx, 'rosa'), 0.24);
      addSource(room.src); addNode(room.gain); addNode(roomLp);

      // Distant soft murmur layer (2 slow-drifting formant bandpass bands, no harshness)
      const murmurBands = [
        { freq: 420, q: 1.5, base: 0.26, amp: 0.14, lfoHz: 0.19 },
        { freq: 920, q: 1.8, base: 0.16, amp: 0.1, lfoHz: 0.27 },
      ];
      for (const band of murmurBands) {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = band.freq;
        bp.Q.value = band.q;
        const mGain = ctx.createGain();
        mGain.gain.value = band.base;
        const lfo = ctx.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.value = band.lfoHz;
        const lfoDepth = ctx.createGain();
        lfoDepth.gain.value = band.amp;
        lfo.connect(lfoDepth);
        lfoDepth.connect(mGain.gain);
        bp.connect(mGain);
        mGain.connect(trackGain);
        const src = this.startBufferLoop(ctx, bp, this.getColorBuffer(ctx, 'rosa'), 1.0);
        lfo.start();
        addSource(src.src); addNode(src.gain); addNode(bp); addNode(mGain);
        addSource(lfo); addNode(lfoDepth);
      }

      // Subtle warm lo-fi electric piano chord loop (Cmaj7 -> Am7 -> Fmaj7 -> G6)
      const chordLp = ctx.createBiquadFilter();
      chordLp.type = 'lowpass';
      chordLp.frequency.value = 820;
      chordLp.Q.value = 0.7;
      chordLp.connect(trackGain);
      addNode(chordLp);

      const chords = [
        [261.63, 329.63, 392.0, 493.88], // Cmaj7
        [220.0, 261.63, 329.63, 392.0],  // Am7
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [196.0, 246.94, 293.66, 329.63], // G6
      ];
      let chordIdx = 0;
      const playChord = () => {
        const now = ctx.currentTime;
        const freqs = chords[chordIdx % chords.length];
        chordIdx += 1;
        for (const f of freqs) {
          const osc = ctx.createOscillator();
          osc.type = 'triangle';
          // Subtle warm tape detune feel
          osc.frequency.setValueAtTime(f * (1 + (Math.random() - 0.5) * 0.004), now);
          const env = ctx.createGain();
          env.gain.setValueAtTime(0.0001, now);
          env.gain.linearRampToValueAtTime(0.032, now + 0.65);
          env.gain.exponentialRampToValueAtTime(0.008, now + 2.6);
          env.gain.exponentialRampToValueAtTime(0.0001, now + 3.85);
          osc.connect(env);
          env.connect(chordLp);
          osc.start(now);
          osc.stop(now + 3.9);
        }
      };
      playChord();
      const chordTimer = window.setInterval(playChord, 4000);
      timers.push(chordTimer);

      // Rare, very soft ceramic/cup chime far in the background
      const scheduleCup = () => {
        const delay = 5200 + Math.random() * 6800;
        const tid = window.setTimeout(() => {
          const now = ctx.currentTime;
          const ping = ctx.createOscillator();
          ping.type = 'sine';
          ping.frequency.value = 1850 + Math.random() * 520;
          const pEnv = ctx.createGain();
          pEnv.gain.setValueAtTime(0.0001, now);
          pEnv.gain.linearRampToValueAtTime(0.009, now + 0.008);
          pEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
          ping.connect(pEnv);
          pEnv.connect(trackGain);
          ping.start(now);
          ping.stop(now + 0.16);
          scheduleCup();
        }, delay);
        timers.push(tid);
      };
      scheduleCup();
    } else if (id === 'binaural_alfa' || id === 'binaural_beta') {
      const baseHz = id === 'binaural_alfa' ? 200 : 220;
      const beatHz = id === 'binaural_alfa' ? 10 : 18;
      const merger = ctx.createChannelMerger(2);
      const oscL = ctx.createOscillator();
      const oscR = ctx.createOscillator();
      oscL.type = 'sine';
      oscR.type = 'sine';
      oscL.frequency.value = baseHz;
      oscR.frequency.value = baseHz + beatHz;
      const gL = ctx.createGain();
      const gR = ctx.createGain();
      gL.gain.value = 0.16;
      gR.gain.value = 0.16;
      oscL.connect(gL);
      oscR.connect(gR);
      gL.connect(merger, 0, 0);
      gR.connect(merger, 0, 1);
      merger.connect(trackGain);
      oscL.start();
      oscR.start();
      addSource(oscL); addSource(oscR); addNode(gL); addNode(gR); addNode(merger);
    }

    return {
      gain: trackGain,
      stop: () => {
        for (const tid of timers) {
          window.clearTimeout(tid);
          window.clearInterval(tid);
        }
        const now = ctx.currentTime;
        try {
          trackGain.gain.cancelScheduledValues(now);
          trackGain.gain.setTargetAtTime(0.0001, now, 0.09);
        } catch {
          // ignore
        }
        window.setTimeout(() => {
          for (const fn of stoppers) fn();
          try {
            trackGain.disconnect();
          } catch {
            // ignore
          }
        }, 380);
      },
    };
  }

  public sync(tracks: NoiseMixTrack[], isPlaying: boolean, masterVolume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, masterVolume));
    if (!isPlaying || tracks.length === 0) {
      this.stopAll();
      return;
    }

    const graph = this.ensureGraph();
    if (!graph) return;
    const { ctx, bus } = graph;
    const now = ctx.currentTime;

    bus.gain.cancelScheduledValues(now);
    bus.gain.setTargetAtTime(this.masterVolume * 0.55 * this.fadeOutMultiplier, now, 0.06);

    const desiredIds = new Set<NoiseId>(tracks.map((t) => t.id));
    for (const [id, node] of this.activeTracks.entries()) {
      if (!desiredIds.has(id)) {
        node.stop();
        this.activeTracks.delete(id);
      }
    }

    for (const t of tracks) {
      let node = this.activeTracks.get(t.id);
      if (!node) {
        node = this.buildTrack(ctx, t.id, bus);
        this.activeTracks.set(t.id, node);
      }
      const vol = Math.max(0, Math.min(1, t.volume));
      node.gain.gain.cancelScheduledValues(now);
      node.gain.gain.setTargetAtTime(Math.max(0.0001, vol), now, 0.1);
    }
  }

  public setFadeOutMultiplier(multiplier: number): void {
    this.fadeOutMultiplier = Math.max(0, Math.min(1, multiplier));
    if (!this.masterGain) return;
    const ctx = this.masterGain.context;
    this.masterGain.gain.setTargetAtTime(
      this.masterVolume * 0.55 * this.fadeOutMultiplier,
      ctx.currentTime,
      0.08
    );
  }

  public stopAll(): void {
    for (const node of this.activeTracks.values()) {
      node.stop();
    }
    this.activeTracks.clear();
  }
}

export const noiseEngine = new ProceduralNoiseEngine();

// ---------- Media Session API Artwork (Canvas -> DataURL, ZERO image files) ----------

const artworkCache = new Map<string, string>();

export function buildNoiseCoverDataUrl(def: NoiseDefinition | null, secondary?: NoiseDefinition | null): string | null {
  if (typeof document === 'undefined' || !def) return null;
  const key = secondary ? `${def.id}+${secondary.id}` : def.id;
  const cached = artworkCache.get(key);
  if (cached) return cached;

  try {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, def.gradientFrom);
    grad.addColorStop(0.55, def.gradientVia);
    grad.addColorStop(1, secondary ? secondary.gradientTo : def.gradientTo);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = def.accent;
    ctx.fillStyle = def.accent;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 4;

    if (def.motif === 'rain-light' || def.motif === 'rain-heavy' || def.motif === 'thunder') {
      for (let i = 0; i < 16; i++) {
        const x = (i * 37) % size;
        const y = (i * 53) % size;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 10, y + 32);
        ctx.stroke();
      }
    } else if (def.motif === 'waves' || def.motif === 'stream' || def.motif === 'ac' || def.motif === 'wind') {
      for (let r = 0; r < 4; r++) {
        ctx.beginPath();
        const yBase = 80 + r * 36;
        ctx.moveTo(0, yBase);
        ctx.bezierCurveTo(size * 0.33, yBase - 24, size * 0.66, yBase + 24, size, yBase);
        ctx.stroke();
      }
    } else if (def.motif === 'fire') {
      ctx.beginPath();
      ctx.arc(size / 2, size * 0.64, 54, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.moveTo(size / 2, 58);
      ctx.quadraticCurveTo(size * 0.74, size * 0.56, size / 2, size * 0.8);
      ctx.quadraticCurveTo(size * 0.26, size * 0.56, size / 2, 58);
      ctx.fill();
    } else {
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, 34 + i * 28, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.globalAlpha = 0.92;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(def.shortName, size / 2, size - 28);

    const url = canvas.toDataURL('image/png');
    artworkCache.set(key, url);
    return url;
  } catch {
    return null;
  }
}

export function updateNoiseMediaSession(
  tracks: NoiseMixTrack[],
  isPlaying: boolean,
  handlers: {
    onPlay: () => void;
    onPause: () => void;
    onPrev: () => void;
    onNext: () => void;
  }
): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    if (tracks.length === 0) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
      return;
    }
    const primary = NOISE_BY_ID[tracks[0].id];
    const secondary = tracks[1] ? NOISE_BY_ID[tracks[1].id] : null;
    const title = tracks.length === 1 ? primary.name : tracks.map((t) => NOISE_BY_ID[t.id].shortName).join(' + ');
    const artworkUrl = buildNoiseCoverDataUrl(primary, secondary);

    if (typeof MediaMetadata !== 'undefined') {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist: 'Nexo · Ruídos',
        album: primary.category === 'experimental' ? 'Experimental (fones)' : 'Som ambiente',
        artwork: artworkUrl ? [{ src: artworkUrl, sizes: '256x256', type: 'image/png' }] : [],
      });
    }
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    navigator.mediaSession.setActionHandler('play', handlers.onPlay);
    navigator.mediaSession.setActionHandler('pause', handlers.onPause);
    navigator.mediaSession.setActionHandler('previoustrack', handlers.onPrev);
    navigator.mediaSession.setActionHandler('nexttrack', handlers.onNext);
  } catch {
    // Media Session unsupported or restricted
  }
}
