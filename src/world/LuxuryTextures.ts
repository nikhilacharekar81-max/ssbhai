import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

export interface RoadTextures {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export class LuxuryTextures {
  private cache = new Map<string, THREE.Texture>();
  private ghopCardTex: THREE.Texture | null = null;
  private maxAniso = 8;

  setMaxAnisotropy(n: number): void {
    this.maxAniso = Math.max(1, Math.min(16, n));
    for (const tex of this.cache.values()) {
      tex.anisotropy = this.maxAniso;
      tex.needsUpdate = true;
    }
    if (this.ghopCardTex) {
      this.ghopCardTex.anisotropy = this.maxAniso;
      this.ghopCardTex.needsUpdate = true;
    }
  }

  loadGhopCardTexture(): THREE.Texture {
    if (this.ghopCardTex) return this.ghopCardTex;
    const loader = new THREE.TextureLoader();
    const tex = loader.load('./textures/ghop_card.png');
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.ghopCardTex = tex;
    return tex;
  }

  getMarbleRoadTextures(): RoadTextures {
    const key = 'road-marble';
    const rKey = 'road-marble-rough';
    const bKey = 'road-marble-bump';
    if (this.cache.has(key) && this.cache.has(rKey) && this.cache.has(bKey)) {
      return {
        map: this.cache.get(key) as THREE.CanvasTexture,
        roughnessMap: this.cache.get(rKey) as THREE.CanvasTexture,
        bumpMap: this.cache.get(bKey) as THREE.CanvasTexture,
      };
    }

    const w = 512;
    const h = 512;
    const [c, ctx] = makeCanvas(w, h);
    const [rc, rctx] = makeCanvas(w, h);
    const [bc, bctx] = makeCanvas(w, h);

    // Rich dark slate-grey city asphalt across all 3 lanes for high contrast
    ctx.fillStyle = '#383e4a';
    ctx.fillRect(0, 0, w, h);
    rctx.fillStyle = '#d4d4d4'; // Matte asphalt (prevents bright lane-center light patches)
    rctx.fillRect(0, 0, w, h);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, w, h);

    // Subtle fine asphalt aggregate micro-grain
    for (let i = 0; i < 1800; i++) {
      const gx = (i * 73) % w;
      const gy = (i * 137) % h;
      const light = i % 3 === 0;
      ctx.fillStyle = light ? 'rgba(255,255,255,0.04)' : 'rgba(14,18,24,0.12)';
      ctx.fillRect(gx, gy, 2, 2);
      bctx.fillStyle = light ? '#949494' : '#6c6c6c';
      bctx.fillRect(gx, gy, 2, 2);
    }

    // Subtle matte tire-track wear along the 3 lane centers (no harsh specular sheen)
    for (const laneFrac of [0.217, 0.5, 0.783]) {
      const lx = w * laneFrac;
      const g = ctx.createLinearGradient(lx - 44, 0, lx + 44, 0);
      g.addColorStop(0, 'rgba(34,38,48,0)');
      g.addColorStop(0.5, 'rgba(20,24,32,0.20)');
      g.addColorStop(1, 'rgba(34,38,48,0)');
      ctx.fillStyle = g;
      ctx.fillRect(lx - 44, 0, 88, h);

      const rg = rctx.createLinearGradient(lx - 44, 0, lx + 44, 0);
      rg.addColorStop(0, '#d4d4d4');
      rg.addColorStop(0.5, '#c2c2c2');
      rg.addColorStop(1, '#d4d4d4');
      rctx.fillStyle = rg;
      rctx.fillRect(lx - 44, 0, 88, h);
    }

    // Crisp white road curb stripes, luxury 24K gold shoulder pinstripes, & dashed lane dividers
    const drawLaneStripe = (xCenter: number, widthPx: number, dashed: boolean, color = '#e8edf5') => {
      ctx.fillStyle = color;
      rctx.fillStyle = '#686868';
      bctx.fillStyle = '#a0a0a0';
      if (!dashed) {
        ctx.fillRect(xCenter - widthPx / 2, 0, widthPx, h);
        rctx.fillRect(xCenter - widthPx / 2, 0, widthPx, h);
        bctx.fillRect(xCenter - widthPx / 2, 0, widthPx, h);
      } else {
        for (let y = 16; y < h; y += 128) {
          ctx.fillRect(xCenter - widthPx / 2, y, widthPx, 72);
          rctx.fillRect(xCenter - widthPx / 2, y, widthPx, 72);
          bctx.fillRect(xCenter - widthPx / 2, y, widthPx, 72);
        }
      }
    };

