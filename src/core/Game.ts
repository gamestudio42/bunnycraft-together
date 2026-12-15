import * as THREE from 'three';

import { Narrator } from '../audio/Narrator.ts';
import { musicTheme } from '../audio/music.ts';
import { Sfx } from '../audio/Sfx.ts';
import { HIT_STOP, HitStop } from '../combat/HitStop.ts';
import { BossPractice } from '../entities/boss/BossPractice.ts';
import { BossArena } from '../entities/boss/BossArena.ts';
import { RuinEncounter } from '../entities/boss/RuinEncounter.ts';
import { GroveEncounter } from '../entities/boss/GroveEncounter.ts';
import { EntityManager } from '../entities/EntityManager.ts';
import type { EntityContext } from '../entities/Entity.ts';
import { recipePanel } from '../ui/RecipePanel.ts';
import { craftRecipe } from '../player/Recipes.ts';
import type { OneBlockPace } from '../world/oneblock/phases.ts';
import { BuildHistory } from '../player/BuildHistory.ts';
import { lessonCaption, updateBuildLesson } from '../ui/BuildLesson.ts';
import { BlockInteraction } from '../player/BlockInteraction.ts';
import { HAMMER, HammerTier, PLATE_COST, PLATES, PlateTier, UPGRADE_COST } from '../player/Hammer.ts';
import { hammerModelsReady, preloadHammerModels } from '../render/HammerModel.ts';
import { Pet, petName, type PetHome, type PetKind } from '../entities/Pet.ts';
import { IronGolem, Villager } from '../entities/VillageFolk.ts';
import { Player, PLAYER_REACH, SWING_DURATION } from '../player/Player.ts';
import { GENTLE_AIM_MARGIN, PlayerCombat } from '../player/PlayerCombat.ts';
import { CameraView, isMoving, PlayerController } from '../player/PlayerController.ts';
import { createBlockAtlas } from '../render/atlas.ts';
import { createTerrainMaterial, createWaterMaterial } from '../render/materials.ts';
import { ParticleSystem } from '../render/Particles.ts';
import { TorchLights } from '../render/TorchLights.ts';
import { PlayerModel } from '../render/PlayerModel.ts';
import { ViewModel } from '../render/ViewModel.ts';
import { Hud } from '../ui/Hud.ts';
import { Overlay } from '../ui/Overlay.ts';
import {
  ALTAR,
  CACHE,
  ENTRANCE,
  RUIN_COURTYARD,
  RUIN_STATUE,
  GROVE,
  chunkTouchesArena,
  chunkTouchesCache,
  chunkTouchesEntrance,
  chunkTouchesGrove,
  chunkTouchesRuin,
} from '../world/arena.ts';
import { Block, isCarrotItem, isConsumable, isGoldenCarrot, isTorchFuel, isWater } from '../world/blocks.ts';
import { growCarrotsNear } from '../world/carrots.ts';
import { SkyCycle, type SkyMood } from '../world/weather.ts';
import { SkyShow } from '../render/SkyShow.ts';
import { SECRET, VILLAGE, groundY, toggleSecretDoor } from '../world/places.ts';
import { PaintPalette } from '../ui/PaintPalette.ts';
import { fillPlayTips, foldTips, hideTips, playHint, PLAY_TIPS, tipLine, tipsOpen, TIPS_STORAGE_KEY } from '../ui/PlayTips.ts';
import { bindTouchControls } from '../ui/TouchControls.ts';
import { ChunkManager } from '../world/ChunkManager.ts';
import { OneBlock } from '../world/oneblock/OneBlock.ts';
import { ISLAND_Y, VOID_KILL_Y, chestLoot, isOneBlockCell } from '../world/oneblock/phases.ts';
import { TerrainGenerator } from '../world/terrain/generator.ts';
import { World } from '../world/World.ts';
import { HoldTrigger, Input } from './Input.ts';
import { Loop } from './Loop.ts';
import { formatRunLine, recordRun, type RunRecord } from './Records.ts';
import { modeName, type GameMode } from './GameMode.ts';
import { blockGrid, CATALOG_GROUPS } from '../ui/BlockCatalog.ts';
import { getBlockDef, isSolid } from '../world/blocks.ts';
import { ENTRANCE_SPAWN } from '../world/arena.ts';
import { pickGuideHint, shownFromSave } from '../player/Guide.ts';
import { secretFromLink } from '../net/crypto.ts';
import { applySharedCells, importSharedEdits } from '../together/apply.ts';
import { RemoteAvatar } from '../together/RemoteAvatar.ts';
import { Together, TogetherError, type CellChange, type EditOp, type Pose, type SharedWorld } from '../together/Together.ts';
import { loadSave, loadPreviousSave, parseSave, saveRun, SAVE_VERSION, type SavedRun } from './Save.ts';
import { SessionLog, type SessionMarkKind, type SessionPanelId } from './SessionLog.ts';
import { isTouchDevice, readDeviceFacts, usesTouchControls, usesTouchCopy } from './device.ts';
import { loadSettings, saveSettings, QUALITY, type StoredSettings } from './Settings.ts';
import { albumCount, albumPanel, albumSections, buildFoundText, type AlbumSection } from '../ui/Album.ts';
import { buildIdeaPanel, BUILD_IDEAS } from '../ui/BuildIdeas.ts';
import { BuildWatcher, type RecognizedBuild } from '../world/builds.ts';
import { combatCue, cueForTouch, showActionCue, spokenCue } from '../ui/CombatCue.ts';
import { hudChrome } from '../ui/HudChrome.ts';
import { Shockwave } from '../entities/boss/attacks/Shockwave.ts';
import { holdsCoverBlock } from '../entities/boss/attacks/cover.ts';
import { LightBeam } from '../entities/boss/attacks/LightBeam.ts';
import { applyVictorySign, VICTORY_SIGN_TEXT, type VictoryBoss } from '../world/victory.ts';
import { clamp, damp, wrapAngle } from './math.ts';

export type GameState = 'menu' | 'playing' | 'paused' | 'dead' | 'victory';

function setText(id: string, text: string): void {
  const element = document.getElementById(id)!;
  if (element.textContent !== text) element.textContent = text;
}

function sessionBlockName(id: number | undefined): string | undefined {
  if (id === undefined) return undefined;
  return Block[id] ?? String(id);
}

const SKY_COLOR = 0x8fb8e0;
const CAVE_COLOR = 0x090b11;
const WATER_COLOR = 0x1a4a7a;
const BASE_FOV = 76;
const SPRINT_FOV = 84;
/** Below this height the atmosphere is fully underground. */
const UNDERGROUND_Y = 42;

const SPAWN_X = 0;
const SPAWN_Z = 0;
const STEP_DISTANCE = 2.4;
const DEFAULT_SEED = 1337;
const AUTOSAVE_INTERVAL = 12;
/** Q sits next to W, so a drop needs a deliberate hold. */
const TOSS_HOLD_SECONDS = 0.4;
/** Waves come every few seconds; each one deserves its spoken warning. */
const FIGHT_CUE_REPEAT_SECONDS = 2;
const WALL_HINT = 'Um muro de blocos segura a onda: coloque um bloco entre você e o chefão';
const BEAM_WALL_HINT = 'Pule o feixe ou fique atrás de um bloco: ele não atravessa o muro';

