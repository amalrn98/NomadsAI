"use client";

/**
 * Dotted travel globe. Based on the 21st.dev "Interactive Globe"
 * (https://21st.dev/@dev.yadhakim/components/interactive-globe): pure canvas,
 * Fibonacci-distributed dots, glowing arcs with travelling light, pulsing
 * city markers, drag to rotate and auto-rotate when idle. Written for
 * NomadsAI: dots are limited to land so the continents show, arcs follow
 * great circles, and drawing pauses off-screen and with reduced motion.
 */

import { useEffect, useRef } from "react";
import { LAND_BITS, LAND_H, LAND_W } from "@/lib/landmask";
import { cn } from "@/lib/utils";

type City = { name: string; lat: number; lon: number };

const CITIES: City[] = [
  { name: "London", lat: 51.5, lon: -0.13 },
  { name: "Lisbon", lat: 38.72, lon: -9.14 },
  { name: "Marrakech", lat: 31.63, lon: -7.99 },
  { name: "Reykjavik", lat: 64.15, lon: -21.94 },
  { name: "New York", lat: 40.71, lon: -74.0 },
  { name: "Mexico City", lat: 19.43, lon: -99.13 },
  { name: "Istanbul", lat: 41.0, lon: 28.98 },
  { name: "Dubai", lat: 25.2, lon: 55.27 },
  { name: "Jaipur", lat: 26.91, lon: 75.79 },
  { name: "Kochi", lat: 9.93, lon: 76.27 },
  { name: "Hanoi", lat: 21.03, lon: 105.85 },
  { name: "Kyoto", lat: 35.01, lon: 135.77 },
  { name: "Bali", lat: -8.65, lon: 115.2 },
  { name: "Sydney", lat: -33.87, lon: 151.21 },
  { name: "Cape Town", lat: -33.92, lon: 18.42 },
];

const ROUTES: [string, string][] = [
  ["London", "Jaipur"],
  ["Jaipur", "Kochi"],
  ["Dubai", "Istanbul"],
  ["Lisbon", "Marrakech"],
  ["Reykjavik", "London"],
  ["New York", "Reykjavik"],
  ["New York", "Mexico City"],
  ["Hanoi", "Kyoto"],
  ["Kochi", "Bali"],
  ["Bali", "Sydney"],
  ["Dubai", "Cape Town"],
  ["Dubai", "Hanoi"],
  ["London", "New York"],
];

type Vec = [number, number, number];

const RAD = Math.PI / 180;

function toVec(lat: number, lon: number): Vec {
  const la = lat * RAD;
  const lo = lon * RAD;
  return [Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo)];
}

function isLand(lat: number, lon: number, bits: Uint8Array) {
  const row = Math.min(LAND_H - 1, Math.max(0, Math.floor(90 - lat)));
  const col = ((Math.floor(lon + 180) % LAND_W) + LAND_W) % LAND_W;
  const i = row * LAND_W + col;
  return (bits[i >> 3] >> (i & 7)) & 1;
}

function landDots(count: number): Vec[] {
  const raw = atob(LAND_BITS);
  const bits = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bits[i] = raw.charCodeAt(i);
  const dots: Vec[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const lat = Math.asin(y) / RAD;
    const lon = ((((i * golden) / RAD) % 360) + 360) % 360 - 180;
    if (isLand(lat, lon, bits)) dots.push(toVec(lat, lon));
  }
  return dots;
}

/** Points along the great circle from a to b, lifted off the surface in the middle. */
function arcPoints(a: Vec, b: Vec, steps = 48): Vec[] {
  const dot = Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const omega = Math.acos(dot);
  const sin = Math.sin(omega) || 1;
  const lift = 0.08 + omega * 0.16;
  const out: Vec[] = [];
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const k1 = Math.sin((1 - t) * omega) / sin;
    const k2 = Math.sin(t * omega) / sin;
    const h = 1 + Math.sin(Math.PI * t) * lift;
    out.push([(a[0] * k1 + b[0] * k2) * h, (a[1] * k1 + b[1] * k2) * h, (a[2] * k1 + b[2] * k2) * h]);
  }
  return out;
}

