// The dark fantasy world the performers stand in, drawn in the same scene as
// the dots so it shifts with the tilt. Everything is procedural: no textures
// or models to download.
//
// Scale: the people are about 1.2 units tall, standing on the ground at
// y = GROUND, around the origin; the camera orbits the origin from z = 3.
//
//   sky dome    DUSTY's night: a big cratered lavender moon, indigo to violet, pink wisps, far ridges
//   ridges      two jagged silhouette walls of crags (parallax)
//   rocks       crooked, eroded rock spires and two great crags behind the stage
//   ground      purple grass fading into fog, a pool of light underfoot
//   mist        drifting ground fog between the layers
//   shafts      moonlight falling through the haze
//   dust        lavender and pink motes rising; ash drifting down
//   stage       a raised stone dais with a gold rune circle, braziers throwing sparks
//   crowd       a pit of orcs before the stage: jointed, keyframed poses, drawn like an
//               ARBORETUM engraving (grey tones, ink outlines, hatching, moonlit rims)
import {
  Mesh, Points, SphereGeometry, PlaneGeometry, BoxGeometry, CylinderGeometry,
  BufferGeometry, BufferAttribute, InstancedBufferGeometry, InstancedBufferAttribute, ShaderMaterial, BackSide, AdditiveBlending, Vector3,
} from 'three';

export const GROUND = -0.64;
// The land lies lower: the duo stands on a raised stone stage, the crowd in a pit before it.
const LAND = GROUND - 0.42;

// Where the moon sits: high and to the right, as on the DUSTY cover.
const SUN = new Vector3(0.21, 0.16, -1).normalize();

const noise = /* glsl */ `
  float hash1(float n) { return fract(sin(n) * 43758.5453); }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return s;
  }
  float noise1(float x) { float i = floor(x), f = fract(x); return mix(hash1(i), hash1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
  float fbm1(float x) { return 0.5 * noise1(x) + 0.25 * noise1(x * 2.1 + 3.7) + 0.125 * noise1(x * 4.3 + 9.1); }

  // A skyline of crags with the odd spired tower: height at x.
  float skyline(float x, float seed, float towers) {
    float h = fbm1(x * 0.35 + seed) * 1.6 + fbm1(x * 1.7 + seed * 3.0) * 0.4 + pow(fbm1(x * 5.3 + seed * 7.0), 3.0) * 0.5;
    float cw = 1.3;
    float c = floor(x / cw + seed), f = fract(x / cw + seed);
    float r = hash1(c * 7.3 + seed);
    if (r > 1.0 - towers) {
      float w = 0.16 + 0.22 * hash1(c * 3.1 + seed);
      float d = abs(f - 0.5);
      float top = h + 0.8 + 1.8 * hash1(c * 5.7 + seed);
      if (d < w) h = max(h, top + (w - d) * 6.0 * step(0.4, hash1(c + seed)));  // spire
      if (d < w * 0.55) h = max(h, top + (w * 0.55 - d) * 14.0);                 // needle
    }
    return h;
  }
`;

const fog = /* glsl */ `
  uniform vec3 uFog;
  uniform vec3 uSunDir;
  vec3 fogged(vec3 c, float dist, float density) { return mix(c, uFog, 1.0 - exp(-dist * density)); }
`;

