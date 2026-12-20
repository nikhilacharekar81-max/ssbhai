import * as THREE from 'three';
import { DistrictKind } from '../game/ChunkCatalog';
import { applyWorldBend } from '../game/WorldShader';
import { TunnelTransitionState } from '../game/tunnelTransition';
import { LuxuryTextures } from './LuxuryTextures';

/**
 * Sets up Golden-Hour Mumbai Luxury illumination:
 * - Procedural PMREM Sunset-Gold + Diamond Studio reflection map (critical for gleaming 24K gold & chrome)
 * - Shader sky dome with violet twilight zenith -> warm rose-amber -> molten gold horizon
 * - Distant Bandra-Worli-inspired golden cable-stayed skyline bridge, Arabian Sea shimmer, & lit luxury towers
 */
export class LuxuryEnvironment {
  readonly skyDome: THREE.Mesh;
  readonly skylineGroup: THREE.Group;
  readonly sunLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly fog: THREE.FogExp2;
  private pmremRT: THREE.WebGLRenderTarget;
  private readonly skyUniforms: {
    uHorizonColor: { value: THREE.Color };
    uMidColor: { value: THREE.Color };
    uZenithColor: { value: THREE.Color };
    uSunGlowColor: { value: THREE.Color };
    uSkyTime: { value: number };
  };
  private readonly seaMat: THREE.MeshStandardMaterial;
  private readonly groundMat: THREE.MeshStandardMaterial;
  private skyTime = 0;
  private readonly targetFogColor = new THREE.Color('#33244a');
  private targetFogDensity = 0.0036;
  private readonly targetRimColor = new THREE.Color('#6fd4ff');
  private targetRimIntensity = 0.72;
  private readonly targetSunColor = new THREE.Color('#ffe0b5');
  private targetSunIntensity = 1.74;
  private readonly targetHorizonColor = new THREE.Color(0.76, 0.44, 0.34);
  private readonly targetMidColor = new THREE.Color(0.30, 0.24, 0.48);
  private readonly targetZenithColor = new THREE.Color(0.08, 0.12, 0.30);
  private readonly targetSunGlowColor = new THREE.Color(0.95, 0.68, 0.32);
  private readonly targetSeaEmissive = new THREE.Color('#38223d');
  private readonly portalGlowLight: THREE.PointLight;
  private readonly targetPortalLightColor = new THREE.Color('#54f0ff');
  private readonly tmpBlendFogColor = new THREE.Color();
  private readonly tmpBlendRimColor = new THREE.Color();
  private readonly tmpBlendSunColor = new THREE.Color();
  private readonly tmpExitGold = new THREE.Color('#fff0c8');

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, shadowsEnabled: boolean, tex: LuxuryTextures) {
    // 1. Rich twilight-plum city fog matching the lower sky horizon (keeps contrast crisp)
    this.fog = new THREE.FogExp2('#33244a', 0.0036);
    scene.fog = this.fog;

    // 2. Dynamic ThemeEffect sunset-to-neon sky dome with softly drifting procedural cloud bands
    this.skyUniforms = {
      uHorizonColor: { value: new THREE.Color(0.76, 0.44, 0.34) },
      uMidColor: { value: new THREE.Color(0.30, 0.24, 0.48) },
      uZenithColor: { value: new THREE.Color(0.08, 0.12, 0.30) },
      uSunGlowColor: { value: new THREE.Color(0.95, 0.68, 0.32) },
      uSkyTime: { value: 0 },
    };
    const skyGeo = new THREE.SphereGeometry(210, 28, 18);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyUniforms,
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uHorizonColor;
        uniform vec3 uMidColor;
        uniform vec3 uZenithColor;
        uniform vec3 uSunGlowColor;
        uniform float uSkyTime;
        varying vec3 vPos;
        void main() {
          vec3 dir = normalize(vPos);
          float h = clamp(dir.y * 1.38, -0.25, 1.0);
          vec3 col = mix(uHorizonColor, uMidColor, smoothstep(-0.08, 0.30, h));
          col = mix(col, uZenithColor, smoothstep(0.28, 0.85, h));
          // Lower hemisphere gently deepens into atmospheric haze so ground plane edges never pop against sky
          float below = smoothstep(0.02, -0.18, dir.y);
          col = mix(col, uMidColor * 0.55, below);
          // Subtle drifting cloud wisps across mid-sky for living city atmosphere
          float cloudBand = smoothstep(0.02, 0.16, h) * (1.0 - smoothstep(0.28, 0.58, h));
          float wispA = sin(dir.x * 8.5 + uSkyTime * 0.08 + sin(dir.z * 4.2) * 1.4);
          float wispB = cos(dir.z * 7.0 - uSkyTime * 0.05 + dir.x * 3.1);
          float cloud = smoothstep(0.22, 0.88, (wispA * wispB) * 0.5 + 0.5) * cloudBand;
          col = mix(col, uSunGlowColor * 0.92 + uHorizonColor * 0.35, cloud * 0.16);
          vec3 sunDir = normalize(vec3(0.22, 0.16, -0.96));
          float sunDot = max(0.0, dot(dir, sunDir));
          col += uSunGlowColor * pow(sunDot, 16.0) * 0.36;
          col += vec3(1.0, 0.90, 0.72) * pow(sunDot, 180.0) * 0.65;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(this.skyDome);

    // 3. Bake balanced golden-hour studio PMREM reflections so gold & clearcoat gleam without blowing out
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#1d0f2e');

    const skyBowl = new THREE.Mesh(
      new THREE.SphereGeometry(40, 20, 12),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: `
          varying vec3 vP;
          void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
        `,
        fragmentShader: `
          varying vec3 vP;
          void main() {
            float y = normalize(vP).y;
            vec3 ground = vec3(0.10, 0.06, 0.16);
            vec3 horizon = vec3(0.95, 0.52, 0.24);
            vec3 sky = vec3(0.18, 0.14, 0.36);
            vec3 col = mix(ground, horizon, smoothstep(-0.25, 0.08, y));
            col = mix(col, sky, smoothstep(0.08, 0.75, y));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    );
    envScene.add(skyBowl);

    // Controlled overhead softbox + horizon sun specular highlights for crisp chrome/glass reflections
    const topStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 10),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.25, 0.98, 0.62), side: THREE.DoubleSide }),
    );
    topStrip.position.set(0, 18, -8);
    topStrip.lookAt(0, 0, 0);
    envScene.add(topStrip);

    const sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(6, 16),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.75, 1.20, 0.58), side: THREE.DoubleSide }),
    );
    sunDisc.position.set(8, 7, -26);
    sunDisc.lookAt(0, 0, 0);
    envScene.add(sunDisc);

    // Cool cyan & warm amber studio rim panels so dark metal & glass edges pop without over-brightening
    for (const sx of [-18, 18]) {
      const sidePanel = new THREE.Mesh(
        new THREE.PlaneGeometry(24, 14),
        new THREE.MeshBasicMaterial({
          color: sx > 0 ? new THREE.Color(0.45, 0.85, 1.15) : new THREE.Color(1.05, 0.62, 0.36),
          side: THREE.DoubleSide,
        }),
      );
      sidePanel.position.set(sx, 9, -6);
      sidePanel.lookAt(0, 0, 0);
      envScene.add(sidePanel);
    }

    this.pmremRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = this.pmremRT.texture;
    pmrem.dispose();

    // 4. Balanced Sunlit Hemisphere + Warm Sun Key + Cool Sky Rim Lights
    const hemi = new THREE.HemisphereLight('#ffdcb8', '#2c223c', 0.72);
    scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight('#ffe0b5', 1.74);
    this.sunLight.position.set(12, 22, 10);
    this.sunLight.castShadow = shadowsEnabled;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 65;
    this.sunLight.shadow.camera.left = -12;
    this.sunLight.shadow.camera.right = 12;
    this.sunLight.shadow.camera.top = 14;
    this.sunLight.shadow.camera.bottom = -36;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.sunLight.target.position.set(0, 0, -10);
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight('#6fd4ff', 0.72);
    this.rimLight.position.set(-10, 10, -18);
    scene.add(this.rimLight);

    // Reusable ambient portal wash light (zero shadows) illuminating Sheru & road walls near/inside tunnels
    this.portalGlowLight = new THREE.PointLight('#54f0ff', 0, 32, 1.5);
    this.portalGlowLight.position.set(0, 6.2, -10);
    scene.add(this.portalGlowLight);

    // 5. Seamless Wide Ground Basin + Horizon-Blended Arabian Sea (eliminates floating plane cut-off edges)
    this.groundMat = applyWorldBend(
      new THREE.MeshStandardMaterial({
        color: '#33244a',
        metalness: 0.03,
        roughness: 0.96,
        envMapIntensity: 0.12,
        fog: true,
      }),
    );
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(520, 420, 28, 28), this.groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.44, -40);
    ground.frustumCulled = false;
    scene.add(ground);

    this.seaMat = new THREE.MeshStandardMaterial({
      color: '#1b2847',
      emissive: '#38223d',
      emissiveIntensity: 0.32,
      metalness: 0.65,
      roughness: 0.30,
      envMapIntensity: 0.75,
      fog: true,
    });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(540, 320), this.seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, -9.8, -145);
    sea.frustumCulled = false;
    scene.add(sea);

    // 6. Far Mumbai Golden Cable-Stayed Skyline + Lit Luxury Towers across the full horizon
    this.skylineGroup = this.buildSkyline(tex);
    scene.add(this.skylineGroup);
  }

  setDistrictMood(district: DistrictKind, dt: number, tunnelTransition?: TunnelTransitionState): void {
    switch (district) {
      case 'mall':
        // Rose-amber luxury dusk
        this.targetFogColor.set('#3e2348');
        this.targetFogDensity = 0.0035;
        this.targetRimColor.set('#ffb870');
        this.targetRimIntensity = 0.82;
        this.targetSunColor.set('#ffd4a8');
        this.targetSunIntensity = 1.72;
        this.targetHorizonColor.setRGB(0.84, 0.42, 0.38);
        this.targetMidColor.setRGB(0.36, 0.22, 0.48);
        this.targetZenithColor.setRGB(0.11, 0.09, 0.28);
        this.targetSunGlowColor.setRGB(1.0, 0.60, 0.42);
        this.targetSeaEmissive.set('#472244');
        break;
      case 'club':
        // Electric VIP magenta-indigo neon night
        this.targetFogColor.set('#24143e');
        this.targetFogDensity = 0.0040;
        this.targetRimColor.set('#ff6ee6');
        this.targetRimIntensity = 0.96;
        this.targetSunColor.set('#e2c8ff');
        this.targetSunIntensity = 1.48;
        this.targetHorizonColor.setRGB(0.62, 0.24, 0.66);
        this.targetMidColor.setRGB(0.20, 0.12, 0.44);
        this.targetZenithColor.setRGB(0.06, 0.05, 0.22);
        this.targetSunGlowColor.setRGB(0.95, 0.42, 0.90);
        this.targetSeaEmissive.set('#3a154d');
        break;
      case 'hotel':
        // Sapphire-diamond coastal moonlight
        this.targetFogColor.set('#142346');
        this.targetFogDensity = 0.0034;
        this.targetRimColor.set('#8cf2ff');
        this.targetRimIntensity = 0.92;
        this.targetSunColor.set('#d2ecff');
        this.targetSunIntensity = 1.56;
        this.targetHorizonColor.setRGB(0.28, 0.52, 0.78);
        this.targetMidColor.setRGB(0.14, 0.24, 0.48);
        this.targetZenithColor.setRGB(0.05, 0.09, 0.24);
        this.targetSunGlowColor.setRGB(0.55, 0.85, 1.0);
        this.targetSeaEmissive.set('#153658');
        break;
      case 'jet':
        // Golden runway dawn
        this.targetFogColor.set('#2e223d');
        this.targetFogDensity = 0.0033;
        this.targetRimColor.set('#ffd468');
        this.targetRimIntensity = 0.90;
        this.targetSunColor.set('#ffe5a3');
        this.targetSunIntensity = 1.84;
        this.targetHorizonColor.setRGB(0.92, 0.64, 0.30);
        this.targetMidColor.setRGB(0.36, 0.28, 0.46);
        this.targetZenithColor.setRGB(0.10, 0.14, 0.32);
        this.targetSunGlowColor.setRGB(1.0, 0.82, 0.40);
        this.targetSeaEmissive.set('#463222');
        break;
      case 'tunnel':
        // Deep subsea Bandra-Worli cobalt twilight with crisp cyan-gold neon rim contrast
        this.targetFogColor.set('#0a1932');
        this.targetFogDensity = 0.0046;
        this.targetRimColor.set('#54f0ff');
        this.targetRimIntensity = 1.12;
        this.targetSunColor.set('#b8ebff');
        this.targetSunIntensity = 1.32;
        this.targetHorizonColor.setRGB(0.08, 0.30, 0.52);
        this.targetMidColor.setRGB(0.04, 0.12, 0.28);
        this.targetZenithColor.setRGB(0.02, 0.05, 0.14);
        this.targetSunGlowColor.setRGB(0.28, 0.82, 0.98);
        this.targetSeaEmissive.set('#0b2a47');
        break;
      case 'undersea':
        // Luminous deep aquarium teal-sapphire tube
        this.targetFogColor.set('#042138');
        this.targetFogDensity = 0.0050;
        this.targetRimColor.set('#2ef2ff');
        this.targetRimIntensity = 1.24;
        this.targetSunColor.set('#96f4ff');
        this.targetSunIntensity = 1.22;
        this.targetHorizonColor.setRGB(0.04, 0.44, 0.64);
        this.targetMidColor.setRGB(0.02, 0.18, 0.36);
        this.targetZenithColor.setRGB(0.01, 0.06, 0.16);
        this.targetSunGlowColor.setRGB(0.18, 0.90, 1.0);
        this.targetSeaEmissive.set('#064161');
        break;
      case 'metro':
        // Warm amber-brass CST Heritage brick vault cathedral
        this.targetFogColor.set('#2c1914');
        this.targetFogDensity = 0.0046;
        this.targetRimColor.set('#ffcf6b');
        this.targetRimIntensity = 1.18;
        this.targetSunColor.set('#ffd9a0');
        this.targetSunIntensity = 1.38;
        this.targetHorizonColor.setRGB(0.68, 0.34, 0.18);
        this.targetMidColor.setRGB(0.28, 0.14, 0.10);
        this.targetZenithColor.setRGB(0.10, 0.05, 0.06);
        this.targetSunGlowColor.setRGB(1.0, 0.72, 0.30);
        this.targetSeaEmissive.set('#381d12');
        break;
      case 'mansion':
      default:
        this.targetFogColor.set('#33244a');
        this.targetFogDensity = 0.0036;
        this.targetRimColor.set('#6fd4ff');
        this.targetRimIntensity = 0.72;
        this.targetSunColor.set('#ffe0b5');
        this.targetSunIntensity = 1.74;
        this.targetHorizonColor.setRGB(0.76, 0.44, 0.34);
        this.targetMidColor.setRGB(0.30, 0.24, 0.48);
        this.targetZenithColor.setRGB(0.08, 0.12, 0.30);
        this.targetSunGlowColor.setRGB(0.95, 0.68, 0.32);
        this.targetSeaEmissive.set('#38223d');
        break;
    }

    this.skyTime += Math.min(0.05, Math.max(0, dt));
    this.skyUniforms.uSkyTime.value = this.skyTime;

    let desiredFogDensity = this.targetFogDensity;
    let desiredSunIntensity = this.targetSunIntensity;
    let desiredRimIntensity = this.targetRimIntensity;
    let desiredPortalIntensity = 0;

    if (tunnelTransition && tunnelTransition.tunnelKind) {
      // Match ambient wash color & pre-entry fog shift to the upcoming/active tunnel
      if (tunnelTransition.tunnelKind === 'undersea') {
        this.tmpBlendFogColor.set('#042138');
        this.tmpBlendRimColor.set('#2ef2ff');
        this.targetPortalLightColor.set('#36f2ff');
      } else if (tunnelTransition.tunnelKind === 'metro') {
        this.tmpBlendFogColor.set('#2c1914');
        this.tmpBlendRimColor.set('#ffcf6b');
        this.targetPortalLightColor.set('#ffba52');
      } else {
        this.tmpBlendFogColor.set('#0a1932');
        this.tmpBlendRimColor.set('#54f0ff');
        this.targetPortalLightColor.set('#54f0ff');
      }

      if (!tunnelTransition.isInside && tunnelTransition.approachBlend01 > 0) {
        // Anticipatory cross-fade across the final 36m before entering the portal mouth
        const b = tunnelTransition.approachBlend01 * 0.72;
        this.targetFogColor.lerp(this.tmpBlendFogColor, b);
        this.targetRimColor.lerp(this.tmpBlendRimColor, b);
        desiredRimIntensity += tunnelTransition.approachBlend01 * 0.34;
        desiredSunIntensity *= 1 - tunnelTransition.approachBlend01 * 0.16;
      }

      // Deepen exponential fog smoothly inside long tunnels for authentic atmospheric depth cues
      desiredFogDensity += tunnelTransition.fogDensityBoost;

      // Subtle sunlit golden bloom as the player bursts out of the exit portal into Mumbai daylight
      if (tunnelTransition.exitBloom01 > 0) {
        const eb = tunnelTransition.exitBloom01;
        this.tmpBlendSunColor.copy(this.targetSunColor).lerp(this.tmpExitGold, eb * 0.55);
        this.targetSunColor.copy(this.tmpBlendSunColor);
        desiredSunIntensity += eb * 0.42;
        desiredFogDensity = Math.max(0.0029, desiredFogDensity - eb * 0.0009);
      }

      const breathe = 0.90 + 0.10 * Math.sin(this.skyTime * 2.1);
      desiredPortalIntensity = tunnelTransition.ambientGlowStrength01 * 2.4 * breathe;
    }

    const alpha = Math.min(1, dt * (tunnelTransition?.tunnelKind ? 2.4 : 1.45));
    this.fog.color.lerp(this.targetFogColor, alpha);
    this.fog.density += (desiredFogDensity - this.fog.density) * alpha;
    this.groundMat.color.lerp(this.targetFogColor, alpha * 0.85);
    this.rimLight.color.lerp(this.targetRimColor, alpha);
    this.rimLight.intensity += (desiredRimIntensity - this.rimLight.intensity) * alpha;
    this.sunLight.color.lerp(this.targetSunColor, alpha);
    this.sunLight.intensity += (desiredSunIntensity - this.sunLight.intensity) * alpha;
    this.skyUniforms.uHorizonColor.value.lerp(this.targetHorizonColor, alpha);
    this.skyUniforms.uMidColor.value.lerp(this.targetMidColor, alpha);
    this.skyUniforms.uZenithColor.value.lerp(this.targetZenithColor, alpha);
    this.skyUniforms.uSunGlowColor.value.lerp(this.targetSunGlowColor, alpha);
    this.seaMat.emissive.lerp(this.targetSeaEmissive, alpha);
    this.seaMat.emissiveIntensity = 0.30 + Math.sin(this.skyTime * 1.35) * 0.06;

    this.portalGlowLight.color.lerp(this.targetPortalLightColor, alpha);
    this.portalGlowLight.intensity += (desiredPortalIntensity - this.portalGlowLight.intensity) * alpha;
  }

  private buildSkyline(tex: LuxuryTextures): THREE.Group {
    const g = new THREE.Group();
    const skyWinTex = tex.getSkylineWindowTexture();
    const towerMat = new THREE.MeshStandardMaterial({
      color: '#1b1530',
      map: skyWinTex,
      emissiveMap: skyWinTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.55,
      roughness: 0.45,
      metalness: 0.45,
      fog: true,
    });
    const goldEmissive = new THREE.MeshBasicMaterial({ color: '#ffd460', fog: true });
    const diamondEmissive = new THREE.MeshBasicMaterial({ color: '#8ef3ff', fog: true });

    // Shared unit geometries scaled per tower to minimize GPU allocations
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const pylonGeo = new THREE.CylinderGeometry(0.6, 1.5, 42, 8);
    const disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] } = {
      geos: [unitBoxGeo, pylonGeo],
      mats: [towerMat, goldEmissive, diamondEmissive],
    };

    // Full panoramic luxury skyline (including recessed center towers so horizon is never empty)
    for (let i = -10; i <= 10; i++) {
      const isCenter = Math.abs(i) <= 1;
      const x = i * 16 + Math.sin(i * 2.1) * 3.5;
      const z = isCenter ? -168 - Math.abs(i) * 5 : -132 - Math.abs(i) * 4;
      const h = (isCenter ? 24 : 32) + (Math.abs(i * 19) % 30);
      const w = 9 + (Math.abs(i * 7) % 5);
      const b = new THREE.Mesh(unitBoxGeo, towerMat);
      b.scale.set(w, h, w);
      b.position.set(x, h * 0.5 - 12, z);
      g.add(b);

      const crown = new THREE.Mesh(unitBoxGeo, i % 2 === 0 ? goldEmissive : diamondEmissive);
      crown.scale.set(w + 0.6, 0.85, w + 0.6);
      crown.position.set(x, h - 12, z);
      g.add(crown);
    }

    // Intro-facing luxury towers behind the Mansion Gates (+Z)
    for (let i = -4; i <= 4; i++) {
      const x = i * 20 + Math.cos(i * 1.7) * 3;
      const z = 78 + Math.abs(i) * 6;
      const h = 26 + (Math.abs(i * 13) % 24);
      const w = 10 + (Math.abs(i * 5) % 4);
      const b = new THREE.Mesh(unitBoxGeo, towerMat);
      b.scale.set(w, h, w);
      b.position.set(x, h * 0.5 - 10, z);
      g.add(b);

      const crown = new THREE.Mesh(unitBoxGeo, i % 2 === 0 ? goldEmissive : diamondEmissive);
      crown.scale.set(w + 0.6, 0.85, w + 0.6);
      crown.position.set(x, h - 10, z);
      g.add(crown);
    }

    // Golden Sea-Link Inspired Cable-Stayed Bridge across center horizon
    const deck = new THREE.Mesh(unitBoxGeo, goldEmissive);
    deck.scale.set(110, 1.4, 3.2);
    deck.position.set(0, -3.5, -148);
    g.add(deck);

    const pylonLeft = new THREE.Mesh(pylonGeo, goldEmissive);
    pylonLeft.position.set(-22, 10, -148);
    const pylonRight = new THREE.Mesh(pylonGeo, goldEmissive);
    pylonRight.position.set(22, 10, -148);
    g.add(pylonLeft, pylonRight);

    // Subtle bridge cables
    const cableMat = new THREE.LineBasicMaterial({ color: '#ffcf66', transparent: true, opacity: 0.6 });
    disposables.mats.push(cableMat);
    for (const px of [-22, 22]) {
      const top = new THREE.Vector3(px, 29, -148);
      for (let s = -4; s <= 4; s++) {
        if (s === 0) continue;
        const pts = [top, new THREE.Vector3(px + s * 6.5, -3.5, -148)];
        const cableGeo = new THREE.BufferGeometry().setFromPoints(pts);
        disposables.geos.push(cableGeo);
        const line = new THREE.Line(cableGeo, cableMat);
        g.add(line);
      }
    }

    g.userData.__disposables = disposables;
    return g;
  }

  setShadowsEnabled(enabled: boolean): void {
    this.sunLight.castShadow = enabled;
  }

  dispose(): void {
    this.pmremRT.dispose();
    const disposables = this.skylineGroup?.userData.__disposables as
      | { geos: THREE.BufferGeometry[]; mats: THREE.Material[] }
      | undefined;
    if (disposables) {
      for (const geo of disposables.geos) geo.dispose();
      for (const mat of disposables.mats) mat.dispose();
    }
    this.skylineGroup.parent?.remove(this.skylineGroup);
  }
}