    // Road is 9.2m wide; lane dividers sit at +/- 1.3m => 0.5 +/- 1.3/9.2 = 0.3587 and 0.6413
    drawLaneStripe(12, 14, false);
    drawLaneStripe(25, 6, false, '#e0a832');
    drawLaneStripe(w - 12, 14, false);
    drawLaneStripe(w - 25, 6, false, '#e0a832');
    drawLaneStripe(w * 0.3587, 10, true);
    drawLaneStripe(w * 0.6413, 10, true);

    // Subtle road expansion joints
    ctx.strokeStyle = 'rgba(42, 46, 54, 0.22)';
    ctx.lineWidth = 2;
    bctx.strokeStyle = '#565656';
    bctx.lineWidth = 2;
    for (let y = 0; y < h; y += 256) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      bctx.beginPath();
      bctx.moveTo(0, y);
      bctx.lineTo(w, y);
      bctx.stroke();
    }

    const map = new THREE.CanvasTexture(c);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(1, 3);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = this.maxAniso;

    const roughnessMap = new THREE.CanvasTexture(rc);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(1, 3);
    roughnessMap.anisotropy = this.maxAniso;

    const bumpMap = new THREE.CanvasTexture(bc);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(1, 3);
    bumpMap.anisotropy = this.maxAniso;

