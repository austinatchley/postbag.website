import { LitElement, html, css } from 'lit';

/**
 * <splat-portrait> — a photo rendered as a cloud of soft gaussian dots that
 * tilts a few degrees in 3D as the visitor moves the mouse or drags.
 *
 *   <splat-portrait src="/splat/photo.webp" depth="/splat/depth.png"
 *                   label="Two friends at night"></splat-portrait>
 *
 * Attributes
 *   src           colour photo
 *   depth         depth map: R = depth (white = near), G = optional subject mask,
 *                 B = background depth with the subjects removed
 *   bg            optional photo with the subjects painted out; fills the gaps
 *                 that open behind them as the view tilts
 *   range         max tilt in degrees (default 14)
 *   depth-scale   how far apart near and far dots sit (default 1.5)
 *   pivot         depth (0..1) that stays still while tilting (default 0.7)
 *   density       dots along the long edge (default 360; fewer on small screens)
 *   label         accessible description
 *   world         show only the people and their gear, standing in a procedural
 *                 dark fantasy world (see splat-world.js)
 *   fill          CSS selector of an ancestor for the canvas to cover (e.g. ".hero");
 *                 by default it bleeds 20% past the element
 *
 * three.js is only downloaded once the element is within ~300px of the viewport.
 * Nothing shows until then; if WebGL is unavailable the plain photo is shown instead.
 */
export class SplatPortrait extends LitElement {
  static properties = {
    src: {},
    depth: {},
    bg: {},
    range: { type: Number },
    depthScale: { type: Number, attribute: 'depth-scale' },
    pivot: { type: Number },
    density: { type: Number },
    label: {},
    world: { type: Boolean },
    fill: {},
    negative: { type: Boolean, reflect: true },
    _state: { state: true },
  };

  static styles = css`
    :host {
      display: block;
      position: relative;
      aspect-ratio: var(--splat-aspect, 3 / 2);
      contain: layout style;   /* no paint containment: the canvas bleeds outside */
      touch-action: pan-y;
      user-select: none;
      -webkit-user-select: none;
    }
    img, canvas {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      display: block;
    }
    img {
      object-fit: cover;
      filter: none;
      transition: opacity 1.2s ease, filter 0.6s ease;
      transition: opacity 1.2s ease;
      -webkit-mask: radial-gradient(closest-side, #000 88%, transparent 99%);
      mask: radial-gradient(closest-side, #000 88%, transparent 99%);
    }
    /* Hidden while loading so the particles are the first thing seen; only a
       fallback when 3D can't run (no WebGL, or a load error). */
    img { opacity: 0; }
    :host([negative]) img { filter: invert(1); }   /* matches the cloud */
    /* the true colour / negative toggle, top right of the photo, once there is something to show */
    .tone {
      position: absolute; top: 10px; right: 0; z-index: 3; display: none;
      font: 12px/1 'Space Mono', ui-monospace, monospace; text-transform: uppercase; letter-spacing: .04em;
      color: var(--muted, #b8b4ab); background: rgb(0 0 0 / .55); border: 1px solid currentColor;
      padding: 8px 10px; cursor: pointer;
    }
    .tone:hover, .tone:focus-visible { color: var(--ink, #f3f1ea); }
    .tone[aria-pressed='true'] { color: var(--gold, #d9a441); }
    :host([data-state='ready']) .tone, :host([data-state='error']) .tone { display: block; }
    :host([data-state='error']) img { opacity: 1; }
    /* The 3D canvas bleeds 20% past the photo on each side, so the cloud's frayed edge
       and strays are never cut off by a rectangle. With fill, JS sizes it to cover that
       ancestor instead. */
    canvas { inset: auto; top: -20%; left: -20%; width: 140%; height: 140%; cursor: grab; }
    :host([world]) canvas {
      -webkit-mask: linear-gradient(#000 78%, transparent);
      mask: linear-gradient(#000 78%, transparent);
    }
    canvas:active { cursor: grabbing; }
  `;

  constructor() {
    super();
    this.range = 14;
    this.depthScale = 1.5;
    this.pivot = 0.7;
    this.density = 360;
    this.label = 'Photo shown in 3D. Move the pointer or drag to tilt.';
    this._state = 'idle';
  }

