import * as THREE from 'three';
import { groundHeightAt, PLAYABLE_RADIUS } from './terrain';
import type { ProceduralTexturePack } from './textures';
import type { WorldCollider } from './world';

export type MonsterAIState = 'patrol' | 'chase' | 'windup' | 'attack' | 'hitstun' | 'dead';

export interface MonsterAttackEvent {
  origin: THREE.Vector3;
  damage: number;
}

function createLatheLimb(profile: Array<[number, number]>, segments = 14): THREE.LatheGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.computeVertexNormals();
  return geo;
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

const _toPlayer = new THREE.Vector3();
const _toHome = new THREE.Vector3();

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function buildMonsterCrescentGeo(
  innerR: number,
  outerR: number,
  arcSpan: number,
  arcSegs = 48,
  radSegs = 8,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= arcSegs; i++) {
    const u = i / arcSegs;
    const angle = Math.PI * 0.5 - arcSpan * 0.5 + u * arcSpan;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const belly = Math.pow(Math.sin(u * Math.PI), 0.48);
    const rOut = innerR + (outerR - innerR) * (0.14 + 0.86 * belly);

    for (let j = 0; j <= radSegs; j++) {
      const v = j / radSegs;
      const r = THREE.MathUtils.lerp(innerR, rOut, v);
      const camber = Math.sin(u * Math.PI) * 0.07 * (v - 0.5);
      positions.push(cosA * r, sinA * r, camber);
      uvs.push(u, v);
    }
  }

  const stride = radSegs + 1;
  for (let i = 0; i < arcSegs; i++) {
    for (let j = 0; j < radSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createMonsterSwipeShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uProgress: { value: 0 },
      uOpacity: { value: 0 },
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(1.45, 0.76, 0.30) },
      uEdgeColor: { value: new THREE.Color(0.86, 0.16, 0.06) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uProgress;
      uniform float uOpacity;
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.002) discard;

        float head = mix(-0.14, 1.38, uProgress);
        float behind = head - vUv.x;
        float leadMask = smoothstep(-0.05, 0.11, behind);
        float tailMask = 1.0 - smoothstep(0.06, 0.68, behind);
        float sweepMask = leadMask * tailMask;

        float endFade = pow(clamp(sin(vUv.x * 3.14159265), 0.0, 1.0), 0.42);
        float outerFeather = smoothstep(1.0, 0.60, vUv.y);
        float innerFeather = smoothstep(0.0, 0.52, vUv.y);
        float radialProfile = pow(clamp(outerFeather * innerFeather * 2.35, 0.0, 1.0), 1.45);

        // Soft 3-claw ember rake filaments instead of a flat hard stripe
        float claw1 = exp(-pow((vUv.y - 0.50) * 8.2, 2.0));
        float claw2 = exp(-pow((vUv.y - 0.67) * 8.6, 2.0));
        float claw3 = exp(-pow((vUv.y - 0.82) * 9.5, 2.0));
        float clawBands = claw1 * 0.65 + claw2 * 0.92 + claw3 * 0.80;

        float smoke1 = 0.5 + 0.5 * sin(vUv.y * 19.0 - vUv.x * 8.0 + uTime * 15.0);
        float smoke2 = 0.5 + 0.5 * sin(vUv.y * 31.0 + vUv.x * 13.0 - uTime * 21.0);
        float wisp = mix(0.55, 1.15, smoke1 * 0.6 + smoke2 * 0.4);
        float tailDissolve = smoothstep(0.0, 0.58, tailMask + (smoke1 - 0.45) * 0.36);

        float alpha = clamp(
          sweepMask * endFade * (radialProfile * 0.48 + radialProfile * clawBands * 0.85) * wisp * tailDissolve * uOpacity * 1.25,
          0.0,
          1.0
        );
        vec3 col = mix(uEdgeColor, uCoreColor, clamp(clawBands * 0.72 + leadMask * (1.0 - tailMask) * 0.25, 0.0, 1.0));
        col *= 0.82 + clawBands * 0.55;

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export class DemonMonster {
  public readonly group: THREE.Group;
  public readonly homePos: THREE.Vector3;
  public readonly position: THREE.Vector3;
  public yaw = 0;

  public maxHp = 100;
  public hp = 100;
  public state: MonsterAIState = 'patrol';

  // Articulated rig nodes
  private pelvis: THREE.Group;
  private waist: THREE.Group;
  private chest: THREE.Group;
  private head: THREE.Group;
  private leftShoulder: THREE.Group;
  private leftElbow: THREE.Group;
  private rightShoulder: THREE.Group;
  private rightElbow: THREE.Group;
  private leftHip: THREE.Group;
  private leftKnee: THREE.Group;
  private rightHip: THREE.Group;
  private rightKnee: THREE.Group;
  private leftWing: THREE.Group;
  private rightWing: THREE.Group;
  private tail1: THREE.Group;
  private tail2: THREE.Group;
  private tail3: THREE.Group;
  private swipeArcMesh: THREE.Mesh;
  private swipeMat: THREE.ShaderMaterial;
  private attackLight: THREE.PointLight;
  private attackLightIntensity = 0;
  private leftClawGlow: THREE.Sprite;
  private rightClawGlow: THREE.Sprite;
  private hpBarGroup: THREE.Group;
  private hpBarFill: THREE.Mesh;

  // Animation & AI timers
  private gaitPhase = Math.random() * Math.PI * 2;
  private animTime = Math.random() * 10;
  private patrolAngle = Math.random() * Math.PI * 2;
  private patrolTimer = 1.5 + Math.random() * 2;
  private stateTimer = 0;
  private attackCooldown = 0;
  private attackSwingHand: 'left' | 'right' = 'right';
  private attackHitFired = false;
  private hitFlash = 0;
  private knockbackVel = new THREE.Vector3();
  private skinMat: THREE.MeshStandardMaterial;
  private disposables: Array<{ dispose: () => void }> = [];

  constructor(spawnX: number, spawnZ: number, textures: ProceduralTexturePack) {
    this.group = new THREE.Group();
    this.group.name = 'DemonGargoyleMonster';

    const gy = groundHeightAt(spawnX, spawnZ);
    this.homePos = new THREE.Vector3(spawnX, gy, spawnZ);
    this.position = new THREE.Vector3(spawnX, gy, spawnZ);
    this.yaw = Math.random() * Math.PI * 2;
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;

    // Materials matching 3274.png
    this.skinMat = new THREE.MeshStandardMaterial({
      map: textures.demonSkin,
      color: 0xa65054,
      roughness: 0.64,
      metalness: 0.06,
      emissive: 0x000000,
    });
    const faceMat = new THREE.MeshStandardMaterial({
      map: textures.demonFace,
      roughness: 0.56,
      metalness: 0.05,
    });
    const hornMat = new THREE.MeshStandardMaterial({
      color: 0x5c4c3a,
      roughness: 0.72,
      metalness: 0.12,
    });
    const spikeMat = new THREE.MeshStandardMaterial({
      color: 0xbda27a,
      roughness: 0.52,
      metalness: 0.08,
    });
    const clawMat = new THREE.MeshStandardMaterial({
      color: 0x261a1c,
      roughness: 0.35,
      metalness: 0.28,
    });
    const wingMembraneMat = new THREE.MeshStandardMaterial({
      map: textures.demonWing,
      color: 0xb56d65,
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const leatherMat = new THREE.MeshStandardMaterial({
      color: 0x5c422c,
      roughness: 0.84,
      metalness: 0.06,
    });
    const steelBuckleMat = new THREE.MeshStandardMaterial({
      color: 0x8a929c,
      roughness: 0.34,
      metalness: 0.82,
    });
    this.swipeMat = createMonsterSwipeShaderMaterial();

    this.disposables.push(
      this.skinMat,
      faceMat,
      hornMat,
      spikeMat,
      clawMat,
      wingMembraneMat,
      leatherMat,
      steelBuckleMat,
      this.swipeMat,
    );

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.disposables.push(g);
      return g;
    };

    // Scale monster slightly larger & more imposing than hero (~2.15m tall)
    const scaleRoot = new THREE.Group();
    scaleRoot.scale.setScalar(1.16);
    this.group.add(scaleRoot);

    // Contact shadow
    const shadowGeo = trackGeo(new THREE.PlaneGeometry(1.45, 1.45));
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    this.disposables.push(shadowMat);
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.03;
    this.group.add(shadow);

    // Pelvis + Studded Belt + Octagonal Steel Buckle + Ragged Leather Loincloth
    this.pelvis = new THREE.Group();
    this.pelvis.position.set(0, 0.94, 0);
    scaleRoot.add(this.pelvis);

    const pelvisGeo = trackGeo(
      createLatheLimb([
        [0.02, -0.09],
        [0.148, -0.04],
        [0.165, 0.04],
        [0.145, 0.14],
      ], 16),
    );
    pelvisGeo.scale(1.1, 1, 0.78);
    const pelvisMesh = new THREE.Mesh(pelvisGeo, this.skinMat);
    pelvisMesh.castShadow = true;
    this.pelvis.add(pelvisMesh);

    const belt = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.168, 0.175, 0.08, 16)), leatherMat);
    belt.scale.set(1.12, 1, 0.82);
    belt.position.y = 0.1;
    belt.castShadow = true;
    this.pelvis.add(belt);

    const buckle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.052, 0.052, 0.025, 8)), steelBuckleMat);
    buckle.rotation.x = Math.PI * 0.5;
    buckle.position.set(0, 0.1, 0.142);
    this.pelvis.add(buckle);

    // Ragged leather loincloth strips
    for (let sIdx = -2; sIdx <= 2; sIdx++) {
      const stripLen = 0.28 + (sIdx === 0 ? 0.12 : Math.abs(sIdx) === 1 ? 0.05 : 0);
      const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.068, stripLen, 0.018)), leatherMat);
      const ang = sIdx * 0.36;
      strip.position.set(Math.sin(ang) * 0.155, 0.05 - stripLen * 0.48, Math.cos(ang) * 0.125);
      strip.rotation.y = ang;
      strip.rotation.x = -0.08;
      strip.castShadow = true;
      this.pelvis.add(strip);
    }

    // 3-Segment Articulated Spiked Demon Tail
    const spikeGeo = trackGeo(new THREE.ConeGeometry(0.016, 0.072, 6));
    this.tail1 = new THREE.Group();
    this.tail1.position.set(0, 0.04, -0.11);
    this.pelvis.add(this.tail1);
    const t1Mesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.042, 0.058, 0.38, 10)), this.skinMat);
    t1Mesh.rotation.x = -Math.PI * 0.42;
    t1Mesh.position.set(0, -0.04, -0.18);
    this.tail1.add(t1Mesh);

    this.tail2 = new THREE.Group();
    this.tail2.position.set(0, -0.09, -0.35);
    this.tail1.add(this.tail2);
    const t2Mesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.028, 0.042, 0.40, 10)), this.skinMat);
    t2Mesh.rotation.x = -Math.PI * 0.48;
    t2Mesh.position.set(0, 0.02, -0.19);
    this.tail2.add(t2Mesh);

    this.tail3 = new THREE.Group();
    this.tail3.position.set(0, 0.03, -0.38);
    this.tail2.add(this.tail3);
    const t3Mesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.014, 0.028, 0.36, 8)), this.skinMat);
    t3Mesh.rotation.x = -Math.PI * 0.45;
    t3Mesh.position.set(0, 0.04, -0.17);
    const tailTip = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.046, 0.14, 4)), hornMat);
    tailTip.scale.set(1.2, 1, 0.45);
    tailTip.rotation.x = -Math.PI * 0.45;
    tailTip.position.set(0, 0.07, -0.36);
    this.tail3.add(t3Mesh, tailTip);

    // Tail ridge spikes
    for (let sp = 0; sp < 3; sp++) {
      const ts = new THREE.Mesh(spikeGeo, spikeMat);
      ts.position.set(0, 0.045, -0.08 - sp * 0.11);
      ts.rotation.x = -0.35;
      this.tail2.add(ts);
    }

    // Waist & Muscular Chest
    this.waist = new THREE.Group();
    this.waist.position.set(0, 0.14, 0);
    this.pelvis.add(this.waist);

    const abGeo = trackGeo(
      createLatheLimb([
        [0.136, 0.0],
        [0.142, 0.08],
        [0.156, 0.16],
        [0.168, 0.21],
      ], 16),
    );
    abGeo.scale(1.08, 1, 0.76);
    const abMesh = new THREE.Mesh(abGeo, this.skinMat);
    abMesh.castShadow = true;
    this.waist.add(abMesh);

    this.chest = new THREE.Group();
    this.chest.position.set(0, 0.20, 0);
    this.waist.add(this.chest);

    const chestGeo = trackGeo(
      createLatheLimb([
        [0.162, 0.0],
        [0.195, 0.10],
        [0.215, 0.20],
        [0.192, 0.27],
        [0.095, 0.31],
        [0.068, 0.32],
      ], 18),
    );
    chestGeo.scale(1.18, 1, 0.78);
    const chestMesh = new THREE.Mesh(chestGeo, this.skinMat);
    chestMesh.castShadow = true;
    this.chest.add(chestMesh);

    // Muscular demon pecs + collar bone spikes
    const pecGeo = trackGeo(new THREE.SphereGeometry(0.092, 12, 10));
    pecGeo.scale(1.08, 0.85, 0.6);
    for (const side of [-1, 1]) {
      const pec = new THREE.Mesh(pecGeo, this.skinMat);
      pec.position.set(side * 0.09, 0.155, 0.105);
      pec.rotation.y = side * -0.18;
      this.chest.add(pec);

      for (let k = 0; k < 2; k++) {
        const sp = new THREE.Mesh(spikeGeo, spikeMat);
        sp.position.set(side * (0.12 + k * 0.055), 0.295 - k * 0.02, 0.02);
        sp.rotation.z = side * (-0.35 - k * 0.22);
        this.chest.add(sp);
      }
    }

    // Articulated Bat / Gargoyle Wings attached to upper back of chest
    const buildWing = (side: -1 | 1) => {
      const wingRoot = new THREE.Group();
      wingRoot.position.set(side * 0.11, 0.23, -0.12);
      this.chest.add(wingRoot);

      // Wing bone arm & thumb claw
      const strut1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.022, 0.028, 0.56, 8)), this.skinMat);
      strut1.rotation.z = side * -1.05;
      strut1.position.set(side * 0.24, 0.18, -0.04);
      strut1.castShadow = true;
      wingRoot.add(strut1);

      const wingThumb = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.016, 0.085, 6)), clawMat);
      wingThumb.position.set(side * 0.49, 0.34, -0.05);
      wingThumb.rotation.z = side * -0.35;
      wingRoot.add(wingThumb);

      // Scalloped leathery bat wing shape
      const wShape = new THREE.Shape();
      wShape.moveTo(0, 0);
      wShape.lineTo(0.48, 0.32);
      wShape.lineTo(0.86, 0.14);
      wShape.quadraticCurveTo(0.68, -0.14, 0.54, -0.34);
      wShape.quadraticCurveTo(0.42, -0.18, 0.28, -0.38);
      wShape.quadraticCurveTo(0.16, -0.20, 0.04, -0.34);
      wShape.closePath();

      const wGeo = trackGeo(new THREE.ShapeGeometry(wShape, 8));
      const wMesh = new THREE.Mesh(wGeo, wingMembraneMat);
      wMesh.scale.x = side;
      wMesh.position.set(0, 0.02, -0.05);
      wMesh.rotation.y = side * 0.28;
      wMesh.castShadow = true;
      wingRoot.add(wMesh);

      return wingRoot;
    };

    this.leftWing = buildWing(-1);
    this.rightWing = buildWing(1);

    // Neck, Demonic Head, Curved Ribbed Horns & Bat Ears
    const neck = new THREE.Group();
    neck.position.set(0, 0.315, 0.01);
    this.chest.add(neck);
    const neckMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.058, 0.072, 0.10, 12)), this.skinMat);
    neckMesh.position.y = 0.04;
    neck.add(neckMesh);

    this.head = new THREE.Group();
    this.head.position.set(0, 0.095, 0.015);
    neck.add(this.head);

    const skullGeo = trackGeo(new THREE.SphereGeometry(0.118, 22, 18));
    skullGeo.rotateY(-Math.PI / 2);
    skullGeo.scale(0.90, 1.12, 1.02);
    const skullMesh = new THREE.Mesh(skullGeo, faceMat);
    skullMesh.position.y = 0.105;
    skullMesh.castShadow = true;
    this.head.add(skullMesh);

    // Pointed bat ears
    const earGeo = trackGeo(new THREE.ConeGeometry(0.026, 0.125, 6));
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, this.skinMat);
      ear.position.set(side * 0.125, 0.145, -0.015);
      ear.rotation.z = side * -1.05;
      ear.rotation.y = side * -0.25;
      this.head.add(ear);
    }

    // Large Curved Ribbed Demon Horns (TubeGeometry along CatmullRomCurve3!)
    for (const side of [-1, 1]) {
      const hornCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.072, 0.185, 0.015),
        new THREE.Vector3(side * 0.155, 0.255, 0.01),
        new THREE.Vector3(side * 0.178, 0.365, -0.02),
        new THREE.Vector3(side * 0.125, 0.455, 0.025),
      ]);
      const hornGeo = trackGeo(new THREE.TubeGeometry(hornCurve, 14, 0.026, 8, false));
      // Taper horn radius along curve
      const hPos = hornGeo.attributes.position;
      for (let i = 0; i < hPos.count; i++) {
        const py = hPos.getY(i);
        const t = THREE.MathUtils.clamp((py - 0.185) / 0.27, 0, 1);
        const center = hornCurve.getPoint(t);
        const shrink = 1 - t * 0.82;
        hPos.setXYZ(
          i,
          center.x + (hPos.getX(i) - center.x) * shrink,
          center.y + (hPos.getY(i) - center.y) * shrink,
          center.z + (hPos.getZ(i) - center.z) * shrink,
        );
      }
      hornGeo.computeVertexNormals();
      const hornMesh = new THREE.Mesh(hornGeo, hornMat);
      hornMesh.castShadow = true;
      this.head.add(hornMesh);
    }

    // Articulated Spiked Arms & Clawed Hands
    const buildArm = (side: -1 | 1) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.252, 0.245, 0);
      this.chest.add(shoulder);

      const deltoid = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.072, 14, 12)), this.skinMat);
      deltoid.castShadow = true;
      shoulder.add(deltoid);

      // Shoulder bone spikes
      for (let k = 0; k < 2; k++) {
        const sp = new THREE.Mesh(spikeGeo, spikeMat);
        sp.position.set(side * 0.062, 0.032 - k * 0.045, (k - 0.5) * 0.035);
        sp.rotation.z = side * -1.05;
        shoulder.add(sp);
      }

      const upperArmGeo = trackGeo(
        createLatheLimb([
          [0.048, -0.28],
          [0.056, -0.18],
          [0.062, -0.10],
          [0.058, 0.0],
        ], 14),
      );
      const upperArm = new THREE.Mesh(upperArmGeo, this.skinMat);
      upperArm.castShadow = true;
      shoulder.add(upperArm);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.28, 0);
      shoulder.add(elbow);

      const elbowBall = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.05, 12, 10)), this.skinMat);
      elbow.add(elbowBall);

      const forearmGeo = trackGeo(
        createLatheLimb([
          [0.036, -0.26],
          [0.045, -0.16],
          [0.052, -0.07],
          [0.048, 0.0],
        ], 14),
      );
      const forearm = new THREE.Mesh(forearmGeo, this.skinMat);
      forearm.castShadow = true;
      elbow.add(forearm);

      // Forearm spikes
      for (let k = 0; k < 2; k++) {
        const fSp = new THREE.Mesh(spikeGeo, spikeMat);
        fSp.position.set(side * 0.046, -0.08 - k * 0.075, -0.015);
        fSp.rotation.z = side * -1.2;
        elbow.add(fSp);
      }

      // Clawed Hand
      const palm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.038, 0.085, 0.078)), this.skinMat);
      palm.position.set(0, -0.30, 0.004);
      palm.castShadow = true;
      elbow.add(palm);

      const clawGeo = trackGeo(new THREE.ConeGeometry(0.01, 0.065, 5));
      for (let f = 0; f < 4; f++) {
        const claw = new THREE.Mesh(clawGeo, clawMat);
        claw.position.set(0, -0.365, (f - 1.5) * 0.019);
        claw.rotation.x = Math.PI;
        claw.rotation.z = side * -0.22;
        elbow.add(claw);
      }

      const clawGlowMat = new THREE.SpriteMaterial({
        map: textures.sparkSprite,
        color: 0xff7b36,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.disposables.push(clawGlowMat);
      const clawGlow = new THREE.Sprite(clawGlowMat);
      clawGlow.position.set(0, -0.34, 0.02);
      clawGlow.scale.setScalar(0.58);
      elbow.add(clawGlow);

      return { shoulder, elbow, clawGlow };
    };

    const leftArm = buildArm(-1);
    const rightArm = buildArm(1);
    this.leftShoulder = leftArm.shoulder;
    this.leftElbow = leftArm.elbow;
    this.leftClawGlow = leftArm.clawGlow;
    this.rightShoulder = rightArm.shoulder;
    this.rightElbow = rightArm.elbow;
    this.rightClawGlow = rightArm.clawGlow;

    // Articulated Muscular Spiked Legs & Clawed Feet
    const buildLeg = (side: -1 | 1) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.11, -0.04, 0);
      this.pelvis.add(hip);

      const hipBall = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.076, 12, 10)), this.skinMat);
      hip.add(hipBall);

      const thighGeo = trackGeo(
        createLatheLimb([
          [0.06, -0.41],
          [0.072, -0.28],
          [0.082, -0.14],
          [0.080, 0.0],
        ], 14),
      );
      thighGeo.scale(0.95, 1, 1.06);
      const thigh = new THREE.Mesh(thighGeo, this.skinMat);
      thigh.castShadow = true;
      hip.add(thigh);

      // Outer thigh spikes
      for (let k = 0; k < 2; k++) {
        const tSp = new THREE.Mesh(spikeGeo, spikeMat);
        tSp.position.set(side * 0.078, -0.14 - k * 0.11, 0);
        tSp.rotation.z = side * -1.3;
        hip.add(tSp);
      }

      const knee = new THREE.Group();
      knee.position.set(0, -0.415, 0);
      hip.add(knee);

      const kneeBall = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.058, 12, 10)), this.skinMat);
      knee.add(kneeBall);

      const shinGeo = trackGeo(
        createLatheLimb([
          [0.040, -0.40],
          [0.048, -0.28],
          [0.062, -0.15],
          [0.056, 0.0],
        ], 14),
      );
      const shin = new THREE.Mesh(shinGeo, this.skinMat);
      shin.castShadow = true;
      knee.add(shin);

      // Clawed demon foot
      const foot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.094, 0.052, 0.21)), this.skinMat);
      foot.position.set(0, -0.435, 0.052);
      foot.castShadow = true;
      knee.add(foot);

      const toeClawGeo = trackGeo(new THREE.ConeGeometry(0.014, 0.072, 5));
      for (let t = 0; t < 4; t++) {
        const tClaw = new THREE.Mesh(toeClawGeo, clawMat);
        tClaw.rotation.x = Math.PI * 0.52;
        tClaw.position.set((t - 1.5) * 0.022, -0.445, 0.18);
        knee.add(tClaw);
      }

      return { hip, knee };
    };

    const leftLeg = buildLeg(-1);
    const rightLeg = buildLeg(1);
    this.leftHip = leftLeg.hip;
    this.leftKnee = leftLeg.knee;
    this.rightHip = rightLeg.hip;
    this.rightKnee = rightLeg.knee;

    // Soft Volumetric Claw Swipe Crescent & Dynamic Ember Attack Light
    const swipeGeo = trackGeo(buildMonsterCrescentGeo(0.62, 1.38, Math.PI * 0.92, 48, 8));
    this.swipeArcMesh = new THREE.Mesh(swipeGeo, this.swipeMat);
    this.swipeArcMesh.position.set(0, 1.34, 0.48);
    this.swipeArcMesh.rotation.set(Math.PI * 0.48, -0.34, 0.14);
    this.swipeArcMesh.visible = false;
    this.swipeArcMesh.frustumCulled = false;
    this.group.add(this.swipeArcMesh);

    this.attackLight = new THREE.PointLight(0xff6b2b, 0, 5.8, 2);
    this.attackLight.castShadow = false;
    this.attackLight.position.set(0, 1.45, 0.9);
    this.group.add(this.attackLight);

    // Floating Overhead HP Bar (hidden until hurt or engaging player)
    this.hpBarGroup = new THREE.Group();
    this.hpBarGroup.position.set(0, 2.55, 0);
    this.hpBarGroup.visible = false;
    this.group.add(this.hpBarGroup);

    const barBgMat = new THREE.MeshBasicMaterial({ color: 0x111827, side: THREE.DoubleSide });
    const barFillMat = new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide });
    this.disposables.push(barBgMat, barFillMat);

    const barBg = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.1, 0.13)), barBgMat);
    this.hpBarFill = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.02, 0.085)), barFillMat);
    this.hpBarFill.position.z = 0.005;
    this.hpBarGroup.add(barBg, this.hpBarFill);
  }

  public takeDamage(amount: number, attackerPos: THREE.Vector3): boolean {
    if (this.state === 'dead') return false;
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlash = 1.0;

    // Knockback impulse away from player
    _toPlayer.copy(this.position).sub(attackerPos);
    _toPlayer.y = 0;
    if (_toPlayer.lengthSq() > 0.001) {
      _toPlayer.normalize();
      this.knockbackVel.copy(_toPlayer).multiplyScalar(7.5);
    }

    if (this.hp <= 0) {
      this.state = 'dead';
      this.stateTimer = 0;
      this.hpBarGroup.visible = false;
      this.swipeMat.uniforms.uOpacity.value = 0;
      this.swipeArcMesh.visible = false;
      return true; // defeated!
    }

    // Brief hitstun interrupt if not mid-strike
    if (this.state !== 'attack') {
      this.state = 'hitstun';
      this.stateTimer = 0.28;
    }
    return false;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    colliders: WorldCollider[],
    onMonsterAttackHit: (ev: MonsterAttackEvent) => void,
    getSurfaceHeight: (x: number, z: number, currentFootY?: number) => number = groundHeightAt,
    playerAlive = true,
  ): void {
    this.animTime += dt;
    if (this.attackCooldown > 0) {
      this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    }

    // Hit flash fade
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt * 4.5);
      this.skinMat.emissive.setRGB(this.hitFlash * 0.85, this.hitFlash * 0.25, 0.05 * this.hitFlash);
    }

    // Knockback decay
    if (this.knockbackVel.lengthSq() > 0.01) {
      this.position.x += this.knockbackVel.x * dt;
      this.position.z += this.knockbackVel.z * dt;
      this.knockbackVel.multiplyScalar(Math.max(0, 1 - dt * 9));
    }

    // Handle Dead / Heart-Clutch Collapse / Respawn state
    if (this.state === 'dead') {
      this.stateTimer += dt;
      const t = this.stateTimer;

      // Smoothly extinguish attack lights & embers
      this.attackLightIntensity = THREE.MathUtils.damp(this.attackLightIntensity, 0, 14, dt);
      this.attackLight.intensity = this.attackLightIntensity;
      (this.leftClawGlow.material as THREE.SpriteMaterial).opacity = 0;
      (this.rightClawGlow.material as THREE.SpriteMaterial).opacity = 0;
      this.swipeMat.uniforms.uOpacity.value = 0;
      this.swipeArcMesh.visible = false;

      // Phase 1 (0..0.42s): Sudden clutch over the heart + stagger
      // Phase 2 (0.45..1.05s): Knees buckle & drop down while holding heart
      // Phase 3 (0.95..1.85s): Slowly topple forward-sideways onto the ground
      const clutch = smoothstep01(0, 0.34, t);
      const kneel = smoothstep01(0.42, 1.04, t);
      const fall = smoothstep01(0.92, 1.84, t);
      const tremble = Math.sin(this.animTime * 24) * 0.035 * clutch * (1 - fall);

      // Right hand clutches tightly over left-center chest (heart); left arm supports across chest
      this.rightShoulder.rotation.x = THREE.MathUtils.damp(this.rightShoulder.rotation.x, -0.88 * clutch, 16, dt);
      this.rightShoulder.rotation.y = THREE.MathUtils.damp(this.rightShoulder.rotation.y, -0.48 * clutch, 16, dt);
      this.rightShoulder.rotation.z = THREE.MathUtils.damp(this.rightShoulder.rotation.z, -0.42 * clutch + tremble, 16, dt);
      this.rightElbow.rotation.x = THREE.MathUtils.damp(this.rightElbow.rotation.x, -1.84 * clutch, 16, dt);

      this.leftShoulder.rotation.x = THREE.MathUtils.damp(this.leftShoulder.rotation.x, -0.68 * clutch, 14, dt);
      this.leftShoulder.rotation.y = THREE.MathUtils.damp(this.leftShoulder.rotation.y, 0.38 * clutch, 14, dt);
      this.leftShoulder.rotation.z = THREE.MathUtils.damp(this.leftShoulder.rotation.z, 0.32 * clutch - tremble, 14, dt);
      this.leftElbow.rotation.x = THREE.MathUtils.damp(this.leftElbow.rotation.x, -1.56 * clutch, 14, dt);

      // Agony hunch & head drop
      this.waist.rotation.x = THREE.MathUtils.damp(this.waist.rotation.x, 0.24 * clutch + 0.14 * kneel, 10, dt);
      this.chest.rotation.x = THREE.MathUtils.damp(this.chest.rotation.x, 0.28 * clutch + 0.12 * kneel, 10, dt);
      this.chest.rotation.y = THREE.MathUtils.damp(this.chest.rotation.y, -0.14 * clutch + tremble * 1.4, 10, dt);
      const headPain = clutch * (1 - kneel) * -0.26 + kneel * 0.42;
      this.head.rotation.x = THREE.MathUtils.damp(this.head.rotation.x, headPain, 10, dt);

      // Buckling knees & legs folding cleanly behind as it collapses
      this.leftHip.rotation.x = THREE.MathUtils.damp(this.leftHip.rotation.x, -0.46 * kneel + 0.38 * fall, 10, dt);
      this.rightHip.rotation.x = THREE.MathUtils.damp(this.rightHip.rotation.x, -0.34 * kneel + 0.32 * fall, 10, dt);
      this.leftKnee.rotation.x = THREE.MathUtils.damp(this.leftKnee.rotation.x, 1.44 * kneel - 0.52 * fall, 10, dt);
      this.rightKnee.rotation.x = THREE.MathUtils.damp(this.rightKnee.rotation.x, 1.38 * kneel - 0.48 * fall, 10, dt);
      this.pelvis.position.y = THREE.MathUtils.damp(this.pelvis.position.y, 0.94 - 0.36 * kneel - 0.14 * fall, 10, dt);

      // Wings & tail go limp
      this.leftWing.rotation.y = THREE.MathUtils.damp(this.leftWing.rotation.y, 0.62 * clutch + 0.22 * fall, 8, dt);
      this.rightWing.rotation.y = THREE.MathUtils.damp(this.rightWing.rotation.y, -0.62 * clutch - 0.22 * fall, 8, dt);
      this.tail1.rotation.y = THREE.MathUtils.damp(this.tail1.rotation.y, 0.18 * fall, 6, dt);
      this.tail2.rotation.y = THREE.MathUtils.damp(this.tail2.rotation.y, 0.22 * fall, 6, dt);
      this.tail3.rotation.y = THREE.MathUtils.damp(this.tail3.rotation.y, 0.25 * fall, 6, dt);

      // Slow forward-sideways topple onto the grass (resting cleanly above terrain)
      const groundAt = getSurfaceHeight(this.position.x, this.position.z, this.position.y);
      this.position.y = THREE.MathUtils.damp(this.position.y, groundAt, 16, dt);
      this.group.position.set(this.position.x, this.position.y + 0.22 * fall, this.position.z);
      this.group.rotation.x = THREE.MathUtils.lerp(0, Math.PI * 0.45, fall);
      this.group.rotation.z = THREE.MathUtils.lerp(0, 0.22, fall);

      const shrink = t > 2.65 ? Math.max(0, 1 - (t - 2.65) * 1.4) : 1;
      this.group.scale.setScalar(shrink);
      this.group.visible = shrink > 0.01;

      if (t >= 12.0) {
        // Respawn at home territory with clean pose reset
        this.hp = this.maxHp;
        this.position.copy(this.homePos);
        this.state = 'patrol';
        this.stateTimer = 0;
        this.group.position.copy(this.position);
        this.group.rotation.set(0, this.yaw, 0);
        this.group.scale.setScalar(1);
        this.group.visible = true;
        this.pelvis.position.y = 0.94;
        this.waist.rotation.set(0, 0, 0);
        this.chest.rotation.set(0, 0, 0);
        this.head.rotation.set(0, 0, 0);
        this.leftShoulder.rotation.set(0, 0, -0.22);
        this.leftElbow.rotation.set(-0.58, 0, 0);
        this.rightShoulder.rotation.set(0, 0, 0.22);
        this.rightElbow.rotation.set(-0.58, 0, 0);
        this.leftHip.rotation.set(0, 0, 0);
        this.rightHip.rotation.set(0, 0, 0);
        this.leftKnee.rotation.set(0.08, 0, 0);
        this.rightKnee.rotation.set(0.08, 0, 0);
      }
      return;
    }

    _toPlayer.copy(playerPos).sub(this.position);
    const distToPlayer = Math.hypot(_toPlayer.x, _toPlayer.z);
    const distFromHome = Math.hypot(this.position.x - this.homePos.x, this.position.z - this.homePos.z);

    // Show HP bar when hurt or within 15m combat range
    const showHp = this.hp < this.maxHp || distToPlayer < 14;
    this.hpBarGroup.visible = showHp;
    if (showHp) {
      const ratio = THREE.MathUtils.clamp(this.hp / this.maxHp, 0.01, 1);
      this.hpBarFill.scale.x = ratio;
      this.hpBarFill.position.x = -(1 - ratio) * 0.51;
      this.hpBarGroup.lookAt(cameraPos);
    }

    // AI State Transitions
    let moveSpeed = 0;
    let desiredYaw = this.yaw;

    if (this.state === 'hitstun') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.state = distToPlayer < 18 ? 'chase' : 'patrol';
      }
    } else if (this.state === 'windup') {
      this.stateTimer += dt;
      desiredYaw = Math.atan2(_toPlayer.x, _toPlayer.z);
      if (this.stateTimer >= 0.46) {
        this.state = 'attack';
        this.stateTimer = 0;
        this.attackHitFired = false;
        this.attackSwingHand = this.attackSwingHand === 'right' ? 'left' : 'right';
      }
    } else if (this.state === 'attack') {
      this.stateTimer += dt;
      desiredYaw = Math.atan2(_toPlayer.x, _toPlayer.z);
      // Slight forward lunge during claw swipe
      if (this.stateTimer < 0.22 && distToPlayer > 1.35) {
        moveSpeed = 3.2;
      }
      if (this.stateTimer >= 0.18 && !this.attackHitFired) {
        this.attackHitFired = true;
        if (distToPlayer < 2.65) {
          onMonsterAttackHit({
            origin: this.position.clone(),
            damage: 14,
          });
        }
      }
      if (this.stateTimer >= 0.52) {
        this.state = playerAlive ? 'chase' : 'patrol';
        this.stateTimer = 0;
        this.attackCooldown = 1.05;
      }
    } else if (playerAlive && distToPlayer < 16.5 && distFromHome < 26) {
      // Chase player
      this.state = 'chase';
      desiredYaw = Math.atan2(_toPlayer.x, _toPlayer.z);
      if (distToPlayer <= 2.25 && this.attackCooldown <= 0) {
        this.state = 'windup';
        this.stateTimer = 0;
      } else if (distToPlayer > 1.75) {
        moveSpeed = 4.6;
      }
    } else {
      // Patrol around home territory
      this.state = 'patrol';
      this.patrolTimer -= dt;
      if (this.patrolTimer <= 0) {
        this.patrolTimer = 2.4 + Math.random() * 2.5;
        this.patrolAngle += (Math.random() - 0.5) * 2.2;
      }
      if (distFromHome > 7.5) {
        _toHome.copy(this.homePos).sub(this.position);
        desiredYaw = Math.atan2(_toHome.x, _toHome.z);
      } else {
        desiredYaw = this.patrolAngle;
      }
      moveSpeed = 1.65;
    }

    // Apply movement & smooth rotation
    this.yaw += shortestAngleDiff(this.yaw, desiredYaw) * Math.min(1, dt * 8);
    if (moveSpeed > 0.05) {
      this.position.x += Math.sin(this.yaw) * moveSpeed * dt;
      this.position.z += Math.cos(this.yaw) * moveSpeed * dt;
    }

    // Keep clear of trees/rocks & player center
    const mRadius = 0.58;
    for (const col of colliders) {
      const dx = this.position.x - col.x;
      const dz = this.position.z - col.z;
      const d = Math.hypot(dx, dz);
      const minD = col.radius + mRadius;
      if (d < minD && d > 0.001) {
        this.position.x += (dx / d) * (minD - d);
        this.position.z += (dz / d) * (minD - d);
      }
    }
    const pdx = this.position.x - playerPos.x;
    const pdz = this.position.z - playerPos.z;
    const pDist = Math.hypot(pdx, pdz);
    if (pDist < 1.35 && pDist > 0.001) {
      const push = 1.35 - pDist;
      this.position.x += (pdx / pDist) * push * 0.6;
      this.position.z += (pdz / pDist) * push * 0.6;
    }

    const rDist = Math.hypot(this.position.x, this.position.z);
    if (rDist > PLAYABLE_RADIUS - 3) {
      const s = (PLAYABLE_RADIUS - 3) / rDist;
      this.position.x *= s;
      this.position.z *= s;
    }

    const targetGroundY = getSurfaceHeight(this.position.x, this.position.z, this.position.y);
    this.position.y = THREE.MathUtils.damp(this.position.y, targetGroundY, targetGroundY > this.position.y ? 22 : 16, dt);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;

    // =========================================================================
    // ARTICULATED DEMON ANIMATION (Gait, Wings, Tail & Claw Swipe)
    // =========================================================================
    const isMoving = moveSpeed > 0.1;
    const isChasing = this.state === 'chase';
    if (isMoving) {
      this.gaitPhase += dt * (isChasing ? 9.5 : 4.6);
    }

    const s = Math.sin(this.gaitPhase);
    const c = Math.cos(this.gaitPhase);
    const legAmp = isMoving ? (isChasing ? 0.72 : 0.36) : 0;
    const kneeAmp = isMoving ? (isChasing ? 1.15 : 0.6) : 0.12;

    this.leftHip.rotation.x = THREE.MathUtils.damp(this.leftHip.rotation.x, -s * legAmp, 12, dt);
    this.rightHip.rotation.x = THREE.MathUtils.damp(this.rightHip.rotation.x, s * legAmp, 12, dt);
    this.leftKnee.rotation.x = THREE.MathUtils.damp(this.leftKnee.rotation.x, Math.max(0, c) * kneeAmp + 0.08, 12, dt);
    this.rightKnee.rotation.x = THREE.MathUtils.damp(this.rightKnee.rotation.x, Math.max(0, -c) * kneeAmp + 0.08, 12, dt);

    const bob = isMoving ? Math.abs(s) * (isChasing ? 0.065 : 0.025) : Math.sin(this.animTime * 2.2) * 0.012;
    this.pelvis.position.y = THREE.MathUtils.damp(this.pelvis.position.y, 0.94 + bob, 14, dt);

    // Upper body posture & claw attack
    let chestLean = isChasing ? 0.24 : 0.08;
    let chestTwist = isMoving ? -s * 0.14 : 0;
    let lShoulderX = isMoving ? s * 0.52 : -0.18;
    let rShoulderX = isMoving ? -s * 0.52 : -0.18;
    let lShoulderY = 0;
    let rShoulderY = 0;
    let lShoulderZ = -0.22;
    let rShoulderZ = 0.22;
    let lElbowX = -0.58;
    let rElbowX = -0.58;
    let swipeOpacity = 0;
    let swipeProgress = 0;
    let targetAttackLight = 0;
    let leftGlowAlpha = 0;
    let rightGlowAlpha = 0;

    if (this.state === 'windup') {
      const k = THREE.MathUtils.clamp(this.stateTimer / 0.46, 0, 1);
      chestLean = -0.18 * k;
      const isRight = this.attackSwingHand === 'right';
      chestTwist = (isRight ? -0.45 : 0.45) * k;
      targetAttackLight = 2.2 * k;
      this.attackLight.color.setHex(0xff5b24);
      this.attackLight.position.set(isRight ? 0.45 : -0.45, 1.75, 0.35);

      if (isRight) {
        rShoulderX = -1.75 * k;
        rShoulderZ = 0.65 * k;
        rElbowX = -1.1 * k;
        rightGlowAlpha = 0.58 * k;
      } else {
        lShoulderX = -1.75 * k;
        lShoulderZ = -0.65 * k;
        lElbowX = -1.1 * k;
        leftGlowAlpha = 0.58 * k;
      }
    } else if (this.state === 'attack') {
      const p = THREE.MathUtils.clamp(this.stateTimer / 0.52, 0, 1);
      const strike = Math.sin(Math.min(p * 1.4, 1) * Math.PI);
      const isRight = this.attackSwingHand === 'right';
      chestLean = 0.38 * strike;
      chestTwist = (isRight ? 0.65 : -0.65) * strike;
      if (isRight) {
        rShoulderX = -1.55 + 1.2 * p;
        rShoulderZ = 0.65 - 1.25 * strike;
        rElbowX = -0.25;
      } else {
        lShoulderX = -1.55 + 1.2 * p;
        lShoulderZ = -0.65 + 1.25 * strike;
        lElbowX = -0.25;
      }
      if (p < 0.78) {
        const localT = p / 0.78;
        const arc = Math.sin(localT * Math.PI);
        swipeOpacity = arc * 0.9;
        swipeProgress = localT;
        targetAttackLight = arc * 4.8;
        this.attackLight.color.setHex(0xff7434);
        const sweepX = (isRight ? 1 : -1) * Math.cos(localT * Math.PI) * 0.68;
        this.attackLight.position.set(sweepX, 1.38, 0.95);
        if (isRight) rightGlowAlpha = arc * 0.68;
        else leftGlowAlpha = arc * 0.68;

        this.swipeArcMesh.scale.set(isRight ? 1 : -1, 1, 1);
        this.swipeArcMesh.position.set(0, 1.34, 0.48);
        this.swipeArcMesh.rotation.set(Math.PI * 0.48, isRight ? -0.36 : 0.36, isRight ? -0.14 : 0.14);
      }
    } else if (this.state === 'hitstun') {
      chestLean = -0.32;
      lShoulderZ = -0.55;
      rShoulderZ = 0.55;
    }

    this.waist.rotation.x = THREE.MathUtils.damp(this.waist.rotation.x, chestLean * 0.45, 14, dt);
    this.chest.rotation.x = THREE.MathUtils.damp(this.chest.rotation.x, chestLean * 0.55, 14, dt);
    this.chest.rotation.y = THREE.MathUtils.damp(this.chest.rotation.y, chestTwist, 16, dt);
    this.head.rotation.x = THREE.MathUtils.damp(this.head.rotation.x, -chestLean * 0.65, 12, dt);

    this.leftShoulder.rotation.x = THREE.MathUtils.damp(this.leftShoulder.rotation.x, lShoulderX, 16, dt);
    this.leftShoulder.rotation.y = THREE.MathUtils.damp(this.leftShoulder.rotation.y, lShoulderY, 16, dt);
    this.leftShoulder.rotation.z = THREE.MathUtils.damp(this.leftShoulder.rotation.z, lShoulderZ, 16, dt);
    this.leftElbow.rotation.x = THREE.MathUtils.damp(this.leftElbow.rotation.x, lElbowX, 16, dt);

    this.rightShoulder.rotation.x = THREE.MathUtils.damp(this.rightShoulder.rotation.x, rShoulderX, 16, dt);
    this.rightShoulder.rotation.y = THREE.MathUtils.damp(this.rightShoulder.rotation.y, rShoulderY, 16, dt);
    this.rightShoulder.rotation.z = THREE.MathUtils.damp(this.rightShoulder.rotation.z, rShoulderZ, 16, dt);
    this.rightElbow.rotation.x = THREE.MathUtils.damp(this.rightElbow.rotation.x, rElbowX, 16, dt);

    // Wing flap (flares aggressively in windup/chase!)
    const wingSpeed = this.state === 'windup' || isChasing ? 7.5 : 2.6;
    const wingAmp = this.state === 'windup' ? 0.55 : isChasing ? 0.42 : 0.16;
    const wingBeat = Math.sin(this.animTime * wingSpeed) * wingAmp;
    this.leftWing.rotation.y = THREE.MathUtils.damp(this.leftWing.rotation.y, 0.28 + wingBeat, 10, dt);
    this.rightWing.rotation.y = THREE.MathUtils.damp(this.rightWing.rotation.y, -0.28 - wingBeat, 10, dt);

    // Organic S-wave Tail Sway
    this.tail1.rotation.y = Math.sin(this.animTime * 2.4) * 0.25;
    this.tail2.rotation.y = Math.sin(this.animTime * 2.4 - 0.9) * 0.32;
    this.tail3.rotation.y = Math.sin(this.animTime * 2.4 - 1.8) * 0.38;

    // Soft Volumetric Swipe Shader, Claw Glow & Dynamic Bounce Light
    this.swipeMat.uniforms.uOpacity.value = swipeOpacity;
    this.swipeMat.uniforms.uProgress.value = swipeProgress;
    this.swipeMat.uniforms.uTime.value = this.animTime;
    this.swipeArcMesh.visible = swipeOpacity > 0.005;

    this.attackLightIntensity = THREE.MathUtils.damp(
      this.attackLightIntensity,
      targetAttackLight,
      targetAttackLight > this.attackLightIntensity ? 22 : 12,
      dt,
    );
    this.attackLight.intensity = this.attackLightIntensity;

    const lGlowMat = this.leftClawGlow.material as THREE.SpriteMaterial;
    const rGlowMat = this.rightClawGlow.material as THREE.SpriteMaterial;
    lGlowMat.opacity = THREE.MathUtils.damp(lGlowMat.opacity, leftGlowAlpha, 16, dt);
    rGlowMat.opacity = THREE.MathUtils.damp(rGlowMat.opacity, rightGlowAlpha, 16, dt);
  }

  public dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}
