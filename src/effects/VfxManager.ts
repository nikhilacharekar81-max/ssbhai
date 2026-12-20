import * as THREE from 'three';
import { DIZZY_STARS_HEIGHT_Y } from '../entities/characterMetrics';
import { LuxuryTextures } from '../world/LuxuryTextures';

export type BurstKind = 'dust' | 'gold' | 'diamond' | 'glitter' | 'leaf' | 'paper';

interface SpriteParticle {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  scaleStart: number;
  scaleEnd: number;
  gravity: number;
  baseOpacity: number;
}

interface PulseRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxRadius: number;
}

interface SpeedStreak {
  mesh: THREE.Mesh;
  speed: number;
  baseX: number;
  baseY: number;
}

interface RibbonSegment {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  startScaleX: number;
}

/**
 * Pooled zero-allocation studio VFX manager:
 * - Soft additive billboard starbursts & coin pickup pops
 * - Expanding feathered alpha smoke puffs for sneakers, landings & slides
 * - Radial shockwave rings on impacts, powerup grabs & shield saves
 * - Feathered peripheral speed ribbons at high velocity
 */
export class VfxManager {
  private particles: SpriteParticle[] = [];
  private freeParticles: SpriteParticle[] = [];
  private rings: PulseRing[] = [];
  private freeRings: PulseRing[] = [];
  private streaks: SpeedStreak[] = [];
  private ribbonPool: RibbonSegment[] = [];
  private freeRibbons: RibbonSegment[] = [];
  private ribbonSpawnAccum = 0;
  private starRing: THREE.Group;
  private magnetHalo: THREE.Mesh;
  private streakMat: THREE.MeshBasicMaterial;
  private starTex: THREE.CanvasTexture;
  private smokeTex: THREE.CanvasTexture;
  private ringTex: THREE.CanvasTexture;
  private particleScale = 1.0;

  private readonly colorGold = new THREE.Color('#ffd85a');
  private readonly colorGlitter = new THREE.Color('#fff9d6');
  private readonly colorDiamond = new THREE.Color('#80f4ff');
  private readonly colorDust = new THREE.Color('#dcd8cf');
  private readonly colorLeaf = new THREE.Color('#42c96b');
  private readonly colorLeafAlt = new THREE.Color('#a8e05a');
  private readonly colorPaper = new THREE.Color('#fff4db');
  private readonly colorPaperAlt = new THREE.Color('#f7d07a');

  constructor(scene: THREE.Scene, tex: LuxuryTextures) {
    this.starTex = tex.getGlintStarTexture();
    this.smokeTex = tex.getSoftSmokePuffTexture();
    this.ringTex = tex.getShockwaveRingTexture();

    // Pre-allocate 112 camera-facing billboard sprite particles with per-particle alpha fade
    for (let i = 0; i < 112; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.starTex,
        color: this.colorGold,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.frustumCulled = false;
      scene.add(sprite);
      const p: SpriteParticle = {
        sprite,
        mat,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.45,
        scaleStart: 0.4,
        scaleEnd: 0.05,
        gravity: 6.0,
        baseOpacity: 1.0,
      };
      this.particles.push(p);
      this.freeParticles.push(p);
    }

    // Pre-allocate 12 radial shockwave rings (ground landings, coin pops, shield saves, powerup grabs)
    const ringGeo = new THREE.PlaneGeometry(2.0, 2.0);
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.ringTex,
        color: '#ffd85a',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      const r: PulseRing = { mesh, mat, life: 0, maxLife: 0.35, maxRadius: 1.6 };
      this.rings.push(r);
      this.freeRings.push(r);
    }

    // Pooled feathered peripheral speed-streak ribbons
    this.streakMat = new THREE.MeshBasicMaterial({
      map: tex.getStreakGlowTexture(),
      color: '#d8fbff',
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const streakGeo = new THREE.PlaneGeometry(0.16, 4.4);
    streakGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const baseX = side * (2.6 + (i % 4) * 1.15);
      const baseY = 0.75 + ((i * 0.73) % 3.5);
      const m = new THREE.Mesh(streakGeo, this.streakMat);
      m.position.set(baseX, baseY, -8 - i * 2.2);
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.streaks.push({
        mesh: m,
        speed: 40 + (i % 5) * 6,
        baseX,
        baseY,
      });
    }

    // Lightweight pooled neon ribbon trail segments (feet, twin jetpack exhaust, hoverboard edge)
    const ribbonGeo = new THREE.PlaneGeometry(0.14, 0.92);
    ribbonGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 42; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: tex.getStreakGlowTexture(),
        color: '#ffd85a',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ribbonGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      const seg: RibbonSegment = { mesh, mat, life: 0, maxLife: 0.24, startScaleX: 1.0 };
      this.ribbonPool.push(seg);
      this.freeRibbons.push(seg);
    }

