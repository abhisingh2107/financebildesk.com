/** Tiny win chime + optional confetti burst for reward claims */
export function playRewardSound() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99]; // C5 E5 G5
    notes.forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.12, now + 0.02 + i * 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.35 + i * 0.08);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(now + i * 0.05);
      o.stop(now + 0.45 + i * 0.08);
    });
    setTimeout(() => void ctx.close(), 800);
  } catch {
    /* ignore */
  }
}

export function burstConfetti(root?: HTMLElement | null) {
  try {
    const host = root || document.body;
    const layer = document.createElement("div");
    layer.setAttribute("aria-hidden", "true");
    layer.style.cssText = "pointer-events:none;position:fixed;inset:0;z-index:9999;overflow:hidden";
    const colors = ["#facc15", "#0b1f3a", "#34d399", "#f97316", "#38bdf8"];
    for (let i = 0; i < 28; i++) {
      const p = document.createElement("span");
      const x = Math.random() * 100;
      const delay = Math.random() * 0.25;
      const size = 6 + Math.random() * 8;
      p.style.cssText = `position:absolute;top:-12px;left:${x}%;width:${size}px;height:${size}px;border-radius:2px;background:${colors[i % colors.length]};animation:auric-confetti 1.1s ease-out ${delay}s forwards`;
      layer.appendChild(p);
    }
    if (!document.getElementById("auric-confetti-style")) {
      const st = document.createElement("style");
      st.id = "auric-confetti-style";
      st.textContent = `@keyframes auric-confetti{0%{transform:translateY(0) rotate(0);opacity:1}100%{transform:translateY(100vh) rotate(540deg);opacity:0}}`;
      document.head.appendChild(st);
    }
    host.appendChild(layer);
    setTimeout(() => layer.remove(), 1400);
  } catch {
    /* ignore */
  }
}

export function celebrateReward() {
  playRewardSound();
  burstConfetti();
}
