import {useEffect, useRef} from 'react';
import type {BackdropScene, FirmwareTheme} from '../types/firmware';

interface FirmwareBackdropProps {
  scene: BackdropScene;
  theme: FirmwareTheme;
  imageUrl: string | null;
  subtle?: boolean;
}

export function FirmwareBackdrop({scene, theme, imageUrl, subtle = false}: FirmwareBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Skip the full-screen canvas layer on phones/tablets: CSS gradients already
    // carry the ambience and this saves paint + battery on mobile CPUs.
    if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 1023px)').matches) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let width = 0;
    let height = 0;
    let rafId = 0;
    let frameTimer = 0;
    let running = true;

    // Seeded particle sets
    const stars = Array.from({length: 46}, (_, i) => ({
      x: ((i * 9301 + 49297) % 233280) / 233280,
      y: ((i * 7127 + 13107) % 233280) / 233280,
      r: 0.6 + ((i * 19) % 10) * 0.16,
      phase: i * 0.71,
    }));

    const meshNodes = Array.from({length: 14}, (_, i) => ({
      x: 0.08 + ((i * 37) % 84) / 100,
      y: 0.12 + ((i * 53) % 76) / 100,
      vx: (((i % 5) - 2) * 0.004) || 0.002,
      vy: ((((i + 2) % 5) - 2) * 0.003) || -0.002,
    }));

    const hexCols = Array.from({length: 12}, (_, i) => ({
      x: (i + 0.5) / 24,
      y: ((i * 41) % 100) / 100,
      speed: 0.04 + (i % 6) * 0.014,
      seed: i * 17,
    }));

    const hexChars = '0123456789ABCDEF';

    function resize() {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawFrame(t: number) {
      if (!ctx || width === 0 || height === 0) return;
      ctx.clearRect(0, 0, width, height);

      const alphaScale = subtle ? 0.45 : 0.9;
      ctx.save();
      ctx.globalAlpha = alphaScale;

      if (scene === 'space') {
        // Starfield + orbital arcs + passing satellite dot
        for (const s of stars) {
          const twinkle = 0.35 + 0.65 * Math.sin(t * 1.4 + s.phase);
          ctx.fillStyle = `rgba(219, 234, 254, ${0.18 + twinkle * 0.52})`;
          ctx.beginPath();
          ctx.arc(s.x * width, s.y * height, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = 'rgba(96, 165, 250, 0.22)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.ellipse(width * 0.62, height * 0.92, width * 0.58, height * 0.62, -0.18, Math.PI, Math.PI * 1.92);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(147, 197, 253, 0.12)';
        ctx.beginPath();
        ctx.ellipse(width * 0.56, height * 0.98, width * 0.72, height * 0.75, -0.14, Math.PI * 1.05, Math.PI * 1.9);
        ctx.stroke();

        // Moving orbital satellite marker
        const angle = Math.PI + ((t * 0.14) % 0.88) * Math.PI;
        const sx = width * 0.62 + Math.cos(angle) * width * 0.58;
        const sy = height * 0.92 + Math.sin(angle) * height * 0.62;
        ctx.fillStyle = '#93c5fd';
        ctx.beginPath();
        ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (scene === 'radar') {
        const cx = width * 0.68;
        const cy = height * 0.48;
        const maxR = Math.min(width, height) * 0.48;
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.16)';
        ctx.lineWidth = 1;
        for (let r = 1; r <= 4; r++) {
          ctx.beginPath();
          ctx.arc(cx, cy, (maxR / 4) * r, 0, Math.PI * 2);
          ctx.stroke();
        }
        // Rotating sweep wedge
        const sweepAngle = (t * 0.85) % (Math.PI * 2);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(sweepAngle);
        const grad = ctx.createLinearGradient(0, 0, maxR, 0);
        grad.addColorStop(0, 'rgba(245, 158, 11, 0.02)');
        grad.addColorStop(1, 'rgba(251, 191, 36, 0.28)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, maxR, -0.32, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.6)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(maxR, 0);
        ctx.stroke();
        ctx.restore();

        // Subtle threat echo blips
        const blips = [
          {a: 0.7, d: 0.42},
          {a: 2.3, d: 0.74},
          {a: 4.1, d: 0.58},
        ];
        for (const b of blips) {
          const delta = (sweepAngle - b.a + Math.PI * 4) % (Math.PI * 2);
          const fade = Math.max(0, 1 - delta / 2.2);
          if (fade > 0.05) {
            ctx.fillStyle = `rgba(251, 191, 36, ${fade * 0.78})`;
            ctx.beginPath();
            ctx.arc(cx + Math.cos(b.a) * maxR * b.d, cy + Math.sin(b.a) * maxR * b.d, 3.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (scene === 'bruce') {
        // Vertical hex rain + subtle RF sine ribbon
        ctx.font = '11px "JetBrains Mono", monospace';
        for (const col of hexCols) {
          const x = col.x * width;
          const headY = ((col.y + t * col.speed) % 1.2) * height;
          for (let j = 0; j < 7; j++) {
            const y = headY - j * 16;
            if (y < 0 || y > height) continue;
            const alpha = (1 - j / 7) * 0.22;
            ctx.fillStyle = j % 2 === 0 ? `rgba(244, 63, 94, ${alpha})` : `rgba(192, 132, 252, ${alpha * 0.85})`;
            const ch = hexChars[(col.seed + j + Math.floor(t * 6)) % 16];
            ctx.fillText(ch, x, y);
          }
        }
        ctx.strokeStyle = 'rgba(225, 29, 72, 0.28)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let x = 0; x <= width; x += 14) {
          const y = height * 0.72 + Math.sin(x * 0.012 + t * 2.5) * 20 * Math.cos(x * 0.004 - t * 0.8);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else if (scene === 'radio') {
        // Dual AFSK 1200-baud oscilloscope waves
        ctx.strokeStyle = 'rgba(34, 197, 94, 0.08)';
        ctx.lineWidth = 1;
        for (let gx = 0; gx < width; gx += 64) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, height);
          ctx.stroke();
        }
        for (let w = 0; w < 2; w++) {
          ctx.strokeStyle = w === 0 ? 'rgba(74, 222, 128, 0.34)' : 'rgba(34, 197, 94, 0.16)';
          ctx.lineWidth = w === 0 ? 1.8 : 1.1;
          ctx.beginPath();
          for (let x = 0; x <= width; x += 8) {
            const freq = Math.sin(x * 0.005 + t * 0.9) > 0 ? 0.045 : 0.025;
            const y = height * (0.64 + w * 0.08) + Math.sin(x * freq + t * 4.2 + w) * (w === 0 ? 22 : 13);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      } else if (scene === 'voice') {
        // Reactive audio equalizer bars + concentric acoustic rings
        const cx = width * 0.72;
        const cy = height * 0.44;
        for (let r = 0; r < 3; r++) {
          const radius = 80 + r * 54 + Math.sin(t * 2 + r) * 8;
          ctx.strokeStyle = `rgba(34, 211, 238, ${0.18 - r * 0.04})`;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.stroke();
        }
        const barCount = 42;
        const barW = Math.max(3, Math.floor((width * 0.46) / barCount));
        const startX = width * 0.5;
        for (let i = 0; i < barCount; i++) {
          const env = Math.sin((i / barCount) * Math.PI);
          const h = (12 + Math.abs(Math.sin(t * 3.1 + i * 0.42)) * 56) * env;
          ctx.fillStyle = `rgba(6, 182, 212, ${0.12 + env * 0.25})`;
          ctx.fillRect(startX + i * barW, height * 0.74 - h / 2, barW - 2, h);
        }
      } else if (scene === 'mesh') {
        // Drifting LoRa mesh constellation with hopping links
        const pts = meshNodes.map((n, i) => ({
          x: ((n.x + n.vx * t + 10) % 1) * width,
          y: ((n.y + n.vy * t + 10) % 1) * height,
          idx: i,
        }));
        ctx.lineWidth = 1;
        for (let i = 0; i < pts.length; i++) {
          for (let j = i + 1; j < pts.length; j++) {
            const dx = pts[i].x - pts[j].x;
            const dy = pts[i].y - pts[j].y;
            const dist = Math.hypot(dx, dy);
            if (dist < 230) {
              const alpha = (1 - dist / 230) * 0.26;
              ctx.strokeStyle = `rgba(103, 234, 148, ${alpha})`;
              ctx.beginPath();
              ctx.moveTo(pts[i].x, pts[i].y);
              ctx.lineTo(pts[j].x, pts[j].y);
              ctx.stroke();

              // Occasional packet hop pulse
              if ((i + j) % 7 === 0) {
                const p = (t * 0.5 + i * 0.13) % 1;
                ctx.fillStyle = '#bbf7d0';
                ctx.beginPath();
                ctx.arc(pts[i].x + (pts[j].x - pts[i].x) * p, pts[i].y + (pts[j].y - pts[i].y) * p, 2.2, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }
          ctx.fillStyle = 'rgba(103, 234, 148, 0.55)';
          ctx.beginPath();
          ctx.arc(pts[i].x, pts[i].y, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (scene === 'marauder') {
        // 2.4GHz channel spectrum spikes + sweeping baseline
        const bars = 56;
        const step = width / bars;
        for (let i = 0; i < bars; i++) {
          const chPeak =
            Math.exp(-Math.pow((i - 12) / 4, 2)) +
            0.8 * Math.exp(-Math.pow((i - 28) / 5, 2)) +
            0.9 * Math.exp(-Math.pow((i - 44) / 4, 2));
          const jitter = 0.35 + 0.65 * Math.abs(Math.sin(t * 4.4 + i * 1.1));
          const bh = 16 + chPeak * jitter * 120;
          ctx.fillStyle = `rgba(239, 68, 68, ${0.12 + chPeak * 0.22})`;
          ctx.fillRect(i * step + 1, height - bh, Math.max(2, step - 3), bh);
        }
      } else if (scene === 'csi') {
        // Animated Wi-Fi CSI subcarrier interference waves + TX/RX pulse + spatial pose wireframe
        const midY = height * 0.48;
        const leftX = width * 0.14;
        const rightX = width * 0.86;
        // Expanding RF rings from TX/RX CSI nodes
        for (const [nx, phaseOff] of [[leftX, 0], [rightX, 1.8]] as const) {
          for (let r = 0; r < 3; r++) {
            const p = ((t * 0.42 + r * 0.33 + phaseOff) % 1);
            ctx.strokeStyle = `rgba(167, 139, 250, ${(1 - p) * 0.28})`;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(nx, midY, 18 + p * Math.min(width, height) * 0.36, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.fillStyle = '#c4b5fd';
          ctx.beginPath();
          ctx.arc(nx, midY, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
        // Flowing multi-subcarrier CSI waves
        for (let w = 0; w < 5; w++) {
          ctx.strokeStyle = `rgba(167, 139, 250, ${0.12 + (w % 2) * 0.12})`;
          ctx.lineWidth = w === 2 ? 2.0 : 1.1;
          ctx.beginPath();
          const steps = 64;
          for (let i = 0; i <= steps; i++) {
            const frac = i / steps;
            const x = frac * width;
            const env = Math.sin(frac * Math.PI);
            const y =
              midY +
              (w - 2) * 26 +
              Math.sin(frac * (10 + w * 2) - t * (1.8 + w * 0.28)) * 34 * env +
              Math.cos(frac * 22 + t * 2.1 + w) * 8 * env;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
        // Subtle pulsing DensePose wireframe hint right of center
        const px = width * 0.68;
        const py = height * 0.42;
        const breathe = Math.sin(t * 2.0) * 4;
        const joints: Array<[number, number]> = [
          [px, py - 88 + breathe],
          [px, py - 58 + breathe],
          [px - 38, py - 34 + breathe],
          [px - 56, py + 12],
          [px + 42, py - 40 + breathe],
          [px + 66, py - 74 - breathe],
          [px, py + 6],
          [px - 26, py + 62],
          [px - 34, py + 114],
          [px + 28, py + 60],
          [px + 38, py + 114],
        ];
        const bones: Array<[number, number]> = [
          [0, 1], [1, 2], [2, 3], [1, 4], [4, 5], [1, 6], [6, 7], [7, 8], [6, 9], [9, 10],
        ];
        ctx.strokeStyle = 'rgba(196, 181, 253, 0.28)';
        ctx.lineWidth = 2;
        for (const [a, b] of bones) {
          ctx.beginPath();
          ctx.moveTo(joints[a][0], joints[a][1]);
          ctx.lineTo(joints[b][0], joints[b][1]);
          ctx.stroke();
        }
        ctx.fillStyle = '#a78bfa';
        for (const [jx, jy] of joints) {
          ctx.beginPath();
          ctx.arc(jx, jy, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // Custom silicon PCB orthogonal circuit trace grid
        ctx.strokeStyle = 'rgba(203, 213, 225, 0.11)';
        ctx.lineWidth = 1.25;
        const rows = 9;
        for (let r = 1; r <= rows; r++) {
          const y = (r / (rows + 1)) * height;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(width * 0.42, y);
          ctx.lineTo(width * 0.48, y + (r % 2 === 0 ? 22 : -22));
          ctx.lineTo(width, y + (r % 2 === 0 ? 22 : -22));
          ctx.stroke();

          // Signal pulse traveling horizontally
          const px = ((t * 140 + r * 190) % (width + 120)) - 60;
          const py = px > width * 0.48 ? y + (r % 2 === 0 ? 22 : -22) : y;
          ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
          ctx.beginPath();
          ctx.arc(px, py, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }

    const drawStatic = () => {
      if (!running) return;
      resize();
      drawFrame(prefersReduced ? 1.4 : 2.2);
    };
    // Paint one deterministic frame during idle time instead of running a
    // continuous 24fps full-screen canvas loop (keeps mobile CPUs / battery calm).
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: {timeout: number}) => number;
    };
    const scheduleDraw = () => {
      if (typeof w.requestIdleCallback === 'function') {
        w.requestIdleCallback(drawStatic, {timeout: 2500});
      } else {
        frameTimer = window.setTimeout(drawStatic, 400);
      }
    };
    if (document.readyState === 'complete') scheduleDraw();
    else window.addEventListener('load', scheduleDraw, {once: true});

    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(drawStatic, 200);
    };
    window.addEventListener('resize', onResize);

    return () => {
      running = false;
      window.removeEventListener('load', scheduleDraw);
      window.removeEventListener('resize', onResize);
      window.clearTimeout(resizeTimer);
      window.clearTimeout(frameTimer);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [scene, subtle]);

  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#030d10]"
      aria-hidden="true"
    >
      {/* Firmware hero photography backdrop (very subtle behind CRT terminal) */}
      {imageUrl && (
        <div
          key={imageUrl}
          aria-hidden="true"
          className={`absolute inset-0 bg-cover bg-center transition-opacity duration-700 ${
            subtle ? 'opacity-[0.08]' : 'opacity-[0.14]'
          }`}
          style={{backgroundImage: `url(${imageUrl})`}}
        />
      )}

      {/* Subtle cyan CRT micro-grid & teal radial wash */}
      <div className="cyber-grid absolute inset-0 opacity-70" />
      <div
        className="absolute inset-0 transition-all duration-700"
        style={{
          background: `radial-gradient(circle at 50% 35%, rgba(40, 229, 245, 0.11) 0%, rgba(3, 13, 16, 0.86) 62%, #02080a 100%)`,
        }}
      />

      {/* Dynamic procedural animation canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full opacity-55" />

      {/* CRT scanline & faint red chassis rim */}
      <div className="terminal-scanlines absolute inset-0" />
      <div className="crt-chassis-rim absolute inset-0" />
    </div>
  );
}
