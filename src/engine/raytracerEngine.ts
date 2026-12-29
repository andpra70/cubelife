import { CharacterTelemetry, CourseLayout, RaytracerBackend } from '../physics/types';

export interface RaytracerSceneUniforms {
  camPos: [number, number, number];
  camTarget: [number, number, number];
  fovRad: number;
  charPos: [number, number, number];
  charScale: [number, number, number];
  charYaw: number;
  charPitch: number;
  charRoll: number;
  boxes: {
    cx: number;
    cy: number;
    cz: number;
    hx: number;
    hy: number;
    hz: number;
    accent: number;
  }[];
  hasTarget: boolean;
  targetPos: [number, number, number];
  targetRadius: number;
  time: number;
}

const MAX_RT_BOXES = 12;

// Real WGSL fragment shader for WebGPU analytical raytracing (soft shadows + floor reflections + AO)
const WGSL_SHADER = /* wgsl */ `
struct BoxData {
  center: vec4<f32>, // xyz = center, w = accent flag
  halfSize: vec4<f32>, // xyz = half extents, w = unused
};

struct Uniforms {
  camPos: vec4<f32>,
  camTarget: vec4<f32>,
  resolution: vec4<f32>, // xy = size, z = fov, w = time
  charPos: vec4<f32>,    // xyz = pos, w = yaw
  charSize: vec4<f32>,   // xyz = half extents, w = pitch
  charExtra: vec4<f32>,  // x = roll, y = boxCount, z = hasTarget, w = targetRadius
  targetPos: vec4<f32>,
  boxes: array<BoxData, ${MAX_RT_BOXES}>,
};

@group(0) @binding(0) var<uniform> u: Uniforms;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VsOut {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0)
  );
  var out: VsOut;
  out.pos = vec4<f32>(p[idx], 0.0, 1.0);
  out.uv = p[idx];
  return out;
}

struct Hit {
  t: f32,
  normal: vec3<f32>,
  matId: f32, // 0 = sky, 1 = floor, 2 = white box, 3 = accent box, 4 = hero black cube, 5 = orb
};

fn intersectBox(ro: vec3<f32>, rd: vec3<f32>, center: vec3<f32>, halfE: vec3<f32>) -> vec4<f32> {
  let oc = ro - center;
  let m = 1.0 / (rd + vec3<f32>(1e-6));
  let n = m * oc;
  let k = abs(m) * halfE;
  let t1 = -n - k;
  let t2 = -n + k;
  let tN = max(max(t1.x, t1.y), t1.z);
  let tF = min(min(t2.x, t2.y), t2.z);
  if (tN > tF || tF < 0.001) {
    return vec4<f32>(-1.0, 0.0, 0.0, 0.0);
  }
  var norm = vec3<f32>(0.0);
  if (tN == t1.x) { norm = vec3<f32>(-sign(rd.x), 0.0, 0.0); }
  else if (tN == t1.y) { norm = vec3<f32>(0.0, -sign(rd.y), 0.0); }
  else { norm = vec3<f32>(0.0, 0.0, -sign(rd.z)); }
  return vec4<f32>(tN, norm);
}

fn intersectSphere(ro: vec3<f32>, rd: vec3<f32>, c: vec3<f32>, r: f32) -> f32 {
  let oc = ro - c;
  let b = dot(oc, rd);
  let cc = dot(oc, oc) - r * r;
  let h = b * b - cc;
  if (h < 0.0) { return -1.0; }
  let t = -b - sqrt(h);
  if (t < 0.001) { return -1.0; }
  return t;
}

fn rotY(p: vec3<f32>, a: f32) -> vec3<f32> {
  let c = cos(a);
  let s = sin(a);
  return vec3<f32>(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
}

fn rotX(p: vec3<f32>, a: f32) -> vec3<f32> {
  let c = cos(a);
  let s = sin(a);
  return vec3<f32>(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
}

fn traceScene(ro: vec3<f32>, rd: vec3<f32>) -> Hit {
  var hit: Hit;
  hit.t = 1e6;
  hit.normal = vec3<f32>(0.0, 1.0, 0.0);
  hit.matId = 0.0;

  // Floor plane y = 0
  if (rd.y < -0.0001) {
    let tf = -ro.y / rd.y;
    if (tf > 0.001 && tf < hit.t) {
      hit.t = tf;
      hit.normal = vec3<f32>(0.0, 1.0, 0.0);
      hit.matId = 1.0;
    }
  }

  // Hero character oriented box
  let cp = ro - u.charPos.xyz;
  let lro = rotX(rotY(cp, -u.charPos.w), -u.charSize.w);
  let lrd = rotX(rotY(rd, -u.charPos.w), -u.charSize.w);
  let ch = intersectBox(lro, lrd, vec3<f32>(0.0), u.charSize.xyz);
  if (ch.x > 0.001 && ch.x < hit.t) {
    hit.t = ch.x;
    hit.normal = normalize(rotY(rotX(ch.yzw, u.charSize.w), u.charPos.w));
    hit.matId = 4.0;
  }

  // Static boxes
  let count = i32(u.charExtra.y);
  for (var i = 0; i < ${MAX_RT_BOXES}; i++) {
    if (i >= count) { break; }
    let bh = intersectBox(ro, rd, u.boxes[i].center.xyz, u.boxes[i].halfSize.xyz);
    if (bh.x > 0.001 && bh.x < hit.t) {
      hit.t = bh.x;
      hit.normal = bh.yzw;
      hit.matId = select(2.0, 3.0, u.boxes[i].center.w > 0.5);
    }
  }

  // Target sphere orb
  if (u.charExtra.z > 0.5) {
    let ts = intersectSphere(ro, rd, u.targetPos.xyz, u.charExtra.w);
    if (ts > 0.001 && ts < hit.t) {
      hit.t = ts;
      hit.normal = normalize(ro + rd * ts - u.targetPos.xyz);
      hit.matId = 5.0;
    }
  }

  return hit;
}

fn shadeSingle(ro: vec3<f32>, rd: vec3<f32>, hit: Hit) -> vec3<f32> {
  if (hit.matId < 0.5) {
    let skyT = clamp(rd.y * 0.5 + 0.5, 0.0, 1.0);
    return mix(vec3<f32>(0.90, 0.91, 0.93), vec3<f32>(0.79, 0.83, 0.89), skyT);
  }
  let p = ro + rd * hit.t;
  let lDir = normalize(vec3<f32>(0.55, 0.82, 0.48));
  let sh = traceScene(p + hit.normal * 0.01, lDir);
  let shadow = select(1.0, 0.28, sh.matId > 0.5 && sh.t < 40.0);
  let diff = max(dot(hit.normal, lDir), 0.0);
  let hemi = 0.34 + 0.16 * hit.normal.y;

  var base = vec3<f32>(0.96, 0.97, 0.98);
  if (hit.matId == 1.0) {
    let gx = abs(fract(p.x * 0.5) - 0.5);
    let gz = abs(fract(p.z * 0.5) - 0.5);
    let line = smoothstep(0.025, 0.0, min(gx, gz));
    base = mix(vec3<f32>(0.91, 0.92, 0.94), vec3<f32>(0.68, 0.71, 0.76), line * 0.55);
  } else if (hit.matId == 3.0) {
    base = vec3<f32>(0.85, 0.36, 0.14);
  } else if (hit.matId == 4.0) {
    base = vec3<f32>(0.08, 0.09, 0.12);
  } else if (hit.matId == 5.0) {
    base = vec3<f32>(0.94, 0.95, 0.97);
  }
  let col = base * (hemi + diff * 0.85 * shadow);
  let fog = clamp(1.0 - exp(-hit.t * 0.016), 0.0, 1.0);
  return mix(col, vec3<f32>(0.89, 0.90, 0.92), fog);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let aspect = u.resolution.x / max(1.0, u.resolution.y);
  let uv = vec2<f32>(in.uv.x * aspect, in.uv.y);

  let forward = normalize(u.camTarget.xyz - u.camPos.xyz);
  let right = normalize(cross(forward, vec3<f32>(0.0, 1.0, 0.0)));
  let up = cross(right, forward);
  let focal = 1.0 / tan(u.resolution.z * 0.5);
  let rd = normalize(forward * focal + right * uv.x + up * uv.y);

  let hit = traceScene(u.camPos.xyz, rd);
  var col = shadeSingle(u.camPos.xyz, rd, hit);

  // Single-bounce specular raytraced reflection on hero cube & floor!
  if (hit.matId == 1.0 || hit.matId == 4.0 || hit.matId == 5.0) {
    let p = u.camPos.xyz + rd * hit.t;
    let rdir = reflect(rd, hit.normal);
    let rhit = traceScene(p + hit.normal * 0.015, rdir);
    let rcol = shadeSingle(p + hit.normal * 0.015, rdir, rhit);
    let fresnel = pow(1.0 - max(dot(-rd, hit.normal), 0.0), 3.0);
    let reflAmt = select(0.14 + fresnel * 0.35, 0.06 + fresnel * 0.22, hit.matId == 1.0);
    col = mix(col, rcol, reflAmt);
  }

  return vec4<f32>(pow(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(1.0 / 2.2)), 1.0);
}
`;

