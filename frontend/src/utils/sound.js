// Synthesizes a subtle, cinematic ambient startup chord using Web Audio API.
// Zero external audio files needed — works offline inside Android APK.

let hasPlayedThisLaunch = false;

export function playStartupAmbientSound() {
  if (hasPlayedThisLaunch) return;
  hasPlayedThisLaunch = true;

  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const master = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    filter.type = "lowpass";
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(1600, now + 0.7);
    filter.frequency.exponentialRampToValueAtTime(480, now + 2.3);

    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(0.16, now + 0.35);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 2.35);

    filter.connect(master);
    master.connect(ctx.destination);

    // Midnight Cobalt warm fifth + octave ambient pad (A2, E3, A3, C#4, E4)
    const freqs = [110, 164.81, 220, 277.18, 329.63];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = idx < 2 ? "sine" : "triangle";
      osc.frequency.setValueAtTime(f * 0.992, now);
      osc.frequency.exponentialRampToValueAtTime(f, now + 0.45);

      oscGain.gain.setValueAtTime(idx < 2 ? 0.32 : 0.14, now);
      osc.connect(oscGain);
      oscGain.connect(filter);

      osc.start(now + idx * 0.04);
      osc.stop(now + 2.4);
    });
  } catch {
    // Ignore audio restrictions silently
  }
}
