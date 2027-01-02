// three.js side of <splat-portrait>. Loaded lazily by the element.
//
// A photo plus a depth map becomes a cloud of soft gaussian dots. Seen from
// straight on, the cloud reproduces the photo exactly; as the camera tilts a
// few degrees the dots separate by depth, which reads as a gaussian splat.
import {
  WebGLRenderer, Scene, PerspectiveCamera, Points, LineSegments, BufferGeometry, BufferAttribute,
  ShaderMaterial, TextureLoader, Texture, LinearFilter, NoColorSpace, MathUtils,
  Mesh, PlaneGeometry, AdditiveBlending,
} from 'three';
import { buildWorld } from './splat-world.js';
import { Portal } from './splat-portal.js';

// Shared by the dots and the lines: where a dot sits, its colour and opacity.
const common = /* glsl */ `
  uniform sampler2D uColor;
  uniform sampler2D uDepth;
  uniform sampler2D uBgColor;
  uniform float uBg;          // 1 for the background layer (people painted out)
  uniform vec2 uPlane;        // world width/height of the photo at z = 0
  uniform vec2 uCell;         // grid cell size in uv
  uniform float uCamDist;
  uniform float uDepthScale;
  uniform float uPivot;       // depth value that sits at z = 0 (orbit pivot)
  uniform float uPxPerWorld;  // pixels per world unit at distance 1
  uniform float uTime;
  uniform float uProgress;    // 0..1 intro
  uniform float uShimmer;
  uniform float uBreath;      // 0..1: how much the resting 'breath' shows
  uniform float uNegative;    // 0: true colour, graded to the scene; 1: the photo in negative

  // The stage photo is dim and warm; grade it to sit in the moonlit violet world:
  // lift the shadows and mids, cool the darks toward lavender, keep a little warmth in the lights.
  vec3 grade(vec3 c) {
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(vec3(l), c, 0.85);
    c = pow(c, vec3(0.8)) * 1.2;
    vec3 tint = mix(vec3(0.72, 0.64, 1.0), vec3(1.04, 0.97, 0.9), smoothstep(0.15, 0.75, l));
    return clamp(c * tint + vec3(0.015, 0.01, 0.03), 0.0, 1.0);
  }
  uniform float uWorld;       // 1: only the people and their gear, standing in the world

  // Relight the people for the world: the photo's harsh front light is flattened, then
  // they are lit again the way the scene is. A surface direction comes from the depth map
  // (its slope; at the silhouette it turns sideways, which gives a rim). Light: a dim
  // violet ambient, the moon from high behind on the right (a cool edge), and a warm
  // flickering fill from the gold light between them, fading with distance.
  vec3 relight(vec3 c, vec2 uv, vec3 p) {
    vec2 o = uCell * 1.5;
    float dl = texture2D(uDepth, uv - vec2(o.x, 0.0)).r, dr = texture2D(uDepth, uv + vec2(o.x, 0.0)).r;
    float dd = texture2D(uDepth, uv - vec2(0.0, o.y)).r, du = texture2D(uDepth, uv + vec2(0.0, o.y)).r;
    vec3 n = normalize(vec3((dl - dr) * 90.0, (dd - du) * 90.0, 1.0));
    vec3 albedo = c / (1.0 + 0.6 * c) * 1.45;                         // the flash's hot spots softened
    vec3 moon = normalize(vec3(0.55, 0.5, -0.45));
    float edge = pow(1.0 - n.z, 1.5);
    float moonlit = max(dot(n, moon), 0.0) + edge * max(dot(normalize(n.xy + 1e-4), moon.xy), 0.0) * 1.4;
    vec3 core = vec3(0.0, 0.0, -0.25) - p;
    float fall = 1.0 / (1.0 + dot(core, core) * 3.0);
    float flick = 0.9 + 0.1 * sin(uTime * 9.0 * uShimmer + p.y * 3.0) * sin(uTime * 5.3 * uShimmer);
    float warm = (0.35 + 0.65 * max(dot(n, normalize(core + vec3(0.0, 0.0, 0.4))), 0.0)) * fall * flick;
    // the two braziers at the back corners of the stage, warm and flickering
    vec3 braziers = vec3(0.0);
    for (int i = 0; i < 2; i++) {
      float sx = float(i) * 2.0 - 1.0;
      vec3 L = vec3(sx * 1.15, -0.02, -0.95) - p;
      float bf = 1.0 / (1.0 + dot(L, L) * 2.2);
      float fl = 0.85 + 0.15 * sin(uTime * uShimmer * (7.0 + sx) + sx) * sin(uTime * uShimmer * 11.3 + 2.0 * sx);
      braziers += vec3(1.0, 0.52, 0.2) * (0.25 + 0.75 * max(dot(n, normalize(L)), 0.0)) * bf * fl;
    }
    vec3 rune = vec3(1.0, 0.72, 0.36) * 0.16 * (1.0 - smoothstep(-0.64, -0.15, p.y));   // the gold circle underfoot
    vec3 light = vec3(0.36, 0.34, 0.46)                             // ambient
               + braziers * 0.55 + rune
               + vec3(0.6, 0.62, 0.95) * moonlit * 0.5               // moon
               + vec3(1.0, 0.62, 0.3) * warm * 0.7;                  // gold light and braziers
    light *= mix(0.7, 1.0, smoothstep(-0.64, -0.1, p.y));            // a little darker toward the feet
    return albedo * light;
  }

  attribute vec2 aUv;
  attribute vec3 aRand;

  struct Dot { vec3 p; vec3 col; float a; float person; float k; float br; float t; };

  Dot splat() {
    vec2 uv = aUv + (aRand.xy - 0.5) * uCell;              // jitter inside the cell
    vec4 dm = texture2D(uDepth, uv);
    float d = mix(dm.r, dm.b, uBg);
    float person = dm.g * (1.0 - uBg);
    // In the world, smooth the people's depth: the raw map is noisy, which made the bodies
    // lumpy. Average with nearby samples that are also on a person (so edges stay put).
    if (uWorld > 0.5 && person > 0.5) {
      float sum = d, wsum = 1.0;
      for (int i = 0; i < 8; i++) {
        float ang = float(i) * 0.785398;
        vec4 q = texture2D(uDepth, uv + vec2(cos(ang), sin(ang)) * vec2(0.012, 0.008));
        float w = step(0.5, q.g);
        sum += q.r * w; wsum += w;
      }
      d = sum / wsum;
    }
    vec3 col = uBg > 0.5 ? texture2D(uBgColor, uv).rgb : texture2D(uColor, uv).rgb;

    // Breathing at rest: the whole cloud expands and contracts together (~5.5 s a breath).
    // br runs -1 (out) .. 1 (in); a little per-dot lag keeps it soft.
    float br = uBreath * sin(uTime * 1.15 - aRand.z * 0.35);

    float z = (d - uPivot) * uDepthScale * (1.0 + 0.1 * br);
    // Shrink nearer points so the front view matches the photo exactly.
    float k = (uCamDist - z) / uCamDist;
    vec3 p = vec3((uv - 0.5) * uPlane * k * (1.0 + 0.022 * br), z);

    // Intro: dots drift in from behind and settle.
    float t = clamp(uProgress * 1.7 - aRand.z * 0.7, 0.0, 1.0);
    t = 1.0 - pow(1.0 - t, 3.0);
    p = mix(p + vec3((aRand.xy - 0.5) * 0.5, -1.5 - aRand.z), p, t);

    // In the world, the people sway a little, pivoting at the feet, each at their own pace.
    if (uWorld > 0.5) {
      float h = max(p.y + 0.64, 0.0);
      float side = step(0.0, p.x);
      float tm = uTime * uShimmer;
      p.x += person * sin(tm * 0.75 + side * 2.4) * 0.012 * h * h;
      p.y += person * sin(tm * 1.5 + side * 1.3) * 0.0035 * h;
    }

    // Gentle shimmer, mostly in the background.
    float s = uShimmer * mix(0.006, 0.0015, person);
    p += s * vec3(sin(uTime * 1.3 + aRand.z * 40.0), cos(uTime * 1.1 + aRand.x * 40.0), 0.0);

    // Fade: outside the oval, and empty dark background.
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    float r = length((uv - 0.5) * 2.0 * 1.08);   // 1.08: keep the curve inside the cropped view
    // Fuzzy rim: each dot gets its own edge, so the boundary frays instead of cutting.
    float e = 1.0 - smoothstep(0.8, 1.0, r + (aRand.x - 0.5) * 0.18);
    // Strays: a few dots outside the oval survive, thinning out with distance.
    float stray = step(0.95, aRand.y) * (1.0 - smoothstep(0.98, 1.25, r)) * 0.7;
    e = max(e, stray);
    float a = max(person, smoothstep(0.03, 0.22, lum + d * 0.35)) * e * t;
    if (uWorld > 0.5) {
      // Keep the people plus whatever stands near the camera (mic, stands, keyboard),
      // but not the stage floor along the bottom or the lights along the top.
      float gear = smoothstep(0.40, 0.47, d) * smoothstep(0.15, 0.17, uv.y) * (1.0 - smoothstep(0.78, 0.82, uv.y));
      a = max(person, gear) * t;
    }
    // True colour, graded (and relit, in the world); or the photo's colours inverted.
    vec3 tc = grade(col);
    if (uWorld > 0.5) tc = mix(tc * vec3(0.55, 0.52, 0.66), relight(tc, uv, p), person);   // gear: just the dim night
    vec3 neg = mix(tc, 1.0 - col, uNegative);
    return Dot(p, neg * (1.0 + 0.06 * br), a, person, k, br, t);
  }
`;