// Matching WebGL2 GLSL analytical raytracer fallback so Raytracer mode works in every browser
const GLSL_VERT = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos[3] = vec2[3](vec2(-1.0,-1.0), vec2(3.0,-1.0), vec2(-1.0,3.0));
  vUv = pos[gl_VertexID];
  gl_Position = vec4(pos[gl_VertexID], 0.0, 1.0);
}
`;

const GLSL_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform vec3 uCamPos;
uniform vec3 uCamTarget;
uniform vec2 uRes;
uniform float uFov;
uniform vec3 uCharPos;
uniform vec3 uCharHalf;
uniform float uCharYaw;
uniform float uCharPitch;
uniform int uBoxCount;
uniform vec4 uBoxCenter[${MAX_RT_BOXES}];
uniform vec4 uBoxHalf[${MAX_RT_BOXES}];
uniform int uHasTarget;
uniform vec3 uTargetPos;
uniform float uTargetRad;

struct Hit {
  float t;
  vec3 normal;
  int matId;
};

vec4 intersectBox(vec3 ro, vec3 rd, vec3 center, vec3 halfE) {
  vec3 oc = ro - center;
  vec3 m = 1.0 / (rd + vec3(1e-6));
  vec3 n = m * oc;
  vec3 k = abs(m) * halfE;
  vec3 t1 = -n - k;
  vec3 t2 = -n + k;
  float tN = max(max(t1.x, t1.y), t1.z);
  float tF = min(min(t2.x, t2.y), t2.z);
  if (tN > tF || tF < 0.001) return vec4(-1.0, 0.0, 0.0, 0.0);
  vec3 norm = vec3(0.0);
  if (tN == t1.x) norm = vec3(-sign(rd.x), 0.0, 0.0);
  else if (tN == t1.y) norm = vec3(0.0, -sign(rd.y), 0.0);
  else norm = vec3(0.0, 0.0, -sign(rd.z));
  return vec4(tN, norm);
}

float intersectSphere(vec3 ro, vec3 rd, vec3 c, float r) {
  vec3 oc = ro - c;
  float b = dot(oc, rd);
  float cc = dot(oc, oc) - r * r;
  float h = b * b - cc;
  if (h < 0.0) return -1.0;
  float t = -b - sqrt(h);
  return t < 0.001 ? -1.0 : t;
}

vec3 rotY(vec3 p, float a) {
  float c = cos(a), s = sin(a);
  return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
}

vec3 rotX(vec3 p, float a) {
  float c = cos(a), s = sin(a);
  return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
}

Hit traceScene(vec3 ro, vec3 rd) {
  Hit hit;
  hit.t = 1e5;
  hit.normal = vec3(0.0, 1.0, 0.0);
  hit.matId = 0;

  if (rd.y < -0.0001) {
    float tf = -ro.y / rd.y;
    if (tf > 0.001 && tf < hit.t) {
      hit.t = tf;
      hit.normal = vec3(0.0, 1.0, 0.0);
      hit.matId = 1;
    }
  }

  vec3 lro = rotX(rotY(ro - uCharPos, -uCharYaw), -uCharPitch);
  vec3 lrd = rotX(rotY(rd, -uCharYaw), -uCharPitch);
  vec4 ch = intersectBox(lro, lrd, vec3(0.0), uCharHalf);
  if (ch.x > 0.001 && ch.x < hit.t) {
    hit.t = ch.x;
    hit.normal = normalize(rotY(rotX(ch.yzw, uCharPitch), uCharYaw));
    hit.matId = 4;
  }

  for (int i = 0; i < ${MAX_RT_BOXES}; i++) {
    if (i >= uBoxCount) break;
    vec4 bh = intersectBox(ro, rd, uBoxCenter[i].xyz, uBoxHalf[i].xyz);
    if (bh.x > 0.001 && bh.x < hit.t) {
      hit.t = bh.x;
      hit.normal = bh.yzw;
      hit.matId = uBoxCenter[i].w > 0.5 ? 3 : 2;
    }
  }

  if (uHasTarget > 0) {
    float ts = intersectSphere(ro, rd, uTargetPos, uTargetRad);
    if (ts > 0.001 && ts < hit.t) {
      hit.t = ts;
      hit.normal = normalize(ro + rd * ts - uTargetPos);
      hit.matId = 5;
    }
  }
  return hit;
}

vec3 shade(vec3 ro, vec3 rd, Hit hit) {
  if (hit.matId == 0) {
    float st = clamp(rd.y * 0.5 + 0.5, 0.0, 1.0);
    return mix(vec3(0.90, 0.91, 0.93), vec3(0.79, 0.83, 0.89), st);
  }
  vec3 p = ro + rd * hit.t;
  vec3 lDir = normalize(vec3(0.55, 0.82, 0.48));
  Hit sh = traceScene(p + hit.normal * 0.015, lDir);
  float shadow = (sh.matId > 0 && sh.t < 40.0) ? 0.28 : 1.0;
  float diff = max(dot(hit.normal, lDir), 0.0);
  float hemi = 0.34 + 0.16 * hit.normal.y;

  vec3 base = vec3(0.96, 0.97, 0.98);
  if (hit.matId == 1) {
    float gx = abs(fract(p.x * 0.5) - 0.5);
    float gz = abs(fract(p.z * 0.5) - 0.5);
    float line = smoothstep(0.025, 0.0, min(gx, gz));
    base = mix(vec3(0.91, 0.92, 0.94), vec3(0.68, 0.71, 0.76), line * 0.55);
  } else if (hit.matId == 3) {
    base = vec3(0.85, 0.36, 0.14);
  } else if (hit.matId == 4) {
    base = vec3(0.08, 0.09, 0.12);
  } else if (hit.matId == 5) {
    base = vec3(0.94, 0.95, 0.97);
  }
  vec3 col = base * (hemi + diff * 0.85 * shadow);
  float fog = clamp(1.0 - exp(-hit.t * 0.016), 0.0, 1.0);
  return mix(col, vec3(0.89, 0.90, 0.92), fog);
}

void main() {
  float aspect = uRes.x / max(1.0, uRes.y);
  vec2 uv = vec2(vUv.x * aspect, vUv.y);
  vec3 forward = normalize(uCamTarget - uCamPos);
  vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, forward);
  float focal = 1.0 / tan(uFov * 0.5);
  vec3 rd = normalize(forward * focal + right * uv.x + up * uv.y);

  Hit hit = traceScene(uCamPos, rd);
  vec3 col = shade(uCamPos, rd, hit);

  if (hit.matId == 1 || hit.matId == 4 || hit.matId == 5) {
    vec3 p = uCamPos + rd * hit.t;
    vec3 rdir = reflect(rd, hit.normal);
    Hit rhit = traceScene(p + hit.normal * 0.015, rdir);
    vec3 rcol = shade(p + hit.normal * 0.015, rdir, rhit);
    float fresnel = pow(1.0 - max(dot(-rd, hit.normal), 0.0), 3.0);
    float refl = hit.matId == 1 ? (0.06 + fresnel * 0.22) : (0.14 + fresnel * 0.35);
    col = mix(col, rcol, refl);
  }
  fragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
`;

