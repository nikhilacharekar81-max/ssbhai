import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyWorldBend, worldBendUniforms } from '../game/WorldShader';
import { LuxuryTextures } from './LuxuryTextures';
import { DistrictKind, ObstacleKind, PowerupKind } from '../game/ChunkCatalog';
import {
  RoadTilePortalRole,
  TUNNEL_DISPLAY_META,
  isSeaLinkBridgeTile,
  isTunnelDistrict,
} from '../game/districtPacing';
import {
  COIN_BODY_RADIUS_M,
  COIN_BODY_THICKNESS_M,
  COIN_GLINT_OFFSET_X,
  COIN_GLINT_OFFSET_Y,
  COIN_GLINT_OFFSET_Z,
  COIN_GLINT_SIZE_M,
  COIN_RIM_TUBE_M,
} from '../game/coinLayout';
import {
  BUS_ROOF_HEIGHT_M,
  BUS_VISUAL_LENGTH_M,
  RAMP_HEIGHT_M,
  RAMP_LENGTH_M,
} from '../game/runnerPhysics';
import {
  TRAIN_CAR_LENGTH_M,
  TRAIN_COUPLER_GAP_M,
  getTrainLengthM,
} from '../game/oncomingMotion';

export type BusVariant = 'adlmet' | 'maroon' | 'ptv' | 'brisbane' | 'blue' | 'translink';

export interface LoadedWorldAssets {
  buses: Record<BusVariant, THREE.Group>;
  trafficLight: THREE.Group;
  trees: THREE.Group[];
}

export interface BuiltMaterials {
  gold: THREE.MeshStandardMaterial;
  goldEmissive: THREE.MeshStandardMaterial;
  diamond: THREE.MeshPhysicalMaterial;
  obsidian: THREE.MeshStandardMaterial;
  crimsonBus: THREE.MeshPhysicalMaterial;
  sapphireGlass: THREE.MeshPhysicalMaterial;
  whitePearl: THREE.MeshPhysicalMaterial;
  tireRubber: THREE.MeshStandardMaterial;
  chromeTrim: THREE.MeshStandardMaterial;
  headlightLens: THREE.MeshBasicMaterial;
  headlightBeam: THREE.MeshBasicMaterial;
  headlightPool: THREE.MeshBasicMaterial;
  taillightGlow: THREE.MeshBasicMaterial;
  blinkerAmber: THREE.MeshBasicMaterial;
  busDoubleSideWin: THREE.MeshStandardMaterial;
  busJetSideWin: THREE.MeshStandardMaterial;
  busGrille: THREE.MeshStandardMaterial;
  roadMat: THREE.MeshStandardMaterial;
  trackMat: THREE.MeshStandardMaterial;
  walkMat: THREE.MeshStandardMaterial;
  curbMat: THREE.MeshStandardMaterial;
  vaultCoachMat: THREE.MeshPhysicalMaterial;
  barricadeMat: THREE.MeshStandardMaterial;
  archMat: THREE.MeshStandardMaterial;
  splitGateMat: THREE.MeshStandardMaterial;
  rampMat: THREE.MeshStandardMaterial;
  coinMat: THREE.MeshStandardMaterial;
  coinRimMat: THREE.MeshStandardMaterial;
  coinGlintMat: THREE.MeshBasicMaterial;
  ghopCardMat: THREE.MeshStandardMaterial;
}

export class LuxuryWorldBuilder {
  readonly mats: BuiltMaterials;
  readonly tex: LuxuryTextures;
  private assets: LoadedWorldAssets | null = null;
  private busCycleIdx = 0;
  private coinGlintEnabled = true;

  // Cached dynamic materials & shared geometries (zero mid-run shader compilation or geo alloc)
  private cachedMats = new Map<string, THREE.MeshStandardMaterial>();
  private cachedShaderMats = new Map<string, THREE.ShaderMaterial>();
  private cachedGeos = new Map<string, THREE.BufferGeometry>();
  private readonly portalTimeUniform = { value: 0 };

  private roadGeo: THREE.PlaneGeometry;
  private walkGeo: THREE.PlaneGeometry;
  private railGeo: THREE.BoxGeometry;
  private postGeo: THREE.BoxGeometry;
  private coinMergedGeo: THREE.BufferGeometry;
  private coinGlintGeo: THREE.PlaneGeometry;
  private cardGeo: THREE.BoxGeometry;

  // Cached vehicle & wheel geometries (created once, zero runtime allocation)
  private doubleBusBodyGeo: THREE.ExtrudeGeometry;
  private jetShuttleBodyGeo: THREE.ExtrudeGeometry;
  private vaultCoachBodyGeo: THREE.ExtrudeGeometry;
  private tireGeo: THREE.CylinderGeometry;
  private hubGeo: THREE.CylinderGeometry;
  private beamConeGeo: THREE.ConeGeometry;
  private lightPoolGeo: THREE.PlaneGeometry;

