import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CombatVfxSystem, InkTrailStyle } from './combatVfx';
import { MaterialLibrary } from './materials';
import {
  COMBAT_MOVE_SPECS,
  SAMURAI_BONE_NAMES,
  SamuraiBoneName,
  SamuraiClipName,
  UPPER_GUARD_BONE_NAMES,
  UPPER_GUARD_POSE_QUATS,
  createSamuraiAnimationClips,
} from './samuraiAnimations';
import {
  SamuraiMaterialSet,
  createCurvedKatanaBladeGeometry,
  createCurvedLamellarPlateGeometry,
  createCurvedSayaGeometry,
  createKabutoDomeGeometry,
  createKuwagataHornGeometry,
  createPleatedHakamaThighGeometry,
  createSamuraiMaterials,
  createSculptedCuirassGeometry,
} from './samuraiAssets';
import { walkableSurfaceHeightAt } from './terrain';
import { ProceduralTextureSet } from './textures';
import { CombatMoveId } from './types';

export type LocomotionAnimState =
  | 'idle'
  | 'combatIdle'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'strafeLeft'
  | 'strafeRight'
  | 'walkBack'
  | 'jumpRise'
  | 'jumpFall'
  | 'inspect';

export interface PlayerAnimInput {
  locomotion: LocomotionAnimState;
  activeCombatMove: CombatMoveId | null;
  combatMoveNormalizedTime: number; // 0..1
  inCombatStance: boolean;
  isGuarding: boolean;
  horizontalSpeed: number; // m/s
  verticalVelocity: number; // m/s
  turnRate: number; // rad/s
  slopePitch: number; // rad
  isGrounded: boolean;
  justLandedStrength: number; // 0..1
  windGust: number;
  trailActive: boolean;
  trailWidthScale: number;
  crimsonMix: number;
  trailStyle: InkTrailStyle;
  trailLifetime: number;
  groundSurfaceY: number;
  terrainNormal: THREE.Vector3;
  hitstopActive: boolean;
}

export interface FootstepEvent {
  type: 'step' | 'land' | 'jump';
  intensity: number;
}

interface DustPuff {
  active: boolean;
  age: number;
  lifetime: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  baseScale: number;
}

const _bladeBaseWorld = new THREE.Vector3();
const _bladeTipWorld = new THREE.Vector3();
const _sparkDir = new THREE.Vector3();
const _soleWorld = new THREE.Vector3();
const _footWorld = new THREE.Vector3();
const _shadowUp = new THREE.Vector3(0, 1, 0);
const _shadowQuat = new THREE.Quaternion();
const _groundInkPos = new THREE.Vector3();
const _playerBaseEmissive = new THREE.Color('#000000');
const _playerHitEmissiveLight = new THREE.Color('#9e2630');
const _playerHitEmissiveHeavy = new THREE.Color('#e0444c');
const _playerParryEmissive = new THREE.Color('#74d4ff');
const _playerGuardBreakEmissive = new THREE.Color('#e6522e');
const _playerEvasionInkEmissive = new THREE.Color('#6b0e1a');
const _playerBaseDarkIronColor = new THREE.Color();
const _playerInkDissolveColor = new THREE.Color('#0c070b');

const LOCO_BLEND_CLIPS: readonly SamuraiClipName[] = [
  'idle_explore',
  'combat_idle',
  'guard_hold',
  'walk',
  'run',
  'sprint',
  'strafe_left',
  'strafe_right',
  'walk_back',
  'jump_rise',
  'jump_fall',
  'inspect',
];