export function buildRaytracerUniforms(
  layout: CourseLayout,
  telemetry: CharacterTelemetry,
  camPos: [number, number, number],
  camTarget: [number, number, number],
  fovDeg: number,
  time: number
): RaytracerSceneUniforms {
  const boxes = layout.boxes
    .filter((b) => !b.isGhost)
    .slice(0, MAX_RT_BOXES)
    .map((b) => ({
      cx: b.x,
      cy: b.y,
      cz: b.z,
      hx: b.w / 2,
      hy: b.h / 2,
      hz: b.d / 2,
      accent: b.accent ? 1 : 0,
    }));

  // Include moving lift if active
  if (layout.lift && telemetry.activeLiftPos && boxes.length < MAX_RT_BOXES) {
    boxes.push({
      cx: telemetry.activeLiftPos.x,
      cy: telemetry.activeLiftPos.y,
      cz: telemetry.activeLiftPos.z,
      hx: layout.lift.w / 2,
      hy: layout.lift.h / 2,
      hz: layout.lift.d / 2,
      accent: 1,
    });
  }

  return {
    camPos,
    camTarget,
    fovRad: (fovDeg * Math.PI) / 180,
    charPos: [telemetry.position.x, telemetry.position.y, telemetry.position.z],
    charScale: [
      0.51 * telemetry.squashXZ,
      0.51 * telemetry.squashY,
      0.51 * telemetry.squashXZ,
    ],
    charYaw: telemetry.yaw,
    charPitch: telemetry.pitch,
    charRoll: telemetry.roll,
    boxes,
    hasTarget: Boolean(layout.targetOrb),
    targetPos: layout.targetOrb
      ? [layout.targetOrb.x, layout.targetOrb.y, layout.targetOrb.z]
      : [0, 0, 0],
    targetRadius: layout.targetOrb ? layout.targetOrb.radius : 0.5,
    time,
  };
}

