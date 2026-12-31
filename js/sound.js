const SOUND_STORAGE_KEY = 'xadrez_aula_sound';

export function createSoundEngine() {
  let ctx = null;
  let enabled = true;

  try {
    const saved = localStorage.getItem(SOUND_STORAGE_KEY);
    if (saved === '0' || saved === 'false') enabled = false;
  } catch {
    enabled = true;
  }

  function getContext(forceCreate = false) {
    if (!enabled && !forceCreate) return null;
    try {
      if (!ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        ctx = new AudioCtx();
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return enabled ? ctx : null;
    } catch {
      return null;
    }
  }

  function unlock() {
    getContext(true);
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  function woodTap(audioCtx, when, startFreq, endFreq, duration, gainPeak, noiseCutoff = 520, noiseMix = 0.55) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startFreq, when);
    osc.frequency.exponentialRampToValueAtTime(endFreq, when + duration);

    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(gainPeak, when + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(when);
    osc.stop(when + duration + 0.015);

    const len = Math.max(1, Math.floor(audioCtx.sampleRate * 0.032));
    const buffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.4);
    }

    const noise = audioCtx.createBufferSource();
    noise.buffer = buffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(noiseCutoff, when);

    const nGain = audioCtx.createGain();
    nGain.gain.setValueAtTime(gainPeak * noiseMix, when);
    nGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.03);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(audioCtx.destination);
    noise.start(when);
  }

  function tone(audioCtx, when, freq, duration, gainPeak, type = 'sine') {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, when);

    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(gainPeak, when + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(when);
    osc.stop(when + duration + 0.02);
  }

  return {
    unlock,
    isEnabled() {
      return enabled;
    },
    setEnabled(value) {
      enabled = Boolean(value);
      try {
        localStorage.setItem(SOUND_STORAGE_KEY, enabled ? '1' : '0');
      } catch {
        // Ignora
      }
      if (enabled) unlock();
    },
    playMove() {
      const audioCtx = getContext();
      if (!audioCtx) return;
      woodTap(audioCtx, audioCtx.currentTime, 210, 78, 0.065, 0.34, 520, 0.55);
    },
    playCapture() {
      const audioCtx = getContext();
      if (!audioCtx) return;
      const t = audioCtx.currentTime;
      woodTap(audioCtx, t, 280, 95, 0.055, 0.42, 850, 0.65);
      woodTap(audioCtx, t + 0.038, 175, 62, 0.068, 0.36, 620, 0.55);
    },
    playCastle() {
      const audioCtx = getContext();
      if (!audioCtx) return;
      const t = audioCtx.currentTime;
      woodTap(audioCtx, t, 215, 80, 0.06, 0.32, 520, 0.5);
      woodTap(audioCtx, t + 0.085, 185, 70, 0.065, 0.32, 480, 0.5);
    },
    playPromote() {
      const audioCtx = getContext();
      if (!audioCtx) return;
      const t = audioCtx.currentTime;
      woodTap(audioCtx, t, 220, 82, 0.06, 0.32, 560, 0.5);
      tone(audioCtx, t + 0.02, 523.25, 0.14, 0.12, 'triangle');
      tone(audioCtx, t + 0.08, 659.25, 0.16, 0.12, 'triangle');
      tone(audioCtx, t + 0.14, 783.99, 0.24, 0.13, 'triangle');
    },
    playCheck() {
      const audioCtx = getContext();
      if (!audioCtx) return;
      const t = audioCtx.currentTime;
      woodTap(audioCtx, t, 230, 82, 0.06, 0.34, 620, 0.55);
      tone(audioCtx, t + 0.015, 783.99, 0.11, 0.14, 'triangle');
      tone(audioCtx, t + 0.11, 659.25, 0.16, 0.12, 'triangle');
    },
    playUndo() {
      const audioCtx = getContext();
      if (!audioCtx) return;
      woodTap(audioCtx, audioCtx.currentTime, 155, 88, 0.06, 0.22, 400, 0.45);
    },
    playGameEnd(outcome) {
      const audioCtx = getContext();
      if (!audioCtx) return;
      const t = audioCtx.currentTime;
      woodTap(audioCtx, t, 220, 76, 0.06, 0.3, 520, 0.5);

      if (outcome === 'win') {
        tone(audioCtx, t + 0.04, 523.25, 0.2, 0.12, 'triangle');
        tone(audioCtx, t + 0.12, 659.25, 0.22, 0.12, 'triangle');
        tone(audioCtx, t + 0.2, 783.99, 0.26, 0.13, 'triangle');
        tone(audioCtx, t + 0.28, 1046.5, 0.42, 0.12, 'sine');
      } else if (outcome === 'loss') {
        tone(audioCtx, t + 0.04, 329.63, 0.22, 0.11, 'triangle');
        tone(audioCtx, t + 0.17, 293.66, 0.22, 0.11, 'triangle');
        tone(audioCtx, t + 0.3, 261.63, 0.38, 0.11, 'sine');
      } else {
        tone(audioCtx, t + 0.04, 293.66, 0.22, 0.1, 'triangle');
        tone(audioCtx, t + 0.16, 440.0, 0.3, 0.1, 'sine');
      }
    },
    playMessage() {
      const audioCtx = getContext();
      if (!audioCtx) return;
      const t = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, t);
      osc.frequency.exponentialRampToValueAtTime(783.99, t + 0.09);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.07, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.13);
    },
  };
}
