import * as THREE from 'three';

export const worldBendUniforms = {
  uWorldBendY: { value: -0.00145 },
  uWorldBendX: { value: -0.00038 },
};

/**
 * Applies curved horizon vertex bending to world geometry.
 * Road and buildings beyond z < 0 gracefully curve downward (negative uWorldBendY)
 * and slightly leftward (negative uWorldBendX) across the horizon without CPU overhead.
 * Optional groundAoHeightM darkens the lower base of vertical structures so they sit grounded on pavement.
 */
export function applyWorldBend<T extends THREE.Material>(
  material: T,
  groundAoHeightM = 0,
  groundAoStrength = 0,
): T {
  const useAo = groundAoHeightM > 0 && groundAoStrength > 0;
  material.customProgramCacheKey = () =>
    useAo
      ? `sheru-world-bend-ao-${material.type}-${groundAoHeightM.toFixed(1)}-${groundAoStrength.toFixed(2)}`
      : `sheru-world-bend-${material.type}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldBendY = worldBendUniforms.uWorldBendY;
    shader.uniforms.uWorldBendX = worldBendUniforms.uWorldBendX;
    if (useAo) {
      shader.uniforms.uBaseAoHeight = { value: groundAoHeightM };
      shader.uniforms.uBaseAoStrength = { value: groundAoStrength };
    }

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uWorldBendY;
      uniform float uWorldBendX;
      ${useAo ? 'varying float vWorldBaseY;' : ''}`,
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `vec4 mvPosition = vec4( transformed, 1.0 );
      #ifdef USE_BATCHING
        mvPosition = batchingMatrix * mvPosition;
      #endif
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      vec4 bentWorldPos = modelMatrix * mvPosition;
      ${useAo ? 'vWorldBaseY = bentWorldPos.y;' : ''}
      float distAhead = max(0.0, -bentWorldPos.z);
      float distSq = distAhead * distAhead;
      bentWorldPos.y += uWorldBendY * distSq;
      bentWorldPos.x += uWorldBendX * distSq * 0.45;
      mvPosition = viewMatrix * bentWorldPos;
      gl_Position = projectionMatrix * mvPosition;`,
    );

    if (useAo) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
        uniform float uBaseAoHeight;
        uniform float uBaseAoStrength;
        varying float vWorldBaseY;`,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `float aoMask = smoothstep(0.0, max(0.05, uBaseAoHeight), vWorldBaseY);
        gl_FragColor.rgb *= mix(1.0 - uBaseAoStrength, 1.0, aoMask);
        #include <dithering_fragment>`,
      );
    }
  };
  material.needsUpdate = true;
  return material;
}
