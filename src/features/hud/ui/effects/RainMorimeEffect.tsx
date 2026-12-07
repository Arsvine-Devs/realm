import { useEffect, useRef } from 'react';
import { listenForWebglContextLoss } from '@/features/hud/model/webgl-context-loss';

const VERTEX_SHADER = `#version 300 es
  out vec2 vUv;
  void main() {
    vUv = vec2(gl_VertexID == 1 ? 2.0 : 0.0, gl_VertexID == 2 ? 2.0 : 0.0);
    gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform float time;
  out vec4 color;

  float rand(vec2 co) {
    return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
  }

  void main() {
    float scanline = sin(vUv.y * 800.0 + time * 0.5) * 0.5 + 0.5;
    float noise = (rand(vUv + time * 0.01) - 0.5) * 0.15 * 0.1;
    color = vec4(vec3(scanline * 0.6 * 0.05), clamp(scanline * 0.02 + noise * 0.05, 0.0, 0.1));
  }
`;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

function createRainRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    powerPreference: 'low-power',
  });
  if (!gl) return null;

  const program = gl.createProgram();
  if (!program) return null;
  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  if (vertex && fragment) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.detachShader(program, vertex);
    gl.detachShader(program, fragment);
  }
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const time = gl.getUniformLocation(program, 'time');
  gl.useProgram(program);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  return {
    resize() {
      const ratio = Math.min(window.devicePixelRatio, 2);
      canvas.width = Math.floor(window.innerWidth * ratio);
      canvas.height = Math.floor(window.innerHeight * ratio);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    },
    render(elapsed: number) {
      gl.uniform1f(time, elapsed);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.useProgram(null);
      gl.deleteProgram(program);
    },
  };
}

export default function RainMorimeEffect({ onContextLost }: { onContextLost: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = createRainRenderer(canvas);
    if (!renderer) return;

    let pendingFrame: number | null = null;
    let lastFrame: number | null = null;
    let elapsed = 0;
    let contextLost = false;

    const render = (timestamp: number) => {
      if (lastFrame !== null) elapsed += timestamp - lastFrame;
      lastFrame = timestamp;
      renderer.render(elapsed / 1000);
      pendingFrame = window.requestAnimationFrame(render);
    };

    const pause = () => {
      if (pendingFrame !== null) window.cancelAnimationFrame(pendingFrame);
      pendingFrame = null;
      lastFrame = null;
    };

    const updateVisibility = () => {
      if (document.hidden) pause();
      else if (pendingFrame === null && !contextLost) {
        pendingFrame = window.requestAnimationFrame(render);
      }
    };

    const removeContextLossListener = listenForWebglContextLoss(canvas, () => {
      contextLost = true;
      pause();
      onContextLost();
    });
    renderer.resize();
    updateVisibility();
    document.addEventListener('visibilitychange', updateVisibility);
    window.addEventListener('resize', renderer.resize);

    return () => {
      pause();
      window.removeEventListener('resize', renderer.resize);
      document.removeEventListener('visibilitychange', updateVisibility);
      removeContextLossListener();
      renderer.dispose();
    };
  }, [onContextLost]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        zIndex: -1,
        pointerEvents: 'none',
      }}
    />
  );
}