const vertexShader = common + /* glsl */ `
  varying vec4 vColor;
  varying float vPerson;

  void main() {
    Dot s = splat();
    vec4 mv = modelViewMatrix * vec4(s.p, 1.0);
    gl_Position = projectionMatrix * mv;

    float cell = uCell.y * uPlane.y * s.k;
    float size = cell * mix(4.2, 3.1, s.person) * mix(0.7 + 0.6 * aRand.y, 0.9 + 0.2 * aRand.y, s.person) * (1.0 + 0.1 * s.br);
    gl_PointSize = size * uPxPerWorld / -mv.z;
    vColor = vec4(s.col, s.a);
    vPerson = s.person;
  }
`;

// Lines: a sample of dots, each tied back to the centre of the oval, in shiny gold.
const lineVertexShader = common + /* glsl */ `
  attribute float aEnd;        // 0 at the dot, 1 at the centre
  uniform float uYaw;
  varying float vA;
  varying float vEnd;
  varying float vPerson;
  varying float vAng;
  varying float vSeed;

  void main() {
    Dot s = splat();
    vec3 centre = vec3(0.0, 0.0, -0.25 - 0.05 * s.br);
    vec3 q = mix(s.p, centre, aEnd);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
    vA = s.a;
    vEnd = aEnd;
    vPerson = s.person;
    vAng = atan(s.p.y, s.p.x) + uYaw * 3.0;  // tilting turns the light across the fan
    vSeed = aRand.z;
  }
`;