/** Wires every subsystem together and drives the top-level game state. */
export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly input: Input;
  readonly loop: Loop;

  state: GameState = 'menu';

  private readonly sunLight: THREE.DirectionalLight;
  private readonly skyLight: THREE.HemisphereLight;
  private readonly lamp: THREE.PointLight;
  private readonly fog: THREE.Fog;
  private readonly skyColor = new THREE.Color(SKY_COLOR);
  private readonly caveColor = new THREE.Color(CAVE_COLOR);
  private readonly waterColor = new THREE.Color(WATER_COLOR);
  private readonly blendedColor = new THREE.Color();
  private readonly eyeScratch = new THREE.Vector3();

  private readonly sfx = new Sfx();
  private readonly narrator = new Narrator();
  private spokenLesson = 0;
  private spokenFightCue: string | null = null;
  private readonly atlas = createBlockAtlas();
  private readonly world: World;
  private readonly chunks: ChunkManager;
  private readonly particles: ParticleSystem;
  private readonly torchLights: TorchLights;
  private readonly entities: EntityManager;
  private readonly player = new Player();
  private readonly controller: PlayerController;
  private readonly combat: PlayerCombat;
  private readonly interaction: BlockInteraction;
  private readonly viewModel: ViewModel;
  private readonly playerModel: PlayerModel;
  private readonly arena: BossArena;
  private readonly ruin: RuinEncounter;
  private readonly grove: GroveEncounter;
  private survival: SavedRun['survival'];
  private practice: BossPractice | null = null;
  private fightCreative = false;
  private creativePalette: SavedRun['creativePalette'];
  private tutorialDone = false;
  private home: SavedRun['home'];
  private fightReturn: { position: THREE.Vector3; spawn: THREE.Vector3; yaw: number; pitch: number; flying?: boolean } | null = null;
  private readonly buildHistory = new BuildHistory();
  private readonly trophies = new Set<number>();
  private readonly builds = new BuildWatcher();
  private pet: Pet | null = null;
  private petHome: PetHome | null = null;
  private petFollowing = false;
  private cat: Pet | null = null;
  private dog: Pet | null = null;
  private catHome: PetHome | null = null;
  private dogHome: PetHome | null = null;
  private catFollowing = false;
  private dogFollowing = false;
  private readonly sky = new SkyCycle();
  private skyShow: SkyShow | null = null;
  private skyMood: SkyMood = 'clear';
  private guidance = true;
  private buildLesson = 0;
  private mode: GameMode = 'adventure';
  private readonly oneBlock: OneBlock;
  private readonly hud: Hud;
  private readonly palette: PaintPalette;
  private readonly overlay = new Overlay();
  private remote!: RemoteAvatar;
  private together!: Together;
  private tipsOpen = true;
  /** Finger wording. Separate from `input.coarse`, which owns the stick and pointer lock. */
  private touchCopy = false;
  private touchRoot: HTMLElement | null = null;
  private readonly session = new SessionLog();

  private reducedMotion = false;
  private quality: StoredSettings['quality'] = 'balanced';
  private guideText: string | null = null;
  private elapsed = 0;
  private trauma = 0;
  private stepDistance = 0;
  /** Death is applied at the end of the tick so leftover attacks cannot eat the altar. */
  private pendingDeath = false;
  private hintedConsumable = false;
  private hintedUpgrade = false;
  private hintedTorch = false;
  private hintedBed = false;
  private hintedPlates = false;
  private hintedStagger = false;
  private shownHints = new Set<string>();
  private guideTimer = 0;
  private deaths = 0;
  private blocksMined = 0;
  private seed = DEFAULT_SEED;
  private saveTimer = 0;
  private saveSoon = false;
  private wasInWater = false;
  private voidFall = false;
  private readonly tossHold = new HoldTrigger(TOSS_HOLD_SECONDS);
  private readonly hitStop = new HitStop();
  private carrotClock = 0;
  private villageReady = false;
  private readonly villagers: Villager[] = [];
  private golem: IronGolem | null = null;
  private lastBossState: string | null = null;
  private hintedWall = false;
  private readonly context: EntityContext;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.player.peaceful = true;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      // MSAA is a fill-rate cost phones feel on every frame. A mouse keeps it.
      antialias: !isTouchDevice(readDeviceFacts()),
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 520);
    this.camera.rotation.order = 'YXZ';
    // The camera carries the first person view model, so it must be in the graph.
    this.scene.add(this.camera);

    this.fog = new THREE.Fog(SKY_COLOR, 40, 170);
    this.scene.fog = this.fog;
    this.scene.background = this.skyColor.clone();

    this.skyLight = new THREE.HemisphereLight(0xbdd7ff, 0x4a4335, 1.15);
    this.scene.add(this.skyLight);

    this.sunLight = new THREE.DirectionalLight(0xfff3d6, 1.05);
    this.sunLight.position.set(0.55, 1, 0.3).normalize();
    this.scene.add(this.sunLight);

    // Miner's lamp: the only thing that makes caves and the arena readable.
    this.lamp = new THREE.PointLight(0xffd7a3, 0, 42, 2);
    this.scene.add(this.lamp);

    const terrainMaterial = createTerrainMaterial(this.atlas);
    const waterMaterial = createWaterMaterial(this.atlas);

    this.world = new World(new TerrainGenerator(this.seed));
    this.oneBlock = new OneBlock(this.seed);
    this.oneBlock.allowMobs = false;
    document.documentElement.classList.add('peaceful');
    this.chunks = new ChunkManager(this.world, this.scene, terrainMaterial, waterMaterial);
    this.particles = new ParticleSystem(this.scene);
    this.torchLights = new TorchLights(this.scene);
    this.entities = new EntityManager(this.scene);

    this.controller = new PlayerController(this.player, this.world, this.camera);
    this.combat = new PlayerCombat(this.player, this.entities, this.particles, this.sfx, this.world);
    this.interaction = new BlockInteraction(
      this.player,
      this.world,
      this.atlas,
      this.particles,
      this.sfx,
      this.scene,
    );
    this.interaction.fightsEnabled = false;

    this.viewModel = new ViewModel(this.camera, this.atlas);
    this.playerModel = new PlayerModel(this.atlas);
    void preloadHammerModels().then(() => {
      if (!hammerModelsReady()) return;
      this.viewModel.refreshHammer();
      this.playerModel.refreshHammer();
      this.remote.refreshHammer();
    });
    this.scene.add(this.playerModel.root);
    this.remote = new RemoteAvatar(this.scene, this.atlas);
    this.together = new Together({
      snapshot: () => this.sharedSnapshot(),
      applyWorld: (world) => this.adoptSharedWorld(world),
      applyCells: (cells) => this.applyIncoming(cells),
      showPose: (pose) => this.remote.show(pose),
      hidePeer: () => this.remote.hide(),
      onStatus: (text) => this.setTogetherStatus(text),
    });
    document.getElementById('together-copy')?.addEventListener('click', () => {
      void this.copyRoomLink();
    });
    this.hud = new Hud(this.atlas);
    this.palette = PaintPalette.fromDocument();
    this.palette.onChange = () => {
      this.interaction.paintMode = this.palette.mode;
      this.interaction.bucketMode = this.palette.bucket;
      this.interaction.paintBlock = this.palette.color;
      const hint = this.palette.bucket ? 'O balde pinta vários iguais.' : this.palette.mode ? (this.touchCopy ? 'Toque no tijolo para pintar.' : 'Direito pinta.') : 'Agora é construir.';
      this.hud.showHint(hint, 2.4);
    };
    this.interaction.onFilled = (count, capped) => {
      const text = capped ? `O balde pintou ${count}. Toque de novo.` : 'O balde pintou os blocos iguais.';
      this.hud.showHint(text, 2.2);
    };
    this.skyShow = new SkyShow(this.scene);
    this.combat.onHit = vulnerable => {
      this.hud.showHint(vulnerable ? 'Acertou! Ele está vulnerável!' : 'Acertou!', 0.7);
      if (vulnerable) this.hitStop.trigger(HIT_STOP.stagger);
    };
    this.arena = new BossArena(this.entities, {
      onSummon: (name) => {
        this.hud.bossBar.show(name);
        this.hud.bossBar.setPhase('Fase I');
        this.sfx.play('roar');
      },
      onPhase: (phase, label) => {
        this.hud.bossBar.setPhase(label);
        if (phase === 2) {
          this.hud.showHint('Desvie das pedras e dos monstrinhos. Bata quando ele ficar vulnerável.', 3.5);
          return;
        }
        this.hud.showHint(`${label}: ele está mais forte`, 2.5);
      },
      onVictory: () => this.win(),
      onShake: (intensity) => this.shake(intensity),
      onStagger: () => this.hintStagger(),
    });
    this.ruin = new RuinEncounter(this.entities, {
      onSummon: (name) => {
        this.hud.bossBar.show(name);
        this.hud.bossBar.setPhase('Fase I');
        this.sfx.play('roar');
      },
      onPhase: (_phase, label) => {
        this.hud.bossBar.setPhase(label);
        this.hud.showHint(`${label}: ele joga pedras — saia dos círculos`, 3.2);
      },
      onDefeated: () => {
        this.rewardBoss(Block.SentinelTrophy);
        this.finishFight();
        this.ruin.rebuildStatue(this.world);
        this.lightVictorySign('sentinel');
        this.session?.record('victory', { boss: 'sentinel' });
        this.showBossVictory('Sentinela vencido!', 'sentinel');
        this.hud.bossBar.hide();
        this.hud.showHint(
          (this.mode === 'adventure' || this.oneBlock.shrineUnlocked)
            ? 'Você venceu o Sentinela! O santuário fica ao norte'
            : 'Você venceu o Sentinela! Continue explorando o bloco',
          4.2,
        );
        this.saveSoon = true;
      },
      onShake: (intensity) => this.shake(intensity),
      onStagger: () => this.hintStagger(),
    });
    this.grove = new GroveEncounter(this.entities, {
      onSummon: (name) => {
        this.hud.bossBar.show(name);
        this.hud.bossBar.setPhase('Fase I');
        this.sfx.play('roar');
      },
      onPhase: (_phase, label) => {
        this.hud.bossBar.setPhase(label);
        this.hud.showHint(`${label}: brotos vão sair do chão. Bata quando ele ficar vulnerável.`, 3.2);
      },
      onDefeated: () => {
        this.rewardBoss(Block.BeaconTrophy);
        this.finishFight();
        this.grove.rebuildBeacon(this.world);
        this.lightVictorySign('beacon');
        this.session?.record('victory', { boss: 'beacon' });
        this.showBossVictory('Faroleiro vencido!', 'beacon');
        this.hud.bossBar.hide();
        this.hud.showHint('Você venceu o Faroleiro! A lanterna do farol está nos materiais', 4.2);
        this.saveSoon = true;
      },
      onShake: (intensity) => this.shake(intensity),
      onStagger: () => this.hintStagger(),
    });

    this.context = {
      dt: 0,
      world: this.world,
      player: this.player,
      particles: this.particles,
      entities: this.entities,
      atlas: this.atlas,
      sfx: this.sfx,
      elapsed: 0,
    };

    this.input = new Input(canvas);
    this.prepareKidUi();
    this.input.onLockChange = (locked) => {
      if (locked) this.session?.record('pointer_lock', { ok: true });
      this.handleLockChange(locked);
    };
    this.input.onLockError = () => {
      this.session?.record('pointer_lock', { ok: false });
      if (this.state !== 'playing') return;
      this.pause();
      this.overlay.show({ title: 'Vamos ativar o mouse', text: 'Clique na aba do jogo para ativá-la e tente abaixo. Se o navegador pedir, permita usar o mouse.', button: 'Ativar mouse', secondary: 'Voltar à pausa', showControls: false }, () => this.startPlaying(), () => this.showPaused());
    };
    document.getElementById('mouse-activate')!.onclick = () => this.input.requestLock();
    this.loop = new Loop((dt) => this.tick(dt));

    const settings = loadSettings();
    this.applySettings(settings);
    this.overlay.bindSettings(settings);
    this.overlay.onSettingsChange = (next) => this.applySettings(next);

    this.interaction.onBlockPlaced = (block) => {
      this.session?.record('block_placed', { block: sessionBlockName(block) });
      if (this.buildLesson === 1) {
        this.buildLesson = 2;
        this.session?.record('lesson', { step: 2 });
      }
      if (this.mode === 'oneblock') {
        const earned = this.oneBlock.claimGoals(this.world, this.player);
        if (earned.length) { this.hud.showHint('Você conseguiu! Novos materiais na mochila.', 5); this.saveSoon = true; }
      }
    };
    this.interaction.onBuildEdit = edit => {
      if (this.player.creative && !this.inEncounter) this.buildHistory.record(edit);
      if (isSolid(edit.after)) this.noticeBuild(edit.x, edit.y, edit.z);
    };
    this.interaction.onEntityUse = () => this.tapPet();
    this.interaction.onPaintingUsed = () => this.useSecretDoor();
    this.player.inventory.onOverflow = () => this.hud.showHint('Barra cheia: material guardado na mochila. Aperte B.', 4);
    this.oneBlock.onWarning = () => this.hud.showHint('⚠ Um monstrinho está chegando! Afaste-se do bloco.', 3);
    window.addEventListener('pagehide', () => {
      this.session?.flush();
      if (this.state !== 'menu') this.persistSave({ atSpawn: this.player.dead });
    });
    window.addEventListener('beforeunload', (event) => {
      if (this.state !== 'playing') return;
      event.preventDefault();
      event.returnValue = '';
    });
    this.interaction.onAltarActivated = () => this.tryStartFight();
    this.interaction.onStatueActivated = () => this.tryStartRuinFight();
    this.interaction.onBeaconActivated = () => this.tryStartGroveFight();
    this.interaction.onOneBlockMined = () => this.handleOneBlockMined();
    this.interaction.onConsumed = (healed) => {
      if (healed <= 0) {
        this.hud.showHint('Sua vida já está cheia', 1.6);
        return;
      }
      this.hud.flashHeal();
    };
    this.interaction.onConsumableFound = (name) => {
      if (this.hintedConsumable) return;
      this.rememberHint('eat');
      this.hud.showHint(`Botão direito: comer ${name} e recuperar vida`, 3.5);
    };
    this.interaction.onUpgradeFound = (name) => {
      if (!this.hintedUpgrade) {
        this.hintedUpgrade = true;
        this.hud.showHint(`C: criar um martelo com ${UPGRADE_COST} ${name}`, 3.5);
        return;
      }
      if (name.includes('Gold') && this.player.hammerTier >= HammerTier.Gold && this.player.plates < PlateTier.Gold) {
        this.hud.showHint(`C: criar armadura com ${PLATE_COST} ${name}`, 3.5);
        return;
      }
      if (this.player.hammerTier < HammerTier.Iron || this.player.plates >= PlateTier.Iron) return;
      this.hud.showHint(`C: criar armadura com ${PLATE_COST} ${name}`, 3.5);
    };
    this.interaction.onHammerFeedback = (text) => this.hud.showHint(text, 2.4);
    this.interaction.onTorchFuelFound = (name) => {
      if (this.hintedTorch) return;
      this.rememberHint('torch');
      this.hud.showHint(`C: use ${name} para criar tochas`, 3.5);
    };
    this.interaction.onBedFound = () => {
      if (this.hintedBed) return;
      this.hintedBed = true;
      this.hud.showHint(playHint('bed', this.touchCopy), 3.8);
    };
    this.interaction.onChestOpened = () => {
      const loot = chestLoot(this.mode === 'oneblock' ? this.oneBlock.phaseIndex : 0);
      for (const item of loot) this.player.inventory.add(item.id, item.count);
      const names = loot.map(item => `${item.count} ${getBlockDef(item.id).name}`).join(', ');
      this.hud.showHint(`O baú trouxe ${names}.`, 3.6);
      this.saveSoon = true;
    };
    this.interaction.onSpawnSet = () => {
      this.hud.showHint('Você vai voltar aqui ao renascer', 2.6);
      this.saveSoon = true;
    };
    this.player.health.onDamage = (amount) => {
      this.hud.flashDamage(amount / 6);
      this.sfx.play('hurt');
      this.shake(Math.min(0.4, amount / 24));
    };
    this.player.onPlateAbsorb = () => {
      this.viewModel.flashPlates();
      this.hud.flashPlates();
      this.sfx.play('plate');
      if (this.hintedPlates) return;
      this.hintedPlates = true;
      this.hud.showHint('Sua armadura protegeu você', 3.2);
    };
    this.player.health.onDeath = () => {
      this.pendingDeath = true;
    };

    this.world.onEdit = (edit) => {
      this.saveSoon = true;
      this.together?.note(edit);
    };

    window.addEventListener('resize', this.resize);
    this.resize();

    const save = loadSave(this.mode);
    if (save) this.applySave(save);
    else this.prepareWorld();
    this.updateSessionBanner();
    const secret = secretFromLink(location.href);
    if (secret) {
      const clean = new URL(location.href);
      clean.hash = '';
      history.replaceState(null, '', clean.pathname + clean.search);
      void this.joinFromLink(secret);
    } else this.showMenu();
  }

  private prepareWorld(): void {
    this.syncGeneratorUnlocks();
    const x = this.mode === 'adventure' ? 10 : SPAWN_X;
    const z = this.mode === 'adventure' ? 10 : SPAWN_Z;
    this.chunks.preloadSpawn(x + 0.5, z + 0.5);

    this.player.setSpawn(x + 0.5, this.mode === 'adventure' ? this.world.surfaceY(x, z) + 1 : ISLAND_Y + 1, z + 0.5);
    this.player.respawn();
    this.home = { x: this.player.spawn.x, y: this.player.spawn.y, z: this.player.spawn.z };
    this.player.yaw = 0;
    // In OneBlock the only mineable block starts beneath the player.
    this.player.pitch = this.mode === 'oneblock' ? -1.38 : 0;
    this.player.inventory.clear();
    this.player.inventory.select(0);
    if (this.mode === 'adventure') {
      this.player.inventory.add(Block.Cobblestone, 32);
      this.player.inventory.add(Block.Planks, 16);
      this.player.inventory.add(Block.Bed, 1);
      this.player.inventory.add(Block.Mushroom, 4);
      this.player.inventory.add(Block.CoalOre, 8);
      this.player.inventory.add(Block.Carrot, 8);
      this.player.yaw = Math.atan2(-(ENTRANCE.x - x), -(ENTRANCE.z - z));
    } else {
      this.player.inventory.add(Block.Dirt, 4);
      this.player.inventory.add(Block.Mushroom, 2);
      this.player.inventory.add(Block.Carrot, 8);
    }
    this.ensureBunny();
    this.controller.update(0.0001, this.input);
  }

  private showMenu(): void {
    this.together?.close();
    this.remote?.hide();
    if (typeof document !== 'undefined') document.getElementById('together-bar')?.classList.add('hidden');
    this.state = 'menu';
    this.hud.setVisible(false);
    this.overlay.show({
      title: 'BunnyCraft Together',
      text: 'Pinte e construa com o coelhinho. Chame uma pessoa para brincar junto.',
      button: 'JOGAR',
      showControls: false,
      layout: 'play',
      onEscape: () => {},
    }, () => this.playPeaceful());
    this.overlay.addAction('Jogar juntos', () => this.showTogetherMenu(), { icon: '🤝', description: 'Um link para duas pessoas' });
    this.overlay.addAction('Para adultos', () => this.showWorldChoice(), { quiet: true });
  }

  /** Continue the saved world, or start a new peaceful one. No mode list. */
  private playPeaceful(): void {
    const save = loadSave('adventure');
    if (save) {
      this.applySave(save);
      this.player.peaceful = true;
      this.startPlaying();
      return;
    }
    this.newGame('adventure');
  }

  private showTogetherMenu(): void {
    this.overlay.show({
      title: 'Jogar juntos',
      text: 'A sala cabe duas pessoas. Você cria um link e a outra abre. O mundo fica salvo neste navegador.',
      button: 'Criar sala',
      secondary: 'Voltar',
      showControls: false,
      onEscape: () => this.showMenu(),
    }, () => this.hostFromMenu(), () => this.showMenu());
  }

  private hostFromMenu(): void {
    const save = loadSave('adventure');
    if (save) {
      this.sfx.resume();
      if (!this.input.coarse) this.input.requestLock();
      this.applySave(save);
      this.player.peaceful = true;
      this.openRoom();
      return;
    }
    this.newGame('adventure');
    this.player.peaceful = true;
    this.openRoom();
  }

  private openRoom(): void {
    try {
      const link = this.together.startHosting();
      this.startPlaying();
      this.showTogetherBar(link, true);
      this.setTogetherStatus('Esperando uma pessoa entrar…');
    } catch (error) {
      this.showTogetherProblem(error);
    }
  }

  private async joinFromLink(secret: Uint8Array): Promise<void> {
    this.state = 'menu';
    this.hud.setVisible(false);
    this.overlay.show({
      title: 'Entrando na sala…',
      text: 'Procurando a outra pessoa. A internet só leva o aperto de mão.',
      button: 'Cancelar',
      showControls: false,
      onEscape: () => this.showMenu(),
    }, () => this.showMenu());
    try {
      await this.together.join(secret);
      this.showTogetherBar('', false);
      this.setTogetherStatus('Você entrou. O anfitrião guarda o mundo.');
      this.startPlaying();
    } catch (error) {
      this.showTogetherProblem(error);
    }
  }

  private inviteFriend(): void {
    if (this.together.role === 'guest') {
      this.hud.showHint('Quem criou a sala guarda o mundo.', 2.6);
      this.startPlaying();
      return;
    }
    if (this.together.role === 'host') {
      this.showTogetherBar(this.together.link, true);
      this.startPlaying();
      return;
    }
    this.player.peaceful = true;
    this.openRoom();
  }

  private addInviteAction(): void {
    const role = this.together?.role ?? 'solo';
    const host = role === 'host';
    const guest = role === 'guest';
    this.overlay.addAction(host ? 'Link da sala' : guest ? 'Na sala' : 'Convidar', () => this.inviteFriend(), {
      icon: '🔗',
      description: guest ? 'O anfitrião guarda o mundo' : 'Uma pessoa entra pelo link',
    });
  }

  private sharing<T>(op: EditOp, run: () => T): T {
    const previous = this.together.op;
    this.together.op = op;
    this.together.capture = true;
    try {
      return run();
    } finally {
      this.together.capture = false;
      this.together.op = previous;
      this.together.flush();
    }
  }

  private localPose(): Pose {
    const speed = Math.hypot(this.player.velocity.x, this.player.velocity.z);
    return {
      x: this.player.position.x,
      y: this.player.position.y,
      z: this.player.position.z,
      yaw: this.player.yaw,
      pitch: this.player.pitch,
      moving: speed > 0.4 && this.player.body.onGround && !this.player.flying,
    };
  }

  private sharedSnapshot(): SharedWorld {
    return {
      seed: this.seed,
      mode: this.mode,
      creative: this.player.creative,
      edits: this.world.exportEdits(),
      pose: this.localPose(),
    };
  }

  private adoptSharedWorld(shared: SharedWorld): void {
    const onEdit = this.world.onEdit;
    this.world.onEdit = null;
    this.mode = shared.mode;
    this.player.peaceful = true;
    this.player.creative = true;
    this.player.inventory.unlimited = true;
    this.player.health.immune = true;
    this.practice = null;
    this.entities.clear();
    this.particles.clear();
    this.torchLights.clear();
    this.chunks.reset();
    this.seed = shared.seed;
    this.world.reseed(shared.seed, this.mode);
    importSharedEdits(this.world, shared.edits);
    const x = shared.pose.x + 1.6;
    const z = shared.pose.z;
    this.chunks.preloadSpawn(x, z);
    const ground = this.world.surfaceY(Math.floor(x), Math.floor(z));
    const y = ground >= 0 ? ground + 1 : shared.pose.y;
    this.player.setSpawn(x, y, z);
    this.player.position.set(x, y, z);
    this.player.velocity.set(0, 0, 0);
    this.player.yaw = shared.pose.yaw + Math.PI;
    this.player.pitch = 0;
    this.player.flying = false;
    this.player.inventory.clear();
    this.player.inventory.add(Block.Cobblestone, 32);
    this.player.inventory.add(Block.Planks, 16);
    this.player.inventory.add(Block.Bed, 1);
    this.player.inventory.add(Block.Carrot, 8);
    this.home = { x, y, z };
    this.villageReady = false;
    this.ensureBunny();
    this.remote.show(shared.pose);
    this.world.onEdit = onEdit;
    this.controller.update(0.0001, this.input);
  }

  private applyIncoming(cells: CellChange[]): void {
    applySharedCells(this.world, cells);
    if (this.together.role === 'host') this.saveSoon = true;
    this.chunks.update(this.player.position.x, this.player.position.z);
  }

  private showTogetherBar(link: string, host: boolean): void {
    const bar = document.getElementById('together-bar');
    const share = document.getElementById('together-share');
    const input = document.getElementById('together-link');
    if (!bar || !share || !(input instanceof HTMLInputElement)) return;
    bar.classList.remove('hidden');
    input.value = link;
    share.classList.toggle('hidden', !host);
  }

  private setTogetherStatus(text: string): void {
    const bar = document.getElementById('together-bar');
    const status = document.getElementById('together-status');
    if (!bar || !status) return;
    bar.classList.remove('hidden');
    status.textContent = text;
  }

  private async copyRoomLink(): Promise<void> {
    const link = this.together.link;
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      this.setTogetherStatus('Link copiado. Mande para uma pessoa.');
    } catch {
      const input = document.getElementById('together-link');
      if (input instanceof HTMLInputElement) input.select();
      this.setTogetherStatus('Selecione o link e copie.');
    }
  }

  private showTogetherProblem(error: unknown): void {
    const reason = error instanceof TogetherError ? error.reason : 'connection_failed';
    const full = reason === 'room_full';
    const title = full ? 'Sala cheia' : reason === 'unsupported' ? 'Navegador sem sala' : 'Não entrou';
    const text = full
      ? 'Essa sala já tem duas pessoas. Peça um link novo quando alguém sair.'
      : reason === 'unsupported'
        ? 'Este navegador não abre a sala. Use um navegador atual, no computador ou no celular.'
        : reason === 'timeout'
          ? 'Ninguém respondeu a tempo. Quem criou a sala precisa deixar o jogo aberto.'
          : 'Não deu para conectar. Não há relay TURN: se os dois estiverem atrás de um NAT simétrico ou CGNAT, a sala pode não abrir. Tentem o Wi-Fi de casa.';
    this.overlay.show({
      title,
      text,
      button: 'Voltar',
      showControls: false,
      onEscape: () => this.showMenu(),
    }, () => this.showMenu());
  }

  private showWorldChoice(): void {
    this.overlay.show({
      title: 'Para adultos',
      text: 'Mundo ou ilha. Cada um guarda uma partida.',
      button: '🌳 Mundo', secondary: '🏝 Ilha', showControls: false, onEscape: () => this.showMenu(),
    }, () => this.showModeMenu('adventure'), () => this.showModeMenu('oneblock'));
    this.overlay.setBackAction(() => this.showMenu(), 'Voltar');
    this.addMenuExtras();
  }

  private startQuickBuild(): void {
    this.newGame('adventure');
    this.setCreative(true);
    this.openCatalog();
  }

  private addMenuExtras(): void {
    this.overlay.addAction('Som e conforto', () => {
      this.overlay.show({ title: 'Som e conforto', text: 'Ajuste a imagem, a câmera e o som.', button: 'Voltar', showControls: false, showSettings: true, onEscape: () => this.showMenu() }, () => this.showMenu());
    }, { icon: '⚙' });
    this.overlay.addAction(this.session?.enabled ? 'Registro ligado' : 'Registrar esta partida', () => {
      if (this.session?.enabled) this.session?.stop();
      else this.session?.enable();
      this.updateSessionBanner();
      this.showMenu();
    }, { icon: '📋', description: this.session?.enabled ? 'A observação continua neste navegador' : 'Grava o que acontece nesta partida' });
  }

  private showModeMenu(mode: GameMode): void {
    const save = loadSave(mode);
    this.overlay.show({
      title: modeName(mode),
      text: mode === 'adventure' ? 'Um mundo de grama, árvores e cenouras para pintar e construir.' : 'Uma ilha pequenininha. Quebre o bloco e faça ela crescer.',
      button: save ? 'Continuar' : 'Jogar', secondary: save ? 'Nova partida' : 'Voltar',
      showControls: false,
    }, () => {
      if (save) { this.applySave(save); this.startPlaying(); }
      else this.chooseStyle(mode);
    }, () => save ? this.confirmNewGame(mode) : this.showWorldChoice());
    this.overlay.setBackAction(() => this.showWorldChoice());
    this.overlay.addAction('Cuidar dos mundos', () => this.showWorldOptions(mode), { icon: '💾' });
    if (save?.updatedAt) {
      const stamp = document.createElement('p'); stamp.textContent = `Salvo em ${new Date(save.updatedAt).toLocaleString('pt-BR')}`; this.overlay.addContent(stamp);
    }
  }

  private confirmNewGame(mode: GameMode): void {
    this.overlay.show({ title: 'Nova partida', text: `Substituir a partida de ${modeName(mode)}? O outro modo será preservado.`, button: 'Criar partida', secondary: 'Voltar', showControls: false },
      () => this.chooseStyle(mode), () => this.showModeMenu(mode));
  }

  private startPlaying(): void {
    this.sfx.resume();
    this.overlay.hide();
    this.hud.setVisible(true);
    this.state = 'playing';
    this.session?.begin(this.sessionContext());
    if (!this.input.coarse) this.input.requestLock();
    document.getElementById('mouse-prompt')!.classList.toggle('hidden', this.input.locked || this.input.coarse);
    if (this.inEncounter || this.practice) {
      this.hud.hideHint();
    } else if (this.player.peaceful) {
      this.hud.showHint(playHint('path', this.touchCopy), 5);
    } else if (this.mode === 'oneblock' && !this.oneBlock.ruinUnlocked) {
      this.hud.showHint(playHint('island', this.touchCopy), 5);
    } else if (this.player.creative) {
      this.hud.showHint(playHint('blocks', this.touchCopy), 4);
    } else if (!this.arena.ruinFound) {
      this.rememberHint('ruin');
      this.hud.showHint('Encontre o Sentinela: siga a bússola ou use Visitar no menu', 4.2);
    } else if (!this.player.creative && !this.hintedBed && this.player.inventory.slots.some((slot) => slot.block === Block.Bed)) {
      this.hintedBed = true;
      this.hud.showHint(playHint('bed', this.touchCopy), 3.8);
    }
    this.persistSave();
  }

  private pause(): void {
    if (this.state !== 'playing') return;
    this.persistSave();
    this.state = 'paused';
    document.getElementById('mouse-prompt')!.classList.add('hidden');
    this.input.releaseLock();
    const fighting = this.inEncounter || Boolean(this.practice);
    this.overlay.show(
      {
        title: 'Vamos brincar?',
        onEscape: () => this.startPlaying(),
        text: this.player.peaceful
          ? 'O coelhinho espera você.'
          : fighting ? 'Continue ou saia da batalha.' : this.mode === 'oneblock' && !this.oneBlock.ruinUnlocked ? 'Seu bloco infinito está esperando.' : 'Continue construindo ou visite o chefão quando quiser.',
        button: 'Continuar',
        secondary: this.player.peaceful && !fighting ? 'Início' : 'Modos de jogo',
        showControls: false,
      },
      () => this.startPlaying(),
      () => this.showMenu(),
    );
    this.logPanel('pause');
    this.addPlayActions();
  }

  private die(): void {
    if (this.state === 'dead') return;
    this.pendingDeath = false;
    this.deaths += 1;
    this.oneBlock.noteDeath();
    this.session?.record('death');
    this.state = 'dead';
    this.sfx.play('death');
    this.input.releaseLock();
    this.hud.bossBar.hide();
    const sentinelFight = this.ruin.active;
    const groveFight = this.grove.active;
    const voided = this.voidFall;
    this.voidFall = false;
    this.arena.reset(this.context);
    this.ruin.reset(this.context);
    this.grove.reset(this.context);
    this.entities.clear();
    this.oneBlock.cancelWarning();
    this.finishFight();
    this.ensureSafeSpawn();
    this.persistSave({ atSpawn: true });

    this.overlay.show(
      {
        title: 'Vamos tentar de novo?',
        text: this.deathText(sentinelFight, groveFight, voided),
        button: 'Renascer',
        secondary: 'Modos de jogo',
        showControls: false,
      },
      () => {
        const flying = this.player.flying;
        this.player.respawn();
        this.player.flying = this.player.creative && flying;
        if (this.world.generator.shrineUnlocked && !this.arena.defeated) {
          this.arena.rebuildAltar(this.context.world);
        }
        if (this.world.generator.ruinUnlocked && !this.ruin.defeated) {
          this.ruin.rebuildStatue(this.context.world);
        }
        if (this.world.generator.beaconUnlocked && !this.grove.defeated) {
          this.grove.rebuildBeacon(this.context.world);
        }
        if (this.arena.discovered) {
          this.player.yaw = Math.atan2(
            -(ALTAR.x - this.player.spawn.x),
            -(ALTAR.z - this.player.spawn.z),
          );
        }
        this.startPlaying();
      },
      () => this.showMenu(),
    );
    this.overlay.addAction('Voltar à base', () => { this.goHome(); this.startPlaying(); });
  }

  private win(): void {
    this.session?.record('victory', { boss: 'warden' });
    this.rewardBoss(Block.WardenTrophy);
    this.finishFight();
    this.arena.rebuildAltar(this.world);
    this.unlockCacheIsland();
    this.lightVictorySign('warden');
    this.state = 'victory';
    this.sfx.play('victory');
    this.input.releaseLock();
    this.hud.bossBar.hide();
    this.persistSave();

    this.overlay.show(
      {
        title: 'Você venceu!',
        text: this.victoryText(),
        button: 'Voltar à base',
        secondary: 'Continuar explorando',
        showControls: false,
      },
      () => { this.goHome(); this.startPlaying(); },
      () => this.startPlaying(),
    );
  }

  /** Regenerates the world and sends the player back to the surface spawn. */
  private newGame(mode: GameMode, pace: OneBlockPace = 'classic'): void {
    this.mode = mode;
    this.practice = null;
    this.fightCreative = false;
    this.creativePalette = undefined;
    this.tutorialDone = false;
    this.guidance = true;
    this.home = undefined;
    this.fightReturn = null;
    this.buildHistory.clear();
    this.buildLesson = 0;
    this.survival = undefined;
    this.trophies.clear();
    this.builds.load();
    this.pet = null;
    this.petHome = null;
    this.petFollowing = false;
    this.cat = null;
    this.dog = null;
    this.catHome = null;
    this.dogHome = null;
    this.catFollowing = false;
    this.dogFollowing = false;
    this.player.creative = false;
    this.player.health.immune = false;
    this.player.inventory.unlimited = false;
    this.player.gentle = true;
    this.player.edgeProtection = true;
    this.player.flying = false;
    this.player.pitch = 0;
    // Lock first, while the click is still a user gesture. Terrain preload
    // is synchronous and would otherwise make Chrome reject pointer lock.
    this.sfx.resume();
    if (!this.input.coarse) this.input.requestLock();

    this.pendingDeath = false;
    this.elapsed = 0;
    this.trauma = 0;
    this.stepDistance = 0;
    this.saveTimer = 0;
    this.saveSoon = false;
    this.wasInWater = false;
    this.voidFall = false;
    this.deaths = 0;
    this.blocksMined = 0;
    this.hintedConsumable = false;
    this.hintedUpgrade = false;
    this.hintedTorch = false;
    this.hintedBed = false;
    this.hintedPlates = false;
    this.hintedStagger = false;
    this.shownHints.clear();
    this.guideTimer = 0;
    this.player.hammerTier = HammerTier.Wood;
    this.player.plates = PlateTier.None;
    this.viewModel.setTier(HammerTier.Wood);
    this.viewModel.setPlates(PlateTier.None);
    this.viewModel.setHeld(null);

    this.entities.clear();
    this.arena.beginNewRun();
    this.ruin.beginNewRun();
    this.grove.beginNewRun();
    this.particles.clear();
    this.torchLights.clear();
    this.chunks.reset();
    this.seed = (Math.random() * 0x7fffffff) | 0;
    this.world.reseed(this.seed, this.mode);
    this.oneBlock.reset(this.seed, pace);

    this.player.swing = 0;
    this.hud.bossBar.hide();
    this.hud.hideHint();
    this.hud.setObjective(null);
    this.hud.compass.update(false, 0, '');

    this.prepareWorld();
    this.startPlaying();
  }

  private get inEncounter(): boolean {
    return this.arena.active || this.ruin.active || this.grove.active;
  }

  private tryStartFight(): void {
    if (this.player.peaceful) return;
    if (this.inEncounter || !this.world.generator.shrineUnlocked || !this.arena.canSummon(this.player.position)) return;
    this.confirmFight(false);
  }

  private tryStartRuinFight(): void {
    if (this.player.peaceful) return;
    if (this.inEncounter || !this.world.generator.ruinUnlocked || !this.ruin.canSummon(this.player.position)) return;
    this.confirmFight(true);
  }

  private tryStartGroveFight(): void {
    if (this.player.peaceful) return;
    if (this.inEncounter || !this.world.generator.beaconUnlocked || !this.grove.canSummon(this.player.position)) return;
    this.confirmBeaconFight();
  }

  /** Phase changes and the final blow freeze longer than a regular window hit. */
  private watchBossBeats(): void {
    const boss = this.arena.boss ?? this.ruin.boss ?? this.grove.boss;
    const state = boss && !boss.removed ? boss.stateName : null;
    if (state === this.lastBossState) return;
    this.lastBossState = state;
    if (state === 'phaseShift') this.hitStop.trigger(HIT_STOP.phase);
    else if (state === 'dying') this.hitStop.trigger(HIT_STOP.defeat);
  }

  /** After the first wave that lands in a fight, suggest a wall if there is a block to place. */
  private watchWaves(): void {
    if (!this.inEncounter) {
      this.hintedWall = false;
      return;
    }
    if (this.hintedWall || !holdsCoverBlock(this.player.inventory)) return;
    const landed = this.entities.entities.find(entity => (entity instanceof Shockwave || entity instanceof LightBeam) && entity.outcome === 'hit');
    if (!landed) return;
    this.hintedWall = true;
    const text = landed instanceof LightBeam ? BEAM_WALL_HINT : WALL_HINT;
    this.hud.showHint(text, 4.5);
    this.narrator?.say(text);
  }

  private hintStagger(): void {
    this.hintedStagger = true;
    this.hud.showHint('BATA AGORA! O chefão está vulnerável!', 3.4);
  }

  private rememberHint(id: string): void {
    this.shownHints ??= new Set();
    this.shownHints.add(id);
    if (id === 'eat') this.hintedConsumable = true;
    if (id === 'torch') this.hintedTorch = true;
  }

  private inventoryHas(predicate: (id: number) => boolean): boolean {
    for (const slot of this.player.inventory.slots) {
      if (slot.block !== null && slot.count > 0 && predicate(slot.block)) return true;
    }
    for (const [block, count] of this.player.inventory.reserve) {
      if (count > 0 && predicate(block)) return true;
    }
    return false;
  }

  private updateCoach(dt: number): void {
    if (!this.guidance || this.inEncounter || this.practice) {
      this.guideTimer = 0;
      return;
    }
    if (this.hud.hintVisible) {
      this.guideTimer = 0;
      return;
    }
    this.guideTimer += dt;
    if (this.guideTimer < 4) return;
    this.guideTimer = 0;
    const hint = pickGuideHint(
      {
        enabled: this.guidance,
        fighting: false,
        health: this.player.health.current,
        hasHeal: this.inventoryHas(isConsumable),
        mode: this.mode,
        hasDirtOrGrass: this.inventoryHas((id) => id === Block.Dirt || id === Block.Grass),
        hasPlanksOrLog: this.inventoryHas((id) => id === Block.Planks || id === Block.Log),
        hasTorchFuel: this.inventoryHas(isTorchFuel),
        hasTorch: this.inventoryHas((id) => id === Block.Torch),
        platformDone: this.oneBlock.goals.has('platform'),
        shelterDone: this.oneBlock.goals.has('shelter'),
        ruinUnlocked: !this.player.peaceful && (this.mode === 'adventure' || this.oneBlock.ruinUnlocked),
        ruinFound: this.player.peaceful || this.arena.ruinFound,
      },
      this.shownHints,
    );
    if (!hint) return;
    this.rememberHint(hint.id);
    this.hud.showHint(hint.text, 4.2);
    this.narrator?.say(hint.text);
    this.saveSoon = true;
  }

  private deathText(sentinelFight: boolean, groveFight: boolean, voided: boolean): string {
    if (voided && !sentinelFight && !groveFight) {
      return 'Você caiu! Seus itens estão guardados. Renasça e amplie sua ilha.';
    }
    if (sentinelFight) {
      return 'Seus itens continuam com você. Renasça perto e tente o Sentinela de novo quando quiser.';
    }
    if (groveFight) {
      return 'Seus itens continuam com você. Renasça perto e tente o Faroleiro de novo quando quiser.';
    }
    if (this.arena.defeated) {
      return 'Seus itens estão seguros. Renasça para continuar.';
    }
    return 'Seus itens estão seguros. Renasça e escolha quando tentar de novo.';
  }

  private handleLockChange(locked: boolean): void {
    document.getElementById('mouse-prompt')!.classList.toggle('hidden', locked || this.input.coarse || this.state !== 'playing');
    if (locked && this.state !== 'playing') { this.input.releaseLock(); return; }
    if (!locked && this.state === 'playing' && !this.input.coarse) this.pause();
  }

  /** Mouse play waits for pointer lock. Touch play starts immediately. */
  private get handsOn(): boolean {
    return this.input.locked || this.input.coarse;
  }

  private tick(dt: number): void {
    if (this.state === 'playing') {
      if (this.handsOn) this.updateWorld(dt);
      else if (this.input.wasPressed('Escape')) this.pause();
    }
    this.touchRoot?.classList.toggle('hidden', !(this.input.coarse && this.state === 'playing'));

    this.sfx.setMusic(musicTheme(this.state === 'playing' && this.handsOn, this.inEncounter));
    this.sfx.updateMusic();
    this.updateAtmosphere(dt);
    if (this.state === 'playing' && this.together?.role !== 'solo') {
      this.together.sendPose(this.localPose());
      this.remote.tick(dt);
    }
    this.renderer.render(this.scene, this.camera);
    this.viewModel.render(this.renderer, this.scene);
    this.input.endFrame();
  }

  private updateWorld(dt: number): void {
    if (this.input.wasPressed('Escape')) { this.pause(); return; }
    if (this.input.wasPressed('KeyB') && !this.practice) { this.openCatalog(); return; }
    if (this.input.wasPressed('KeyC') && !this.player.creative && !this.inEncounter && !this.practice) { this.showRecipes(); return; }
    if (this.input.wasPressed('KeyH')) { this.showHelp(); return; }
    if (this.input.wasPressed('KeyP')) {
      this.palette.setMode(!this.palette.mode);
      this.palette.onChange?.();
      return;
    }
    if (this.input.wasPressed('KeyV')) this.cycleCameraView();
    if (this.input.wasPressed('KeyZ')) this.undoBuild(this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight'));
    if (this.input.wasPressed('KeyY')) this.undoBuild(true);
    this.elapsed += dt;
    this.session?.observe({
      dt,
      playing: this.state === 'playing',
      locked: this.input.locked,
      moving: isMoving(this.input),
      looking: this.input.mouseDX !== 0 || this.input.mouseDY !== 0,
      fps: this.loop.fps,
    });

    this.handleHotbarInput();
    const toss = this.tossHold.update(this.input.isDown('KeyQ') && !this.practice, dt);
    if (toss === 'fire') this.interaction.tossSelected();
    else if (toss === 'tap') this.hud.showHint('Segure Q para soltar um bloco', 2);
    if (this.input.wasPressed('F3')) this.hud.debug.toggle();

    this.player.health.immune = this.player.peaceful || this.player.creative || this.practice !== null;
    this.interaction.paintMode = this.palette.mode;
    this.interaction.bucketMode = this.palette.bucket;
    this.interaction.paintBlock = this.palette.color;
    this.oneBlock.gentle = this.player.gentle;
    if (this.mode === 'oneblock') this.oneBlock.update(dt, this.world, this.entities, this.player);
    this.controller.look(this.input);
    this.controller.update(dt, this.input);
    if (this.mode === 'oneblock' && !this.player.flying && this.player.position.y < VOID_KILL_Y) {
      if (this.player.peaceful) {
        this.player.respawn();
        this.player.flying = false;
        this.hud.showHint('O coelhinho trouxe você de volta para a ilha.', 2.6);
      } else {
        this.voidFall = true;
        this.player.health.damage(this.player.health.max, { bypassInvulnerability: true });
      }
    }
    const allowCombat = !this.player.peaceful || this.inEncounter || this.practice !== null;
    if (allowCombat) this.combat.update(dt, this.input);
    const building = !this.practice || this.practice.stage === 'wall';
    this.interaction.previewEnabled = !this.inEncounter && building;
    const interaction = this.sharing(this.palette.mode ? 'paint' : 'place', () => (
      building ? this.interaction.update(dt, this.input, allowCombat && this.combat.aimed !== null) : { brokeBlock: false, brokenBlock: undefined }
    ));
    const nextSky = this.sky.step(dt);
    this.noteSky(nextSky);
    this.carrotClock += dt;
    if (this.carrotClock >= this.sky.carrotEvery()) {
      this.carrotClock = 0;
      growCarrotsNear(this.world, this.player.position.x, this.player.position.y, this.player.position.z);
    }
    if (this.state !== 'playing') return;
    if (interaction.brokeBlock) {
      this.blocksMined += 1;
      this.session?.record('block_removed', { block: sessionBlockName(interaction.brokenBlock) });
      if (this.buildLesson === 2) {
        this.buildLesson = 0;
        this.tutorialDone = true;
        this.saveSoon = true;
        this.session?.record('lesson', { step: 'done' });
        this.hud.showHint('Muito bem! Você já sabe escolher, colocar e remover blocos.', 5);
      }
    }

    this.context.dt = dt;
    this.context.elapsed = this.elapsed;
    if (!this.hitStop.update(dt)) {
      this.entities.update(this.context);
      this.watchBossBeats();
      this.watchWaves();
    }
    if (this.state !== 'playing') return;
    this.arena.update();
    this.ruin.update();
    this.grove.update();
    this.tendPet();
    this.tendVillage();
    const settled = this.builds.update(this.world, dt);
    if (settled) this.celebrateBuild(settled);
    if (this.world.generator.shrineUnlocked && !this.player.creative) this.arena.tryDiscover(this.player);
    this.tryDiscoverRuin();
    this.tryClaimCache();

    this.player.health.update(dt);
    this.chunks.update(this.player.position.x, this.player.position.z);
    this.particles.update(dt);
    this.torchLights.update(
      this.world,
      this.player.position.x,
      this.player.position.y + 1.2,
      this.player.position.z,
    );

    this.applyShake(dt);
    this.updateFootsteps(dt);
    // Fly mode must not drive the walk sway, or the pickaxe looks like footsteps.
    const walkSpeed = this.player.flying
      ? 0
      : Math.hypot(this.player.velocity.x, this.player.velocity.z);
    // Combat is skipped in a peaceful world, but mining still starts a swing.
    this.player.advanceSwing(dt);
    this.viewModel.setTier(this.player.hammerTier);
    this.viewModel.setFirstPerson(this.controller.view === CameraView.First);
    this.viewModel.update(dt, this.player.swing, SWING_DURATION, this.reducedMotion ? 0 : walkSpeed);
    this.playerModel.setVisible(this.controller.view !== CameraView.First);
    this.playerModel.setTier(this.player.hammerTier);
    this.playerModel.setPlates(this.player.plates);
    this.playerModel.update(dt, {
      x: this.player.position.x,
      y: this.player.position.y,
      z: this.player.position.z,
      yaw: this.player.yaw,
      moving: walkSpeed > 0.4 && this.player.body.onGround && !this.player.flying,
      speed: walkSpeed,
      swing: this.player.swing,
      swingDuration: SWING_DURATION,
      reducedMotion: this.reducedMotion,
    });
    this.updateHud(dt);
    this.updateCoach(dt);
    this.updateSave(dt);

    if (this.pendingDeath) {
      this.die();
      // Voxel writes from reset land after the regular remesh; flush them now
      // so the restored altar is visible on the death screen.
      this.chunks.update(this.player.position.x, this.player.position.z);
    }
  }

  private handleHotbarInput(): void {
    for (let i = 0; i < 9; i++) {
      if (this.input.wasPressed(`Digit${i + 1}`)) this.player.inventory.select(i);
    }
    if (this.input.wheelDelta !== 0) this.player.inventory.cycle(this.input.wheelDelta);
  }

  private updateHud(dt: number): void {
    this.hud.touch = this.touchCopy;
    this.hud.update(
      dt,
      this.player.inventory,
      this.player.health.current,
      this.player.hammerTier,
      this.player.plates,
    );
    this.viewModel.setPlates(this.player.plates);
    this.hud.setSeed(this.seed);
    setText('carrot-count', `🥕 ${this.player.inventory.count(Block.Carrot)}`);
    document.getElementById('play-tips')?.classList.toggle(
      'hidden',
      !(this.tipsOpen && this.player.peaceful && this.state === 'playing' && !this.inEncounter && !this.practice),
    );
    const oneBlockMark = this.player.peaceful
      ? `${this.oneBlock.label} · ilha para pintar`
      : !this.oneBlock.ruinUnlocked
      ? `Ruína: ${this.oneBlock.broken}/${this.oneBlock.ruinAt}`
      : !this.oneBlock.shrineUnlocked
        ? `Santuário: ${this.oneBlock.broken}/${this.oneBlock.shrineAt}`
        : !this.oneBlock.beaconUnlocked
          ? `Farol: ${this.oneBlock.broken}/${this.oneBlock.beaconAt}`
          : 'Ilhas liberadas';
    const fighting = this.inEncounter || Boolean(this.practice);
    const chrome = hudChrome({
      mode: this.mode,
      creative: this.player.creative,
      flying: this.player.flying,
      fighting,
      tutorialDone: this.tutorialDone,
      coarse: this.touchCopy,
      elapsed: this.elapsed,
      oneBlockMark: `${this.oneBlock.label} · ${oneBlockMark}`,
    });
    this.hud.setPhase(chrome.phase);
    const lesson = fighting ? 0 : this.buildLesson;
    updateBuildLesson(lesson, this.touchCopy);
    if (lesson !== this.spokenLesson) {
      this.spokenLesson = lesson;
      if (lesson) this.narrator?.say(lessonCaption(lesson, this.touchCopy), 0);
    }
    setText('flight-status', chrome.flight);
    setText('play-help', chrome.playHelp);
    const held = this.player.inventory.selectedSlot;
    const heldBlock = held.count > 0 ? held.block : null;
    this.viewModel.setHeld(heldBlock);
    this.playerModel.setHeld(heldBlock);

    const boss = this.arena.boss ?? this.ruin.boss ?? this.grove.boss;
    if (boss && !boss.removed) {
      this.hud.bossBar.update(boss.health?.fraction ?? 0);
      this.hud.bossBar.setVulnerable(boss.stateName === 'stagger');
    } else if (this.arena.defeated || this.ruin.defeated) {
      if (!this.inEncounter) this.hud.bossBar.hide();
    }

    this.updateCrosshair();
    this.updateGuide();

    this.hud.debug.update(dt, () => this.debugLines());
  }

  private applySettings(settings: StoredSettings): void {
    this.sfx.setVolume(settings.volume);
    this.sfx.setMuted(settings.muted);
    this.sfx.musicEnabled = settings.music;
    this.narrator.enabled = settings.narrator;
    this.narrator.muted = settings.muted;
    this.narrator.volume = Math.min(1, settings.volume * 2);
    if (!settings.narrator || settings.muted) this.narrator.stop();
    this.controller.lookScale = settings.sensitivity;
    this.quality = settings.quality;
    this.reducedMotion = this.controller.reducedMotion = settings.reducedMotion;
    this.hud.reducedEffects = settings.reducedEffects;
    const quality = QUALITY[settings.quality];
    this.chunks.setRenderDistance(quality.distance);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatio));
    this.particles.density = settings.reducedEffects ? Math.min(.2, quality.particles) : quality.particles;
    this.torchLights.limit = quality.lights;
    document.documentElement.classList.toggle('calm-effects', settings.reducedMotion || settings.reducedEffects);
    this.resize();
  }

  private updateCrosshair(): void {
    const fighting = this.inEncounter || Boolean(this.practice);
    const target = this.interaction.target;
    const aimingCore = this.mode === 'oneblock' && target !== null && isOneBlockCell(target.x, target.y, target.z);
    const boss = this.arena.boss ?? this.ruin.boss ?? this.grove.boss;
    let incoming = false, beam = false, sheltered = false;
    for (const entity of this.entities.entities) {
      if (!(entity instanceof Shockwave || entity instanceof LightBeam) || !entity.approaching(this.player.position)) continue;
      if (entity.shelters(this.world, this.player.position)) sheltered = true;
      else if (entity instanceof LightBeam) beam = true;
      else incoming = true;
    }
    const cue = combatCue(boss && !boss.removed ? boss.stateName : undefined, this.practice?.stage, incoming, sheltered, beam);
    const line = spokenCue(cue);
    if (line !== this.spokenFightCue) {
      this.spokenFightCue = line;
      this.narrator?.say(line, FIGHT_CUE_REPEAT_SECONDS);
    }
    const showCue = (next: Parameters<typeof showActionCue>[0]): void => {
      showActionCue(next && this.touchCopy ? cueForTouch(next) : next);
    };
    if (cue) showCue(cue);
    else if (this.controller.edgeBlocked) showCue({ icon: '✋', key: 'Espaço', text: 'Proteção de borda: queda à frente', kind: 'warning' });
    else if (this.interaction.placementHint) showCue({ icon: '!', key: '', text: this.interaction.placementHint, kind: 'warning' });
    else if (this.buildLesson) showCue(null);
    else if (!this.player.peaceful && this.combat.aimed) showCue({ icon: '🔨', key: 'Esquerdo', text: 'Bater', kind: 'attack' });
    else if (!this.player.peaceful && (this.interaction.aimingAltar || this.interaction.aimingStatue || this.interaction.aimingBeacon)) showCue({ icon: '👑', key: 'Direito', text: 'Visitar chefão', kind: 'build' });
    else if (this.palette.mode && target) showCue({ icon: '🎨', key: 'Direito', text: 'Pintar este bloco', kind: 'build' });
    else if (isGoldenCarrot(this.player.inventory.selectedSlot.block ?? -1)) showCue({ icon: '✨', key: 'Direito', text: 'Dar ao coelhinho', kind: 'build' });
    else if (isCarrotItem(this.player.inventory.selectedSlot.block ?? -1)) showCue({ icon: '🥕', key: 'Direito', text: 'Plantar ou dar ao coelhinho', kind: 'build' });
    else if (this.interaction.aimingBed) showCue({ icon: '☾', key: 'Direito', text: 'Descansar', kind: 'build' });
    else if (this.interaction.aimingChest) showCue({ icon: '📦', key: 'Direito', text: 'Abrir baú', kind: 'build' });
    else if (this.interaction.holdingConsumable) showCue({ icon: '♥', key: 'Direito', text: 'Comer', kind: 'build' });
    else if (aimingCore) showCue({ icon: '🔨', key: 'Esquerdo', text: 'Segure para pegar blocos', kind: 'build' });
    else if (this.interaction.holdingTorchFuel || this.interaction.holdingUpgradeOre) showCue({ icon: '🔨', key: 'C', text: 'Criar itens', kind: 'build' });
    else if (target) showCue({ icon: '🧱', key: 'Direito', text: 'Colocar · esquerdo remove', kind: 'build' });
    else showCue(null);
    if (this.combat.aimed) this.hud.setCrosshair('attack');
    else if (fighting) this.hud.setCrosshair('idle');
    else if (this.interaction.aimingAltar || this.interaction.aimingStatue || this.interaction.aimingBeacon) this.hud.setCrosshair('altar');
    else if (this.interaction.holdingConsumable) this.hud.setCrosshair('heal');
    else if (this.interaction.holdingUpgradeOre) this.hud.setCrosshair('smith');
    else if (this.interaction.aimingBed) this.hud.setCrosshair('rest');
    else if (this.interaction.aimingChest) this.hud.setCrosshair('craft');
    else if (this.interaction.holdingTorchFuel) this.hud.setCrosshair('craft');
    else if (this.interaction.holdingBedMaterial && !this.interaction.target) this.hud.setCrosshair('craft');
    else if (this.interaction.target) this.hud.setCrosshair('block');
    else this.hud.setCrosshair('idle');
  }

  private updateGuide(): void {
    const position = this.player.position;
    if (this.practice) { this.setGuideObjective(null); this.hud.compass.update(false,0,''); return; }
    if (this.player.peaceful && !this.inEncounter) {
      const text = this.palette.mode ? 'Escolha uma cor e pinte o bloco' : 'Pinte, construa e dê cenoura ao coelhinho';
      this.setGuideObjective(this.guidance ? text : null);
      this.hud.compass.update(false, 0, '');
      return;
    }
    if (this.player.creative && !this.inEncounter) {
      this.setGuideObjective(this.guidance ? (this.touchCopy ? 'Construa do seu jeito' : 'Construa do seu jeito · Esc: sua base e chefões') : null);
      this.hud.compass.update(false, 0, '');
      return;
    }
    if (!this.guidance && !this.inEncounter) {
      this.setGuideObjective(this.touchCopy ? 'Construa do seu jeito' : 'Construa do seu jeito · B: blocos e mochila');
      this.hud.compass.update(false, 0, '');
      return;
    }

    if (this.inEncounter) {
      this.setGuideObjective(null);
      this.hud.compass.update(false, 0, '');
      return;
    }

    if ((this.mode === 'adventure' || this.oneBlock.ruinUnlocked) && !this.ruin.defeated && this.arena.guideStage(position) === 'surface') {
      this.setGuideObjective(
        this.arena.ruinFound ? 'Botão direito na estátua: enfrentar o Sentinela' : 'Encontre o Sentinela: siga a bússola ou use Visitar no menu',
      );
      this.pointCompass(position, RUIN_STATUE.x + 0.5, position.y, RUIN_STATUE.z + 0.5);
      return;
    }

    if ((this.mode === 'adventure' || this.oneBlock.beaconUnlocked) && this.ruin.defeated && this.arena.defeated && !this.grove.defeated) {
      this.setGuideObjective('O farol está ao sul. Botão direito na luz para enfrentar o Faroleiro');
      this.pointCompass(position, GROVE.x + 0.5, position.y, GROVE.z + 0.5);
      return;
    }

    if (this.mode === 'adventure' || this.oneBlock.shrineUnlocked || this.arena.defeated) {
      this.setGuideObjective(this.arena.objectiveText(position));
      const target = this.arena.guideTarget(position);
      if (!target) {
        this.hud.compass.update(false, 0, '');
        return;
      }
      this.pointCompass(position, target.x, target.y, target.z);
      return;
    }

    this.setGuideObjective('Quebre o bloco infinito');
    this.hud.compass.update(false, 0, '');
  }

  private pointCompass(position: { x: number; y: number; z: number }, x: number, y: number, z: number): void {
    const dx = x - position.x;
    const dz = z - position.z;
    const targetYaw = Math.atan2(-dx, -dz);
    const relative = wrapAngle(targetYaw - this.player.yaw);
    const horizontal = Math.round(Math.hypot(dx, dz));
    const depth = Math.round(position.y - y);
    const depthText =
      depth > 2 ? `${depth} abaixo` : depth < -2 ? `${-depth} acima` : 'mesma altura';

    this.hud.compass.update(true, relative, `${horizontal}m · ${depthText}`);
  }

  private debugLines(): string[] {
    const position = this.player.position;
    const boss = this.arena.boss;

    return [
      `fps      ${this.loop.fps.toFixed(0)}`,
      `pos      ${position.x.toFixed(1)} ${position.y.toFixed(1)} ${position.z.toFixed(1)}`,
      `chunk    ${Math.floor(position.x / 16)} ${Math.floor(position.z / 16)}`,
      `chunks   ${this.chunks.loadedChunks} loaded`,
      `mesh     ${this.chunks.activeJobs} active / ${this.chunks.queuedJobs} queued`,
      `draws    ${this.renderer.info.render.calls}`,
      `tris     ${this.renderer.info.render.triangles}`,
      `entities ${this.entities.entities.length}`,
      `boss     ${boss ? `${boss.stateName} p${boss.phase + 1}` : 'dormant'}`,
      `ruin     ${this.ruin.boss ? `${this.ruin.boss.stateName} p${this.ruin.boss.phase + 1}` : this.ruin.defeated ? 'fallen' : 'dormant'}`,
      `hammer   ${HAMMER[this.player.hammerTier].name}${this.player.plates !== PlateTier.None ? ` + ${PLATES[this.player.plates].name}` : ''}`,
      `seed     ${this.seed}`,
      `phase    ${this.oneBlock.label} (${this.oneBlock.broken})`,
      `ground   ${this.player.body.onGround ? 'yes' : 'no'}${this.player.flying ? ' (flying)' : ''}`,
    ];
  }

  private updateFootsteps(dt: number): void {
    if (this.player.flying) return;

    const swimming = this.player.swimming;
    if (!swimming && !this.player.body.onGround) return;

    const speed = Math.hypot(
      this.player.velocity.x,
      swimming ? this.player.velocity.y : 0,
      this.player.velocity.z,
    );
    this.stepDistance += speed * dt;
    const stride = swimming ? STEP_DISTANCE * 1.15 : STEP_DISTANCE;
    if (this.stepDistance < stride) return;

    this.stepDistance = 0;
    this.sfx.play(swimming ? 'splash' : 'step');
  }

  private shake(intensity: number): void {
    this.trauma = clamp(this.trauma + intensity, 0, 1);
  }

  private applyShake(dt: number): void {
    if (this.reducedMotion) { this.trauma = 0; return; }
    if (this.trauma <= 0) return;

    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    const amount = this.trauma * this.trauma;

    this.camera.position.x += (Math.random() - 0.5) * amount * 0.9;
    this.camera.position.y += (Math.random() - 0.5) * amount * 0.9;
    this.camera.rotation.z += (Math.random() - 0.5) * amount * 0.12;
  }

  /** Blends light and fog toward pitch black as the camera descends. */
  private updateAtmosphere(dt: number): void {
    const t = clamp((this.camera.position.y - UNDERGROUND_Y) / 26, 0, 1);
    const outdoors = this.sky.mood === 'rain' ? 0x8ea4b8 : SKY_COLOR;
    this.skyColor.setHex(outdoors);
    this.blendedColor.copy(this.caveColor).lerp(this.skyColor, t);

    const submerged = this.eyeInWater();
    if (submerged) this.blendedColor.copy(this.waterColor);

    this.fog.color.copy(this.blendedColor);
    (this.scene.background as THREE.Color).copy(this.blendedColor);
    this.fog.near = submerged ? 1.4 : 16 + t * 36;
    this.fog.far = submerged ? 16 : 90 + t * 80;
    const rainDim = this.sky.mood === 'rain' ? 0.72 : 1;
    this.sunLight.intensity = (submerged ? 0.18 : 0.1 + t * 0.95) * rainDim;
    this.skyLight.intensity = (submerged ? 0.28 : 0.42 + t * 0.73) * rainDim;
    this.skyShow?.update(this.camera.position, this.player.yaw, this.sky.mood, dt);

    this.lamp.position.copy(this.camera.position);
    this.lamp.intensity = submerged ? 22 : 34 * (1 - t);
    this.lamp.color.setHex(submerged ? 0x7ec8ff : 0xffd7a3);

    const fighting = this.inEncounter ? 1 : 0;
    const drown = submerged ? 0.35 : 1;
    this.sfx.setAmbience(
      t * (1 - fighting * 0.35) * drown,
      (1 - t) * (1 - fighting * 0.2) * drown,
      fighting,
    );
    this.hud.setUnderwater(submerged);

    const sprinting = this.state === 'playing' && this.player.sprinting && !this.player.swimming && !this.player.flying;
    const targetFov = sprinting && !this.reducedMotion ? SPRINT_FOV : BASE_FOV;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = damp(this.camera.fov, targetFov, 10, dt);
      this.camera.updateProjectionMatrix();
    }

    this.updateWaterEntry();
  }

  private eyeInWater(): boolean {
    this.player.getEyePosition(this.eyeScratch);
    return isWater(
      this.world.getBlock(
        Math.floor(this.eyeScratch.x),
        Math.floor(this.eyeScratch.y),
        Math.floor(this.eyeScratch.z),
      ),
    );
  }

  private updateWaterEntry(): void {
    const inWater = this.player.swimming || this.eyeInWater();
    if (inWater && !this.wasInWater) {
      this.sfx.play('splash');
      this.particles.burst(this.camera.position, {
        count: 14,
        color: 0x7eb6e8,
        speed: 2.2,
        spread: 0.45,
        life: 0.45,
        gravity: 8,
        upwardBias: 0.2,
      });
    }
    this.wasInWater = inWater;
  }

  private tryDiscoverRuin(): void {
    if (this.player.peaceful) return;
    if (this.ruin.active || this.arena.active || this.practice) return;
    if (this.mode === 'oneblock' && !this.oneBlock.ruinUnlocked) return;
    if (!this.arena.tryDiscoverRuin(this.player.position)) return;
    this.hud.showHint('Você encontrou o Sentinela! Botão direito na estátua para escolher a luta', 4.2);
    this.saveSoon = true;
  }

  private tryClaimCache(): void {
    if (!this.world.generator.cacheUnlocked) return;
    if (!this.arena.tryClaim(this.player.position)) return;

    this.player.setSpawn(this.player.position.x, this.player.position.y, this.player.position.z);
    const leftovers =
      this.player.inventory.add(Block.Mushroom, 6) +
      this.player.inventory.add(Block.CrystalOre, 2) +
      this.player.inventory.add(Block.Torch, 8) +
      this.player.inventory.add(Block.GoldOre, 3);

    this.sfx.play('summon');
    this.player.getEyePosition(this.eyeScratch);
    this.particles.burst(this.eyeScratch, {
      count: 18,
      color: 0xffe08a,
      speed: 2.4,
      spread: 0.55,
      life: 0.55,
      gravity: 6,
    });
    this.hud.showHint(
      leftovers > 0
        ? 'Recompensa guardada na mochila. Você vai renascer aqui.'
        : 'Você encontrou materiais! Vai renascer aqui.',
      4.5,
    );
    this.saveSoon = true;
  }

  private updateSave(dt: number): void {
    this.saveTimer += dt;
    if ((this.saveSoon && this.saveTimer >= 1) || this.saveTimer >= AUTOSAVE_INTERVAL) {
      this.saveSoon = false;
      this.saveTimer = 0;
      this.persistSave();
    }
  }

  private persistSave(options: { atSpawn?: boolean } = {}): void {
    if (this.together?.role === 'guest') {
      const status = document.getElementById('save-status');
      if (status) status.textContent = 'O anfitrião guarda o mundo neste navegador';
      return;
    }
    if (this.player.dead && !options.atSpawn) return;
    const ok = saveRun(this.snapshotRun(options.atSpawn === true));
    this.session?.record('save', { ok });
    document.getElementById('save-status')!.textContent = ok ? '✓ Mundo salvo neste navegador' : '⚠ Não foi possível salvar. Exporte seu mundo pelo menu.';
  }

  private snapshotRun(atSpawn: boolean): SavedRun {
    const returnTo = this.fightReturn;
    const position = returnTo?.position ?? (atSpawn ? this.player.spawn : this.player.position);
    const spawn = returnTo?.spawn ?? this.player.spawn;
    const palette = this.fightCreative && this.creativePalette ? this.creativePalette : this.inventorySnapshot();
    return {
      version: SAVE_VERSION,
      updatedAt: Date.now(),
      home: this.home,
      guidance: this.guidance,
      tutorialDone: this.tutorialDone,
      creativePalette: this.player.creative ? this.inventorySnapshot() : this.creativePalette,
      creative: this.player.creative || this.fightCreative,
      gentle: this.player.gentle,
      edgeProtection: this.player.edgeProtection,
      reserve: palette.reserve,
      survival: this.fightCreative ? this.inventorySnapshot() : this.survival,
      trophies: [...this.trophies],
      builds: [...(this.builds?.found ?? [])],
      pet: this.petHome ? { ...this.petHome, following: this.petFollowing } : undefined,
      friends: [
        ...(this.catHome ? [{ kind: 'cat' as const, ...this.catHome, following: this.catFollowing }] : []),
        ...(this.dogHome ? [{ kind: 'dog' as const, ...this.dogHome, following: this.dogFollowing }] : []),
      ],
      mode: this.mode,
      seed: this.seed,
      elapsed: this.elapsed,
      deaths: this.deaths,
      blocksMined: this.blocksMined,
      hintedConsumable: this.hintedConsumable,
      hintedUpgrade: this.hintedUpgrade,
      hintedTorch: this.hintedTorch,
      hintedBed: this.hintedBed,
      hintedPlates: this.hintedPlates,
      hintedStagger: this.hintedStagger,
      shownHints: [...(this.shownHints ?? [])],
      player: {
        flying: returnTo?.flying ?? this.player.flying,
        x: position.x,
        y: position.y,
        z: position.z,
        yaw: returnTo?.yaw ?? this.player.yaw,
        pitch: returnTo?.pitch ?? (atSpawn ? 0 : this.player.pitch),
        spawnX: spawn.x,
        spawnY: spawn.y,
        spawnZ: spawn.z,
        health: atSpawn ? this.player.health.max : this.player.health.current,
        hammer: this.player.hammerTier,
        plates: this.player.plates,
        selected: palette.selected,
        slots: palette.slots.map((slot) => ({
          block: slot.block,
          count: slot.count,
        })),
      },
      arena: {
        defeated: this.arena.defeated,
        discovered: this.arena.discovered,
        cacheClaimed: this.arena.cacheClaimed,
        ruinFound: this.arena.ruinFound,
        ruinDefeated: this.ruin.defeated,
        beaconDefeated: this.grove.defeated,
      },
      oneBlock: this.oneBlock.snapshot(),
      edits: this.world.exportEdits(),
    };
  }

  private applySave(save: SavedRun): void {
    this.session?.record('loaded');
    const onEdit = this.world.onEdit;
    this.world.onEdit = null;

    this.practice = null;
    this.fightCreative = false;
    this.fightReturn = null;
    this.buildHistory.clear();
    this.buildLesson = 0;
    this.hud.hideHint();
    this.hud.setObjective(null);
    this.hud.compass.update(false, 0, '');
    this.player.creative = save.creative === true && save.mode === 'adventure';
    this.player.gentle = save.gentle !== false;
    this.player.edgeProtection = save.edgeProtection !== false;
    this.player.health.immune = Boolean(this.player.peaceful) || this.player.creative;
    this.player.inventory.unlimited = this.player.creative;
    this.survival = save.survival;
    this.creativePalette = save.creativePalette;
    this.guidance = save.guidance !== false;
    this.tutorialDone = save.tutorialDone === true;
    this.home = save.home ?? { x: save.player.spawnX, y: save.player.spawnY, z: save.player.spawnZ };
    this.trophies.clear();
    for (const id of save.trophies ?? []) this.trophies.add(id);
    this.builds?.load(save.builds);
    this.pet = null;
    this.cat = null;
    this.dog = null;
    this.petHome = save.pet ? { x: save.pet.x, y: save.pet.y, z: save.pet.z } : null;
    this.petFollowing = save.pet?.following === true;
    this.catHome = null;
    this.dogHome = null;
    this.catFollowing = false;
    this.dogFollowing = false;
    for (const friend of save.friends ?? []) {
      const home = { x: friend.x, y: friend.y, z: friend.z };
      if (friend.kind === 'cat') {
        this.catHome = home;
        this.catFollowing = friend.following;
      } else {
        this.dogHome = home;
        this.dogFollowing = friend.following;
      }
    }
    this.mode = save.mode;
    this.pendingDeath = false;
    this.saveSoon = false;
    this.saveTimer = 0;
    this.hud.bossBar.hide();
    this.seed = save.seed;
    this.elapsed = save.elapsed;
    this.deaths = save.deaths;
    this.blocksMined = save.blocksMined;
    this.hintedConsumable = save.hintedConsumable;
    this.hintedUpgrade = save.hintedUpgrade;
    this.hintedTorch = save.hintedTorch;
    this.hintedBed = save.hintedBed === true;
    this.hintedPlates = save.hintedPlates === true;
    this.hintedStagger = save.hintedStagger === true;
    this.shownHints ??= new Set();
    this.shownHints.clear();
    for (const id of shownFromSave(save)) this.shownHints.add(id);
    this.guideTimer = 0;

    this.entities.clear();
    this.arena.beginNewRun();
    this.ruin.beginNewRun();
    this.grove.beginNewRun();
    this.arena.defeated = save.arena.defeated;
    this.arena.discovered = save.arena.discovered;
    this.arena.cacheClaimed = save.arena.cacheClaimed === true;
    this.arena.ruinFound = save.arena.ruinFound === true;
    this.ruin.defeated = save.arena.ruinDefeated === true;
    this.grove.defeated = save.arena.beaconDefeated === true;
    this.particles.clear();
    this.torchLights.clear();
    this.chunks.reset();
    this.world.reseed(save.seed, this.mode);
    this.oneBlock.reset(save.seed);
    this.oneBlock.load(save.oneBlock);
    this.syncGeneratorUnlocks();
    this.world.importEdits(save.edits);

    this.player.inventory.load(save.player.slots, save.player.selected);
    for (const slot of save.reserve ?? []) if (slot.block !== null) this.player.inventory.reserve.set(slot.block, slot.count);
    this.player.hammerTier = save.player.hammer;
    this.player.plates = save.player.plates ?? (save.player.plated ? PlateTier.Iron : PlateTier.None);
    this.viewModel.setTier(save.player.hammer);
    this.viewModel.setPlates(this.player.plates);
    this.player.setSpawn(save.player.spawnX, save.player.spawnY, save.player.spawnZ);
    this.player.position.set(save.player.x, save.player.y, save.player.z);
    this.player.velocity.set(0, 0, 0);
    this.player.body.fallPeak = save.player.y;
    this.player.body.onGround = false;
    this.player.health.setCurrent(Math.max(1, save.player.health));
    this.player.yaw = save.player.yaw;
    this.player.pitch = save.player.pitch;
    this.player.flying = false;
    this.player.swing = 0;

    this.chunks.preloadSpawn(save.player.x, save.player.z);
    if (this.world.generator.shrineUnlocked && !this.arena.defeated) this.arena.rebuildAltar(this.world);
    if (this.world.generator.ruinUnlocked && !this.ruin.defeated) this.ruin.rebuildStatue(this.world);
    if (this.mode === 'oneblock') {
      this.world.ensureChunk(0, 0);
      if (!isSolid(this.world.getBlock(0, ISLAND_Y, 0))) this.world.setBlock(0, ISLAND_Y, 0, Block.Dirt);
    }
    this.player.health.invulnerability = 5;
    if (this.player.creative) this.player.flying = save.player.flying !== false;
    if (this.player.position.y < 0 || this.player.body.intersectsWorld(this.world)) {
      this.ensureSafeSpawn();
      this.player.respawn();
    }
    this.controller.update(0.0001, this.input);
    this.world.onEdit = onEdit;
    this.ensureBunny();
  }

  private currentRun(): RunRecord {
    return {
      elapsed: this.elapsed,
      deaths: this.deaths,
      hammer: this.player.hammerTier,
      plates: this.player.plates,
      blocksMined: this.blocksMined,
    };
  }

  private victoryText(): string {
    const run = this.currentRun();
    const { best, isNewBest } = recordRun(run, `${this.mode}-${this.player.gentle ? 'gentle' : 'normal'}`);
    const lines = [
      `Você venceu o Guardião! ${VICTORY_SIGN_TEXT.warden} Seu troféu está nos materiais. Decore sua base!`,
      '',
      formatRunLine(run),
    ];
    if (isNewBest) lines.push('Novo recorde');
    else lines.push(`Recorde: ${formatRunLine(best)}`);
    return lines.join('\n');
  }

  private inventorySnapshot(): NonNullable<SavedRun['survival']> {
    return { slots: this.player.inventory.slots.map(s => ({ ...s })), selected: this.player.inventory.selected, reserve: this.reserveSnapshot() };
  }

  private reserveSnapshot(): Array<{ block: number; count: number }> {
    return [...this.player.inventory.reserve].map(([block, count]) => ({ block, count }));
  }

  private setCreative(enabled: boolean): void {
    if (this.mode !== 'adventure' || this.player.creative === enabled) return;
    if (enabled) {
      this.survival = this.inventorySnapshot();
      this.player.inventory.clear();
      if (this.creativePalette) {
        this.player.inventory.load(this.creativePalette.slots, this.creativePalette.selected);
        for (const slot of this.creativePalette.reserve) if (slot.block !== null) this.player.inventory.reserve.set(slot.block, slot.count);
      } else for (const block of [Block.Planks, Block.Cobblestone, Block.Glowstone, Block.Log, Block.Leaves, Block.Bed, Block.Carrot]) this.player.inventory.add(block, block === Block.Carrot ? 16 : 64);
      this.player.health.reset();
      if (!this.player.inventory.count(Block.Carrot)) this.player.inventory.add(Block.Carrot, 16);
    } else {
      this.creativePalette = this.inventorySnapshot();
      const saved = this.survival;
      this.player.inventory.clear();
      if (saved) {
        this.player.inventory.load(saved.slots, saved.selected);
        for (const slot of saved.reserve) if (slot.block !== null) this.player.inventory.reserve.set(slot.block, slot.count);
      }
      this.survival = undefined;
      this.player.flying = false;
      this.player.body.fallPeak = this.player.position.y;
      this.player.health.invulnerability = 5;
    }
    this.player.creative = enabled;
    this.player.inventory.unlimited = enabled;
    this.player.health.immune = Boolean(this.player.peaceful) || enabled;
  }

  private chooseStyle(mode: GameMode): void {
    if (mode === 'oneblock') {
      this.newGame(mode, 'quick');
      return;
    }
    this.overlay.show({ title: 'Como quer brincar?', text: 'Construção livre: blocos sem fim e voo. Explorar: pegue terra, madeira e cenouras. Dá para pintar nos dois.', button: 'Construção livre ∞', secondary: 'Explorar', showControls: false },
      () => this.startQuickBuild(), () => this.newGame(mode));
    this.overlay.setBackAction(() => this.showModeMenu(mode));
  }

  private confirmClassicOneBlock(): void {
    const replacing = loadSave('oneblock') ? ' Isso substitui a ilha atual.' : '';
    this.overlay.show({ title: 'Ilha devagar', text: `Uma ilha maior para construir com calma.${replacing}`, button: 'Criar partida', secondary: 'Voltar', showControls: false },
      () => this.newGame('oneblock', 'classic'), () => this.showWorldOptions('oneblock'));
  }

  private cycleCameraView(fromMenu = false): void {
    this.controller.cycleView();
    const firstPerson = this.controller.view === CameraView.First;
    this.viewModel.setFirstPerson(firstPerson);
    this.playerModel.setVisible(!firstPerson);
    if (fromMenu) {
      this.state = 'playing';
      this.pause();
      return;
    }
    this.hud.showHint(this.cameraViewDescription(), 2.4);
  }

  private cameraViewDescription(): string {
    if (this.controller.view === CameraView.Back) return 'Por trás: veja a armadura';
    return 'Primeira pessoa';
  }

  private showPaused(): void {
    this.state = 'playing';
    this.pause();
  }

  private stopForPanel(): void {
    document.getElementById('mouse-prompt')!.classList.add('hidden');
    this.state = 'paused';
    this.input.releaseLock();
    this.persistSave();
  }

  private addPlayActions(): void {
    if (this.practice) {
      this.overlay.addAction('Sair do treino', () => this.stopPractice(), { icon: '🏠' });
      this.overlay.addAction('Ver personagem', () => this.cycleCameraView(true), { icon: '🧍', description: this.cameraViewDescription() });
      this.overlay.addAction('Como brincar', () => this.showHelp(), { icon: '?' });
      this.overlay.addAction('Registro da sessão', () => this.showSessionPanel());
      return;
    }
    const fighting = this.inEncounter;
    if (this.player.peaceful && !fighting) {
      this.addKidPauseActions();
      return;
    }
    if (fighting) {
      this.overlay.addAction('Sair da batalha', () => {
        this.session?.record('encounter', { action: 'leave' });
        this.arena.reset(this.context); this.ruin.reset(this.context); this.grove.reset(this.context);
        this.finishFight(); this.goHome(); this.startPlaying();
      }, { icon: '🏠', description: 'Voltar com seus itens' });
    } else {
      this.overlay.addAction(this.player.creative ? 'Construir' : 'Mochila e criação', () => this.showBuildingTools(), { icon: '🧱', description: 'Blocos e ideias' });
      if (!this.player.peaceful) this.overlay.addAction('Chefões', () => this.showBossMenu(), { icon: '👑', description: 'Treinar ou enfrentar' });
      this.overlay.addAction('Minha base', () => this.showHomeMenu(), { icon: '🏠', description: 'Seu lugar no mundo' });
      const { done, total } = albumCount(this.albumSections());
      this.overlay.addAction('Álbum', () => this.showAlbum(), { icon: '📒', description: `${done} de ${total} figurinhas` });
    }
    this.overlay.addAction('Ver personagem', () => this.cycleCameraView(true), { icon: '🧍', description: this.cameraViewDescription() });
    this.addInviteAction();
    this.overlay.addAction('Como brincar', () => this.showHelp(), { icon: '?', description: 'Uma ajuda rápida' });
    this.overlay.addAction('Mais opções', () => this.showMoreOptions());
    this.overlay.addAction('Registro da sessão', () => this.showSessionPanel());
  }

  /** Few big pictures. The long settings stay behind Para adultos. */
  private addKidPauseActions(): void {
    this.overlay.addAction('Blocos', () => {
      if (this.player.creative) this.openCatalog();
      else this.showBuildingTools();
    }, { icon: '🧱', description: 'Escolher' });
    this.overlay.addAction('Casa', () => this.showHomeMenu(), { icon: '🏠', description: 'Voltar' });
    const withMe = this.petFollowing;
    this.overlay.addAction(withMe ? 'Junto' : 'Espera', () => {
      this.petFollowing = !this.petFollowing;
      this.showPaused();
    }, { icon: '🐰', description: withMe ? 'O coelhinho vem' : 'O coelhinho fica' });
    this.overlay.addAction('Gatinho', () => {
      this.catFollowing = !this.catFollowing;
      this.showPaused();
    }, { icon: '🐱', description: this.catFollowing ? 'Vem junto' : 'Fica esperando' });
    this.overlay.addAction('Cachorrinho', () => {
      this.dogFollowing = !this.dogFollowing;
      this.showPaused();
    }, { icon: '🐶', description: this.dogFollowing ? 'Vem junto' : 'Fica esperando' });
    this.addInviteAction();
    this.overlay.addAction('Ajuda', () => this.showHelp(), { icon: '❓', description: 'Como brincar' });
    this.overlay.addAction('Som', () => this.showKidSound(), { icon: '🔊' });
    this.overlay.addAction('Para adultos', () => this.showMoreOptions(), { quiet: true });
  }

  private showKidSound(): void {
    this.stopForPanel();
    const settings = loadSettings();
    this.overlay.show({
      title: 'Som',
      text: 'Toque para ligar ou desligar.',
      button: 'Voltar',
      showControls: false,
      onEscape: () => this.showPaused(),
    }, () => this.showPaused());
    this.overlay.addAction(settings.music ? 'Música ligada' : 'Música desligada', () => {
      const next = { ...loadSettings(), music: !loadSettings().music };
      saveSettings(next);
      this.applySettings(next);
      this.showKidSound();
    }, { icon: '🎵' });
    this.overlay.addAction(settings.muted ? 'Som desligado' : 'Som ligado', () => {
      const next = { ...loadSettings(), muted: !loadSettings().muted };
      saveSettings(next);
      this.applySettings(next);
      this.showKidSound();
    }, { icon: '🔊' });
  }

  private showBuildingTools(): void {
    this.stopForPanel();
    this.overlay.show({ title: this.player.creative ? 'Blocos' : 'Mochila', text: this.player.creative ? (this.touchCopy ? 'Toque num bloco. O tijolo coloca.' : 'Toque num bloco. Direito coloca.') : 'Toque num material.', button: 'Voltar ao jogo', secondary: 'Menu', showControls: false }, () => this.startPlaying(), () => this.showPaused());
    this.overlay.addAction(this.player.creative ? 'Escolher blocos' : 'Abrir mochila', () => this.openCatalog(), { icon: '🧱' });
    if (this.player.creative) {
      this.overlay.addAction('Ideias para construir', () => this.showBuildIdeas(), { icon: '🏰' });
      this.overlay.addAction('Desfazer', () => { this.undoBuild(); this.showBuildingTools(); }, { icon: '↶', disabled: !this.buildHistory.canUndo });
      this.overlay.addAction('Refazer', () => { this.undoBuild(true); this.showBuildingTools(); }, { icon: '↷', disabled: !this.buildHistory.canRedo });
    } else this.overlay.addAction('Criar itens', () => this.showRecipes(), { icon: '🔨' });
    this.overlay.addAction('Álbum', () => this.showAlbum(), { icon: '📒', description: this.mode === 'oneblock' ? 'Construções, troféus e metas da ilha' : 'Construções e troféus' });
  }

  private showBossMenu(): void {
    this.logPanel('boss');
    this.stopForPanel();
    this.overlay.show({ title: 'Chefões', text: 'Você escolhe quando enfrentar. O treino não tira vida.', button: 'Voltar ao jogo', secondary: 'Menu', showControls: false }, () => this.startPlaying(), () => this.showPaused());
    if (this.world.generator.ruinUnlocked) {
      this.overlay.addAction('Treinar com segurança', () => this.startPractice(), { icon: '🎯', description: 'Pular, desviar e bater' });
      this.overlay.addAction('Visitar o Sentinela', () => this.confirmFight(true), { icon: '🗿', description: 'Chefão das ruínas' });
    } else this.overlay.addAction('Sentinela', () => {}, { icon: '🔒', description: `${this.oneBlock.broken}/${this.oneBlock.ruinAt} blocos`, disabled: true });
    if (this.world.generator.shrineUnlocked) this.overlay.addAction('Visitar o Guardião', () => this.confirmFight(false), { icon: '💎', description: 'Chefão do santuário' });
    if (this.world.generator.beaconUnlocked) this.overlay.addAction('Visitar o Faroleiro', () => this.confirmBeaconFight(), { icon: '🌿', description: 'Chefão do farol' });
    else if (this.mode === 'oneblock' && this.oneBlock.shrineUnlocked) this.overlay.addAction('Faroleiro', () => {}, { icon: '🔒', description: `${this.oneBlock.broken}/${this.oneBlock.beaconAt} blocos`, disabled: true });
  }

  private showHomeMenu(): void {
    this.logPanel('home');
    this.stopForPanel();
    this.overlay.show({ title: 'Casa', text: 'Volte ou marque onde você está.', button: 'Voltar ao jogo', secondary: 'Menu', showControls: false }, () => this.startPlaying(), () => this.showPaused());
    this.overlay.addAction('Voltar à base', () => { this.goHome(); this.startPlaying(); }, { icon: '🏠' });
    this.overlay.addAction('Marcar minha base', () => this.markHome(), { icon: '📍', description: 'Usar o chão onde estou' });
  }

  private showWorldOptions(mode: GameMode): void {
    this.overlay.show({ title: 'Cuidar dos mundos', text: 'Peça ajuda a um adulto para trocar ou recuperar seu mundo.', button: 'Voltar', showControls: false, onEscape: () => this.showModeMenu(mode) }, () => this.showModeMenu(mode));
    this.overlay.addAction('Importar mundo', () => this.importWorld());
    if (loadPreviousSave(mode)) this.overlay.addAction('Recuperar cópia anterior', () => this.confirmRecovery(mode));
    if (mode === 'oneblock') this.overlay.addAction('Nova partida no ritmo clássico', () => this.confirmClassicOneBlock(), {
      description: 'Uma ilha mais devagar para construir',
    });
  }

  private showMoreOptions(): void {
    this.stopForPanel();
    const fighting = this.inEncounter || Boolean(this.practice);
    this.overlay.show({
      title: this.player.peaceful ? 'Para adultos' : 'Mais opções',
      text: this.player.peaceful ? 'Ajustes e a partida salva.' : 'Ajuste o jogo e cuide da sua partida.',
      button: 'Voltar à pausa',
      secondary: 'Continuar jogo',
      showSettings: true,
      showControls: false,
    }, () => this.showPaused(), () => this.startPlaying());
    if (!fighting) {
      if (this.mode === 'adventure') this.overlay.addAction(this.player.creative ? 'Explorar o mundo' : 'Construção livre ∞', () => {
        if (this.player.creative) this.goHome();
        this.setCreative(!this.player.creative); this.showMoreOptions();
      });
      if (!this.player.peaceful) this.overlay.addAction(`Dificuldade: ${this.player.gentle ? 'Tranquila' : 'Normal'}`, () => { this.player.gentle = !this.player.gentle; this.showMoreOptions(); });
      this.overlay.addAction(`Proteção de borda: ${this.player.edgeProtection ? 'ligada' : 'desligada'}`, () => { this.player.edgeProtection = !this.player.edgeProtection; this.showMoreOptions(); });
      this.overlay.addAction(`Guia: ${this.guidance ? 'ligado' : 'desligado'}`, () => { this.guidance = !this.guidance; this.showMoreOptions(); });
    }
    if (!fighting && loadPreviousSave(this.mode)) this.overlay.addAction('Recuperar cópia anterior', () => this.confirmRecovery(this.mode));
    this.overlay.addAction('Exportar mundo', () => this.exportWorld());
    if (!fighting) this.overlay.addAction('Importar mundo', () => this.importWorld());
    this.overlay.addAction(this.session?.enabled ? 'Registro ligado' : 'Registrar esta partida', () => {
      if (this.session?.enabled) this.session?.stop();
      else this.session?.enable();
      this.updateSessionBanner();
      this.showMoreOptions();
    }, { icon: '📋' });
  }

  private openCatalog(category = '🌳 Natureza'): void {
    this.logPanel('catalog');
    this.stopForPanel();
    const creative = this.player.creative;
    this.overlay.show({ title: creative ? 'Blocos' : 'Mochila', text: creative ? (this.touchCopy ? 'Toque num bloco. O tijolo coloca e a cenoura tira.' : 'Toque num bloco. Direito coloca. Esquerdo tira.') : 'Toque num material.', button: 'Voltar ao jogo', secondary: 'Menu', showControls: false }, () => this.startPlaying(), () => this.showPaused());
    if (creative) {
      for (const group of Object.keys(CATALOG_GROUPS)) this.overlay.addAction(group, () => this.openCatalog(group));
      const blocks = [...(CATALOG_GROUPS[category] ?? [])];
      if (category === '✨ Decoração') {
        blocks.push(...this.trophies);
        if (this.trophies.has(Block.SentinelTrophy)) blocks.push(Block.SentinelBanner);
        if (this.trophies.has(Block.WardenTrophy)) blocks.push(Block.WardenLantern);
        if (this.trophies.has(Block.BeaconTrophy)) blocks.push(Block.BeaconLantern);
      }
      this.overlay.addContent(blockGrid(this.atlas, blocks.map(block => ({ block })), block => {
        Object.assign(this.player.inventory.selectedSlot, { block, count: 64 });
        if (!this.tutorialDone) {
          this.buildLesson = 1;
          this.session?.record('lesson', { step: 1 });
        }
        this.startPlaying();
      }, this.player.inventory.selectedSlot.block));
      this.overlay.addAction('Ideias para construir', () => this.showBuildIdeas());
    } else {
      this.overlay.addContent(blockGrid(this.atlas, this.reserveSnapshot(), block => {
        this.player.inventory.equipReserve(block); this.startPlaying();
      }));
      if (!this.player.inventory.reserve.size) {
        const empty = document.createElement('p'); empty.textContent = 'A mochila está vazia. Seus materiais estão na barra do jogo.'; this.overlay.addContent(empty);
      }
    }
  }

  private showRecipes(): void {
    this.logPanel('recipes');
    this.stopForPanel();
    this.overlay.show({ title: 'Criar itens', text: 'Escolha o que quer fazer. Os materiais da barra e da mochila contam juntos.', button: 'Voltar ao jogo', secondary: 'Menu', showControls: false }, () => this.startPlaying(), () => this.showPaused());
    this.overlay.addContent(recipePanel(this.atlas, this.player, id => {
      if (craftRecipe(this.player, id)) {
        this.session?.record('craft', { recipe: id });
        this.viewModel.setTier(this.player.hammerTier);
        this.viewModel.setPlates(this.player.plates);
        this.sfx.play('place'); this.persistSave();
      }
      this.showRecipes();
    }));
  }

  private albumSections(): AlbumSection[] {
    return albumSections({
      builds: this.builds?.found ?? new Set(),
      trophies: this.trophies,
      pet: Boolean(this.petHome),
      islandGoals: this.mode !== 'oneblock' ? null : this.oneBlock.goalProgress(this.world).map(goal => ({
        label: goal.label,
        current: goal.current,
        target: goal.target,
        done: this.oneBlock.goals.has(goal.id),
        reward: `${goal.count} ${getBlockDef(goal.reward).name}`,
      })),
    });
  }

  private showAlbum(): void {
    this.logPanel('album');
    this.stopForPanel();
    const sections = this.albumSections();
    const { done, total } = albumCount(sections);
    this.overlay.show({ title: 'Álbum', text: `${done} de ${total} figurinhas. Construa do seu jeito: o álbum reconhece casa, torre e curral, e cada prêmio é dado uma vez.`, button: 'Voltar ao jogo', secondary: 'Menu', showControls: false }, () => this.startPlaying(), () => this.showPaused());
    this.overlay.addContent(albumPanel(sections));
    this.overlay.addAction('Ideias para construir', () => this.showBuildIdeas(), { icon: '🏰' });
  }

  /** Recognition runs on every placed block but stays quiet in fights and practice. */
  private noticeBuild(x: number, y: number, z: number): void {
    if (this.inEncounter || this.practice) return;
    const found = this.builds.notice(this.world, x, y, z);
    if (found) this.celebrateBuild(found);
  }

  private celebrateBuild(build: RecognizedBuild): void {
    const petArrived = build.kind === 'pen' && !this.petHome;
    if (petArrived) {
      this.petHome = { x: build.x + 0.5, y: build.y, z: build.z + 0.5 };
      this.petFollowing = false;
    }
    const text = buildFoundText(build.kind, petArrived);
    this.hud.showHint(text, 6);
    this.narrator?.say(text);
    this.sfx.play('victory');
    this.session?.record('build', { id: build.kind });
    this.saveSoon = true;
  }

  /** A peaceful world always has a bunny walking with the player. */
  private ensureBunny(): void {
    if (this.player.peaceful) {
      this.player.health.immune = true;
      if (this.player.health.current < this.player.health.max) this.player.health.reset();
    }
    if (!this.player.peaceful) return;
    if (!this.petHome) {
      const spawn = this.player.spawn;
      this.petHome = { x: spawn.x + 1.1, y: spawn.y, z: spawn.z };
      this.petFollowing = true;
    }
    this.ensureFriend('cat', -1.2, 0.9);
    this.ensureFriend('dog', 0.3, -1.2);
  }

  private ensureFriend(kind: 'cat' | 'dog', dx: number, dz: number): void {
    if (kind === 'cat' ? this.catHome : this.dogHome) return;
    const spawn = this.player.spawn;
    const home = { x: spawn.x + dx, y: spawn.y, z: spawn.z + dz };
    if (kind === 'cat') {
      this.catHome = home;
      this.catFollowing = true;
    } else {
      this.dogHome = home;
      this.dogFollowing = true;
    }
  }

  private useSecretDoor(): void {
    if (this.mode !== 'adventure') return;
    const floor = groundY(this.world.generator.surfaceHeight(SECRET.doorX, SECRET.doorZ));
    const state = this.sharing('place', () => toggleSecretDoor(this.world, floor));
    const text = state === 'open' ? 'A porta secreta abriu!' : 'A porta secreta fechou.';
    this.hud.showHint(text, 2.4);
    this.narrator?.say(text);
    this.saveSoon = true;
  }

  private tendVillage(): void {
    if (!this.player.peaceful || this.mode !== 'adventure' || this.villageReady) return;
    if (!this.world.getChunk(VILLAGE.x >> 4, VILLAGE.z >> 4)) return;
    this.villageReady = true;
    const y = groundY(this.world.generator.surfaceHeight(VILLAGE.x, VILLAGE.z)) + 1;
    const spots = [
      [VILLAGE.x - 2, VILLAGE.z],
      [VILLAGE.x + 2, VILLAGE.z],
      [VILLAGE.x, VILLAGE.z + 2],
      [VILLAGE.x, VILLAGE.z - 2],
    ];
    for (const [x, z] of spots) this.villagers.push(this.entities.add(new Villager(x + 0.5, y, z + 0.5)));
    this.golem = this.entities.add(new IronGolem(VILLAGE.x + 0.5, y, VILLAGE.z + 0.5));
    this.golem.friends = this.villagers;
  }

  private tryFeedPet(pet: Pet): boolean {
    const inventory = this.player.inventory;
    if (!inventory) return false;
    const slot = inventory.selectedSlot;
    if (!slot || slot.count <= 0) return false;
    const block = slot.block ?? -1;
    const golden = isGoldenCarrot(block);
    if (!golden && !isCarrotItem(block)) return false;
    this.player.inventory.takeSelected();
    if (golden) pet.growBig();
    else pet.feed();
    const name = petName(pet.kind);
    const text = golden ? `Uau! O ${name} ficou gigante!` : `Nhac! O ${name} adorou a cenoura!`;
    this.hud.showHint(text, 2.8);
    this.narrator?.say(text);
    this.sfx.play('eat');
    this.player.startSwing();
    this.particles.burst(pet.position, {
      count: 14,
      color: golden ? 0xffd15a : 0xff8ad4,
      speed: 2.2,
      spread: 0.7,
      life: 0.7,
      gravity: 4,
      upwardBias: 0.8,
    });
    this.saveSoon = true;
    return true;
  }

  /** Respawns the friends after any entity clear and keeps them home during fights. */
  private tendPet(): void {
    this.tendFriend('bunny');
    this.tendFriend('cat');
    this.tendFriend('dog');
  }

  private tendFriend(kind: PetKind): void {
    const home = kind === 'cat' ? this.catHome : kind === 'dog' ? this.dogHome : this.petHome;
    if (!home) return;
    let pet = kind === 'cat' ? this.cat : kind === 'dog' ? this.dog : this.pet;
    if (!pet || pet.removed) {
      if (!this.world.getChunk(Math.floor(home.x) >> 4, Math.floor(home.z) >> 4)) return;
      pet = this.entities.add(new Pet(home, kind));
      if (kind === 'cat') this.cat = pet;
      else if (kind === 'dog') this.dog = pet;
      else this.pet = pet;
    }
    const wants = kind === 'cat' ? this.catFollowing : kind === 'dog' ? this.dogFollowing : this.petFollowing;
    pet.following = wants && !this.inEncounter && !this.practice;
    if (pet.justShrunk) {
      pet.justShrunk = false;
      const text = `O ${petName(kind)} voltou ao tamanho normal.`;
      this.hud.showHint(text, 2.4);
      this.narrator?.say(text);
    }
  }

  private tapPet(): boolean {
    if (this.inEncounter || this.practice) return false;
    if (![this.pet, this.cat, this.dog].some((friend) => friend && !friend.removed)) return false;
    const origin = new THREE.Vector3();
    const direction = new THREE.Vector3();
    this.player.getEyePosition(origin);
    this.player.getForward(direction);
    const hit = this.entities.raycast(origin, direction, PLAYER_REACH, 'neutral', this.player.gentle ? GENTLE_AIM_MARGIN : 0.25);
    if (!hit || !(hit.entity instanceof Pet)) return false;
    const friend = hit.entity;
    const block = this.interaction.target;
    if (block && block.distance < hit.distance) return false;
    if (this.tryFeedPet(friend)) return true;
    this.setFriendFollowing(friend, !this.friendWantsCompany(friend));
    const name = petName(friend.kind);
    const text = this.friendWantsCompany(friend) ? `O ${name} vai com você` : `O ${name} espera aqui`;
    this.hud.showHint(text, 3);
    this.narrator?.say(text);
    this.sfx.play('eat');
    this.player.startSwing();
    this.saveSoon = true;
    return true;
  }

  private friendWantsCompany(pet: Pet): boolean {
    if (pet.kind === 'cat') return this.catFollowing;
    if (pet.kind === 'dog') return this.dogFollowing;
    return this.petFollowing;
  }

  private setFriendFollowing(pet: Pet, following: boolean): void {
    if (pet.kind === 'cat') this.catFollowing = following;
    else if (pet.kind === 'dog') this.dogFollowing = following;
    else this.petFollowing = following;
  }

  private noteSky(next: SkyMood): void {
    if (next === this.skyMood) return;
    this.skyMood = next;
    if (this.state !== 'playing') return;
    const text = next === 'rain'
      ? 'Chuvinha! As cenouras crescem mais rápido.'
      : next === 'rainbow'
        ? 'Olha o arco-íris!'
        : '';
    if (!text) return;
    this.hud.showHint(text, 3.2);
    this.narrator?.say(text);
  }

  private showBuildIdeas(): void {
    this.stopForPanel();
    this.overlay.show({ title: 'O que vamos construir?', text: 'Veja uma ideia por etapas e construa do seu jeito.', button: 'Voltar ao jogo', secondary: 'Construir', showControls: false }, () => this.startPlaying(), () => this.showBuildingTools());
    for (const idea of BUILD_IDEAS) this.overlay.addAction(idea.name, () => this.showBuildIdea(idea.id, 0), { icon: idea.icon, description: `${idea.steps.length} etapas com figuras` });
  }

  private showBuildIdea(id: string, step: number): void {
    const idea = BUILD_IDEAS.find(item => item.id === id)!;
    this.overlay.show({ title: idea.name, text: `${step + 1}/${idea.steps.length} · ${idea.steps[step]}`, button: step < idea.steps.length - 1 ? 'Próxima etapa' : 'Escolher materiais', secondary: 'Outras ideias', showControls: false, onEscape: () => this.showBuildIdeas() },
      () => step < idea.steps.length - 1 ? this.showBuildIdea(id, step + 1) : this.openCatalog(), () => this.showBuildIdeas());
    this.overlay.addContent(buildIdeaPanel(idea, step));
    if (step > 0) this.overlay.addAction('Etapa anterior', () => this.showBuildIdea(id, step - 1));
    this.overlay.addAction('Usar estes materiais', () => {
      if (!this.player.creative) return;
      idea.materials.forEach((block, i) => Object.assign(this.player.inventory.slots[i], { block, count: 64 }));
      this.player.inventory.select(0); this.startPlaying();
    }, { icon: '🧱' });
  }

  private showHelp(): void {
    this.logPanel('help');
    this.stopForPanel();
    if (this.player.peaceful && !this.inEncounter && !this.practice) {
      this.overlay.show({
        title: 'Como brincar',
        text: 'Quatro jeitos.',
        button: 'Voltar ao jogo',
        secondary: 'Menu',
        showControls: false,
      }, () => this.startPlaying(), () => this.showPaused());
      const list = document.createElement('div');
      list.className = 'tip-list';
      for (const tip of PLAY_TIPS) {
        const card = document.createElement('p');
        card.className = 'tip-card';
        card.textContent = `${tip.icon} ${tip.title}: ${tipLine(tip, this.touchCopy)}`;
        list.append(card);
      }
      this.overlay.addContent(list);
      this.overlay.addAction('Ver dicas', () => { this.revealTips(); this.startPlaying(); }, { icon: '👀' });
      this.overlay.addAction('Para adultos', () => this.showAdvancedHelp(), { quiet: true });
      return;
    }
    const firstSteps = this.mode === 'oneblock'
      ? '1. Olhe para baixo: o bloco infinito está sob seus pés.\n2. Segure o botão esquerdo para quebrá-lo.\n3. Escolha terra na barra e use o direito para ampliar a ilha.\n4. Um baú ao lado abre com o botão direito.'
      : this.player.creative
        ? '1. Aperte B e escolha um bloco.\n2. Mire no chão e use o direito para colocar.\n3. Clique com o esquerdo para remover.'
        : '1. Use o esquerdo para pegar blocos.\n2. Use o direito para colocar ou usar.\n3. Aperte B para abrir a mochila.';
    const bossTip = this.player.peaceful
      ? 'P pinta. Siga o caminho amarelo e clique no quadro rosa. A cenoura dourada deixa o coelhinho gigante.'
      : this.mode === 'oneblock' && !this.oneBlock.ruinUnlocked
      ? `O Sentinela aparece depois de ${this.oneBlock.ruinAt} blocos quebrados.`
      : 'Para o chefão: Esc > Chefões > Visitar o Sentinela. Pule as ondas e bata quando aparecer BATA AGORA!';
    this.overlay.show({ title: 'Como brincar', text: `${firstSteps}\n\nPara andar: W A S D ou as setas, e o mouse para olhar.\nV mostra o personagem por trás. Aperte de novo para voltar.\n${bossTip}`, button: 'Voltar ao jogo', secondary: 'Menu', showControls: false }, () => this.startPlaying(), () => this.showPaused());
    if (this.player.creative) {
      this.overlay.addAction('Praticar construção', () => { this.tutorialDone = false; this.buildLesson = 0; this.openCatalog(); });
      this.overlay.addAction('Pular tutorial', () => { this.tutorialDone = true; this.buildLesson = 0; this.startPlaying(); });
    }
    this.overlay.addAction('Mais controles e receitas', () => this.showAdvancedHelp());
  }

  private prepareKidUi(): void {
    this.syncTouchMode();
    for (const query of ['(pointer: coarse)', '(hover: none)', '(any-pointer: coarse)']) {
      try { window.matchMedia(query).addEventListener('change', () => this.syncTouchMode()); } catch { /* no matchMedia */ }
    }
    const list = document.getElementById('play-tips-list');
    if (list) fillPlayTips(list, this.touchCopy);
    document.getElementById('play-tips-close')?.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.dismissTips();
    });
    const tips = document.getElementById('play-tips');
    const fold = document.getElementById('play-tips-fold');
    if (tips && fold instanceof HTMLButtonElement) {
      fold.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        foldTips(tips, fold);
      });
    }
    this.touchRoot = document.getElementById('touch-controls');
    if (this.touchRoot) bindTouchControls(this.input, this.touchRoot);
    try { this.tipsOpen = tipsOpen(globalThis.localStorage); } catch { this.tipsOpen = true; }
  }

  private revealTips(): void {
    this.tipsOpen = true;
    try { globalThis.localStorage.removeItem(TIPS_STORAGE_KEY); } catch { /* ignore */ }
  }

  private dismissTips(): void {
    this.tipsOpen = false;
    try { hideTips(globalThis.localStorage); } catch { /* ignore */ }
  }

  private showAdvancedHelp(): void {
    this.stopForPanel();
    this.overlay.show({ title: 'Controles e receitas', text: 'V mostra o personagem por trás. Aperte de novo para a primeira pessoa.\nF liga o voo na construção livre; Espaço sobe e Shift desce. Segurar W acelera.\nSegure Q para soltar um bloco.\nZ desfaz e Y refaz na construção livre, fora das lutas.\nCogumelo ou cristal: botão direito para comer.\n1 carvão faz 4 tochas.\nC abre a tela de criar: 4 tábuas fazem uma cama.\n3 ferros ou ouros melhoram o martelo; mais 4 fazem armadura.\nEsc abre o menu e salva. Exporte o mundo para guardar uma cópia.', button: 'Voltar ao jogo', secondary: 'Ajuda resumida', showControls: true }, () => this.startPlaying(), () => this.showHelp());
  }

  private startPractice(): void {
    this.session?.record('practice', { action: 'start' });
    this.stopForPanel();
    this.fightReturn = { position: this.player.position.clone(), spawn: this.player.spawn.clone(), yaw: this.player.yaw, pitch: this.player.pitch, flying: this.player.flying };
    this.fightCreative = this.player.creative;
    this.setCreative(false);
    this.buildHistory.clear(); this.buildLesson=0;
    const x=RUIN_COURTYARD.centerX+7.5,z=RUIN_COURTYARD.centerZ+7.5;
    this.chunks.preloadSpawn(x, z);
    this.player.setSpawn(x,this.world.generator.surfaceHeight(x,z)+1,z);
    this.ensureSafeSpawn();this.player.respawn();this.player.yaw=Math.PI/2;
    this.practice = new BossPractice(this.player.position.x-3,this.player.position.y,this.player.position.z,
      text=>this.hud.showHint(text,4),()=>this.stopPractice(true));
    this.entities.add(this.practice);
    this.startPlaying();
  }

  private stopPractice(completed = false): void {
    this.session?.record('practice', { action: completed ? 'complete' : 'leave' });
    this.practice = null;
    for (const entity of this.entities.entities) if (entity instanceof BossPractice || entity.team==='boss' && entity.clearedOnDeath) this.entities.remove(entity);
    this.finishFight(); this.goHome(); this.stopForPanel();
    this.overlay.show({ title: completed ? 'Treino concluído!' : 'Treino encerrado', text: completed ? 'Você pulou, desviou e acertou! Pode visitar o chefão quando quiser.' : 'Sua construção está esperando. Pode treinar outra vez quando quiser.', button: 'Voltar ao jogo', secondary: 'Menu', showControls: false },()=>this.startPlaying(),()=>this.showPaused());
  }

  private confirmFight(sentinel: boolean): void {
    const boss = sentinel ? 'sentinel' : 'warden';
    this.session?.record('encounter', { action: 'invite', boss });
    this.stopForPanel();
    this.overlay.show({ title: sentinel ? 'Enfrentar o Sentinela?' : 'Enfrentar o Guardião?', text: `Dificuldade ${this.player.gentle ? 'Tranquila' : 'Normal'}. Pule as ondas e saia dos círculos. Quando ele ficar vulnerável, bata!\nDurante a luta, voo e invulnerabilidade ficam desligados. Seus itens e construções são preservados.`, button: 'Enfrentar chefão', secondary: 'Agora não', showControls: false }, () => {
      this.session?.record('encounter', { action: 'start', boss });
      this.buildLesson = 0;
      this.hud.hideHint();
      this.fightReturn = { position: this.player.position.clone(), spawn: this.player.spawn.clone(), yaw: this.player.yaw, pitch: this.player.pitch, flying: this.player.flying };
      this.buildHistory.clear();
      this.fightCreative = this.player.creative;
      this.setCreative(false);
      if (sentinel) {
        this.player.setSpawn(RUIN_STATUE.x + 7.5, this.world.generator.surfaceHeight(RUIN_STATUE.x, RUIN_STATUE.z) + 1, RUIN_STATUE.z + 0.5);
      } else this.player.setSpawn(ENTRANCE_SPAWN.x, ENTRANCE_SPAWN.y, ENTRANCE_SPAWN.z);
      this.ensureSafeSpawn(); this.player.respawn();
      this.player.yaw = sentinel ? Math.PI / 2 : Math.PI;
      if (sentinel) this.ruin.summon(this.world); else this.arena.summon();
      this.setGuideObjective('Pule e desvie · bata quando aparecer BATA AGORA!');
      this.hud.compass.update(false, 0, '');
      this.sfx.play('summon'); this.startPlaying();
    }, () => this.startPlaying());
  }

  private confirmBeaconFight(): void {
    this.session?.record('encounter', { action: 'invite', boss: 'beacon' });
    this.stopForPanel();
    this.overlay.show({ title: 'Enfrentar o Faroleiro?', text: `Dificuldade ${this.player.gentle ? 'Tranquila' : 'Normal'}. Pule as ondas e o feixe de luz, ou fique atrás de um bloco. Quando ele ficar vulnerável, bata!\nDurante a luta, voo e invulnerabilidade ficam desligados. Seus itens e construções são preservados.`, button: 'Enfrentar chefão', secondary: 'Agora não', showControls: false }, () => {
      this.session?.record('encounter', { action: 'start', boss: 'beacon' });
      this.buildLesson = 0;
      this.hud.hideHint();
      this.fightReturn = { position: this.player.position.clone(), spawn: this.player.spawn.clone(), yaw: this.player.yaw, pitch: this.player.pitch, flying: this.player.flying };
      this.buildHistory.clear();
      this.fightCreative = this.player.creative;
      this.setCreative(false);
      this.player.setSpawn(GROVE.x + 6.5, this.world.generator.surfaceHeight(GROVE.x, GROVE.z) + 1, GROVE.z + 0.5);
      this.ensureSafeSpawn(); this.player.respawn();
      this.player.yaw = Math.PI / 2;
      this.grove.summon(this.world);
      this.setGuideObjective('Pule e desvie · bata quando aparecer BATA AGORA!');
      this.hud.compass.update(false, 0, '');
      this.sfx.play('summon'); this.startPlaying();
    }, () => this.startPlaying());
  }

  private finishFight(): void {
    this.hud.bossBar.hide();
    this.hud.hideHint();
    this.setGuideObjective(null);
    for (const entity of this.entities.entities) {
      if (entity !== this.arena.boss && entity !== this.ruin.boss && entity !== this.grove.boss && entity.team === 'boss' && entity.clearedOnDeath) this.entities.remove(entity);
    }
    if (this.fightCreative) { this.fightCreative = false; this.setCreative(true); }
    this.player.health.immune = Boolean(this.player.peaceful) || this.player.creative;
    this.player.health.invulnerability = 5;
    if (this.fightReturn) {
      this.player.flying = this.player.creative && this.fightReturn.flying === true;
      this.player.spawn.copy(this.fightReturn.spawn);
      this.fightReturn = null;
    }
  }

  private rewardBoss(block: Block): void {
    if (this.trophies.has(block)) return;
    this.trophies.add(block);
    this.player.inventory.add(block, 1);
    const decoration = block === Block.SentinelTrophy ? Block.SentinelBanner : block === Block.WardenTrophy ? Block.WardenLantern : Block.BeaconLantern;
    this.player.inventory.add(decoration, 8);
    if (!this.player.creative) { this.player.inventory.add(Block.Glowstone, 16); this.player.inventory.add(Block.Planks, 32); }
    this.saveSoon = true;
  }

  private showBossVictory(title: string, boss: VictoryBoss): void {
    this.state = 'victory'; this.input.releaseLock(); this.persistSave();
    const again = boss === 'beacon' ? 'O farol permite lutar de novo.' : 'A estátua permite lutar de novo.';
    const text = `Você conseguiu! ${VICTORY_SIGN_TEXT[boss]} Seu troféu está nos materiais. Decore sua base ou continue a aventura. ${again}`;
    this.overlay.show({ title, text, button: 'Voltar à base', secondary: 'Continuar explorando', showControls: false }, () => {
      this.goHome();
      this.startPlaying();
    }, () => this.startPlaying());
  }

  private markHome(): void {
    const p = this.player.position;
    const floor = this.world.getBlock(Math.floor(p.x), Math.floor(p.y - 0.1), Math.floor(p.z));
    if (!this.player.body.onGround || !isSolid(floor) || getBlockDef(floor).contactDamage > 0) {
      this.overlay.show({ title: 'Pouse para marcar sua base', text: 'Escolha um chão firme e desligue o voo com F. Depois marque sua base aqui.', button: 'Voltar ao jogo', showControls: false }, () => this.startPlaying());
      return;
    }
    this.home = { x: p.x, y: p.y, z: p.z };
    this.player.spawn.copy(p);
    this.persistSave();
    this.startPlaying();
    this.hud.showHint(this.touchCopy ? 'Sua base está marcada! Abra a pausa para voltar.' : 'Sua base está marcada! Esc: Voltar à base.', 5);
  }

  private goHome(): void {
    if (this.inEncounter || this.practice) return;
    const home = this.home ?? this.player.spawn;
    const spawn = this.player.spawn.clone();
    const flying = this.player.flying;
    this.player.setSpawn(home.x, home.y, home.z);
    this.ensureSafeSpawn();
    this.player.respawn();
    this.player.spawn.copy(spawn);
    this.player.flying = this.player.creative && flying;
    this.player.pitch = 0;
    this.controller.update(0.0001, this.input);
  }

  private undoBuild(redo = false): void {
    if (!this.player.creative || this.inEncounter) return;
    const ok = this.sharing('place', () => this.buildHistory[redo ? 'redo' : 'undo'](this.world, (x, y, z) => this.interaction.intersectsPlayer(x, y, z)));
    if (ok && this.buildLesson === 2) this.buildLesson = 1;
    this.hud.showHint(ok ? (redo ? 'Bloco refeito! Y refaz mais.' : 'Bloco desfeito! Z desfaz mais; Y refaz.') : 'Nenhuma ação disponível aqui. Se há um bloco em você, afaste-se e tente de novo.', 3);
  }

  private ensureSafeSpawn(): void {
    const spawn = this.player.spawn;
    this.chunks.preloadSpawn(spawn.x, spawn.z);
    const safe = (x: number, y: number, z: number): boolean => {
      const floor = this.world.getBlock(x, y - 1, z);
      return isSolid(floor) && getBlockDef(floor).contactDamage === 0 &&
        [0, 1].every(dy => { const id = this.world.getBlock(x, y + dy, z); return !isSolid(id) && getBlockDef(id).contactDamage === 0; });
    };
    const sx = Math.floor(spawn.x), sy = Math.floor(spawn.y), sz = Math.floor(spawn.z);
    for (let radius = 0; radius <= 8; radius++) for (let dy = 0; dy <= 12; dy++) {
      for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
        for (const y of dy === 0 ? [sy] : [sy + dy, sy - dy]) {
          if (y < (this.mode === 'oneblock' ? VOID_KILL_Y + 1 : 1) || y > 125) continue;
          if (safe(sx + dx, y, sz + dz)) { this.player.setSpawn(sx + dx + 0.5, y, sz + dz + 0.5); return; }
        }
      }
    }
    // Emergency platform above the spawn column; never overwrite an existing block.
    for (let y = 125; y > 1; y--) if ([0, 1, 2].every(dy => this.world.getBlock(sx, y + dy, sz) === Block.Air)) {
      this.world.setBlock(sx, y, sz, Block.Cobblestone);
      this.player.setSpawn(sx + 0.5, y + 1, sz + 0.5); return;
    }
  }

  private confirmRecovery(mode: GameMode): void {
    const previous = loadPreviousSave(mode);
    if (!previous) return;
    this.overlay.show({ title: 'Recuperar cópia anterior?', text: `Voltar à cópia de ${modeName(mode)}${previous.updatedAt ? ' salva em ' + new Date(previous.updatedAt).toLocaleString('pt-BR') : ''}? O outro modo continua igual.`, button: 'Recuperar mundo', secondary: 'Cancelar', showControls: false }, () => {
      if (!saveRun(previous)) { this.hud.showHint('Não foi possível recuperar. Exporte o mundo e libere espaço.', 6); return; }
      this.applySave(previous); this.startPlaying();
    }, () => this.showModeMenu(mode));
  }

  private exportWorld(): void {
    const run = this.snapshotRun(this.player.dead);
    const url = URL.createObjectURL(new Blob([JSON.stringify(run)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `bunnycraft-together-${this.mode}-${this.seed}.json`; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private importWorld(): void {
    const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0]; if (!file) return;
      let run: SavedRun | null = null;
      try { if (file.size <= 20_000_000) run = parseSave(await file.text()); } catch { /* report below */ }
      if (!run) {
        this.overlay.show({ title: 'Arquivo inválido', text: 'Seu mundo atual não foi alterado. Escolha uma cópia exportada pelo MineBoss.', button: 'Voltar', showControls: false }, () => this.showMenu()); return;
      }
      const imported = run;
      this.overlay.show({ title: 'Importar mundo?', text: `Este arquivo substitui somente a partida de ${modeName(imported.mode)}. Exporte a partida atual antes se quiser guardá-la.`, button: 'Importar', secondary: 'Cancelar', showControls: false }, () => {
        if (!saveRun(imported)) { document.getElementById('save-status')!.textContent = '⚠ Importação não salva: armazenamento indisponível.'; return; }
        this.applySave(imported); this.startPlaying();
      }, () => this.showMenu());
    };
    input.click();
  }

  private handleOneBlockMined(): void {
    const result = this.oneBlock.break(this.world, this.player, this.entities);
    if (result.unlocked === 'ruin') {
      this.revealStructure(chunkTouchesRuin, RUIN_COURTYARD.centerX, RUIN_COURTYARD.centerZ, RUIN_COURTYARD.radius + 6);
      this.hud.showHint('Uma ilha apareceu! Siga a bússola até o Sentinela', 4.5);
    } else if (result.unlocked === 'shrine') {
      this.revealStructure(
        (cx, cz) => chunkTouchesArena(cx, cz) || chunkTouchesEntrance(cx, cz),
        ENTRANCE.x,
        ENTRANCE.z,
        36,
      );
      this.hud.showHint('O santuário apareceu ao norte! Há um chefão lá embaixo', 4.8);
    } else if (result.unlocked === 'beacon') {
      this.revealStructure(chunkTouchesGrove, GROVE.x, GROVE.z, GROVE.radius + 4);
      this.hud.showHint('Um farol apareceu ao sul! Siga a bússola até o Faroleiro', 4.5);
    }
    if (result.spawnedMob) this.sfx.play('roar');
    this.saveSoon = true;
  }

  private syncGeneratorUnlocks(): void {
    this.world.generator.applyUnlocks({
      ruin: this.mode === 'adventure' || this.oneBlock.ruinUnlocked,
      shrine: this.mode === 'adventure' || this.oneBlock.shrineUnlocked,
      cache: this.mode === 'adventure' || this.arena.defeated,
      beacon: this.mode === 'adventure' || this.oneBlock.beaconUnlocked,
    });
    this.world.generator.applyVictories({
      sentinel: this.ruin.defeated,
      warden: this.arena.defeated,
      beacon: this.grove.defeated,
    });
  }

  /** Saved through the defeated flags: regenerated chunks stamp the sign again. */
  private lightVictorySign(boss: VictoryBoss): void {
    this.syncGeneratorUnlocks();
    applyVictorySign(this.world, boss);
  }

  private unlockCacheIsland(): void {
    if (this.world.generator.cacheUnlocked) return;
    this.world.generator.cacheUnlocked = true;
    this.revealStructure(chunkTouchesCache, CACHE.x, CACHE.z, 8);
  }

  private revealStructure(
    test: (cx: number, cz: number) => boolean,
    x: number,
    z: number,
    radius: number,
  ): void {
    this.syncGeneratorUnlocks();
    this.chunks.regenerateWhere(test);
    this.chunks.preload(x, z, Math.max(2, Math.ceil(radius / 16)));
    this.chunks.preloadSpawn(this.player.position.x, this.player.position.z);
  }

  private sessionContext() {
    return {
      mode: this.mode,
      creative: this.player.creative,
      gentle: this.player.gentle,
      quality: this.quality,
      reducedMotion: this.reducedMotion,
      pace: this.mode === 'oneblock' ? this.oneBlock.pace : undefined,
    };
  }

  private logPanel(id: SessionPanelId): void {
    this.session?.record('panel', { id });
  }

  private setGuideObjective(text: string | null): void {
    if (text && text !== this.guideText) this.narrator?.say(text);
    this.guideText = text;
    this.hud.setObjective(text);
    if (text) this.session?.record('objective', { text });
  }

  private updateSessionBanner(): void {
    document.getElementById('session-status')?.classList.toggle('hidden', !this.session?.enabled);
  }

  private showSessionPanel(): void {
    this.stopForPanel();
    const recording = this.session?.enabled;
    this.overlay.show({
      title: 'Registro da sessão',
      text: recording
        ? 'Marque o que a criança fez. O arquivo fica neste navegador e não entra no save do mundo.'
        : 'O registro está parado. Você pode baixar ou apagar o arquivo.',
      button: 'Voltar à pausa',
      showControls: false,
    }, () => this.showPaused());
    if (recording) {
      this.overlay.addAction('Pediu ajuda', () => this.markSession('help'));
      this.overlay.addAction('Animou', () => this.markSession('cheer'));
      this.overlay.addAction('Largou', () => this.markSession('quit'));
    }
    this.overlay.addAction('Baixar registro', () => this.downloadSession());
    if (recording) {
      this.overlay.addAction('Parar registro', () => {
        this.session?.stop();
        this.updateSessionBanner();
        this.showSessionPanel();
      });
    }
    if (this.session?.hasData) {
      this.overlay.addAction('Apagar registro', () => this.confirmClearSession());
    }
  }

  private markSession(kind: SessionMarkKind): void {
    this.session?.record('mark', { kind, objective: this.guideText ?? undefined });
    this.hud.showHint(kind === 'help' ? 'Marcado: pediu ajuda' : kind === 'cheer' ? 'Marcado: animou' : 'Marcado: largou', 2);
    this.showSessionPanel();
  }

  private downloadSession(): void {
    const url = URL.createObjectURL(new Blob([JSON.stringify(this.session?.toExport(), null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'bunnycraft-together-session.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private confirmClearSession(): void {
    this.overlay.show({
      title: 'Apagar registro?',
      text: 'Apaga só o diário desta sessão. O mundo salvo continua neste navegador.',
      button: 'Apagar registro',
      secondary: 'Voltar',
      showControls: false,
    }, () => {
      this.session?.clear();
      this.updateSessionBanner();
      this.showPaused();
    }, () => this.showSessionPanel());
  }

  /** Touch words follow the finger and the handheld window. The mouse still looks on a desktop. */
  private syncTouchMode(): void {
    let facts;
    try { facts = readDeviceFacts(); } catch { return; }
    this.touchCopy = usesTouchCopy(facts);
    if (usesTouchControls(facts)) this.input.coarse = true;
    document.documentElement.classList.toggle('touch-play', this.touchCopy);
    const list = document.getElementById('play-tips-list');
    if (list) fillPlayTips(list, this.touchCopy);
  }

  private readonly resize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.syncTouchMode();
  };
}