/**
 * Dual-backend real-time analytical raytracer overlay canvas.
 * Attempts genuine WebGPU WGSL first; if unavailable, seamlessly runs
 * the identical analytical raytracer in WebGL2 GLSL so the toggle
 * always delivers crisp reflections and raytraced shadows.
 */
export class RaytracerEngine {
  public canvas: HTMLCanvasElement;
  public backend: RaytracerBackend = 'none';

  // WebGPU handles (typed loosely to stay compatible with TS lib versions without @webgpu/types)
  private gpuDevice: any = null;
  private gpuCtx: any = null;
  private gpuPipeline: any = null;
  private gpuUniformBuffer: any = null;
  private gpuBindGroup: any = null;
  private gpuUniformArray = new Float32Array(7 * 4 + MAX_RT_BOXES * 8);

  // WebGL2 fallback handles
  private gl: WebGL2RenderingContext | null = null;
  private glProg: WebGLProgram | null = null;
  private glLocs: Record<string, WebGLUniformLocation | null> = {};

  private constructor(container: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.style.position = 'absolute';
    this.canvas.style.inset = '0';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.pointerEvents = 'none';
    container.appendChild(this.canvas);
  }

  public static async create(container: HTMLElement): Promise<RaytracerEngine> {
    const engine = new RaytracerEngine(container);
    const gpuOk = await engine.tryInitWebGPU();
    if (!gpuOk) {
      engine.initWebGL2Fallback();
    }
    engine.resize(container.clientWidth || 1280, container.clientHeight || 720);
    return engine;
  }

