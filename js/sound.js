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

  function getContext() {
    if (!enabled) return null;
    try {
      if (!ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        ctx = new AudioCtx();
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    } catch {
      return null;
    }
  }

  function woodTap(audioCtx, when, startFreq, endFreq, duration, gainPeak) {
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
    osc.stop(when + duration + 0.01);

    // Pequeno ruído filtrado para imitar o toque seco na madeira
    const len = Math.max(1, Math.floor(audioCtx.sampleRate * 0.025));
    const buffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }

    const noise = audioCtx.createBufferSource();
    noise.buffer = buffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, when);

    const nGain = audioCtx.createGain();
    nGain.gain.setValueAtTime(gainPeak * 0.55, when);
    nGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.025);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(audioCtx.destination);
    noise.start(when);
  }

  return {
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
    },
    playMove() {
      const audioCtx = getContext();
      if (!audioCtx) return;
      woodTap(audioCtx, audioCtx.currentTime, 190, 72, 0.055, 0.16);
    },
    playCapture() {
      const audioCtx = getContext();
      if (!audioCtx) return;
      const t = audioCtx.currentTime;
      woodTap(audioCtx, t, 230, 88, 0.05, 0.18);
      woodTap(audioCtx, t + 0.036, 155, 62, 0.06, 0.14);
    },
    playCheck() {
      const audioCtx = getContext();
      if (!audioCtx) return;
      const t = audioCtx.currentTime;
      woodTap(audioCtx, t, 210, 80, 0.055, 0.16);
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, t + 0.015);
      gain.gain.setValueAtTime(0.0001, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.06, t + 0.035);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t + 0.015);
      osc.stop(t + 0.17);
    },
    playUndo() {
      const audioCtx = getContext();
      if (!audioCtx) return;
      woodTap(audioCtx, audioCtx.currentTime, 150, 95, 0.05, 0.1);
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
      gain.gain.exponentialRampToValueAtTime(0.045, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.12);
    },
  };
}