const lineFragmentShader = /* glsl */ `
  uniform float uLines;
  uniform float uTime;
  uniform float uShimmer;    // 0 with reduced motion: the gold stays, the light stops moving
  varying float vA;
  varying float vEnd;
  varying float vPerson;
  varying float vAng;
  varying float vSeed;
  void main() {
    // Gold, strongest at the dot and gone by the centre.
    float fade = pow(1.0 - vEnd, 1.6);
    float tm = uTime * uShimmer;
    // A broad gleam sweeping slowly round the fan, like light on a metal sunburst...
    float sweep = pow(0.5 + 0.5 * cos(vAng - tm * 0.5), 10.0);
    // ...and small glints running in along each line.
    float glint = pow(0.5 + 0.5 * sin(vEnd * 14.0 - tm * 2.2 + vSeed * 30.0), 24.0) * (1.0 - vEnd);
    float shine = clamp(sweep * 0.7 + glint * 0.9, 0.0, 1.0);
    vec3 deep = vec3(0.62, 0.43, 0.12);
    vec3 gold = vec3(0.86, 0.67, 0.27);
    vec3 hi = vec3(1.0, 0.95, 0.76);
    vec3 c = mix(mix(deep, gold, 0.6 + 0.4 * vPerson), hi, shine);
    float a = vA * uLines * fade * (1.0 + 0.8 * shine);
    gl_FragColor = vec4(c * a, a);
  }
`;