  constructor(tex: LuxuryTextures) {
    this.tex = tex;
    const roadTex = tex.getMarbleRoadTextures();
    const trackTex = tex.getRailwayTrackTextures();
    const walkTex = tex.getTerracottaSidewalkTextures();
    const panelBump = tex.getBusPanelBumpTexture();

    this.mats = {
      gold: applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#f2c146',
          metalness: 0.86,
          roughness: 0.18,
          envMapIntensity: 1.25,
        }),
      ),
      goldEmissive: applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#ffe078',
          emissive: '#e09a12',
          emissiveIntensity: 0.55,
          metalness: 0.65,
          roughness: 0.24,
        }),
      ),
      diamond: applyWorldBend(
        new THREE.MeshPhysicalMaterial({
          color: '#b8f4ff',
          emissive: '#2bc0eb',
          emissiveIntensity: 0.65,
          metalness: 0.15,
          roughness: 0.08,
          clearcoat: 1.0,
        }),
      ),
      obsidian: applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#141020',
          bumpMap: panelBump,
          bumpScale: 0.015,
          metalness: 0.35,
          roughness: 0.38,
          envMapIntensity: 0.85,
        }),
        1.8,
        0.38,
      ),
      crimsonBus: applyWorldBend(
        new THREE.MeshPhysicalMaterial({
          color: '#c4122e',
          bumpMap: panelBump,
          bumpScale: 0.018,
          metalness: 0.22,
          roughness: 0.22,
          clearcoat: 0.95,
          clearcoatRoughness: 0.08,
          envMapIntensity: 1.25,
        }),
      ),
      sapphireGlass: applyWorldBend(
        new THREE.MeshPhysicalMaterial({
          color: '#0a1c36',
          emissive: '#102848',
          emissiveIntensity: 0.28,
          metalness: 0.2,
          roughness: 0.05,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.55,
        }),
      ),
      whitePearl: applyWorldBend(
        new THREE.MeshPhysicalMaterial({
          color: '#dad2c4',
          bumpMap: panelBump,
          bumpScale: 0.014,
          metalness: 0.14,
          roughness: 0.28,
          clearcoat: 0.8,
          clearcoatRoughness: 0.14,
          envMapIntensity: 0.75,
        }),
        2.0,
        0.36,
      ),
      tireRubber: applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#15151a',
          metalness: 0.08,
          roughness: 0.88,
        }),
      ),
      chromeTrim: applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#d8e2ee',
          metalness: 0.94,
          roughness: 0.12,
          envMapIntensity: 1.4,
        }),
      ),
      headlightLens: applyWorldBend(
        new THREE.MeshBasicMaterial({
          color: '#fffbe6',
        }),
      ),
      headlightBeam: applyWorldBend(
        new THREE.MeshBasicMaterial({
          color: '#fff1c2',
          transparent: true,
          opacity: 0.14,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      ),
      headlightPool: applyWorldBend(
        new THREE.MeshBasicMaterial({
          map: tex.getHeadlightPoolTexture('#fff3c4'),
          transparent: true,
          opacity: 0.55,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
      taillightGlow: applyWorldBend(
        new THREE.MeshBasicMaterial({
          color: '#ff2b44',
        }),
      ),
      blinkerAmber: applyWorldBend(
        new THREE.MeshBasicMaterial({
          color: '#ffaa1d',
        }),
      ),
      busDoubleSideWin: applyWorldBend(
        new THREE.MeshStandardMaterial({
          map: tex.getBusWindowBayTexture('#ffdf94', '#161220'),
          emissiveMap: tex.getBusWindowBayTexture('#ffdf94', '#000000'),
          emissive: '#ffb84d',
          emissiveIntensity: 0.35,
          metalness: 0.55,
          roughness: 0.1,
          envMapIntensity: 1.35,
        }),
      ),
      busJetSideWin: applyWorldBend(
        new THREE.MeshStandardMaterial({
          map: tex.getBusWindowBayTexture('#9bf0ff', '#161b29'),
          emissiveMap: tex.getBusWindowBayTexture('#9bf0ff', '#000000'),
          emissive: '#6ad8ff',
          emissiveIntensity: 0.32,
          metalness: 0.55,
          roughness: 0.1,
          envMapIntensity: 1.35,
        }),
      ),
      busGrille: applyWorldBend(
        new THREE.MeshStandardMaterial({
          map: tex.getBusGrilleTexture('#ffd65c'),
          metalness: 0.78,
          roughness: 0.24,
        }),
      ),
      roadMat: applyWorldBend(
        new THREE.MeshStandardMaterial({
          map: roadTex.map,
          roughnessMap: roadTex.roughnessMap,
          bumpMap: roadTex.bumpMap,
          bumpScale: 0.02,
          metalness: 0.03,
          roughness: 0.90,
          envMapIntensity: 0.16,
        }),
      ),
      trackMat: applyWorldBend(
        new THREE.MeshStandardMaterial({
          map: trackTex.map,
          roughnessMap: trackTex.roughnessMap,
          bumpMap: trackTex.bumpMap,
          bumpScale: 0.035,
          metalness: 0.08,
          roughness: 0.92,
          envMapIntensity: 0.16,
        }),
      ),
      walkMat: applyWorldBend(
        new THREE.MeshStandardMaterial({
          map: walkTex.map,
          bumpMap: walkTex.bumpMap,
          bumpScale: 0.025,
          metalness: 0.04,
          roughness: 0.84,
          envMapIntensity: 0.22,
        }),
      ),
      curbMat: applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#9ca5b4',
          metalness: 0.06,
          roughness: 0.72,
          envMapIntensity: 0.28,
        }),
      ),
      vaultCoachMat: applyWorldBend(
        new THREE.MeshPhysicalMaterial({
          color: '#147a6c',
          bumpMap: panelBump,
          bumpScale: 0.018,
          metalness: 0.25,
          roughness: 0.22,
          clearcoat: 0.9,
          clearcoatRoughness: 0.08,
          envMapIntensity: 1.25,
        }),
      ),
      barricadeMat: applyWorldBend(
        new THREE.MeshStandardMaterial({
          map: tex.getBarricadeStripeTexture(),
          emissive: '#2a1602',
          emissiveIntensity: 0.16,
          roughness: 0.34,
          metalness: 0.25,
        }),
      ),
      archMat: applyWorldBend(
        new THREE.MeshStandardMaterial({
          map: tex.getSlideArchTexture(),
          emissive: '#3a0610',
          emissiveIntensity: 0.22,
          roughness: 0.36,
          metalness: 0.28,
        }),
      ),
      splitGateMat: applyWorldBend(
        new THREE.MeshStandardMaterial({
          map: tex.getSplitGateTexture(),
          emissive: '#0b4a2b',
          emissiveIntensity: 0.28,
          roughness: 0.34,
          metalness: 0.22,
        }),
      ),
      rampMat: applyWorldBend(
        new THREE.MeshStandardMaterial({
          map: tex.getRampChevronTexture(),
          emissive: '#452b04',
          emissiveIntensity: 0.48,
          roughness: 0.32,
          metalness: 0.5,
        }),
      ),
      coinMat: applyWorldBend(
        new THREE.MeshStandardMaterial({
          map: tex.getCoinFaceTexture(),
          bumpMap: tex.getCoinBumpTexture(),
          bumpScale: 0.045,
          color: '#ffe169',
          emissive: '#ffae19',
          emissiveIntensity: 0.42,
          metalness: 0.92,
          roughness: 0.08,
          envMapIntensity: 1.55,
        }),
      ),
      coinRimMat: applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#fff0a6',
          emissive: '#d68f00',
          emissiveIntensity: 0.35,
          metalness: 0.96,
          roughness: 0.06,
          envMapIntensity: 1.6,
        }),
      ),
      coinGlintMat: applyWorldBend(
        new THREE.MeshBasicMaterial({
          map: tex.getGlintStarTexture(),
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      ),
      ghopCardMat: applyWorldBend(
        new THREE.MeshStandardMaterial({
          map: tex.loadGhopCardTexture(),
          emissiveMap: tex.loadGhopCardTexture(),
          emissive: '#ffd573',
          emissiveIntensity: 0.48,
          metalness: 0.55,
          roughness: 0.24,
          transparent: true,
          alphaTest: 0.2,
          envMapIntensity: 1.0,
        }),
      ),
    };

    this.roadGeo = new THREE.PlaneGeometry(9.2, 36, 4, 24);
    this.roadGeo.rotateX(-Math.PI / 2);

    this.walkGeo = new THREE.PlaneGeometry(5.5, 36, 1, 16);
    this.walkGeo.rotateX(-Math.PI / 2);

    this.railGeo = new THREE.BoxGeometry(0.26, 0.36, 36, 1, 1, 20);
    this.postGeo = new THREE.BoxGeometry(0.44, 0.88, 0.44);
    const coinCyl = new THREE.CylinderGeometry(COIN_BODY_RADIUS_M, COIN_BODY_RADIUS_M, COIN_BODY_THICKNESS_M, 18);
    coinCyl.rotateX(Math.PI / 2);
    const coinRim = new THREE.TorusGeometry(COIN_BODY_RADIUS_M, COIN_RIM_TUBE_M, 7, 18);
    this.coinMergedGeo = mergeGeometries([coinCyl, coinRim], true) ?? coinCyl;
    this.coinGlintGeo = new THREE.PlaneGeometry(COIN_GLINT_SIZE_M, COIN_GLINT_SIZE_M);
    this.cardGeo = new THREE.BoxGeometry(1.18, 0.75, 0.05);

    this.doubleBusBodyGeo = this.createDoubleDeckerBodyGeometry(BUS_VISUAL_LENGTH_M, 1.94);
    this.jetShuttleBodyGeo = this.createAerodynamicCoachGeometry(BUS_VISUAL_LENGTH_M, 1.94, BUS_ROOF_HEIGHT_M);
    this.vaultCoachBodyGeo = this.createVaultCoachGeometry(BUS_VISUAL_LENGTH_M, 1.96, BUS_ROOF_HEIGHT_M);

    this.tireGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.28, 16);
    this.tireGeo.rotateZ(Math.PI / 2);
    this.hubGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.30, 12);
    this.hubGeo.rotateZ(Math.PI / 2);

    this.beamConeGeo = new THREE.ConeGeometry(0.95, 5.2, 14, 1, true);
    this.beamConeGeo.rotateX(-Math.PI / 2);
    this.lightPoolGeo = new THREE.PlaneGeometry(2.6, 5.6);
    this.lightPoolGeo.rotateX(-Math.PI / 2);
  }

  setCoinGlintEnabled(enabled: boolean): void {
    this.coinGlintEnabled = enabled;
  }

  isCoinGlintEnabled(): boolean {
    return this.coinGlintEnabled;
  }

  getCoinMergedGeo(): THREE.BufferGeometry {
    return this.coinMergedGeo;
  }

  getCoinGlintGeo(): THREE.PlaneGeometry {
    return this.coinGlintGeo;
  }

  setHighContrastMode(enabled: boolean): void {
    this.mats.barricadeMat.map = enabled
      ? this.tex.getBarricadeHighContrastTexture()
      : this.tex.getBarricadeStripeTexture();
    this.mats.barricadeMat.needsUpdate = true;
    this.mats.archMat.map = enabled
      ? this.tex.getSlideArchHighContrastTexture()
      : this.tex.getSlideArchTexture();
    this.mats.archMat.needsUpdate = true;
    this.mats.splitGateMat.map = enabled
      ? this.tex.getSplitGateHighContrastTexture()
      : this.tex.getSplitGateTexture();
    this.mats.splitGateMat.needsUpdate = true;
  }

  /** Expands bounding sphere margin so world-curved vertices stay safely inside frustum culling bounds. */
  private expandBoundsForWorldBend(geo: THREE.BufferGeometry, marginM = 2.8): THREE.BufferGeometry {
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    if (geo.boundingSphere) geo.boundingSphere.radius += marginM;
    return geo;
  }

  private getOrCreateMat(
    key: string,
    factory: () => THREE.MeshStandardMaterial,
    groundAoHeightM = 0,
    groundAoStrength = 0,
  ): THREE.MeshStandardMaterial {
    let m = this.cachedMats.get(key);
    if (!m) {
      m = applyWorldBend(factory(), groundAoHeightM, groundAoStrength);
      this.cachedMats.set(key, m);
    }
    return m;
  }

  private getOrCreateBasicMat(
    key: string,
    factory: () => THREE.MeshBasicMaterial,
  ): THREE.MeshBasicMaterial {
    let m = this.cachedMats.get(key) as unknown as THREE.MeshBasicMaterial | undefined;
    if (!m) {
      m = applyWorldBend(factory());
      this.cachedMats.set(key, m as unknown as THREE.MeshStandardMaterial);
    }
    return m;
  }

  private getOrCreateGeo(key: string, factory: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.cachedGeos.get(key);
    if (!g) {
      g = this.expandBoundsForWorldBend(factory());
      this.cachedGeos.set(key, g);
    }
    return g;
  }

  private boxGeo(w: number, h: number, d: number): THREE.BufferGeometry {
    return this.getOrCreateGeo(`box-${w}-${h}-${d}`, () => new THREE.BoxGeometry(w, h, d));
  }

  /** Sculpted BEST-style double-decker side profile rotated so sx=0 is z=0 front and sx=len is z=-len rear */
  private createDoubleDeckerBodyGeometry(len: number, width: number): THREE.ExtrudeGeometry {
    const s = new THREE.Shape();
    s.moveTo(0.06, 0.34);
    s.lineTo(len - 0.16, 0.34);
    s.quadraticCurveTo(len, 0.36, len, 0.62);
    s.lineTo(len, 2.08);
    s.quadraticCurveTo(len, 2.25, len - 0.35, 2.25);
    s.lineTo(0.68, 2.25);
    s.quadraticCurveTo(0.45, 2.25, 0.38, 2.08);
    s.lineTo(0.20, 1.48); // sloped upper deck panoramic windshield
    s.lineTo(0.14, 1.28); // upper deck brow step
    s.lineTo(0.04, 0.86); // sloped lower cab windshield
    s.lineTo(0.0, 0.52);
    s.quadraticCurveTo(0.0, 0.34, 0.06, 0.34);

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.05,
      bevelSegments: 2,
      curveSegments: 6,
    });
    geo.translate(0, 0, -width * 0.5);
    geo.rotateY(Math.PI / 2);
    return geo;
  }

  /** Sleek curved airport express coach silhouette */
  private createAerodynamicCoachGeometry(len: number, width: number, topY: number): THREE.ExtrudeGeometry {
    const s = new THREE.Shape();
    s.moveTo(0.12, 0.32);
    s.lineTo(len - 0.25, 0.32);
    s.quadraticCurveTo(len, 0.34, len, 0.68);
    s.lineTo(len - 0.08, topY - 0.18);
    s.quadraticCurveTo(len - 0.15, topY, len - 0.55, topY);
    s.lineTo(1.15, topY);
    s.quadraticCurveTo(0.75, topY, 0.55, topY - 0.32);
    s.lineTo(0.10, 1.15); // raked aerodynamic front windshield
    s.quadraticCurveTo(0.0, 0.85, 0.0, 0.52);
    s.quadraticCurveTo(0.0, 0.32, 0.12, 0.32);

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.05,
      bevelSegments: 2,
      curveSegments: 6,
    });
    geo.translate(0, 0, -width * 0.5);
    geo.rotateY(Math.PI / 2);
    return geo;
  }

  /** Armored luxury bullion truck / vault coach silhouette */
  private createVaultCoachGeometry(len: number, width: number, topY: number): THREE.ExtrudeGeometry {
    const s = new THREE.Shape();
    s.moveTo(0.08, 0.32);
    s.lineTo(len - 0.12, 0.32);
    s.lineTo(len, 0.52);
    s.lineTo(len, topY - 0.12);
    s.lineTo(len - 0.18, topY);
    s.lineTo(0.55, topY);
    s.lineTo(0.42, topY - 0.15);
    s.lineTo(0.18, 1.38); // armored angled windshield
    s.lineTo(0.02, 1.24); // short armored nose hood
    s.lineTo(0.0, 0.5);
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.04,
      bevelSegments: 2,
      curveSegments: 4,
    });
    geo.translate(0, 0, -width * 0.5);
    geo.rotateY(Math.PI / 2);
    return geo;
  }

  setLoadedAssets(assets: LoadedWorldAssets): void {
    const prepareTemplate = (root: THREE.Group, castShadow: boolean, receiveShadow: boolean, isFoliage: boolean) => {
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.frustumCulled = false;
        obj.castShadow = castShadow;
        obj.receiveShadow = receiveShadow;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          if (!m.userData.__worldBent) {
            m.userData.__worldBent = true;
            if (
              m instanceof THREE.MeshStandardMaterial ||
              m instanceof THREE.MeshPhysicalMaterial ||
              m instanceof THREE.MeshBasicMaterial
            ) {
              applyWorldBend(m);
            }
          }
          if (m instanceof THREE.MeshStandardMaterial) {
            m.envMapIntensity = Math.min(m.envMapIntensity ?? 0.75, 0.75);
            if (isFoliage && m.map && (m.transparent || m.alphaTest > 0)) {
              // Crisp alpha cutout for 3D tree leaves so depth sorting stays artifact-free
              m.alphaTest = Math.max(m.alphaTest || 0, 0.42);
              m.transparent = false;
              m.side = THREE.DoubleSide;
            } else if (!isFoliage) {
              m.transparent = false;
              m.depthWrite = true;
            }
          }
        }
      });
    };

    for (const key of Object.keys(assets.buses) as BusVariant[]) {
      prepareTemplate(assets.buses[key], true, true, false);
    }
    prepareTemplate(assets.trafficLight, true, false, false);
    for (const tree of assets.trees) {
      // Roadside foliage trees skip directional shadow casting to keep high-tier frame times fast
      prepareTemplate(tree, false, false, true);
    }
    this.assets = assets;
  }

  buildRoadChunkBase(chunkLength: number): THREE.Group {
    const g = new THREE.Group();
    const road = new THREE.Mesh(this.roadGeo, this.mats.roadMat);
    road.position.set(0, 0, -chunkLength * 0.5);
    road.receiveShadow = true;
    road.frustumCulled = false;
    g.add(road);

    for (const s of [-1, 1]) {
      const walk = new THREE.Mesh(this.walkGeo, this.mats.walkMat);
      walk.position.set(s * 7.35, 0.06, -chunkLength * 0.5);
      walk.receiveShadow = true;
      walk.frustumCulled = false;
      g.add(walk);

      // Clean raised light-stone curb separating road asphalt & terracotta paver sidewalk
      const rail = new THREE.Mesh(this.railGeo, this.mats.curbMat);
      rail.position.set(s * 4.74, 0.12, -chunkLength * 0.5);
      rail.receiveShadow = true;
      rail.frustumCulled = false;
      g.add(rail);

      for (let z = -9; z > -chunkLength; z -= 18) {
        const post = new THREE.Mesh(this.postGeo, this.mats.curbMat);
        post.scale.set(0.75, 0.55, 0.75);
        post.position.set(s * 4.86, 0.34, z);
        post.frustumCulled = false;
        g.add(post);
      }
    }

    return g;
  }

  /**
   * Subterranean 3-track railway bed with ballast sleepers, 6 steel I-rails aligned
   * to the 3 playable lanes (-2.6, 0, +2.6), and high overhead catenary contact wires.
   */
  buildTrackChunkBase(chunkLength: number): THREE.Group {
    const g = new THREE.Group();

    const ballastBed = new THREE.Mesh(this.roadGeo, this.mats.trackMat);
    ballastBed.position.set(0, 0, -chunkLength * 0.5);
    ballastBed.receiveShadow = true;
    ballastBed.frustumCulled = false;
    g.add(ballastBed);

    const shoulderMat = this.getOrCreateMat('track-ballast-shoulder', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#22262f',
          roughness: 0.94,
          metalness: 0.06,
          envMapIntensity: 0.14,
        }),
      ),
    );
    const steelRailMat = this.getOrCreateMat('track-steel-rail-mat', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#798594',
          roughness: 0.34,
          metalness: 0.78,
          envMapIntensity: 0.85,
        }),
      ),
    );
    const catenaryMat = this.getOrCreateMat('track-catenary-mat', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#8fa0b5',
          roughness: 0.38,
          metalness: 0.72,
        }),
      ),
    );

    const railBodyGeo = this.getOrCreateGeo(
      'track-rail-body',
      () => new THREE.BoxGeometry(0.085, 0.10, 36, 1, 1, 16),
    );
    const railCrownGeo = this.getOrCreateGeo(
      'track-rail-crown',
      () => new THREE.BoxGeometry(0.055, 0.025, 36, 1, 1, 16),
    );
    const catenaryWireGeo = this.getOrCreateGeo(
      'track-catenary-wire',
      () => new THREE.BoxGeometry(0.035, 0.035, 36, 1, 1, 12),
    );
    const catenaryCrossGeo = this.getOrCreateGeo(
      'track-catenary-cross',
      () => new THREE.BoxGeometry(10.8, 0.065, 0.09),
    );

    for (const s of [-1, 1]) {
      const shoulder = new THREE.Mesh(this.walkGeo, shoulderMat);
      shoulder.position.set(s * 7.35, 0.02, -chunkLength * 0.5);
      shoulder.receiveShadow = true;
      shoulder.frustumCulled = false;
      g.add(shoulder);

      const trough = new THREE.Mesh(this.railGeo, this.mats.curbMat);
      trough.scale.set(1, 0.65, 1);
      trough.position.set(s * 4.74, 0.08, -chunkLength * 0.5);
      trough.receiveShadow = true;
      trough.frustumCulled = false;
      g.add(trough);
    }

    for (const laneX of [-2.6, 0, 2.6]) {
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(railBodyGeo, steelRailMat);
        rail.position.set(laneX + side * 0.72, 0.05, -chunkLength * 0.5);
        rail.frustumCulled = false;

        const crown = new THREE.Mesh(railCrownGeo, this.mats.chromeTrim);
        crown.position.set(laneX + side * 0.72, 0.105, -chunkLength * 0.5);
        crown.frustumCulled = false;
        g.add(rail, crown);
      }

      const wire = new THREE.Mesh(catenaryWireGeo, catenaryMat);
      wire.position.set(laneX, 10.6, -chunkLength * 0.5);
      wire.frustumCulled = false;
      g.add(wire);
    }

    for (const cz of [-9, -27]) {
      const cross = new THREE.Mesh(catenaryCrossGeo, catenaryMat);
      cross.position.set(0, 10.9, cz);
      cross.frustumCulled = false;
      g.add(cross);
    }

    return g;
  }

  buildMansionStartGates(): THREE.Group {
    const g = new THREE.Group();
    const colGeo = this.getOrCreateGeo('mg-col', () => new THREE.BoxGeometry(1.4, 7.6, 1.4));
    const trimGeo = this.getOrCreateGeo('mg-trim', () => new THREE.BoxGeometry(1.65, 0.65, 1.65));
    const crownGeo = this.getOrCreateGeo('mg-crown', () => new THREE.OctahedronGeometry(0.85, 0));
    const spanGeo = this.getOrCreateGeo('mg-span', () => new THREE.BoxGeometry(11.6, 2.2, 0.7));
    const leafGeo = this.getOrCreateGeo('mg-leaf', () => new THREE.BoxGeometry(3.4, 5.2, 0.25));

    for (const s of [-1, 1]) {
      const col = new THREE.Mesh(colGeo, this.mats.whitePearl);
      col.position.set(s * 5.1, 3.8, 4.2);
      col.frustumCulled = true;
      g.add(col);

      const trim = new THREE.Mesh(trimGeo, this.mats.gold);
      trim.position.set(s * 5.1, 7.6, 4.2);
      trim.frustumCulled = true;
      g.add(trim);

      const crown = new THREE.Mesh(crownGeo, this.mats.diamond);
      crown.position.set(s * 5.1, 8.75, 4.2);
      crown.frustumCulled = true;
      g.add(crown);
    }

    const marqueeMat = this.getOrCreateMat('mansion-marquee', () =>
      new THREE.MeshStandardMaterial({
        map: this.tex.getBillboardTexture('SHERU BHAI MANSION', 'BILLIONAIRE ESTATE • NO TRESPASSING', '#ffd65c'),
        emissive: '#2a1a04',
        emissiveIntensity: 0.22,
        roughness: 0.35,
      }),
    );
    const span = new THREE.Mesh(spanGeo, [
      this.mats.gold,
      this.mats.gold,
      this.mats.gold,
      this.mats.gold,
      marqueeMat,
      marqueeMat,
    ]);
    span.position.set(0, 7.4, 4.2);
    span.frustumCulled = true;
    g.add(span);

    for (const s of [-1, 1]) {
      const gateLeaf = new THREE.Mesh(leafGeo, this.mats.gold);
      gateLeaf.position.set(s * 3.8, 2.6, 4.9);
      gateLeaf.rotation.y = s * -0.58;
      gateLeaf.frustumCulled = true;
      g.add(gateLeaf);
    }
    return g;
  }

  buildDistrictDecor(
    district: DistrictKind,
    chunkIdx: number,
    portalRole: RoadTilePortalRole = { kind: 'none' },
  ): THREE.Group {
    const g = new THREE.Group();
    if (isTunnelDistrict(district)) {
      const stage =
        portalRole.kind === 'entry' || portalRole.kind === 'exit' ? portalRole.kind : 'mid';
      if (district === 'undersea') {
        g.add(this.buildUnderseaTunnelTile(chunkIdx, stage));
      } else if (district === 'metro') {
        g.add(this.buildMetroTunnelTile(chunkIdx, stage));
      } else {
        g.add(this.buildSeaLinkTunnelTile(chunkIdx, stage));
      }
      return g;
    }
    if (district === 'mansion') {
      g.add(this.buildMansionStartGates());
    }

    const approachingTunnel = portalRole.kind === 'approach' ? portalRole.tunnelKind : null;

    // Dense alternating unique luxury architecture along BOTH sides of the boulevard
    // On tunnel approach tiles, keep the final 18m clear so the portal mouth commands the horizon!
    const slots: Array<{ side: -1 | 1; z: number; slotIdx: number }> = [
      { side: -1, z: -9, slotIdx: 0 },
      { side: 1, z: -10, slotIdx: 1 },
      ...(approachingTunnel
        ? []
        : [
            { side: -1 as const, z: -27, slotIdx: 2 },
            { side: 1 as const, z: -28, slotIdx: 3 },
          ]),
    ];

    for (const item of slots) {
      const styleIdx = (chunkIdx * 5 + item.slotIdx * 2) % 6;
      if (district === 'jet' && item.side === 1 && item.slotIdx === 1) {
        g.add(this.buildPrivateJet(item.side * 10.6, item.z));
      } else if (district === 'jet' && item.side === -1 && item.slotIdx === 2 && chunkIdx % 2 === 0) {
        g.add(this.buildDistrictLandmark('jet', item.side, item.z));
      } else if (district === 'mall' && item.slotIdx === 1 && chunkIdx % 2 === 0) {
        g.add(this.buildDistrictLandmark('mall', item.side, item.z));
      } else if (district === 'club' && item.slotIdx === 2 && chunkIdx % 2 === 1) {
        g.add(this.buildDistrictLandmark('club', item.side, item.z));
      } else if (district === 'hotel' && item.slotIdx === 1 && chunkIdx % 2 === 0) {
        g.add(this.buildDistrictLandmark('hotel', item.side, item.z));
      } else {
        g.add(this.buildUniqueBuilding(district, item.side, item.z, styleIdx, chunkIdx + item.slotIdx));
      }
    }

    // Lush 3D trees & golden boulevard lamps along the terracotta sidewalks
    // Stop trees before the retaining wing-walls start on tunnel approach tiles
    const treeZs = approachingTunnel ? [-3.0] : [-3.0, -15.0, -27.5];
    treeZs.forEach((z, ti) => {
      for (const s of [-1, 1] as const) {
        const variant = (chunkIdx * 5 + ti * 2 + (s > 0 ? 3 : 0)) % 6;
        const usesWideGlbCanopy = variant < 5 && Boolean(this.assets?.trees[variant]);
        // Shift wide GLB tree canopies outward past ±4.74m curb; keep slim procedural palms/urns on the sidewalk away from awnings
        const floraX = usesWideGlbCanopy ? s * 8.45 : s * 5.85;
        g.add(this.buildUniqueStreetFlora(floraX, z, variant, chunkIdx + ti));
      }
    });

    if (isSeaLinkBridgeTile(chunkIdx) && !approachingTunnel) {
      g.add(this.buildSeaLinkBridgeDecor(chunkIdx));
    }

    if (approachingTunnel) {
      g.add(this.buildTunnelApproachTransition(approachingTunnel));
    } else if (chunkIdx % 2 === 1) {
      g.add(this.buildOverheadBillboard(district, chunkIdx));
    } else if (chunkIdx > 0) {
      g.add(this.buildOverheadMetroArch(district));
    }

    return g;
  }

  private buildUniqueBuilding(
    district: DistrictKind,
    side: -1 | 1,
    z: number,
    styleIdx: number,
    seed: number,
  ): THREE.Group {
    const g = new THREE.Group();
    const x = side * 11.6;
    const winColor = district === 'club' ? '#ff9ee6' : district === 'hotel' ? '#9ef5ff' : '#ffd561';
    const glassTowerMat = this.getOrCreateMat(
      `glass-tower-${winColor}`,
      () => {
        const winTex = this.tex.getLuxuryTowerWindowTexture(winColor);
        return new THREE.MeshStandardMaterial({
          map: winTex,
          emissiveMap: winTex,
          emissive: '#ffffff',
          emissiveIntensity: 0.26,
          color: '#f2f0f5',
          metalness: 0.42,
          roughness: 0.34,
        });
      },
      2.4,
      0.44,
    );

    if (styleIdx === 0) {
      // Style 0: Stepped Art-Deco Penthouse Tower + Spire
      const h1 = 10 + (seed % 3) * 2;
      const b1 = new THREE.Mesh(this.boxGeo(6.8, h1, 14.0), glassTowerMat);
      b1.position.set(x, h1 * 0.5, z);
      const b2 = new THREE.Mesh(this.boxGeo(4.8, 5.5, 9.6), glassTowerMat);
      b2.position.set(x, h1 + 2.75, z);
      const b3 = new THREE.Mesh(this.boxGeo(2.8, 3.2, 5.4), this.mats.gold);
      b3.position.set(x, h1 + 7.1, z);
      const spire = new THREE.Mesh(this.getOrCreateGeo('b0-spire', () => new THREE.ConeGeometry(0.45, 4.5, 6)), this.mats.diamond);
      spire.position.set(x, h1 + 10.9, z);
      b1.frustumCulled = b2.frustumCulled = b3.frustumCulled = spire.frustumCulled = false;
      g.add(b1, b2, b3, spire);
    } else if (styleIdx === 1) {
      // Style 1: Curved Glass Mall Atrium + Seated Dome
      const base = new THREE.Mesh(this.boxGeo(7.2, 8.2, 15.2), this.mats.whitePearl);
      base.position.set(x, 4.1, z);
      const dome = new THREE.Mesh(
        this.getOrCreateGeo('b1-dome', () => new THREE.SphereGeometry(3.45, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)),
        this.mats.sapphireGlass,
      );
      dome.position.set(x, 8.15, z);
      const rib = new THREE.Mesh(
        this.getOrCreateGeo('b1-rib', () => new THREE.TorusGeometry(3.52, 0.2, 8, 20, Math.PI)),
        this.mats.gold,
      );
      rib.position.set(x, 8.15, z);
      base.frustumCulled = dome.frustumCulled = rib.frustumCulled = false;
      g.add(base, dome, rib);
    } else if (styleIdx === 2) {
      // Style 2: Angular Nightclub Monolith + Neon Magenta/Gold Fins
      const h = 13.5;
      const body = new THREE.Mesh(this.boxGeo(6.4, h, 13.2), this.mats.obsidian);
      body.position.set(x, h * 0.5, z);
      body.frustumCulled = false;
      g.add(body);
      const neonMat = this.getOrCreateMat('club-neon-pink', () =>
        new THREE.MeshStandardMaterial({ color: '#ff52d9', emissive: '#e024b8', emissiveIntensity: 0.85 }),
      );
      const finGeo = this.boxGeo(6.8, h + 1.8, 0.25);
      for (let fz = -4.5; fz <= 4.5; fz += 3.0) {
        const fin = new THREE.Mesh(finGeo, neonMat);
        fin.position.set(x, h * 0.5 + 0.9, z + fz);
        fin.frustumCulled = false;
        g.add(fin);
      }
    } else if (styleIdx === 3) {
      // Style 3: 7-Star Twin Ivory Hotel Towers + Skybridge + Infinity Pool Glow
      const h = 15.0;
      const cylGeo = this.getOrCreateGeo('b3-cyl', () => new THREE.CylinderGeometry(2.9, 3.2, h, 12));
      const capGeo = this.getOrCreateGeo('b3-cap', () => new THREE.CylinderGeometry(3.25, 3.25, 0.5, 12));
      for (const dz of [-4.2, 4.2]) {
        const cyl = new THREE.Mesh(cylGeo, this.mats.whitePearl);
        cyl.position.set(x, h * 0.5, z + dz);
        const cap = new THREE.Mesh(capGeo, this.mats.gold);
        cap.position.set(x, h + 0.2, z + dz);
        cyl.frustumCulled = cap.frustumCulled = false;
        g.add(cyl, cap);
      }
      const bridge = new THREE.Mesh(this.boxGeo(3.6, 1.4, 8.8), glassTowerMat);
      bridge.position.set(x - side * 0.5, 10.5, z);
      const pool = new THREE.Mesh(this.boxGeo(4.2, 0.35, 11.5), this.mats.diamond);
      pool.position.set(x - side * 2.8, 0.25, z);
      bridge.frustumCulled = pool.frustumCulled = false;
      g.add(bridge, pool);
    } else if (styleIdx === 4) {
      // Style 4: Cantilevered Diamond Observation Skybox Tower
      const core = new THREE.Mesh(this.getOrCreateGeo('b4-core', () => new THREE.CylinderGeometry(2.1, 2.5, 19.0, 8)), this.mats.obsidian);
      core.position.set(x, 9.5, z);
      core.frustumCulled = false;
      g.add(core);
      const deckGeo = this.boxGeo(6.8, 1.8, 10.0);
      for (let dy = 4.5; dy <= 15.5; dy += 5.2) {
        const deck = new THREE.Mesh(deckGeo, glassTowerMat);
        deck.position.set(x - side * ((dy % 10 > 5) ? 0.6 : -0.4), dy, z);
        deck.rotation.y = (dy * 0.12) * side;
        deck.frustumCulled = false;
        g.add(deck);
      }
      const crownGem = new THREE.Mesh(this.getOrCreateGeo('b4-gem', () => new THREE.OctahedronGeometry(1.75, 0)), this.mats.diamond);
      crownGem.position.set(x, 20.8, z);
      crownGem.frustumCulled = false;
      g.add(crownGem);
    } else {
      // Style 5: Compact Curved Luxury Terminal / Hangar Arch (stays strictly inside building lot!)
      const bx = x + side * 1.2;
      const basePod = new THREE.Mesh(this.boxGeo(7.2, 4.2, 14.0), this.mats.obsidian);
      basePod.position.set(bx, 2.1, z);
      const arch = new THREE.Mesh(
        this.getOrCreateGeo('b5-arch', () => new THREE.CylinderGeometry(3.8, 3.8, 13.6, 14, 1, false, 0, Math.PI)),
        this.mats.whitePearl,
      );
      arch.rotation.x = Math.PI / 2;
      arch.rotation.z = -Math.PI / 2;
      arch.position.set(bx, 4.2, z);
      const goldBand = new THREE.Mesh(
        this.getOrCreateGeo('b5-band', () => new THREE.TorusGeometry(3.88, 0.24, 8, 18, Math.PI)),
        this.mats.gold,
      );
      goldBand.position.set(bx, 4.2, z);
      basePod.frustumCulled = arch.frustumCulled = goldBand.frustumCulled = false;
      g.add(basePod, arch, goldBand);
    }

    // Street-level luxury storefront plinth & striped canopy awning facing the road
    const plinth = new THREE.Mesh(this.boxGeo(6.8, 3.0, 13.6), glassTowerMat);
    plinth.position.set(x - side * 0.25, 1.5, z);
    plinth.frustumCulled = false;
    g.add(plinth);

    const awningColors = ['#d42f3c', '#1c78c0', '#2b9358', '#d97a16', '#8b2fc9'];
    const awningHex = awningColors[(seed + styleIdx) % awningColors.length];
    const awningMat = this.getOrCreateMat(`awning-${awningHex}`, () =>
      new THREE.MeshStandardMaterial({
        map: this.tex.getAwningTexture(awningHex),
        roughness: 0.55,
        metalness: 0.08,
      }),
    );
    const awning = new THREE.Mesh(
      this.getOrCreateGeo('awning-box', () => new THREE.BoxGeometry(1.45, 0.22, 10.6)),
      awningMat,
    );
    awning.position.set(side * 7.85, 3.12, z);
    awning.rotation.z = side * 0.22;
    awning.frustumCulled = false;
    g.add(awning);

    // Distinct district marquee mounted cleanly facing the road
    const labels: Record<DistrictKind, [string, string, string]> = {
      mansion: ['SHERU ESTATE', 'PRIVATE VIP BOULEVARD', '#ffd561'],
      mall: ['SHERU MEGA MALL', '24K GOLD • DIAMONDS • COUTURE', '#ffd561'],
      club: ['CLUB GHOP GHOP', 'VIP CHAMPAGNE & DIAMOND LOUNGE', '#ff7ee2'],
      hotel: ['HOTEL SHERU 7★', 'ROYAL PENTHOUSE SUITES', '#8cf2ff'],
      jet: ['GHOP JET PLAZA', 'PRIVATE CHARTER HANGAR 09', '#ffd561'],
      tunnel: ['BANDRA-WORLI LINK', 'VIP EXPRESS TUNNEL • ZERO TOLL', '#64f4ff'],
      undersea: ['UNDERSEA EXPRESS', 'GLASS AQUARIUM TUBE', '#3be8ff'],
      metro: ['CST METRO VAULT', 'HERITAGE ARCH LINE', '#ffca52'],
    };
    const [t, sub, col] = labels[district];
    const signMat = this.getOrCreateMat(`sign-${district}`, () =>
      new THREE.MeshStandardMaterial({
        map: this.tex.getBillboardTexture(t, sub, col),
        emissive: '#1e1204',
        emissiveIntensity: 0.20,
        roughness: 0.36,
      }),
    );
    const signFaces =
      side > 0
        ? [this.mats.gold, signMat, this.mats.gold, this.mats.gold, this.mats.gold, this.mats.gold]
        : [signMat, this.mats.gold, this.mats.gold, this.mats.gold, this.mats.gold, this.mats.gold];
    const sign = new THREE.Mesh(this.boxGeo(0.28, 2.2, 8.2), signFaces);
    sign.position.set(side * 8.12, 4.65, z);
    sign.frustumCulled = false;
    g.add(sign);

    return g;
  }

  private buildUniqueStreetFlora(x: number, z: number, variant: number, seed: number): THREE.Group {
    const g = new THREE.Group();
    const rotY = ((seed * 137) % 360) * (Math.PI / 180);

    if (variant < 5 && this.assets && this.assets.trees[variant]) {
      const scales = [0.62, 0.50, 0.78, 0.72, 0.85];
      const clone = this.assets.trees[variant].clone(true);
      const s = scales[variant] ?? 0.68;
      clone.scale.setScalar(s);
      clone.position.set(x, 0.06, z);
      clone.rotation.y = rotY;
      g.add(clone);
      return g;
    }

    const procVariant = variant % 4;

    if (procVariant === 0) {
      // Variant 0: Curved Multi-Segment Royal Coconut Palm with 8 Drooping Fronds
      const leanDir = x > 0 ? -1 : 1;
      let curX = x;
      let curY = 0;
      const segs = 4;
      for (let i = 0; i < segs; i++) {
        const segH = 1.25;
        const nextX = curX + leanDir * (0.14 + i * 0.08);
        const seg = new THREE.Mesh(
          this.getOrCreateGeo(`palm-seg-${i}`, () => new THREE.CylinderGeometry(0.18 - i * 0.025, 0.22 - i * 0.025, segH, 7)),
          this.mats.gold,
        );
        seg.position.set((curX + nextX) * 0.5, curY + segH * 0.5, z);
        seg.rotation.z = leanDir * -0.14 * (i + 1);
        seg.frustumCulled = false;
        g.add(seg);
        curX = nextX;
        curY += segH - 0.06;
      }

      const leafMat = this.getOrCreateMat('flora-leaf', () =>
        new THREE.MeshStandardMaterial({ color: '#1b7a4b', roughness: 0.45 }),
      );
      const frondGeo = this.getOrCreateGeo('palm-frond', () => new THREE.BoxGeometry(0.32, 0.07, 2.2));
      for (let i = 0; i < 8; i++) {
        const ang = rotY + (i / 8) * Math.PI * 2;
        const frond = new THREE.Mesh(frondGeo, leafMat);
        frond.position.set(curX + Math.sin(ang) * 0.95, curY - 0.15, z + Math.cos(ang) * 0.95);
        frond.rotation.y = ang;
        frond.rotation.x = 0.42;
        frond.frustumCulled = false;
        g.add(frond);
      }
    } else if (procVariant === 1) {
      // Variant 1: Sculpted Luxury Gold-Urn Topiary Spheres
      const urn = new THREE.Mesh(
        this.getOrCreateGeo('flora-urn', () => new THREE.CylinderGeometry(0.55, 0.38, 0.9, 10)),
        this.mats.gold,
      );
      urn.position.set(x, 0.45, z);
      urn.frustumCulled = false;
      const hedgeMat = this.getOrCreateMat('flora-hedge', () =>
        new THREE.MeshStandardMaterial({ color: '#166343', roughness: 0.52 }),
      );
      const s1 = new THREE.Mesh(this.getOrCreateGeo('hedge-s1', () => new THREE.SphereGeometry(0.72, 10, 8)), hedgeMat);
      s1.position.set(x, 1.45, z);
      const s2 = new THREE.Mesh(this.getOrCreateGeo('hedge-s2', () => new THREE.SphereGeometry(0.48, 10, 8)), hedgeMat);
      s2.position.set(x, 2.42, z);
      const gemTop = new THREE.Mesh(this.getOrCreateGeo('hedge-gem', () => new THREE.OctahedronGeometry(0.24, 0)), this.mats.diamond);
      gemTop.position.set(x, 3.05, z);
      s1.frustumCulled = s2.frustumCulled = gemTop.frustumCulled = false;
      g.add(urn, s1, s2, gemTop);
    } else if (procVariant === 2) {
      // Variant 2: Branched Golden-Blossom Canopy Tree
      const trunk = new THREE.Mesh(
        this.getOrCreateGeo('flora-trunk', () => new THREE.CylinderGeometry(0.16, 0.26, 3.2, 8)),
        this.mats.gold,
      );
      trunk.position.set(x, 1.6, z);
      trunk.frustumCulled = false;
      g.add(trunk);

      const isPink = seed % 2 === 0;
      const canopyMat = this.getOrCreateMat(isPink ? 'canopy-pink' : 'canopy-green', () =>
        new THREE.MeshStandardMaterial({
          color: isPink ? '#e88bd4' : '#35a66e',
          emissive: isPink ? '#4d1444' : '#0b2b1a',
          emissiveIntensity: 0.35,
          roughness: 0.48,
        }),
      );
      const offsets: Array<[number, number, number, number]> = [
        [0, 3.7, 0, 1.05],
        [-0.75, 3.3, 0.45, 0.78],
        [0.8, 3.35, -0.35, 0.82],
        [0.2, 4.35, 0.2, 0.72],
      ];
      offsets.forEach(([ox, oy, oz, rad], idx) => {
        const blob = new THREE.Mesh(
          this.getOrCreateGeo(`canopy-blob-${idx}`, () => new THREE.IcosahedronGeometry(rad, 1)),
          canopyMat,
        );
        blob.position.set(x + ox, oy, z + oz);
        blob.rotation.y = rotY;
        blob.frustumCulled = false;
        g.add(blob);
      });
    } else {
      // Variant 3: Ornate Golden Boulevard Twin-Globe Lamp Post
      const pole = new THREE.Mesh(
        this.getOrCreateGeo('lamp-pole', () => new THREE.CylinderGeometry(0.1, 0.18, 5.2, 8)),
        this.mats.gold,
      );
      pole.position.set(x, 2.6, z);
      const armDir = x > 0 ? -1 : 1;
      const crossArm = new THREE.Mesh(
        this.getOrCreateGeo('lamp-arm', () => new THREE.BoxGeometry(1.2, 0.14, 0.14)),
        this.mats.gold,
      );
      crossArm.position.set(x + armDir * 0.45, 5.1, z);
      const globe = new THREE.Mesh(
        this.getOrCreateGeo('lamp-globe', () => new THREE.SphereGeometry(0.28, 10, 8)),
        this.mats.goldEmissive,
      );
      globe.position.set(x + armDir * 0.95, 4.92, z);
      pole.frustumCulled = crossArm.frustumCulled = globe.frustumCulled = false;
      g.add(pole, crossArm, globe);
    }

    return g;
  }

  private buildPrivateJet(x: number, z: number): THREE.Group {
    const g = new THREE.Group();

    const fuselageGeo = this.getOrCreateGeo('jet-fuselage', () => {
      const pts = [
        new THREE.Vector2(0.01, 8.8),
        new THREE.Vector2(0.45, 7.6),
        new THREE.Vector2(0.92, 6.0),
        new THREE.Vector2(1.16, 4.0),
        new THREE.Vector2(1.16, -4.5),
        new THREE.Vector2(0.84, -6.8),
        new THREE.Vector2(0.32, -8.4),
        new THREE.Vector2(0.01, -8.8),
      ];
      const lathe = new THREE.LatheGeometry(pts, 16);
      lathe.rotateX(Math.PI / 2);
      return lathe;
    });
    const fuselage = new THREE.Mesh(fuselageGeo, this.mats.whitePearl);
    fuselage.position.set(x, 2.25, z);
    fuselage.frustumCulled = false;

    const goldStripe = new THREE.Mesh(
      this.getOrCreateGeo('jet-stripe', () => new THREE.BoxGeometry(2.38, 0.28, 10.6)),
      this.mats.goldEmissive,
    );
    goldStripe.position.set(x, 2.2, z);
    goldStripe.frustumCulled = false;

    const cockpit = new THREE.Mesh(
      this.getOrCreateGeo('jet-cockpit', () => new THREE.SphereGeometry(0.94, 14, 10)),
      this.mats.sapphireGlass,
    );
    cockpit.scale.set(1.0, 0.72, 1.55);
    cockpit.position.set(x, 2.68, z + 5.7);
    cockpit.frustumCulled = false;

    const wingGeo = this.getOrCreateGeo('jet-wings', () => {
      const s = new THREE.Shape();
      s.moveTo(-0.9, 1.5);
      s.lineTo(-5.8, -1.6);
      s.lineTo(-5.8, -2.5);
      s.lineTo(-0.9, -1.2);
      s.lineTo(0.9, -1.2);
      s.lineTo(5.8, -2.5);
      s.lineTo(5.8, -1.6);
      s.lineTo(0.9, 1.5);
      s.closePath();
      const ex = new THREE.ExtrudeGeometry(s, {
        depth: 0.16,
        bevelEnabled: true,
        bevelSize: 0.04,
        bevelThickness: 0.04,
        bevelSegments: 1,
      });
      ex.rotateX(-Math.PI / 2);
      return ex;
    });
    const wings = new THREE.Mesh(wingGeo, this.mats.gold);
    wings.position.set(x, 1.85, z);
    wings.frustumCulled = false;

    const engineGeo = this.getOrCreateGeo('jet-engine', () => {
      const c = new THREE.CylinderGeometry(0.42, 0.36, 2.2, 12);
      c.rotateX(Math.PI / 2);
      return c;
    });
    for (const sx of [-1.75, 1.75]) {
      const eng = new THREE.Mesh(engineGeo, this.mats.chromeTrim);
      eng.position.set(x + sx, 1.65, z - 1.2);
      eng.frustumCulled = false;
      const intake = new THREE.Mesh(
        this.getOrCreateGeo('jet-intake', () => new THREE.SphereGeometry(0.32, 10, 8)),
        this.mats.diamond,
      );
      intake.position.set(x + sx, 1.65, z - 0.08);
      intake.frustumCulled = false;
      g.add(eng, intake);
    }

    const tailFin = new THREE.Mesh(
      this.getOrCreateGeo('jet-tail', () => new THREE.BoxGeometry(0.22, 3.1, 2.2)),
      this.mats.goldEmissive,
    );
    tailFin.position.set(x, 4.1, z - 6.2);
    tailFin.rotation.x = -0.38;
    tailFin.frustumCulled = false;

    const beacon = new THREE.Mesh(
      this.getOrCreateGeo('jet-beacon', () => new THREE.OctahedronGeometry(0.42, 0)),
      this.mats.diamond,
    );
    beacon.position.set(x, 5.7, z - 6.7);
    beacon.frustumCulled = false;

    g.add(fuselage, goldStripe, cockpit, wings, tailFin, beacon);
    return g;
  }

  private buildDistrictLandmark(district: DistrictKind, side: -1 | 1, z: number): THREE.Group {
    const g = new THREE.Group();
    const x = side * 11.5;

    if (district === 'mall') {
      // 24K Diamond Shopping Vault Rotunda + Illuminated Archway + Crystal Crown
      const plinth = new THREE.Mesh(this.boxGeo(6.8, 3.4, 14.0), this.mats.whitePearl);
      plinth.position.set(x, 1.7, z);
      const collar = new THREE.Mesh(this.boxGeo(7.1, 0.42, 14.3), this.mats.gold);
      collar.position.set(x, 3.5, z);
      const rotunda = new THREE.Mesh(
        this.getOrCreateGeo('lm-mall-rotunda', () => new THREE.CylinderGeometry(3.15, 3.45, 7.6, 12)),
        this.mats.sapphireGlass,
      );
      rotunda.position.set(x, 7.4, z);
      const halo = new THREE.Mesh(
        this.getOrCreateGeo('lm-mall-halo', () => new THREE.TorusGeometry(3.35, 0.24, 8, 20)),
        this.mats.goldEmissive,
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.set(x, 11.1, z);
      const crownGem = new THREE.Mesh(
        this.getOrCreateGeo('lm-mall-gem', () => new THREE.OctahedronGeometry(2.1, 0)),
        this.mats.diamond,
      );
      crownGem.position.set(x, 13.8, z);

      const portalMat = this.getOrCreateMat('lm-mall-portal', () =>
        new THREE.MeshStandardMaterial({
          map: this.tex.getBillboardTexture('24K VAULT', 'DIAMOND ATRIUM', '#ffd561'),
          emissive: '#2b1a02',
          emissiveIntensity: 0.35,
          roughness: 0.28,
        }),
      );
      const facadeFaces =
        side > 0
          ? [this.mats.gold, portalMat, this.mats.gold, this.mats.gold, this.mats.gold, this.mats.gold]
          : [portalMat, this.mats.gold, this.mats.gold, this.mats.gold, this.mats.gold, this.mats.gold];
      const facade = new THREE.Mesh(this.boxGeo(0.28, 2.5, 8.6), facadeFaces);
      facade.position.set(side * 8.02, 2.2, z);
      plinth.frustumCulled = collar.frustumCulled = rotunda.frustumCulled = halo.frustumCulled = false;
      crownGem.frustumCulled = facade.frustumCulled = false;
      g.add(plinth, collar, rotunda, halo, crownGem, facade);
    } else if (district === 'club') {
      // VIP Neon Disco Crown Spire + Vertical Laser Fins + Floating Gold Ring
      const stage = new THREE.Mesh(this.boxGeo(6.8, 4.2, 13.8), this.mats.obsidian);
      stage.position.set(x, 2.1, z);
      const spire = new THREE.Mesh(
        this.getOrCreateGeo('lm-club-spire', () => new THREE.CylinderGeometry(1.75, 2.95, 11.8, 8)),
        this.mats.obsidian,
      );
      spire.position.set(x, 10.1, z);

      const neonMagenta = this.getOrCreateMat('lm-club-magenta', () =>
        new THREE.MeshStandardMaterial({ color: '#ff4be0', emissive: '#e016bc', emissiveIntensity: 0.95, roughness: 0.2 }),
      );
      const neonCyan = this.getOrCreateMat('lm-club-cyan', () =>
        new THREE.MeshStandardMaterial({ color: '#64f4ff', emissive: '#14b8d4', emissiveIntensity: 0.9, roughness: 0.2 }),
      );
      const barGeo = this.boxGeo(0.32, 11.2, 0.42);
      for (const dz of [-3.4, -1.1, 1.1, 3.4]) {
        const bar = new THREE.Mesh(barGeo, Math.abs(dz) > 2 ? neonMagenta : neonCyan);
        bar.position.set(x - side * 2.55, 9.6, z + dz);
        bar.frustumCulled = false;
        g.add(bar);
      }

      const crownRing = new THREE.Mesh(
        this.getOrCreateGeo('lm-club-ring', () => new THREE.TorusGeometry(3.1, 0.26, 8, 18)),
        this.mats.goldEmissive,
      );
      crownRing.rotation.x = Math.PI / 2 - 0.16;
      crownRing.position.set(x, 16.4, z);

      const discoTop = new THREE.Mesh(
        this.getOrCreateGeo('lm-club-orb', () => new THREE.IcosahedronGeometry(1.65, 1)),
        this.mats.diamond,
      );
      discoTop.position.set(x, 17.6, z);
      stage.frustumCulled = spire.frustumCulled = crownRing.frustumCulled = discoTop.frustumCulled = false;
      g.add(stage, spire, crownRing, discoTop);
    } else if (district === 'hotel') {
      // 7-Star Royal Palace Crown & Illuminated Water Cascade Facade
      const court = new THREE.Mesh(this.boxGeo(7.0, 5.2, 14.4), this.mats.whitePearl);
      court.position.set(x, 2.6, z);
      const tower = new THREE.Mesh(this.boxGeo(5.2, 10.2, 10.2), this.mats.whitePearl);
      tower.position.set(x, 10.3, z);

      const cascadeMat = this.getOrCreateMat('lm-hotel-cascade', () =>
        new THREE.MeshStandardMaterial({
          color: '#7ef3ff',
          emissive: '#1fa2cc',
          emissiveIntensity: 0.72,
          roughness: 0.12,
          metalness: 0.25,
        }),
      );
      const waterfall = new THREE.Mesh(this.boxGeo(0.28, 11.4, 4.2), cascadeMat);
      waterfall.position.set(x - side * 2.65, 7.6, z);

      const dome = new THREE.Mesh(
        this.getOrCreateGeo('lm-hotel-dome', () => new THREE.SphereGeometry(2.85, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)),
        this.mats.gold,
      );
      dome.position.set(x, 15.3, z);
      const finial = new THREE.Mesh(
        this.getOrCreateGeo('lm-hotel-finial', () => new THREE.ConeGeometry(0.42, 3.2, 8)),
        this.mats.diamond,
      );
      finial.position.set(x, 19.6, z);
      court.frustumCulled = tower.frustumCulled = waterfall.frustumCulled = dome.frustumCulled = finial.frustumCulled = false;
      g.add(court, tower, waterfall, dome, finial);
    } else {
      // Jet District: Air-Traffic Control Radar Tower & Beacon
      const hangarBase = new THREE.Mesh(this.boxGeo(6.4, 3.4, 12.6), this.mats.obsidian);
      hangarBase.position.set(x, 1.7, z);
      const shaft = new THREE.Mesh(
        this.getOrCreateGeo('lm-jet-shaft', () => new THREE.CylinderGeometry(1.15, 1.85, 11.4, 8)),
        this.mats.whitePearl,
      );
      shaft.position.set(x, 9.1, z);
      const cab = new THREE.Mesh(
        this.getOrCreateGeo('lm-jet-cab', () => new THREE.CylinderGeometry(3.35, 2.45, 2.5, 10)),
        this.mats.sapphireGlass,
      );
      cab.position.set(x, 15.6, z);
      const deckRing = new THREE.Mesh(
        this.getOrCreateGeo('lm-jet-deck', () => new THREE.CylinderGeometry(3.65, 3.65, 0.35, 10)),
        this.mats.gold,
      );
      deckRing.position.set(x, 16.95, z);
      const radarMast = new THREE.Mesh(
        this.getOrCreateGeo('lm-jet-mast', () => new THREE.CylinderGeometry(0.18, 0.24, 2.8, 6)),
        this.mats.gold,
      );
      radarMast.position.set(x, 18.4, z);
      const radarDish = new THREE.Mesh(this.boxGeo(2.8, 0.65, 0.26), this.mats.goldEmissive);
      radarDish.position.set(x, 19.6, z);
      radarDish.rotation.y = side * 0.45;
      hangarBase.frustumCulled = shaft.frustumCulled = cab.frustumCulled = deckRing.frustumCulled = false;
      radarMast.frustumCulled = radarDish.frustumCulled = false;
      g.add(hangarBase, shaft, cab, deckRing, radarMast, radarDish);
    }

    return g;
  }

  private buildOverheadBillboard(district: DistrictKind, chunkIdx: number): THREE.Group {
    const g = new THREE.Group();
    const pillarGeo = this.getOrCreateGeo('bb-pillar', () => new THREE.CylinderGeometry(0.24, 0.3, 11.4, 8));
    for (const s of [-1, 1]) {
      const pillar = new THREE.Mesh(pillarGeo, this.mats.gold);
      pillar.position.set(s * 5.3, 5.7, -18);
      pillar.frustumCulled = false;
      g.add(pillar);
    }

    let boardMat: THREE.MeshStandardMaterial;
    if (chunkIdx % 4 === 1) {
      boardMat = this.mats.ghopCardMat;
    } else {
      const sub =
        district === 'club'
          ? 'NO TAX INSPECTORS ALLOWED INSIDE'
          : 'EVEN ATM MACHINE FAILED TO READ BALANCE';
      boardMat = this.getOrCreateMat(`overhead-bb-${district}-${chunkIdx % 4}`, () =>
        new THREE.MeshStandardMaterial({
          map: this.tex.getBillboardTexture('GHOP GHOP BANK', sub, '#ffd65c'),
          emissive: '#221402',
          emissiveIntensity: 0.22,
          roughness: 0.34,
        }),
      );
    }

    const board = new THREE.Mesh(
      this.getOrCreateGeo('bb-board', () => new THREE.BoxGeometry(8.6, 3.4, 0.35)),
      [
        this.mats.gold,
        this.mats.gold,
        this.mats.gold,
        this.mats.gold,
        boardMat,
        boardMat,
      ],
    );
    board.position.set(0, 11.4, -18);
    board.frustumCulled = true;
    g.add(board);

    const frame = new THREE.Mesh(
      this.getOrCreateGeo('bb-frame', () => new THREE.BoxGeometry(9.0, 3.7, 0.22)),
      this.mats.gold,
    );
    frame.position.set(0, 11.4, -18.08);
    frame.frustumCulled = true;
    g.add(frame);

    const lampGeo = this.getOrCreateGeo('bb-lamp', () => new THREE.CylinderGeometry(0.14, 0.22, 0.28, 8));
    for (const sx of [-2.4, 0, 2.4]) {
      const lamp = new THREE.Mesh(lampGeo, this.mats.goldEmissive);
      lamp.position.set(sx, 13.35, -17.45);
      lamp.rotation.x = 0.55;
      lamp.frustumCulled = true;
      g.add(lamp);
    }

    return g;
  }

  /** Sleek overhead luxury metro/neon gantry at yBottom >= 10.16m (clears Jetpack cruising) for strong speed parallax */
  private buildOverheadMetroArch(district: DistrictKind): THREE.Group {
    const g = new THREE.Group();
    const pillarGeo = this.getOrCreateGeo('metro-pillar', () => new THREE.CylinderGeometry(0.22, 0.28, 10.6, 8));
    for (const s of [-1, 1]) {
      const pillar = new THREE.Mesh(pillarGeo, this.mats.obsidian);
      pillar.position.set(s * 5.35, 5.3, -18);
      pillar.frustumCulled = false;
      g.add(pillar);
    }

    const span = new THREE.Mesh(this.boxGeo(11.4, 0.72, 1.35), this.mats.obsidian);
    span.position.set(0, 10.6, -18);
    span.frustumCulled = false;

    const accentHex =
      district === 'club' ? '#ff64e3' : district === 'hotel' ? '#70eeff' : '#ffd55a';
    const stripMat = this.getOrCreateMat(`metro-strip-${accentHex}`, () =>
      new THREE.MeshStandardMaterial({
        color: accentHex,
        emissive: accentHex,
        emissiveIntensity: 0.9,
        roughness: 0.2,
      }),
    );
    const neonStrip = new THREE.Mesh(this.boxGeo(10.8, 0.16, 1.42), stripMat);
    neonStrip.position.set(0, 10.24, -18);
    neonStrip.frustumCulled = false;

    const topTrim = new THREE.Mesh(this.boxGeo(11.5, 0.14, 1.42), this.mats.gold);
    topTrim.position.set(0, 11.0, -18);
    topTrim.frustumCulled = false;

    g.add(span, neonStrip, topTrim);
    return g;
  }

  /**
   * High-vaulted Bandra-Worli Sea-Link Neon Tunnel architecture.
   * Longitudinal 36m meshes use 16 depth segments so applyWorldBend curves walls/canopy in exact lockstep with the road.
   * Crown arch inner bottom sits at ~12.9m to guarantee 100% clearance for both bus rooftops and Jetpack camera height.
   */
  private buildSeaLinkTunnelTile(
    chunkIdx: number,
    stage: 'entry' | 'mid' | 'exit' = 'mid',
  ): THREE.Group {
    const g = new THREE.Group();

    const wallMat = this.getOrCreateMat(
      'tunnel-wall-slate',
      () =>
        new THREE.MeshStandardMaterial({
          color: '#101b30',
          metalness: 0.36,
          roughness: 0.54,
          envMapIntensity: 0.65,
        }),
      2.2,
      0.46,
    );
    const canopyMat = this.getOrCreateMat('tunnel-canopy-navy', () =>
      new THREE.MeshStandardMaterial({
        color: '#081224',
        emissive: '#05152c',
        emissiveIntensity: 0.32,
        metalness: 0.44,
        roughness: 0.42,
        envMapIntensity: 0.72,
        side: THREE.BackSide,
      }),
    );
    const cyanRailMat = this.getOrCreateMat('tunnel-neon-cyan', () =>
      new THREE.MeshStandardMaterial({
        color: '#6df6ff',
        emissive: '#1cc8e8',
        emissiveIntensity: 1.08,
        roughness: 0.18,
      }),
    );
    const goldRailMat = this.getOrCreateMat('tunnel-neon-gold', () =>
      new THREE.MeshStandardMaterial({
        color: '#ffe078',
        emissive: '#d69012',
        emissiveIntensity: 0.88,
        roughness: 0.22,
      }),
    );
    const subseaGlassMat = this.getOrCreateMat('tunnel-subsea-glass', () =>
      new THREE.MeshStandardMaterial({
        color: '#0c436b',
        emissive: '#1378b5',
        emissiveIntensity: 0.62,
        metalness: 0.25,
        roughness: 0.12,
        envMapIntensity: 1.2,
      }),
    );

    const wallGeo = this.getOrCreateGeo('tunnel-side-wall', () => new THREE.BoxGeometry(0.95, 7.2, 36, 1, 1, 16));
    const lowerRailGeo = this.getOrCreateGeo('tunnel-rail-lower', () => new THREE.BoxGeometry(0.14, 0.18, 35.8, 1, 1, 16));
    const upperRailGeo = this.getOrCreateGeo('tunnel-rail-upper', () => new THREE.BoxGeometry(0.16, 0.18, 35.8, 1, 1, 16));
    const vaultShellGeo = this.getOrCreateGeo('tunnel-vault-shell', () => {
      // Semicircular upper shell rotated so cylinder axis aligns with Z (16 depth segments for world bend)
      const cyl = new THREE.CylinderGeometry(6.62, 6.62, 36, 22, 16, true, Math.PI * 0.5, Math.PI);
      cyl.rotateX(Math.PI / 2);
      return cyl;
    });
    const viewportGlassGeo = this.boxGeo(0.12, 2.2, 5.4);
    const viewportFrameGeo = this.boxGeo(0.16, 2.48, 5.7);
    const viewportMullionGeo = this.boxGeo(0.18, 2.3, 0.18);

    for (const s of [-1, 1] as const) {
      const wall = new THREE.Mesh(wallGeo, wallMat);
      wall.position.set(s * 6.42, 3.6, -18);
      wall.frustumCulled = false;

      const cyanRail = new THREE.Mesh(lowerRailGeo, cyanRailMat);
      cyanRail.position.set(s * 5.88, 1.48, -18);
      cyanRail.frustumCulled = false;

      const goldRail = new THREE.Mesh(upperRailGeo, goldRailMat);
      goldRail.position.set(s * 5.88, 5.05, -18);
      goldRail.frustumCulled = false;

      g.add(wall, cyanRail, goldRail);

      // Luminous Arabian Sea underwater acoustic viewports with gold mullions
      for (const vz of [-9, -18, -27]) {
        const frame = new THREE.Mesh(viewportFrameGeo, this.mats.gold);
        frame.position.set(s * 5.92, 3.25, vz);
        frame.frustumCulled = false;
        const pane = new THREE.Mesh(viewportGlassGeo, subseaGlassMat);
        pane.position.set(s * 5.88, 3.25, vz);
        pane.frustumCulled = false;
        const mullion = new THREE.Mesh(viewportMullionGeo, this.mats.gold);
        mullion.position.set(s * 5.85, 3.25, vz);
        mullion.frustumCulled = false;
        g.add(frame, pane, mullion);
      }
    }

    // Continuous seamless vaulted tunnel roof shell (meets 7.2m side walls at y=6.8m, crown at y=13.42m)
    const vaultGeo =
      stage === 'mid'
        ? vaultShellGeo
        : this.getOrCreateGeo('tunnel-vault-shell-half', () => {
            const cyl = new THREE.CylinderGeometry(6.62, 6.62, 21, 22, 10, true, Math.PI * 0.5, Math.PI);
            cyl.rotateX(Math.PI / 2);
            return cyl;
          });
    const vaultShell = new THREE.Mesh(vaultGeo, canopyMat);
    vaultShell.position.set(0, 6.8, stage === 'entry' ? -25.5 : stage === 'exit' ? -10.5 : -18);
    vaultShell.frustumCulled = false;

    const ceilingSpineGeo =
      stage === 'mid'
        ? this.getOrCreateGeo('tunnel-ceiling-spine', () => new THREE.BoxGeometry(0.76, 0.14, 35.8, 1, 1, 16))
        : this.getOrCreateGeo('tunnel-ceiling-spine-half', () => new THREE.BoxGeometry(0.76, 0.14, 20.8, 1, 1, 10));
    const ceilingSpine = new THREE.Mesh(ceilingSpineGeo, cyanRailMat);
    ceilingSpine.position.set(0, 13.26, stage === 'entry' ? -25.5 : stage === 'exit' ? -10.5 : -18);
    ceilingSpine.frustumCulled = false;
    g.add(vaultShell, ceilingSpine);

    // 4 Vaulted structural ribs + glowing inner tracer arches + curb markers per 36m tile
    const pilasterGeo = this.boxGeo(0.56, 7.1, 0.84);
    const archGeo = this.getOrCreateGeo('tunnel-arch-rib', () => new THREE.TorusGeometry(6.5, 0.34, 8, 22, Math.PI));
    const tracerGeo = this.getOrCreateGeo('tunnel-arch-tracer', () => new THREE.TorusGeometry(6.14, 0.1, 6, 22, Math.PI));
    const curbLampGeo = this.boxGeo(0.24, 0.18, 0.9);

    for (const rz of [-4.5, -13.5, -22.5, -31.5]) {
      for (const s of [-1, 1] as const) {
        const pilaster = new THREE.Mesh(pilasterGeo, this.mats.obsidian);
        pilaster.position.set(s * 6.08, 3.55, rz);
        pilaster.frustumCulled = false;

        const curbLamp = new THREE.Mesh(curbLampGeo, goldRailMat);
        curbLamp.position.set(s * 5.05, 0.22, rz);
        curbLamp.frustumCulled = false;
        g.add(pilaster, curbLamp);
      }

      const arch = new THREE.Mesh(archGeo, this.mats.obsidian);
      arch.position.set(0, 6.8, rz);
      arch.frustumCulled = false;

      const tracer = new THREE.Mesh(tracerGeo, Math.round(Math.abs(rz)) % 2 === 0 ? goldRailMat : cyanRailMat);
      tracer.position.set(0, 6.8, rz);
      tracer.frustumCulled = false;
      g.add(arch, tracer);
    }

    if (stage === 'entry') {
      g.add(this.buildTunnelPortalFacade('tunnel', 'entry', wallMat, cyanRailMat, goldRailMat));
      g.add(this.buildTunnelSkylightLouvers('tunnel', 'entry', this.mats.obsidian, cyanRailMat));
    } else if (stage === 'exit') {
      g.add(this.buildTunnelSkylightLouvers('tunnel', 'exit', this.mats.obsidian, goldRailMat));
      g.add(this.buildTunnelPortalFacade('tunnel', 'exit', wallMat, goldRailMat, cyanRailMat));
    } else if (chunkIdx % 2 === 0) {
      const signMat = this.getOrCreateMat('tunnel-overhead-banner', () =>
        new THREE.MeshStandardMaterial({
          map: this.tex.getBillboardTexture('BANDRA-WORLI SEA-LINK', 'VIP EXPRESS TUNNEL • ZERO TOLL', '#64f4ff'),
          emissive: '#0c2a42',
          emissiveIntensity: 0.42,
          roughness: 0.28,
        }),
      );
      const banner = new THREE.Mesh(this.boxGeo(7.6, 1.08, 0.28), [
        this.mats.gold,
        this.mats.gold,
        this.mats.gold,
        this.mats.gold,
        signMat,
        signMat,
      ]);
      banner.position.set(0, 12.64, -18);
      banner.frustumCulled = false;
      g.add(banner);
    }

    return g;
  }

  /**
   * Bandra-Worli Undersea Express (10 tiles / 360m):
   * Deep sapphire-aqua glass aquarium tube with glowing arched water ribs, floor chevrons,
   * and sculpted portal mouths that blend smoothly out of Mumbai's coastal road.
   */
  private buildUnderseaTunnelTile(
    chunkIdx: number,
    stage: 'entry' | 'mid' | 'exit',
  ): THREE.Group {
    const g = new THREE.Group();

    const frameMat = this.getOrCreateMat(
      'undersea-frame-steel',
      () =>
        new THREE.MeshStandardMaterial({
          color: '#07223a',
          metalness: 0.56,
          roughness: 0.36,
          envMapIntensity: 0.9,
        }),
      2.2,
      0.46,
    );
    const aquariumMat = this.getOrCreateMat('undersea-aquarium-glass', () =>
      new THREE.MeshStandardMaterial({
        color: '#095a88',
        emissive: '#1095d8',
        emissiveIntensity: 0.78,
        metalness: 0.18,
        roughness: 0.10,
        envMapIntensity: 1.35,
      }),
    );
    const canopyMat = this.getOrCreateMat('undersea-canopy-glass', () =>
      new THREE.MeshStandardMaterial({
        color: '#053152',
        emissive: '#084e7c',
        emissiveIntensity: 0.52,
        metalness: 0.28,
        roughness: 0.20,
        side: THREE.BackSide,
      }),
    );
    const aquaNeonMat = this.getOrCreateMat('undersea-neon-aqua', () =>
      new THREE.MeshStandardMaterial({
        color: '#7efcff',
        emissive: '#15dcff',
        emissiveIntensity: 1.24,
        roughness: 0.14,
      }),
    );
    const deepGlowMat = this.getOrCreateMat('undersea-deep-stripe', () =>
      new THREE.MeshStandardMaterial({
        color: '#46a8ff',
        emissive: '#1472e8',
        emissiveIntensity: 0.95,
        roughness: 0.2,
      }),
    );

    const wallGeo = this.getOrCreateGeo('tunnel-side-wall', () => new THREE.BoxGeometry(0.95, 7.2, 36, 1, 1, 16));
    const lowerRailGeo = this.getOrCreateGeo('tunnel-rail-lower', () => new THREE.BoxGeometry(0.14, 0.18, 35.8, 1, 1, 16));
    const upperRailGeo = this.getOrCreateGeo('tunnel-rail-upper', () => new THREE.BoxGeometry(0.16, 0.18, 35.8, 1, 1, 16));
    const glassBandGeo = this.getOrCreateGeo('undersea-glass-band', () => new THREE.BoxGeometry(0.12, 4.6, 35.6, 1, 1, 16));

    for (const s of [-1, 1] as const) {
      const baseWall = new THREE.Mesh(wallGeo, frameMat);
      baseWall.position.set(s * 6.46, 3.6, -18);
      baseWall.frustumCulled = false;

      const glassBand = new THREE.Mesh(glassBandGeo, aquariumMat);
      glassBand.position.set(s * 5.95, 3.8, -18);
      glassBand.frustumCulled = false;

      const floorRail = new THREE.Mesh(lowerRailGeo, aquaNeonMat);
      floorRail.position.set(s * 5.84, 0.85, -18);
      floorRail.frustumCulled = false;

      const upperRail = new THREE.Mesh(upperRailGeo, deepGlowMat);
      upperRail.position.set(s * 5.84, 6.2, -18);
      upperRail.frustumCulled = false;

      g.add(baseWall, glassBand, floorRail, upperRail);
    }

    const vaultGeo =
      stage === 'mid'
        ? this.getOrCreateGeo('tunnel-vault-shell', () => {
            const cyl = new THREE.CylinderGeometry(6.62, 6.62, 36, 22, 16, true, Math.PI * 0.5, Math.PI);
            cyl.rotateX(Math.PI / 2);
            return cyl;
          })
        : this.getOrCreateGeo('tunnel-vault-shell-half', () => {
            const cyl = new THREE.CylinderGeometry(6.62, 6.62, 21, 22, 10, true, Math.PI * 0.5, Math.PI);
            cyl.rotateX(Math.PI / 2);
            return cyl;
          });
    const vaultShell = new THREE.Mesh(vaultGeo, canopyMat);
    vaultShell.position.set(0, 6.8, stage === 'entry' ? -25.5 : stage === 'exit' ? -10.5 : -18);
    vaultShell.frustumCulled = false;

    const spineGeo =
      stage === 'mid'
        ? this.getOrCreateGeo('tunnel-ceiling-spine', () => new THREE.BoxGeometry(0.76, 0.14, 35.8, 1, 1, 16))
        : this.getOrCreateGeo('tunnel-ceiling-spine-half', () => new THREE.BoxGeometry(0.76, 0.14, 20.8, 1, 1, 10));
    const spine = new THREE.Mesh(spineGeo, aquaNeonMat);
    spine.position.set(0, 13.26, stage === 'entry' ? -25.5 : stage === 'exit' ? -10.5 : -18);
    spine.frustumCulled = false;
    g.add(vaultShell, spine);

    const archGeo = this.getOrCreateGeo('tunnel-arch-rib', () => new THREE.TorusGeometry(6.5, 0.34, 8, 22, Math.PI));
    const tracerGeo = this.getOrCreateGeo('tunnel-arch-tracer', () => new THREE.TorusGeometry(6.14, 0.1, 6, 22, Math.PI));
    const ribPierGeo = this.boxGeo(0.52, 7.1, 0.68);
    const floorStripGeo = this.boxGeo(0.28, 0.08, 1.8);

    for (const rz of [-3.5, -10.5, -17.5, -24.5, -31.5]) {
      for (const s of [-1, 1] as const) {
        const pier = new THREE.Mesh(ribPierGeo, frameMat);
        pier.position.set(s * 6.02, 3.55, rz);
        pier.frustumCulled = false;
        const floorStrip = new THREE.Mesh(floorStripGeo, aquaNeonMat);
        floorStrip.position.set(s * 4.9, 0.08, rz);
        floorStrip.frustumCulled = false;
        g.add(pier, floorStrip);
      }
      const arch = new THREE.Mesh(archGeo, frameMat);
      arch.position.set(0, 6.8, rz);
      arch.frustumCulled = false;
      const tracer = new THREE.Mesh(tracerGeo, Math.round(Math.abs(rz)) % 2 === 0 ? deepGlowMat : aquaNeonMat);
      tracer.position.set(0, 6.8, rz);
      tracer.frustumCulled = false;
      g.add(arch, tracer);
    }

    if (stage === 'entry') {
      g.add(this.buildTunnelPortalFacade('undersea', 'entry', frameMat, aquaNeonMat, deepGlowMat));
      g.add(this.buildTunnelSkylightLouvers('undersea', 'entry', frameMat, aquaNeonMat));
    } else if (stage === 'exit') {
      g.add(this.buildTunnelSkylightLouvers('undersea', 'exit', frameMat, aquaNeonMat));
      g.add(this.buildTunnelPortalFacade('undersea', 'exit', frameMat, this.mats.gold, aquaNeonMat));
    } else if (chunkIdx % 2 === 0) {
      const signMat = this.getOrCreateMat('undersea-banner-mat', () =>
        new THREE.MeshStandardMaterial({
          map: this.tex.getBillboardTexture('UNDERSEA EXPRESS', 'HIGH-SPEED GLASS TUBE • WATCH TRACKS', '#4ef4ff'),
          emissive: '#083a56',
          emissiveIntensity: 0.48,
          roughness: 0.24,
        }),
      );
      const banner = new THREE.Mesh(this.boxGeo(7.6, 1.08, 0.28), [
        aquaNeonMat,
        aquaNeonMat,
        aquaNeonMat,
        aquaNeonMat,
        signMat,
        signMat,
      ]);
      banner.position.set(0, 12.64, -18);
      banner.frustumCulled = false;
      g.add(banner);
    }

    return g;
  }

  /**
   * CST Heritage Metro Vault (12 tiles / 432m):
   * Warm amber-brass arched terracotta brick cathedral with vintage station stripes,
   * ribbed Victorian piers, and golden globe lamps framing multi-car roof-run trains.
   */
  private buildMetroTunnelTile(
    chunkIdx: number,
    stage: 'entry' | 'mid' | 'exit',
  ): THREE.Group {
    const g = new THREE.Group();

    const brickMat = this.getOrCreateMat(
      'metro-wall-terracotta',
      () =>
        new THREE.MeshStandardMaterial({
          color: '#5a2b20',
          metalness: 0.14,
          roughness: 0.78,
          envMapIntensity: 0.45,
        }),
      2.2,
      0.46,
    );
    const stoneTrimMat = this.getOrCreateMat('metro-stone-cream', () =>
      new THREE.MeshStandardMaterial({
        color: '#d9be94',
        metalness: 0.18,
        roughness: 0.62,
      }),
    );
    const canopyMat = this.getOrCreateMat('metro-vault-canopy', () =>
      new THREE.MeshStandardMaterial({
        color: '#2c1610',
        emissive: '#22100a',
        emissiveIntensity: 0.36,
        metalness: 0.22,
        roughness: 0.68,
        side: THREE.BackSide,
      }),
    );
    const amberLampMat = this.getOrCreateMat('metro-amber-lamp', () =>
      new THREE.MeshStandardMaterial({
        color: '#ffe296',
        emissive: '#f59e1b',
        emissiveIntensity: 1.25,
        roughness: 0.18,
      }),
    );
    const brassMat = this.getOrCreateMat('metro-brass-trim', () =>
      new THREE.MeshStandardMaterial({
        color: '#c9943a',
        emissive: '#3d2404',
        emissiveIntensity: 0.24,
        metalness: 0.72,
        roughness: 0.28,
      }),
    );

    const wallGeo = this.getOrCreateGeo('tunnel-side-wall', () => new THREE.BoxGeometry(0.95, 7.2, 36, 1, 1, 16));
    const lowerRailGeo = this.getOrCreateGeo('tunnel-rail-lower', () => new THREE.BoxGeometry(0.14, 0.18, 35.8, 1, 1, 16));
    const upperRailGeo = this.getOrCreateGeo('tunnel-rail-upper', () => new THREE.BoxGeometry(0.16, 0.18, 35.8, 1, 1, 16));
    const dadoBandGeo = this.getOrCreateGeo('metro-dado-band', () => new THREE.BoxGeometry(0.14, 1.5, 35.8, 1, 1, 16));

    for (const s of [-1, 1] as const) {
      const wall = new THREE.Mesh(wallGeo, brickMat);
      wall.position.set(s * 6.42, 3.6, -18);
      wall.frustumCulled = false;

      const dado = new THREE.Mesh(dadoBandGeo, stoneTrimMat);
      dado.position.set(s * 5.92, 0.9, -18);
      dado.frustumCulled = false;

      const safetyStripe = new THREE.Mesh(lowerRailGeo, amberLampMat);
      safetyStripe.position.set(s * 5.82, 1.72, -18);
      safetyStripe.frustumCulled = false;

      const brassCornice = new THREE.Mesh(upperRailGeo, brassMat);
      brassCornice.position.set(s * 5.84, 6.45, -18);
      brassCornice.frustumCulled = false;

      g.add(wall, dado, safetyStripe, brassCornice);
    }

    const vaultGeo =
      stage === 'mid'
        ? this.getOrCreateGeo('tunnel-vault-shell', () => {
            const cyl = new THREE.CylinderGeometry(6.62, 6.62, 36, 22, 16, true, Math.PI * 0.5, Math.PI);
            cyl.rotateX(Math.PI / 2);
            return cyl;
          })
        : this.getOrCreateGeo('tunnel-vault-shell-half', () => {
            const cyl = new THREE.CylinderGeometry(6.62, 6.62, 21, 22, 10, true, Math.PI * 0.5, Math.PI);
            cyl.rotateX(Math.PI / 2);
            return cyl;
          });
    const vaultShell = new THREE.Mesh(vaultGeo, canopyMat);
    vaultShell.position.set(0, 6.8, stage === 'entry' ? -25.5 : stage === 'exit' ? -10.5 : -18);
    vaultShell.frustumCulled = false;

    const spineGeo =
      stage === 'mid'
        ? this.getOrCreateGeo('tunnel-ceiling-spine', () => new THREE.BoxGeometry(0.76, 0.14, 35.8, 1, 1, 16))
        : this.getOrCreateGeo('tunnel-ceiling-spine-half', () => new THREE.BoxGeometry(0.76, 0.14, 20.8, 1, 1, 10));
    const spine = new THREE.Mesh(spineGeo, amberLampMat);
    spine.position.set(0, 13.26, stage === 'entry' ? -25.5 : stage === 'exit' ? -10.5 : -18);
    spine.frustumCulled = false;
    g.add(vaultShell, spine);

    const archGeo = this.getOrCreateGeo('tunnel-arch-rib', () => new THREE.TorusGeometry(6.5, 0.34, 8, 22, Math.PI));
    const tracerGeo = this.getOrCreateGeo('tunnel-arch-tracer', () => new THREE.TorusGeometry(6.14, 0.1, 6, 22, Math.PI));
    const columnGeo = this.boxGeo(0.68, 7.1, 0.96);
    const globeGeo = this.getOrCreateGeo('metro-globe-lamp', () => new THREE.SphereGeometry(0.32, 10, 8));

    for (const rz of [-4.5, -13.5, -22.5, -31.5]) {
      for (const s of [-1, 1] as const) {
        const col = new THREE.Mesh(columnGeo, stoneTrimMat);
        col.position.set(s * 6.02, 3.55, rz);
        col.frustumCulled = false;

        const sconce = new THREE.Mesh(globeGeo, amberLampMat);
        sconce.position.set(s * 5.65, 4.3, rz);
        sconce.frustumCulled = false;
        g.add(col, sconce);
      }
      const arch = new THREE.Mesh(archGeo, stoneTrimMat);
      arch.position.set(0, 6.8, rz);
      arch.frustumCulled = false;
      const tracer = new THREE.Mesh(tracerGeo, brassMat);
      tracer.position.set(0, 6.8, rz);
      tracer.frustumCulled = false;
      g.add(arch, tracer);
    }

    if (stage === 'entry') {
      g.add(this.buildTunnelPortalFacade('metro', 'entry', stoneTrimMat, amberLampMat, brassMat));
      g.add(this.buildTunnelSkylightLouvers('metro', 'entry', brickMat, amberLampMat));
    } else if (stage === 'exit') {
      g.add(this.buildTunnelSkylightLouvers('metro', 'exit', brickMat, amberLampMat));
      g.add(this.buildTunnelPortalFacade('metro', 'exit', stoneTrimMat, amberLampMat, brassMat));
    } else if (chunkIdx % 2 === 0) {
      const signMat = this.getOrCreateMat('metro-banner-mat', () =>
        new THREE.MeshStandardMaterial({
          map: this.tex.getBillboardTexture('CST METRO VAULT', 'HERITAGE LINE • ROOFTOP EXPRESS', '#ffcf5c'),
          emissive: '#382008',
          emissiveIntensity: 0.44,
          roughness: 0.28,
        }),
      );
      const banner = new THREE.Mesh(this.boxGeo(7.6, 1.08, 0.28), [
        brassMat,
        brassMat,
        brassMat,
        brassMat,
        signMat,
        signMat,
      ]);
      banner.position.set(0, 12.64, -18);
      banner.frustumCulled = false;
      g.add(banner);
    }

    // Decorative StationPlatform raised side curbs & animated closing barrier gates (clear of all 3 lanes)
    const barrierArms: THREE.Object3D[] = [];
    const platformCurbGeo = this.getOrCreateGeo('metro-platform-curb', () => new THREE.BoxGeometry(1.55, 0.34, 35.6));
    const tactileStripeGeo = this.getOrCreateGeo('metro-tactile-stripe', () => new THREE.BoxGeometry(0.18, 0.04, 35.6));
    const gatePostGeo = this.getOrCreateGeo('metro-gate-post', () => new THREE.BoxGeometry(0.24, 1.35, 0.24));
    const gateArmGeo = this.getOrCreateGeo('metro-gate-arm', () => new THREE.BoxGeometry(1.45, 0.14, 0.1));
    const platformMat = this.getOrCreateMat('metro-platform-granite', () =>
      applyWorldBend(new THREE.MeshStandardMaterial({ color: '#2b2530', roughness: 0.72, metalness: 0.18 })),
    );
    const gateMat = this.getOrCreateMat('metro-gate-stripe', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#ffbf40',
          emissive: '#ff8a1f',
          emissiveIntensity: 0.42,
          roughness: 0.32,
          metalness: 0.25,
        }),
      ),
    );
    for (const s of [-1, 1] as const) {
      const curb = new THREE.Mesh(platformCurbGeo, platformMat);
      curb.position.set(s * 5.18, 0.17, -18);
      curb.frustumCulled = false;
      const stripe = new THREE.Mesh(tactileStripeGeo, amberLampMat);
      stripe.position.set(s * 4.5, 0.35, -18);
      stripe.frustumCulled = false;
      g.add(curb, stripe);

      // Decorative closing barrier gates at station entry/mid bays (purely visual cue outside playable lanes)
      if (stage === 'entry' || stage === 'exit' || chunkIdx % 2 === 0) {
        const gz = stage === 'entry' ? -10.5 : stage === 'exit' ? -25.5 : -18;
        const post = new THREE.Mesh(gatePostGeo, brassMat);
        post.position.set(s * 5.38, 0.68, gz);
        post.frustumCulled = false;
        const pivot = new THREE.Group();
        pivot.position.set(s * 5.26, 1.18, gz);
        pivot.userData.side = s;
        const arm = new THREE.Mesh(gateArmGeo, gateMat);
        arm.position.set(-s * 0.72, 0, 0);
        arm.frustumCulled = false;
        pivot.add(arm);
        g.add(post, pivot);
        barrierArms.push(pivot);
      }
    }
    if (barrierArms.length > 0) {
      g.userData.barrierArms = barrierArms;
    }

    return g;
  }

  /**
   * Advances shared animated portal haze, light-shaft shimmer, and beacon glow uniforms
   * with zero per-frame allocations.
   */
  updatePortalAtmosphere(elapsedTime: number): void {
    this.portalTimeUniform.value = elapsedTime;
  }

  private getTunnelAtmosphereColors(tunnelKind: 'tunnel' | 'undersea' | 'metro'): {
    mistHex: string;
    entryRayHex: string;
    exitRayHex: string;
    signalPrimaryHex: string;
    signalSecondaryHex: string;
  } {
    if (tunnelKind === 'undersea') {
      return {
        mistHex: '#18d8ff',
        entryRayHex: '#5ef6ff',
        exitRayHex: '#ffe9b8',
        signalPrimaryHex: '#2ef2ff',
        signalSecondaryHex: '#4fa8ff',
      };
    }
    if (tunnelKind === 'metro') {
      return {
        mistHex: '#ffaa4a',
        entryRayHex: '#ffd282',
        exitRayHex: '#fff2cc',
        signalPrimaryHex: '#ffbf40',
        signalSecondaryHex: '#3be898',
      };
    }
    return {
      mistHex: '#38d2ff',
      entryRayHex: '#7ef0ff',
      exitRayHex: '#ffe8ad',
      signalPrimaryHex: '#58f2ff',
      signalSecondaryHex: '#ffd452',
    };
  }

  /**
   * Soft curved atmospheric fog veil anchored around the tunnel mouth.
   * Keeps the center driving sightline crystal clear while wrapping the arch,
   * piers, and lower road shoulders in drifting illuminated mist for deep 3D depth cues.
   */
  private getOrCreatePortalMistMaterial(
    key: string,
    colorHex: string,
    maxOpacity: number,
    phaseOffset: number,
  ): THREE.ShaderMaterial {
    const existing = this.cachedShaderMats.get(key);
    if (existing) return existing;

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uOpacity: { value: maxOpacity },
        uPhase: { value: phaseOffset },
        uPortalTime: this.portalTimeUniform,
        uWorldBendY: worldBendUniforms.uWorldBendY,
        uWorldBendX: worldBendUniforms.uWorldBendX,
      },
      vertexShader: `
        uniform float uWorldBendY;
        uniform float uWorldBendX;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 bentWorldPos = modelMatrix * vec4(position, 1.0);
          float distAhead = max(0.0, -bentWorldPos.z);
          float distSq = distAhead * distAhead;
          bentWorldPos.y += uWorldBendY * distSq;
          bentWorldPos.x += uWorldBendX * distSq * 0.45;
          gl_Position = projectionMatrix * viewMatrix * bentWorldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uPhase;
        uniform float uPortalTime;
        varying vec2 vUv;
        void main() {
          vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);
          float radial = length(vec2(p.x * 0.92, max(0.0, p.y - 0.28) * 1.15));
          // Keep the center runner sightline clear; concentrate atmospheric glow along arch & shoulders
          float archBand = smoothstep(0.46, 0.92, radial) * (1.0 - smoothstep(0.95, 1.18, radial));
          float floorMist = (1.0 - smoothstep(0.0, 0.28, vUv.y)) * smoothstep(0.26, 0.90, abs(p.x));
          float crownMist = smoothstep(0.68, 0.98, vUv.y) * (1.0 - smoothstep(0.76, 1.05, abs(p.x)));
          float edgeMask = max(archBand, max(floorMist * 0.16, crownMist * 0.45));

          // Soft drifting horizontal fog wisps
          float wispA = sin(vUv.x * 9.0 + uPortalTime * 0.55 + uPhase) * 0.5 + 0.5;
          float wispB = cos(vUv.y * 7.5 - uPortalTime * 0.42 + uPhase * 1.7 + vUv.x * 3.0) * 0.5 + 0.5;
          float wisp = mix(0.62, 1.18, wispA * 0.55 + wispB * 0.45);
          float breathe = 0.88 + 0.12 * sin(uPortalTime * 1.15 + uPhase);

          // Softly fade right at quad borders to avoid visible card edges
          float borderFade = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.92, 1.0, vUv.x))
            * smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));

          float alpha = edgeMask * wisp * breathe * borderFade * uOpacity;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(uColor * (0.9 + 0.25 * wispA), alpha);
        }
      `,
    });
    this.cachedShaderMats.set(key, mat);
    return mat;
  }

  /**
   * Volumetric angled light-shaft plane slanting through skylight louver openings.
   */
  private getOrCreateLightShaftMaterial(
    key: string,
    colorHex: string,
    maxOpacity: number,
  ): THREE.ShaderMaterial {
    const existing = this.cachedShaderMats.get(key);
    if (existing) return existing;

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uOpacity: { value: maxOpacity },
        uPortalTime: this.portalTimeUniform,
        uWorldBendY: worldBendUniforms.uWorldBendY,
        uWorldBendX: worldBendUniforms.uWorldBendX,
      },
      vertexShader: `
        uniform float uWorldBendY;
        uniform float uWorldBendX;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 bentWorldPos = modelMatrix * vec4(position, 1.0);
          float distAhead = max(0.0, -bentWorldPos.z);
          float distSq = distAhead * distAhead;
          bentWorldPos.y += uWorldBendY * distSq;
          bentWorldPos.x += uWorldBendX * distSq * 0.45;
          gl_Position = projectionMatrix * viewMatrix * bentWorldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uPortalTime;
        varying vec2 vUv;
        void main() {
          float along = smoothstep(0.0, 0.25, vUv.y) * pow(vUv.y, 0.55);
          float across = sin(vUv.x * 3.14159265);
          across = across * across;
          float dust = 0.78 + 0.22 * sin(vUv.y * 14.0 - uPortalTime * 1.4 + vUv.x * 6.0);
          float alpha = along * across * dust * uOpacity;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    this.cachedShaderMats.set(key, mat);
    return mat;
  }

  /**
   * Approach tile transition (final 36m before any tunnel):
   * Smoothly tapered retaining wing-walls, progressive catenary light arches,
   * shoulder glow ribbons, chevron guide bars, and an overhead illuminated tunnel sign gantry.
   */
  private buildTunnelApproachTransition(
    tunnelKind: 'tunnel' | 'undersea' | 'metro',
  ): THREE.Group {
    const g = new THREE.Group();
    const meta = TUNNEL_DISPLAY_META[tunnelKind];
    const atmo = this.getTunnelAtmosphereColors(tunnelKind);
    const concreteMat = this.getOrCreateMat(
      `approach-wall-${tunnelKind}`,
      () =>
        new THREE.MeshStandardMaterial({
          color:
            tunnelKind === 'metro' ? '#6c3c2e' : tunnelKind === 'undersea' ? '#0e324d' : '#1b263b',
          metalness: tunnelKind === 'metro' ? 0.14 : 0.34,
          roughness: tunnelKind === 'metro' ? 0.72 : 0.48,
        }),
      2.2,
      0.46,
    );
    const accentMat = this.getOrCreateMat(`approach-accent-${tunnelKind}`, () =>
      new THREE.MeshStandardMaterial({
        color: meta.accentHex,
        emissive: meta.accentHex,
        emissiveIntensity: 1.15,
        roughness: 0.18,
      }),
    );

    // 6 stepped wing-wall segments rising gracefully from curb height (1.0m) -> portal wall height (7.2m)
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const eased = t * t * (3 - 2 * t);
      const h = 1.0 + eased * 6.2;
      const z = -12.8 - i * 4.4;
      const segGeo = this.boxGeo(0.92, h, 4.65);
      const capGeo = this.boxGeo(1.08, 0.24, 4.65);
      for (const s of [-1, 1] as const) {
        const wall = new THREE.Mesh(segGeo, concreteMat);
        wall.position.set(s * 6.42, h * 0.5, z);
        wall.frustumCulled = false;
        const cap = new THREE.Mesh(capGeo, accentMat);
        cap.position.set(s * 6.42, h + 0.08, z);
        cap.frustumCulled = false;
        g.add(wall, cap);
      }
    }

    // Progressive catenary-style approach light arches tightening in rhythm toward the portal mouth
    const catenaryArchGeo = this.getOrCreateGeo(
      'approach-catenary-arch',
      () => new THREE.TorusGeometry(6.48, 0.16, 6, 20, Math.PI),
    );
    const catenaryGlowGeo = this.getOrCreateGeo(
      'approach-catenary-glow',
      () => new THREE.TorusGeometry(6.24, 0.08, 6, 20, Math.PI),
    );
    const catenaryPostGeo = this.boxGeo(0.32, 7.0, 0.34);
    for (const az of [-15.2, -24.0, -30.5, -34.2]) {
      const arch = new THREE.Mesh(catenaryArchGeo, concreteMat);
      arch.position.set(0, 6.8, az);
      arch.frustumCulled = false;
      const glow = new THREE.Mesh(catenaryGlowGeo, accentMat);
      glow.position.set(0, 6.8, az);
      glow.frustumCulled = false;
      g.add(arch, glow);
      for (const s of [-1, 1] as const) {
        const leg = new THREE.Mesh(catenaryPostGeo, concreteMat);
        leg.position.set(s * 6.26, 3.5, az);
        leg.frustumCulled = false;
        g.add(leg);
      }
    }

    // Low atmospheric shoulder glow ribbons pulling eyes smoothly into the misty tunnel mouth
    const shoulderRibbonMat = this.getOrCreateLightShaftMaterial(
      `approach-mist-ribbon-${tunnelKind}`,
      atmo.mistHex,
      0.16,
    );
    const ribbonGeo = this.getOrCreateGeo('approach-mist-ribbon-geo', () => new THREE.PlaneGeometry(24, 1.8));
    for (const s of [-1, 1] as const) {
      const ribbon = new THREE.Mesh(ribbonGeo, shoulderRibbonMat);
      ribbon.position.set(s * 5.65, 1.05, -24.0);
      ribbon.rotation.y = Math.PI * 0.5;
      ribbon.renderOrder = 3;
      ribbon.frustumCulled = false;
      g.add(ribbon);
    }

    // Flush glowing chevron guide bars pulling eyes straight into the tunnel mouth
    const barGeo = this.boxGeo(0.98, 0.06, 0.28);
    for (const cz of [-14, -19.5, -25, -29.5, -33.2, -35.2]) {
      for (const s of [-1, 1] as const) {
        const bar = new THREE.Mesh(barGeo, accentMat);
        bar.position.set(s * 4.2, 0.06, cz);
        bar.rotation.y = s * -0.45;
        bar.frustumCulled = false;
        g.add(bar);
      }
    }

    // Overhead illuminated approach gantry announcing the tunnel name ahead (clears Jetpack cruising)
    const postGeo = this.boxGeo(0.62, 11.2, 0.62);
    for (const s of [-1, 1] as const) {
      const post = new THREE.Mesh(postGeo, concreteMat);
      post.position.set(s * 5.8, 5.6, -19.5);
      post.frustumCulled = false;
      g.add(post);
    }
    const signMat = this.getOrCreateMat(`approach-sign-${tunnelKind}`, () =>
      new THREE.MeshStandardMaterial({
        map: this.tex.getBillboardTexture(meta.title, `AHEAD • ${meta.subtitle}`, meta.accentHex),
        emissive: meta.accentHex,
        emissiveIntensity: 0.30,
        roughness: 0.26,
      }),
    );
    const board = new THREE.Mesh(this.boxGeo(10.8, 1.9, 0.45), [
      accentMat,
      accentMat,
      accentMat,
      accentMat,
      signMat,
      signMat,
    ]);
    board.position.set(0, 11.15, -19.5);
    board.frustumCulled = false;
    g.add(board);

    return g;
  }

  /**
   * Sculpted architectural portal mouth sealing tunnel entry & exit seams cleanly,
   * complete with curved voussoir collar, tiered ambient sconces, suburban rail signal beacons,
   * and layered volumetric mist curtains creating unmistakable subterranean fog depth cues.
   */
  private buildTunnelPortalFacade(
    tunnelKind: 'tunnel' | 'undersea' | 'metro',
    stage: 'entry' | 'exit',
    facadeMat: THREE.Material,
    primaryGlowMat: THREE.Material,
    secondaryGlowMat: THREE.Material,
  ): THREE.Group {
    const g = new THREE.Group();
    const meta = TUNNEL_DISPLAY_META[tunnelKind];
    const atmo = this.getTunnelAtmosphereColors(tunnelKind);
    const zPortal = stage === 'entry' ? -0.4 : -35.6;
    const faceDir = stage === 'entry' ? 1 : -1;

    const signalPrimaryMat = this.getOrCreateMat(`portal-sig-a-${tunnelKind}`, () =>
      new THREE.MeshStandardMaterial({
        color: atmo.signalPrimaryHex,
        emissive: atmo.signalPrimaryHex,
        emissiveIntensity: 1.55,
        roughness: 0.12,
      }),
    );
    const signalSecondaryMat = this.getOrCreateMat(`portal-sig-b-${tunnelKind}`, () =>
      new THREE.MeshStandardMaterial({
        color: atmo.signalSecondaryHex,
        emissive: atmo.signalSecondaryHex,
        emissiveIntensity: 1.45,
        roughness: 0.14,
      }),
    );

    const pierGeo = this.boxGeo(2.35, 13.0, 2.35);
    const beaconGeo = this.boxGeo(0.34, 8.8, 0.30);
    const sconceHousingGeo = this.boxGeo(0.62, 0.42, 0.68);
    const sconceLensGeo = this.boxGeo(0.46, 0.18, 0.52);
    const signalPodGeo = this.getOrCreateGeo('portal-signal-pod', () => new THREE.CylinderGeometry(0.28, 0.28, 0.24, 12));
    const curbMistGeo = this.boxGeo(0.68, 0.34, 3.2);

    for (const s of [-1, 1] as const) {
      const pier = new THREE.Mesh(pierGeo, facadeMat);
      pier.position.set(s * 6.95, 6.5, zPortal);
      pier.frustumCulled = false;

      const beacon = new THREE.Mesh(beaconGeo, primaryGlowMat);
      beacon.position.set(s * 5.74, 4.8, zPortal + faceDir * 1.18);
      beacon.frustumCulled = false;

      const curbGuide = new THREE.Mesh(curbMistGeo, primaryGlowMat);
      curbGuide.position.set(s * 5.38, 0.18, zPortal - faceDir * 0.9);
      curbGuide.frustumCulled = false;
      g.add(pier, beacon, curbGuide);

      // 3 tiered recessed wall-wash ambient sconce pods flanking the mouth
      for (const sy of [2.4, 5.2, 8.0]) {
        const housing = new THREE.Mesh(sconceHousingGeo, this.mats.obsidian);
        housing.position.set(s * 6.26, sy, zPortal + faceDir * 1.28);
        housing.frustumCulled = false;
        const lens = new THREE.Mesh(sconceLensGeo, sy === 5.2 ? secondaryGlowMat : signalPrimaryMat);
        lens.position.set(s * 6.26, sy - 0.12, zPortal + faceDir * 1.32);
        lens.frustumCulled = false;
        g.add(housing, lens);
      }

      // Twin-head Mumbai suburban rail indicator beacons at high clearance (y >= 11.1m)
      const sigBack = new THREE.Mesh(this.boxGeo(0.76, 1.55, 0.34), this.mats.obsidian);
      sigBack.position.set(s * 5.15, 11.2, zPortal + faceDir * 1.28);
      sigBack.frustumCulled = false;
      const topLens = new THREE.Mesh(signalPodGeo, stage === 'exit' ? signalSecondaryMat : signalPrimaryMat);
      topLens.rotation.x = Math.PI * 0.5;
      topLens.position.set(s * 5.15, 11.55, zPortal + faceDir * 1.44);
      topLens.frustumCulled = false;
      const botLens = new THREE.Mesh(signalPodGeo, stage === 'exit' ? signalPrimaryMat : signalSecondaryMat);
      botLens.rotation.x = Math.PI * 0.5;
      botLens.position.set(s * 5.15, 10.85, zPortal + faceDir * 1.44);
      botLens.frustumCulled = false;
      g.add(sigBack, topLens, botLens);
    }

    // Sculpted arched stone/steel voussoir collar framing the curved tunnel opening
    const collarGeo = this.getOrCreateGeo(
      'portal-voussoir-collar',
      () => new THREE.TorusGeometry(6.55, 0.62, 10, 28, Math.PI),
    );
    const haloGeo = this.getOrCreateGeo(
      'portal-halo-ring',
      () => new THREE.TorusGeometry(6.08, 0.16, 8, 28, Math.PI),
    );
    const collar = new THREE.Mesh(collarGeo, facadeMat);
    collar.position.set(0, 6.75, zPortal + faceDir * 0.65);
    collar.frustumCulled = false;
    const halo = new THREE.Mesh(haloGeo, primaryGlowMat);
    halo.position.set(0, 6.75, zPortal + faceDir * 1.04);
    halo.frustumCulled = false;
    g.add(collar, halo);

    // Thick monumental lintel crown + parapet cap framing the top of the vault opening
    const crown = new THREE.Mesh(this.boxGeo(16.6, 2.35, 2.65), facadeMat);
    crown.position.set(0, 12.95, zPortal);
    crown.frustumCulled = false;
    const crownTrim = new THREE.Mesh(this.boxGeo(17.1, 0.36, 2.95), secondaryGlowMat);
    crownTrim.position.set(0, 14.22, zPortal);
    crownTrim.frustumCulled = false;
    g.add(crown, crownTrim);

    // Bold portal mouth marquee sign
    const signKey = `portal-marquee-${tunnelKind}-${stage}`;
    const signMat = this.getOrCreateMat(signKey, () =>
      new THREE.MeshStandardMaterial({
        map: this.tex.getBillboardTexture(
          stage === 'entry' ? meta.title : 'DAYLIGHT EXIT',
          stage === 'entry' ? meta.subtitle : 'MUMBAI SKYLINE AHEAD • BONUS CLEAR!',
          stage === 'entry' ? meta.accentHex : '#ffe066',
        ),
        emissive: stage === 'entry' ? meta.accentHex : '#ffcf54',
        emissiveIntensity: 0.34,
        roughness: 0.22,
      }),
    );
    const marquee = new THREE.Mesh(this.boxGeo(10.8, 1.75, 0.36), [
      primaryGlowMat,
      primaryGlowMat,
      primaryGlowMat,
      primaryGlowMat,
      signMat,
      signMat,
    ]);
    marquee.position.set(0, 12.95, zPortal + faceDir * 1.38);
    marquee.frustumCulled = false;
    g.add(marquee);

    // 3 staggered volumetric fog mist curtains receding into the portal throat for deep 3D depth cues
    const mistPlaneGeo = this.getOrCreateGeo('portal-mist-plane', () => new THREE.PlaneGeometry(13.2, 13.6));
    const mistLayers = [
      { depth: 1.4, opacity: stage === 'exit' ? 0.18 : 0.22, phase: 0.0, color: stage === 'exit' ? atmo.exitRayHex : atmo.mistHex },
      { depth: 5.8, opacity: stage === 'exit' ? 0.14 : 0.16, phase: 1.8, color: atmo.mistHex },
      { depth: 11.4, opacity: 0.10, phase: 3.4, color: atmo.mistHex },
    ];
    for (let i = 0; i < mistLayers.length; i++) {
      const layer = mistLayers[i];
      const mistMat = this.getOrCreatePortalMistMaterial(
        `portal-mist-${tunnelKind}-${stage}-${i}`,
        layer.color,
        layer.opacity,
        layer.phase,
      );
      const curtain = new THREE.Mesh(mistPlaneGeo, mistMat);
      curtain.position.set(0, 6.75, zPortal - faceDir * layer.depth);
      curtain.renderOrder = 4 + i;
      curtain.frustumCulled = false;
      g.add(curtain);
    }

    // Short exit taper wing-walls kept inside the 36m tile boundary (-33.3..-35.9m)
    if (stage === 'exit') {
      for (const s of [-1, 1] as const) {
        const wing = new THREE.Mesh(this.boxGeo(1.0, 2.8, 2.6), facadeMat);
        wing.position.set(s * 6.5, 1.4, -34.6);
        wing.frustumCulled = false;
        const wingCap = new THREE.Mesh(this.boxGeo(1.12, 0.2, 2.6), primaryGlowMat);
        wingCap.position.set(s * 6.5, 2.85, -34.6);
        wingCap.frustumCulled = false;
        g.add(wing, wingCap);
      }
    }

    return g;
  }

  /**
   * Open louver skylight ribs plus slanted volumetric light shafts easing brightness
   * smoothly between Mumbai daylight and deep subterranean tunnel atmosphere.
   */
  private buildTunnelSkylightLouvers(
    tunnelKind: 'tunnel' | 'undersea' | 'metro',
    stage: 'entry' | 'exit',
    beamMat: THREE.Material,
    glowMat: THREE.Material,
  ): THREE.Group {
    const g = new THREE.Group();
    const atmo = this.getTunnelAtmosphereColors(tunnelKind);
    const beamGeo = this.boxGeo(13.2, 0.44, 0.95);
    const stripGeo = this.boxGeo(11.6, 0.14, 0.28);
    const shaftGeo = this.getOrCreateGeo('skylight-shaft-geo', () => new THREE.PlaneGeometry(3.2, 13.4));
    const shaftMat = this.getOrCreateLightShaftMaterial(
      `skylight-shaft-${tunnelKind}-${stage}`,
      stage === 'exit' ? atmo.exitRayHex : atmo.entryRayHex,
      stage === 'exit' ? 0.22 : 0.17,
    );

    const zs = stage === 'entry' ? [-2.6, -5.6, -8.6, -11.6, -14.2] : [-21.8, -24.8, -27.8, -30.8, -33.4];

    for (let i = 0; i < zs.length; i++) {
      const lz = zs[i];
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(0, 12.25, lz);
      beam.frustumCulled = false;
      const strip = new THREE.Mesh(stripGeo, glowMat);
      strip.position.set(0, 11.98, lz);
      strip.frustumCulled = false;
      g.add(beam, strip);

      // Slanted volumetric god-rays flanking the road shoulders so center visibility stays crystal clear
      if (i % 2 === 0) {
        for (const s of [-1, 1] as const) {
          const shaft = new THREE.Mesh(shaftGeo, shaftMat);
          shaft.position.set(s * 3.85, 6.1, lz - (stage === 'entry' ? 1.1 : -1.1));
          shaft.rotation.z = s * -0.18;
          shaft.rotation.x = stage === 'entry' ? 0.18 : -0.18;
          shaft.renderOrder = 3;
          shaft.frustumCulled = false;
          g.add(shaft);
        }
      }
    }
    return g;
  }

  buildObstacleMesh(kind: ObstacleKind): THREE.Group {
    switch (kind) {
      case 'jump_barricade':
        return this.buildBarricade();
      case 'jump_high_barrier':
        return this.buildHighBarrier();
      case 'split_gate':
        return this.buildSplitGate();
      case 'slide_arch':
        return this.buildSlideArch();
      case 'pillar':
        return this.buildPillar();
      case 'vip_double_bus':
      case 'moving_double_bus':
        return this.buildVipDoubleBus(kind === 'moving_double_bus');
      case 'vault_coach':
        return this.buildVaultCoach();
      case 'jet_shuttle':
      case 'moving_jet_shuttle':
        return this.buildJetShuttle(kind === 'moving_jet_shuttle');
      case 'ramp_coach':
        return this.buildRampPlusCoach();
      case 'train_ramp':
        return this.buildTrainRamp();
      case 'metro_train_2car':
      case 'moving_metro_train_2car':
        return this.buildMetroTrain(2, kind === 'moving_metro_train_2car');
      case 'metro_train_3car':
      case 'moving_metro_train_3car':
        return this.buildMetroTrain(3, kind === 'moving_metro_train_3car');
      case 'metro_train_5car':
        return this.buildMetroTrain(5, false);
      case 'luggage_cart':
        return this.buildLuggageCart();
    }
  }

  /**
   * Elevated Bandra–Worli Sea-Link Bridge visual variation for hotel/jet coastal transitions:
   * sweeping Arabian Sea water vistas, cable-stayed A-frame pylons, golden suspension stays,
   * and white coastal parapets (purely visual outside all 3 playable lanes).
   */
  private buildSeaLinkBridgeDecor(chunkIdx: number): THREE.Group {
    const g = new THREE.Group();
    const waterMat = this.getOrCreateMat('sealink-water', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#0e6d9c',
          emissive: '#073552',
          emissiveIntensity: 0.35,
          roughness: 0.16,
          metalness: 0.72,
        }),
      ),
    );
    const pylonMat = this.getOrCreateMat('sealink-pylon-white', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#f5f2ec',
          roughness: 0.42,
          metalness: 0.18,
        }),
      ),
    );
    const cableMat = this.getOrCreateMat('sealink-cable-gold', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#ffd978',
          emissive: '#c48a1f',
          emissiveIntensity: 0.28,
          roughness: 0.3,
          metalness: 0.78,
        }),
      ),
    );
    const waterGeo = this.getOrCreateGeo('sealink-water-plane', () => new THREE.PlaneGeometry(24, 36));
    const parapetGeo = this.getOrCreateGeo('sealink-parapet', () => new THREE.BoxGeometry(0.28, 0.85, 36));
    const beaconGeo = this.getOrCreateGeo('sealink-beacon', () => new THREE.BoxGeometry(0.22, 0.22, 0.42));
    const beaconMat = this.getOrCreateMat('sealink-beacon-amber', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#ffd166',
          emissive: '#ff9f1c',
          emissiveIntensity: 1.5,
          roughness: 0.25,
          metalness: 0.1,
        }),
      ),
    );

    for (const s of [-1, 1] as const) {
      // Shimmering Arabian Sea vista flanking the elevated viaduct
      const sea = new THREE.Mesh(waterGeo, waterMat);
      sea.rotation.x = -Math.PI / 2;
      sea.position.set(s * 20.5, -1.35, -18);
      sea.frustumCulled = false;
      g.add(sea);

      // Elevated crisp white parapet rail + warm amber coastal deck beacons
      const parapet = new THREE.Mesh(parapetGeo, pylonMat);
      parapet.position.set(s * 5.08, 0.48, -18);
      parapet.frustumCulled = false;
      g.add(parapet);

      for (const bz of [-6, -18, -30]) {
        const lamp = new THREE.Mesh(beaconGeo, beaconMat);
        lamp.position.set(s * 5.08, 1.02, bz);
        lamp.frustumCulled = false;
        g.add(lamp);
      }
    }

    // Sweeping cable-stayed A-frame pylon tower on alternating hotel/jet bridge tiles
    if (chunkIdx % 2 === 0) {
      const legGeo = this.getOrCreateGeo('sealink-pylon-leg', () => new THREE.BoxGeometry(0.95, 22, 1.4));
      const stayGeo = this.getOrCreateGeo('sealink-stay-cable', () => new THREE.CylinderGeometry(0.055, 0.055, 19.5, 6));
      const beamGeo = this.getOrCreateGeo('sealink-cross-beam', () => new THREE.BoxGeometry(11.4, 0.85, 1.15));

      for (const s of [-1, 1] as const) {
        const leg = new THREE.Mesh(legGeo, pylonMat);
        leg.position.set(s * 6.8, 10.2, -18);
        leg.rotation.z = s * 0.14;
        leg.frustumCulled = false;
        g.add(leg);

        // Fanning golden suspension stay cables sloping down toward the viaduct parapet
        for (const dz of [-1, 1] as const) {
          for (let k = 0; k < 2; k++) {
            const stay = new THREE.Mesh(stayGeo, cableMat);
            stay.position.set(s * 5.65, 9.6 - k * 1.4, -18 + dz * (6.2 + k * 3.8));
            stay.rotation.x = dz * (0.48 + k * 0.14);
            stay.frustumCulled = false;
            g.add(stay);
          }
        }
      }
      const crownBeam = new THREE.Mesh(beamGeo, pylonMat);
      crownBeam.position.set(0, 17.6, -18);
      crownBeam.frustumCulled = false;
      g.add(crownBeam);
    }

    return g;
  }

  /**
   * Forgiving minor lane prop: Overturned brass luxury hotel luggage cart with spilled leather
   * suitcases & boarding pass papers. Front edge sits flush at z = 0 (`lengthZ = 1.6`).
   */
  private buildLuggageCart(): THREE.Group {
    const g = new THREE.Group();
    const brassMat = this.getOrCreateMat('prop-luggage-brass', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({ color: '#e6b84c', roughness: 0.24, metalness: 0.88 }),
      ),
    );
    const trunkRedMat = this.getOrCreateMat('prop-trunk-burgundy', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({ color: '#8f1f30', roughness: 0.56, metalness: 0.15 }),
      ),
    );
    const trunkNavyMat = this.getOrCreateMat('prop-trunk-navy', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({ color: '#1b355e', roughness: 0.52, metalness: 0.18 }),
      ),
    );
    const paperMat = this.getOrCreateMat('prop-paper-ivory', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({ color: '#fff5df', roughness: 0.85, metalness: 0.0 }),
      ),
    );
    const tireMat = this.getOrCreateMat('prop-cart-wheel', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({ color: '#1d1d22', roughness: 0.82, metalness: 0.1 }),
      ),
    );

    // Tipped carpeted brass trolley deck (z: 0 .. -1.6)
    const deck = new THREE.Mesh(this.getOrCreateGeo('lug-deck', () => new THREE.BoxGeometry(1.42, 0.14, 1.0)), brassMat);
    deck.position.set(0, 0.42, -0.8);
    deck.rotation.set(0.28, 0.14, 0.52);
    deck.frustumCulled = false;

    const arch = new THREE.Mesh(
      this.getOrCreateGeo('lug-arch', () => new THREE.TorusGeometry(0.55, 0.045, 6, 14, Math.PI)),
      brassMat,
    );
    arch.position.set(-0.28, 0.56, -0.85);
    arch.rotation.set(0.18, 0.4, 1.02);
    arch.frustumCulled = false;

    // Spilled vintage leather trunks
    const bag1 = new THREE.Mesh(this.getOrCreateGeo('lug-bag1', () => new THREE.BoxGeometry(0.76, 0.42, 0.54)), trunkRedMat);
    bag1.position.set(0.26, 0.24, -0.45);
    bag1.rotation.set(0.08, -0.35, -0.18);
    bag1.frustumCulled = false;

    const bag2 = new THREE.Mesh(this.getOrCreateGeo('lug-bag2', () => new THREE.BoxGeometry(0.64, 0.36, 0.48)), trunkNavyMat);
    bag2.position.set(-0.22, 0.22, -1.12);
    bag2.rotation.set(-0.06, 0.42, 0.14);
    bag2.frustumCulled = false;

    // Brass corner wheel + scattered ivory boarding passes/papers
    const wheelGeo = this.getOrCreateGeo('lug-wheel', () => new THREE.CylinderGeometry(0.11, 0.11, 0.08, 8));
    const w1 = new THREE.Mesh(wheelGeo, tireMat);
    w1.position.set(-0.56, 0.14, -0.42);
    w1.rotation.z = Math.PI * 0.4;
    w1.frustumCulled = false;

    const sheetGeo = this.getOrCreateGeo('lug-paper', () => new THREE.BoxGeometry(0.24, 0.015, 0.16));
    for (let i = 0; i < 4; i++) {
      const sheet = new THREE.Mesh(sheetGeo, paperMat);
      sheet.position.set(-0.52 + i * 0.34, 0.02 + (i % 2) * 0.01, -0.25 - (i % 3) * 0.44);
      sheet.rotation.y = i * 0.9 - 0.4;
      sheet.frustumCulled = false;
      g.add(sheet);
    }

    g.add(deck, arch, bag1, bag2, w1);
    return g;
  }

  /**
   * Procedural articulated Mumbai Local / Metro multi-car train set.
   * Front nose sits strictly flush at z = 0 (`zFrontLocal = 0`, `zBackLocal = -getTrainLengthM(cars)`)
   * with a flat vaultable roof aligned exactly to `BUS_ROOF_HEIGHT_M` (matching the ramp crest).
   */
  private buildMetroTrain(cars: 2 | 3 | 5, isOncoming: boolean): THREE.Group {
    const g = new THREE.Group();
    const totalLen = getTrainLengthM(cars);
    const carLen = TRAIN_CAR_LENGTH_M;
    const bodyW = 2.02;
    const bodyH = BUS_ROOF_HEIGHT_M - 0.34;
    const bodyY = 0.34 + bodyH * 0.5;
    const roofY = BUS_ROOF_HEIGHT_M;

    const shellMat = this.getOrCreateMat('train-shell-silver', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#dce4ef',
          roughness: 0.24,
          metalness: 0.62,
        }),
      ),
    );
    const stripeMat = this.getOrCreateMat(isOncoming ? 'train-stripe-express' : 'train-stripe-metro', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: isOncoming ? '#ff513d' : '#1b4f9c',
          emissive: isOncoming ? '#5e140c' : '#09224d',
          emissiveIntensity: isOncoming ? 0.55 : 0.32,
          roughness: 0.3,
          metalness: 0.4,
        }),
      ),
    );
    const windowMat = this.getOrCreateMat('train-window-glow', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#ffe5a3',
          emissive: '#ffbe52',
          emissiveIntensity: 0.92,
          roughness: 0.14,
          metalness: 0.1,
        }),
      ),
    );
    const bogieMat = this.getOrCreateMat('train-bogie-dark', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#1b1d24',
          roughness: 0.72,
          metalness: 0.38,
        }),
      ),
    );
    const couplerMat = this.getOrCreateMat('train-coupler-rubber', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#16171d',
          roughness: 0.85,
          metalness: 0.15,
        }),
      ),
    );
    const roofMat = this.getOrCreateMat('train-roof-deck', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#344156',
          roughness: 0.46,
          metalness: 0.48,
        }),
      ),
    );
    const destMat = this.getOrCreateMat(isOncoming ? 'train-dest-exp' : 'train-dest-local', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: isOncoming ? '#ffcf5c' : '#58f2ff',
          emissive: isOncoming ? '#ffae2a' : '#24d9ff',
          emissiveIntensity: 1.45,
          roughness: 0.25,
          metalness: 0.05,
        }),
      ),
    );
    const tailRedMat = this.getOrCreateMat('train-tail-red', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#ff3434',
          emissive: '#ff1f1f',
          emissiveIntensity: 1.6,
          roughness: 0.25,
          metalness: 0.05,
        }),
      ),
    );

    const carBodyGeo = this.getOrCreateGeo('train-car-body', () => new THREE.BoxGeometry(bodyW, bodyH, carLen));
    const carRoofGeo = this.getOrCreateGeo('train-car-roof', () => new THREE.BoxGeometry(bodyW - 0.08, 0.08, carLen - 0.06));
    const roofTrimGeo = this.getOrCreateGeo('train-roof-trim', () => new THREE.BoxGeometry(0.08, 0.06, carLen - 0.1));
    const stripeGeo = this.getOrCreateGeo('train-car-stripe', () => new THREE.BoxGeometry(bodyW + 0.04, 0.24, carLen - 0.14));
    const winGeo = this.getOrCreateGeo('train-window-pane', () => new THREE.BoxGeometry(0.05, 0.56, 1.55));
    const bogieGeo = this.getOrCreateGeo('train-bogie', () => new THREE.BoxGeometry(1.78, 0.34, 2.05));
    const wheelGeo = this.getOrCreateGeo('train-wheel', () => {
      const geo = new THREE.CylinderGeometry(0.24, 0.24, 0.14, 10);
      geo.rotateZ(Math.PI / 2);
      return geo;
    });
    const couplerGeo = this.getOrCreateGeo('train-coupler', () =>
      new THREE.BoxGeometry(1.72, bodyH - 0.14, TRAIN_COUPLER_GAP_M + 0.08),
    );
    const cabGlassGeo = this.getOrCreateGeo('train-cab-glass', () => new THREE.BoxGeometry(bodyW - 0.24, 0.62, 0.12));
    const destGeo = this.getOrCreateGeo('train-dest-band', () => new THREE.BoxGeometry(1.18, 0.18, 0.08));
    const tailGeo = this.getOrCreateGeo('train-tail-lamp', () => new THREE.BoxGeometry(0.24, 0.14, 0.08));

    const headlightMeshes: THREE.Mesh[] = [];
    const blinkerMeshes: THREE.Mesh[] = [];

    for (let i = 0; i < cars; i++) {
      const carFrontZ = -i * (carLen + TRAIN_COUPLER_GAP_M);
      const carCenterZ = carFrontZ - carLen * 0.5;

      const body = new THREE.Mesh(carBodyGeo, shellMat);
      body.position.set(0, bodyY, carCenterZ);
      body.castShadow = true;
      body.receiveShadow = true;
      body.frustumCulled = false;

      const roof = new THREE.Mesh(carRoofGeo, roofMat);
      roof.position.set(0, roofY - 0.04, carCenterZ);
      roof.receiveShadow = true;
      roof.frustumCulled = false;

      const stripe = new THREE.Mesh(stripeGeo, stripeMat);
      stripe.position.set(0, 0.86, carCenterZ);
      stripe.frustumCulled = false;

      g.add(body, roof, stripe);

      for (const s of [-1, 1] as const) {
        const trim = new THREE.Mesh(roofTrimGeo, this.mats.gold);
        trim.position.set(s * (bodyW * 0.5 - 0.06), roofY - 0.02, carCenterZ);
        trim.frustumCulled = false;
        g.add(trim);

        for (const wz of [-1.5, -4.3, -7.1]) {
          const pane = new THREE.Mesh(winGeo, windowMat);
          pane.position.set(s * (bodyW * 0.5 + 0.005), 1.46, carFrontZ + wz);
          pane.frustumCulled = false;
          g.add(pane);
        }
      }

      // Twin undercarriage bogies & steel wheelsets
      for (const bz of [carFrontZ - 1.75, carFrontZ - carLen + 1.75]) {
        const bogie = new THREE.Mesh(bogieGeo, bogieMat);
        bogie.position.set(0, 0.22, bz);
        bogie.frustumCulled = false;
        g.add(bogie);
        for (const s of [-1, 1] as const) {
          for (const dz of [-0.62, 0.62]) {
            const w = new THREE.Mesh(wheelGeo, this.mats.chromeTrim);
            w.position.set(s * 0.88, 0.24, bz + dz);
            w.frustumCulled = false;
            g.add(w);
          }
        }
      }

      // Articulated ribbed rubber gangway coupler joining consecutive cars
      if (i < cars - 1) {
        const coupler = new THREE.Mesh(couplerGeo, couplerMat);
        coupler.position.set(0, bodyY, carFrontZ - carLen - TRAIN_COUPLER_GAP_M * 0.5);
        coupler.frustumCulled = false;
        g.add(coupler);
      }
    }

    // Lead cab windshield + glowing destination band + headlamps flush with z = 0
    const cabGlass = new THREE.Mesh(cabGlassGeo, this.mats.obsidian);
    cabGlass.position.set(0, 1.48, -0.02);
    cabGlass.frustumCulled = false;
    const destBand = new THREE.Mesh(destGeo, destMat);
    destBand.position.set(0, 1.98, 0.01);
    destBand.frustumCulled = false;
    g.add(cabGlass, destBand);

    this.addVehicleHeadlightsAndBeams(g, 0.72, 0.01, isOncoming, blinkerMeshes, headlightMeshes);

    // Rear red tail markers at -totalLen
    for (const s of [-0.68, 0.68]) {
      const tail = new THREE.Mesh(tailGeo, tailRedMat);
      tail.position.set(s, 0.86, -totalLen - 0.01);
      tail.frustumCulled = false;
      g.add(tail);
    }

    if (headlightMeshes.length > 0) g.userData.headlightMeshes = headlightMeshes;
    if (blinkerMeshes.length > 0) g.userData.blinkerMeshes = blinkerMeshes;
    return g;
  }

  private buildBarricade(): THREE.Group {
    const g = new THREE.Group();
    const inner = new THREE.Group();
    inner.position.z = -0.43; // Align front foot edge flush with collider zFrontLocal (z = 0)
    const beam = new THREE.Mesh(
      this.getOrCreateGeo('bar-beam', () => new THREE.BoxGeometry(2.15, 0.54, 0.34)),
      [
        this.mats.crimsonBus,
        this.mats.crimsonBus,
        this.mats.whitePearl,
        this.mats.crimsonBus,
        this.mats.barricadeMat,
        this.mats.barricadeMat,
      ],
    );
    beam.position.set(0, 0.74, 0);
    beam.castShadow = true;
    beam.frustumCulled = true;

    const topRail = new THREE.Mesh(
      this.getOrCreateGeo('bar-toprail', () => new THREE.BoxGeometry(2.24, 0.08, 0.40)),
      this.mats.whitePearl,
    );
    topRail.position.set(0, 1.02, 0);
    topRail.frustumCulled = true;

    const footGeo = this.getOrCreateGeo('bar-foot', () => new THREE.BoxGeometry(0.30, 0.14, 0.86));
    const legGeo = this.getOrCreateGeo('bar-leg', () => new THREE.CylinderGeometry(0.08, 0.10, 0.96, 8));
    const strobeGeo = this.getOrCreateGeo('bar-strobe', () => new THREE.CylinderGeometry(0.11, 0.13, 0.16, 10));

    for (const s of [-0.94, 0.94]) {
      const foot = new THREE.Mesh(footGeo, this.mats.crimsonBus);
      foot.position.set(s, 0.07, 0);
      foot.frustumCulled = true;

      const leg = new THREE.Mesh(legGeo, this.mats.whitePearl);
      leg.position.set(s, 0.52, 0);
      leg.frustumCulled = true;

      const strobe = new THREE.Mesh(strobeGeo, this.mats.taillightGlow);
      strobe.position.set(s, 1.12, 0);
      strobe.frustumCulled = true;

      inner.add(foot, leg, strobe);
    }
    inner.add(beam, topRail);
    g.add(inner);
    return g;
  }

  /**
   * 2.02m High Security Toll Barrier: un-jumpable on normal 1.56m ground jump;
   * requires side-dodge, Super Sneakers (2.62m), Hoverboard double-jump, or bus roof leap.
   */
  private buildHighBarrier(): THREE.Group {
    const g = new THREE.Group();
    const inner = new THREE.Group();
    inner.position.z = -0.46; // Align front foot edge flush with collider zFrontLocal (z = 0)
    const beamMat = [
      this.mats.gold,
      this.mats.gold,
      this.mats.gold,
      this.mats.gold,
      this.mats.barricadeMat,
      this.mats.barricadeMat,
    ];
    const beamGeo = this.getOrCreateGeo('hb-beam', () => new THREE.BoxGeometry(2.15, 0.56, 0.36));

    // Dual stacked caution beams signaling double-height blockade
    for (const y of [0.72, 1.58]) {
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(0, y, 0);
      beam.castShadow = true;
      beam.frustumCulled = false;
      inner.add(beam);
    }

    const topRail = new THREE.Mesh(
      this.getOrCreateGeo('hb-toprail', () => new THREE.BoxGeometry(2.28, 0.12, 0.42)),
      this.mats.chromeTrim,
    );
    topRail.position.set(0, 1.98, 0);
    topRail.frustumCulled = false;
    inner.add(topRail);

    const footGeo = this.getOrCreateGeo('hb-foot', () => new THREE.BoxGeometry(0.34, 0.16, 0.92));
    const postGeo = this.getOrCreateGeo('hb-post', () => new THREE.CylinderGeometry(0.10, 0.12, 1.98, 8));
    const beaconGeo = this.getOrCreateGeo('hb-beacon', () => new THREE.OctahedronGeometry(0.17, 0));

    for (const s of [-0.96, 0.96]) {
      const foot = new THREE.Mesh(footGeo, this.mats.obsidian);
      foot.position.set(s, 0.08, 0);
      foot.frustumCulled = false;

      const post = new THREE.Mesh(postGeo, this.mats.gold);
      post.position.set(s, 1.02, 0);
      post.castShadow = true;
      post.frustumCulled = false;

      const beacon = new THREE.Mesh(beaconGeo, this.mats.diamond);
      beacon.position.set(s, 2.16, 0);
      beacon.frustumCulled = false;

      inner.add(foot, post, beacon);
    }
    g.add(inner);
    return g;
  }

  /**
   * Dual-solution Over-or-Under Split Gate spanning y=1.16m..1.66m:
   * Open air beneath for sliding (<=0.85m) AND open sky above for jumping (1.56m + 0.30m grace >= 1.66m).
   */
  private buildSplitGate(): THREE.Group {
    const g = new THREE.Group();
    const inner = new THREE.Group();
    inner.position.z = -0.36; // Align front foot edge flush with collider zFrontLocal (z = 0)
    const footGeo = this.getOrCreateGeo('sg-foot', () => new THREE.BoxGeometry(0.34, 0.18, 0.72));
    const postGeo = this.getOrCreateGeo('sg-post', () => new THREE.CylinderGeometry(0.08, 0.10, 1.72, 8));

    for (const s of [-1.04, 1.04]) {
      const foot = new THREE.Mesh(footGeo, this.mats.obsidian);
      foot.position.set(s, 0.09, 0);
      foot.frustumCulled = false;

      const post = new THREE.Mesh(postGeo, this.mats.gold);
      post.position.set(s, 0.92, 0);
      post.castShadow = true;
      post.frustumCulled = false;

      inner.add(foot, post);
    }

    const beam = new THREE.Mesh(
      this.getOrCreateGeo('sg-beam', () => new THREE.BoxGeometry(2.22, 0.42, 0.36)),
      [
        this.mats.gold,
        this.mats.gold,
        this.mats.gold,
        this.mats.gold,
        this.mats.splitGateMat,
        this.mats.splitGateMat,
      ],
    );
    beam.position.set(0, 1.41, 0);
    beam.castShadow = true;
    beam.frustumCulled = false;

    const topTrim = new THREE.Mesh(
      this.getOrCreateGeo('sg-trim', () => new THREE.BoxGeometry(2.28, 0.07, 0.42)),
      this.mats.diamond,
    );
    topTrim.position.set(0, 1.64, 0);
    topTrim.frustumCulled = false;

    const botTrim = new THREE.Mesh(
      this.getOrCreateGeo('sg-bot-trim', () => new THREE.BoxGeometry(2.28, 0.06, 0.40)),
      this.mats.goldEmissive,
    );
    botTrim.position.set(0, 1.18, 0);
    botTrim.frustumCulled = false;

    inner.add(beam, topTrim, botTrim);
    g.add(inner);
    return g;
  }

  private buildSlideArch(): THREE.Group {
    const g = new THREE.Group();
    const inner = new THREE.Group();
    inner.position.z = -0.34; // Align front base edge flush with collider zFrontLocal (z = 0)
    const baseGeo = this.getOrCreateGeo('sa-base', () => new THREE.BoxGeometry(0.42, 0.28, 0.68));
    const postGeo = this.getOrCreateGeo('sa-post', () => new THREE.BoxGeometry(0.24, 2.75, 0.36));
    const beaconGeo = this.getOrCreateGeo('sa-beacon', () => new THREE.SphereGeometry(0.14, 10, 8));

    for (const s of [-1.06, 1.06]) {
      const base = new THREE.Mesh(baseGeo, this.mats.obsidian);
      base.position.set(s, 0.14, 0);
      base.frustumCulled = true;

      const post = new THREE.Mesh(postGeo, this.mats.gold);
      post.position.set(s, 1.42, 0);
      post.castShadow = true;
      post.frustumCulled = true;

      const beacon = new THREE.Mesh(beaconGeo, this.mats.blinkerAmber);
      beacon.position.set(s, 2.86, 0);
      beacon.frustumCulled = true;
      inner.add(base, post, beacon);
    }

    const sign = new THREE.Mesh(
      this.getOrCreateGeo('sa-sign', () => new THREE.BoxGeometry(2.26, 1.38, 0.42)),
      [
        this.mats.gold,
        this.mats.gold,
        this.mats.gold,
        this.mats.gold,
        this.mats.archMat,
        this.mats.archMat,
      ],
    );
    sign.position.set(0, 1.92, 0);
    sign.castShadow = true;
    sign.frustumCulled = true;

    const topTruss = new THREE.Mesh(
      this.getOrCreateGeo('sa-truss', () => new THREE.BoxGeometry(2.44, 0.18, 0.50)),
      this.mats.chromeTrim,
    );
    topTruss.position.set(0, 2.66, 0);
    topTruss.frustumCulled = true;

    inner.add(sign, topTruss);
    g.add(inner);
    return g;
  }

  /** Narrow 1-lane tall 3-light traffic signal pole shifted so front face sits flush with zFrontLocal = 0 */
  private buildPillar(): THREE.Group {
    const g = new THREE.Group();
    const inner = new THREE.Group();
    inner.position.z = -0.48;
    if (this.assets?.trafficLight) {
      const light = this.assets.trafficLight.clone(true);
      light.position.set(0, 0, 0);
      inner.add(light);
      g.add(inner);
      return g;
    }

    const base = new THREE.Mesh(
      this.getOrCreateGeo('pil-base', () => new THREE.CylinderGeometry(0.42, 0.48, 0.35, 12)),
      this.mats.obsidian,
    );
    base.position.set(0, 0.175, 0);
    base.castShadow = true;
    base.frustumCulled = true;

    const shaft = new THREE.Mesh(
      this.getOrCreateGeo('pil-shaft', () => new THREE.CylinderGeometry(0.26, 0.32, 2.65, 12)),
      this.mats.gold,
    );
    shaft.position.set(0, 1.55, 0);
    shaft.castShadow = true;
    shaft.frustumCulled = true;

    const band = new THREE.Mesh(
      this.getOrCreateGeo('pil-band', () => new THREE.CylinderGeometry(0.33, 0.33, 0.38, 12)),
      this.mats.blinkerAmber,
    );
    band.position.set(0, 1.35, 0);
    band.frustumCulled = true;

    const cap = new THREE.Mesh(
      this.getOrCreateGeo('pil-cap', () => new THREE.OctahedronGeometry(0.32, 0)),
      this.mats.diamond,
    );
    cap.position.set(0, 3.05, 0);
    cap.frustumCulled = true;

    inner.add(base, shaft, band, cap);
    g.add(inner);
    return g;
  }

  /**
   * Trackside Traffic Signal Cue (lightSignal): 1.8s flashing anticipation alert
   * on the raised curb ahead of an oncoming express bus.
   */
  buildOncomingSignalPole(side: -1 | 1, isTrain = false): THREE.Group {
    const g = new THREE.Group();
    const pole = this.buildPillar();
    pole.rotation.y = side > 0 ? -0.32 : 0.32;
    g.add(pole);

    if (isTrain) {
      const armGeo = this.getOrCreateGeo('rail-signal-arm', () => new THREE.BoxGeometry(1.15, 0.14, 0.16));
      const arm = new THREE.Mesh(armGeo, this.mats.gold);
      arm.position.set(side > 0 ? -0.58 : 0.58, 3.22, 0.14);
      arm.frustumCulled = true;
      g.add(arm);
    }

    const signalMeshes: THREE.Mesh[] = [];
    const redMat = this.getOrCreateBasicMat('signal-red-basic', () =>
      new THREE.MeshBasicMaterial({ color: '#ff3b30' }),
    );
    const beaconGeo = this.getOrCreateGeo(
      isTrain ? 'signal-beacon-train' : 'signal-beacon-bus',
      () => new THREE.SphereGeometry(isTrain ? 0.28 : 0.22, 10, 8),
    );
    const beaconX = isTrain ? (side > 0 ? -0.95 : 0.95) : (side > 0 ? -0.06 : 0.06);
    for (const [y, mat] of [
      [isTrain ? 3.36 : 3.12, redMat],
      [isTrain ? 3.04 : 2.86, this.mats.blinkerAmber],
    ] as Array<[number, THREE.Material]>) {
      const beacon = new THREE.Mesh(beaconGeo, mat);
      beacon.position.set(beaconX, y, 0.24);
      beacon.frustumCulled = true;
      beacon.visible = false;
      signalMeshes.push(beacon);
      g.add(beacon);
    }
    g.userData.signalMeshes = signalMeshes;
    return g;
  }

  private addVehicleWheels(g: THREE.Group, zPositions: number[], halfTrackX = 0.96): void {
    const capGeo = this.getOrCreateGeo('wheel-cap', () => {
      const geo = new THREE.CylinderGeometry(0.11, 0.11, 0.32, 8);
      geo.rotateZ(Math.PI / 2);
      return geo;
    });
    for (const wz of zPositions) {
      for (const wx of [-halfTrackX, halfTrackX]) {
        const tire = new THREE.Mesh(this.tireGeo, this.mats.tireRubber);
        tire.position.set(wx, 0.44, wz);
        tire.castShadow = true;
        tire.frustumCulled = true;

        const hub = new THREE.Mesh(this.hubGeo, this.mats.chromeTrim);
        hub.position.set(wx + (wx > 0 ? 0.02 : -0.02), 0.44, wz);
        hub.frustumCulled = true;

        const cap = new THREE.Mesh(capGeo, this.mats.gold);
        cap.position.set(wx + (wx > 0 ? 0.03 : -0.03), 0.44, wz);
        cap.frustumCulled = true;

        g.add(tire, hub, cap);
      }
    }
  }

  private addVehicleHeadlightsAndBeams(
    g: THREE.Group,
    y: number,
    frontZ: number,
    isOncoming: boolean,
    blinkerMeshes: THREE.Mesh[],
    headlightMeshes: THREE.Mesh[] = [],
  ): void {
    for (const lx of [-0.68, 0.68]) {
      // Recessed chrome bezel + glowing projector lens
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.22, 0.08), this.mats.chromeTrim);
      bezel.position.set(lx, y, frontZ);
      bezel.frustumCulled = false;

      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.09, 12), this.mats.headlightLens);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(lx, y, frontZ + 0.02);
      lens.frustumCulled = false;
      if (isOncoming) {
        lens.visible = false;
        headlightMeshes.push(lens);
      }

      // Amber indicator corner pod
      const indicator = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.16, 0.09), this.mats.blinkerAmber);
      indicator.position.set(lx + (lx > 0 ? 0.20 : -0.20), y, frontZ + 0.01);
      indicator.frustumCulled = false;
      if (isOncoming) {
        indicator.visible = false;
        blinkerMeshes.push(indicator);
      }

      g.add(bezel, lens, indicator);

      if (isOncoming) {
        // Volumetric additive headlight cone shining toward player (+Z)
        const beam = new THREE.Mesh(this.beamConeGeo, this.mats.headlightBeam);
        beam.position.set(lx, y - 0.16, frontZ + 2.55);
        beam.rotation.x = 0.08;
        beam.frustumCulled = false;
        beam.visible = false;
        headlightMeshes.push(beam);
        g.add(beam);
      }
    }

    if (isOncoming) {
      const pool = new THREE.Mesh(this.lightPoolGeo, this.mats.headlightPool);
      pool.position.set(0, 0.025, frontZ + 2.9);
      pool.frustumCulled = false;
      pool.visible = false;
      headlightMeshes.push(pool);
      g.add(pool);
    }
  }

  private addSideMirrors(g: THREE.Group, y: number, z: number): void {
    for (const s of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.06), this.mats.obsidian);
      arm.position.set(s * 1.06, y, z);
      arm.frustumCulled = false;
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.12), this.mats.chromeTrim);
      mirror.position.set(s * 1.16, y - 0.04, z);
      mirror.frustumCulled = false;
      g.add(arm, mirror);
    }
  }

  private buildRealBus(variant: BusVariant, isOncoming: boolean): THREE.Group | null {
    const tpl = this.assets?.buses[variant];
    if (!tpl) return null;

    const g = new THREE.Group();
    const blinkerMeshes: THREE.Mesh[] = [];
    const headlightMeshes: THREE.Mesh[] = [];
    const model = tpl.clone(true);
    model.position.set(0, 0, 0);
    g.add(model);

    // Add bright lenses/beams/blinkers on oncoming express buses (revealed 1.5s before arrival)
    if (isOncoming) {
      for (const lx of [-0.74, 0.74]) {
        const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.05, 12), this.mats.headlightLens);
        lens.rotation.x = Math.PI / 2;
        lens.position.set(lx, 0.56, 0.02);
        lens.frustumCulled = false;
        lens.visible = false;
        headlightMeshes.push(lens);

        const indicator = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.05), this.mats.blinkerAmber);
        indicator.position.set(lx + (lx > 0 ? 0.14 : -0.14), 0.56, 0.02);
        indicator.frustumCulled = false;
        indicator.visible = false;
        blinkerMeshes.push(indicator);

        const beam = new THREE.Mesh(this.beamConeGeo, this.mats.headlightBeam);
        beam.position.set(lx, 0.40, 2.55);
        beam.rotation.x = 0.08;
        beam.frustumCulled = false;
        beam.visible = false;
        headlightMeshes.push(beam);
        g.add(lens, indicator, beam);
      }

      const pool = new THREE.Mesh(this.lightPoolGeo, this.mats.headlightPool);
      pool.position.set(0, 0.025, 2.9);
      pool.frustumCulled = false;
      pool.visible = false;
      headlightMeshes.push(pool);

      const roofBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.12, 0.22), this.mats.blinkerAmber);
      roofBeacon.position.set(0, 2.28, -0.62);
      roofBeacon.frustumCulled = false;
      roofBeacon.visible = false;
      blinkerMeshes.push(roofBeacon);
      g.add(pool, roofBeacon);
    }
    g.userData.blinkerMeshes = blinkerMeshes;
    g.userData.headlightMeshes = headlightMeshes;
    return g;
  }

  /**
   * Mumbai VIP Bus — cycles Full Red Front ('adlmet'), Red/Maroon ('maroon'), and Orange-Red ('ptv').
   */
  private buildVipDoubleBus(isOncoming: boolean): THREE.Group {
    const variants: BusVariant[] = ['adlmet', 'maroon', 'ptv'];
    const variant = variants[this.busCycleIdx++ % variants.length];
    const real = this.buildRealBus(variant, isOncoming);
    if (real) return real;

    const g = new THREE.Group();
    const len = BUS_VISUAL_LENGTH_M;
    const blinkerMeshes: THREE.Mesh[] = [];
    const headlightMeshes: THREE.Mesh[] = [];

    const body = new THREE.Mesh(this.doubleBusBodyGeo, this.mats.crimsonBus);
    body.castShadow = true;
    body.receiveShadow = true;
    body.frustumCulled = false;
    g.add(body);

    // Lower obsidian skirt & heavy chrome-gold front/rear bumpers
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.24, len - 0.2), this.mats.obsidian);
    skirt.position.set(0, 0.42, -len * 0.5);
    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.22, 0.24), this.mats.chromeTrim);
    frontBumper.position.set(0, 0.42, 0.04);
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.22, 0.22), this.mats.chromeTrim);
    rearBumper.position.set(0, 0.42, -len - 0.02);

    // 24K gold beltline & roof edge trims aligned with 2.25m collider top
    const goldBelt = new THREE.Mesh(new THREE.BoxGeometry(2.10, 0.12, len - 0.22), this.mats.gold);
    goldBelt.position.set(0, 1.30, -len * 0.5 - 0.08);
    const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.08, len - 0.45), this.mats.gold);
    roofTrim.position.set(0, 2.24, -len * 0.5 - 0.18);

    // Multi-bay passenger windows on both left & right sides (upper + lower decks)
    for (const s of [-1, 1]) {
      const upperSide = new THREE.Mesh(new THREE.PlaneGeometry(8.1, 0.52), this.mats.busDoubleSideWin);
      upperSide.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
      upperSide.position.set(s * 1.03, 1.78, -4.75);
      upperSide.frustumCulled = false;

      const lowerSide = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 0.50), this.mats.busDoubleSideWin);
      lowerSide.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
      lowerSide.position.set(s * 1.03, 0.88, -4.65);
      lowerSide.frustumCulled = false;
      g.add(upperSide, lowerSide);
    }

    // Sloped panoramic front windshields (upper + lower deck)
    const upperGlass = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.62, 0.08), this.mats.sapphireGlass);
    upperGlass.position.set(0, 1.78, -0.29);
    upperGlass.rotation.x = -0.19;
    const lowerGlass = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.50, 0.08), this.mats.sapphireGlass);
    lowerGlass.position.set(0, 0.96, -0.09);
    lowerGlass.rotation.x = -0.15;

    // Chrome slatted front radiator grille
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.30, 0.08), this.mats.busGrille);
    grille.position.set(0, 0.62, 0.04);

    // LED Destination Sign
    const destMat = applyWorldBend(
      new THREE.MeshStandardMaterial({
        map: this.tex.getBusFrontMarqueeTexture(isOncoming ? 'VIP EXPRESS >>>' : 'SHERU BEST VIP', '#ffd65c'),
        emissive: '#6e4500',
        emissiveIntensity: isOncoming ? 0.95 : 0.48,
      }),
    );
    const destSign = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.22, 0.10), destMat);
    destSign.position.set(0, 1.36, -0.13);

    // Twin Rooftop HVAC pods
    for (const hz of [-2.4, -6.4]) {
      const hvac = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.12, 1.65), this.mats.whitePearl);
      hvac.position.set(0, 2.31, hz);
      hvac.frustumCulled = false;
      g.add(hvac);
    }

    // Rear brake taillights
    for (const tx of [-0.74, 0.74]) {
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.08), this.mats.taillightGlow);
      tail.position.set(tx, 0.72, -len - 0.01);
      tail.frustumCulled = false;
      g.add(tail);
    }

    this.addVehicleWheels(g, [-1.95, -7.15]);
    this.addSideMirrors(g, 1.24, -0.35);
    this.addVehicleHeadlightsAndBeams(g, 0.62, 0.06, isOncoming, blinkerMeshes, headlightMeshes);

    if (isOncoming) {
      const roofBeacon = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.12, 0.26), this.mats.blinkerAmber);
      roofBeacon.position.set(0, 2.32, -0.58);
      roofBeacon.frustumCulled = false;
      roofBeacon.visible = false;
      blinkerMeshes.push(roofBeacon);
      g.add(roofBeacon);
    }

    skirt.frustumCulled = frontBumper.frustumCulled = rearBumper.frustumCulled = false;
    goldBelt.frustumCulled = roofTrim.frustumCulled = false;
    upperGlass.frustumCulled = lowerGlass.frustumCulled = grille.frustumCulled = destSign.frustumCulled = false;
    g.add(skirt, frontBumper, rearBumper, goldBelt, roofTrim, upperGlass, lowerGlass, grille, destSign);
    g.userData.blinkerMeshes = blinkerMeshes;
    g.userData.headlightMeshes = headlightMeshes;
    return g;
  }

  /** Vault Coach — cycles Yellow-Front ('brisbane'), Full Red-Front ('adlmet'), and Blue/White ('blue') */
  private buildVaultCoach(preferred?: BusVariant): THREE.Group {
    const variants: BusVariant[] = ['brisbane', 'adlmet', 'blue'];
    const variant: BusVariant = preferred ?? variants[this.busCycleIdx++ % variants.length];
    const real = this.buildRealBus(variant, false);
    if (real) return real;

    const g = new THREE.Group();
    const len = BUS_VISUAL_LENGTH_M;

    const body = new THREE.Mesh(this.vaultCoachBodyGeo, this.mats.vaultCoachMat);
    body.castShadow = true;
    body.receiveShadow = true;
    body.frustumCulled = false;
    g.add(body);

    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.24, 0.26), this.mats.gold);
    frontBumper.position.set(0, 0.42, 0.06);
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.42, 0.08), this.mats.busGrille);
    grille.position.set(0, 0.84, 0.04);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.64, 0.08), this.mats.sapphireGlass);
    windshield.position.set(0, 1.66, -0.29);
    windshield.rotation.x = -0.24;

    const goldBand = new THREE.Mesh(new THREE.BoxGeometry(2.10, 0.20, len - 0.55), this.mats.gold);
    goldBand.position.set(0, 1.30, -len * 0.5 - 0.22);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.08, len - 0.85), this.mats.goldEmissive);
    roof.position.set(0, BUS_ROOF_HEIGHT_M, -len * 0.5 - 0.25);

    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 12), this.mats.gold);
    dial.rotation.x = Math.PI / 2;
    dial.position.set(0, 0.84, 0.08);

    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.14, 10), this.mats.diamond);
    beacon.position.set(0, 2.33, -0.95);

    const blinkerMeshes: THREE.Mesh[] = [];
    this.addVehicleWheels(g, [-1.85, -6.75]);
    this.addSideMirrors(g, 1.56, -0.52);
    this.addVehicleHeadlightsAndBeams(g, 0.68, 0.06, false, blinkerMeshes);

    frontBumper.frustumCulled = grille.frustumCulled = windshield.frustumCulled = false;
    goldBand.frustumCulled = roof.frustumCulled = dial.frustumCulled = beacon.frustumCulled = false;
    g.add(frontBumper, grille, windshield, goldBand, roof, dial, beacon);
    return g;
  }

  /** Jet Shuttle — uses bright Blue/White ('blue') & Green/White ('translink') 3D coaches */
  private buildJetShuttle(isOncoming: boolean): THREE.Group {
    const variants: BusVariant[] = ['blue', 'translink'];
    const variant = variants[this.busCycleIdx++ % variants.length];
    const real = this.buildRealBus(variant, isOncoming);
    if (real) return real;

    const g = new THREE.Group();
    const len = BUS_VISUAL_LENGTH_M;
    const blinkerMeshes: THREE.Mesh[] = [];
    const headlightMeshes: THREE.Mesh[] = [];

    const hull = new THREE.Mesh(this.jetShuttleBodyGeo, this.mats.whitePearl);
    hull.castShadow = true;
    hull.receiveShadow = true;
    hull.frustumCulled = false;
    g.add(hull);

    const skirt = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.24, len - 0.25), this.mats.obsidian);
    skirt.position.set(0, 0.42, -len * 0.5 - 0.05);
    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.22, 0.24), this.mats.chromeTrim);
    frontBumper.position.set(0, 0.42, 0.04);

    const goldBand = new THREE.Mesh(new THREE.BoxGeometry(2.10, 0.18, len - 0.45), this.mats.gold);
    goldBand.position.set(0, 1.02, -len * 0.5 - 0.15);

    // Multi-bay side windows
    for (const s of [-1, 1]) {
      const sideWin = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 0.80), this.mats.busJetSideWin);
      sideWin.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
      sideWin.position.set(s * 1.03, 1.72, -4.8);
      sideWin.frustumCulled = false;
      g.add(sideWin);
    }

    // Raked panoramic cockpit windshield
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.88, 1.04, 0.08), this.mats.sapphireGlass);
    windshield.position.set(0, 1.68, -0.34);
    windshield.rotation.x = -0.39;

    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.30, 0.08), this.mats.busGrille);
    grille.position.set(0, 0.68, 0.04);

    const destMat = applyWorldBend(
      new THREE.MeshStandardMaterial({
        map: this.tex.getBusFrontMarqueeTexture(isOncoming ? 'JET EXPRESS 09' : 'AIRPORT VIP', '#8cf2ff'),
        emissive: '#104455',
        emissiveIntensity: isOncoming ? 0.95 : 0.45,
      }),
    );
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.22, 0.09), destMat);
    sign.position.set(0, 2.04, -0.58);

    const hvac = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.12, 1.85), this.mats.chromeTrim);
    hvac.position.set(0, 2.29, -4.4);

    this.addVehicleWheels(g, [-1.95, -6.95]);
    this.addSideMirrors(g, 1.42, -0.45);
    this.addVehicleHeadlightsAndBeams(g, 0.64, 0.06, isOncoming, blinkerMeshes, headlightMeshes);

    if (isOncoming) {
      const roofBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.12, 0.26), this.mats.blinkerAmber);
      roofBeacon.position.set(0, 2.31, -0.82);
      roofBeacon.frustumCulled = false;
      roofBeacon.visible = false;
      blinkerMeshes.push(roofBeacon);
      g.add(roofBeacon);
    }

    skirt.frustumCulled = frontBumper.frustumCulled = goldBand.frustumCulled = false;
    windshield.frustumCulled = grille.frustumCulled = sign.frustumCulled = hvac.frustumCulled = false;
    g.add(skirt, frontBumper, goldBand, windshield, grille, sign, hvac);
    g.userData.blinkerMeshes = blinkerMeshes;
    g.userData.headlightMeshes = headlightMeshes;
    return g;
  }

  private buildRampPlusCoach(): THREE.Group {
    const g = new THREE.Group();
    const rampLen = RAMP_LENGTH_M;
    const rampHeight = RAMP_HEIGHT_M;
    const halfW = 1.02;

    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array([
      -halfW, 0, 0,
      halfW, 0, 0,
      halfW, rampHeight, -rampLen,
      -halfW, 0, 0,
      halfW, rampHeight, -rampLen,
      -halfW, rampHeight, -rampLen,
      -halfW, 0, 0,
      -halfW, rampHeight, -rampLen,
      -halfW, 0, -rampLen,
      halfW, 0, 0,
      halfW, 0, -rampLen,
      halfW, rampHeight, -rampLen,
    ]);
    const uvs = new Float32Array([
      0, 0, 1, 0, 1, 1,
      0, 0, 1, 1, 0, 1,
      0, 0, 1, 1, 1, 0,
      0, 0, 1, 0, 1, 1,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.computeVertexNormals();

    const rampMesh = new THREE.Mesh(geo, this.mats.rampMat);
    rampMesh.receiveShadow = true;
    rampMesh.frustumCulled = false;
    g.add(rampMesh);

    // Flush entry threshold apron so ramp meets asphalt cleanly without z-fighting
    const apron = new THREE.Mesh(
      this.getOrCreateGeo('ramp-apron', () => new THREE.BoxGeometry(2.14, 0.06, 0.34)),
      this.mats.gold,
    );
    apron.position.set(0, 0.03, 0.10);
    apron.frustumCulled = false;
    g.add(apron);

    // Side golden guide rails + glowing entry pylons + luminous slope bars for fast readability
    const slopeLen = Math.hypot(rampLen, rampHeight);
    const slopeAngle = Math.atan2(rampHeight, rampLen);
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(
        this.getOrCreateGeo('ramp-rail', () => new THREE.BoxGeometry(0.10, 0.24, slopeLen)),
        this.mats.gold,
      );
      rail.position.set(s * (halfW + 0.04), rampHeight * 0.5 + 0.14, -rampLen * 0.5);
      rail.rotation.x = slopeAngle;
      rail.frustumCulled = false;
      g.add(rail);

      const entryBeacon = new THREE.Mesh(
        this.getOrCreateGeo('ramp-beacon', () => new THREE.BoxGeometry(0.14, 0.38, 0.18)),
        this.mats.goldEmissive,
      );
      entryBeacon.position.set(s * (halfW + 0.04), 0.24, 0.05);
      entryBeacon.frustumCulled = false;
      g.add(entryBeacon);
    }

    const barGeo = this.getOrCreateGeo('ramp-glow-bar', () => new THREE.BoxGeometry(1.52, 0.04, 0.22));
    for (const frac of [0.22, 0.52, 0.82]) {
      const bar = new THREE.Mesh(barGeo, this.mats.goldEmissive);
      bar.position.set(0, frac * rampHeight + 0.025, -frac * rampLen);
      bar.rotation.x = slopeAngle;
      bar.frustumCulled = false;
      g.add(bar);
    }

    const coach = this.buildVaultCoach();
    coach.position.set(0, 0, -rampLen);
    g.add(coach);

    return g;
  }

  /**
   * Tunnel-only rail-mounted steel boarding ramp leading onto a single silver/blue
   * metro maintenance car (`5.6m` ramp + `8.9m` rail car = `14.5m` total).
   */
  private buildTrainRamp(): THREE.Group {
    const g = new THREE.Group();
    const rampLen = RAMP_LENGTH_M;
    const rampHeight = RAMP_HEIGHT_M;
    const halfW = 1.02;

    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array([
      -halfW, 0, 0,
      halfW, 0, 0,
      halfW, rampHeight, -rampLen,
      -halfW, 0, 0,
      halfW, rampHeight, -rampLen,
      -halfW, rampHeight, -rampLen,
      -halfW, 0, 0,
      -halfW, rampHeight, -rampLen,
      -halfW, 0, -rampLen,
      halfW, 0, 0,
      halfW, 0, -rampLen,
      halfW, rampHeight, -rampLen,
    ]);
    const uvs = new Float32Array([
      0, 0, 1, 0, 1, 1,
      0, 0, 1, 1, 0, 1,
      0, 0, 1, 1, 1, 0,
      0, 0, 1, 0, 1, 1,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.computeVertexNormals();

    const rampMesh = new THREE.Mesh(geo, this.mats.rampMat);
    rampMesh.receiveShadow = true;
    rampMesh.frustumCulled = false;
    g.add(rampMesh);

    const apron = new THREE.Mesh(
      this.getOrCreateGeo('train-ramp-apron', () => new THREE.BoxGeometry(2.14, 0.06, 0.34)),
      this.mats.chromeTrim,
    );
    apron.position.set(0, 0.03, 0.10);
    apron.frustumCulled = false;
    g.add(apron);

    const slopeLen = Math.hypot(rampLen, rampHeight);
    const slopeAngle = Math.atan2(rampHeight, rampLen);
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(
        this.getOrCreateGeo('ramp-rail', () => new THREE.BoxGeometry(0.10, 0.24, slopeLen)),
        this.mats.chromeTrim,
      );
      rail.position.set(s * (halfW + 0.04), rampHeight * 0.5 + 0.14, -rampLen * 0.5);
      rail.rotation.x = slopeAngle;
      rail.frustumCulled = false;
      g.add(rail);

      const entryBeacon = new THREE.Mesh(
        this.getOrCreateGeo('ramp-beacon', () => new THREE.BoxGeometry(0.14, 0.38, 0.18)),
        this.mats.diamond,
      );
      entryBeacon.position.set(s * (halfW + 0.04), 0.24, 0.05);
      entryBeacon.frustumCulled = false;
      g.add(entryBeacon);
    }

    const barGeo = this.getOrCreateGeo('ramp-glow-bar', () => new THREE.BoxGeometry(1.52, 0.04, 0.22));
    for (const frac of [0.22, 0.52, 0.82]) {
      const bar = new THREE.Mesh(barGeo, this.mats.diamond);
      bar.position.set(0, frac * rampHeight + 0.025, -frac * rampLen);
      bar.rotation.x = slopeAngle;
      bar.frustumCulled = false;
      g.add(bar);
    }

    // Attach 1-car rail carriage (8.9m long -> total z = 0 .. -14.5m) with steel bogie wheels
    const carGroup = new THREE.Group();
    carGroup.position.set(0, 0, -rampLen);
    const carLen = 8.9;
    const bodyW = 2.02;
    const bodyH = BUS_ROOF_HEIGHT_M - 0.34;
    const bodyY = 0.34 + bodyH * 0.5;
    const roofY = BUS_ROOF_HEIGHT_M;

    const shellMat = this.getOrCreateMat('train-shell-silver', () =>
      applyWorldBend(new THREE.MeshStandardMaterial({ color: '#dce4ef', roughness: 0.24, metalness: 0.62 })),
    );
    const stripeMat = this.getOrCreateMat('train-stripe-metro', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#1b4f9c',
          emissive: '#09224d',
          emissiveIntensity: 0.32,
          roughness: 0.3,
          metalness: 0.4,
        }),
      ),
    );
    const windowMat = this.getOrCreateMat('train-window-glow', () =>
      applyWorldBend(
        new THREE.MeshStandardMaterial({
          color: '#ffe5a3',
          emissive: '#ffbe52',
          emissiveIntensity: 0.92,
          roughness: 0.14,
          metalness: 0.1,
        }),
      ),
    );
    const roofMat = this.getOrCreateMat('train-roof-deck', () =>
      applyWorldBend(new THREE.MeshStandardMaterial({ color: '#344156', roughness: 0.46, metalness: 0.48 })),
    );
    const bogieMat = this.getOrCreateMat('train-bogie-dark', () =>
      applyWorldBend(new THREE.MeshStandardMaterial({ color: '#1b1d24', roughness: 0.72, metalness: 0.38 })),
    );

    const body = new THREE.Mesh(
      this.getOrCreateGeo('train-car-body', () => new THREE.BoxGeometry(bodyW, bodyH, carLen)),
      shellMat,
    );
    body.position.set(0, bodyY, -carLen * 0.5);
    body.castShadow = true;
    body.receiveShadow = true;
    body.frustumCulled = false;

    const roof = new THREE.Mesh(
      this.getOrCreateGeo('train-car-roof', () => new THREE.BoxGeometry(bodyW - 0.08, 0.08, carLen - 0.06)),
      roofMat,
    );
    roof.position.set(0, roofY - 0.04, -carLen * 0.5);
    roof.receiveShadow = true;
    roof.frustumCulled = false;

    const stripe = new THREE.Mesh(
      this.getOrCreateGeo('train-car-stripe', () => new THREE.BoxGeometry(bodyW + 0.04, 0.24, carLen - 0.14)),
      stripeMat,
    );
    stripe.position.set(0, 0.86, -carLen * 0.5);
    stripe.frustumCulled = false;
    carGroup.add(body, roof, stripe);

    const winGeo = this.getOrCreateGeo('train-window-pane', () => new THREE.BoxGeometry(0.05, 0.56, 1.55));
    const roofTrimGeo = this.getOrCreateGeo('train-roof-trim', () => new THREE.BoxGeometry(0.08, 0.06, carLen - 0.1));
    for (const s of [-1, 1] as const) {
      const trim = new THREE.Mesh(roofTrimGeo, this.mats.gold);
      trim.position.set(s * (bodyW * 0.5 - 0.06), roofY - 0.02, -carLen * 0.5);
      trim.frustumCulled = false;
      carGroup.add(trim);
      for (const wz of [-1.5, -4.3, -7.1]) {
        const pane = new THREE.Mesh(winGeo, windowMat);
        pane.position.set(s * (bodyW * 0.5 + 0.005), 1.46, wz);
        pane.frustumCulled = false;
        carGroup.add(pane);
      }
    }

    const bogieGeo = this.getOrCreateGeo('train-bogie', () => new THREE.BoxGeometry(1.78, 0.34, 2.05));
    const wheelGeo = this.getOrCreateGeo('train-wheel', () => {
      const geo = new THREE.CylinderGeometry(0.24, 0.24, 0.14, 10);
      geo.rotateZ(Math.PI / 2);
      return geo;
    });
    for (const bz of [-1.75, -carLen + 1.75]) {
      const bogie = new THREE.Mesh(bogieGeo, bogieMat);
      bogie.position.set(0, 0.22, bz);
      bogie.frustumCulled = false;
      carGroup.add(bogie);
      for (const s of [-1, 1] as const) {
        for (const dz of [-0.62, 0.62]) {
          const w = new THREE.Mesh(wheelGeo, this.mats.chromeTrim);
          w.position.set(s * 0.88, 0.24, bz + dz);
          w.frustumCulled = false;
          carGroup.add(w);
        }
      }
    }

    g.add(carGroup);
    return g;
  }

  buildCoinMesh(): THREE.Mesh {
    const m = new THREE.Mesh(this.coinMergedGeo, [this.mats.coinMat, this.mats.coinRimMat]);
    m.frustumCulled = false;

    if (this.coinGlintEnabled) {
      const glint = new THREE.Mesh(this.coinGlintGeo, this.mats.coinGlintMat);
      glint.position.set(COIN_GLINT_OFFSET_X, COIN_GLINT_OFFSET_Y, COIN_GLINT_OFFSET_Z);
      glint.frustumCulled = false;
      m.add(glint);
      m.userData.glint = glint;
    }

    return m;
  }

  buildPowerupMesh(kind: PowerupKind): THREE.Group {
    const g = new THREE.Group();
    if (kind === 'magnet') {
      const card = new THREE.Mesh(this.cardGeo, [
        this.mats.gold,
        this.mats.gold,
        this.mats.gold,
        this.mats.gold,
        this.mats.ghopCardMat,
        this.mats.ghopCardMat,
      ]);
      card.frustumCulled = false;
      const halo = new THREE.Mesh(
        this.getOrCreateGeo('pw-halo', () => new THREE.TorusGeometry(0.75, 0.04, 8, 24)),
        this.mats.diamond,
      );
      halo.frustumCulled = false;
      g.add(card, halo);
    } else if (kind === 'jetpack') {
      // Composite 6-part 24K Gold Twin-Thruster Jetpack
      const pack = new THREE.Mesh(
        this.getOrCreateGeo('jp-pack', () => new THREE.BoxGeometry(0.56, 0.72, 0.34)),
        this.mats.obsidian,
      );
      const tankGeo = this.getOrCreateGeo('jp-tank', () => new THREE.CylinderGeometry(0.16, 0.16, 0.88, 12));
      const nozGeo = this.getOrCreateGeo('jp-noz', () => new THREE.ConeGeometry(0.19, 0.32, 10));
      for (const sx of [-0.24, 0.24]) {
        const tank = new THREE.Mesh(tankGeo, this.mats.gold);
        tank.position.set(sx, 0, -0.04);
        tank.frustumCulled = false;
        const nozzle = new THREE.Mesh(nozGeo, this.mats.diamond);
        nozzle.position.set(sx, -0.52, -0.04);
        nozzle.frustumCulled = false;
        g.add(tank, nozzle);
      }
      const handle = new THREE.Mesh(
        this.getOrCreateGeo('jp-handle', () => new THREE.BoxGeometry(0.52, 0.09, 0.12)),
        this.mats.goldEmissive,
      );
      handle.position.set(0, 0.44, -0.02);
      const ring = new THREE.Mesh(
        this.getOrCreateGeo('pw-halo', () => new THREE.TorusGeometry(0.75, 0.04, 8, 24)),
        this.mats.diamond,
      );
      ring.rotation.x = Math.PI / 3;
      pack.frustumCulled = handle.frustumCulled = ring.frustumCulled = false;
      g.add(pack, handle, ring);
    } else if (kind === 'sneakers') {
      // Composite 6-part Gold Super Sneakers pickup
      const soleGeo = this.getOrCreateGeo('snk-sole', () => new THREE.BoxGeometry(0.32, 0.12, 0.64));
      const upperGeo = this.getOrCreateGeo('snk-upper', () => new THREE.BoxGeometry(0.28, 0.26, 0.50));
      const wingGeo = this.getOrCreateGeo('snk-wing', () => new THREE.BoxGeometry(0.06, 0.20, 0.34));
      for (const sx of [-0.20, 0.20]) {
        const sole = new THREE.Mesh(soleGeo, this.mats.diamond);
        sole.position.set(sx, -0.14, 0);
        const upper = new THREE.Mesh(upperGeo, this.mats.gold);
        upper.position.set(sx, 0.04, -0.05);
        const wing = new THREE.Mesh(wingGeo, this.mats.goldEmissive);
        wing.position.set(sx + (sx < 0 ? -0.18 : 0.18), 0.14, -0.12);
        wing.rotation.x = 0.35;
        sole.frustumCulled = upper.frustumCulled = wing.frustumCulled = false;
        g.add(sole, upper, wing);
      }
      const ring = new THREE.Mesh(
        this.getOrCreateGeo('pw-halo', () => new THREE.TorusGeometry(0.75, 0.04, 8, 24)),
        this.mats.diamond,
      );
      ring.rotation.x = Math.PI / 3;
      ring.frustumCulled = false;
      g.add(ring);
    } else {
      const gem = new THREE.Mesh(
        this.getOrCreateGeo('pw-gem', () => new THREE.OctahedronGeometry(0.55, 0)),
        this.mats.diamond,
      );
      gem.frustumCulled = false;
      const ring = new THREE.Mesh(
        this.getOrCreateGeo('pw-ring', () => new THREE.TorusGeometry(0.72, 0.05, 8, 24)),
        this.mats.goldEmissive,
      );
      ring.rotation.x = Math.PI / 3;
      ring.frustumCulled = false;
      g.add(gem, ring);
    }
    return g;
  }

  buildWordLetterMesh(letter: string): THREE.Group {
    const g = new THREE.Group();
    const safeLetter = (letter || 'S').toUpperCase().slice(0, 1);
    const letterMat = this.getOrCreateMat(`word-letter-${safeLetter}`, () =>
      new THREE.MeshStandardMaterial({
        map: this.tex.getWordLetterTexture(safeLetter),
        emissive: '#3a2200',
        emissiveIntensity: 0.35,
        metalness: 0.45,
        roughness: 0.22,
      }),
    );
    const faceGeo = this.getOrCreateGeo('word-letter-box', () => new THREE.BoxGeometry(0.74, 0.74, 0.16));
    const plaque = new THREE.Mesh(faceGeo, [
      this.mats.gold,
      this.mats.gold,
      this.mats.gold,
      this.mats.gold,
      letterMat,
      letterMat,
    ]);
    plaque.frustumCulled = false;

    const halo = new THREE.Mesh(
      this.getOrCreateGeo('word-letter-halo', () => new THREE.TorusGeometry(0.64, 0.04, 8, 24)),
      this.mats.diamond,
    );
    halo.frustumCulled = false;
    g.add(plaque, halo);
    return g;
  }

  buildWeeklyTokenMesh(): THREE.Group {
    const g = new THREE.Group();
    const petalMat = this.getOrCreateMat('weekly-lotus-petal', () =>
      new THREE.MeshStandardMaterial({
        color: '#ff70c8',
        emissive: '#d62291',
        emissiveIntensity: 0.65,
        metalness: 0.52,
        roughness: 0.2,
      }),
    );
    const core = new THREE.Mesh(
      this.getOrCreateGeo('weekly-lotus-core', () => new THREE.OctahedronGeometry(0.32, 0)),
      this.mats.gold,
    );
    core.frustumCulled = false;
    g.add(core);

    const petalGeo = this.getOrCreateGeo('weekly-lotus-petal-geo', () => new THREE.ConeGeometry(0.16, 0.42, 6));
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const p = new THREE.Mesh(petalGeo, petalMat);
      p.position.set(Math.cos(ang) * 0.24, -0.06, Math.sin(ang) * 0.24);
      p.rotation.z = -Math.cos(ang) * 0.72;
      p.rotation.x = Math.sin(ang) * 0.72;
      p.frustumCulled = false;
      g.add(p);
    }

    const halo = new THREE.Mesh(
      this.getOrCreateGeo('weekly-lotus-halo', () => new THREE.TorusGeometry(0.56, 0.04, 8, 24)),
      this.mats.gold,
    );
    halo.frustumCulled = false;
    g.add(halo);
    return g;
  }

  setTreeAssets(trees: THREE.Group[]): void {
    if (!this.assets) return;
    for (const tree of trees) {
      tree.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.frustumCulled = true;
        obj.castShadow = false;
        obj.receiveShadow = false;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          if (!m.userData.__worldBent) {
            m.userData.__worldBent = true;
            if (
              m instanceof THREE.MeshStandardMaterial ||
              m instanceof THREE.MeshPhysicalMaterial ||
              m instanceof THREE.MeshBasicMaterial
            ) {
              applyWorldBend(m);
            }
          }
          if (m instanceof THREE.MeshStandardMaterial) {
            m.envMapIntensity = Math.min(m.envMapIntensity ?? 0.75, 0.75);
            if (m.map && (m.transparent || m.alphaTest > 0)) {
              m.alphaTest = Math.max(m.alphaTest || 0, 0.42);
              m.transparent = false;
              m.side = THREE.DoubleSide;
            }
          }
        }
      });
    }
    this.assets.trees = trees;
  }

  dispose(): void {
    for (const g of this.cachedGeos.values()) g.dispose();
    this.cachedGeos.clear();
    for (const m of this.cachedMats.values()) m.dispose();
    this.cachedMats.clear();
    for (const m of this.cachedShaderMats.values()) m.dispose();
    this.cachedShaderMats.clear();
    for (const mat of Object.values(this.mats)) {
      if (mat instanceof THREE.Material) mat.dispose();
    }
    this.roadGeo.dispose();
    this.walkGeo.dispose();
    this.railGeo.dispose();
    this.postGeo.dispose();
    this.coinMergedGeo.dispose();
    this.coinGlintGeo.dispose();
    this.cardGeo.dispose();
    this.doubleBusBodyGeo.dispose();
    this.jetShuttleBodyGeo.dispose();
    this.vaultCoachBodyGeo.dispose();
    this.tireGeo.dispose();
    this.hubGeo.dispose();
    this.beamConeGeo.dispose();
    this.lightPoolGeo.dispose();
  }
}
