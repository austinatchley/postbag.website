// The dark fantasy world the performers stand in, drawn in the same scene as
// the dots so it shifts with the tilt. Everything is procedural: no textures
// or models to download.
//
// Scale: the people are about 1.2 units tall, standing on the ground at
// y = GROUND, around the origin; the camera orbits the origin from z = 3.
//
//   sky dome    eclipsed sun with a gold corona, stars, cloud bands, far ridges
//   ridges      two silhouette walls of crags and spired towers (parallax)
//   nave        two rows of ruined stone pillars receding behind the stage
//   ground      dark stone fading into fog, a pool of gold light underfoot
//   mist        drifting ground fog between the layers
//   embers      gold sparks rising
import {
  Mesh, InstancedMesh, Points, SphereGeometry, PlaneGeometry, CylinderGeometry, BoxGeometry,
  BufferGeometry, BufferAttribute, ShaderMaterial, Object3D, BackSide, AdditiveBlending, Vector3,
} from 'three';

export const GROUND = -0.64;

// Where the eclipse sits: up and a little left, behind the stage.
const SUN = new Vector3(-0.08, 0.2, -1).normalize();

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
    float h = fbm1(x * 0.35 + seed) * 1.6 + fbm1(x * 1.7 + seed * 3.0) * 0.35;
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
    uFog: { value: [0.055, 0.05, 0.1] },
    uSunDir: { value: SUN.toArray() },
    uGround: { value: GROUND },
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
        vec3 zen = vec3(0.006, 0.008, 0.022);
        vec3 col = mix(uFog * 1.35, zen, smoothstep(0.0, 0.55, e));

        // Eclipse: black disc, a thin hot ring, a gold glow and faint long rays.
        float ang = acos(clamp(dot(d, uSunDir), -1.0, 1.0));
        float disc = 0.058;
        vec3 sx = normalize(cross(uSunDir, vec3(0, 1, 0))), sy = cross(sx, uSunDir);
        float around = atan(dot(d, sy), dot(d, sx));
        float rays = pow(fbm1(around * 9.0 + tm * 0.05) * 1.25, 3.0);
        float glow = exp(-max(ang - disc, 0.0) * 13.0);
        vec3 gold = vec3(0.86, 0.6, 0.22);
        col += gold * (glow * 0.42 + rays * exp(-max(ang - disc, 0.0) * 3.2) * 0.35) * step(disc, ang);
        col += vec3(1.0, 0.92, 0.7) * exp(-pow((ang - disc) / 0.006, 2.0)) * 1.6;

        // Stars, thinning toward the horizon and the sun.
        vec3 sp = d * 220.0;
        float st = hash2(floor(sp.xy) + floor(sp.z) * 13.0);
        float tw = 0.6 + 0.4 * sin(tm * 2.0 + st * 60.0);
        col += vec3(0.75, 0.8, 1.0) * step(0.9965, st) * smoothstep(0.05, 0.35, e) * smoothstep(0.25, 0.6, ang) * tw * 0.8;

        // Cloud bands, lit gold near the eclipse.
        float n = fbm(vec2(az * 2.2 + tm * 0.006, e * 9.0));
        float cl = smoothstep(0.5, 0.78, n) * smoothstep(0.02, 0.12, e) * (1.0 - smoothstep(0.3, 0.6, e));
        vec3 cc = mix(vec3(0.035, 0.03, 0.06), gold * 0.65, glow * 0.9);
        col = mix(col, cc, cl * 0.85);

        // Far ridges at infinity (the near ones are real geometry, for parallax).
        float r1 = 0.03 + skyline(az * 9.0, 4.0, 0.08) * 0.03;
        float r2 = 0.01 + skyline(az * 14.0, 11.0, 0.14) * 0.022;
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
          vec3 c = vec3(0.02, 0.02, 0.035) + vec3(0.9, 0.62, 0.25) * edge * (0.15 + 0.9 * toward);
          c += vec3(0.02, 0.025, 0.04) * fbm(vWorld.xy * 1.3);
          gl_FragColor = vec4(fogged(c, length(vWorld - cameraPosition), 0.045), 1.0);
        }`,
    })), order);
    m.position.set(0, GROUND + 5, z);
  };
  ridge(-26, 2.0, 0.22, 1.5, -15);
  ridge(-15, 7.0, 0.1, 0.95, -14);

  // ---------- ground
  const ground = new Mesh(new PlaneGeometry(140, 70), new ShaderMaterial({
    uniforms: u, depthWrite: true,
    vertexShader: worldVertex,
    fragmentShader: noise + fog + /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec2 p = vWorld.xz;
        float n = fbm(p * 1.4);
        float slab = smoothstep(0.02, 0.0, abs(fract(p.x * 0.8 + n * 0.3) - 0.5) - 0.48)
                   + smoothstep(0.02, 0.0, abs(fract(p.y * 0.8) - 0.5) - 0.48);
        vec3 c = vec3(0.03, 0.03, 0.045) * (0.7 + 0.6 * n) - 0.012 * slab;
        float pool = exp(-length(p - vec2(0.0, 0.1)) * 1.1);
        c += vec3(0.85, 0.6, 0.25) * pool * 0.22;
        gl_FragColor = vec4(fogged(c, length(vWorld - cameraPosition), 0.06), 1.0);
      }`,
  }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, GROUND, -30);
  add(ground, -12);

  // ---------- the nave: ruined pillars, the odd lintel, fallen drums
  const stone = new ShaderMaterial({
    uniforms: u,
    vertexShader: worldVertex,
    fragmentShader: noise + fog + /* glsl */ `
      uniform float uGround;
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(cameraPosition - vWorld);
        float grain = fbm(vWorld.xy * 6.0 + vWorld.z * 3.0);
        vec3 c = vec3(0.05, 0.05, 0.065) * (0.6 + 0.7 * grain);
        c += vec3(0.08, 0.12, 0.16) * max(dot(n, normalize(vec3(0.35, 0.4, 1.0))), 0.0) * 0.6;   // cold fill
        float rim = pow(1.0 - abs(dot(n, v)), 2.5);
        c += vec3(0.85, 0.58, 0.24) * rim * (0.45 + 0.6 * max(dot(n, vec3(-uSunDir.x, 0.0, 0.0) * 4.0 + vec3(0, 0.3, 0)), 0.0));
        c *= 0.45 + 0.55 * smoothstep(uGround, uGround + 1.2, vWorld.y);                        // mist at the foot
        gl_FragColor = vec4(fogged(c, length(vWorld - cameraPosition), 0.055), 1.0);
      }`,
  });
  const rnd = mulberry(7);
  const o = new Object3D();
  const pillars = [];
  for (let z = -3.2, k = 0; z > -26; z -= 2.3 + rnd() * 0.4, k++)
    for (const side of [-1, 1]) {
      const broken = rnd() < 0.3;
      const h = broken ? 0.5 + rnd() * 1.4 : 3.2 + rnd() * 2.6;
      pillars.push({ x: side * (2.1 + rnd() * 0.3 + k * 0.04), z, h, side, broken });
    }
  const cols = new InstancedMesh(new CylinderGeometry(0.2, 0.25, 1, 10), stone, pillars.length + 8);
  let n = 0;
  for (const p of pillars) {
    o.position.set(p.x, GROUND + p.h / 2, p.z);
    o.rotation.set((rnd() - 0.5) * 0.04, rnd() * 6, (rnd() - 0.5) * (p.broken ? 0.12 : 0.03));
    o.scale.set(1, p.h, 1);
    o.updateMatrix();
    cols.setMatrixAt(n++, o.matrix);
  }
  for (let i = 0; i < 8; i++) { // fallen drums on the floor
    const side = rnd() < 0.5 ? -1 : 1;
    o.position.set(side * (0.9 + rnd() * 1.6), GROUND + 0.2, -2 - rnd() * 14);
    o.rotation.set(0, rnd() * 3, Math.PI / 2);
    o.scale.set(0.9, 0.5 + rnd() * 0.8, 0.9);
    o.updateMatrix();
    cols.setMatrixAt(n++, o.matrix);
  }
  cols.count = n;
  add(cols, -10);
  // Lintels across the nave where both pillars still stand.
  const beams = [];
  for (let i = 0; i + 1 < pillars.length; i += 2) {
    const [a, b] = [pillars[i], pillars[i + 1]];
    if (!a.broken && !b.broken && rnd() < 0.55) beams.push({ z: a.z, y: GROUND + Math.min(a.h, b.h), w: b.x - a.x + 0.6 });
  }
  if (beams.length) {
    const lint = new InstancedMesh(new BoxGeometry(1, 0.32, 0.5), stone, beams.length);
    beams.forEach((b, i) => {
      o.position.set(0, b.y + 0.16, b.z);
      o.rotation.set(0, 0, (rnd() - 0.5) * 0.06);
      o.scale.set(b.w, 1, 1);
      o.updateMatrix();
      lint.setMatrixAt(i, o.matrix);
    });
    add(lint, -10);
  }

  // ---------- drifting ground mist, in sheets between the layers
  for (const [z, w, s] of [[-2.6, 16, 1], [-6, 26, -1], [-11, 40, 1], [-19, 60, -1]]) {
    const m = add(new Mesh(new PlaneGeometry(w, 1.8), new ShaderMaterial({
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
          float a = smoothstep(0.38, 0.8, n) * smoothstep(1.4, 0.05, h) * smoothstep(0.0, 0.15, h) * 0.3;
          vec3 c = vec3(0.34, 0.4, 0.52);
          gl_FragColor = vec4(c * a, a);
        }`,
    })), -9);
    m.position.set(0, GROUND + 0.85, z);
  }

  // ---------- embers rising
  const count = 420;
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
                      y, 1.2 - aSeed.z * 18.0 + cos(tm * 0.4 + aSeed.x * 7.0) * 0.2);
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
        gl_FragColor = vec4(vec3(1.0, 0.68, 0.3) * a, a);
      }`,
  })), -8);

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
