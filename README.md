# INKBOUND: The Forgotten Kingdom

A real-time 3D Japanese dark fantasy action prototype built with **Three.js**, **React**, and **TypeScript**. Set inside a ruined moonlit mountain shrine beneath a Blood-Red Moon, the project combines procedural architecture, atmospheric autumn foliage, skeletal sword combat, directional dodging, stylized sumi-e (Japanese ink-wash) slash VFX, environmental relic discovery, and procedural Web Audio — all generated in code with zero external 3D model, texture, or audio downloads at runtime.

> **Current Development Status:** Playable third-person combat & shrine exploration prototype (Environment, 21-bone procedural Samurai protagonist, 6 sword attacks + 3-hit combo, 4 directional dodges, Sumi-e VFX, 3 reactive Shadow-Oni courtyard combatants, lock-on, 6 discoverable shrine relics, procedural audio, and Free-Fly camera mode). Enemy offensive AI, player health/damage, advanced mobility/special abilities, Soul Override, and the Skeletal King boss encounter are **not yet implemented** (see [Development Roadmap](#development-roadmap)).

---

## Table of Contents

1. [Visual Theme & Technology Stack](#visual-theme--technology-stack)
2. [Screenshots](#screenshots)
3. [Project Structure](#project-structure)
4. [Implemented Features](#implemented-features)
5. [Technical Architecture](#technical-architecture)
6. [Controls](#controls)
7. [Installation, Development & Build](#installation-development--build)
8. [Development Roadmap](#development-roadmap)
9. [Known Limitations & Technical Debt](#known-limitations--technical-debt)

---

## Visual Theme & Technology Stack

### Art Direction & Atmosphere
- **Setting:** An abandoned Japanese mountain shrine courtyard (`ShrineWorld`) framed by curved *irimoya* tiled roofs, *Myōjin* crimson torii gates, cracked carved stone pillars, *tōrō* and *yukimi-dōrō* stone lanterns, and windswept autumn Japanese maples (*momiji*).
- **Lighting & Palette:** Deep indigo nocturnal sky, a custom GLSL Blood-Red Moon with procedural lunar maria and limb darkening, cool silver-rose moonlight shadows, and warm flickering amber lantern pools.
- **Combat Presentation:** Matte-black dry-brush sumi-e calligraphy slash ribbons with sparse vermilion-crimson impact accents, dissolving dark ink afterimages, ground ink scars, and brief synchronized hit-stop on blade contact.

### Core Technology Stack (Verified from `package.json`)

| Layer | Package / API | Version (`package.json`) | Usage in Project |
| :--- | :--- | :--- | :--- |
| **3D Engine** | `three` (+ `@types/three`) | `^0.187.0` | WebGLRenderer, scene graph, `AnimationMixer`, procedural geometry, `InstancedMesh`, custom GLSL shaders, `RoomEnvironment` PMREM |
| **UI Layer** | `react`, `react-dom` | `^19.0.1` | Viewport host (`App.tsx`) and diegetic HUD overlay (`InspectionHUD.tsx`) |
| **Icons** | `lucide-react` | `^0.546.0` | Minimal HUD & dock iconography |
| **Styling** | `tailwindcss`, `@tailwindcss/vite` | `^4.3.3` | Utility styling for HUD overlays (`src/index.css`) |
| **Language** | `typescript` | `^7.0.2` | Strict type checking (`tsc --noEmit`) |
| **Bundler / Dev Server** | `vite`, `@vitejs/plugin-react` | `^8.3.0` / `^6.1.1` | Fast ES module bundling & dev server on port `3000` |
| **Audio** | Browser Web Audio API | Native | 100% procedural BGM, mountain wind, shrine bells, footsteps & combat SFX (`ambienceAudio.ts`) |

*(Note: `package.json` also includes template packages `@google/genai`, `express`, `dotenv`, and `motion` that are not imported or executed anywhere in `src/` — see [Known Limitations & Technical Debt](#known-limitations--technical-debt).)*

---

## Screenshots

> *Live WebGL browser screenshots have not been captured in this documentation pass because no interactive browser rendering session was available in the audit environment. Add verified runtime captures here once captured from a live browser session.*

| View | Capture Status |
| :--- | :--- |
| **Title Vista & Blood-Red Moon** | *[Placeholder — capture Title Screen (`mode === 'title'`)]* |
| **Playable Samurai & Courtyard Exploration** | *[Placeholder — capture Third-Person Player Mode (`mode === 'player'`)]* |
| **Sword Combat & Sumi-e Brush Trails** | *[Placeholder — capture 3-Hit Combo / Double Slash / Heavy Finisher]* |
| **Directional Dodge & Lock-On Reticle** | *[Placeholder — capture Lock-On (`Tab`) + Roll/Sidestep (`F`)]* |
| **Shrine Relic Inspection & Chronicle** | *[Placeholder — capture Relic Inspect (`E`) and Shrine Chronicle (`J`)]* |
| **Performance Stats Overlay (`P`)** | *[Placeholder — capture live FPS, draw calls, triangles & pixel ratio]* |

*(Note: Reference visual media from earlier development iterations exists in `public/assets/aistudio/`, but those files are reference assets rather than automated runtime screenshots of the current build.)*

---

## Project Structure

### Directory Tree

```text
.
├── .env.example                    # Environment variable template (GEMINI_API_KEY, APP_URL)
├── .gitignore                      # Git ignore rules
├── README.md                       # Project documentation (this file)
├── bun.lock                        # Lockfile
├── index.html                      # HTML entry point, fonts (Cinzel, Plus Jakarta Sans), root mount
├── metadata.json                   # AI Studio applet metadata
├── package.json                    # Scripts and dependency manifest
├── tsconfig.json                   # TypeScript compiler configuration (ES2022, bundler resolution)
├── vite.config.ts                  # Vite + React + Tailwind v4 config & asset copy plugin
├── public/
│   └── assets/
│       └── aistudio/               # Reference video & reference PNG images (not loaded by Three.js)
│           ├── Samurai_warrior_fighting_in_game_56f456a7_b6266051.mp4
│           ├── Screenshot_2026-12-11_at_12.12.58_PM_03b3026a.png
│           └── Screenshot_2026-12-11_at_12.13.11_PM_491c5081.png
└── src/
    ├── main.tsx                    # React 19 root bootstrap
    ├── index.css                   # Tailwind CSS v4 import & typography/animation utilities
    ├── App.tsx                     # Root React shell: mounts ShrineWorld + ShrineAmbienceAudio + shortcuts
    ├── components/
    │   └── InspectionHUD.tsx       # Title screen, Player/Free-Fly HUD, Chronicle drawer, Stats overlay
    └── world/
        ├── ShrineWorld.ts          # Top-level Three.js orchestrator, renderer, game loop & mode coordinator
        ├── types.ts                # Shared interfaces (CollisionVolume, PointOfInterest, CombatMoveId, etc.)
        ├── textures.ts             # 22 procedural HTML5 Canvas textures (stone, wood, moon, bark, leaves, ofuda)
        ├── materials.ts            # Shared PBR MaterialLibrary + GPU vertex-shader wind sway hook
        ├── terrain.ts              # Heightfields (groundHeightAt, walkableSurfaceHeightAt), plaza, stairs & arena bounds
        ├── architecture.ts         # Batched pavilions, torii gate, perimeter walls, pillars, lanterns, statues & rocks
        ├── vegetation.ts           # 10 procedural Japanese maples (4 archetypes), bushes, grass, fallen leaves & forest
        ├── storytelling.ts         # 6 discoverable POIs/relics, animated bell, shimenawa/shide, moss, wisps & yukimi lanterns
        ├── atmosphere.ts           # GLSL sky dome, Blood-Red Moon disc + corona, mountain ridges, mist, motes, leaves & embers
        ├── lighting.ts             # RoomEnvironment PMREM, hemisphere light, hero-following shadow moon light & 5 lantern lights
        ├── samuraiAssets.ts        # Samurai procedural Canvas textures, PBR materials & custom armor/katana geometries
        ├── samuraiAnimations.ts    # 21-bone constants, COMBAT_MOVE_SPECS & 27 procedural THREE.AnimationClip builders
        ├── playerCharacter.ts      # SamuraiCharacter rig, AnimationMixer blend tree, grounding, shadows, cloth & CombatVfxSystem host
        ├── playerController.ts     # Locomotion physics, collision solver, combat state machine, hit detection & input buffering
        ├── combatVfx.ts            # Sumi-e dry-brush slash ribbons, echo trails, ink droplets/flecks, shards, scars & afterimages
        ├── combatEnemies.ts        # ShrineCombatEnemies: 3 Shadow-Oni targets, swept-blade hit tests, flinch/stagger & respawn
        ├── lockOnSystem.ts         # Lock-on target registry, camera-cone scoring & 3D diamond reticle
        ├── thirdPersonCamera.ts    # Third-person orbit camera, click-vs-drag attack input, obstacle avoidance & hit kick
        ├── cameraController.ts     # Title vista sway & Free-Fly inspection camera + 5 named presets
        └── ambienceAudio.ts        # Procedural Web Audio synthesizer (In-sen BGM, wind, bells, footsteps & combat SFX)
```

### Module Breakdown & Interactions

| File | Lines | System | Key Exports | Interactions |
| :--- | :---: | :--- | :--- | :--- |
| `src/main.tsx` | 5 | Entry Point | — | Mounts `<App />` into `#root`. |
| `src/index.css` | 19 | Styling | — | Imports `@import "tailwindcss";` and sets `.font-display` (`Cinzel`), `.font-sans` (`Plus Jakarta Sans`), and toast keyframes. |
| `src/App.tsx` | 301 | App Shell | `default App` | Instantiates `ShrineWorld` and `ShrineAmbienceAudio` once in `useEffect`, bridges callbacks into React state, binds global hotkeys (`Enter`/`Space`, `V`, `E`, `1–5`, `J`, `P`, `H`, `Esc`), and renders `InspectionHUD`. |
| `src/components/InspectionHUD.tsx` | 658 | UI / HUD | `InspectionHUD` | Renders title screen, Playable Mode & Free-Fly Mode docks, contextual relic interact/inspect cards, Shrine Chronicle drawer, lock-on/stance badges, performance stats card, audio controls, and WebGL context-loss fallback. |
| `src/world/ShrineWorld.ts` | 853 | World Orchestrator | `ShrineWorld` | Initializes `THREE.WebGLRenderer` (DPR cap `1.5`, GPU probe, SwiftShader fallback), builds all world modules, registers enemy & practice lock-on targets, runs the `requestAnimationFrame` update loop, handles POI proximity/inspection, and manages full GPU disposal. |
| `src/world/types.ts` | 162 | Shared Contracts | `CollisionVolume`, `ArenaBounds`, `PointOfInterest`, `DiscoveryState`, `InteractionState`, `CombatMoveId`, `DirectAttackKind`, `CombatStateSnapshot`, `LockOnTarget`, `WorldSnapshot`, `createSeededRandom` | Consumed across all world modules and React HUD props. |
| `src/world/textures.ts` | 1,278 | Procedural Textures | `createProceduralTextures`, `ProceduralTextureSet` | Generates 22 deterministic `THREE.CanvasTexture` assets (`128px–512px`) for stonework, plaster, kawara tiles, timber, maple leaves, Blood-Red Moon, mist, rope, ofuda, moss, and verdigris bronze. |
| `src/world/materials.ts` | 378 | Materials & Wind | `createMaterialLibrary`, `MaterialLibrary` | Builds 28 shared PBR `MeshStandardMaterial`s and attaches `onBeforeCompile` GPU vertex-shader wind sway (`windTimeUniform`, `windGustUniform`) to canopy, shrubs, grass, and talismans. |
| `src/world/terrain.ts` | 597 | Terrain & Grounding | `ARENA_BOUNDS`, `groundHeightAt`, `walkableSurfaceHeightAt`, `createTerrainModule` | Defines continuous terrain height (`groundHeightAt`) and exact stepped visual walkable height (`walkableSurfaceHeightAt`), circular boss plaza (`radius 11.4m`), avenues, 5-step North Terrace stairs, altar plinth, and instanced flagstones/curbs/pebbles. |
| `src/world/architecture.ts` | 1,054 | Architecture | `createArchitectureModule`, `ArchitectureModuleResult` | Builds East Haiden Hall, SE Bell Pavilion, West Ruined Shrine, South Myōjin Torii, 8 perimeter walls, 5 cracked pillars, 8 stone lanterns, 5 Jizo statues, 3 steles, 92 instanced rocks, and 28 masonry blocks. Batches 220+ static sub-meshes by material via `mergeGeometries` and populates `CollisionVolume[]`. |
| `src/world/vegetation.ts` | 954 | Foliage | `createVegetationModule` | Generates 10 procedural Japanese maple trees across 4 archetypes (`sweeping`, `forked`, `windswept`, `sentinel`) with merged trunks, instanced crown pads & wisps, 58 bushes, 340 grass tufts, 440 fallen leaves, and 96 distant cedar silhouettes. |
| `src/world/storytelling.ts` | 1,189 | Environmental Storytelling | `createStorytellingModule`, `StorytellingModuleResult` | Builds North Sanctuary Torii, draped shimenawa ropes, GPU-swaying shide/ofuda talismans, animated hanging temple bell (`bonshō`) & striker, 6 discoverable POIs with orbiting spirit wisps, 2 *yukimi-dōrō* lanterns, cushion moss patches, and leaf drifts. |
| `src/world/atmosphere.ts` | 698 | Sky & Particles | `createAtmosphereModule`, `AtmosphereModuleResult` | Creates `FogExp2`, custom GLSL sky dome, Blood-Red Moon disc shader + additive corona sprite, 3 concentric Gaussian-smoothed mountain ridge rings, 20 instanced mist billboards, 96 moonlight motes, 36 falling maple leaves, and 28 rising lantern/altar embers. |
| `src/world/lighting.ts` | 155 | Lighting & Shadows | `createLightingModule`, `LightingModuleResult` | Sets up `RoomEnvironment` PMREM IBL (`0.24`), cool `HemisphereLight`, 1 shadow-casting moonlight `DirectionalLight` (texel-snapped `36m×36m` frustum tracking hero), fill light, and up to 5 flickering warm amber lantern `PointLight`s. |
| `src/world/samuraiAssets.ts` | 660 | Hero Assets | `createSamuraiMaterials`, `createSculptedCuirassGeometry`, `createKabutoDomeGeometry`, `createKuwagataHornGeometry`, `createCurvedLamellarPlateGeometry`, `createPleatedHakamaThighGeometry`, `createCurvedKatanaBladeGeometry`, `createCurvedSayaGeometry` | Procedural PBR textures (laced armor, fabric, hamon katana steel, tsuka-ito wrap) and custom sculpted samurai armor/weapon geometries. |
| `src/world/samuraiAnimations.ts` | 3,069 | Rig & Animation Data | `SAMURAI_BONE_NAMES`, `SamuraiClipName`, `COMBAT_MOVE_SPECS`, `createSamuraiAnimationClips` | Defines the 21-bone hierarchy names, timing/damage/VFX/cancel metadata for all 16 combat/dodge moves, and 27 procedural `THREE.AnimationClip` keyframe builders (`11` locomotion + `16` combat/dodge). |
| `src/world/playerCharacter.ts` | 1,668 | Hero Rig & Animator | `SamuraiCharacter` | Builds the 21-bone samurai hierarchy, manages the `THREE.AnimationMixer` locomotion blend tree & one-shot combat/dodge layers, enforces 4-sole-anchor foot grounding, updates torso & per-foot contact shadows, simulates secondary cloak/scarf/kusazuri motion, spawns foot dust, and hosts `CombatVfxSystem`. |
| `src/world/playerController.ts` | 1,526 | Player & Combat Controller | `PlayerMovementController`, `resolvePlayerCollisions` | Handles camera-relative WASD locomotion, sprint/walk/strafe transitions, coyote time & jump buffer, 3-pass analytic OBB/cylinder collision solver, combat stance draw/sheathe, 3-hit combo & 6 attacks, 4 directional dodges, input buffering, aim assist, blade-sweep hit tests, and hit-stop time scaling. |
| `src/world/combatVfx.ts` | 1,861 | Sumi-e Combat VFX | `CombatVfxSystem`, `InkTrailStyle` | Renders primary sumi-e calligraphy slash ribbon + secondary dry-brush echo ribbon with `strokeId`-separated dynamic index buffers and a seamless `128×128` RGBA `DataTexture`, plus pooled `InstancedMesh` ink droplets, dispersing flecks, crimson contact shards, ground ink scars, and dissolving samurai afterimages. |
| `src/world/combatEnemies.ts` | 941 | Courtyard Enemies | `ShrineCombatEnemies`, `BladeStrikeDescriptor` | Manages 3 articulated Shadow-Oni combatants with swept-blade vs. vertical-capsule hit detection, soft player body separation, directional flinch/stagger/knockback, emissive hit flash, 42 pooled steel contact sparks, billboard HP bars, defeat collapse, and automatic courtyard respawn. |
| `src/world/lockOnSystem.ts` | 207 | Target Lock-On | `LockOnSystem` | Tracks registered targets (3 Shadow-Oni enemies + 4 courtyard practice anchors), scores candidates by camera-cone alignment & enemy priority, validates range (`26.5m` acquire / `30.5m` break), and animates a diegetic 3D crimson-gold diamond reticle. |
| `src/world/thirdPersonCamera.ts` | 514 | Player Camera | `ThirdPersonCameraController` | Smooth third-person orbit camera with click-vs-drag discrimination (`<6.5px` & `<280ms` dispatches LMB/RMB attacks), scroll zoom (`2.65m–9.4m`), analytic obstacle pull-in, lock-on framing assist, heavy contact punch-zoom/kick, and curated relic inspection blending. |
| `src/world/cameraController.ts` | 406 | Free-Fly & Title Camera | `FreeFlyCameraController`, `CAMERA_PRESETS`, `CameraMode` | Powers gentle breathing Title Vista camera and Free-Fly 6-DOF inspection camera with 5 named presets (`Main Vista`, `Central Arena`, `East Shrine`, `Ruined Wing`, `Aerial Map`). |
| `src/world/ambienceAudio.ts` | 669 | Procedural Audio | `ShrineAmbienceAudio`, `CombatAudioKind` | Synthesizes 68 BPM Japanese In-sen scale BGM (koto arpeggio, shakuhachi flute, taiko pulse, D2+A2 drone), filtered mountain wind, random distant bronze shrine bells, relic discovery chime, footstep/jump/land SFX, and layered combat weapon/impact SFX. |

---

## Implemented Features

### 1. Environment & Rendering
- **Procedural Shrine Courtyard:** Central circular stone arena (`ARENA_BOUNDS`: center `(0, 0, -2)`, radius `11.4m`), paved avenues, 5-step northern sanctuary staircase, elevated North Terrace altar plinth, East Haiden Pavilion (two-tier *irimoya* roof + glowing shoji lattice), South-East Bell Pavilion, West Ruined Shrine Pavilion, South & North crimson torii gates, 8 perimeter courtyard walls (intact and ruined breaches), 5 cracked stone pillars, 10 stone lanterns (`8` *tōrō* + `2` *yukimi-dōrō*), 5 Jizo statues, 3 memorial steles, and scattered mossy rocks/masonry.
- **Procedural Foliage & Wind:** 10 gnarled Japanese maples across 4 distinct structural archetypes (`sweeping`, `forked`, `windswept`, `sentinel`) with volumetric ruffled crown pads and outer wisps, 58 shrubs, 340 arching grass tufts, 440+ fallen autumn leaves, and 96 distant cedar silhouettes. Canopy, shrubs, grass, and hanging *shide* talismans sway via GPU vertex-shader injection (`attachGPUWindSway`) with zero per-frame CPU matrix uploads.
- **Atmosphere & Lighting:** Custom GLSL sky dome, procedural Blood-Red Moon disc (`512×512` domain-warped lunar maria/craters + limb darkening + passing cloud wisps + corona), 3 smooth mountain ridge rings, `FogExp2` (`#131b28`), 20 instanced mist billboards, 96 moonlight motes, 36 falling maple leaves, 28 rising embers, `RoomEnvironment` PMREM IBL (`0.24`), 1 shadow-casting directional moonlight (`1024×1024` `PCFSoftShadowMap` with texel-snapped `36m×36m` hero-following frustum), and 5 flickering amber lantern point lights.
- **Renderer Safeguards:** `ACESFilmicToneMapping` (`1.06` exposure), `SRGBColorSpace`, DPR cap (`1.5`), GPU detection (`probeWebGLRenderer` disables shadows and lowers DPR to `1` on software renderers such as SwiftShader), and `webglcontextlost` / `webglcontextrestored` handling. No post-processing composer is used.

### 2. Player Character & Movement
- **21-Bone Procedural Rig (`SamuraiCharacter`):** Hierarchical skeleton (`Hips`, `Spine`, `Chest`, `Neck`, `Head`, `Left/RightShoulder`, `Arm`, `Forearm`, `Hand`, `WeaponSocket`, `Left/RightThigh`, `Shin`, `Foot`, `ScabbardBone`) wearing sculpted *dō* cuirass, ribbed *suji-bachi kabuto* with beveled crescent *kuwagata* horns, lamellar *sode* pauldrons & *kusazuri* hip tassets, pleated *hakama*, tattered layered cloak/scarf, and a curved single-edged katana + lacquered *saya*.
- **27 Procedural Animation Clips:** Driven through `THREE.AnimationMixer` (`11` locomotion/exploration blend-tree clips: `idle_explore`, `combat_idle`, `walk`, `run`, `sprint`, `strafe_left`, `strafe_right`, `walk_back`, `jump_rise`, `jump_fall`, `inspect`; plus `16` one-shot combat/dodge clips).
- **Grounded Movement Physics (`PlayerMovementController`):**
  - Speeds: Walk `1.85 m/s`, Combat Strafe `2.85 m/s`, Run `3.95 m/s`, Sprint `5.85 m/s`.
  - Acceleration/deceleration damping, capped angular turn rates (`10.5 rad/s` ground, `8.6 rad/s` sprint, `6.5 rad/s` air), pivot-brake deceleration on sharp direction reversals, and phase-locked stride playback synchronized to horizontal speed.
  - Jumping (`8.1 m/s`, gravity `-23.5 m/s²`), `0.12s` coyote time, and `0.14s` jump input buffer.
  - **Foot Grounding & Contact Shadows:** Tracks 4 sole anchors (`Left/Right` heel & toe) against `walkableSurfaceHeightAt(x, z)` to prevent feet from sinking into uneven ground or stairs, paired with terrain-conforming torso and per-foot contact shadow decals plus footstep dust puffs.
  - **Secondary Motion:** Dynamic spring/inertia animation on *kusazuri* hip tassets and multi-segment cloak & scarf tails responding to velocity, turn rate, jumps, and wind gusts.
  - **Collision Detection:** 3-pass analytic circle-vs-OBB and circle-vs-cylinder solver (`resolvePlayerCollisions`) across all architectural/prop/tree `CollisionVolume`s within a `52m` world walk radius.

### 3. Sword Combat System
- **Combat Stance Toggle (`R`):** Smoothly draws or sheathes the katana with physical transfer between the hip *saya* and `WeaponSocket` (`weaponSwapAt`). Attacking from exploration stance automatically draws into combat stance.
- **6 Playable Sword Attacks & 3-Hit Combo Chain:**

| Attack | Input(s) | Duration | Damage | Hit Window(s) | Classification & Notable Feedback |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Horizontal Slash (`horizontal` / `combo_1`)** | `LMB`, `K`, or `X` | `0.54s` | `24` | `[0.22, 0.52]` | Light opener; chains into `combo_2` (`[0.50, 0.94]`); `0.028s` hit-stop |
| **Diagonal Slash (`diagonal` / `combo_2`)** | 2nd `LMB`/`K`, or `T` | `0.58s` | `28` | `[0.22, 0.54]` | Light follow-up; chains into `combo_3` (`[0.52, 0.95]`); `0.032s` hit-stop |
| **Vertical Downward Slash (`vertical`)** | `RMB` or `L` | `0.80s` | `38` | `[0.30, 0.54]` | Heavy overhead cleave; dual-layer sumi-e trail, ground brush scar, `0.064s` hit-stop, camera kick |
| **Double Slash (`double_slash`)** | `U` | `0.88s` | `20 × 2` | `[0.18, 0.33]`, `[0.46, 0.66]` | Twin-stroke attack with 2 separated trail windows (`[0.15, 0.34]` & `[0.45, 0.70]`) and 2 audio cues; chains into `heavy_finisher` |
| **Heavy Finisher (`heavy_finisher` / `combo_3`)** | 3rd `LMB`/`K`, `RMB`/`L` after `combo_2`, or `O` | `0.98s` | `52` | `[0.36, 0.58]` | Heavy finisher; widest crimson-accented dry-brush arc, ground scar, `7.8 m/s` knockback, `0.084s` hit-stop, strongest camera kick |
| **Dash Attack (`dash_attack`)** | `Q`, or `LMB`/`K` while sprinting (`>3.6 m/s`) or within `0.34s` post-dodge | `0.74s` | `34` | `[0.22, 0.54]` | High-velocity `10.6 m/s` forward lunge with 3 ink afterimages (`0.10`, `0.24`, `0.38`), dash ink streak, `0.054s` hit-stop; chains into `combo_2` |

- **Combat Responsiveness & Hit Detection:**
  - `0.32s` attack input buffer (`ATTACK_BUFFER_LIFETIME`) and `0.28s` dodge input buffer (`DODGE_BUFFER_LIFETIME`).
  - Per-move `dodgeCancelAt` and `moveCancelAt` thresholds prevent accidental mid-swing interruptions while keeping recovery cancels crisp.
  - Soft enemy aim-assist rotates the samurai toward nearby front-cone targets at swing start.
  - **Swept-Blade 3D Hit Detection:** Samples katana base, midpoint, and tip across consecutive frames (`testBladeSweep`) against vertical enemy hit capsules so fast arcs never tunnel past targets.
  - **Synchronized Hit-Stop:** On enemy contact, `playerController.getCombatTimeScale()` drops to `0.12` for the move's `hitstopOnContact` duration, slowing both player animations/motion and enemy update reactions in lockstep.

### 4. Mobility & Directional Dodge System
- **4 Directional Dodges (`F`):**
  - **Locked-on:** Directional input selects `dodge_forward` (`0.58s` 360° tucked forward roll), `dodge_back` (quick backstep), `dodge_left`, or `dodge_right` sidesteps.
  - **Free Movement:** Any movement key triggers `dodge_forward` (360° roll aligned to input direction); neutral input triggers `dodge_back`.
- **Feedback & Follow-Up:** Spawns dissolving dark-ink samurai afterimages during rolls/evades and opens a `0.34s` post-dodge window where pressing Light Attack (`LMB`/`K`) launches `dash_attack`.

### 5. Sumi-e Combat VFX (`CombatVfxSystem`)
- **Stroke-Separated Brush Ribbons:** Primary matte-black calligraphy ribbon (`normal`, `heavy`, and `dash` styles) plus a secondary offset dry-brush split-bristle echo ribbon on `heavy` and `dash` strikes. Every trail segment carries a `strokeId`, and the dynamic index buffer omits quads whenever `strokeId` changes — guaranteeing clean separation between strokes (such as the two slashes of `double_slash`) with zero cross-stroke artifacts.
- **Procedural Dry-Brush Texture:** Pre-baked seamless `128×128` RGBA `DataTexture` (horizontal bristle fibers, organic paper-tooth grain, ink density noise, and splattered edge profile) sampled twice in custom GLSL shaders for dry-brush feathering and tapered ink bleed.
- **Pooled Instanced Effects (Zero Per-Frame Allocation):**
  - `6` dissolving 10-part samurai silhouette afterimages (`ShaderMaterial`).
  - `56` matte-black ink splash droplets (velocity-stretched teardrops emitted along blade motion & enemy contact).
  - `56` dispersing ambient ink flecks.
  - `32` painterly `NormalBlending` crimson contact shards (spawned only on confirmed enemy blade contact).
  - `8` slash-aligned ground ink brush scars stamped beneath heavy cleaves (`vertical`, `heavy_finisher`).

### 6. Enemies & Combat Feedback (`ShrineCombatEnemies`)
- **3 Courtyard Shadow-Oni Combatants:**
  - *Cursed Shrine Stalker* (`(0, y, 3.4)`, `120 HP`)
  - *Hollow Blade Acolyte* (`(-4.2, y, -1.8)`, `100 HP`)
  - *Ashen Courtyard Oni* (`(4.4, y, -2.2)`, `140 HP`)
- **Implemented Behaviors:** Idle breathing, slow orientation toward the player within `16m`, soft player body separation, world-space billboard HP bars (shown when damaged), directional torso/head/limb flinch & heavy stagger animations projected into enemy local space, physics knockback resolved against courtyard colliders, emissive hit-flash, `42` pooled metallic steel-clash sparks, defeat collapse, and automatic respawn after `4.6s`.
- *(Note: Enemies are currently reactive combat targets — they do not chase, patrol, or perform attacks against the player.)*

### 7. Camera, Lock-On & Exploration Systems
- **Third-Person Camera (`ThirdPersonCameraController`):** Pointer-drag orbit (short clicks `<6.5px` and `<280ms` on LMB/RMB dispatch sword attacks instead of orbiting), scroll zoom (`2.65m–9.4m`), analytic obstacle pull-in against world colliders, lock-on framing assist, damped combat kick + heavy punch-zoom, and curated framing during relic inspection.
- **Free-Fly Camera (`FreeFlyCameraController`):** Seamless mode toggle (`V`) with 6-DOF flight and 5 presets (`1–5`: *Main Vista*, *Central Arena*, *East Shrine*, *Ruined Wing*, *Aerial Map*).
- **Lock-On System (`LockOnSystem`):** `Tab` or Middle-Click acquires/cycles targets across the 3 Shadow-Oni enemies (prioritized) and 4 shrine practice anchors (`26.5m` max lock range, `30.5m` break range), rendered via an animated 3D diamond reticle.
- **Environmental Storytelling & HUD (`storytelling.ts`, `InspectionHUD.tsx`):**
  - **6 Discoverable Shrine Relics (POIs):** *Altar of the Inkbound Moon*, *Sunken Blade of the Watch*, *Belfry of the Silent Watch*, *Purification Basin & Prayer Rack*, *Shrine of the Weeping Jizo*, and *The Sealed Boundary Stele*.
  - Walk within `4.35m` in Player mode and press `E` to inspect with curated camera framing and lore card, or fly near them in Free-Fly mode to auto-discover.
  - **Shrine Chronicle (`J`):** Drawer listing discovered/undiscovered relics with one-click travel/focus.
  - **Performance Overlay (`P`):** Live readout of FPS, frame time (`ms`), draw calls, triangles, geometries/textures count, DPR, and detected WebGL renderer string.

### 8. Procedural Web Audio (`ShrineAmbienceAudio`)
- Zero audio files — synthesized in real time via Web Audio API upon first user gesture:
  - **BGM:** 68 BPM Japanese In-sen pentatonic loop combining plucked koto arpeggios, breathy shakuhachi melodies, resonant taiko pulse, and a D2+A2 bowed drone.
  - **Ambience:** Gusting bandpass-filtered mountain wind and randomized distant bronze shrine bell tolls.
  - **Gameplay SFX:** Footsteps/jumps/landings, relic discovery chime, and combat audio (`draw`, `sheathe`, `slash_light`, `slash_heavy`, `thrust`, `dodge`, `hit_light`, `hit_heavy`).

### 9. Performance & Optimization Notes
- **Implemented GPU Optimizations:** Static geometry batching (`mergeGeometries`) across terrain, architecture, maple trunks, and storytelling props; `THREE.InstancedMesh` for flagstones, curbs, pebbles, rocks, masonry, foliage pads/wisps, grass, bushes, leaves, mist, sparks, and all combat VFX pools; GPU vertex-shader wind; single shadow-casting light with tight hero-following `36m×36m` frustum; pre-allocated scratch vectors/quaternions in update loops; DPR capped at `1.5`.
- **Measured vs. Unmeasured Metrics:**
  - *Headless CPU Simulation (verified via Node/`tsx` across 600 active combat frames):* ~`0.218 ms/frame` simulation time; full scene contains `221` standard meshes + `22` instanced meshes (`243` mesh objects prior to frustum culling) and `147,262` total triangles.
  - *Live Browser WebGL GPU FPS / Culled Draw Calls:* **Not yet measured** in this audit environment (use the in-app `P` Performance Stats overlay in a desktop browser to record actual GPU FPS and post-culling draw calls).

---

## Technical Architecture

### Startup & Initialization Sequence
1. `index.html` loads Google Fonts (`Cinzel`, `Plus Jakarta Sans`) and executes `/src/main.tsx`.
2. `src/main.tsx` mounts `<App />` (`src/App.tsx`).
3. Inside a single-run `useEffect`, `App.tsx` creates `new ShrineWorld(mount, callbacks)` and `new ShrineAmbienceAudio()`.
4. `ShrineWorld` creates the `WebGLRenderer`, runs `probeWebGLRenderer()`, initializes `PerspectiveCamera`, `FogExp2`, `createProceduralTextures()`, and `createMaterialLibrary()`, then builds and mounts the 6 environment modules (`terrain`, `architecture`, `vegetation`, `storytelling`, `atmosphere`, `lighting`) while populating the shared `CollisionVolume[]` array.
5. `ShrineWorld` then instantiates `SamuraiCharacter` (21-bone rig + 27 clips + `CombatVfxSystem`), `ShrineCombatEnemies` (3 Shadow-Oni units), `LockOnSystem` (enemies + 4 practice anchors), `PlayerMovementController`, `ThirdPersonCameraController`, and `FreeFlyCameraController`, pre-compiles shaders on hardware GPUs, and starts the `requestAnimationFrame` loop in `'title'` mode.

### System Architecture Diagram

```mermaid
flowchart TD
    Main["src/main.tsx"] --> App["src/App.tsx<br/>(Global Shortcuts & State Bridge)"]
    App --> HUD["src/components/InspectionHUD.tsx<br/>(Title, Docks, Chronicle, Stats)"]
    App --> Audio["src/world/ambienceAudio.ts<br/>(Procedural Web Audio)"]
    App --> World["src/world/ShrineWorld.ts<br/>(WebGLRenderer, Scene & RAF Loop)"]

    subgraph Environment["Procedural Environment Modules"]
        Tex["textures.ts (22 CanvasTextures)"] --> Mat["materials.ts (28 PBR + GPU Wind)"]
        Mat --> Terrain["terrain.ts (Heightfields & Plaza)"]
        Mat --> Arch["architecture.ts (Batched Shrine & Colliders)"]
        Mat --> Veg["vegetation.ts (Maples, Grass, Forest)"]
        Mat --> Story["storytelling.ts (6 POIs, Bell, Shide)"]
        Tex --> Atmo["atmosphere.ts (Sky, Blood Moon, Particles)"]
        World --> Light["lighting.ts (PMREM, Moon Shadow, Lanterns)"]
    end

    World --> Environment
    World --> PlayerCtrl["playerController.ts<br/>(Locomotion, Combat State, Collisions)"]
    World --> Enemies["combatEnemies.ts<br/>(3 Shadow-Oni, Hit Capsules, Sparks)"]
    World --> LockOn["lockOnSystem.ts<br/>(Target Registry & 3D Reticle)"]
    World --> TPCam["thirdPersonCamera.ts<br/>(Orbit, Click Attacks, Obstacle Pull-In)"]
    World --> FFCam["cameraController.ts<br/>(Title Sway & Free-Fly Presets)"]

    PlayerCtrl --> Char["playerCharacter.ts<br/>(21-Bone Rig, AnimationMixer, Grounding)"]
    Char --> Anim["samuraiAnimations.ts<br/>(27 Clips & COMBAT_MOVE_SPECS)"]
    Char --> Assets["samuraiAssets.ts<br/>(Armor/Katana Geometry & Materials)"]
    Char --> VFX["combatVfx.ts<br/>(Sumi-e Ribbons, Pools & Afterimages)"]
    PlayerCtrl <--> Enemies
    PlayerCtrl -. "Footsteps & Combat SFX" .-> Audio
    PlayerCtrl -. "Camera Impulse / Kick" .-> TPCam
    TPCam -. "LMB / RMB / MMB" .-> World
```

### Per-Frame Update Loop (`ShrineWorld.animate`)

```mermaid
sequenceDiagram
    participant RAF as requestAnimationFrame
    participant SW as ShrineWorld
    participant PC as PlayerMovementController
    participant SC as SamuraiCharacter & CombatVfx
    participant EN as ShrineCombatEnemies
    participant CAM as ThirdPerson / FreeFly Camera
    participant ENV as Environment & Lighting
    participant GL as WebGLRenderer

    RAF->>SW: dt (clamped ≤ 0.05s)
    SW->>SW: Advance windTimeUniform & windGustUniform
    alt mode === 'player'
        SW->>PC: update(dt, elapsed, camYaw, lockedTarget)
        PC->>PC: Step locomotion / jump / combat & dodge timers
        PC->>PC: Resolve colliders + enemy overlap + ground height
        PC->>SC: update(combatDt, elapsed, pose/move/VFX inputs)
        SC->>SC: Update AnimationMixer, 4-sole grounding, shadows, cloth & sumi-e VFX
        PC->>EN: testBladeSweep() during active hitWindows
        EN-->>PC: Hit count + contact point (triggers hitstop & camera kick)
        SW->>EN: update(dt * combatTimeScale, elapsed, playerPos, camPos)
        SW->>CAM: ThirdPersonCamera.update(dt, playerPos, playerYaw, lockedTarget)
        SW->>SW: LockOnSystem.update() + relic proximity check
    else mode === 'title' or 'freefly'
        SW->>SC: update(dt, elapsed, idle state)
        SW->>EN: update(dt, elapsed, playerPos, camPos)
        SW->>CAM: FreeFlyCamera.update(dt, elapsed)
    end
    SW->>ENV: Update storytelling (bell/wisps), atmosphere, lighting (hero-tracked shadow frustum)
    SW->>GL: renderer.render(scene, camera)
    SW->>SW: Emit 0.5s Performance Stats snapshot (when P overlay active)
```

---

## Controls

All bindings below are verified directly from `src/App.tsx`, `src/world/playerController.ts`, `src/world/thirdPersonCamera.ts`, and `src/world/cameraController.ts`.

### Title Screen (`mode === 'title'`)

| Input | Action |
| :--- | :--- |
| `Enter` / `Space` | Enter Playable Samurai mode (also starts procedural audio) |
| **HUD Buttons** | Enter Playable Mode or Enter Free-Fly Inspection Mode |

### Playable Character Mode (`mode === 'player'`)

#### Movement & Grounding
| Input | Action |
| :--- | :--- |
| `W` `A` `S` `D` or `Arrow Keys` | Camera-relative movement (or directional strafe while locked on) |
| `Shift` (Hold) | Sprint (`5.85 m/s`) |
| `Alt` (Hold) | Hold to Walk (`1.85 m/s`) |
| `C` or `CapsLock` | Toggle Walk / Run speed |
| `Space` | Jump (with coyote time & jump buffering) |

#### Sword Combat
| Input | Action |
| :--- | :--- |
| `R` | Draw / Sheathe Katana (toggle Combat Stance) |
| `Left Click` (short click) or `K` | Light Attack / 3-Hit Combo (`combo_1` → `combo_2` → `combo_3`), or **Dash Attack** while sprinting / post-dodge |
| `Right Click` (short click) or `L` | Vertical Downward Slash (`vertical`), or chains into **Heavy Finisher** after `combo_2` |
| `X` | Direct Horizontal Slash (`horizontal`) |
| `T` | Direct Diagonal Slash (`diagonal`) |
| `U` | Direct Double Slash (`double_slash`) |
| `O` | Direct Heavy Finisher (`heavy_finisher`) |
| `Q` | Direct Dash Attack (`dash_attack`) |

#### Mobility, Lock-On, Camera & Exploration
| Input | Action |
| :--- | :--- |
| `F` | Directional Dodge (Forward 360° roll with movement input; backstep / directional sidesteps when locked on or neutral) |
| `Tab` or `Middle Click` | Acquire / Cycle Lock-On target |
| `Left Click + Drag` or `Right Click + Drag` | Orbit third-person camera |
| `Mouse Wheel` | Zoom camera in / out (`2.65m – 9.4m`) |
| `E` | Inspect nearby shrine relic / exit active relic inspection |
| `1` – `5` | Jump to Camera Preset `1–5` (switches to Free-Fly mode) |

### Free-Fly Inspection Mode (`mode === 'freefly'`)

| Input | Action |
| :--- | :--- |
| `W` `A` `S` `D` or `Arrow Keys` | Fly horizontally relative to camera heading |
| `E` or `Space` | Ascend |
| `Q` or `C` | Descend |
| `Shift` (Hold) | Boost flight speed |
| `Left / Right Click + Drag` | Look around (yaw / pitch) |
| `Mouse Wheel` | Dolly forward / backward |
| `1` – `5` | Smoothly transition to Camera Presets (`1` Main Vista, `2` Central Arena, `3` East Shrine, `4` Ruined Wing, `5` Aerial Map) |

### Global / HUD Shortcuts (Active Outside Title Screen)

| Input | Action |
| :--- | :--- |
| `V` | Toggle between Playable Samurai mode and Free-Fly Inspection mode |
| `J` | Toggle Shrine Chronicle (Relic Journal) drawer |
| `P` | Toggle live Performance Stats overlay (FPS, frame time, draw calls, triangles, DPR, renderer) |
| `H` | Collapse / expand bottom control dock |
| `Esc` | Step back in priority order: Exit Relic Inspection → Clear Lock-On → Close Chronicle → Return to Title Screen |

---

## Installation, Development & Build

### Prerequisites
- **Node.js** and **npm** (no `engines` restriction is declared in `package.json`; audited on Node `v22.24.0` / npm `10.9.9`).
- A modern desktop browser with WebGL support.

### Install Dependencies

```bash
npm install
```

### Available npm Scripts (Exact from `package.json`)

| Command | Script Definition | Purpose |
| :--- | :--- | :--- |
| `npm run dev` | `vite --port=3000 --host=0.0.0.0` | Start the local Vite development server on port `3000` |
| `npm run build` | `vite build` | Build optimized production static bundle into `dist/` |
| `npm run preview` | `vite preview` | Preview the production `dist/` bundle locally |
| `npm run lint` | `tsc --noEmit` | Run full TypeScript type verification without emitting files |
| `npm run clean` | `rm -rf dist server.js` | Remove build artifacts |

### Running & Inspecting the Game
1. Run `npm run dev` and open `http://localhost:3000` in your browser.
2. Press `Enter`, `Space`, or click **Enter Shrine** on the title screen to enter Playable Samurai mode (this also unlocks procedural Web Audio).
3. Press **`P`** at any time to toggle the built-in **Performance Stats** overlay (`FPS`, `ms/frame`, `draw calls`, `triangles`, `geometries`, `textures`, `DPR`, and GPU renderer name).
4. Use the **Bounds** button in the bottom HUD dock to toggle the 3D collision wireframe debug overlay (`ShrineWorld.setCollisionDebugVisible`).

### Key Configuration Files
- `vite.config.ts` — React & Tailwind CSS v4 Vite plugins, `@` path alias, `DISABLE_HMR` flag support, and static asset copy hook.
- `tsconfig.json` — TypeScript `ES2022` / `ESNext` / `bundler` resolution settings (`noEmit: true`).
- `index.html` — Viewport layout, Google Fonts (`Cinzel`, `Plus Jakarta Sans`), and meta tags.
- `.env.example` — Environment template (no API keys are required to run the client-side Three.js game).

---

## Development Roadmap

Status below reflects an exact audit of the current codebase.

### Implemented
- **Moonlit Shrine Environment:** Full procedural courtyard, 3 shrine pavilions, twin torii gates, terrain/stairs, 10 Japanese maples, Blood-Red Moon sky & atmosphere, hero-following shadow lighting, and GPU wind sway.
- **Playable Samurai Protagonist:** 21-bone skeletal rig, 27 procedural `AnimationClip`s, smooth movement/turning/stride sync, 4-sole-anchor grounding, contact shadows, dynamic cloak/scarf/tassets, and analytic collision detection.
- **Core Sword Combat:** Combat stance draw/sheathe (`R`), 6 bound sword attacks (`horizontal`, `diagonal`, `vertical`, `double_slash`, `heavy_finisher`, `dash_attack`), 3-hit combo chain, input buffering, mid-swing interrupt guard, 3D swept-blade hit detection, synchronized hit-stop, and subtle camera kick.
- **Directional Dodge Mobility:** 4 directional dodges (`F`) including forward 360° roll, dodge buffering, afterimage trails, and post-dodge Dash Attack window.
- **Sumi-e Combat VFX:** Stroke-separated matte-black dry-brush slash ribbons, echo ribbons, pooled ink droplets/flecks, crimson contact shards, ground brush scars, and dissolving silhouette afterimages.
- **Lock-On & Dual Cameras:** Third-person orbit camera with obstacle avoidance, Free-Fly camera with 5 presets, and 3D lock-on reticle.
- **Exploration, HUD & Procedural Audio:** 6 discoverable shrine relics with inspection mode & Shrine Chronicle, `P` performance stats overlay, collision wireframe debug toggle, and procedural Web Audio BGM/ambience/SFX.

### Partially Implemented
- **Enemies (`src/world/combatEnemies.ts`):** 3 Shadow-Oni courtyard combatants exist with HP, world-space HP bars, swept-blade hit detection, directional flinch/stagger/knockback, steel sparks, defeat collapse, and auto-respawn — **but they have no hostile AI (no chasing, patrolling, attacking, or dealing damage to the player).**
- **Thrust Attack (`thrust` in `samuraiAnimations.ts` & `playerController.ts`):** Full `CombatMoveSpec`, animation clip, and `DirectAttackKind` support exist in code, **but no keyboard or mouse input is bound to trigger it.**
- **Boss Arena Foundation (`ARENA_BOUNDS` in `terrain.ts` & `getCollisionVolumes()` in `ShrineWorld.ts`):** Central circular plaza bounds and collision query hooks are prepared for future combat encounters, **but no encounter triggers, arena lock barriers, or boss logic consume them yet.**

### Planned / Not Implemented
None of the following systems exist in the current codebase:
- **Advanced Mobility Abilities:**
  - *Shadow Dash*
  - *Combat Slide*
  - *Aerial Attacks*
- **Special Sword / Ink Attacks:**
  - *Charged Slash*
  - *Whirlwind Slash*
  - *Ground Breaker*
  - *Phantom Strike*
- **Core Action-RPG Systems:**
  - *Player Health, Stamina/Ink Resource, Guard/Parry, Damage Taken, and Death/Respawn Loop*
  - *Hostile Enemy Combat AI (aggro, pathfinding, attack telegraphs, hitboxes)*
  - *Soul Override & Inner Dark Soul Transformation / Mechanic*
  - *Skeletal King Boss Encounter*
  - *Multi-Phase Boss Fight & Special Boss Combat Mechanics*
  - *Story Progression, Save Persistence, and Progression/Upgrade Systems*

---

## Known Limitations & Technical Debt

1. **Passive Combat Targets & No Player Vitality:** The 3 courtyard Shadow-Oni units serve as reactive combat targets only; there is no enemy attack state machine, player health/stamina bar, or game-over loop yet.
2. **Unbound `thrust` Move:** `COMBAT_MOVE_SPECS.thrust` and its `AnimationClip` are compiled and loaded into `SamuraiCharacter`, but `PlayerMovementController` has no key/mouse binding wired to `triggerAttack('thrust')`.
3. **Scene Object / Draw-Call Footprint:** Full world assembly produces `243` mesh objects (`221` standard meshes + `22` instanced meshes, `147,262` triangles total before frustum culling) largely because individual skeletal character and enemy limb/armor pieces remain separate meshes; instancing or skinning/batching enemy parts will matter once more enemies are active simultaneously.
4. **Large Monolithic Modules:** Several core modules have grown very large and would benefit from sub-module decomposition before adding boss/ability systems: `samuraiAnimations.ts` (`3,069` lines), `combatVfx.ts` (`1,861` lines), `playerCharacter.ts` (`1,668` lines), `playerController.ts` (`1,526` lines), and `textures.ts` (`1,278` lines).
5. **Unused Template Dependencies & Stale Metadata:** `package.json` includes `@google/genai`, `express`, `dotenv`, and `motion` from the starter template, none of which are imported in `src/`. Additionally, `metadata.json` still carries the original Phase 1 environment description rather than the current combat prototype scope.
6. **Live Browser Visual & GPU Profiling Pending:** Automated headless simulation verified CPU timing (`~0.218 ms/frame`) and TypeScript compilation (`tsc --noEmit`), but live browser GPU FPS, shader visual quality, and real-time draw calls after frustum culling must be validated manually via a desktop browser and the `P` Performance Stats overlay.