const fragmentShader = /* glsl */ `
  varying vec4 vColor;
  varying float vPerson;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(c, c);
    if (r2 > 1.0) discard;
    float a = vColor.a * exp(-r2 * mix(3.0, 2.6, vPerson)) * mix(0.85, 1.0, vPerson);   // people: softer, rounder
    gl_FragColor = vec4(vColor.rgb * a, a);   // premultiplied
  }
`;

function loadImage(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => res(i);
    i.onerror = () => rej(new Error(`could not load ${src}`));
    i.src = src;
  });
}

export class SplatScene {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{src: string, depth: string, depthScale: number, pivot: number,
   *          range: number, density: number, reducedMotion: boolean,
   *          onLoad: (aspect: number) => void, onError: (e: unknown) => void}} opts
   */
  constructor(canvas, opts) {
    this.opts = opts;
    this.canvas = canvas;
    this.visible = true;
    this.pointer = null; // {x, y} in -1..1 while hovering/dragging
    this.yaw = this.pitch = 0;

    const r = (this.renderer = new WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: true }));
    // Soft dots overlap a lot; 1.5x is visually identical to 2x and far cheaper.
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(30, 1, 0.1, 60);
    this.camDist = 3;

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.frame = this.frame.bind(this);
    this.load();
  }

  async load() {
    try {
      const [color, depthImg, bgColor] = await Promise.all([
        new TextureLoader().loadAsync(this.opts.src),
        loadImage(this.opts.depth),
        this.opts.bg ? new TextureLoader().loadAsync(this.opts.bg) : null,
      ]);
      const depthTex = new Texture(depthImg);
      depthTex.needsUpdate = true;
      for (const t of [color, depthTex, bgColor]) {
        if (!t) continue;
        t.colorSpace = NoColorSpace; // raw values: photo colours as-is, depth as data
        t.minFilter = t.magFilter = LinearFilter;
        t.generateMipmaps = false;
      }

      const aspect = color.image.width / color.image.height;
      this.aspect = aspect;
      this.build(color, depthTex, depthImg, bgColor, aspect);
      this.resize();
      this.t0 = performance.now();
      this.raf = requestAnimationFrame(this.frame);
      this.opts.onLoad(aspect);
    } catch (e) {
      this.opts.onError(e);
    }
  }

  build(color, depthTex, depthImg, bgColor, aspect) {
    // Read the depth map on the CPU once: to draw far dots first (the camera
    // only moves a few degrees, so a fixed back-to-front order stays correct)
    // and to find where the background layer is needed.
    const c = document.createElement('canvas');
    c.width = depthImg.width;
    c.height = depthImg.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(depthImg, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    const sample = (u, v, ch) => {
      const x = Math.min(c.width - 1, Math.floor(u * c.width));
      const y = Math.min(c.height - 1, Math.floor((1 - v) * c.height));
      return px[(y * c.width + x) * 4 + ch];
    };

    const fov = MathUtils.degToRad(30); // base angle, not the (zoomed, fitted) live one
    const planeH = 2 * this.camDist * Math.tan(fov / 2) * 1.04;
    // Shared by both layers (same objects, so updates reach both).
    const shared = {
      uColor: { value: color },
      uDepth: { value: depthTex },
      uBgColor: { value: bgColor || color },
      uPlane: { value: [planeH * aspect, planeH] },
      uCamDist: { value: this.camDist },
      uDepthScale: { value: this.opts.depthScale },
      uPivot: { value: this.opts.pivot },
      uPxPerWorld: { value: 1 },
      uTime: { value: 0 },
      uProgress: { value: this.opts.reducedMotion ? 1 : 0 },
      uShimmer: { value: this.opts.reducedMotion ? 0 : 1 },
      uBreath: { value: 0 },
      uNegative: { value: 0 },
      uLines: { value: 0.32 },
      uYaw: { value: 0 },
      uWorld: { value: this.opts.world ? 1 : 0 },
    };
    this.uniforms = shared;
    this.layers = [];

    const long = Math.round(MathUtils.clamp(this.opts.density, 80, 600));
    const grid = (n) => (aspect >= 1 ? [n, Math.round(n / aspect)] : [Math.round(n * aspect), n]);

    // Background layer: coarser, and only around the people, where tilting
    // opens gaps behind them.
    if (bgColor && !this.opts.world) {
      const [cols, rows] = grid(Math.round(long * 0.5));
      const need = new Uint8Array(cols * rows);
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++)
          if (sample((i + 0.5) / cols, (j + 0.5) / rows, 1) > 8) need[j * cols + i] = 1;
      const grow = Math.ceil(cols * 0.09); // max parallax shift, in cells
      const tmp = new Uint8Array(need.length);
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          let v = 0;
          for (let k = Math.max(0, i - grow); k <= Math.min(cols - 1, i + grow) && !v; k++) v = need[j * cols + k];
          tmp[j * cols + i] = v;
        }
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          let v = 0;
          for (let k = Math.max(0, j - grow); k <= Math.min(rows - 1, j + grow) && !v; k++) v = tmp[k * cols + i];
          need[j * cols + i] = v;
        }
      this.addLayer(cols, rows, (i, j) => need[j * cols + i], (u, v) => sample(u, v, 2), 1, shared);
    }

    const [cols, rows] = grid(long);
    if (this.opts.world) {
      // Only the people and their gear show in the world, so put dots only there, and twice
      // as many along each edge: smoother bodies for about the same cost.
      const [pc, pr] = grid(Math.round(long * 2));
      const keep = (i, j) => {
        const u = (i + 0.5) / pc, v = (j + 0.5) / pr;
        return sample(u, v, 1) > 8 || (sample(u, v, 0) > 100 && v > 0.14 && v < 0.83);
      };
      this.addLayer(pc, pr, keep, (u, v) => sample(u, v, 0), 0, shared);
    } else {
      this.addLayer(cols, rows, () => true, (u, v) => sample(u, v, 0), 0, shared);
    }
    this.addLines(cols, rows, Math.round(long * 2.2), (u, v) => sample(u, v, 1) > 128, shared);
    this.addCore(shared);
    if (this.opts.world) {
      this.world = buildWorld(this.scene, shared);
      this.portal = new Portal(this.renderer, { reducedMotion: this.opts.reducedMotion });
      this.resize();
    }
  }

  // A sample of dots, each joined to the oval's centre by a thin line that
  // fades out on the way in. People get about three times as many lines.
  // The gold light where the lines meet: a hot core, a soft halo and faint cross-shaped
  // glints, on a camera-facing quad. It breathes with the dots (the same rhythm and the
  // same drift back that the lines' meeting point follows), glows steadily while someone
  // steers, and fades in with the intro.
  addCore(shared) {
    const core = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      uniforms: shared,
      transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending, premultipliedAlpha: true,
      vertexShader: /* glsl */ `
        uniform float uTime, uBreath;
        varying vec2 vUv;
        void main() {
          vUv = position.xy;
          float br = uBreath * sin(uTime * 1.15);
          vec4 mv = modelViewMatrix * vec4(0.0, 0.0, -0.25 - 0.05 * br, 1.0);
          mv.xy += position.xy * 0.42;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uBreath, uShimmer, uProgress;
        varying vec2 vUv;
        void main() {
          float r = length(vUv);
          float beat = sin(uTime * 1.15);
          float pulse = 0.82 + 0.18 * beat * max(uBreath, 0.35 * uShimmer);
          float tw = 0.9 + 0.1 * sin(uTime * 7.3 * uShimmer);                  // a faint shimmer
          float core = exp(-r * r * 260.0 / pulse);
          float halo = exp(-r * r * 11.0 / pulse) * 0.5 + exp(-r * 4.5) * 0.12;
          vec2 a = abs(vUv);
          float glint = (exp(-a.y * 90.0) * exp(-a.x * 3.2) + exp(-a.x * 110.0) * exp(-a.y * 4.5) * 0.6) * 0.3 * tw;
          vec3 gold = vec3(1.0, 0.74, 0.32);
          vec3 c = gold * (halo + glint) * pulse + mix(gold, vec3(1.0, 0.93, 0.75), 0.45) * core * 1.3;
          float fade = smoothstep(1.0, 0.6, r) * smoothstep(0.5, 1.0, uProgress);
          c *= fade;
          gl_FragColor = vec4(c, min(max(c.r, max(c.g, c.b)), 1.0));   // premultiplied, added
        }`,
    }));
    core.renderOrder = 0.5; // behind the people's dots (1), so their bodies cover it
    core.frustumCulled = false;
    this.scene.add(core);
    this.layers.push(core);
  }

  addLines(cols, rows, count, isPerson, shared) {
    const picks = [];
    const base = count / (cols * rows);
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const u = (i + 0.5) / cols, v = (j + 0.5) / rows;
        if (Math.hypot(u - 0.5, v - 0.5) * 2.16 > 1) continue; // inside the oval only
        if (Math.random() < base * (isPerson(u, v) ? 3 : 0.8)) picks.push([u, v]);
      }
    const n = picks.length;
    const uv = new Float32Array(n * 4), rnd = new Float32Array(n * 6), end = new Float32Array(n * 2);
    picks.forEach(([u, v], k) => {
      const r = [Math.random(), Math.random(), Math.random()];
      for (let e = 0; e < 2; e++) {
        const q = k * 2 + e;
        uv.set([u, v], q * 2);
        rnd.set(r, q * 3);
        end[q] = e;
      }
    });
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(n * 6), 3));
    geo.setAttribute('aUv', new BufferAttribute(uv, 2));
    geo.setAttribute('aRand', new BufferAttribute(rnd, 3));
    geo.setAttribute('aEnd', new BufferAttribute(end, 1));
    const material = new ShaderMaterial({
      uniforms: { ...shared, uCell: { value: [1 / cols, 1 / rows] }, uBg: { value: 0 } },
      vertexShader: lineVertexShader,
      fragmentShader: lineFragmentShader,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
    });
    const lines = new LineSegments(geo, material);
    lines.frustumCulled = false;
    lines.renderOrder = 0.4; // behind the people's dots (1), so their bodies cover the lines
    this.scene.add(lines);
    this.layers.push(lines);
  }

  addLayer(cols, rows, keep, depthAt, isBg, shared) {
    const cells = [];
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++)
        if (keep(i, j)) {
          const u = (i + 0.5) / cols, v = (j + 0.5) / rows;
          cells.push([u, v, depthAt(u, v)]);
        }
    cells.sort((a, b) => a[2] - b[2]); // far to near
    const n = cells.length;
    const uv = new Float32Array(n * 2);
    const rnd = new Float32Array(n * 3);
    cells.forEach(([u, v], k) => {
      uv[k * 2] = u;
      uv[k * 2 + 1] = v;
      rnd[k * 3] = Math.random();
      rnd[k * 3 + 1] = Math.random();
      rnd[k * 3 + 2] = Math.random();
    });
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3)); // unused; keeps three happy
    geo.setAttribute('aUv', new BufferAttribute(uv, 2));
    geo.setAttribute('aRand', new BufferAttribute(rnd, 3));
    const material = new ShaderMaterial({
      uniforms: { ...shared, uCell: { value: [1 / cols, 1 / rows] }, uBg: { value: isBg } },
      vertexShader,
      fragmentShader,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
    });
    const points = new Points(geo, material);
    points.frustumCulled = false;
    points.renderOrder = isBg ? 0 : 1; // background layer first
    this.scene.add(points);
    this.layers.push(points);
    this.points = points;
  }

  setPointer(p) {
    this.pointer = p;
  }

  setVisible(v) {
    if (v === this.visible) return;
    this.visible = v;
    if (v && this.points) this.raf = requestAnimationFrame(this.frame);
    else cancelAnimationFrame(this.raf);
  }

  // Where the photo sits inside the canvas, in CSS pixels: {x, y, w, h}. The canvas
  // can be larger than the photo (a bleed for the frayed edge, or a whole world).
  // True colour (the default) or negative; the dots fade between the two.
  setNegative(on) {
    this.negative = on ? 1 : 0;
    if (this.opts.reducedMotion) this.uniforms.uNegative.value = this.negative;
  }

  setFrame(f) {
    this.frameRect = f;
    this.resize();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.portal?.setSize(w, h);
    const cam = this.camera;
    cam.aspect = w / h;
    const f = this.frameRect || { x: 0, y: 0, w, h };
    // "cover" inside the frame: the photo fills it whatever its shape; the canvas
    // around the frame shows what lies beyond, and the frame's centre is the orbit centre.
    const fit = this.aspect ? Math.min(1, f.w / f.h / this.aspect) : 1;
    cam.fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(30) / 2) * fit * (h / f.h)));
    cam.setViewOffset(w, h, w / 2 - (f.x + f.w / 2), h / 2 - (f.y + f.h / 2), w, h);
    cam.updateProjectionMatrix();
    if (this.uniforms) {
      const dpr = this.renderer.getPixelRatio();
      this.uniforms.uPxPerWorld.value = (h * dpr) / (2 * Math.tan(MathUtils.degToRad(cam.fov) / 2));
    }
  }

  frame(now) {
    if (!this.visible) return;
    this.raf = requestAnimationFrame(this.frame);
    const t = (now - this.t0) / 1000;
    const u = this.uniforms;
    u.uTime.value = t;
    if (u.uProgress.value < 1) u.uProgress.value = Math.min(1, t / 2.2);
    if (this.negative !== undefined) u.uNegative.value += (this.negative - u.uNegative.value) * 0.08;

    const range = MathUtils.degToRad(this.opts.range);
    // Follow the pointer; when it leaves, hold the last angle (the dots breathe at rest).
    if (this.pointer) {
      this.ty = this.pointer.x * range;
      this.tp = -this.pointer.y * range * 0.5;
    }
    const ty = this.ty || 0, tp = this.tp || 0;
    const ease = 1 - Math.pow(0.001, 1 / 60 * 1.2); // ~smooth follow
    // Breathe only at rest: fades in after the intro, out while someone is steering.
    const breath = this.opts.reducedMotion || this.pointer || u.uProgress.value < 1 ? 0 : 1;
    u.uBreath.value += (breath - u.uBreath.value) * 0.02;
    this.yaw += (ty - this.yaw) * ease;
    this.pitch += (tp - this.pitch) * ease;
    u.uYaw.value = this.yaw;

    const d = this.camDist;
    this.camera.position.set(
      d * Math.sin(this.yaw) * Math.cos(this.pitch),
      d * Math.sin(this.pitch),
      d * Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    this.camera.lookAt(0, 0, 0);
    if (this.portal) this.portal.render(this.scene, this.camera, t);
    else this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    for (const l of this.layers || []) {
      l.geometry.dispose();
      l.material.dispose();
    }
    this.world?.dispose();
    this.portal?.dispose();
    this.uniforms?.uColor.value.dispose();
    this.uniforms?.uDepth.value.dispose();
    this.uniforms?.uBgColor.value.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // free the GL context now; browsers cap how many can exist
  }
}