  connectedCallback() {
    super.connectedCallback();
    this.setAttribute('role', 'img');
    this._io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && this._state === 'idle') this._boot();
        this._scene?.setVisible(e.isIntersecting);
      },
      { rootMargin: '300px' },
    );
    this._io.observe(this);
    this.addEventListener('pointermove', this._onMove);
    this.addEventListener('pointerdown', this._onMove);
    this.addEventListener('pointerleave', this._onLeave);
    this.addEventListener('pointercancel', this._onLeave);
    this.addEventListener('pointerup', this._onUp);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._io?.disconnect();
    this._ro?.disconnect();
    removeEventListener('resize', this._layout);
    this._scene?.dispose();
    this._scene = undefined;
    this._state = 'idle';
  }

  updated(changed) {
    if (changed.has('label')) this.setAttribute('aria-label', this.label);
    if (changed.has('_state')) this.dataset.state = this._state;
    if (changed.has('negative')) this._scene?.setNegative(this.negative);
  }

  _onMove = (e) => {
    // Mouse: follow hover. Touch/pen: follow while pressed.
    if (e.pointerType !== 'mouse' && e.buttons === 0) return;
    // Map over the whole canvas, so with a world the full width of it steers.
    const r = this.renderRoot.querySelector('canvas').getBoundingClientRect();
    // Touch/pen: inverted, so a drag pulls the scene the way the finger goes, and 1.6x the
    // range, since a finger covers less of a phone-width canvas than a mouse does.
    const dir = e.pointerType === 'mouse' ? 1 : -1.6;
    this._scene?.setPointer({
      x: dir * (((e.clientX - r.left) / r.width) * 2 - 1),
      y: dir * (((e.clientY - r.top) / r.height) * 2 - 1),
    });
  };

  _onUp = (e) => {
    if (e.pointerType !== 'mouse') this._onLeave();
  };

  _onLeave = () => this._scene?.setPointer(null);

  // Place the canvas (over the fill ancestor, if any) and tell the scene where the
  // photo sits inside it.
  _layout = () => {
    const canvas = this.renderRoot.querySelector('canvas');
    if (!canvas) return;
    const host = this.getBoundingClientRect();
    const fill = this.fill && this.closest(this.fill);
    if (fill) {
      const f = fill.getBoundingClientRect();
      Object.assign(canvas.style, {
        left: `${f.left - host.left}px`, top: `${f.top - host.top}px`, width: `${f.width}px`, height: `${f.height}px`,
      });
    }
    const c = canvas.getBoundingClientRect();
    this._scene?.setFrame({ x: host.left - c.left, y: host.top - c.top, w: host.width, h: host.height });
  };

  async _boot() {
    this._state = 'loading';
    await this.updateComplete;
    let SplatScene;
    try {
      ({ SplatScene } = await import('./splat-scene.js'));
    } catch (e) {
      this._state = 'error';
      return;
    }
    if (!this.isConnected) return;
    const small = Math.min(innerWidth, innerHeight) < 600;
    try {
      this._scene = new SplatScene(this.renderRoot.querySelector('canvas'), {
        src: this.src,
        depth: this.depth,
        bg: this.bg,
        range: this.range,
        depthScale: this.depthScale,
        pivot: this.pivot,
        density: small ? Math.round(this.density * 0.7) : this.density,
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        world: this.world,
        onLoad: (aspect) => {
          this.style.setProperty('--splat-aspect', String(aspect));
          requestAnimationFrame(this._layout);
          this._state = 'ready';
          this.dispatchEvent(new Event('load'));
        },
        onError: (err) => {
          this._state = 'error';
          console.error('<splat-portrait> failed to load', err);
        },
      });
      this._scene.setNegative(this.negative);
      this._ro = new ResizeObserver(this._layout);
      this._ro.observe(this);
      const fill = this.fill && this.closest(this.fill);
      if (fill) this._ro.observe(fill);
      addEventListener('resize', this._layout);
      this._layout();
    } catch (err) {
      this._state = 'error'; // e.g. no WebGL: the plain photo stays visible
      console.error('<splat-portrait>', err);
    }
  }

  render() {
    return html`
      <img src=${this.src} alt="" decoding="async" />
      <canvas aria-hidden="true"></canvas>
      <button class="tone" type="button" aria-pressed=${this.negative ? 'true' : 'false'}
        @click=${() => { this.negative = !this.negative; }}>Negative</button>
    `;
  }
}

customElements.define('splat-portrait', SplatPortrait);