    // Orbiting soft glowing Dizzy Stars
    this.starRing = new THREE.Group();
    this.starRing.visible = false;
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const sMat = new THREE.SpriteMaterial({
        map: this.starTex,
        color: i % 2 === 0 ? '#ffd85a' : '#80f4ff',
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const star = new THREE.Sprite(sMat);
      star.scale.setScalar(0.38);
      star.position.set(Math.cos(ang) * 0.44, 0, Math.sin(ang) * 0.44);
      this.starRing.add(star);
    }
    scene.add(this.starRing);

    // Soft additive Magnet energy halo under Sheru
    const magnetGeo = new THREE.PlaneGeometry(2.1, 2.1);
    magnetGeo.rotateX(-Math.PI / 2);
    this.magnetHalo = new THREE.Mesh(
      magnetGeo,
      new THREE.MeshBasicMaterial({
        map: this.ringTex,
        color: '#6df4ff',
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.magnetHalo.visible = false;
    scene.add(this.magnetHalo);
  }

  setParticleScale(scale: number): void {
    this.particleScale = Math.max(0.25, Math.min(1.0, scale));
  }

  triggerPulseRing(
    x: number,
    y: number,
    z: number,
    colorHex: string,
    maxRadius = 1.65,
    durationSec = 0.34,
    horizontal = true,
  ): void {
    const ring = this.freeRings.pop();
    if (!ring) return;
    ring.mesh.position.set(x, y, z);
    ring.mesh.rotation.set(horizontal ? -Math.PI / 2 : 0, 0, 0);
    ring.mesh.scale.setScalar(0.22);
    ring.mat.color.set(colorHex);
    ring.mat.opacity = 0.88;
    ring.maxLife = Math.max(0.12, durationSec);
    ring.life = ring.maxLife;
    ring.maxRadius = maxRadius;
    ring.mesh.visible = true;
  }

  /** Instant crisp starburst + expanding ring right at a collected coin's world location */
  emitCoinPop(x: number, y: number, z: number, isBonus = false): void {
    if (isBonus) {
      this.triggerPulseRing(x, y, z, '#8cf2ff', 0.72, 0.18, false);
    }
    const pop = this.freeParticles.pop();
    if (pop) {
      pop.mat.map = this.starTex;
      pop.mat.blending = THREE.AdditiveBlending;
      pop.mat.color.copy(isBonus ? this.colorDiamond : this.colorGlitter);
      pop.mat.opacity = 0.65;
      pop.mat.rotation = Math.random() * Math.PI;
      pop.sprite.position.set(x, y, z);
      pop.vel.set(0, 0.28, 0);
      pop.maxLife = 0.14;
      pop.life = pop.maxLife;
      pop.scaleStart = isBonus ? 0.72 : 0.48;
      pop.scaleEnd = isBonus ? 1.05 : 0.72;
      pop.gravity = 0;
      pop.baseOpacity = 0.65;
      pop.sprite.scale.setScalar(pop.scaleStart);
      pop.sprite.visible = true;
    }
    this.emitBurst(x, y, z, isBonus ? 'diamond' : 'glitter', isBonus ? 2 : 1);
  }

  emitBurst(x: number, y: number, z: number, kind: BurstKind, count = 6): void {
    const scaledCount = Math.max(1, Math.round(count * this.particleScale));
    for (let i = 0; i < scaledCount; i++) {
      const p = this.freeParticles.pop();
      if (!p) break;
      const isDust = kind === 'dust';
      const isDebris = kind === 'leaf' || kind === 'paper';
      p.mat.map = isDust || isDebris ? this.smokeTex : this.starTex;
      p.mat.blending = isDust || isDebris ? THREE.NormalBlending : THREE.AdditiveBlending;
      p.mat.color.copy(
        isDust
          ? this.colorDust
          : kind === 'leaf'
            ? i % 2 === 0
              ? this.colorLeaf
              : this.colorLeafAlt
            : kind === 'paper'
              ? i % 2 === 0
                ? this.colorPaper
                : this.colorPaperAlt
              : kind === 'glitter'
                ? i % 2 === 0
                  ? this.colorGlitter
                  : this.colorGold
                : kind === 'gold'
                  ? this.colorGold
                  : this.colorDiamond,
      );
      p.mat.rotation = Math.random() * Math.PI * 2;
      p.sprite.position.set(
        x + (Math.random() - 0.5) * (isDust ? 0.34 : isDebris ? 0.58 : 0.42),
        y + Math.random() * (isDust ? 0.16 : isDebris ? 0.36 : 0.28),
        z + (Math.random() - 0.5) * 0.28,
      );
      const ang = Math.random() * Math.PI * 2;
      const spd = isDust
        ? 0.65 + Math.random() * 0.8
        : isDebris
          ? 2.2 + Math.random() * 2.6
          : 2.1 + Math.random() * 2.9;
      p.vel.set(
        Math.cos(ang) * spd,
        isDust
          ? 0.65 + Math.random() * 0.65
          : isDebris
            ? 2.4 + Math.random() * 2.4
            : 1.5 + Math.random() * 2.6,
        Math.sin(ang) * spd + (isDust ? 0.9 : isDebris ? 1.6 : 0),
      );
      p.maxLife = isDust ? 0.19 : isDebris ? 0.56 : kind === 'glitter' ? 0.26 : 0.34;
      p.life = p.maxLife;
      p.scaleStart = isDust ? 0.15 : isDebris ? 0.22 + Math.random() * 0.14 : 0.22 + Math.random() * 0.12;
      p.scaleEnd = isDust ? 0.26 : isDebris ? 0.12 : 0.03;
      p.gravity = isDust ? 0.55 : isDebris ? 4.4 : 6.2;
      p.baseOpacity = isDust ? 0.14 : isDebris ? 0.85 : 0.58;
      p.mat.opacity = p.baseOpacity;
      p.sprite.scale.setScalar(p.scaleStart);
      p.sprite.visible = true;
    }
  }

  private spawnRibbon(x: number, y: number, z: number, color: string, widthScale = 1.0, maxLife = 0.18): void {
    const seg = this.freeRibbons.pop();
    if (!seg) return;
    seg.mat.color.set(color);
    seg.mat.opacity = 0.28;
    seg.life = maxLife;
    seg.maxLife = maxLife;
    seg.startScaleX = widthScale;
    seg.mesh.position.set(x, y, z);
    seg.mesh.scale.set(widthScale, 1, 1);
    seg.mesh.visible = true;
  }

  update(
    dt: number,
    playerX: number,
    playerY: number,
    isStumbling: boolean,
    magnetActive: boolean,
    speedNorm = 0,
    reduceMotion = false,
    trails?: { jetpack: boolean; hoverboard: boolean; sneakers: boolean; runSpeed: number },
  ): void {
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        this.freeParticles.push(p);
        continue;
      }
      const u = 1 - p.life / p.maxLife;
      p.vel.y -= p.gravity * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.mat.rotation += dt * (p.gravity === 0 ? 1.5 : 4.2);
      const scale = p.scaleStart + (p.scaleEnd - p.scaleStart) * u;
      p.sprite.scale.setScalar(scale);
      p.mat.opacity = p.baseOpacity * (1 - u * u);
    }

    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.mesh.visible = false;
        this.freeRings.push(r);
        continue;
      }
      const u = 1 - r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - u, 3);
      r.mesh.scale.setScalar(0.22 + (r.maxRadius - 0.22) * eased);
      r.mat.opacity = 0.85 * (1 - u);
    }

    const allowRibbons = !reduceMotion && this.particleScale > 0.65;
    const trailSpeed = Math.max(14, trails?.runSpeed ?? 18);
    if (allowRibbons && trails) {
      this.ribbonSpawnAccum += dt;
      if (this.ribbonSpawnAccum >= 0.085) {
        this.ribbonSpawnAccum = 0;
        if (trails.jetpack) {
          this.spawnRibbon(playerX - 0.16, playerY + 0.56, 0.32, '#8cf2ff', 0.65, 0.18);
          this.spawnRibbon(playerX + 0.16, playerY + 0.56, 0.32, '#ffd85a', 0.65, 0.18);
        } else if (trails.hoverboard) {
          this.spawnRibbon(playerX - 0.28, playerY + 0.09, 0.62, '#8cf2ff', 0.42, 0.18);
          this.spawnRibbon(playerX + 0.28, playerY + 0.09, 0.62, '#ff70c8', 0.42, 0.18);
        } else if (trails.sneakers) {
          this.spawnRibbon(playerX - 0.14, playerY + 0.06, 0.22, '#ffd85a', 0.30, 0.12);
          this.spawnRibbon(playerX + 0.14, playerY + 0.06, 0.22, '#ffd85a', 0.30, 0.12);
        }
      }
    }

    for (const seg of this.ribbonPool) {
      if (seg.life <= 0) continue;
      if (!allowRibbons) {
        seg.life = 0;
        seg.mesh.visible = false;
        this.freeRibbons.push(seg);
        continue;
      }
      seg.life -= dt;
      if (seg.life <= 0) {
        seg.mesh.visible = false;
        this.freeRibbons.push(seg);
        continue;
      }
      const u = 1 - seg.life / seg.maxLife;
      seg.mesh.position.z += trailSpeed * 0.72 * dt;
      seg.mesh.scale.set(seg.startScaleX * (1 - u * 0.7), 1, 1 + u * 0.95);
      seg.mat.opacity = 0.28 * (1 - u);
    }

    const showStreaks = !reduceMotion && speedNorm > 0.52;
    if (showStreaks) {
      this.streakMat.opacity = Math.min(0.22, (speedNorm - 0.52) * 0.45);
      for (const s of this.streaks) {
        s.mesh.visible = true;
        s.mesh.position.z += s.speed * (0.75 + speedNorm * 0.65) * dt;
        if (s.mesh.position.z > 8) {
          s.mesh.position.z = -34 - Math.random() * 14;
          s.mesh.position.x = playerX + s.baseX;
          s.mesh.position.y = playerY + s.baseY;
        }
      }
    } else {
      for (const s of this.streaks) {
        s.mesh.visible = false;
      }
    }

    if (isStumbling) {
      this.starRing.visible = true;
      this.starRing.position.set(playerX, playerY + DIZZY_STARS_HEIGHT_Y, 0);
      this.starRing.rotation.y += dt * 7.5;
    } else {
      this.starRing.visible = false;
    }

    if (magnetActive) {
      this.magnetHalo.visible = true;
      this.magnetHalo.position.set(playerX, playerY + 0.14, 0);
      const pulse = 0.92 + Math.sin(performance.now() * 0.011) * 0.16;
      this.magnetHalo.scale.setScalar(pulse);
      this.magnetHalo.rotation.z += dt * 2.2;
    } else {
      this.magnetHalo.visible = false;
    }
  }

  dispose(): void {
    const seenGeos = new Set<THREE.BufferGeometry>();
    const seenMats = new Set<THREE.Material>();
    const disposeObj = (obj: THREE.Object3D) => {
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          if (child.geometry && !seenGeos.has(child.geometry)) {
            seenGeos.add(child.geometry);
            child.geometry.dispose();
          }
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const m of mats) {
            if (m && !seenMats.has(m)) {
              seenMats.add(m);
              m.dispose();
            }
          }
        } else if (child instanceof THREE.Sprite) {
          if (child.material && !seenMats.has(child.material)) {
            seenMats.add(child.material);
            child.material.dispose();
          }
        }
      });
      obj.parent?.remove(obj);
    };
    for (const p of this.particles) disposeObj(p.sprite);
    for (const r of this.rings) disposeObj(r.mesh);
    for (const s of this.streaks) disposeObj(s.mesh);
    for (const seg of this.ribbonPool) disposeObj(seg.mesh);
    disposeObj(this.starRing);
    disposeObj(this.magnetHalo);
    if (!seenMats.has(this.streakMat)) this.streakMat.dispose();
    this.particles.length = 0;
    this.freeParticles.length = 0;
    this.rings.length = 0;
    this.freeRings.length = 0;
    this.streaks.length = 0;
    this.ribbonPool.length = 0;
    this.freeRibbons.length = 0;
  }
}
