"use client";

/**
 * Animated WebGL backdrop in the "silk / mesh drift" style of the 21st.dev
 * Shader Builder backgrounds (for example
 * https://21st.dev/@pogotka/components/hero-anim-1): domain-warped noise in
 * deep navy and indigo with faint amber light, a swirl that follows the
 * pointer, and film grain. Zero dependencies. Renders at reduced resolution,
 * pauses off-screen, and draws one still frame with reduced motion or a CSS
 * gradient when WebGL is unavailable.
 */

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

const VERTEX = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

const FRAGMENT = `
precision mediump float;
uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;
uniform float u_intensity;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
  return v;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y;
  vec2 m = (u_mouse - 0.5) * vec2(u_res.x / u_res.y, 1.0);

  // Swirl the field around the pointer.
  vec2 d = p - m;
  float ang = 0.9 * exp(-dot(d, d) * 3.5);
  float c = cos(ang), s = sin(ang);
  p = m + mat2(c, -s, s, c) * d;

  float t = u_time * 0.045;
  vec2 q = vec2(fbm(p * 1.3 + vec2(0.0, t)), fbm(p * 1.3 + vec2(5.2, 1.3 - t)));
  vec2 r = vec2(fbm(p * 1.5 + 3.0 * q + vec2(1.7, 9.2) + 1.5 * t),
                fbm(p * 1.5 + 3.0 * q + vec2(8.3, 2.8) - t));
  float f = fbm(p * 1.1 + 3.0 * r);

  vec3 night = vec3(0.024, 0.035, 0.075);
  vec3 navy = vec3(0.075, 0.13, 0.34);
  vec3 indigo = vec3(0.27, 0.17, 0.55);
  vec3 amber = vec3(1.0, 0.74, 0.22);

  vec3 col = mix(night, navy, smoothstep(0.25, 0.85, f));
  col = mix(col, indigo, smoothstep(0.55, 1.05, length(q)) * 0.65);
  col += amber * pow(smoothstep(0.5, 1.0, r.x * f * 1.7), 3.0) * 0.5;
  col = mix(night, col, u_intensity);

  // Darker toward the bottom so content stays readable, then grain.
  col *= mix(0.45, 1.0, smoothstep(0.0, 0.85, uv.y));
  col += (hash(gl_FragCoord.xy + fract(u_time * 7.0)) - 0.5) * 0.04;
  gl_FragColor = vec4(col, 1.0);
}
`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

export function ShaderBackdrop({ className, intensity = 1 }: { className?: string; intensity?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Any failure here leaves the CSS gradient in place; the backdrop is decoration.
    try {
      return setup(canvas, intensity);
    } catch {
      return;
    }
  }, [intensity]);

  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 -z-10 overflow-hidden",
        // Shown until WebGL draws, and kept if it never does.
        "bg-[radial-gradient(60%_50%_at_75%_30%,rgba(69,44,140,0.55),transparent),radial-gradient(50%_40%_at_20%_20%,rgba(19,34,87,0.8),transparent)] bg-night",
        className,
      )}
    >
      <canvas ref={canvasRef} className="h-full w-full opacity-0 transition-opacity duration-1000 data-[ready=true]:opacity-100" />
    </div>
  );
}

function setup(canvas: HTMLCanvasElement, intensity: number): (() => void) | undefined {
    const gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: false, powerPreference: "low-power" });
    if (!gl) return;

    const vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vs || !fs || !program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(program, "u_res");
    const uTime = gl.getUniformLocation(program, "u_time");
    const uMouse = gl.getUniformLocation(program, "u_mouse");
    const uIntensity = gl.getUniformLocation(program, "u_intensity");
    gl.uniform1f(uIntensity, intensity);

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // The field is soft, so half resolution looks the same and costs a quarter.
    const scale = 0.5;
    const mouse = { x: 0.7, y: 0.6, tx: 0.7, ty: 0.6 };
    let frame = 0;
    let visible = true;
    const started = performance.now();

    function resize() {
      const w = Math.max(1, Math.round(canvas!.clientWidth * scale));
      const h = Math.max(1, Math.round(canvas!.clientHeight * scale));
      canvas!.width = w;
      canvas!.height = h;
      gl!.viewport(0, 0, w, h);
      gl!.uniform2f(uRes, w, h);
      if (reduce) render(18);
    }

    function render(seconds: number) {
      mouse.x += (mouse.tx - mouse.x) * 0.04;
      mouse.y += (mouse.ty - mouse.y) * 0.04;
      gl!.uniform1f(uTime, seconds);
      gl!.uniform2f(uMouse, mouse.x, mouse.y);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    }

    function tick(now: number) {
      render((now - started) / 1000 + 18);
      frame = visible && !lost ? requestAnimationFrame(tick) : 0;
    }

    function start() {
      if (reduce || frame || lost) return;
      frame = requestAnimationFrame(tick);
    }
    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    }

    function onPointer(e: PointerEvent) {
      const rect = canvas!.getBoundingClientRect();
      if (e.clientY < rect.top || e.clientY > rect.bottom) return;
      mouse.tx = (e.clientX - rect.left) / rect.width;
      mouse.ty = 1 - (e.clientY - rect.top) / rect.height;
    }

    // The GPU can drop the context (driver reset, too many tabs). Stop drawing and fall back to the gradient.
    let lost = false;
    const onLost = (e: Event) => {
      e.preventDefault();
      lost = true;
      stop();
      canvas.dataset.ready = "false";
    };
    canvas.addEventListener("webglcontextlost", onLost);

    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => !lost && resize());
    ro?.observe(canvas);
    const io =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting && document.visibilityState === "visible";
            if (visible) start();
            else stop();
          });
    io?.observe(canvas);
    const onVisibility = () => {
      visible = document.visibilityState === "visible";
      if (lost) return;
      if (visible) start();
      else stop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pointermove", onPointer, { passive: true });

    resize();
    canvas.dataset.ready = "true";
    start();

    return () => {
      stop();
      ro?.disconnect();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointermove", onPointer);
      canvas.removeEventListener("webglcontextlost", onLost);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
}
