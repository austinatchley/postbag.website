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
      filter: invert(1);   /* matches the cloud, which shows the photo in negative */
      transition: opacity 1.2s ease;
      -webkit-mask: radial-gradient(closest-side, #000 88%, transparent 99%);
      mask: radial-gradient(closest-side, #000 88%, transparent 99%);
    }
    /* Hidden while loading so the particles are the first thing seen; only a
       fallback when 3D can't run (no WebGL, or a load error). */
    img { opacity: 0; }
    :host([data-state='error']) img { opacity: 1; }
    /* The 3D canvas bleeds 20% past the photo on each side (BLEED in splat-scene.js),
       so the cloud's frayed edge and strays are never cut off by a rectangle. */
    canvas { inset: auto; top: -20%; left: -20%; width: 140%; height: 140%; cursor: grab; }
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
    this._scene?.dispose();
    this._scene = undefined;
    this._state = 'idle';
  }

  updated(changed) {
    if (changed.has('label')) this.setAttribute('aria-label', this.label);
    if (changed.has('_state')) this.dataset.state = this._state;
  }

  _onMove = (e) => {
    // Mouse: follow hover. Touch/pen: follow while pressed.
    if (e.pointerType !== 'mouse' && e.buttons === 0) return;
    const r = this.getBoundingClientRect();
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
        onLoad: (aspect) => {
          this.style.setProperty('--splat-aspect', String(aspect));
          this._state = 'ready';
          this.dispatchEvent(new Event('load'));
        },
        onError: (err) => {
          this._state = 'error';
          console.error('<splat-portrait> failed to load', err);
        },
      });
    } catch (err) {
      this._state = 'error'; // e.g. no WebGL: the plain photo stays visible
      console.error('<splat-portrait>', err);
    }
  }

  render() {
    return html`
      <img src=${this.src} alt="" decoding="async" />
      <canvas aria-hidden="true"></canvas>
    `;
  }
}

customElements.define('splat-portrait', SplatPortrait);
