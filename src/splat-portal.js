// The "looking portal" pass: the whole scene is drawn to a texture, then shown through
// one full-screen shader that makes it feel like a peek through a rippling window.
//
//   ripple   a slow flowing warp, calm in the middle (the duo stays readable), wavier
//            toward the edge
//   fringe   colour splitting apart toward the rim, like old glass
//   texture  print grain, paper fibre and fine hatching in the shadows, plus a soft
//            ink banding of the tones
//   rim      an oval opening whose edge wobbles and glows faintly, fading to the page
import {
  WebGLRenderTarget, Scene, OrthographicCamera, Mesh, PlaneGeometry, ShaderMaterial, Vector2,
  LinearFilter,
} from 'three';

export class Portal {
  constructor(renderer, { reducedMotion }) {
    this.renderer = renderer;
    this.target = new WebGLRenderTarget(1, 1, { minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: true });
    this.uniforms = {
      uScene: { value: this.target.texture },
      uRes: { value: new Vector2(1, 1) },
      uTime: { value: 0 },
      uMotion: { value: reducedMotion ? 0 : 1 },
    };
    this.material = new ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uScene;
        uniform vec2 uRes;
        uniform float uTime, uMotion;
        varying vec2 vUv;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
        }
        float fbm(vec2 p) {
          float s = 0.0, a = 0.5;
          for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.02 + 7.3; a *= 0.5; }
          return s;
        }

        void main() {
          float t = uTime * uMotion;
          vec2 asp = vec2(uRes.x / uRes.y, 1.0);
          vec2 c = (vUv - 0.5) * asp;                       // centred, square units
          vec2 oval = (vUv - 0.5) * vec2(1.0, 1.15);
          float r = length(oval) * 2.0;                      // 0 centre .. ~1 at the edges

          // Ripple: a slow domain warp, calm in the middle, stronger toward the rim.
          float edge = smoothstep(0.25, 1.05, r);
          vec2 q = c * 2.2;
          vec2 flow = vec2(fbm(q + vec2(t * 0.05, -t * 0.03)), fbm(q + vec2(5.2 - t * 0.04, 1.3 + t * 0.05)));
          vec2 warp = (flow - 0.5) * (0.004 + 0.022 * edge);
          warp += vec2(sin(c.y * 14.0 + t * 0.7), cos(c.x * 12.0 - t * 0.6)) * 0.0016 * (0.4 + edge);
          vec2 uv = vUv + warp / asp;

          // Fringe: split the colours apart along the radius, more toward the rim.
          vec2 dir = normalize(oval + 1e-5) / asp;
          float split = 0.0008 + 0.0035 * edge * edge;
          vec4 cg = texture2D(uScene, uv);
          float cr = texture2D(uScene, uv + dir * split).r;
          float cb = texture2D(uScene, uv - dir * split).b;
          vec3 col = vec3(cr, cg.g, cb);

          // Texture: soft ink banding, paper fibre, fine hatching in the shadows, grain.
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          vec3 banded = floor(col * 7.0 + 0.5) / 7.0;
          col = mix(col, banded, 0.22);
          vec2 px = vUv * uRes;
          float fibre = fbm(px * vec2(0.018, 0.07)) * 0.6 + fbm(px * 0.11) * 0.4;
          col *= 0.9 + 0.2 * fibre;
          float hatch = smoothstep(0.35, 0.5, abs(fract((px.x + px.y) / 5.0 + fbm(px * 0.02) * 0.6) - 0.5) * 2.0);
          col *= 1.0 - 0.28 * hatch * (1.0 - smoothstep(0.03, 0.22, lum));
          col += (hash(px + fract(t * 7.3) * 100.0) - 0.5) * 0.05;
          col = mix(col, col * vec3(1.03, 0.98, 1.06), 0.5 + 0.5 * sin(t * 0.2 + r * 3.0));   // faint colour breath

          // Rim: an oval opening with a wobbling, faintly glowing edge, fading to the page.
          float ang = atan(oval.y, oval.x);
          float wob = (fbm(vec2(ang * 2.5, t * 0.15)) - 0.5) * 0.12 + sin(ang * 7.0 + t * 0.4) * 0.012;
          float rr = r + wob;
          float open = 1.0 - smoothstep(0.98, 1.2, rr);
          float glow = exp(-pow((rr - 1.04) / 0.035, 2.0));
          col += mix(vec3(0.9, 0.65, 0.3), vec3(0.3, 0.75, 0.8), 0.5 + 0.5 * sin(ang * 3.0 + t * 0.3)) * glow * 0.12;
          float a = cg.a * clamp(open + glow * 0.3, 0.0, 1.0);
          gl_FragColor = vec4(max(col, 0.0) * a, a);
        }`,
    });
    this.scene = new Scene();
    const quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
    this.camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setSize(w, h) {
    const dpr = this.renderer.getPixelRatio();
    this.target.setSize(Math.round(w * dpr), Math.round(h * dpr));
    this.uniforms.uRes.value.set(w * dpr, h * dpr);
  }

  render(scene, camera, time) {
    const r = this.renderer;
    this.uniforms.uTime.value = time;
    r.setRenderTarget(this.target);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(scene, camera);
    r.setRenderTarget(null);
    r.clear();
    r.render(this.scene, this.camera);
  }

  dispose() {
    this.target.dispose();
    this.material.dispose();
    this.scene.children[0].geometry.dispose();
  }
}