/** Soft radial elliptical contact shadow texture (zero flickering, works on every GPU). */
function createContactShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const c = size * 0.5;

  ctx.clearRect(0, 0, size, size);

  // Outer soft ambient occlusion shadow pool
  const outer = ctx.createRadialGradient(c, c, size * 0.04, c, c, size * 0.48);
  outer.addColorStop(0, 'rgba(6, 9, 15, 0.88)');
  outer.addColorStop(0.42, 'rgba(7, 10, 17, 0.62)');
  outer.addColorStop(0.75, 'rgba(8, 12, 20, 0.22)');
  outer.addColorStop(1, 'rgba(8, 12, 20, 0.0)');
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.ellipse(c, c, size * 0.46, size * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Slightly denser core directly beneath the warrior's stance
  const inner = ctx.createRadialGradient(c, c, 2, c, c, size * 0.24);
  inner.addColorStop(0, 'rgba(3, 5, 9, 0.72)');
  inner.addColorStop(1, 'rgba(3, 5, 9, 0.0)');
  ctx.fillStyle = inner;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.24, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Stylized Japanese Dark-Fantasy Samurai Protagonist (Hero model & identity preserved):
 * - Sculpted multi-layered armor, ribbed suji-bachi kabuto, beveled gold kuwagata horns,
 *   menpo mask, kozane cuirass with crimson back ink-seal, sode pauldrons, kusazuri tassets,
 *   pleated hakama, contoured suneate greaves, curved sori katana, and multi-panel tattered cloak
 * - 21-bone THREE.Bone / THREE.Skeleton with phase-synchronized continuous locomotion weight blending
 * - Real-time boot-sole floor contact clamping + terrain-conforming soft contact shadow
 * - Bold Sumi-e ink slash arc ribbon, black ink splash droplets, crimson impact bursts, & ground splatter
 */
export class SamuraiCharacter {
  public readonly group = new THREE.Group();
  public readonly skeleton: THREE.Skeleton;
  public readonly mixer: THREE.AnimationMixer;

  private readonly bodyTilt = new THREE.Group();
  private readonly bones: Record<SamuraiBoneName, THREE.Bone>;
  private readonly clips: Record<SamuraiClipName, THREE.AnimationClip>;
  private readonly actions: Record<SamuraiClipName, THREE.AnimationAction>;

  // Continuous weight-blended locomotion layer + combat one-shot override
  private readonly locoWeights: Record<string, number> = {};
  private readonly locoTargets: Record<string, number> = {
    idle_explore: 1,
    combat_idle: 0,
    guard_hold: 0,
    walk: 0,
    run: 0,
    sprint: 0,
    strafe_left: 0,
    strafe_right: 0,
    walk_back: 0,
    jump_rise: 0,
    jump_fall: 0,
    inspect: 0,
  };
  private locoLayerWeight = 1.0;
  private locoFadeTarget = 1.0;
  private locoFadeSpeed = 12.0;
  private strideCyclePhase = 0; // Shared normalized 0..1 phase for walk/run/sprint (zero foot pops!)
  private wasMoving = false;
  private prevJumpClip: 'jump_rise' | 'jump_fall' | null = null;

  private activeCombatAction: THREE.AnimationAction | null = null;
  private activeCombatClipName: SamuraiClipName | null = null;

  // Dual-mount Katana & Saya
  private readonly katanaGroup = new THREE.Group();
  private readonly sheathedSocket = new THREE.Group();
  private readonly drawnSocket = new THREE.Group();
  private readonly bladeBaseAnchor = new THREE.Object3D();
  private readonly bladeTipAnchor = new THREE.Object3D();
  private weaponDrawn = false;

  // Real-time boot-sole floor grounding anchors (left/right heel & toe bottoms)
  private readonly soleAnchors: THREE.Object3D[] = [];
  private smoothedFootLift = 0.085;

  // Terrain-conforming soft torso + per-foot contact shadows (grounded look on every GPU)
  private readonly contactShadowMesh: THREE.Mesh;
  private readonly contactShadowMat: THREE.MeshBasicMaterial;
  private readonly leftFootShadowMesh: THREE.Mesh;
  private readonly leftFootShadowMat: THREE.MeshBasicMaterial;
  private readonly rightFootShadowMesh: THREE.Mesh;
  private readonly rightFootShadowMat: THREE.MeshBasicMaterial;
  private readonly contactShadowTex: THREE.CanvasTexture | null;

  // Dynamic cloth & armor secondary chains
  private readonly cloakCenterJoints: THREE.Group[] = [];
  private readonly cloakLeftJoints: THREE.Group[] = [];
  private readonly cloakRightJoints: THREE.Group[] = [];
  private readonly scarfJoints: THREE.Group[] = [];
  private readonly tassetFrontL = new THREE.Group();
  private readonly tassetFrontR = new THREE.Group();
  private readonly tassetSideL = new THREE.Group();
  private readonly tassetSideR = new THREE.Group();
  private readonly tassetBackL = new THREE.Group();
  private readonly tassetBackR = new THREE.Group();

  // VFX: Sumi-e ink slash ribbon + ink splashes + crimson bursts + ground splatter + dust
  private readonly vfx = new CombatVfxSystem();
  private readonly vfxRoot = new THREE.Group();
  private readonly dustInst: THREE.InstancedMesh;
  private readonly dustPuffs: DustPuff[] = [];
  private readonly dustDummy = new THREE.Object3D();

  private readonly samuraiMats: SamuraiMaterialSet;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly extraMaterials: THREE.Material[] = [];

  // Smooth secondary-motion & damage feedback state
  private lastStepHalfCycle = 0;
  private landSquash = 0;
  private smoothedSpeed = 0;
  private prevHorizSpeed = 0;
  private smoothedAccelLean = 0;
  private smoothedTurn = 0;
  private prevChestYaw = 0;
  private slashTorqueInertia = 0;
  private hitFlashTimer = 0;
  private hitFlashDuration = 0.22;
  private hitFlashHeavy = false;
  private armorFlashOverride: THREE.Color | null = null;
  private hitRecoilPitch = 0;
  private hitRecoilRoll = 0;
  private guardUpperWeight = 0;
  private guardImpactPitch = 0;
  private guardImpactRoll = 0;
  private isDeadPose = false;
  private deathPoseWeight = 0;
  private spellCastTimer = 0;
  private spellCastDuration = 0.36;
  private spellCastKind: 'soul_flame' | 'crimson_fireball' | 'frost_seal' = 'crimson_fireball';
  private evasionDissolveActive = false;

  constructor(_worldMaterials: MaterialLibrary, textures: ProceduralTextureSet) {
    this.group.name = 'InkboundSamuraiPlayer';
    this.vfxRoot.name = 'InkboundSamuraiVfxRoot';
    this.samuraiMats = createSamuraiMaterials();
    _playerBaseDarkIronColor.copy(this.samuraiMats.darkIronArmor.color);

    const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };
    const makeMesh = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      castShadow = true
    ): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = castShadow;
      m.receiveShadow = true;
      return m;
    };

    // =========================================================================
    // 1. BUILD 21-BONE SKELETAL HIERARCHY
    // =========================================================================
    this.group.add(this.bodyTilt);

    const boneMap = {} as Record<SamuraiBoneName, THREE.Bone>;
    const allBones: THREE.Bone[] = [];
    for (const name of SAMURAI_BONE_NAMES) {
      const b = new THREE.Bone();
      b.name = name;
      boneMap[name] = b;
      allBones.push(b);
    }
    this.bones = boneMap;

    // Rest bone offsets (heroic ~1.84m armored warrior proportions)
    this.bones.Hips.position.set(0, 0.96, 0);
    this.bones.Spine.position.set(0, 0.11, 0);
    this.bones.Chest.position.set(0, 0.21, 0);
    this.bones.Neck.position.set(0, 0.24, 0.01);
    this.bones.Head.position.set(0, 0.09, 0.01);

    // Character local space: +Z forward, +Y up, +X LEFT, -X RIGHT
    this.bones.LeftShoulder.position.set(0.19, 0.18, 0);
    this.bones.LeftArm.position.set(0.08, -0.02, 0);
    this.bones.LeftForearm.position.set(0, -0.29, 0);
    this.bones.LeftHand.position.set(0, -0.27, 0);

    this.bones.RightShoulder.position.set(-0.19, 0.18, 0);
    this.bones.RightArm.position.set(-0.08, -0.02, 0);
    this.bones.RightForearm.position.set(0, -0.29, 0);
    this.bones.RightHand.position.set(0, -0.27, 0);
    this.bones.WeaponSocket.position.set(0, -0.055, 0.035);

    this.bones.LeftThigh.position.set(0.125, -0.04, 0);
    this.bones.LeftShin.position.set(0, -0.45, 0);
    this.bones.LeftFoot.position.set(0, -0.44, 0);

    this.bones.RightThigh.position.set(-0.125, -0.04, 0);
    this.bones.RightShin.position.set(0, -0.45, 0);
    this.bones.RightFoot.position.set(0, -0.44, 0);

    this.bones.ScabbardBone.position.set(0.225, 0.02, 0.01);

    // Parent bone hierarchy
    this.bodyTilt.add(this.bones.Hips);
    this.bones.Hips.add(this.bones.Spine);
    this.bones.Spine.add(this.bones.Chest);
    this.bones.Chest.add(this.bones.Neck);
    this.bones.Neck.add(this.bones.Head);

    this.bones.Chest.add(this.bones.LeftShoulder);
    this.bones.LeftShoulder.add(this.bones.LeftArm);
    this.bones.LeftArm.add(this.bones.LeftForearm);
    this.bones.LeftForearm.add(this.bones.LeftHand);

    this.bones.Chest.add(this.bones.RightShoulder);
    this.bones.RightShoulder.add(this.bones.RightArm);
    this.bones.RightArm.add(this.bones.RightForearm);
    this.bones.RightForearm.add(this.bones.RightHand);
    this.bones.RightHand.add(this.bones.WeaponSocket);

    this.bones.Hips.add(this.bones.LeftThigh);
    this.bones.LeftThigh.add(this.bones.LeftShin);
    this.bones.LeftShin.add(this.bones.LeftFoot);

    this.bones.Hips.add(this.bones.RightThigh);
    this.bones.RightThigh.add(this.bones.RightShin);
    this.bones.RightShin.add(this.bones.RightFoot);

    this.bones.Hips.add(this.bones.ScabbardBone);

    this.skeleton = new THREE.Skeleton(allBones);

    // =========================================================================
    // 2. ATTACH SCULPTED DARK-FANTASY SAMURAI ARMOR & ANATOMY
    // =========================================================================
    const m = this.samuraiMats;

    // --- Pelvis, Uwa-Obi Silk Waist Sash & 6 Curved Kusazuri Hip Tassets ---
    const pelvis = makeMesh(
      regGeo(new THREE.CylinderGeometry(0.165, 0.195, 0.2, 12)),
      m.hakamaCloth
    );
    const obiWrap = makeMesh(
      regGeo(new THREE.CylinderGeometry(0.188, 0.2, 0.115, 14)),
      m.lacquerTrim
    );
    obiWrap.position.y = 0.065;
    const obiKnot = makeMesh(regGeo(new THREE.BoxGeometry(0.09, 0.06, 0.06)), m.lacquerTrim, false);
    obiKnot.position.set(0.04, 0.055, 0.185);
    const obiCord = makeMesh(
      regGeo(new THREE.TorusGeometry(0.192, 0.014, 6, 16)),
      m.burnishedGold,
      false
    );
    obiCord.rotation.x = Math.PI / 2;
    obiCord.position.y = 0.065;
    this.bones.Hips.add(pelvis, obiWrap, obiKnot, obiCord);

    const buildTassetPanel = (w: number, h: number, curveDepth: number): THREE.Group => {
      const panel = new THREE.Group();
      const plate = makeMesh(
        regGeo(createCurvedLamellarPlateGeometry(w, h, curveDepth, 4)),
        m.darkIronArmor
      );
      const bottomTrim = makeMesh(
        regGeo(new THREE.BoxGeometry(w * 1.05, 0.032, 0.036)),
        m.lacquerTrim,
        false
      );
      bottomTrim.position.set(0, -h + 0.018, -curveDepth * 0.28);
      const goldRivetL = makeMesh(regGeo(new THREE.SphereGeometry(0.01, 6, 5)), m.burnishedGold, false);
      goldRivetL.position.set(-w * 0.34, -0.04, 0.016);
      const goldRivetR = goldRivetL.clone();
      goldRivetR.position.x = w * 0.34;
      panel.add(plate, bottomTrim, goldRivetL, goldRivetR);
      return panel;
    };

    this.tassetFrontL.position.set(0.095, 0.02, 0.175);
    this.tassetFrontL.rotation.y = 0.22;
    this.tassetFrontL.add(buildTassetPanel(0.165, 0.37, 0.028));

    this.tassetFrontR.position.set(-0.095, 0.02, 0.175);
    this.tassetFrontR.rotation.y = -0.22;
    this.tassetFrontR.add(buildTassetPanel(0.165, 0.37, 0.028));

    this.tassetSideL.position.set(0.205, 0.03, 0);
    this.tassetSideL.rotation.y = Math.PI / 2;
    this.tassetSideL.add(buildTassetPanel(0.23, 0.38, 0.035));

    this.tassetSideR.position.set(-0.205, 0.03, 0);
    this.tassetSideR.rotation.y = -Math.PI / 2;
    this.tassetSideR.add(buildTassetPanel(0.23, 0.38, 0.035));

    this.tassetBackL.position.set(0.095, 0.02, -0.175);
    this.tassetBackL.rotation.y = Math.PI - 0.2;
    this.tassetBackL.add(buildTassetPanel(0.17, 0.38, 0.028));

    this.tassetBackR.position.set(-0.095, 0.02, -0.175);
    this.tassetBackR.rotation.y = Math.PI + 0.2;
    this.tassetBackR.add(buildTassetPanel(0.17, 0.38, 0.028));

    this.bones.Hips.add(
      this.tassetFrontL,
      this.tassetFrontR,
      this.tassetSideL,
      this.tassetSideR,
      this.tassetBackL,
      this.tassetBackR
    );

    // --- Sculpted Dō Cuirass (Spine + Chest), Crimson Lacing & Back Ink-Seal ---
    const cuirass = makeMesh(regGeo(createSculptedCuirassGeometry()), m.darkIronArmor);
    cuirass.position.y = -0.02;
    this.bones.Spine.add(cuirass);

    // Curved breastplate collar (Munaita) & crimson odoshi shoulder knots
    const chestRim = makeMesh(
      regGeo(new THREE.TorusGeometry(0.185, 0.016, 6, 14, Math.PI)),
      m.lacquerTrim,
      false
    );
    chestRim.position.set(0, 0.165, 0.055);
    chestRim.rotation.x = Math.PI * 0.42;
    this.bones.Chest.add(chestRim);

    const chestMon = makeMesh(
      regGeo(new THREE.CylinderGeometry(0.038, 0.038, 0.012, 12)),
      m.burnishedGold,
      false
    );
    chestMon.rotation.x = Math.PI / 2;
    chestMon.position.set(0, 0.125, 0.195);
    this.bones.Chest.add(chestMon);

    // Shoulder strap plates (Watagami) with crimson ties
    for (const side of [-1, 1]) {
      const strap = makeMesh(
        regGeo(new THREE.BoxGeometry(0.075, 0.04, 0.24)),
        m.darkIronArmor,
        false
      );
      strap.position.set(side * 0.14, 0.215, -0.005);
      strap.rotation.z = side * -0.14;
      const knot = makeMesh(regGeo(new THREE.SphereGeometry(0.022, 6, 5)), m.lacquerTrim, false);
      knot.position.set(side * 0.135, 0.175, 0.14);
      this.bones.Chest.add(strap, knot);
    }

    // Subtle crimson ink-seal crest etched into backplate (homage to Inkbound reference art)
    const backPlate = makeMesh(
      regGeo(createCurvedLamellarPlateGeometry(0.24, 0.24, 0.03, 3)),
      m.darkIronArmor
    );
    backPlate.position.set(0, 0.21, -0.17);
    backPlate.rotation.y = Math.PI;
    this.bones.Chest.add(backPlate);

    const sigilRing = makeMesh(
      regGeo(new THREE.TorusGeometry(0.055, 0.008, 5, 16)),
      m.backSigil,
      false
    );
    sigilRing.position.set(0, 0.11, -0.188);
    const sigilBarH = makeMesh(regGeo(new THREE.BoxGeometry(0.095, 0.012, 0.008)), m.backSigil, false);
    sigilBarH.position.set(0, 0.11, -0.189);
    const sigilBarV = makeMesh(regGeo(new THREE.BoxGeometry(0.012, 0.11, 0.008)), m.backSigil, false);
    sigilBarV.position.set(0, 0.11, -0.189);
    this.bones.Chest.add(sigilRing, sigilBarH, sigilBarV);

    // --- Neck Gorget (Nodowa) ---
    const neckCollar = makeMesh(
      regGeo(new THREE.CylinderGeometry(0.088, 0.125, 0.095, 12)),
      m.lacquerTrim,
      false
    );
    neckCollar.position.y = 0.03;
    this.bones.Neck.add(neckCollar);

    // --- Head, Menpo Iron Mask, Focused Eyes & Iconic Ribbed Kabuto with Gold Kuwagata ---
    const skull = makeMesh(regGeo(new THREE.SphereGeometry(0.112, 12, 10)), m.skinShadow);
    skull.position.set(0, 0.11, 0.0);
    skull.scale.set(0.92, 1.08, 1.0);
    this.bones.Head.add(skull);

    // Sculpted fierce iron Menpo half-mask (nose bridge, cheek flanges, chin plate)
    const menpoJaw = makeMesh(
      regGeo(new THREE.CylinderGeometry(0.098, 0.072, 0.105, 10, 1, false, -Math.PI * 0.45, Math.PI * 0.9)),
      m.menpoIron
    );
    menpoJaw.position.set(0, 0.062, 0.022);
    const menpoNose = makeMesh(regGeo(new THREE.BoxGeometry(0.028, 0.042, 0.038)), m.menpoIron, false);
    menpoNose.position.set(0, 0.105, 0.105);
    const menpoChinTrim = makeMesh(
      regGeo(new THREE.BoxGeometry(0.11, 0.016, 0.04)),
      m.lacquerTrim,
      false
    );
    menpoChinTrim.position.set(0, 0.022, 0.085);
    this.bones.Head.add(menpoJaw, menpoNose, menpoChinTrim);

    // Subtle focused narrow eyes beneath dark visor shadow
    for (const side of [-1, 1]) {
      const eye = makeMesh(regGeo(new THREE.BoxGeometry(0.026, 0.0085, 0.01)), m.eyeGlow, false);
      eye.position.set(side * 0.036, 0.132, 0.104);
      eye.rotation.z = side * -0.14;
      this.bones.Head.add(eye);
    }

    // Ribbed Suji-Bachi Kabuto Helmet Dome + Brass Tehen Crown Ring
    const kabutoDome = makeMesh(regGeo(createKabutoDomeGeometry()), m.darkIronArmor);
    kabutoDome.position.set(0, 0.125, -0.005);
    const tehenRing = makeMesh(
      regGeo(new THREE.TorusGeometry(0.026, 0.008, 6, 12)),
      m.burnishedGold,
      false
    );
    tehenRing.rotation.x = Math.PI / 2;
    tehenRing.position.set(0, 0.315, -0.005);
    this.bones.Head.add(kabutoDome, tehenRing);

    // Curved Mabizashi Front Visor Brim with gold brow rim
    const visorGeo = regGeo(
      new THREE.CylinderGeometry(0.175, 0.21, 0.045, 12, 1, true, -Math.PI * 0.34, Math.PI * 0.68)
    );
    const visor = makeMesh(visorGeo, m.darkIronArmor, false);
    visor.position.set(0, 0.155, 0.028);
    visor.rotation.x = 0.24;
    const visorGoldEdge = makeMesh(
      regGeo(new THREE.TorusGeometry(0.19, 0.008, 5, 14, Math.PI * 0.66)),
      m.burnishedGold,
      false
    );
    visorGoldEdge.rotation.x = Math.PI / 2 + 0.22;
    visorGoldEdge.rotation.z = Math.PI * 0.17;
    visorGoldEdge.position.set(0, 0.135, 0.028);
    this.bones.Head.add(visor, visorGoldEdge);

    // 3-Tiered Sweeping Flared Shikoro Neck Guard
    for (let tier = 0; tier < 3; tier++) {
      const rTop = 0.165 + tier * 0.022;
      const rBot = 0.195 + tier * 0.028;
      const shGeo = regGeo(
        new THREE.CylinderGeometry(rTop, rBot, 0.056, 14, 1, true, Math.PI * 0.26, Math.PI * 1.48)
      );
      const sh = makeMesh(shGeo, tier === 2 ? m.lacquerTrim : m.darkIronArmor);
      sh.position.set(0, 0.125 - tier * 0.045, -0.018);
      this.bones.Head.add(sh);
    }

    // Flared Fukigaeshi temple wing-plates
    for (const side of [-1, 1]) {
      const fuki = makeMesh(
        regGeo(new THREE.BoxGeometry(0.024, 0.088, 0.072)),
        m.darkIronArmor,
        false
      );
      fuki.position.set(side * 0.168, 0.135, 0.065);
      fuki.rotation.y = side * 0.52;
      fuki.rotation.z = side * -0.25;
      const fukiGold = makeMesh(regGeo(new THREE.SphereGeometry(0.014, 6, 5)), m.burnishedGold, false);
      fukiGold.position.set(side * 0.178, 0.138, 0.075);
      this.bones.Head.add(fuki, fukiGold);
    }

    // Iconic Beveled Burnished-Gold Crescent Kuwagata Horns + Maedate Crest
    const maedate = makeMesh(
      regGeo(new THREE.CylinderGeometry(0.038, 0.032, 0.02, 10)),
      m.burnishedGold,
      false
    );
    maedate.rotation.x = Math.PI / 2;
    maedate.position.set(0, 0.205, 0.172);
    const maedateGem = makeMesh(regGeo(new THREE.SphereGeometry(0.017, 8, 6)), m.lacquerTrim, false);
    maedateGem.position.set(0, 0.205, 0.184);
    this.bones.Head.add(maedate, maedateGem);

    for (const side of [-1, 1] as const) {
      const horn = makeMesh(regGeo(createKuwagataHornGeometry(side)), m.burnishedGold);
      horn.position.set(side * 0.012, 0.185, 0.17);
      this.bones.Head.add(horn);
    }

    // --- Arms: Layered Curved Ō-Sode Pauldrons, Kote Bracers & Articulated Gauntlets ---
    const buildArm = (
      shoulder: THREE.Bone,
      arm: THREE.Bone,
      forearm: THREE.Bone,
      hand: THREE.Bone,
      side: -1 | 1 // +1 = Left (+X), -1 = Right (-X)
    ) => {
      // Curved 4-tier Ō-Sode shoulder pauldron attached to Shoulder bone
      const sode = makeMesh(
        regGeo(createCurvedLamellarPlateGeometry(0.22, 0.26, 0.048, 4)),
        m.darkIronArmor
      );
      sode.position.set(side * 0.115, 0.055, 0);
      sode.rotation.y = side * (Math.PI / 2);
      sode.rotation.z = side * -0.18;
      const sodeEdge = makeMesh(
        regGeo(new THREE.BoxGeometry(0.23, 0.026, 0.035)),
        m.lacquerTrim,
        false
      );
      sodeEdge.position.set(0, -0.245, -0.014).applyQuaternion(sode.quaternion).add(sode.position);
      sodeEdge.quaternion.copy(sode.quaternion);
      shoulder.add(sode, sodeEdge);

      // Upper arm sleeve with armored bicep splints
      const sleeve = makeMesh(
        regGeo(new THREE.CylinderGeometry(0.068, 0.058, 0.29, 10)),
        m.hakamaCloth
      );
      sleeve.position.y = -0.145;
      const bicepPlate = makeMesh(
        regGeo(new THREE.BoxGeometry(0.055, 0.15, 0.085)),
        m.darkIronArmor,
        false
      );
      bicepPlate.position.set(side * 0.04, -0.15, 0);
      arm.add(sleeve, bicepPlate);

      // Elbow cop (Hijigane) + Armored Kote Forearm Bracer
      const elbow = makeMesh(regGeo(new THREE.SphereGeometry(0.06, 8, 6)), m.darkIronArmor, false);
      elbow.position.set(0, 0, -0.015);
      const bracer = makeMesh(
        regGeo(new THREE.CylinderGeometry(0.062, 0.048, 0.25, 10)),
        m.darkIronArmor
      );
      bracer.position.y = -0.13;
      const bracerTrim = makeMesh(
        regGeo(new THREE.CylinderGeometry(0.065, 0.062, 0.032, 10)),
        m.lacquerTrim,
        false
      );
      bracerTrim.position.y = -0.04;
      const wristCuff = makeMesh(
        regGeo(new THREE.CylinderGeometry(0.054, 0.056, 0.03, 10)),
        m.burnishedGold,
        false
      );
      wristCuff.position.y = -0.24;
      forearm.add(elbow, bracer, bracerTrim, wristCuff);

      // Sculpted Gauntleted Hand (Tekko backplate + palm + curled finger wrap)
      const palm = makeMesh(regGeo(new THREE.BoxGeometry(0.068, 0.085, 0.062)), m.menpoIron, false);
      palm.position.set(0, -0.042, 0.008);
      const tekko = makeMesh(regGeo(new THREE.BoxGeometry(0.072, 0.072, 0.02)), m.darkIronArmor, false);
      tekko.position.set(side * 0.01, -0.042, -0.024);
      const fingers = makeMesh(regGeo(new THREE.BoxGeometry(0.064, 0.048, 0.05)), m.menpoIron, false);
      fingers.position.set(0, -0.085, 0.024);
      hand.add(palm, tekko, fingers);
    };

    buildArm(
      this.bones.LeftShoulder,
      this.bones.LeftArm,
      this.bones.LeftForearm,
      this.bones.LeftHand,
      1
    );
    buildArm(
      this.bones.RightShoulder,
      this.bones.RightArm,
      this.bones.RightForearm,
      this.bones.RightHand,
      -1
    );

    // --- Legs: Pleated Hakama Thighs, Knee Guards, Contoured Suneate Greaves & Armored Tabi ---
    const buildLeg = (thigh: THREE.Bone, shin: THREE.Bone, foot: THREE.Bone, side: -1 | 1) => {
      const hakama = makeMesh(regGeo(createPleatedHakamaThighGeometry()), m.hakamaCloth);
      const kneeCop = makeMesh(
        regGeo(createCurvedLamellarPlateGeometry(0.115, 0.13, 0.035, 2)),
        m.darkIronArmor,
        false
      );
      kneeCop.position.set(0, -0.39, 0.085);
      const kneeTrim = makeMesh(regGeo(new THREE.BoxGeometry(0.11, 0.022, 0.024)), m.lacquerTrim, false);
      kneeTrim.position.set(0, -0.45, 0.09);
      thigh.add(hakama, kneeCop, kneeTrim);

      // Shin-hugging Suneate iron greave with crimson vertical lacquer rib & ankle wrap
      const greave = makeMesh(
        regGeo(new THREE.CylinderGeometry(0.075, 0.056, 0.42, 10)),
        m.darkIronArmor
      );
      greave.position.y = -0.21;
      const greaveFrontRib = makeMesh(
        regGeo(new THREE.BoxGeometry(0.026, 0.37, 0.03)),
        m.lacquerTrim,
        false
      );
      greaveFrontRib.position.set(0, -0.21, 0.066);
      const calfGuard = makeMesh(
        regGeo(new THREE.BoxGeometry(0.032, 0.32, 0.024)),
        m.burnishedGold,
        false
      );
      calfGuard.position.set(side * 0.058, -0.21, 0.01);
      shin.add(greave, greaveFrontRib, calfGuard);

      // Armored Tabi / Waraji Boot with subtle toe upward curl
      const heel = makeMesh(regGeo(new THREE.BoxGeometry(0.098, 0.078, 0.14)), m.menpoIron);
      heel.position.set(0, -0.04, 0.01);
      const toeBox = makeMesh(regGeo(new THREE.BoxGeometry(0.094, 0.056, 0.115)), m.darkIronArmor);
      toeBox.position.set(0, -0.05, 0.12);
      const sandalStrap = makeMesh(regGeo(new THREE.BoxGeometry(0.104, 0.022, 0.035)), m.lacquerTrim, false);
      sandalStrap.position.set(0, -0.02, 0.075);

      // Exact bottom-of-sole anchors (heel back & toe front) for zero-burial real-time grounding
      const heelSole = new THREE.Object3D();
      heelSole.position.set(0, -0.08, -0.055);
      const toeSole = new THREE.Object3D();
      toeSole.position.set(0, -0.079, 0.175);
      this.soleAnchors.push(heelSole, toeSole);

      foot.add(heel, toeBox, sandalStrap, heelSole, toeSole);
    };

    buildLeg(this.bones.LeftThigh, this.bones.LeftShin, this.bones.LeftFoot, 1);
    buildLeg(this.bones.RightThigh, this.bones.RightShin, this.bones.RightFoot, -1);

    // =========================================================================
    // 3. SCULPTED CURVED KATANA (DUAL-MOUNTED: SAYA <-> RIGHT HAND)
    // =========================================================================
    const sayaMesh = makeMesh(regGeo(createCurvedSayaGeometry(0.98)), m.sayaLacquer);
    // Orient saya extending backward-downward from left hip (-Z, slight down tilt)
    const sayaAlign = new THREE.Group();
    sayaAlign.rotation.x = -Math.PI * 0.5;
    sayaAlign.position.set(0, 0, 0.18);
    sayaAlign.add(sayaMesh);

    const sageoCord = makeMesh(
      regGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.14, 10)),
      m.lacquerTrim,
      false
    );
    sageoCord.position.set(0, 0.24, -0.005);
    const kojiriCap = makeMesh(
      regGeo(new THREE.CylinderGeometry(0.017, 0.019, 0.045, 8)),
      m.burnishedGold,
      false
    );
    kojiriCap.position.set(0, 0.97, -0.068);
    sayaAlign.add(sageoCord, kojiriCap);
    this.bones.ScabbardBone.add(sayaAlign);

    // Sheathed socket inside saya (katana slides seamlessly out along local -Y!)
    this.sheathedSocket.position.set(0, 0.02, 0);
    sayaAlign.add(this.sheathedSocket);

    // Drawn socket on RightHand -> WeaponSocket
    this.bones.WeaponSocket.add(this.drawnSocket);

    // Build actual Katana assembly (y = 0 at habaki/tsuba, blade along +Y to 0.96, tsuka hilt along -Y to -0.29)
    const bladeMesh = makeMesh(regGeo(createCurvedKatanaBladeGeometry(0.96)), m.katanaSteel);
    const habaki = makeMesh(regGeo(new THREE.BoxGeometry(0.018, 0.036, 0.042)), m.burnishedGold, false);
    habaki.position.set(0, 0.018, 0.002);
    const tsuba = makeMesh(
      regGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.014, 14)),
      m.burnishedGold,
      false
    );
    tsuba.scale.set(0.84, 1, 1.08);
    tsuba.position.set(0, -0.006, 0);
    const tsuka = makeMesh(
      regGeo(new THREE.CylinderGeometry(0.018, 0.02, 0.27, 10)),
      m.tsukaWrap,
      false
    );
    tsuka.scale.set(0.76, 1, 1.18);
    tsuka.position.set(0, -0.148, 0);
    const kashira = makeMesh(
      regGeo(new THREE.CylinderGeometry(0.019, 0.018, 0.026, 8)),
      m.burnishedGold,
      false
    );
    kashira.scale.set(0.78, 1, 1.18);
    kashira.position.set(0, -0.285, 0);

    // Offset so right hand grips tsuka cleanly near the tsuba guard (origin at grip center)
    const katanaInner = new THREE.Group();
    katanaInner.position.set(0, 0.12, 0);
    katanaInner.add(bladeMesh, habaki, tsuba, tsuka, kashira);

    this.bladeBaseAnchor.position.set(0, 0.08, 0.01);
    this.bladeTipAnchor.position.set(0, 0.96, -0.055);
    katanaInner.add(this.bladeBaseAnchor, this.bladeTipAnchor);

    this.katanaGroup.add(katanaInner);
    this.setWeaponDrawn(false);

    // =========================================================================
    // 4. MULTI-PANEL BATTLE-TATTERED CLOAK & WINDSWEPT SCARF (SPRING CHAINS)
    // =========================================================================
    const buildCloakRibbon = (
      parent: THREE.Object3D,
      origin: [number, number, number],
      yawOffset: number,
      segments: number,
      segWidthTop: number,
      segHeight: number,
      mat: THREE.Material,
      outJoints: THREE.Group[],
      castShadow = true
    ) => {
      let curParent = parent;
      for (let i = 0; i < segments; i++) {
        const j = new THREE.Group();
        if (i === 0) {
          j.position.set(...origin);
          j.rotation.y = yawOffset;
        } else {
          j.position.set(0, -segHeight * 0.94, -0.015);
        }
        const wTop = segWidthTop * (1 + i * 0.06);
        const wBot = segWidthTop * (1.08 + i * 0.08);
        const pGeo = regGeo(new THREE.PlaneGeometry(wBot, segHeight, 3, 2));
        const pos = pGeo.attributes.position;
        const uv = pGeo.attributes.uv;
        for (let v = 0; v < pos.count; v++) {
          const vx = pos.getX(v);
          const vy = pos.getY(v);
          if (vy > 0) pos.setX(v, vx * (wTop / wBot));
          // Natural cupped drape curvature
          pos.setZ(v, -Math.abs(vx) * 0.18 - (vy < 0 ? 0.015 : 0));
          // Map UV vertically across the full ribbon so alpha cutout affects the bottom ragged hem!
          const localV = (vy + segHeight * 0.5) / segHeight; // 0 bottom -> 1 top
          const globalV = 1 - ((i + (1 - localV)) / segments);
          uv.setY(v, THREE.MathUtils.clamp(globalV, 0, 1));
        }
        pGeo.translate(0, -segHeight * 0.5, 0);
        pGeo.computeVertexNormals();
        const mesh = makeMesh(pGeo, mat, castShadow && i < 2);
        j.add(mesh);
        curParent.add(j);
        outJoints.push(j);
        curParent = j;
      }
    };

    // Main tattered back mantle + left & right asymmetric ragged flank panels
    buildCloakRibbon(this.bones.Chest, [0, 0.21, -0.185], 0, 4, 0.36, 0.27, m.cloakFabric, this.cloakCenterJoints, true);
    buildCloakRibbon(this.bones.Chest, [0.16, 0.2, -0.15], 0.34, 3, 0.19, 0.26, m.cloakFabric, this.cloakLeftJoints, false);
    buildCloakRibbon(this.bones.Chest, [-0.16, 0.2, -0.15], -0.34, 3, 0.19, 0.26, m.cloakFabric, this.cloakRightJoints, false);
    // Windswept dark shoulder scarf ribbon trailing from left collar
    buildCloakRibbon(this.bones.Chest, [0.14, 0.22, -0.13], 0.22, 4, 0.115, 0.22, m.scarfFabric, this.scarfJoints, false);

    // Optimize draw calls for integrated GPUs: batch all rigid bone-attached armor/limb meshes
    // across the 21-bone skeleton into merged SkinnedMeshes grouped by (material, castShadow).
    // Cuts ~62 draw calls while preserving 100% identical transforms, animations, and hit-flash emissives.
    this.skinStaticBoneMeshes(allBones);
    for (const tasset of [
      this.tassetFrontL,
      this.tassetFrontR,
      this.tassetSideL,
      this.tassetSideR,
      this.tassetBackL,
      this.tassetBackR,
    ]) {
      if (tasset.children[0]) {
        this.mergeStaticBoneMeshes(tasset.children[0]);
      }
    }
    this.mergeStaticBoneMeshes(katanaInner);
    this.mergeStaticBoneMeshes(sayaAlign);

    // =========================================================================
    // 5. ANIMATION MIXER & PHASE-SYNCHRONIZED CONTINUOUS LOCOMOTION BLEND TREE
    // =========================================================================
    this.mixer = new THREE.AnimationMixer(this.bodyTilt);
    this.clips = createSamuraiAnimationClips();
    this.actions = {} as Record<SamuraiClipName, THREE.AnimationAction>;

    const clipNames = Object.keys(this.clips) as SamuraiClipName[];
    for (const name of clipNames) {
      const action = this.mixer.clipAction(this.clips[name]);
      this.actions[name] = action;
    }

    for (const name of LOCO_BLEND_CLIPS) {
      const action = this.actions[name];
      const initW = name === 'idle_explore' ? 1.0 : 0.0;
      this.locoWeights[name] = initW;
      if (name === 'jump_rise' || name === 'jump_fall') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        action.setEffectiveWeight(0);
      } else {
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.setEffectiveWeight(initW);
        // Walk/run/sprint share deterministic normalized phase sync for zero foot pops
        if (name === 'walk' || name === 'run' || name === 'sprint') {
          action.setEffectiveTimeScale(0);
        }
        action.play();
      }
    }

    // =========================================================================
    // 6. WORLD-SPACE VFX ROOT (CONTACT SHADOW + SUMI-E INK VFX + POOLED DUST)
    // =========================================================================
    this.contactShadowTex = createContactShadowTexture();
    this.contactShadowMat = new THREE.MeshBasicMaterial({
      ...(this.contactShadowTex ? { map: this.contactShadowTex } : {}),
      color: new THREE.Color('#070a10'),
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const shadowGeo = regGeo(new THREE.PlaneGeometry(1.56, 1.56));
    shadowGeo.rotateX(-Math.PI * 0.5);
    this.contactShadowMesh = new THREE.Mesh(shadowGeo, this.contactShadowMat);
    this.contactShadowMesh.renderOrder = 1;
    this.contactShadowMesh.frustumCulled = false;
    this.vfxRoot.add(this.contactShadowMesh);

    const footShadowGeo = regGeo(new THREE.PlaneGeometry(0.42, 0.56));
    footShadowGeo.rotateX(-Math.PI * 0.5);
    this.leftFootShadowMat = new THREE.MeshBasicMaterial({
      ...(this.contactShadowTex ? { map: this.contactShadowTex } : {}),
      color: new THREE.Color('#070a10'),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    this.rightFootShadowMat = this.leftFootShadowMat.clone();
    this.leftFootShadowMesh = new THREE.Mesh(footShadowGeo, this.leftFootShadowMat);
    this.leftFootShadowMesh.renderOrder = 2;
    this.leftFootShadowMesh.frustumCulled = false;
    this.rightFootShadowMesh = new THREE.Mesh(footShadowGeo, this.rightFootShadowMat);
    this.rightFootShadowMesh.renderOrder = 2;
    this.rightFootShadowMesh.frustumCulled = false;
    this.vfxRoot.add(this.leftFootShadowMesh, this.rightFootShadowMesh);

    this.vfxRoot.add(this.vfx.group);

    const dustMat = new THREE.MeshBasicMaterial({
      map: textures.softGlowHalo,
      color: new THREE.Color('#7f90a6'),
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.extraMaterials.push(dustMat);

    const puffGeo = regGeo(new THREE.PlaneGeometry(0.58, 0.58));
    const puffCount = 18;
    this.dustInst = new THREE.InstancedMesh(puffGeo, dustMat, puffCount);
    this.dustInst.frustumCulled = false;
    this.dustInst.visible = false;
    for (let i = 0; i < puffCount; i++) {
      this.dustPuffs.push({
        active: false,
        age: 0,
        lifetime: 0.55,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        baseScale: 0.5,
      });
      this.dustDummy.scale.setScalar(0.0001);
      this.dustDummy.updateMatrix();
      this.dustInst.setMatrixAt(i, this.dustDummy.matrix);
    }
    this.dustInst.instanceMatrix.needsUpdate = true;
    this.vfxRoot.add(this.dustInst);
  }

  /**
   * Batches rigid direct Mesh children across all skeleton bones into merged THREE.SkinnedMesh
   * objects grouped by (material, castShadow), preserving exact bind-pose transforms, UVs,
   * normals, and skeletal animation while drastically cutting draw calls on integrated GPUs.
   */
  private skinStaticBoneMeshes(allBones: THREE.Bone[]): void {
    this.bodyTilt.updateMatrixWorld(true);
    this.skeleton.calculateInverses();

    const bodyTiltInv = new THREE.Matrix4().copy(this.bodyTilt.matrixWorld).invert();
    const meshBindMat = new THREE.Matrix4();
    const buckets = new Map<
      string,
      { mat: THREE.Material; castShadow: boolean; geos: THREE.BufferGeometry[] }
    >();

    for (let boneIdx = 0; boneIdx < allBones.length; boneIdx++) {
      const bone = allBones[boneIdx];
      const directMeshes: THREE.Mesh[] = [];
      for (const child of bone.children) {
        if (child instanceof THREE.Mesh && child.children.length === 0 && !Array.isArray(child.material)) {
          directMeshes.push(child);
        }
      }
      for (const mesh of directMeshes) {
        const mat = mesh.material as THREE.Material;
        const key = `${mat.uuid}_${mesh.castShadow ? 1 : 0}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = { mat, castShadow: mesh.castShadow, geos: [] };
          buckets.set(key, bucket);
        }

        const cloned = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
        meshBindMat.multiplyMatrices(bodyTiltInv, mesh.matrixWorld);
        cloned.applyMatrix4(meshBindMat);

        if (!cloned.attributes.normal) cloned.computeVertexNormals();
        const vCount = cloned.attributes.position.count;
        if (!cloned.attributes.uv) {
          cloned.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vCount * 2), 2));
        }
        // Strip any extra mismatched attributes before mergeGeometries
        for (const attrName of Object.keys(cloned.attributes)) {
          if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
            cloned.deleteAttribute(attrName);
          }
        }

        const skinIndices = new Uint16Array(vCount * 4);
        const skinWeights = new Float32Array(vCount * 4);
        for (let v = 0; v < vCount; v++) {
          skinIndices[v * 4] = boneIdx;
          skinWeights[v * 4] = 1.0;
        }
        cloned.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
        cloned.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

        bucket.geos.push(cloned);
        bone.remove(mesh);
      }
    }

    const identityBind = new THREE.Matrix4();
    for (const bucket of buckets.values()) {
      if (bucket.geos.length === 0) continue;
      const merged =
        bucket.geos.length === 1 ? bucket.geos[0] : mergeGeometries(bucket.geos, false);
      if (bucket.geos.length > 1) {
        bucket.geos.forEach((g) => g.dispose());
      }
      if (!merged) continue;

      this.geometries.push(merged);
      const skinned = new THREE.SkinnedMesh(merged, bucket.mat);
      skinned.castShadow = bucket.castShadow;
      skinned.receiveShadow = true;
      skinned.frustumCulled = false;
      skinned.bind(this.skeleton, identityBind);
      this.bodyTilt.add(skinned);
    }
  }

  /**
   * Merges direct static Mesh children on a single bone that share the same material
   * (preserving exact transforms, UVs, normals, and castShadow flags) to slash draw calls on iGPUs.
   */
  private mergeStaticBoneMeshes(parent: THREE.Object3D): void {
    const buckets = new Map<string, { mat: THREE.Material; castShadow: boolean; meshes: THREE.Mesh[] }>();
    const directMeshes: THREE.Mesh[] = [];
    for (const child of parent.children) {
      if (child instanceof THREE.Mesh && child.children.length === 0 && !Array.isArray(child.material)) {
        directMeshes.push(child);
      }
    }

    for (const mesh of directMeshes) {
      const mat = mesh.material as THREE.Material;
      const key = `${mat.uuid}_${mesh.castShadow ? 1 : 0}`;
      let b = buckets.get(key);
      if (!b) {
        b = { mat, castShadow: mesh.castShadow, meshes: [] };
        buckets.set(key, b);
      }
      b.meshes.push(mesh);
    }

    for (const bucket of buckets.values()) {
      if (bucket.meshes.length < 2) continue;
      const normalized: THREE.BufferGeometry[] = [];
      for (const mesh of bucket.meshes) {
        mesh.updateMatrix();
        const cloned = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
        cloned.applyMatrix4(mesh.matrix);
        // Ensure consistent attributes (position, normal, uv)
        if (!cloned.attributes.normal) cloned.computeVertexNormals();
        if (!cloned.attributes.uv) {
          const count = cloned.attributes.position.count;
          cloned.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
        }
        normalized.push(cloned);
      }
      const merged = mergeGeometries(normalized, false);
      normalized.forEach((g) => g.dispose());
      if (!merged) continue;

      this.geometries.push(merged);
      for (const mesh of bucket.meshes) {
        parent.remove(mesh);
      }
      const combined = new THREE.Mesh(merged, bucket.mat);
      combined.castShadow = bucket.castShadow;
      combined.receiveShadow = true;
      parent.add(combined);
    }
  }

  public getDustMesh(): THREE.Object3D {
    return this.vfxRoot;
  }

  public setHeroRimStrength(strength: number): void {
    this.samuraiMats.setHeroRimStrength(strength);
  }

  public isWeaponDrawn(): boolean {
    return this.weaponDrawn;
  }

  public setWeaponDrawn(drawn: boolean): void {
    this.weaponDrawn = drawn;
    if (drawn) {
      this.drawnSocket.add(this.katanaGroup);
      this.katanaGroup.position.set(0, 0, 0);
      this.katanaGroup.rotation.set(0, 0, 0);
    } else {
      this.sheathedSocket.add(this.katanaGroup);
      // Align blade snugly inside curved saya along +Y with tsuka protruding out -Y (forward at left hip)
      this.katanaGroup.position.set(0, -0.1, 0);
      this.katanaGroup.rotation.set(0, 0, 0);
    }
  }

  public clearVfx(): void {
    this.vfx.clearTrail();
  }

  /** Plays a one-shot keyframed combat clip (draw, sheathe, slash, thrust, dodge) with crisp crossfade. */
  public playCombatMove(moveId: CombatMoveId): void {
    const spec = COMBAT_MOVE_SPECS[moveId];
    const nextAction = this.actions[spec.clip];
    nextAction.reset();
    nextAction.setLoop(THREE.LoopOnce, 1);
    nextAction.clampWhenFinished = true;
    nextAction.setEffectiveTimeScale(1);
    nextAction.setEffectiveWeight(1);

    if (this.activeCombatAction && this.activeCombatAction !== nextAction) {
      this.activeCombatAction.fadeOut(spec.fadeIn);
    }

    this.locoFadeTarget = 0.0;
    this.locoFadeSpeed = 1.0 / Math.max(0.03, spec.fadeIn);

    nextAction.fadeIn(spec.fadeIn).play();
    this.activeCombatAction = nextAction;
    this.activeCombatClipName = spec.clip;
  }

  /** Smoothly returns from a combat move back into the continuous locomotion blend tree. */
  public finishCombatMove(fadeOut = 0.14): void {
    this.locoFadeTarget = 1.0;
    this.locoFadeSpeed = 1.0 / Math.max(0.04, fadeOut);
    if (!this.activeCombatAction) return;
    this.activeCombatAction.fadeOut(fadeOut);
    this.activeCombatAction = null;
    this.activeCombatClipName = null;
  }

  public spawnDust(worldPos: THREE.Vector3, count: number, strength = 1): void {
    let spawned = 0;
    for (let i = 0; i < this.dustPuffs.length && spawned < count; i++) {
      const p = this.dustPuffs[i];
      if (!p.active) {
        p.active = true;
        p.age = 0;
        p.lifetime = 0.42 + (i % 3) * 0.11;
        const ang = (spawned / Math.max(1, count)) * Math.PI * 2 + worldPos.x * 2.7;
        p.pos.set(
          worldPos.x + Math.cos(ang) * 0.22,
          worldPos.y + 0.12,
          worldPos.z + Math.sin(ang) * 0.22
        );
        p.vel.set(
          Math.cos(ang) * 0.85 * strength,
          0.42 * strength,
          Math.sin(ang) * 0.85 * strength
        );
        p.baseScale = (0.48 + (i % 2) * 0.2) * strength;
        spawned++;
      }
    }
  }

  /** Emits a restrained calligraphic ink flick off the blade tip during empty-air swings (no neon explosion). */
  public spawnAirBrushFlick(heavy = false): void {
    this.ensureBladeWorldCache();
    _sparkDir.subVectors(this.cachedBladeTipWorld, this.cachedBladeBaseWorld);
    if (_sparkDir.lengthSq() < 0.001) _sparkDir.set(0, 1, 0);
    const origin = this.weaponDrawn ? this.cachedBladeTipWorld : this.cachedBladeBaseWorld;
    this.vfx.spawnAirBrushFlick(origin, _sparkDir, heavy);
  }

  /** Emits directional ink splashes + crimson impact accent at blade apex. */
  public spawnCombatImpact(heavy = false): void {
    this.ensureBladeWorldCache();
    _sparkDir.subVectors(this.cachedBladeTipWorld, this.cachedBladeBaseWorld);
    if (_sparkDir.lengthSq() < 0.001) _sparkDir.set(0, 1, 0);
    const origin = this.weaponDrawn ? this.cachedBladeTipWorld : this.cachedBladeBaseWorld;
    this.vfx.spawnImpactBurst(origin, _sparkDir, heavy ? 8 : 4, heavy ? 5.6 : 4.2, heavy);
  }

  /** Stamps a transient calligraphic black ink brush scar onto the courtyard stones beneath heavy strikes. */
  public spawnGroundInkSplatter(
    surfaceY: number,
    terrainNormal: THREE.Vector3,
    scale = 1.45,
    slashYaw?: number
  ): void {
    this.ensureBladeWorldCache();
    const yaw = slashYaw ?? this.group.rotation.y;
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    _groundInkPos.set(
      THREE.MathUtils.lerp(this.group.position.x + fwdX * 1.12, this.cachedBladeTipWorld.x, 0.55),
      surfaceY,
      THREE.MathUtils.lerp(this.group.position.z + fwdZ * 1.12, this.cachedBladeTipWorld.z, 0.55)
    );
    this.vfx.spawnGroundInkSplatter(_groundInkPos, terrainNormal, scale, yaw);
  }

  /** Spawns a pooled black-and-crimson samurai silhouette afterimage during dashes and dodges. */
  public spawnDashAfterimage(isAttackDash = false, velocity?: THREE.Vector3): void {
    this.vfx.spawnDashAfterimage(this.group.position, this.group.rotation.y, isAttackDash, velocity);
  }

  /** Fires synchronized ink splashes, dispersing fragments, crimson shards, and ground brush mark on enemy contact. */
  public spawnContactInkBurst(
    contactPoint: THREE.Vector3,
    slashDir: THREE.Vector3,
    groundY: number,
    terrainNormal: THREE.Vector3,
    heavy: boolean,
    simultaneousIndex = 0
  ): void {
    this.vfx.spawnContactInkBurst(
      contactPoint,
      slashDir,
      groundY,
      terrainNormal,
      heavy,
      simultaneousIndex
    );
  }

  /** Brief crimson-steel armor flash & directional body recoil when struck by an enemy attack. */
  public triggerDamageFeedback(heavy: boolean, dirLocalX: number, dirLocalZ: number): void {
    this.hitFlashDuration = heavy ? 0.26 : 0.18;
    this.hitFlashTimer = this.hitFlashDuration;
    this.hitFlashHeavy = heavy;
    this.armorFlashOverride = null;
    const amp = heavy ? 0.36 : 0.22;
    this.hitRecoilPitch = THREE.MathUtils.clamp(-dirLocalZ * amp - (heavy ? 0.12 : 0.06), -0.42, 0.42);
    this.hitRecoilRoll = THREE.MathUtils.clamp(-dirLocalX * (heavy ? 0.26 : 0.16), -0.32, 0.32);
  }

  /** Braced sword-block / Perfect Parry recoil + subtle steel/crimson armor rim flash. */
  public triggerGuardImpact(heavy: boolean, isParry = false, isGuardBreak = false): void {
    if (isParry) {
      this.hitFlashDuration = 0.2;
      this.hitFlashTimer = 0.2;
      this.hitFlashHeavy = false;
      this.armorFlashOverride = _playerParryEmissive;
      this.guardImpactPitch = -0.06;
      this.guardImpactRoll = 0.09;
    } else if (isGuardBreak) {
      this.hitFlashDuration = 0.28;
      this.hitFlashTimer = 0.28;
      this.hitFlashHeavy = true;
      this.armorFlashOverride = _playerGuardBreakEmissive;
      this.guardImpactPitch = -0.22;
      this.guardImpactRoll = -0.14;
    } else {
      this.guardImpactPitch = heavy ? -0.12 : -0.07;
      this.guardImpactRoll = heavy ? -0.08 : -0.04;
    }
  }

  /** Spawns restrained sparks, blue-white clash flash, and black ink flecks on Katana Guard contact. */
  public spawnBlockClash(
    contactPoint: THREE.Vector3,
    dir: THREE.Vector3,
    heavy: boolean,
    isGuardBreak = false
  ): void {
    this.vfx.spawnBlockClash(contactPoint, dir, heavy, isGuardBreak);
  }

  /** Spawns crisp steel-cyan Perfect Parry deflect flash and sparks at weapon contact. */
  public spawnParryFlash(contactPoint: THREE.Vector3, dir: THREE.Vector3): void {
    this.vfx.spawnParryFlash(contactPoint, dir);
  }

  /** Spawns directional crimson-black energy streaks and ink dust burst for Shadow Dash. */
  public spawnShadowDashBurst(moveDir: THREE.Vector3): void {
    this.vfx.spawnShadowDashBurst(this.group.position, moveDir);
    this.spawnDust(this.group.position, 5, 0.95);
  }

  /** Spawns Shadow Ink Evasion departure silhouette, sumi-e brushstroke sweep, ink fragments & crimson sparks. */
  public spawnShadowInkEvasionStart(moveDir: THREE.Vector3, qualityScale = 1.0): void {
    this.vfx.spawnShadowInkEvasionStart(this.group.position, moveDir, this.group.rotation.y, qualityScale);
    this.spawnDust(this.group.position, 4, 0.85);
  }

  /** Spawns Shadow Ink Evasion reform crimson energy flash & ink dispersion burst. */
  public spawnShadowInkEvasionReform(moveDir: THREE.Vector3, qualityScale = 1.0): void {
    this.vfx.spawnShadowInkEvasionReform(this.group.position, moveDir, qualityScale);
  }

  /** Boosts slash ribbon crimson fire intensity while Soul Flame enchantment is active. */
  public setSoulFlameBoost(intensity: number): void {
    this.vfx.setSoulFlameBoost(intensity);
  }

  /** Layered 21-bone spell-cast gesture (left hand raise / sword infuse) without blocking movement. */
  public triggerSpellCastPose(
    kind: 'soul_flame' | 'crimson_fireball' | 'frost_seal',
    duration = 0.36
  ): void {
    this.spellCastKind = kind;
    this.spellCastDuration = duration;
    this.spellCastTimer = duration;
  }

  /** Toggles defeated kneeling/collapse pose and resets armor emissives cleanly on encounter restart. */
  public setDeadState(dead: boolean): void {
    this.isDeadPose = dead;
    if (!dead) {
      this.deathPoseWeight = 0;
      this.hitFlashTimer = 0;
      this.armorFlashOverride = null;
      this.hitRecoilPitch = 0;
      this.hitRecoilRoll = 0;
      this.guardUpperWeight = 0;
      this.guardImpactPitch = 0;
      this.guardImpactRoll = 0;
      this.spellCastTimer = 0;
      this.evasionDissolveActive = false;
      this.samuraiMats.darkIronArmor.color.copy(_playerBaseDarkIronColor);
      this.samuraiMats.darkIronArmor.emissive.copy(_playerBaseEmissive);
      this.samuraiMats.darkIronArmor.emissiveIntensity = 0;
      this.samuraiMats.lacquerTrim.emissive.copy(_playerBaseEmissive);
      this.samuraiMats.lacquerTrim.emissiveIntensity = 0;
    }
  }

  /** Spawns ink + crimson splash feedback when an enemy strike connects with the samurai. */
  public spawnPlayerHitInkBurst(
    contactPoint: THREE.Vector3,
    hitDir: THREE.Vector3,
    groundY: number,
    terrainNormal: THREE.Vector3,
    heavy: boolean
  ): void {
    this.vfx.spawnContactInkBurst(contactPoint, hitDir, groundY, terrainNormal, heavy);
  }

  /** Cached current-frame katana world segment to avoid repeated full-rig updateMatrixWorld(true) traversals. */
  private readonly cachedBladeBaseWorld = new THREE.Vector3();
  private readonly cachedBladeTipWorld = new THREE.Vector3();
  private hasCachedBladePose = false;

  private ensureBladeWorldCache(): void {
    if (!this.hasCachedBladePose) {
      this.group.updateMatrixWorld(true);
      this.bladeBaseAnchor.getWorldPosition(this.cachedBladeBaseWorld);
      this.bladeTipAnchor.getWorldPosition(this.cachedBladeTipWorld);
      this.hasCachedBladePose = true;
    }
  }

  /** Writes exact animated world-space katana base and tip positions (zero GC allocations). */
  public getBladeSegmentWorld(outBase: THREE.Vector3, outTip: THREE.Vector3): void {
    this.ensureBladeWorldCache();
    outBase.copy(this.cachedBladeBaseWorld);
    outTip.copy(this.cachedBladeTipWorld);
  }

  /** Zero-allocation count of active player combat ink particles + ground dust puffs. */
  public getActiveParticleCount(): number {
    let count = this.vfx.getActiveParticleCount();
    for (let i = 0; i < this.dustPuffs.length; i++) {
      if (this.dustPuffs[i].active) count++;
    }
    return count;
  }

  /** Temporarily reveals hidden pooled combat decals for startup WebGL shader compilation. */
  public setPrewarmVisible(prewarm: boolean): void {
    this.vfx.setPrewarmVisible(prewarm);
  }

  /** Returns the world-space Y of the lowest boot sole anchor (used by automated grounding tests). */
  public getLowestSoleWorldY(): number {
    this.group.updateMatrixWorld(true);
    let minY = Infinity;
    for (let i = 0; i < this.soleAnchors.length; i++) {
      this.soleAnchors[i].getWorldPosition(_soleWorld);
      if (_soleWorld.y < minY) minY = _soleWorld.y;
    }
    return minY;
  }

  /**
   * Returns maximum penetration (in meters, positive = buried below stone surface)
   * across all four boot sole anchors against the exact walkable surface at each anchor's XZ.
   */
  public getMaxSolePenetration(): number {
    this.group.updateMatrixWorld(true);
    let maxPen = -Infinity;
    for (let i = 0; i < this.soleAnchors.length; i++) {
      this.soleAnchors[i].getWorldPosition(_soleWorld);
      const anchorGroundY = walkableSurfaceHeightAt(_soleWorld.x, _soleWorld.z);
      const pen = anchorGroundY - _soleWorld.y;
      if (pen > maxPen) maxPen = pen;
    }
    return maxPen;
  }

  /** Exposes current locomotion blend weights & stride phase for automated verification. */
  public getLocomotionDebugState(): {
    weights: Readonly<Record<string, number>>;
    stridePhase: number;
    leftFootShadowOpacity: number;
    rightFootShadowOpacity: number;
  } {
    return {
      weights: this.locoWeights,
      stridePhase: this.strideCyclePhase,
      leftFootShadowOpacity: this.leftFootShadowMat.opacity,
      rightFootShadowOpacity: this.rightFootShadowMat.opacity,
    };
  }

  /** Exposes active VFX metrics for verification tests. */
  public getVfxInstance(): CombatVfxSystem {
    return this.vfx;
  }

  public update(
    dt: number,
    elapsed: number,
    input: PlayerAnimInput,
    cameraPos: THREE.Vector3
  ): FootstepEvent | null {
    let event: FootstepEvent | null = null;
    const animDt = input.hitstopActive ? dt * 0.12 : dt;

    if (input.justLandedStrength > 0.05) {
      this.landSquash = Math.min(1, input.justLandedStrength);
      this.spawnDust(this.group.position, 5, 0.85 + input.justLandedStrength * 0.55);
      event = { type: 'land', intensity: input.justLandedStrength };
    }
    this.landSquash = THREE.MathUtils.damp(this.landSquash, 0, 12, dt);

    const rawAccel = (input.horizontalSpeed - this.prevHorizSpeed) / Math.max(dt, 0.004);
    this.prevHorizSpeed = input.horizontalSpeed;
    const targetAccelLean =
      input.isGrounded && !input.activeCombatMove
        ? THREE.MathUtils.clamp(rawAccel * 0.012, -0.058, 0.068)
        : 0;
    this.smoothedAccelLean = THREE.MathUtils.damp(this.smoothedAccelLean, targetAccelLean, 7.5, dt);

    this.smoothedSpeed = THREE.MathUtils.damp(this.smoothedSpeed, input.horizontalSpeed, 11.2, dt);
    this.smoothedTurn = THREE.MathUtils.damp(
      this.smoothedTurn,
      THREE.MathUtils.clamp(input.turnRate, -5.5, 5.5),
      8.2,
      dt
    );

    // 1. Advance continuous locomotion layer fade (smoothly hands off to/from combat clips)
    if (this.locoLayerWeight < this.locoFadeTarget) {
      this.locoLayerWeight = Math.min(
        this.locoFadeTarget,
        this.locoLayerWeight + this.locoFadeSpeed * animDt
      );
    } else if (this.locoLayerWeight > this.locoFadeTarget) {
      this.locoLayerWeight = Math.max(
        this.locoFadeTarget,
        this.locoLayerWeight - this.locoFadeSpeed * animDt
      );
    }

    // 2. Compute smooth speed-continuous target weights across all locomotion + guard clips
    let wIdleExplore = 0;
    let wCombatIdle = 0;
    let wGuardHold = 0;
    let wWalk = 0;
    let wRun = 0;
    let wSprint = 0;
    let wStrafeL = 0;
    let wStrafeR = 0;
    let wWalkBack = 0;
    let wJumpRise = 0;
    let wJumpFall = 0;
    let wInspect = 0;

    if (input.locomotion === 'inspect') {
      wInspect = 1;
      this.prevJumpClip = null;
    } else if (input.locomotion === 'jumpRise' || input.locomotion === 'jumpFall') {
      const jumpName: 'jump_rise' | 'jump_fall' =
        input.locomotion === 'jumpRise' ? 'jump_rise' : 'jump_fall';
      if (this.prevJumpClip !== jumpName) {
        const jAct = this.actions[jumpName];
        jAct.reset();
        jAct.play();
        this.prevJumpClip = jumpName;
      }
      if (jumpName === 'jump_rise') wJumpRise = 1;
      else wJumpFall = 1;
    } else {
      this.prevJumpClip = null;
      if (input.locomotion === 'strafeLeft') {
        wStrafeL = 1;
      } else if (input.locomotion === 'strafeRight') {
        wStrafeR = 1;
      } else if (input.locomotion === 'walkBack') {
        wWalkBack = 1;
      } else {
        // Continuous speed-mapped blend tree calibrated to grounded samurai speeds:
        // idle (<=0.10) <-> walk (1.85 m/s) <-> run (3.95 m/s) <-> sprint (5.85 m/s)
        const s = this.smoothedSpeed;
        let idleWeight = 0;
        if (s <= 0.1) {
          idleWeight = 1;
        } else if (s < 1.85) {
          const t = THREE.MathUtils.smoothstep(s, 0.1, 1.85);
          idleWeight = 1 - t;
          wWalk = t;
        } else if (s < 3.95) {
          const t = THREE.MathUtils.smoothstep(s, 1.85, 3.95);
          wWalk = 1 - t;
          wRun = t;
        } else {
          const t = THREE.MathUtils.smoothstep(s, 3.95, 5.85);
          wRun = 1 - t;
          wSprint = t;
        }
        if (input.isGuarding) {
          wGuardHold = idleWeight;
        } else if (input.inCombatStance) {
          wCombatIdle = idleWeight;
        } else {
          wIdleExplore = idleWeight;
        }
      }
    }

    this.locoTargets.idle_explore = wIdleExplore;
    this.locoTargets.combat_idle = wCombatIdle;
    this.locoTargets.guard_hold = wGuardHold;
    this.locoTargets.walk = wWalk;
    this.locoTargets.run = wRun;
    this.locoTargets.sprint = wSprint;
    this.locoTargets.strafe_left = wStrafeL;
    this.locoTargets.strafe_right = wStrafeR;
    this.locoTargets.walk_back = wWalkBack;
    this.locoTargets.jump_rise = wJumpRise;
    this.locoTargets.jump_fall = wJumpFall;
    this.locoTargets.inspect = wInspect;

    const blendLambda = input.isGrounded ? 12.2 : 16.0;
    let weightSum = 0;
    for (let i = 0; i < LOCO_BLEND_CLIPS.length; i++) {
      const name = LOCO_BLEND_CLIPS[i];
      const nextW = THREE.MathUtils.damp(
        this.locoWeights[name],
        this.locoTargets[name],
        blendLambda,
        dt
      );
      this.locoWeights[name] = nextW < 0.0008 ? 0 : nextW;
      weightSum += this.locoWeights[name];
    }
    const invSum = weightSum > 0.0001 ? 1 / weightSum : 1;
    // S-curve locomotion-to-combat fade so combat entries & exits never feel linear or abrupt
    const smoothLocoLayer =
      this.locoLayerWeight * this.locoLayerWeight * (3 - 2 * this.locoLayerWeight);
    for (let i = 0; i < LOCO_BLEND_CLIPS.length; i++) {
      const name = LOCO_BLEND_CLIPS[i];
      this.locoWeights[name] *= invSum;
      this.actions[name].setEffectiveWeight(this.locoWeights[name] * smoothLocoLayer);
    }

    // 3. Phase-locked stride synchronization calibrated to actual leg geometry (zero foot slide!)
    const moveBlendSum = this.locoWeights.walk + this.locoWeights.run + this.locoWeights.sprint;
    if (moveBlendSum > 0.015 && input.isGrounded) {
      // Seed nearest double-support contact when launching from rest so consecutive steps alternate cleanly
      if (!this.wasMoving) {
        if (this.smoothedSpeed < 0.25) {
          const nearHalf = this.strideCyclePhase >= 0.25 && this.strideCyclePhase <= 0.75;
          this.strideCyclePhase = nearHalf ? 0.52 : 0.02;
        }
        this.wasMoving = true;
      }
      // Geometric 2-step stride distances calibrated to grounded samurai clips (1.85 / 3.95 / 5.85 m/s)
      const blendedStrideDist =
        (this.locoWeights.walk * 1.46 +
          this.locoWeights.run * 2.46 +
          this.locoWeights.sprint * 2.98) /
        moveBlendSum;
      const cycleRate = Math.max(0.22, this.smoothedSpeed / blendedStrideDist);
      const prevPhase = this.strideCyclePhase;
      this.strideCyclePhase = (this.strideCyclePhase + cycleRate * animDt) % 1.0;

      this.actions.walk.time = this.strideCyclePhase * this.clips.walk.duration;
      this.actions.run.time = this.strideCyclePhase * this.clips.run.duration;
      this.actions.sprint.time = this.strideCyclePhase * this.clips.sprint.duration;

      // Exact visual foot-plant footstep audio & sprint dust trigger (phases 0.0 and 0.5 contact strikes)
      if (!input.activeCombatMove && this.smoothedSpeed > 0.42) {
        const prevHalf = Math.floor(prevPhase * 2);
        const curHalf = Math.floor(this.strideCyclePhase * 2);
        if (curHalf !== prevHalf) {
          this.lastStepHalfCycle++;
          if (this.smoothedSpeed > 4.9) {
            this.spawnDust(this.group.position, 1, 0.45);
          }
          if (!event) {
            event = {
              type: 'step',
              intensity: THREE.MathUtils.clamp(0.3 + this.smoothedSpeed * 0.095, 0.3, 0.92),
            };
          }
        }
      }
    } else if (
      (this.locoWeights.strafe_left > 0.1 ||
        this.locoWeights.strafe_right > 0.1 ||
        this.locoWeights.walk_back > 0.1) &&
      input.isGrounded
    ) {
      const strafeScale = THREE.MathUtils.clamp(this.smoothedSpeed / 2.85, 0.65, 1.25);
      this.actions.strafe_left.setEffectiveTimeScale(strafeScale);
      this.actions.strafe_right.setEffectiveTimeScale(strafeScale);
      this.actions.walk_back.setEffectiveTimeScale(strafeScale);

      if (!input.activeCombatMove && this.smoothedSpeed > 0.48) {
        this.strideCyclePhase = (this.strideCyclePhase + (this.smoothedSpeed / 2.05) * animDt) % 1.0;
        const half = Math.floor(this.strideCyclePhase * 2);
        if (half !== this.lastStepHalfCycle) {
          this.lastStepHalfCycle = half;
          if (!event) {
            event = {
              type: 'step',
              intensity: THREE.MathUtils.clamp(0.32 + this.smoothedSpeed * 0.085, 0.32, 0.78),
            };
          }
        }
      }
    } else if (moveBlendSum <= 0.015) {
      this.wasMoving = false;
    }

    // Advance THREE.AnimationMixer (drives all 21 bones cleanly, slows during micro-hitstop)
    this.mixer.update(animDt);

    // Moving Katana Guard upper-body blend (keeps lower-body leg cycles grounded while holding blade in defensive guard)
    const movingGuardActive =
      input.isGuarding &&
      !input.activeCombatMove &&
      !this.isDeadPose &&
      input.isGrounded &&
      this.smoothedSpeed >= 0.2;
    this.guardUpperWeight = THREE.MathUtils.damp(
      this.guardUpperWeight,
      movingGuardActive ? 1.0 : 0.0,
      16.0,
      dt
    );
    if (this.guardUpperWeight > 0.005) {
      for (let i = 0; i < UPPER_GUARD_BONE_NAMES.length; i++) {
        const bName = UPPER_GUARD_BONE_NAMES[i];
        this.bones[bName].quaternion.slerp(UPPER_GUARD_POSE_QUATS[bName], this.guardUpperWeight);
      }
    }

    // Subtle procedural upper-body turn-lead (head & torso anticipate directional turns naturally)
    if (!input.activeCombatMove && !this.isDeadPose && Math.abs(this.smoothedTurn) > 0.02) {
      const turnLead = THREE.MathUtils.clamp(this.smoothedTurn / 5.5, -1, 1);
      this.bones.Chest.rotateY(turnLead * 0.055);
      this.bones.Neck.rotateY(turnLead * 0.038);
      this.bones.Head.rotateY(turnLead * 0.075);
    }

    // Layered elemental magic cast gesture on upper arm(s) without disrupting locomotion legs
    if (this.spellCastTimer > 0 && !this.isDeadPose) {
      this.spellCastTimer = Math.max(0, this.spellCastTimer - dt);
      const norm = 1 - this.spellCastTimer / Math.max(0.08, this.spellCastDuration);
      const w = Math.sin(Math.min(1, norm) * Math.PI);
      if (this.spellCastKind === 'soul_flame') {
        // Draw left hand across blade edge to ignite crimson fire
        this.bones.LeftArm.rotateX(-1.15 * w);
        this.bones.LeftArm.rotateZ(-0.55 * w);
        this.bones.LeftForearm.rotateX(-0.62 * w);
        this.bones.RightArm.rotateX(-0.45 * w);
        this.bones.Chest.rotateY(-0.18 * w);
      } else if (this.spellCastKind === 'crimson_fireball') {
        // Thrust left palm forward to launch Crimson Fireball
        this.bones.LeftArm.rotateX(-1.42 * w);
        this.bones.LeftForearm.rotateX(-0.18 * w);
        this.bones.Chest.rotateY(0.24 * w);
      } else {
        // Sweeping palm push downward to conjure Frost Seal on the stones
        this.bones.LeftArm.rotateX(-0.95 * w);
        this.bones.LeftArm.rotateZ(0.32 * w);
        this.bones.LeftForearm.rotateX(-0.35 * w);
        this.bones.Chest.rotateX(0.14 * w);
      }
    }

    // Genuine skeletal knee/hip/torso compression on landing (boots stay planted by sole solver below)
    if (this.landSquash > 0.002 && input.isGrounded && !input.activeCombatMove && !this.isDeadPose) {
      const sq = this.landSquash;
      this.bones.Hips.position.y -= sq * 0.085;
      this.bones.Hips.rotateX(sq * 0.14);
      this.bones.Spine.rotateX(sq * 0.11);
      this.bones.Chest.rotateX(sq * 0.08);
      this.bones.Head.rotateX(-sq * 0.15);
      this.bones.LeftThigh.rotateX(-sq * 0.24);
      this.bones.LeftShin.rotateX(sq * 0.36);
      this.bones.LeftFoot.rotateX(-sq * 0.12);
      this.bones.RightThigh.rotateX(-sq * 0.24);
      this.bones.RightShin.rotateX(sq * 0.36);
      this.bones.RightFoot.rotateX(-sq * 0.12);
    }

    // Subtle katana slide-out / slide-in visual continuity inside saya during draw/sheathe
    if (input.activeCombatMove === 'draw' && !this.weaponDrawn) {
      const slideT = THREE.MathUtils.clamp(input.combatMoveNormalizedTime / 0.32, 0, 1);
      this.katanaGroup.position.y = -0.1 - slideT * 0.22;
    } else if (input.activeCombatMove === 'sheathe' && !this.weaponDrawn) {
      const slideT = THREE.MathUtils.clamp((input.combatMoveNormalizedTime - 0.64) / 0.26, 0, 1);
      this.katanaGroup.position.y = -0.26 + slideT * 0.16;
    } else if (!this.weaponDrawn) {
      this.katanaGroup.position.y = -0.1;
    }

    // 4. Layered body tilt (slope lean + launch/braking anticipation + hit/block recoil + death collapse)
    this.hitRecoilPitch = THREE.MathUtils.damp(this.hitRecoilPitch, 0, 11.5, dt);
    this.hitRecoilRoll = THREE.MathUtils.damp(this.hitRecoilRoll, 0, 11.5, dt);
    this.guardImpactPitch = THREE.MathUtils.damp(this.guardImpactPitch, 0, 15.0, dt);
    this.guardImpactRoll = THREE.MathUtils.damp(this.guardImpactRoll, 0, 15.0, dt);
    this.deathPoseWeight = THREE.MathUtils.damp(this.deathPoseWeight, this.isDeadPose ? 1 : 0, 5.2, dt);

    const isShadowEvasion =
      input.activeCombatMove !== null &&
      (input.activeCombatMove.startsWith('dodge_') || input.activeCombatMove.startsWith('shadow_dash_'));
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      const flashT = this.hitFlashTimer / Math.max(0.05, this.hitFlashDuration);
      const col =
        this.armorFlashOverride ??
        (this.hitFlashHeavy ? _playerHitEmissiveHeavy : _playerHitEmissiveLight);
      this.samuraiMats.darkIronArmor.emissive.copy(_playerBaseEmissive).lerp(col, flashT);
      this.samuraiMats.darkIronArmor.emissiveIntensity = flashT * (this.hitFlashHeavy ? 1.4 : 0.9);
      this.samuraiMats.lacquerTrim.emissive.copy(_playerBaseEmissive).lerp(col, flashT);
      this.samuraiMats.lacquerTrim.emissiveIntensity = flashT * (this.hitFlashHeavy ? 1.55 : 1.0);
    } else if (isShadowEvasion && !this.isDeadPose) {
      // Dark ink silhouette dissolution with crimson rim pulse on launch & reform
      const norm = input.combatMoveNormalizedTime;
      const dissolvePulse = Math.sin(THREE.MathUtils.clamp(norm / 0.85, 0, 1) * Math.PI);
      const rimPulse =
        norm < 0.22
          ? 1 - norm / 0.22
          : norm > 0.62
            ? THREE.MathUtils.clamp(1 - Math.abs(norm - 0.76) / 0.16, 0, 1)
            : 0.18;
      this.evasionDissolveActive = true;
      this.samuraiMats.darkIronArmor.color.copy(_playerBaseDarkIronColor).lerp(_playerInkDissolveColor, dissolvePulse * 0.9);
      this.samuraiMats.darkIronArmor.emissive.copy(_playerEvasionInkEmissive);
      this.samuraiMats.darkIronArmor.emissiveIntensity = rimPulse * 0.34;
      this.samuraiMats.lacquerTrim.emissive.copy(_playerEvasionInkEmissive);
      this.samuraiMats.lacquerTrim.emissiveIntensity = rimPulse * 0.58;
    } else if (this.samuraiMats.darkIronArmor.emissiveIntensity > 0 || this.evasionDissolveActive) {
      this.armorFlashOverride = null;
      this.evasionDissolveActive = false;
      this.samuraiMats.darkIronArmor.color.copy(_playerBaseDarkIronColor);
      this.samuraiMats.darkIronArmor.emissive.copy(_playerBaseEmissive);
      this.samuraiMats.darkIronArmor.emissiveIntensity = 0;
      this.samuraiMats.lacquerTrim.emissive.copy(_playerBaseEmissive);
      this.samuraiMats.lacquerTrim.emissiveIntensity = 0;
    }

    const isRolling = input.activeCombatMove === 'dodge_forward';
    const targetSlopePitch =
      input.isGrounded && !isRolling
        ? THREE.MathUtils.clamp(input.slopePitch * 0.32 + this.smoothedAccelLean, -0.18, 0.24)
        : 0;
    const targetBank =
      !input.activeCombatMove
        ? -this.smoothedTurn * (0.036 + Math.min(1, this.smoothedSpeed / 4.8) * 0.042)
        : 0;

    const deathPitch = -this.deathPoseWeight * 1.18;
    this.bodyTilt.rotation.x = THREE.MathUtils.damp(
      this.bodyTilt.rotation.x,
      targetSlopePitch + this.hitRecoilPitch + this.guardImpactPitch + deathPitch,
      9.0,
      dt
    );
    this.bodyTilt.rotation.z = THREE.MathUtils.damp(
      this.bodyTilt.rotation.z,
      targetBank + this.hitRecoilRoll + this.guardImpactRoll + this.deathPoseWeight * 0.14,
      8.5,
      dt
    );

    // Measure exact penetration of all 4 boot sole anchors against the local walkable surface
    // at EACH anchor's world XZ — guarantees zero foot burial on flat stone, curbs, stairs, AND slopes!
    this.bodyTilt.position.y = 0;
    this.group.updateMatrixWorld(true);

    let maxPenetration = -Infinity;
    for (let i = 0; i < this.soleAnchors.length; i++) {
      this.soleAnchors[i].getWorldPosition(_soleWorld);
      const anchorGroundY = walkableSurfaceHeightAt(_soleWorld.x, _soleWorld.z);
      const pen = anchorGroundY - _soleWorld.y;
      if (pen > maxPenetration) maxPenetration = pen;
    }
    if (isRolling) {
      // Keep rolling torso/shoulders cleanly above courtyard flagstones too
      this.bones.Hips.getWorldPosition(_soleWorld);
      const rollGroundY = walkableSurfaceHeightAt(_soleWorld.x, _soleWorld.z);
      const rollPen = rollGroundY - (_soleWorld.y - 0.25);
      if (rollPen > maxPenetration) maxPenetration = rollPen;
    }

    if (input.isGrounded) {
      const exactFloorLift = maxPenetration + 0.006;
      if (exactFloorLift > this.smoothedFootLift) {
        // Immediate upward correction so neither boot EVER dips below uneven terrain or stairs
        this.smoothedFootLift = exactFloorLift;
      } else {
        this.smoothedFootLift = THREE.MathUtils.damp(this.smoothedFootLift, exactFloorLift, 18, dt);
      }
      const deathDrop = this.deathPoseWeight * 0.34;
      this.bodyTilt.position.y = Math.max(exactFloorLift - deathDrop, this.smoothedFootLift - deathDrop);
    } else {
      this.smoothedFootLift = THREE.MathUtils.damp(this.smoothedFootLift, 0.08, 10, dt);
      this.bodyTilt.position.y = this.smoothedFootLift;
    }

    // 5. Update Terrain-Conforming Soft Torso Shadow + Per-Foot Grounded Contact Shadows
    // Note: Object3D.getWorldPosition() updates only the ancestor chain (6 bones) rather than traversing
    // the full 80+ node character hierarchy via updateMatrixWorld(true).
    const airHeight = Math.max(0, this.group.position.y - input.groundSurfaceY);
    this.contactShadowMesh.position.set(
      this.group.position.x,
      input.groundSurfaceY + 0.014,
      this.group.position.z
    );
    _shadowQuat.setFromUnitVectors(_shadowUp, input.terrainNormal);
    this.contactShadowMesh.quaternion.copy(_shadowQuat);
    const shadowScale = 1.0 + Math.min(0.42, airHeight * 0.18);
    this.contactShadowMesh.scale.set(shadowScale, 1, shadowScale * 0.92);
    this.contactShadowMat.opacity = THREE.MathUtils.clamp(0.66 - airHeight * 0.22, 0.1, 0.66);

    const updateFootShadow = (
      footBone: THREE.Bone,
      shadowMesh: THREE.Mesh,
      shadowMat: THREE.MeshBasicMaterial
    ) => {
      footBone.getWorldPosition(_footWorld);
      const footGroundY = walkableSurfaceHeightAt(_footWorld.x, _footWorld.z);
      const soleClearance = Math.max(0, _footWorld.y - 0.078 - footGroundY);
      shadowMesh.position.set(_footWorld.x, footGroundY + 0.018, _footWorld.z);
      shadowMesh.quaternion.copy(_shadowQuat);
      const fScale = 1.0 + Math.min(0.45, soleClearance * 0.9);
      shadowMesh.scale.set(fScale, 1, fScale);
      shadowMat.opacity = THREE.MathUtils.clamp(0.62 * (1 - soleClearance * 2.8), 0.06, 0.62);
    };
    updateFootShadow(this.bones.LeftFoot, this.leftFootShadowMesh, this.leftFootShadowMat);
    updateFootShadow(this.bones.RightFoot, this.rightFootShadowMesh, this.rightFootShadowMat);

    // 6. Kusazuri Hip Tasset Dynamic Splay (follows skeletal thigh lift so plates never clip hakama)
    const lThighFwd = Math.max(0, -this.bones.LeftThigh.rotation.x);
    const rThighFwd = Math.max(0, -this.bones.RightThigh.rotation.x);
    const lThighBack = Math.max(0, this.bones.LeftThigh.rotation.x);
    const rThighBack = Math.max(0, this.bones.RightThigh.rotation.x);

    this.tassetFrontL.rotation.x = THREE.MathUtils.damp(
      this.tassetFrontL.rotation.x,
      -0.08 - lThighFwd * 0.72,
      18,
      dt
    );
    this.tassetFrontR.rotation.x = THREE.MathUtils.damp(
      this.tassetFrontR.rotation.x,
      -0.08 - rThighFwd * 0.72,
      18,
      dt
    );
    this.tassetBackL.rotation.x = THREE.MathUtils.damp(
      this.tassetBackL.rotation.x,
      -0.08 - lThighBack * 0.65 - (this.smoothedSpeed / 8.5) * 0.22,
      16,
      dt
    );
    this.tassetBackR.rotation.x = THREE.MathUtils.damp(
      this.tassetBackR.rotation.x,
      -0.08 - rThighBack * 0.65 - (this.smoothedSpeed / 8.5) * 0.22,
      16,
      dt
    );
    const airFlare = input.isGrounded ? 0 : 0.22;
    this.tassetSideL.rotation.x = THREE.MathUtils.damp(
      this.tassetSideL.rotation.x,
      -0.09 - airFlare - Math.max(0, this.bones.LeftThigh.rotation.z) * 0.65,
      16,
      dt
    );
    this.tassetSideR.rotation.x = THREE.MathUtils.damp(
      this.tassetSideR.rotation.x,
      -0.09 - airFlare - Math.max(0, -this.bones.RightThigh.rotation.z) * 0.65,
      16,
      dt
    );

    // 7. Dynamic Multi-Panel Tattered Cloak & Scarf Inertia Physics
    const curChestYaw = this.bones.Hips.rotation.y + this.bones.Chest.rotation.y;
    const chestAngVel = (curChestYaw - this.prevChestYaw) / Math.max(dt, 0.001);
    this.prevChestYaw = curChestYaw;
    this.slashTorqueInertia = THREE.MathUtils.damp(
      this.slashTorqueInertia,
      THREE.MathUtils.clamp(chestAngVel * 0.14 + this.smoothedTurn * 0.1, -1.2, 1.2),
      8.5,
      dt
    );

    const speedTrail = THREE.MathUtils.clamp(this.smoothedSpeed / 7.5, 0, 1.15);
    const slashBoost = input.activeCombatMove ? 0.36 : 0;
    const windBase = 0.15 * input.windGust;
    const airLift = !input.isGrounded
      ? THREE.MathUtils.clamp(-input.verticalVelocity * 0.085, -0.22, 0.62)
      : 0;

    const animateClothChain = (
      joints: THREE.Group[],
      phaseOffset: number,
      baseLift: number,
      flutterAmp: number,
      lateralSign: number
    ) => {
      for (let i = 0; i < joints.length; i++) {
        const phase = elapsed * (2.8 + speedTrail * 3.8 + slashBoost * 4.0) - i * 0.85 + phaseOffset;
        const flutter = Math.sin(phase) * (flutterAmp + speedTrail * 0.13) * input.windGust;
        const targetX = (baseLift + speedTrail * 0.44 + windBase + airLift + slashBoost * 0.45) * (1 - i * 0.12);
        const targetZ =
          this.slashTorqueInertia * (0.14 + i * 0.08) +
          lateralSign * (0.04 + speedTrail * 0.08) +
          Math.cos(phase * 0.82) * 0.065 * input.windGust;
        joints[i].rotation.x = THREE.MathUtils.damp(joints[i].rotation.x, targetX + flutter, 10, dt);
        joints[i].rotation.z = THREE.MathUtils.damp(joints[i].rotation.z, targetZ, 9, dt);
      }
    };

    animateClothChain(this.cloakCenterJoints, 0.0, 0.14, 0.085, 0);
    animateClothChain(this.cloakLeftJoints, 0.65, 0.16, 0.095, 1);
    animateClothChain(this.cloakRightJoints, 1.3, 0.16, 0.095, -1);
    animateClothChain(this.scarfJoints, 2.1, 0.25, 0.15, 0.7);

    // 8. Update World-Space Sumi-e Ink Slash Ribbon, Ink Splashes & Crimson Bursts
    // getWorldPosition() updates only the RightHand ancestor chain (exact with bodyTilt.position.y).
    this.bladeBaseAnchor.getWorldPosition(_bladeBaseWorld);
    this.bladeTipAnchor.getWorldPosition(_bladeTipWorld);
    this.cachedBladeBaseWorld.copy(_bladeBaseWorld);
    this.cachedBladeTipWorld.copy(_bladeTipWorld);
    this.hasCachedBladePose = true;
    this.vfx.update(
      dt,
      input.trailActive && this.weaponDrawn,
      _bladeBaseWorld,
      _bladeTipWorld,
      cameraPos,
      input.trailWidthScale,
      input.crimsonMix,
      input.trailStyle,
      input.trailLifetime
    );

    // 9. Update Pooled Ground Dust Puffs
    let anyDustDirty = false;
    let activeDustCount = 0;
    for (let i = 0; i < this.dustPuffs.length; i++) {
      const p = this.dustPuffs[i];
      if (!p.active) continue;
      anyDustDirty = true;
      p.age += dt;
      if (p.age >= p.lifetime) {
        p.active = false;
        this.dustDummy.scale.setScalar(0.0001);
        this.dustDummy.updateMatrix();
        this.dustInst.setMatrixAt(i, this.dustDummy.matrix);
      } else {
        activeDustCount++;
        const t = p.age / p.lifetime;
        p.pos.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(Math.max(0, 1 - dt * 3.8));
        const sc = p.baseScale * (0.45 + t * 1.15) * (1 - t * 0.85);
        this.dustDummy.position.copy(p.pos);
        this.dustDummy.lookAt(cameraPos);
        this.dustDummy.scale.setScalar(Math.max(0.001, sc));
        this.dustDummy.updateMatrix();
        this.dustInst.setMatrixAt(i, this.dustDummy.matrix);
      }
    }
    this.dustInst.visible = activeDustCount > 0;
    if (anyDustDirty) {
      this.dustInst.instanceMatrix.needsUpdate = true;
    }

    return event;
  }

  public dispose(): void {
    this.mixer.stopAllAction();
    this.vfx.dispose();
    this.samuraiMats.dispose();
    this.contactShadowTex?.dispose();
    this.contactShadowMat.dispose();
    this.leftFootShadowMat.dispose();
    this.rightFootShadowMat.dispose();
    this.geometries.forEach((g) => g.dispose());
    this.extraMaterials.forEach((m) => m.dispose());
  }
}