    this.cache.set(key, map);
    this.cache.set(rKey, roughnessMap);
    this.cache.set(bKey, bumpMap);
    return { map, roughnessMap, bumpMap };
  }

  /** Subterranean railway ballast bed + 3-lane crosstie sleepers aligned to lanes (-2.6, 0, +2.6) */
  getRailwayTrackTextures(): RoadTextures {
    const key = 'track-ballast-map';
    const rKey = 'track-ballast-rough';
    const bKey = 'track-ballast-bump';
    if (this.cache.has(key) && this.cache.has(rKey) && this.cache.has(bKey)) {
      return {
        map: this.cache.get(key) as THREE.CanvasTexture,
        roughnessMap: this.cache.get(rKey) as THREE.CanvasTexture,
        bumpMap: this.cache.get(bKey) as THREE.CanvasTexture,
      };
    }

    const w = 512;
    const h = 512;
    const [c, ctx] = makeCanvas(w, h);
    const [rc, rctx] = makeCanvas(w, h);
    const [bc, bctx] = makeCanvas(w, h);

    // Crushed granite railway ballast bed
    ctx.fillStyle = '#2d3138';
    ctx.fillRect(0, 0, w, h);
    rctx.fillStyle = '#dcdcdc';
    rctx.fillRect(0, 0, w, h);
    bctx.fillStyle = '#787878';
    bctx.fillRect(0, 0, w, h);

    // Coarse angular gravel stones for rich tactile track ballast look
    for (let i = 0; i < 3600; i++) {
      const gx = (i * 79 + (i % 7) * 19) % w;
      const gy = (i * 131 + (i % 5) * 23) % h;
      const tone = i % 4;
      ctx.fillStyle =
        tone === 0
          ? '#464b55'
          : tone === 1
            ? '#393e47'
            : tone === 2
              ? '#242830'
              : '#535863';
      const sz = 2 + (i % 3);
      ctx.fillRect(gx, gy, sz, sz);
      bctx.fillStyle = tone === 0 || tone === 3 ? '#a6a6a6' : '#585858';
      bctx.fillRect(gx, gy, sz, sz);
    }

    // 3 track ballast shoulders & timber/concrete sleepers centered at x = -2.6, 0, +2.6 across 9.2m width
    const trackFracs = [0.5 - 2.6 / 9.2, 0.5, 0.5 + 2.6 / 9.2];
    const tieHalfPx = Math.round((1.15 / 9.2) * w);
    const railSpanPx = Math.round((0.72 / 9.2) * w);

    for (const frac of trackFracs) {
      const cx = Math.round(w * frac);
      // Darker compacted ballast trench along center of each track
      const g = ctx.createLinearGradient(cx - tieHalfPx - 14, 0, cx + tieHalfPx + 14, 0);
      g.addColorStop(0, 'rgba(18, 20, 26, 0)');
      g.addColorStop(0.25, 'rgba(18, 22, 28, 0.38)');
      g.addColorStop(0.5, 'rgba(12, 16, 22, 0.52)');
      g.addColorStop(0.75, 'rgba(18, 22, 28, 0.38)');
      g.addColorStop(1, 'rgba(18, 20, 26, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - tieHalfPx - 14, 0, (tieHalfPx + 14) * 2, h);

      // Transverse crosstie sleepers (8 per 512px repeat = ~1.5m real spacing on 12m tile repeat)
      for (let ty = 16; ty < h; ty += 64) {
        ctx.fillStyle = '#3f2e24';
        ctx.fillRect(cx - tieHalfPx, ty, tieHalfPx * 2, 20);
        ctx.fillStyle = '#533d30';
        ctx.fillRect(cx - tieHalfPx + 2, ty + 2, tieHalfPx * 2 - 4, 14);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fillRect(cx - tieHalfPx, ty + 18, tieHalfPx * 2, 4);

        bctx.fillStyle = '#c8c8c8';
        bctx.fillRect(cx - tieHalfPx, ty, tieHalfPx * 2, 20);
        rctx.fillStyle = '#b8b8b8';
        rctx.fillRect(cx - tieHalfPx, ty, tieHalfPx * 2, 20);

        // Steel baseplates & spikes under the two rail seats
        for (const side of [-1, 1]) {
          const rx = cx + side * railSpanPx;
          ctx.fillStyle = '#6e7682';
          ctx.fillRect(rx - 7, ty + 2, 14, 16);
          rctx.fillStyle = '#525252';
          rctx.fillRect(rx - 7, ty + 2, 14, 16);
        }
      }
    }

    const map = new THREE.CanvasTexture(c);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(1, 3);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = this.maxAniso;

    const roughnessMap = new THREE.CanvasTexture(rc);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(1, 3);
    roughnessMap.anisotropy = this.maxAniso;

    const bumpMap = new THREE.CanvasTexture(bc);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(1, 3);
    bumpMap.anisotropy = this.maxAniso;

    this.cache.set(key, map);
    this.cache.set(rKey, roughnessMap);
    this.cache.set(bKey, bumpMap);
    return { map, roughnessMap, bumpMap };
  }

  /** Terracotta red square-paver sidewalks matching Image 2 */
  getTerracottaSidewalkTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const key = 'sidewalk-terracotta-map';
    const bKey = 'sidewalk-terracotta-bump';
    if (this.cache.has(key) && this.cache.has(bKey)) {
      return {
        map: this.cache.get(key) as THREE.CanvasTexture,
        bumpMap: this.cache.get(bKey) as THREE.CanvasTexture,
      };
    }

    const w = 512;
    const h = 512;
    const [c, ctx] = makeCanvas(w, h);
    const [bc, bctx] = makeCanvas(w, h);

    // Harmonized warm sandstone-terracotta pavers (keeps visual priority on Sheru, obstacles, and gold coins)
    ctx.fillStyle = '#6f4247';
    ctx.fillRect(0, 0, w, h);
    bctx.fillStyle = '#909090';
    bctx.fillRect(0, 0, w, h);

    const cols = 4;
    const rows = 4;
    const cw = w / cols;
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const shade = ((r * 3 + col * 5) % 4) * 4;
        ctx.fillStyle = `rgb(${112 + shade}, ${66 + Math.floor(shade * 0.65)}, ${71 + Math.floor(shade * 0.65)})`;
        ctx.fillRect(col * cw + 4, r * rh + 4, cw - 8, rh - 8);
        ctx.strokeStyle = 'rgba(245, 224, 214, 0.08)';
        ctx.lineWidth = 2;
        ctx.strokeRect(col * cw + 5, r * rh + 5, cw - 10, rh - 10);
      }
    }

    // Subtle paver grout seams + mild outer edge ambient occlusion shading
    ctx.strokeStyle = '#3f2226';
    ctx.lineWidth = 4;
    bctx.strokeStyle = '#383838';
    bctx.lineWidth = 6;
    for (let i = 0; i <= cols; i++) {
      ctx.beginPath();
      ctx.moveTo(i * cw, 0);
      ctx.lineTo(i * cw, h);
      ctx.stroke();
      bctx.beginPath();
      bctx.moveTo(i * cw, 0);
      bctx.lineTo(i * cw, h);
      bctx.stroke();
    }
    for (let j = 0; j <= rows; j++) {
      ctx.beginPath();
      ctx.moveTo(0, j * rh);
      ctx.lineTo(w, j * rh);
      ctx.stroke();
      bctx.beginPath();
      bctx.moveTo(0, j * rh);
      bctx.lineTo(w, j * rh);
      bctx.stroke();
    }

    // Soft curb-to-building AO gradient baked into horizontal UV span so sidewalk borders look grounded
    const aoLeft = ctx.createLinearGradient(0, 0, 56, 0);
    aoLeft.addColorStop(0, 'rgba(18, 12, 22, 0.36)');
    aoLeft.addColorStop(1, 'rgba(18, 12, 22, 0.0)');
    ctx.fillStyle = aoLeft;
    ctx.fillRect(0, 0, 56, h);

    const aoRight = ctx.createLinearGradient(w - 56, 0, w, 0);
    aoRight.addColorStop(0, 'rgba(18, 12, 22, 0.0)');
    aoRight.addColorStop(1, 'rgba(18, 12, 22, 0.36)');
    ctx.fillStyle = aoRight;
    ctx.fillRect(w - 56, 0, 56, h);

    const map = new THREE.CanvasTexture(c);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(2, 9);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = this.maxAniso;

    const bumpMap = new THREE.CanvasTexture(bc);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(2, 9);
    bumpMap.anisotropy = this.maxAniso;

    this.cache.set(key, map);
    this.cache.set(bKey, bumpMap);
    return { map, bumpMap };
  }

  getBillboardTexture(title: string, subtitle: string, accentHex = '#ffd561'): THREE.CanvasTexture {
    const key = `bb-hd-${title}-${subtitle}-${accentHex}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;

    const [c, ctx] = makeCanvas(1024, 384);
    const bg = ctx.createLinearGradient(0, 0, 1024, 384);
    bg.addColorStop(0, '#120b22');
    bg.addColorStop(0.5, '#24143a');
    bg.addColorStop(1, '#10091c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 384);

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 14;
    ctx.strokeRect(14, 14, 996, 356);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeRect(32, 32, 960, 320);

    const corners = [
      [32, 32],
      [992, 32],
      [32, 352],
      [992, 352],
    ];
    ctx.fillStyle = '#8cf2ff';
    for (const [cx, cy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 15);
      ctx.lineTo(cx + 15, cy);
      ctx.lineTo(cx, cy + 15);
      ctx.lineTo(cx - 15, cy);
      ctx.closePath();
      ctx.fill();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 74px "Outfit", "Segoe UI", Arial, sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#07040c';
    ctx.strokeText(title, 512, 152);
    ctx.fillStyle = accentHex;
    ctx.fillText(title, 512, 152);

    ctx.font = '800 37px "Outfit", "Segoe UI", Arial, sans-serif';
    ctx.lineWidth = 5;
    ctx.strokeText(subtitle, 512, 258);
    ctx.fillStyle = '#fff8df';
    ctx.fillText(subtitle, 512, 258);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    this.cache.set(key, tex);
    return tex;
  }

  getBarricadeStripeTexture(): THREE.CanvasTexture {
    const key = 'barricade-stripe-rw-v2';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(1024, 256);
    ctx.fillStyle = '#d91424';
    ctx.fillRect(0, 0, 1024, 256);

    ctx.fillStyle = '#ffffff';
    for (let x = -256; x < 1280; x += 144) {
      ctx.beginPath();
      ctx.moveTo(x, 256);
      ctx.lineTo(x + 72, 256);
      ctx.lineTo(x + 200, 0);
      ctx.lineTo(x + 128, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(138, 10, 22, 0.94)';
    ctx.fillRect(216, 48, 592, 160);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 10;
    ctx.strokeRect(216, 48, 592, 160);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 68px "Outfit", "Segoe UI", Arial, sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#400208';
    ctx.strokeText('TAX BARRICADE', 512, 130);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('TAX BARRICADE', 512, 130);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    this.cache.set(key, tex);
    return tex;
  }

  getSlideArchTexture(): THREE.CanvasTexture {
    const key = 'slide-arch-hd';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(1024, 384);
    const g = ctx.createLinearGradient(0, 0, 1024, 384);
    g.addColorStop(0, '#5a081a');
    g.addColorStop(0.5, '#a1112f');
    g.addColorStop(1, '#5a081a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 384);

    ctx.strokeStyle = '#ffd561';
    ctx.lineWidth = 20;
    ctx.strokeRect(18, 18, 988, 348);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#180207';

    ctx.font = '900 88px "Outfit", "Segoe UI", Arial, sans-serif';
    ctx.lineWidth = 10;
    ctx.strokeText('INCOME TAX CHECK', 512, 138);
    ctx.fillStyle = '#ffe58f';
    ctx.fillText('INCOME TAX CHECK', 512, 138);

    ctx.font = '900 66px "Outfit", "Segoe UI", Arial, sans-serif';
    ctx.lineWidth = 8;
    ctx.strokeText('▼ SLIDE UNDER ▼', 512, 268);
    ctx.fillStyle = '#8cf2ff';
    ctx.fillText('▼ SLIDE UNDER ▼', 512, 268);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    this.cache.set(key, tex);
    return tex;
  }

  getSplitGateTexture(): THREE.CanvasTexture {
    const key = 'split-gate-green-hd';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(1024, 224);

    // Rich dark emerald / highway-green gradient for crisp contrast on asphalt & tunnel walls
    const g = ctx.createLinearGradient(0, 0, 1024, 224);
    g.addColorStop(0, '#063b22');
    g.addColorStop(0.5, '#0e6b3d');
    g.addColorStop(1, '#063b22');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 224);

    // Subtle high-visibility diagonal side chevron bands
    ctx.fillStyle = 'rgba(255, 225, 115, 0.2)';
    for (const x of [42, 92, 876, 926]) {
      ctx.beginPath();
      ctx.moveTo(x, 224);
      ctx.lineTo(x + 28, 0);
      ctx.lineTo(x + 56, 0);
      ctx.lineTo(x + 28, 224);
      ctx.closePath();
      ctx.fill();
    }

    // Crisp gold frame with bright inner hairline so dark green pops in shadows
    ctx.strokeStyle = '#ffd561';
    ctx.lineWidth = 14;
    ctx.strokeRect(10, 10, 1004, 204);
    ctx.strokeStyle = 'rgba(235, 255, 244, 0.65)';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, 976, 176);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = '900 72px "Outfit", "Segoe UI", Arial, sans-serif';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#031f11';
    ctx.strokeText('▲  JUMP OR SLIDE  ▼', 512, 114);
    ctx.fillStyle = '#f4fff8';
    ctx.fillText('▲  JUMP OR SLIDE  ▼', 512, 114);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    this.cache.set(key, tex);
    return tex;
  }

  getBarricadeHighContrastTexture(): THREE.CanvasTexture {
    const key = 'barricade-hc-v1';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(1024, 256);
    ctx.fillStyle = '#0a0a0c';
    ctx.fillRect(0, 0, 1024, 256);
    ctx.fillStyle = '#ffdd00';
    for (let x = -64; x < 1120; x += 140) {
      ctx.beginPath();
      ctx.moveTo(x, 224);
      ctx.lineTo(x + 64, 32);
      ctx.lineTo(x + 128, 224);
      ctx.lineTo(x + 92, 224);
      ctx.lineTo(x + 64, 118);
      ctx.lineTo(x + 36, 224);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.92)';
    ctx.fillRect(190, 44, 644, 168);
    ctx.strokeStyle = '#ffdd00';
    ctx.lineWidth = 12;
    ctx.strokeRect(190, 44, 644, 168);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 84px "Outfit", "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#ffdd00';
    ctx.fillText('▲ JUMP ▲', 512, 130);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    this.cache.set(key, tex);
    return tex;
  }

  getSlideArchHighContrastTexture(): THREE.CanvasTexture {
    const key = 'slide-arch-hc-v1';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(1024, 384);
    ctx.fillStyle = '#061a33';
    ctx.fillRect(0, 0, 1024, 384);
    ctx.fillStyle = '#00e5ff';
    for (let x = -384; x < 1408; x += 140) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 60, 0);
      ctx.lineTo(x - 160, 384);
      ctx.lineTo(x - 220, 384);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(3, 12, 26, 0.94)';
    ctx.fillRect(88, 50, 848, 284);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 14;
    ctx.strokeRect(88, 50, 848, 284);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 108px "Outfit", "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#00e5ff';
    ctx.fillText('▼ SLIDE ▼', 512, 152);
    ctx.font = '900 58px "Outfit", "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('DUCK UNDER', 512, 266);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    this.cache.set(key, tex);
    return tex;
  }

  getSplitGateHighContrastTexture(): THREE.CanvasTexture {
    const key = 'split-gate-hc-v1';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(1024, 224);
    ctx.fillStyle = '#0b1024';
    ctx.fillRect(0, 0, 1024, 224);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 14;
    ctx.strokeRect(10, 10, 1004, 204);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 72px "Outfit", "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#ffdd00';
    ctx.fillText('▲ JUMP  |  ', 330, 114);
    ctx.fillStyle = '#00e5ff';
    ctx.fillText('SLIDE ▼', 712, 114);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    this.cache.set(key, tex);
    return tex;
  }

  getRampChevronTexture(): THREE.CanvasTexture {
    const key = 'ramp-chevron';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(256, 512);
    ctx.fillStyle = '#151020';
    ctx.fillRect(0, 0, 256, 512);

    ctx.strokeStyle = '#ffd561';
    ctx.lineWidth = 16;
    for (let y = 440; y >= 40; y -= 96) {
      ctx.beginPath();
      ctx.moveTo(42, y + 36);
      ctx.lineTo(128, y);
      ctx.lineTo(214, y + 36);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffd561';
    ctx.fillRect(0, 0, 16, 512);
    ctx.fillRect(240, 0, 16, 512);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  getAuditFolderTexture(): THREE.CanvasTexture {
    const key = 'audit-folder';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(256, 320);
    ctx.fillStyle = '#991124';
    ctx.fillRect(0, 0, 256, 320);
    ctx.strokeStyle = '#ffd65c';
    ctx.lineWidth = 10;
    ctx.strokeRect(12, 12, 232, 296);

    ctx.fillStyle = '#ffe999';
    ctx.textAlign = 'center';
    ctx.font = '900 46px "Outfit", sans-serif';
    ctx.fillText('AUDIT', 128, 120);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 24px "Outfit", sans-serif';
    ctx.fillText('SHERU FILE #01', 128, 172);
    ctx.fillStyle = '#ffd65c';
    ctx.fillText('DUE: INFINITE ₹', 128, 224);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  getCoinFaceTexture(): THREE.CanvasTexture {
    const key = 'coin-face-v2';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(256, 256);
    const g = ctx.createRadialGradient(96, 92, 12, 128, 128, 128);
    g.addColorStop(0, '#fffce0');
    g.addColorStop(0.35, '#ffe174');
    g.addColorStop(0.75, '#f2b728');
    g.addColorStop(1, '#b67408');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    // Bright beveled inner ring + specular glint stripe
    ctx.strokeStyle = '#fff9d1';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(128, 128, 104, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#9c5a00';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(128, 128, 92, 0, Math.PI * 2);
    ctx.stroke();

    // Embossed ₹ glyph
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 132px "Outfit", sans-serif';
    ctx.fillStyle = '#854900';
    ctx.fillText('₹', 130, 138);
    ctx.fillStyle = '#fff5bd';
    ctx.fillText('₹', 126, 132);

    // Subtle diagonal glitter sheen
    const sheen = ctx.createLinearGradient(0, 0, 256, 256);
    sheen.addColorStop(0.38, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, 'rgba(255,255,245,0.48)');
    sheen.addColorStop(0.62, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, 256, 256);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.cache.set(key, tex);
    return tex;
  }

  getCoinBumpTexture(): THREE.CanvasTexture {
    const key = 'coin-bump';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = '#707070';
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = '#e5e5e5';
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.arc(128, 128, 102, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#f2f2f2';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 132px "Outfit", sans-serif';
    ctx.fillText('₹', 128, 134);

    const tex = new THREE.CanvasTexture(c);
    this.cache.set(key, tex);
    return tex;
  }

  getBusWindowBayTexture(warmGlow = '#ffe29c', frameCol = '#141722'): THREE.CanvasTexture {
    const key = `bus-win-bay-${warmGlow}-${frameCol}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(1024, 192);
    ctx.fillStyle = frameCol;
    ctx.fillRect(0, 0, 1024, 192);

    const bays = 6;
    const padX = 14;
    const bayW = (1024 - padX * (bays + 1)) / bays;
    for (let i = 0; i < bays; i++) {
      const x = padX + i * (bayW + padX);
      const grad = ctx.createLinearGradient(x, 14, x, 178);
      grad.addColorStop(0, '#102442');
      grad.addColorStop(0.55, '#091529');
      grad.addColorStop(1, i % 2 === 0 ? warmGlow : '#182b47');
      ctx.fillStyle = grad;
      ctx.fillRect(x, 14, bayW, 164);

      // Glass sky reflection diagonal streak
      ctx.fillStyle = 'rgba(180, 238, 255, 0.20)';
      ctx.beginPath();
      ctx.moveTo(x + 12, 14);
      ctx.lineTo(x + 48, 14);
      ctx.lineTo(x + 22, 178);
      ctx.lineTo(x, 178);
      ctx.closePath();
      ctx.fill();

      // Passenger headrest silhouette
      ctx.fillStyle = 'rgba(8, 10, 18, 0.55)';
      ctx.fillRect(x + bayW * 0.25, 118, bayW * 0.5, 60);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.cache.set(key, tex);
    return tex;
  }

  getBusGrilleTexture(accentHex = '#ffd65c'): THREE.CanvasTexture {
    const key = `bus-grille-${accentHex}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(256, 128);
    ctx.fillStyle = '#0c0c12';
    ctx.fillRect(0, 0, 256, 128);

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 248, 120);

    for (let y = 18; y <= 110; y += 16) {
      ctx.fillStyle = '#8b93a8';
      ctx.fillRect(16, y, 224, 6);
    }
    ctx.fillStyle = accentHex;
    ctx.fillRect(108, 48, 40, 32);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  getBusPanelBumpTexture(): THREE.CanvasTexture {
    const key = 'bus-panel-bump';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(512, 256);
    ctx.fillStyle = '#888888';
    ctx.fillRect(0, 0, 512, 256);

    ctx.strokeStyle = '#3c3c3c';
    ctx.lineWidth = 3;
    for (let x = 0; x <= 512; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, 128);
    ctx.lineTo(512, 128);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    this.cache.set(key, tex);
    return tex;
  }

  getHeadlightPoolTexture(tintHex = '#fff5cf'): THREE.CanvasTexture {
    const key = `headlight-pool-${tintHex}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(256, 256);
    const g = ctx.createRadialGradient(128, 220, 10, 128, 140, 126);
    g.addColorStop(0, tintHex);
    g.addColorStop(0.45, 'rgba(255, 240, 195, 0.36)');
    g.addColorStop(1, 'rgba(255, 240, 195, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  getGlintStarTexture(): THREE.CanvasTexture {
    const key = 'glint-star';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(128, 128);
    ctx.clearRect(0, 0, 128, 128);

    const glow = ctx.createRadialGradient(64, 64, 2, 64, 64, 58);
    glow.addColorStop(0, 'rgba(255, 255, 240, 1)');
    glow.addColorStop(0.28, 'rgba(255, 224, 110, 0.75)');
    glow.addColorStop(1, 'rgba(255, 200, 60, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);

    // Crisp 4-point diamond star rays
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(64, 4);
    ctx.lineTo(72, 56);
    ctx.lineTo(124, 64);
    ctx.lineTo(72, 72);
    ctx.lineTo(64, 124);
    ctx.lineTo(56, 72);
    ctx.lineTo(4, 64);
    ctx.lineTo(56, 56);
    ctx.closePath();
    ctx.fill();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  /** Soft feathery alpha smoke puff for sneaker footsteps, landings, and slides */
  getSoftSmokePuffTexture(): THREE.CanvasTexture {
    const key = 'vfx-soft-smoke-puff';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(128, 128);
    ctx.clearRect(0, 0, 128, 128);

    const lobes: Array<[number, number, number]> = [
      [64, 64, 42],
      [48, 60, 28],
      [80, 62, 26],
      [60, 48, 26],
      [68, 76, 24],
    ];
    for (const [lx, ly, lr] of lobes) {
      const grad = ctx.createRadialGradient(lx, ly, 2, lx, ly, lr);
      grad.addColorStop(0, 'rgba(248, 244, 236, 0.56)');
      grad.addColorStop(0.5, 'rgba(220, 224, 234, 0.24)');
      grad.addColorStop(1, 'rgba(200, 208, 224, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  /** Crisp radial halo ring for ground landings, shield saves, near-misses, and powerup grabs */
  getShockwaveRingTexture(): THREE.CanvasTexture {
    const key = 'vfx-shockwave-ring';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(128, 128);
    ctx.clearRect(0, 0, 128, 128);

    const g = ctx.createRadialGradient(64, 64, 28, 64, 64, 62);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.0)');
    g.addColorStop(0.52, 'rgba(255, 255, 255, 0.12)');
    g.addColorStop(0.76, 'rgba(255, 255, 255, 0.96)');
    g.addColorStop(0.90, 'rgba(255, 255, 255, 0.40)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  /** Feathered linear speed-streak ribbon fading smoothly at both ends */
  getStreakGlowTexture(): THREE.CanvasTexture {
    const key = 'vfx-streak-glow';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(64, 256);
    ctx.clearRect(0, 0, 64, 256);

    const vGrad = ctx.createLinearGradient(0, 0, 0, 256);
    vGrad.addColorStop(0, 'rgba(220, 248, 255, 0.0)');
    vGrad.addColorStop(0.28, 'rgba(220, 248, 255, 0.65)');
    vGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
    vGrad.addColorStop(0.72, 'rgba(220, 248, 255, 0.65)');
    vGrad.addColorStop(1, 'rgba(220, 248, 255, 0.0)');
    ctx.fillStyle = vGrad;
    ctx.fillRect(22, 0, 20, 256);

    const hMask = ctx.createLinearGradient(0, 0, 64, 0);
    hMask.addColorStop(0, 'rgba(0,0,0,1)');
    hMask.addColorStop(0.5, 'rgba(0,0,0,0)');
    hMask.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = hMask;
    ctx.fillRect(0, 0, 64, 256);
    ctx.globalCompositeOperation = 'source-over';

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  getShadowBlobTexture(): THREE.CanvasTexture {
    const key = 'shadow-blob';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(128, 128);
    const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    g.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    g.addColorStop(0.55, 'rgba(0, 0, 0, 0.36)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(c);
    this.cache.set(key, tex);
    return tex;
  }

  getBusFrontMarqueeTexture(label: string, accentHex = '#ffd65c'): THREE.CanvasTexture {
    const key = `bus-marquee-${label}-${accentHex}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(512, 128);
    ctx.fillStyle = '#09060d';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 112);
    ctx.fillStyle = accentHex;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 44px "Outfit", sans-serif';
    ctx.fillText(label, 256, 66);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  getLuxuryTowerWindowTexture(tintHex = '#ffd666'): THREE.CanvasTexture {
    const key = `tower-win-hd-${tintHex}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(512, 1024);
    ctx.fillStyle = '#20283a';
    ctx.fillRect(0, 0, 512, 1024);

    const cols = 6;
    const rows = 14;
    const cw = 512 / cols;
    const rh = 1024 / rows;
    for (let r = 0; r < rows; r++) {
      // Floor slab ledge trim
      ctx.fillStyle = '#2d374c';
      ctx.fillRect(0, r * rh, 512, 12);

      for (let col = 0; col < cols; col++) {
        const x = col * cw + 10;
        const y = r * rh + 16;
        const ww = cw - 20;
        const wh = rh - 24;

        ctx.fillStyle = '#333f56';
        ctx.fillRect(x - 2, y - 2, ww + 4, wh + 4);

        // Calmer lit ratio (~48%) so side buildings frame the road instead of screaming louder than coins
        const hash = (r * 7 + col * 13) % 7;
        if (hash < 3) {
          const wg = ctx.createLinearGradient(x, y, x + ww, y + wh);
          const warm = hash !== 1;
          wg.addColorStop(0, warm ? '#e8cf98' : '#7ebbd6');
          wg.addColorStop(0.55, warm ? tintHex : '#335d82');
          wg.addColorStop(1, '#1b263d');
          ctx.fillStyle = wg;
        } else {
          ctx.fillStyle = '#182133';
        }
        ctx.fillRect(x, y, ww, wh);

        // Subtle glass sheen diagonal
        ctx.fillStyle = 'rgba(255, 255, 255, 0.11)';
        ctx.beginPath();
        ctx.moveTo(x + 4, y);
        ctx.lineTo(x + ww * 0.36, y);
        ctx.lineTo(x + ww * 0.12, y + wh);
        ctx.lineTo(x, y + wh);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Ground-floor contact ambient occlusion gradient baked at bottom of facade
    const baseAo = ctx.createLinearGradient(0, 740, 0, 1024);
    baseAo.addColorStop(0, 'rgba(10, 12, 22, 0.0)');
    baseAo.addColorStop(1, 'rgba(10, 12, 22, 0.58)');
    ctx.fillStyle = baseAo;
    ctx.fillRect(0, 740, 512, 284);

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    this.cache.set(key, tex);
    return tex;
  }

  getAwningTexture(stripeHex = '#c8343c'): THREE.CanvasTexture {
    const key = `awning-${stripeHex}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(512, 128);
    ctx.fillStyle = '#f8f2e8';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = stripeHex;
    for (let x = 0; x < 512; x += 64) {
      ctx.fillRect(x, 0, 32, 128);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    this.cache.set(key, tex);
    return tex;
  }

  getSkylineWindowTexture(): THREE.CanvasTexture {
    const key = 'skyline-windows';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = makeCanvas(256, 512);
    ctx.fillStyle = '#1a162b';
    ctx.fillRect(0, 0, 256, 512);
    const cols = 8;
    const rows = 24;
    const cw = 256 / cols;
    const rh = 512 / rows;
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const hash = (r * 17 + col * 31) % 9;
        if (hash < 3) {
          ctx.fillStyle = hash === 0 ? 'rgba(246, 208, 128, 0.72)' : hash === 1 ? 'rgba(138, 212, 240, 0.65)' : 'rgba(235, 174, 118, 0.62)';
          ctx.fillRect(col * cw + 6, r * rh + 5, cw - 12, rh - 10);
        }
      }
    }
    const skyBaseAo = ctx.createLinearGradient(0, 320, 0, 512);
    skyBaseAo.addColorStop(0, 'rgba(20, 16, 36, 0.0)');
    skyBaseAo.addColorStop(1, 'rgba(20, 16, 36, 0.65)');
    ctx.fillStyle = skyBaseAo;
    ctx.fillRect(0, 320, 256, 192);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  getWordLetterTexture(letter: string): THREE.CanvasTexture {
    const clean = letter.toUpperCase().slice(0, 1) || 'S';
    const key = `word-letter-${clean}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;

    const [c, ctx] = makeCanvas(256, 256);
    const grad = ctx.createRadialGradient(128, 128, 16, 128, 128, 120);
    grad.addColorStop(0, '#fff7cc');
    grad.addColorStop(0.55, '#ffd14c');
    grad.addColorStop(1, '#9f6100');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Royal diamond inlay frame
    ctx.strokeStyle = '#8cf2ff';
    ctx.lineWidth = 14;
    ctx.strokeRect(18, 18, 220, 220);

    ctx.strokeStyle = '#3b2100';
    ctx.lineWidth = 6;
    ctx.strokeRect(30, 30, 196, 196);

    ctx.font = '900 148px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#3a1f00';
    ctx.strokeText(clean, 128, 134);
    ctx.fillStyle = '#fffef0';
    ctx.fillText(clean, 128, 134);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    this.cache.set(key, tex);
    return tex;
  }

  dispose(): void {
    for (const t of this.cache.values()) t.dispose();
    this.cache.clear();
    this.ghopCardTex?.dispose();
  }
}