export function Globe({ className, labels = true }: { className?: string; labels?: boolean }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!wrap || !canvas || !ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dots = landDots(16000);
    const cities = new Map(CITIES.map((c) => [c.name, toVec(c.lat, c.lon)]));
    const arcs = ROUTES.map(([from, to], i) => ({
      points: arcPoints(cities.get(from)!, cities.get(to)!),
      offset: (i * 0.37) % 1,
      speed: 0.11 + ((i * 7) % 5) * 0.018,
    }));

    // Start with Europe, the Gulf and India facing the viewer.
    let yaw = -40 * RAD;
    let pitch = 22 * RAD;
    let velocity = 0;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let idleSince = 0;
    let size = 0;
    let dpr = 1;
    let visible = true;
    let frame = 0;
    let last = performance.now();
    let clock = 0;

    function resize() {
      const rect = wrap!.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      size = Math.min(rect.width, rect.height);
      canvas!.width = Math.round(rect.width * dpr);
      canvas!.height = Math.round(rect.height * dpr);
      canvas!.style.width = `${rect.width}px`;
      canvas!.style.height = `${rect.height}px`;
      if (reduce) draw();
    }

    function project(v: Vec, cy: number, sy: number, cp: number, sp: number) {
      // Rotate around the vertical axis, then tilt toward the viewer.
      const x1 = v[0] * cy + v[2] * sy;
      const z1 = -v[0] * sy + v[2] * cy;
      const y2 = v[1] * cp - z1 * sp;
      const z2 = v[1] * sp + z1 * cp;
      return [x1, y2, z2] as Vec;
    }

    function draw() {
      const w = canvas!.width / dpr;
      const h = canvas!.height / dpr;
      const R = size * 0.42;
      const cx = w / 2;
      const cyPos = h / 2;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx!.clearRect(0, 0, w, h);

      // Atmosphere and body.
      const glow = ctx!.createRadialGradient(cx, cyPos, R * 0.9, cx, cyPos, R * 1.28);
      glow.addColorStop(0, "rgba(120, 150, 255, 0.22)");
      glow.addColorStop(0.45, "rgba(90, 110, 230, 0.08)");
      glow.addColorStop(1, "rgba(90, 110, 230, 0)");
      ctx!.fillStyle = glow;
      ctx!.beginPath();
      ctx!.arc(cx, cyPos, R * 1.28, 0, Math.PI * 2);
      ctx!.fill();

      const body = ctx!.createRadialGradient(cx - R * 0.35, cyPos - R * 0.4, R * 0.1, cx, cyPos, R);
      body.addColorStop(0, "#16224A");
      body.addColorStop(0.7, "#0A1230");
      body.addColorStop(1, "#070C20");
      ctx!.fillStyle = body;
      ctx!.beginPath();
      ctx!.arc(cx, cyPos, R, 0, Math.PI * 2);
      ctx!.fill();
      ctx!.strokeStyle = "rgba(160, 180, 255, 0.18)";
      ctx!.lineWidth = 1;
      ctx!.stroke();

      const cyw = Math.cos(yaw);
      const syw = Math.sin(yaw);
      const cp = Math.cos(pitch);
      const sp = Math.sin(pitch);

      // Land dots, brighter toward the viewer.
      const dot = Math.max(1, R / 210);
      for (const v of dots) {
        const p = project(v, cyw, syw, cp, sp);
        if (p[2] <= 0) continue;
        ctx!.fillStyle = `rgba(200, 214, 255, ${0.12 + p[2] * 0.62})`;
        ctx!.fillRect(cx + p[0] * R - dot / 2, cyPos - p[1] * R - dot / 2, dot, dot);
      }

      const seen = (p: Vec) => p[2] > 0 || p[0] * p[0] + p[1] * p[1] > 1;

      // Routes and the light moving along them.
      for (const arc of arcs) {
        const pts = arc.points.map((v) => project(v, cyw, syw, cp, sp));
        ctx!.lineWidth = 1.2;
        ctx!.strokeStyle = "rgba(255, 197, 51, 0.28)";
        ctx!.beginPath();
        let open = false;
        for (const p of pts) {
          const x = cx + p[0] * R;
          const y = cyPos - p[1] * R;
          if (!seen(p)) {
            open = false;
            continue;
          }
          if (open) ctx!.lineTo(x, y);
          else ctx!.moveTo(x, y);
          open = true;
        }
        ctx!.stroke();

        const head = reduce ? 0.6 : (clock * arc.speed + arc.offset) % 1;
        const n = pts.length - 1;
        const tail = 10;
        const hi = Math.floor(head * n);
        for (let k = 0; k < tail; k++) {
          const i = hi - k;
          if (i < 1) break;
          const a = pts[i - 1];
          const b = pts[i];
          if (!seen(a) || !seen(b)) continue;
          const alpha = (1 - k / tail) ** 2;
          ctx!.strokeStyle = `rgba(255, 220, 140, ${alpha})`;
          ctx!.lineWidth = 2.4 - (k / tail) * 1.6;
          ctx!.beginPath();
          ctx!.moveTo(cx + a[0] * R, cyPos - a[1] * R);
          ctx!.lineTo(cx + b[0] * R, cyPos - b[1] * R);
          ctx!.stroke();
        }
        const hp = pts[hi];
        if (hp && seen(hp)) {
          ctx!.fillStyle = "rgba(255, 244, 210, 0.95)";
          ctx!.shadowColor = "rgba(255, 197, 51, 0.9)";
          ctx!.shadowBlur = 12;
          ctx!.beginPath();
          ctx!.arc(cx + hp[0] * R, cyPos - hp[1] * R, 2.2, 0, Math.PI * 2);
          ctx!.fill();
          ctx!.shadowBlur = 0;
        }
      }

      // City markers with a pulse.
      ctx!.font = "500 11px 'Public Sans Variable', system-ui, sans-serif";
      for (const [name, v] of cities) {
        const p = project(v, cyw, syw, cp, sp);
        if (p[2] <= 0.05) continue;
        const x = cx + p[0] * R;
        const y = cyPos - p[1] * R;
        const pulse = reduce ? 0.4 : (clock * 0.6 + (x + y) * 0.003) % 1;
        ctx!.strokeStyle = `rgba(255, 197, 51, ${(1 - pulse) * 0.7 * p[2]})`;
        ctx!.lineWidth = 1;
        ctx!.beginPath();
        ctx!.arc(x, y, 3 + pulse * 9, 0, Math.PI * 2);
        ctx!.stroke();
        ctx!.fillStyle = "#FFC533";
        ctx!.beginPath();
        ctx!.arc(x, y, 2.4, 0, Math.PI * 2);
        ctx!.fill();
        if (labels && R > 150 && p[2] > 0.35) {
          ctx!.fillStyle = `rgba(234, 240, 250, ${Math.min(0.85, (p[2] - 0.35) * 2.2)})`;
          ctx!.fillText(name, x + 7, y + 4);
        }
      }
    }

    function tick(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      clock += dt;
      if (!dragging) {
        if (Math.abs(velocity) > 0.0001) {
          yaw += velocity;
          velocity *= 0.94;
        } else if (now - idleSince > 1200) {
          yaw += dt * 0.12;
        }
      }
      try {
        draw();
      } catch {
        // A drawing failure must not throw every frame; leave the last frame on screen.
        frame = 0;
        return;
      }
      frame = visible ? requestAnimationFrame(tick) : 0;
    }

    function start() {
      if (reduce || frame) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }

    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    }

    function onDown(e: PointerEvent) {
      dragging = true;
      velocity = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      try {
        canvas!.setPointerCapture(e.pointerId);
      } catch {
        /* pointer already released */
      }
    }
    function onMove(e: PointerEvent) {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      const step = dx / (size * 0.8);
      yaw += step;
      velocity = step;
      pitch = Math.max(-0.2, Math.min(0.75, pitch + dy / (size * 1.2)));
      if (reduce) draw();
    }
    function onUp(e: PointerEvent) {
      dragging = false;
      idleSince = performance.now();
      if (canvas!.hasPointerCapture(e.pointerId)) canvas!.releasePointerCapture(e.pointerId);
    }

    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    ro?.observe(wrap);
    const io = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && document.visibilityState === "visible";
      if (visible) start();
      else stop();
    });
    io?.observe(wrap);
    const onVisibility = () => {
      visible = document.visibilityState === "visible";
      if (visible) start();
      else stop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);

    resize();
    if (reduce) draw();
    else start();

    return () => {
      stop();
      ro?.disconnect();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
    };
  }, [labels]);

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="A globe with example travel routes between cities. Drag to turn it."
        className="absolute inset-0 cursor-grab touch-pan-y active:cursor-grabbing"
      />
    </div>
  );
}