const worldVertex = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  void main() {
    #ifdef USE_INSTANCING
      mat4 m = modelMatrix * instanceMatrix;
    #else
      mat4 m = modelMatrix;
    #endif
    vec4 wp = m * vec4(position, 1.0);
    vWorld = wp.xyz;
    vNormal = normalize(mat3(m) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export function buildWorld(scene, shared) {
  const parts = [];
  const u = {
    uTime: shared.uTime,
    uShimmer: shared.uShimmer,
    uPxPerWorld: shared.uPxPerWorld,
    uFog: { value: [0.085, 0.055, 0.14] },
    uSunDir: { value: SUN.toArray() },
    uGround: { value: LAND },
    uStage: { value: GROUND },
  };
  const add = (obj, order) => {
    obj.renderOrder = order;
    obj.frustumCulled = false;
    scene.add(obj);
    parts.push(obj);
    return obj;
  };

  // ---------- sky dome
  add(new Mesh(new SphereGeometry(44, 48, 24), new ShaderMaterial({
    uniforms: u, side: BackSide, depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: noise + fog + /* glsl */ `
      uniform float uTime, uShimmer;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float e = d.y;
        float az = atan(d.x, -d.z);
        float tm = uTime * uShimmer;
        vec3 zen = vec3(0.012, 0.008, 0.04);
        vec3 col = mix(vec3(0.2, 0.11, 0.28), zen, smoothstep(-0.02, 0.6, e));   // violet horizon to indigo

        // The moon: a big pale lavender disc with maria and a few craters, a soft halo.
        float ang = acos(clamp(dot(d, uSunDir), -1.0, 1.0));
        float R = 0.12;
        vec3 sx = normalize(cross(uSunDir, vec3(0, 1, 0))), sy = cross(sx, uSunDir);
        vec2 mp = vec2(dot(d, sx), dot(d, sy)) / R;
        float md = length(mp);
        vec3 lav = vec3(0.62, 0.5, 0.86);
        float glow = exp(-max(ang - R, 0.0) * 6.0);
        col += lav * (glow * 0.32 + exp(-max(ang - R, 0.0) * 28.0) * 0.35);
        if (md < 1.02) {
          float z = sqrt(max(1.0 - md * md, 0.0));
          vec2 sp2 = mp / (0.6 + 0.4 * z);                            // wrap the texture round the sphere
          float maria = smoothstep(0.48, 0.68, fbm(sp2 * 1.8 + 3.0));
          vec3 moon = vec3(0.86, 0.83, 0.93) * (0.78 + 0.3 * fbm(sp2 * 7.0)) - vec3(0.3, 0.28, 0.2) * maria;
          for (int i = 0; i < 9; i++) {
            float fi = float(i);
            vec2 cc = vec2(hash1(fi * 3.1 + 1.0), hash1(fi * 7.7 + 2.0)) * 1.5 - 0.75;
            float cr = 0.05 + 0.12 * hash1(fi * 5.3);
            float dd = length(sp2 - cc) / cr;
            moon *= 1.0 - 0.13 * smoothstep(1.0, 0.6, dd) + 0.05 * exp(-pow((dd - 1.0) / 0.2, 2.0));
          }
          moon *= 0.6 + 0.4 * z;                                      // limb darkening
          col = mix(col, moon, smoothstep(1.0, 0.98, md));
        }

        // Stars, thinning toward the horizon and the moon.
        vec3 sp = d * 220.0;
        float st = hash2(floor(sp.xy) + floor(sp.z) * 13.0);
        float tw = 0.6 + 0.4 * sin(tm * 2.0 + st * 60.0);
        col += vec3(0.85, 0.8, 1.0) * step(0.9962, st) * smoothstep(0.04, 0.3, e) * smoothstep(0.3, 0.55, ang) * tw * 0.8;

        // Pink and violet wisps, silvered near the moon.
        float n = fbm(vec2(az * 2.2 + tm * 0.006, e * 9.0));
        float cl = smoothstep(0.5, 0.8, n) * smoothstep(0.02, 0.12, e) * (1.0 - smoothstep(0.35, 0.65, e));
        vec3 cc2 = mix(vec3(0.26, 0.12, 0.3), vec3(0.85, 0.75, 1.0), glow * 0.8);
        col = mix(col, cc2, cl * 0.6);
        vec3 gold = lav;

        // Far ridges at infinity (the near ones are real geometry, for parallax).
        float r1 = 0.03 + skyline(az * 9.0, 4.0, 0.0) * 0.03;
        float r2 = 0.01 + skyline(az * 14.0, 11.0, 0.0) * 0.022;
        col = mix(col, uFog * 1.15 + gold * glow * 0.12, step(e, r1));
        col = mix(col, uFog * 0.8, step(e, r2));
        if (e < 0.0) col = uFog * 0.8;
        gl_FragColor = vec4(col, 1.0);
      }`,
  })), -20);

  // ---------- ridge walls: silhouettes with towers, fogged by distance
  const ridge = (z, seed, towers, scaleH, order) => {
    const m = add(new Mesh(new PlaneGeometry(90, 14), new ShaderMaterial({
      uniforms: { ...u, uSeed: { value: seed }, uTowers: { value: towers }, uScaleH: { value: scaleH } },
      depthWrite: true,
      vertexShader: worldVertex,
      fragmentShader: noise + fog + /* glsl */ `
        uniform float uSeed, uTowers, uScaleH, uGround;
        varying vec3 vWorld;
        void main() {
          float h = uGround + skyline(vWorld.x * 0.9, uSeed, uTowers) * uScaleH;
          if (vWorld.y > h) discard;
          float edge = smoothstep(0.12, 0.0, h - vWorld.y);          // lit rim along the top
          vec3 dir = normalize(vWorld - cameraPosition);
          float toward = pow(max(dot(normalize(vec3(dir.x, 0.0, dir.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0), 18.0);
          vec3 c = vec3(0.03, 0.02, 0.05) + vec3(0.68, 0.6, 0.92) * edge * (0.15 + 0.9 * toward);
          c += vec3(0.02, 0.025, 0.04) * fbm(vWorld.xy * 1.3);
          gl_FragColor = vec4(fogged(c, length(vWorld - cameraPosition), 0.045), 1.0);
        }`,
    })), order);
    m.position.set(0, LAND + 5, z);
  };
  ridge(-26, 2.0, 0.0, 1.7, -15);
  ridge(-15, 7.0, 0.0, 1.05, -14);

  // ---------- ground
  const ground = new Mesh(new PlaneGeometry(140, 70), new ShaderMaterial({
    uniforms: u, depthWrite: true,
    vertexShader: worldVertex,
    fragmentShader: noise + fog + /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec2 p = vWorld.xz;
        float n = fbm(p * 1.4);
        float n2 = fbm(p * 0.25 + 9.0);
        // purple grass: streaky blades, lighter tips catching the moon
        float blades = fbm(vec2(p.x * 38.0, p.y * 5.0)) * 0.7 + fbm(vec2(p.x * 90.0, p.y * 9.0)) * 0.3;
        vec3 c = vec3(0.07, 0.035, 0.11) * (0.5 + 0.6 * n + 0.4 * n2) * (0.6 + 0.8 * blades);
        c += vec3(0.25, 0.16, 0.4) * smoothstep(0.62, 0.8, blades) * 0.25;
        float pool = exp(-length(p - vec2(0.0, 0.1)) * 1.1);
        c += vec3(0.85, 0.6, 0.25) * pool * 0.12;
        gl_FragColor = vec4(fogged(c, length(vWorld - cameraPosition), 0.06), 1.0);
      }`,
  }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, LAND, -30);
  add(ground, -12);

  // ---------- rock spires: crooked, eroded silhouettes scattered behind the stage
  const rnd = mulberry(7);
  const rockMat = (seed, lean, width) => new ShaderMaterial({
    uniforms: { ...u, uSeed: { value: seed }, uLean: { value: lean }, uWidth: { value: width } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: noise + fog + /* glsl */ `
      uniform float uSeed, uLean, uWidth, uGround;
      varying vec3 vWorld;
      varying vec2 vUv;
      void main() {
        float y = vUv.y;                                   // 0 at the foot, 1 at the tip
        // Spine wanders and leans; the body tapers, bulges and erodes along its height.
        float spine = 0.5 + uLean * y * y + (fbm1(y * 3.0 + uSeed) - 0.5) * 0.22;
        float w = uWidth * pow(1.0 - y, 0.55) * (0.75 + 0.5 * fbm1(y * 5.0 + uSeed * 2.0));
        w += (fbm(vec2(y * 18.0, uSeed)) - 0.5) * 0.06 * (1.0 - y * 0.5);  // ragged edge
        float dx = vUv.x - spine;
        float inside = w - abs(dx);
        if (inside < 0.0) discard;
        float edge = smoothstep(0.035, 0.0, inside);
        float sideSun = smoothstep(0.0, -1.0, sign(dx) * sign(-uSunDir.x)) ;  // the edge facing the sun
        float grain = fbm(vec2(vUv.x * 9.0, y * 26.0) + uSeed);
        float cracks = smoothstep(0.5, 0.56, fbm(vec2(vUv.x * 4.0, y * 9.0) + uSeed * 3.0));
        vec3 c = vec3(0.04, 0.03, 0.06) * (0.55 + 0.8 * grain) - 0.015 * cracks;
        c += vec3(0.07, 0.1, 0.13) * (0.3 + 0.7 * (1.0 - abs(dx) / max(w, 1e-3))) * 0.35;   // cold sheen
        c += vec3(0.68, 0.6, 0.92) * edge * (0.25 + 0.55 * sideSun);                         // moonlit rim
        c *= 0.4 + 0.6 * smoothstep(uGround, uGround + 1.4, vWorld.y);                      // mist at the foot
        gl_FragColor = vec4(fogged(c, length(vWorld - cameraPosition), 0.055), 1.0);
      }`,
  });
  const rocks = [];
  for (let i = 0; i < 22; i++) {
    const side = i % 2 ? 1 : -1;
    const z = -2.5 - Math.pow(rnd(), 0.8) * 22;
    const x = side * (1.8 + rnd() * (3 + -z * 0.35));
    const h = (1.2 + rnd() * 3.8) * (rnd() < 0.25 ? 0.45 : 1);
    rocks.push({ x, z, h, w: h * (0.35 + rnd() * 0.35), seed: rnd() * 50, lean: (rnd() - 0.5) * 0.5 });
  }
  rocks.push({ x: 4.8, z: -9, h: 7.5, w: 3.2, seed: 3.3, lean: -0.18 });   // two great crags framing the view
  rocks.push({ x: -5.6, z: -12, h: 8.5, w: 3.6, seed: 8.1, lean: 0.14 });
  rocks.sort((a, b) => a.z - b.z);
  for (const r of rocks) {
    const m = add(new Mesh(new PlaneGeometry(r.w, r.h), rockMat(r.seed, r.lean, 0.42)), -10);
    m.position.set(r.x, LAND + r.h / 2 - 0.05, r.z);
  }

  // ---------- drifting ground mist, in sheets between the layers
  for (const [z, w, s] of [[-2.4, 18, 1], [-4.5, 24, -1], [-7.5, 32, 1], [-11, 42, -1], [-16, 54, 1], [-22, 70, -1]]) {
    const m = add(new Mesh(new PlaneGeometry(w, 2.2), new ShaderMaterial({
      uniforms: { ...u, uDir: { value: s }, uZ: { value: z } },
      transparent: true, depthWrite: false, premultipliedAlpha: true,
      vertexShader: worldVertex,
      fragmentShader: noise + /* glsl */ `
        uniform float uTime, uShimmer, uDir, uZ, uGround;
        varying vec3 vWorld;
        void main() {
          float tm = uTime * uShimmer;
          float n = fbm(vec2(vWorld.x * 0.35 + tm * 0.04 * uDir + uZ, vWorld.y * 1.1 - tm * 0.02));
          float h = vWorld.y - uGround;
          float a = smoothstep(0.3, 0.8, n) * smoothstep(1.7, 0.05, h) * smoothstep(0.0, 0.12, h) * 0.42;
          vec3 c = vec3(0.45, 0.36, 0.6);
          gl_FragColor = vec4(c * a, a);
        }`,
    })), -9);
    m.position.set(0, LAND + 0.85, z);
  }

  // ---------- embers rising
  const count = 700;
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) seed[i] = rnd();
  const eg = new BufferGeometry();
  eg.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  eg.setAttribute('aSeed', new BufferAttribute(seed, 4));
  add(new Points(eg, new ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime, uShimmer, uPxPerWorld, uGround;
      attribute vec4 aSeed;
      varying float vA;
      void main() {
        float tm = uTime * uShimmer + aSeed.w * 100.0;
        float rise = 4.5;
        float y = uGround + mod(tm * (0.12 + 0.18 * aSeed.z) + aSeed.y * rise, rise);
        vec3 p = vec3((aSeed.x - 0.5) * 14.0 + sin(tm * 0.6 + aSeed.y * 9.0) * 0.25,
                      y, 2.4 - aSeed.z * 19.0 + cos(tm * 0.4 + aSeed.x * 7.0) * 0.2);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (0.025 + 0.035 * aSeed.w) * uPxPerWorld / -mv.z;
        float life = (y - uGround) / rise;
        vA = smoothstep(0.0, 0.1, life) * (1.0 - smoothstep(0.55, 1.0, life)) * (0.55 + 0.45 * sin(tm * 7.0 + aSeed.x * 40.0));
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        vec2 c = gl_PointCoord * 2.0 - 1.0;
        float a = exp(-dot(c, c) * 3.0) * vA;
        gl_FragColor = vec4(mix(vec3(0.85, 0.7, 1.0), vec3(1.0, 0.6, 0.85), vA) * a, a);   // dusty motes
      }`,
  })), -8);

  // ---------- moonlight shafts
  const shafts = add(new Mesh(new PlaneGeometry(40, 16), new ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
    vertexShader: worldVertex,
    fragmentShader: noise + fog + /* glsl */ `
      uniform float uTime, uShimmer, uGround;
      varying vec3 vWorld;
      void main() {
        float tm = uTime * uShimmer;
        vec3 src = uSunDir * 40.0;
        vec2 d = vWorld.xy - src.xy * (vWorld.z / src.z);
        float ang = atan(d.x, -d.y);
        float r = length(d);
        float beams = smoothstep(0.45, 0.85, fbm1(ang * 22.0 + tm * 0.04)) * smoothstep(0.55, 0.9, fbm1(ang * 7.0 - tm * 0.025 + 5.0));
        float a = beams * exp(-r * 0.09) * smoothstep(uGround - 0.2, uGround + 2.5, vWorld.y) * 0.16;
        gl_FragColor = vec4(vec3(0.66, 0.6, 0.92) * a, a);
      }`,
  })), -7);
  shafts.position.set(0, GROUND + 7, -6);

  // ---------- ash drifting down, soft and out of focus near the camera
  const ashN = 500;
  const ashSeed = new Float32Array(ashN * 4);
  for (let i = 0; i < ashN * 4; i++) ashSeed[i] = rnd();
  const ag = new BufferGeometry();
  ag.setAttribute('position', new BufferAttribute(new Float32Array(ashN * 3), 3));
  ag.setAttribute('aSeed', new BufferAttribute(ashSeed, 4));
  add(new Points(ag, new ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime, uShimmer, uPxPerWorld, uGround;
      attribute vec4 aSeed;
      varying float vA;
      varying float vSoft;
      void main() {
        float tm = uTime * uShimmer + aSeed.w * 300.0;
        float span = 5.0;
        float y = uGround + span - mod(tm * (0.03 + 0.05 * aSeed.z) + aSeed.y * span, span);
        vec3 p = vec3((aSeed.x - 0.5) * 12.0 + sin(tm * 0.3 + aSeed.y * 20.0) * 0.4, y,
                      2.6 - aSeed.z * 14.0 + sin(tm * 0.2 + aSeed.x * 9.0) * 0.3);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = -mv.z;
        vSoft = smoothstep(2.2, 0.6, dist);                      // close ones blur into bokeh
        gl_PointSize = min((0.012 + 0.012 * aSeed.w + vSoft * 0.06) * uPxPerWorld / dist, 48.0);
        vA = (0.35 + 0.4 * aSeed.w) * (1.0 - 0.75 * vSoft) * smoothstep(span, span - 0.5, y - uGround) * smoothstep(0.0, 0.3, y - uGround);
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      varying float vSoft;
      void main() {
        vec2 c = gl_PointCoord * 2.0 - 1.0;
        float a = mix(exp(-dot(c, c) * 4.0), smoothstep(1.0, 0.8, length(c)) * 0.5, vSoft) * vA;
        gl_FragColor = vec4(vec3(0.7, 0.74, 0.85) * a, a);
      }`,
  })), -6);

  // ---------- the stage: a raised stone dais under the duo
  const SW = 2.9, SD = 1.7, SH = GROUND - LAND + 0.02, SZ = -0.4;
  const stage = add(new Mesh(new BoxGeometry(SW, SH, SD), new ShaderMaterial({
    uniforms: { ...u, uCenter: { value: [0, SZ + 0.05] } },
    vertexShader: worldVertex,
    fragmentShader: noise + fog + /* glsl */ `
      uniform float uTime, uShimmer, uStage;
      uniform vec2 uCenter;
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        float tm = uTime * uShimmer;
        vec3 n = normalize(vNormal);
        vec3 gold = vec3(0.95, 0.66, 0.28);
        vec3 c;
        if (n.y > 0.5) {
          // top: worn flagstones, a rune circle glowing under the duo, light pooling in the middle
          vec2 p = vWorld.xz - uCenter;
          float g = fbm(vWorld.xz * 5.0);
          vec2 cell = abs(fract(vWorld.xz * vec2(2.2, 2.6) + vec2(floor(vWorld.z * 2.6) * 0.5, 0.0)) - 0.5);
          float seam = smoothstep(0.47, 0.5, max(cell.x, cell.y));
          c = vec3(0.045, 0.043, 0.055) * (0.6 + 0.7 * g) - 0.02 * seam;
          vec2 q = p * vec2(1.0, 1.9);                         // the circle, foreshortened to the stage
          float r = length(q), ang = atan(q.y, q.x);
          float pulse = 0.7 + 0.3 * sin(tm * 2.6);
          float ring = exp(-pow((r - 1.0) / 0.012, 2.0)) + exp(-pow((r - 0.86) / 0.008, 2.0)) * 0.7;
          float seg = floor(ang * 24.0 / 6.2832);
          float glyph = step(0.35, hash1(seg * 3.7)) * smoothstep(0.02, 0.0, abs(r - 0.93) - 0.03)
                      * step(0.25, fract(ang * 24.0 / 6.2832)) * step(fract(ang * 24.0 / 6.2832), 0.75)
                      * step(0.5, hash2(vec2(seg, floor((r - 0.9) * 60.0))));
          float star = smoothstep(0.008, 0.0, abs(abs(cos(ang * 2.5 + tm * 0.05)) * r - 0.5) - 0.002) * step(r, 0.86);
          c += gold * (ring * 1.8 + glyph * 1.2 + star * 0.5) * pulse;
          c += gold * exp(-r * 1.8) * 0.18;
        } else {
          // sides: rough blocks, a carved band of runes, a lit lip along the top
          float g = fbm(vWorld.xy * 7.0 + vWorld.z * 3.0);
          float along = abs(n.x) > 0.5 ? vWorld.z : vWorld.x;
          float blocks = smoothstep(0.46, 0.5, abs(fract(along * 2.4 + step(uStage - 0.2, vWorld.y) * 0.5) - 0.5))
                       + smoothstep(0.01, 0.0, abs(vWorld.y - (uStage - 0.2)));
          c = vec3(0.03, 0.03, 0.04) * (0.55 + 0.7 * g) - 0.012 * blocks;
          float band = smoothstep(0.035, 0.025, abs(vWorld.y - (uStage - 0.1)));
          float rune = step(0.45, hash2(floor(vec2(along * 18.0, vWorld.y * 40.0))));
          c += gold * band * rune * (0.25 + 0.15 * sin(tm * 2.6 + along * 3.0));
          c += gold * smoothstep(0.025, 0.0, uStage - vWorld.y) * 0.6;
          c *= 0.5 + 0.5 * smoothstep(uStage - 0.45, uStage, vWorld.y);
        }
        gl_FragColor = vec4(fogged(c, length(vWorld - cameraPosition), 0.05), 1.0);
      }`,
  })), -5);
  stage.position.set(0, GROUND - SH / 2 + 0.003, SZ);

  // braziers on the front corners: iron bowls on posts, fire and sparks
  const bx = SW / 2 - 0.3, bz = SZ - SD / 2 + 0.3, bowlY = GROUND + 0.62;
  const iron = new ShaderMaterial({
    uniforms: u, vertexShader: worldVertex,
    fragmentShader: fog + /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 c = vec3(0.02, 0.018, 0.02) + vec3(1.0, 0.5, 0.18) * max(n.y, 0.0) * 0.4 + vec3(0.6, 0.35, 0.15) * pow(1.0 - abs(n.z), 3.0) * 0.25;
        gl_FragColor = vec4(fogged(c, length(vWorld - cameraPosition), 0.05), 1.0);
      }`,
  });
  for (const sx of [-1, 1]) {
    const post = add(new Mesh(new CylinderGeometry(0.025, 0.045, 0.62, 8), iron), -4);
    post.position.set(sx * bx, GROUND + 0.31, bz);
    const bowl = add(new Mesh(new CylinderGeometry(0.11, 0.05, 0.07, 12), iron), -4);
    bowl.position.set(sx * bx, bowlY, bz);
  }
  // fire: billboarded tongues of flame and sparks, from both bowls
  const fN = 260;
  const fSeed = new Float32Array(fN * 4);
  for (let i = 0; i < fN * 4; i++) fSeed[i] = rnd();
  const fg = new BufferGeometry();
  fg.setAttribute('position', new BufferAttribute(new Float32Array(fN * 3), 3));
  fg.setAttribute('aSeed', new BufferAttribute(fSeed, 4));
  add(new Points(fg, new ShaderMaterial({
    uniforms: { ...u, uBowl: { value: [bx, bowlY + 0.03, bz] } },
    transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime, uShimmer, uPxPerWorld;
      uniform vec3 uBowl;
      attribute vec4 aSeed;
      varying float vA;
      varying float vHeat;
      varying float vSpark;
      void main() {
        float spark = step(0.75, aSeed.w);
        float life = fract(uTime * max(uShimmer, 0.0001) * mix(1.4, 0.45, spark) + aSeed.y);
        if (uShimmer == 0.0) life = aSeed.y;
        vec3 base = uBowl * vec3(aSeed.x < 0.5 ? -1.0 : 1.0, 1.0, 1.0);
        float ang = aSeed.z * 6.2832;
        vec3 p = base + vec3(cos(ang), 0.0, sin(ang)) * 0.07 * (1.0 - life) * (0.4 + aSeed.y);
        p.y += life * mix(0.3, 1.1, spark);
        p.x += sin(life * 9.0 + aSeed.z * 20.0) * mix(0.02, 0.12, spark) * life;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = mix(0.13 * (1.0 - life * 0.7), 0.014, spark) * uPxPerWorld / -mv.z;
        vA = smoothstep(0.0, 0.08, life) * (1.0 - life) * mix(0.55, 1.0, spark);
        vHeat = 1.0 - life;
        vSpark = spark;
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      varying float vHeat;
      varying float vSpark;
      void main() {
        vec2 c = gl_PointCoord * 2.0 - 1.0;
        float a = exp(-dot(c, c) * mix(2.5, 4.0, vSpark)) * vA;
        vec3 col = mix(vec3(0.9, 0.25, 0.05), vec3(1.0, 0.85, 0.5), vHeat * vHeat);
        gl_FragColor = vec4(col * a, a);
      }`,
  })), 3);

  // ---------- the crowd: orcs in a pit in front of the stage, seen from behind.
  // Each is one quad; its fragment shader draws the silhouette (head, ears, horns,
  // shoulders with spiked pauldrons, arms, fists, a lit torch) and lights the edges
  // from the stage and the torches. Drawn after the performers so they stand in front.
  const orcs = [];
  for (let row = 0; row < 5; row++) {
    const z = 0.35 + row * 0.24;
    const n = 15 + row * 4;
    for (let i = 0; i < n; i++) {
      const spread = 1.5 + row * 0.45;
      orcs.push([(i / (n - 1) - 0.5) * 2 * spread + (rnd() - 0.5) * 0.25, z + (rnd() - 0.5) * 0.12]);
    }
  }
  orcs.sort((a, b) => a[1] - b[1]); // far first
  const W = 1.3, H = 1.35;
  const og = new InstancedBufferGeometry();
  og.index = new PlaneGeometry(W, H).index;
  const quad = new PlaneGeometry(W, H);
  quad.translate(0, H / 2, 0);
  og.setAttribute('position', quad.getAttribute('position'));
  og.setAttribute('uv', quad.getAttribute('uv'));
  og.index = quad.index;
  const opos = new Float32Array(orcs.length * 3), oseed = new Float32Array(orcs.length * 4);
  orcs.forEach(([x, z], i) => {
    const seed = [rnd(), rnd(), rnd(), rnd()];
    const scale = 0.4 + 0.12 * seed[1];
    // heads just over the stage edge, a little below the performers' feet on screen
    const headTop = -(0.235 + 0.03 * rnd()) * (3 - z);
    opos.set([x, headTop - 0.84 * scale, z], i * 3);
    oseed.set(seed, i * 4);
  });
  og.setAttribute('aPos', new InstancedBufferAttribute(opos, 3));
  og.setAttribute('aSeed', new InstancedBufferAttribute(oseed, 4));
  og.instanceCount = orcs.length;
  // Beat: one shared clock (90 bpm), each orc a touch early or late. hit() is the
  // keyframe curve: a fast attack on the beat, then an easy fall back.
  const beat = /* glsl */ `
    float beatPhase(float tm, vec4 seed) { return fract(tm * 1.5 + seed.x * 0.12); }
    float hit(float ph) {
      return ph < 0.16 ? 1.0 - pow(1.0 - ph / 0.16, 3.0) : 1.0 - smoothstep(0.16, 1.0, ph);
    }
  `;
  add(new Mesh(og, new ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, depthTest: false, premultipliedAlpha: true,
    vertexShader: beat + /* glsl */ `
      uniform float uTime, uShimmer;
      attribute vec3 aPos;
      attribute vec4 aSeed;
      varying vec2 vP;
      varying vec4 vSeed;
      varying float vZ;
      void main() {
        float tm = uTime * uShimmer;
        float h = hit(beatPhase(tm, aSeed));
        float style = floor(aSeed.w * 5.0);
        float s = 0.4 + 0.12 * aSeed.y;
        vP = position.xy;
        vSeed = aSeed;
        vZ = aPos.z;
        vec3 p = aPos + vec3(position.xy * s, 0.0);
        p.y += (1.0 - h) * 0.018 * s * (style == 2.0 ? 2.2 : 1.0);     // bob: dip on the beat
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: noise + beat + /* glsl */ `
      uniform float uTime, uShimmer;
      uniform vec3 uFog;
      varying vec2 vP;
      varying vec4 vSeed;
      varying float vZ;

      const vec3 INK = vec3(0.03, 0.025, 0.04);
      float sdCapsule(vec2 p, vec2 a, vec2 b, float r) {
        vec2 pa = p - a, ba = b - a;
        float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
        return length(pa - ba * h) - r;
      }
      float sdEllipse(vec2 p, vec2 c, vec2 r) { return (length((p - c) / r) - 1.0) * min(r.x, r.y); }
      float sdTri(vec2 p, vec2 a, vec2 b, vec2 c) {
        vec2 e0 = b - a, e1 = c - b, e2 = a - c, v0 = p - a, v1 = p - b, v2 = p - c;
        vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
        vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
        vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
        float s = sign(e0.x * e2.y - e0.y * e2.x);
        vec2 d = min(min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)),
                         vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))),
                         vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
        return -sqrt(d.x) * sign(d.y);
      }
      float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }

      // Painter: each part is filled in a flat grey, lit along the edges that face up and
      // out (moon and stage are beyond them), hatched where it turns away, then inked.
      vec3 gCol;
      float gA;
      void paint(float d, vec3 base, vec2 p) {
        float aa = fwidth(d) * 1.1;
        float inside = smoothstep(aa, -aa, d);
        float line = smoothstep(aa, -aa, abs(d) - 0.007);
        vec2 g = vec2(dFdx(d), dFdy(d));
        vec2 n = g / (length(g) + 1e-6);
        float rim = smoothstep(-0.024, -0.004, d) * clamp(0.35 + n.y * 0.8, 0.0, 1.0);
        vec3 c = base * 0.3;
        c = mix(c, base * 1.15 + vec3(0.12, 0.1, 0.2), rim * 0.9);
        float wob = vnoise(p * 18.0) * 0.5;
        float h1 = smoothstep(0.3, 0.44, abs(fract((p.x * 0.7 - p.y) * 24.0 + wob) - 0.5));
        float h2 = smoothstep(0.34, 0.46, abs(fract((p.x * 0.9 + p.y) * 20.0 + wob) - 0.5));
        float shadow = (1.0 - rim) * (0.5 + 0.5 * smoothstep(0.75, 0.15, p.y));
        c = mix(c, INK, h1 * shadow * 0.65);
        c = mix(c, INK, h2 * shadow * smoothstep(0.5, 0.1, p.y) * 0.55);
        gCol = mix(gCol, c, inside);
        gCol = mix(gCol, INK, line);
        gA = max(gA, max(inside, line));
      }

      // Keyframes for one arm, as (shoulder angle from +x, elbow bend), right-arm space.
      const vec2 K_DOWN = vec2(-1.35, -0.2);
      const vec2 K_MID  = vec2(0.5, 1.7);
      const vec2 K_UP   = vec2(1.25, 0.25);
      const vec2 K_HIGH = vec2(1.45, 0.05);
      const vec2 K_CLAP = vec2(1.1, 0.95);

      void arm(vec2 p, vec2 S, vec2 k, bool open, vec3 skin, vec3 leather, out vec2 hand, out float fdir) {
        vec2 E = S + 0.24 * vec2(cos(k.x), sin(k.x));
        fdir = k.x + k.y;
        vec2 fd = vec2(cos(fdir), sin(fdir));
        hand = E + 0.21 * fd;
        // upper arm with a bulging bicep
        paint(smin(sdCapsule(p, S, E, 0.052), sdCapsule(p, mix(S, E, 0.3), mix(S, E, 0.65), 0.07), 0.04), skin, p);
        // forearm, thicker toward the elbow, wrapped in a bracer
        paint(smin(sdCapsule(p, E, hand, 0.042), sdCapsule(p, E, mix(E, hand, 0.45), 0.056), 0.03), skin, p);
        paint(sdCapsule(p, mix(E, hand, 0.4), mix(E, hand, 0.82), 0.052), leather, p);
        vec2 side = vec2(-fd.y, fd.x);
        if (open) {
          // an open hand: palm, four spread fingers and a thumb
          vec2 pc = hand + fd * 0.02;
          float hd = sdEllipse(p, pc, vec2(0.048, 0.048));
          for (int i = 0; i < 4; i++) {
            float sp = (float(i) - 1.5) * 0.32;
            vec2 fdi = fd * cos(sp) + side * sin(sp);
            hd = smin(hd, sdCapsule(p, pc + fdi * 0.03, pc + fdi * (0.1 - 0.012 * abs(float(i) - 1.5)), 0.013), 0.01);
          }
          vec2 th = normalize(fd * 0.3 + side);
          hd = smin(hd, sdCapsule(p, pc, pc + th * 0.07, 0.015), 0.01);
          paint(hd, skin, p);
        } else {
          // a fist with a row of knuckles on top
          float fist = sdEllipse(p, hand + fd * 0.015, vec2(0.056, 0.056));
          for (int i = 0; i < 3; i++) fist = smin(fist, length(p - (hand + fd * 0.05 + side * (float(i) - 1.0) * 0.03)) - 0.018, 0.012);
          paint(fist, skin, p);
        }
      }

      void main() {
        float tm = uTime * uShimmer;
        float ph = beatPhase(tm, vSeed);
        float h = hit(ph);
        float style = floor(vSeed.w * 5.0);   // 0 pump, 1 sway, 2 headbang, 3 torch, 4 clap
        float bulk = 0.9 + 0.25 * vSeed.z;
        vec2 p = vec2(vP.x / bulk, vP.y);

        // ARBORETUM greys, each orc a shade apart; skin just off grey-green.
        float tone = 0.85 + 0.3 * fract(vSeed.y * 13.7);
        vec3 SKIN = vec3(0.4, 0.44, 0.38) * tone;
        vec3 LEATHER = vec3(0.27, 0.25, 0.25) * tone;
        vec3 METAL = vec3(0.62, 0.6, 0.62);
        vec3 HAIR = vec3(0.1, 0.09, 0.1);
        gCol = vec3(0.0);
        gA = 0.0;

        // pose
        float sway = sin(tm * 1.6 + vSeed.z * 6.0) * 0.28;
        vec2 kR = K_DOWN, kL = K_DOWN + vec2(0.08 * sin(tm + vSeed.y * 9.0), 0.0);
        if (style == 0.0) kR = mix(K_MID, K_UP, h);
        else if (style == 1.0) { kR = K_HIGH - vec2(sway, 0.0); kL = K_HIGH + vec2(sway, 0.0); }
        else if (style == 2.0) { kR = K_DOWN + vec2(0.25, 0.5) * h; kL = K_DOWN + vec2(0.25, 0.5) * h; }
        else if (style == 3.0) { kR = K_UP + vec2(sin(tm * 0.8 + vSeed.x * 5.0) * 0.12, 0.0); kL = mix(K_MID, K_UP, h); }
        else { kR = K_CLAP + vec2(0.0, -0.45 * (1.0 - h)); kL = kR; }
        float nod = style == 2.0 ? h : 0.2 * h;
        float headY = 0.7 - 0.03 * vSeed.w - 0.05 * nod;

        // torso: a hunched back with heavy shoulders, a leather strap across it
        float torso = length(max(abs(p - vec2(0.0, 0.3)) - vec2(0.2 - 0.05 * (0.5 - p.y), 0.28), 0.0)) - 0.09;
        torso = smin(torso, sdEllipse(p, vec2(0.0, 0.54), vec2(0.24, 0.14)), 0.06);
        torso = smin(torso, sdCapsule(p, vec2(-0.22, 0.6), vec2(0.22, 0.6), 0.085), 0.05);
        paint(torso, SKIN, p);
        paint(max(sdCapsule(p, vec2(-0.2, 0.66), vec2(0.16, 0.05), 0.03), torso), LEATHER, p);
        // spine crease
        gCol = mix(gCol, INK, smoothstep(0.006, 0.0, abs(p.x + 0.01 * sin(p.y * 20.0))) * step(0.2, p.y) * step(p.y, 0.5) * 0.6 * gA);

        // head (back view): thick neck, broad skull, long ears
        vec2 hc = vec2(0.0, headY);
        paint(smin(sdCapsule(p, vec2(0.0, 0.58), hc, 0.1), sdEllipse(p, hc, vec2(0.1, 0.11)), 0.04), SKIN, p);
        paint(sdTri(p, hc + vec2(-0.08, 0.02), hc + vec2(-0.22, 0.1), hc + vec2(-0.075, -0.045)), SKIN, p);
        paint(sdTri(p, hc + vec2(0.08, 0.02), hc + vec2(0.22, 0.1), hc + vec2(0.075, -0.045)), SKIN, p);
        float hv = vSeed.y;
        if (hv < 0.33) {          // topknot
          paint(sdEllipse(p, hc + vec2(0.0, 0.11), vec2(0.035, 0.04)), HAIR, p);
          paint(sdCapsule(p, hc + vec2(0.0, 0.13), hc + vec2(0.03 + 0.02 * sin(tm * 3.0 + vSeed.x * 9.0), 0.02), 0.018), HAIR, p);
        } else if (hv < 0.66) {   // mohawk
          paint(max(sdEllipse(p, hc + vec2(0.0, 0.015), vec2(0.03, 0.125)), hc.y - 0.02 - p.y), HAIR, p);
        } else {                  // iron cap with horns
          paint(max(sdEllipse(p, hc, vec2(0.108, 0.118)), hc.y + 0.01 - p.y), METAL, p);
          paint(sdTri(p, hc + vec2(-0.07, 0.07), hc + vec2(-0.17, 0.21), hc + vec2(-0.035, 0.1)), METAL * 0.9, p);
          paint(sdTri(p, hc + vec2(0.07, 0.07), hc + vec2(0.17, 0.21), hc + vec2(0.035, 0.1)), METAL * 0.9, p);
        }

        // arms (left is mirrored), then pauldrons over the shoulders
        vec2 handR, handL; float dirR, dirL;
        bool open = style == 1.0 || style == 4.0;
        arm(p, vec2(0.23, 0.6), kR, open, SKIN, LEATHER, handR, dirR);
        vec2 pm = vec2(-p.x, p.y);
        arm(pm, vec2(0.23, 0.6), kL, open, SKIN, LEATHER, handL, dirL);
        // torch in the right hand (torch-wavers only)
        vec3 emit = vec3(0.0);
        float ea = 0.0;
        if (style == 3.0) {
          vec2 dir = vec2(cos(dirR), sin(dirR));
          vec2 tip = handR + dir * 0.15;
          paint(sdCapsule(p, handR - dir * 0.05, tip, 0.016), LEATHER * 0.7, p);
          vec2 tp = tip * vec2(bulk, 1.0);
          vec2 q = vP - tp - vec2(0.0, 0.07);
          float fl = noise1(tm * 9.0 + vSeed.x * 50.0);
          q.x += sin(q.y * 20.0 - tm * 12.0) * 0.012 * (q.y + 0.07) * 8.0;
          float flame = smoothstep(0.0, -0.02, length(q * vec2(1.6, 0.8 - 0.3 * fl)) - 0.06);
          emit = mix(vec3(1.0, 0.5, 0.15), vec3(1.0, 0.92, 0.7), smoothstep(0.03, 0.0, length(q + vec2(0.0, 0.03)))) * flame * 1.5;
          float glow = exp(-length(vP - tp) * 9.0) * (0.55 + 0.25 * fl)
                     * smoothstep(0.65, 0.4, abs(vP.x)) * smoothstep(1.35, 1.1, vP.y);
          emit += vec3(1.0, 0.6, 0.25) * glow * 0.45;
          ea = max(flame, glow * 0.45);
        }

        // further rows sink into the violet haze; fade out at the bottom of the quad
        float far = clamp((1.31 - vZ) / 1.0, 0.0, 1.0);
        vec3 col = mix(gCol, uFog * 1.6, far * 0.45);
        float a = gA * smoothstep(-0.02, 0.18, vP.y);
        gl_FragColor = vec4(col * a + emit, max(a, ea));
      }`,
  })), 30);

  return {
    dispose() {
      for (const p of parts) {
        p.geometry.dispose();
        p.material.dispose();
      }
    },
  };
}

// Small seeded random, so the ruins are laid out the same on every visit.
function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
