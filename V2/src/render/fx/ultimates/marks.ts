/** Annonce au sol d'une frappe : rayon exact, et compte à rebours qui se referme. */
import * as THREE from 'three';
import type { ElementId } from '../../../sim/elements';
import { COLOR, CORE, NOISE, fxTime } from '../shared';
import { shader } from './common';

export class GroundMark {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = {
    uTime: fxTime,
    uRadius: { value: 1 },
    uClose: { value: 0 },
    uAlpha: { value: 0 },
    uColor: { value: new THREE.Color() },
    uCore: { value: new THREE.Color() },
  };

  constructor(element: ElementId) {
    this.uniforms.uColor.value.copy(COLOR[element]);
    this.uniforms.uCore.value.copy(CORE[element]);
    this.mesh = new THREE.Mesh(
      new THREE.RingGeometry(0, 1.12, 48, 8).rotateX(-Math.PI / 2),
      shader(
        this.uniforms,
        /* glsl */ `
        varying vec2 vP;
        void main() {
          vP = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
        /* glsl */ `
        uniform float uTime, uRadius, uClose, uAlpha;
        uniform vec3 uColor, uCore;
        varying vec2 vP;
        ${NOISE}
        float line(float d, float w) { float a = fwidth(d) + 0.004; return 1.0 - smoothstep(w, w + a, d); }
        void main() {
          // Tout est en mètres : le bord dessiné est le bord réel de la zone.
          float r = length(vP) * uRadius;
          float a = atan(vP.y, vP.x);
          float rim = line(abs(r - uRadius), 0.06) + 0.35 * exp(-abs(r - uRadius) * 5.0);
          // Chevrons tournants, dirigés vers le centre.
          float n = floor(uRadius * 5.0);
          float c = abs(fract((a / 6.28318 + uTime * 0.05) * n) - 0.5) * 6.28318 * uRadius / n;
          float chevron = line(abs(uRadius - 0.3 - r + c * 0.8 - 0.1), 0.05) * step(c, 0.32);
          // L'anneau vif se referme sur le centre à l'instant de la frappe.
          float shrink = uRadius * (1.0 - uClose);
          float ring = uClose > 0.0 ? line(abs(r - shrink), 0.05) + 0.4 * smoothstep(0.7, 0.0, r - shrink) * step(shrink, r) : 0.0;
          float inside = step(r, uRadius);
          float fill = inside * (0.045 + 0.1 * uClose) * (0.6 + 0.8 * fbm(vP * uRadius * 1.3 + uTime * 0.3));
          vec3 glow = uColor * (rim * 1.5 + chevron * 1.1 + fill * 1.3) + uCore * ring * inside * 0.9;
          gl_FragColor = vec4(glow * uAlpha, inside * 0.42 * uAlpha);
        }`,
      ),
    );
    this.mesh.position.y = 0.06;
    this.mesh.renderOrder = 2;
  }

  /** `close` : 0 au début de l'annonce, 1 à l'instant de la frappe. */
  show(p: { x: number; z: number } | null, radius: number, close: number, alpha: number): void {
    this.mesh.visible = p !== null && alpha > 0.01;
    if (!p) return;
    this.mesh.position.set(p.x, 0.06, p.z);
    this.mesh.scale.setScalar(radius);
    this.uniforms.uRadius.value = radius;
    this.uniforms.uClose.value = close;
    this.uniforms.uAlpha.value = alpha;
  }
}