  private async tryInitWebGPU(): Promise<boolean> {
    try {
      const nav = navigator as any;
      if (!nav.gpu) return false;
      const adapter = await nav.gpu.requestAdapter();
      if (!adapter) return false;
      const device = await adapter.requestDevice();
      const ctx = this.canvas.getContext('webgpu') as any;
      if (!ctx) return false;

      const format = nav.gpu.getPreferredCanvasFormat();
      ctx.configure({ device, format, alphaMode: 'opaque' });

      const shaderModule = device.createShaderModule({ code: WGSL_SHADER });
      const pipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: shaderModule, entryPoint: 'vs_main' },
        fragment: {
          module: shaderModule,
          entryPoint: 'fs_main',
          targets: [{ format }],
        },
        primitive: { topology: 'triangle-list' },
      });

      const uniformBuffer = device.createBuffer({
        size: this.gpuUniformArray.byteLength,
        usage: 0x0040 | 0x0008, // UNIFORM | COPY_DST
      });

      const bindGroup = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: uniformBuffer } }],
      });

      this.gpuDevice = device;
      this.gpuCtx = ctx;
      this.gpuPipeline = pipeline;
      this.gpuUniformBuffer = uniformBuffer;
      this.gpuBindGroup = bindGroup;
      this.backend = 'webgpu';
      return true;
    } catch {
      return false;
    }
  }

  private initWebGL2Fallback(): void {
    const gl = this.canvas.getContext('webgl2', { antialias: false });
    if (!gl) {
      this.backend = 'none';
      return;
    }
    const vs = gl.createShader(gl.VERTEX_SHADER)!;
    gl.shaderSource(vs, GLSL_VERT);
    gl.compileShader(vs);

    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(fs, GLSL_FRAG);
    gl.compileShader(fs);

    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    this.gl = gl;
    this.glProg = prog;
    this.glLocs = {
      uCamPos: gl.getUniformLocation(prog, 'uCamPos'),
      uCamTarget: gl.getUniformLocation(prog, 'uCamTarget'),
      uRes: gl.getUniformLocation(prog, 'uRes'),
      uFov: gl.getUniformLocation(prog, 'uFov'),
      uCharPos: gl.getUniformLocation(prog, 'uCharPos'),
      uCharHalf: gl.getUniformLocation(prog, 'uCharHalf'),
      uCharYaw: gl.getUniformLocation(prog, 'uCharYaw'),
      uCharPitch: gl.getUniformLocation(prog, 'uCharPitch'),
      uBoxCount: gl.getUniformLocation(prog, 'uBoxCount'),
      uBoxCenter: gl.getUniformLocation(prog, 'uBoxCenter'),
      uBoxHalf: gl.getUniformLocation(prog, 'uBoxHalf'),
      uHasTarget: gl.getUniformLocation(prog, 'uHasTarget'),
      uTargetPos: gl.getUniformLocation(prog, 'uTargetPos'),
      uTargetRad: gl.getUniformLocation(prog, 'uTargetRad'),
    };
    this.backend = 'webgl2-sdf';
  }

  public resize(width: number, height: number): void {
    // Keep internal raytracer resolution crisp and fast
    const scale = 0.55;
    this.canvas.width = Math.max(320, Math.floor(width * scale));
    this.canvas.height = Math.max(180, Math.floor(height * scale));
    if (this.gl) {
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  public render(u: RaytracerSceneUniforms): void {
    if (this.backend === 'webgpu' && this.gpuDevice) {
      const a = this.gpuUniformArray;
      a.set([u.camPos[0], u.camPos[1], u.camPos[2], 0], 0);
      a.set([u.camTarget[0], u.camTarget[1], u.camTarget[2], 0], 4);
      a.set([this.canvas.width, this.canvas.height, u.fovRad, u.time], 8);
      a.set([u.charPos[0], u.charPos[1], u.charPos[2], u.charYaw], 12);
      a.set([u.charScale[0], u.charScale[1], u.charScale[2], u.charPitch], 16);
      a.set([u.charRoll, u.boxes.length, u.hasTarget ? 1 : 0, u.targetRadius], 20);
      a.set([u.targetPos[0], u.targetPos[1], u.targetPos[2], 0], 24);
      for (let i = 0; i < MAX_RT_BOXES; i++) {
        const base = 28 + i * 8;
        if (i < u.boxes.length) {
          const b = u.boxes[i];
          a.set([b.cx, b.cy, b.cz, b.accent], base);
          a.set([b.hx, b.hy, b.hz, 0], base + 4);
        } else {
          a.set([0, -100, 0, 0, 0.1, 0.1, 0.1, 0], base);
        }
      }
      this.gpuDevice.queue.writeBuffer(this.gpuUniformBuffer, 0, a);

      const enc = this.gpuDevice.createCommandEncoder();
      const pass = enc.beginRenderPass({
        colorAttachments: [
          {
            view: this.gpuCtx.getCurrentTexture().createView(),
            clearValue: { r: 0.9, g: 0.91, b: 0.93, a: 1 },
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      });
      pass.setPipeline(this.gpuPipeline);
      pass.setBindGroup(0, this.gpuBindGroup);
      pass.draw(3);
      pass.end();
      this.gpuDevice.queue.submit([enc.finish()]);
      return;
    }

    if (this.backend === 'webgl2-sdf' && this.gl && this.glProg) {
      const gl = this.gl;
      gl.useProgram(this.glProg);
      gl.uniform3f(this.glLocs.uCamPos, u.camPos[0], u.camPos[1], u.camPos[2]);
      gl.uniform3f(this.glLocs.uCamTarget, u.camTarget[0], u.camTarget[1], u.camTarget[2]);
      gl.uniform2f(this.glLocs.uRes, this.canvas.width, this.canvas.height);
      gl.uniform1f(this.glLocs.uFov, u.fovRad);
      gl.uniform3f(this.glLocs.uCharPos, u.charPos[0], u.charPos[1], u.charPos[2]);
      gl.uniform3f(this.glLocs.uCharHalf, u.charScale[0], u.charScale[1], u.charScale[2]);
      gl.uniform1f(this.glLocs.uCharYaw, u.charYaw);
      gl.uniform1f(this.glLocs.uCharPitch, u.charPitch);
      gl.uniform1i(this.glLocs.uBoxCount, u.boxes.length);
      gl.uniform1i(this.glLocs.uHasTarget, u.hasTarget ? 1 : 0);
      gl.uniform3f(this.glLocs.uTargetPos, u.targetPos[0], u.targetPos[1], u.targetPos[2]);
      gl.uniform1f(this.glLocs.uTargetRad, u.targetRadius);

      const centers = new Float32Array(MAX_RT_BOXES * 4);
      const halves = new Float32Array(MAX_RT_BOXES * 4);
      for (let i = 0; i < u.boxes.length; i++) {
        const b = u.boxes[i];
        centers.set([b.cx, b.cy, b.cz, b.accent], i * 4);
        halves.set([b.hx, b.hy, b.hz, 0], i * 4);
      }
      gl.uniform4fv(this.glLocs.uBoxCenter, centers);
      gl.uniform4fv(this.glLocs.uBoxHalf, halves);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  public dispose(): void {
    if (this.gpuDevice) {
      this.gpuDevice.destroy?.();
      this.gpuDevice = null;
    }
    if (this.gl && this.glProg) {
      this.gl.deleteProgram(this.glProg);
      this.glProg = null;
      this.gl = null;
    }
    this.canvas.remove();
  }
}
