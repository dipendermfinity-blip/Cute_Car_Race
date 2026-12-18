import { _decorator, Component, Node, Prefab, instantiate, MeshRenderer, gfx, Vec4, Vec3, input, Input, EventKeyboard, KeyCode, PhysicsSystem2D, Collider2D, Contact2DType, sys, ResolutionPolicy, view, UITransform, Label, RigidBody2D, Camera, tween, Tween, Vec2, ParticleSystem2D, HingeJoint2D, Sprite, SpriteFrame, Layers, randomRangeInt, sp, WheelJoint2D, CircleCollider2D, PolygonCollider2D, BoxCollider2D, ERigidBody2DType, Size, game, Game } from 'cc';
import { TerrainChunk } from './TerrainChunk_Script';
import { Global_Script } from './Global_Script';
import { Grass_Script } from './Grass_Script';
import { Grass_Fill_Script } from './Grass_Fill_Script';
import { generateObjects } from './WorldGenerator';
import { Audio_Script } from './Audio_Script';
import { GoogleAdMob } from './GoogleAdMob';
import { worldHeight, nearChasm, BRIDGE_LEDGE, TRENCH_WATER, TRENCH_RAMP, TRENCH_RAMP_H, trenchSpanFor, finishFlatStart, chasmWaterLevel } from './TerrainNoise';
import { WoodRamp } from './Wood_Ramp';
import { WaterPool } from './Water_Pool';
import { RopeBridge } from './Rope_Bridge';
import { CarTuning, getCarTuning, ICE_COAST_DRAG, ICE_WHEEL_FRICTION, SPACE_GRAVITY_SCALE, snowTuning, spaceTuning, WATER_BUOYANCY, WATER_DRAG, WATER_TURN_DRAG, WATER_PADDLE, WATER_PADDLE_MAX, MUD_SPEED, MUD_SPEED_DEEP, MUD_GRAB, MUD_STICK, MUD_STICK_DRIVING, MUD_WHEEL_STOP, WIND_GROUND, WIND_AIR, SEA_GRAVITY_SCALE, seaTuning, SEA_DRAG, SEA_SINK_DRAG, SEA_RISE_DRAG, VENT_LIFT, VENT_MAX_RISE, LAVA_BUOYANCY, LAVA_DRAG, LAVA_TURN_DRAG, LAVA_CRAWL, LAVA_CRAWL_MAX, LAVA_GRAB } from './Car_Physics_Config';
import { BubbleVent } from './Bubble_Vent';
import { LavaSmoke } from './Lava_Smoke';
import { RockFall } from './Rock_Fall';
import { LevelSound } from './Level_Sound';
import { GroundStrip } from './Ground_Strip';
import { MudPatch } from './Mud_Patch';
import { NightLights } from './Night_Lights';
import { WindGusts } from './Wind_Gusts';
import { StuntTracker } from './Stunt_Tracker';
import { HitEffects, HitBurst, FRUIT_COLORS, STAR_TRAIL, RGB } from './Hit_Effects';
import { Celebration } from './Celebration_Effects';
import { DirtSpray } from './Dirt_Spray';
import { Tutorial } from './Tutorial';
import { WorldTime } from './World_Time';
import { RaceOpponent, RaceHud } from './Race_Opponent';

const PTM_RATIO = 32;
/** Scenes with soft or slippery ground: tyres sliding on it scrape, they don't screech. */
const LOOSE_GROUND = new Set(["Beach", "Snow", "Dunes", "Undersea", "Space"]);
const DEG_TO_RAD = Math.PI / 180;

const { ccclass, property } = _decorator;

@ccclass('TerrainManager')
export class TerrainManager extends Component {

    @property(Node) camera: Node = null;
    @property(Node) bgNode: Node = null;
    @property(Node) carNode: Node = null;
    @property(Node) grassNode: Node = null;
    @property(Prefab) finishFlag: Prefab = null;
    /** Nature: the rope bridge (see RopeBridge), hung across the chasms in each level. */
    @property(Prefab) bridgePrefab: Prefab = null;
    /** Snow: the snowman obstacle's picture (it breaks into its hat, head and body when hit). */
    @property(SpriteFrame) snowmanFrame: SpriteFrame = null;
    /** No longer used (the tyres' dirt is drawn by DirtSpray); kept so the scenes' saved reference stays valid. */
    @property(Prefab) dirtParticle: Prefab = null;
    @property(Prefab) grassChunkPrefab: Prefab = null;
    @property(Prefab) terrainChunkPrefab: Prefab = null;

    @property(Prefab) particlePrefabs = [];
    @property(Prefab) collectablePrefabs = [];

    carSpeed = 0;
    car: Node = null;
    carBody: RigidBody2D = null;
    carSkeleton: sp.Skeleton = null;

    // Ground contact, measured every frame from the real ground shape (see updateGroundContact).
    // Physics contact events are not used for this: the ground collider is split into many small pieces
    // and their begin/end events made "in the air / on the ground" unreliable.
    wheel1Grounded = false;
    wheel2Grounded = false;
    bodyTouching = false;

    airTimer = 0;
    airZoom = 500;
    airDelay = 0.35;
    normalZoom = 320;
    isZoomedOut = false;
    groundY: number = 0;
    minJumpHeight: number = 30;
    maxJumpHeight: number = 300;

    gameEnded = false;
    maxUpsideTime = 5;
    levelFailed = false;
    /** How close (px) a wheel or the body must be to the ground to count as touching it. */
    private readonly WHEEL_GROUND_TOLERANCE = 4;
    private readonly BODY_GROUND_TOLERANCE = 2;
    /** Top edge of each grass chunk's collider, in this node's space: [x0, y0, x1, y1, ...] sorted by x. */
    private groundSurfaceCache: Map<number, number[]> = new Map();
    private firstGroundX: number = null;
    private wheelRadiusPx = 40;
    /** Points around the car body's collider outline (body-local), checked against the ground. */
    private bodySamplePoints: Vec2[] = [];
    private readonly groundTmpA = new Vec3();
    private readonly groundTmpB = new Vec3();
    // Separate scratch vectors for building the chunk cache, which can happen in the middle of a check
    private readonly surfaceTmpA = new Vec3();
    // Wheel positions in the car body's own space, used to put the car back on the ground as one piece
    private readonly wheelOffset1 = new Vec3();
    private readonly wheelOffset2 = new Vec3();
    // Where the last recovery hop started, to notice a car that is jammed and doesn't move at all
    private lastHopX: number = null;
    /** True while the car is stuck off its wheels and not moving (Jump then recovers it). */
    stuckOffWheels = false;
    private stuckTime = 0;
    private lastHopY = 0;
    private readonly surfaceTmpB = new Vec3();

    nextKM = 1;
    distance = 0;
    currentKM = 0;
    startCarX = 0;
    /** Where the level's distance (its spawns, and how far it goes before it is failed) is counted from: the
     *  start, or where the first-time tutorial ended. */
    private kmStartX = 0;
    /** While the first-time tutorial runs, the level itself waits: nothing spawns and its distance isn't counted. */
    private tutorialRunning = false;
    /** Tutorial's lean lesson: the furthest (degrees) the car leans either way, so holding a pedal never flips it. */
    private static readonly LESSON_LEAN_LIMIT = 45;
    /** The car's own tuning while the tutorial's lean lesson helps (null = not helping). */
    private leanAssistBase: CarTuning = null;
    smoothBgX = 0;
    /** The car's speed (m/s) smoothed, for how far ahead the camera looks. */
    private lookSpeed = 0;
    spawnX = -1536;
    chunkWidth = 512;
    rearWheel = null;
    frontWheel = null;
    globalTerrainX = 0;
    flagMaterial = null;
    fruitBasketSpawned = false;

    /** The pieces of ground, in order from the start (chunkWidth apart). Only those around the car exist: the ones
     *  far from it (null here) have been moved on to where it is (see keepGround). */
    chunks: Node[] = [];
    /** The first and last piece that exist. */
    private groundLo = 0;
    private groundHi = -1;
    /** How far ground is kept behind the car and made ahead of it (px): beyond the edges of the screen. */
    private static readonly GROUND_BEHIND = 2200;
    private static readonly GROUND_AHEAD = 2500;
    private readonly groundHeights = new Float32Array(GroundStrip.POINTS);
    skyLayers: Node[] = [];
    treeLayers: Node[] = [];
    grassChunks: Node[] = [];
    grassLayers: Node[] = [];
    mountainLayers: Node[] = [];
    activeObstacles: Node[] = [];

    skyOffset = 0;
    grassOffset = 0;
    prevSkyOffset = 0;
    mountainOffset = 0;
    prevGrassOffset = 0;
    prevMountainOffset = 0;

    tuning: CarTuning = getCarTuning("");
    wheelRadiusM = 1.25;
    totalMassKg = 1;
    groundAngleDeg = 0;
    airborneTime = 0;
    stunts: StuntTracker = null;
    private recoveringTime = 0;
    private airPedal = 0;
    private pedalAtTakeoff = 0;
    /** The car has been on its wheels since the level started. Before that (the drop onto the track at the
     *  start) the pedals don't turn it: holding RACE from the start would otherwise spin it into flips. */
    private settledOnTrack = false;
    /** Snow: icy ground (see snowTuning). */
    private onIce = false;
    /** Nature: the rope bridges built so far, the node they're in (in front of the ground, behind the car), and
     *  which chasms already have one. */
    private bridges: RopeBridge[] = [];
    private bridgeLayer: Node = null;
    private bridgeFrontLayer: Node = null;
    private bridgedZones = new Set<number>();
    /** Beach: the water in the trenches (behind and in front of the car), and which trenches have it. */
    private pools: WaterPool[] = [];
    private waterBackLayer: Node = null;
    private waterFrontLayer: Node = null;
    private filledTrenches = new Set<number>();
    /** Jungle: where the mud patches lie (world x), those drawn so far (in their own layer, behind the car), whether
     *  a tyre is in the mud, and per patch whether the car touched it crossing and whether that has been judged. */
    private mudZones: { start: number; end: number }[] = [];
    private mudPatches: MudPatch[] = [];
    private mudLayer: Node = null;
    /** (The near face of the mud goes in front of the car, so its tyres sink into it.) */
    private mudFrontLayer: Node = null;
    private drawnMud = new Set<number>();
    private inMud = false;
    private mudCrossing = new Map<MudPatch, { touched: boolean; done: boolean }>();
    private mudTmp = new Vec3();
    private mudVel = new Vec2();
    /** Night: the dark beyond the headlight beam. */
    private night: NightLights = null;
    /** Dunes: the wind gusts that push the car. */
    private wind: WindGusts = null;
    private windVel = new Vec2();
    /** Cave: rocks falling from the ceiling now and then (see RockFall). */
    private rockfall: RockFall = null;
    /** The level's running sounds (engine, background, water/lava/vent/wind loops): see LevelSound. */
    private levelSound: LevelSound = null;
    /** This frame's real length, without the slow motion: the sounds fade in real time. */
    private realDt = 0;
    /** For the one-shot sounds: how hard the car came down (m/s, while in the air), how far it has rolled since
     *  the last plank knock / snow crunch / mud squelch (px), when a bridge last creaked, how strongly a vent lifts it. */
    private fallSpeed = 0;
    private wasFlying = 0;
    private plankRoll = 0;
    private snowRoll = 0;
    private mudRoll = 0;
    private creakAt = 0;
    private ventLift = 0;
    private rockTmp = new Vec3();
    private rockTmp2 = new Vec3();
    /** Undersea: the water holds the car back (see applySea), and bubble vents lift it (where they are: world x). */
    private underSea = false;
    private ventXs: number[] = [];
    private vents: BubbleVent[] = [];
    private drawnVents = new Set<number>();
    private ventLayer: Node = null;
    private ventFrontLayer: Node = null;
    private inVent = false;
    private seaVel = new Vec2();
    private ventTmp = new Vec3();
    /** Beach: the wooden ramps before the trenches (in their own layer, behind the car). */
    private ramps: WoodRamp[] = [];
    private rampLayer: Node = null;
    /** Beach: the car is in the water (floating), how much of it was under last frame, and per trench whether
     *  the car got wet crossing it and whether that has been judged. */
    private inWater = false;
    /** Volcano: the trenches are full of lava, not water (see updateWater). */
    private lava = false;
    /** Volcano: smoke and embers off the car in the lava. */
    private lavaFx: LavaSmoke = null;
    private lastSubmerged = 0;
    private bubbleIn = 0;
    private trenchCrossing = new Map<number, { wet: boolean; done: boolean }>();
    /** How long a flip in progress has been touching the ground (see MAX_GROUND_SPIN). */
    private groundSpinTime = 0;
    /** A flip carries on through a touch of the ground (roof or tail scraping a crest) for at most this long
     *  (seconds). After that it is over: otherwise a car that lands mid-flip on a slope with RACE held keeps
     *  cartwheeling in place, racking up flips. */
    private static readonly MAX_GROUND_SPIN = 0.35;
    /** A spin the player started in the air with a fresh pedal press (1 = gas/backwards, -1 = brake/forwards).
     *  Kept while that pedal is held until the car is back on its wheels, so a touch doesn't stop the flip. */
    private spinDir = 0;
    private jumpRequestAge = 0;
    private readonly driveImpulse = new Vec2();
    private readonly wheelPosA = new Vec3();
    private readonly wheelPosB = new Vec3();

    currentFlagSpeed = 0.5;
    targetFlagSpeed: number;

    starCount: number = 0;
    fillRange: number = 0;
    /** Progress from fruit still flying to the basket (not shown on the bar until it lands). */
    private fillInFlight = 0;
    private fillTween: Tween<Sprite> = null;
    private basketMoveTween: Tween<Node> = null;
    totalRotation: number = 0;

    spawnCount = 0;
    maxSpawnsBeforeForce = 10;
    isFruitBasketSpawnedOnce = false;
    /** Stars placed since the last fruit. */
    private starsInARow = 0;
    /** Stars and fruit that fell on a trench, a bridge, mud or a vent: placed after it instead (see onKilometerReached). */
    private owedItems = 0;
    /** The last item's place on the ground, if the next gap may take one of those (see onKilometerReached). */
    private gapFromX = -Infinity;

    private readonly SKY_SPEED = 2;
    /** No ceiling: above this camera height (Canvas space) the background starts rising with the camera, so on
     *  big jumps the far hills and clouds stay along the bottom of the screen like a horizon instead of the
     *  view being empty sky. Normal hill driving keeps the camera below ~700, where this moves it by 30 px at most... */
    private readonly BG_FOLLOW_FROM_Y = 500;
    /** ...easing in over this distance (so the background doesn't suddenly change speed)... */
    private readonly BG_FOLLOW_EASE = 600;
    /** ...up to this share of the camera's climb (1 = glued to the camera, 0 = fixed). The sky colour above the
     *  sky picture is stretched upwards in start(), so however high the car goes there is never a gap. */
    private readonly BG_FOLLOW_SHARE = 0.9;
    private bgBaseY = 0;
    private readonly GRASS_SPEED = 6;
    private readonly MOUNTAIN_SPEED = 3;
    private readonly LAYER_RESET_LEFT = -1436;
    private readonly LAYER_RESET_RIGHT = 2872;

    private readonly contactDir2 = new Vec2();
    private readonly contactCenter = new Vec2();
    private readonly contactImpulse = new Vec2();

    private cachedCam: Camera = null;
    private uiCam: Camera = null;
    /** Stars shown in the HUD counter: a collected star counts there once it has flown into the HUD. */
    private hudStarCount = 0;
    /** Camera shake (crashing into a box): time left, its length, strength (px) and the offset applied now.
     *  The offset is added on top of the camera's follow position and taken off again before the next follow
     *  step, so the shake never pulls the camera off its path. */
    private shakeTime = 0;
    private shakeDuration = 0;
    private shakeStrength = 0;
    private shakeSeed = 0;
    private readonly shakeOffset = new Vec3();
    /** Level complete, waiting for the car to stop before zooming in and showing the popup. */
    private finishing = false;
    private finishTime = 0;
    private finishStillTime = 0;
    private readonly FINISH_MAX_WAIT = 4.5;
    /** At the end: how long the car has been on the ground but not on its wheels, and when it may hop again. */
    private finishOffWheels = 0;
    private finishHopWait = 0;
    private finishPlaced = false;
    /** Dirt thrown by the tyres. */
    private dirt: DirtSpray = null;
    private isGroundedStable = false;
    private wheel1RB: RigidBody2D = null;
    private wheel2RB: RigidBody2D = null;
    private cachedUITransform: UITransform = null;

    private readonly dir3 = new Vec3();
    private readonly carPos = new Vec3();
    private readonly tempVec = new Vec3();
    private readonly localPos = new Vec3();
    private readonly targetPos = new Vec3();

    private isReversing = false;
    private isAccelerating = false;


    private lastGroundedTime = 0;
    private groundedBuffer = 0.1;

    private lastHurdleSpawnKm: number = 0;
    private consecutiveHurdleCount: number = 0;

    onLoad(): void {
        // Normal speed (slow motion never carries over from another level)
        WorldTime.install();
        WorldTime.reset();
        let selectedCar = Global_Script.carArray.find(car => car.name === `${Global_Script.selectedCar}_Car`)

        // Inputs are static, so clear anything still held from the previous scene
        Global_Script.driveInput = 0;
        Global_Script.isBraking = false;
        Global_Script.jumpRequested = false;

        if (selectedCar) {
            this.tuning = getCarTuning(selectedCar.name);

            let newCarNode = instantiate(selectedCar)
            this.node.parent.addChild(newCarNode)
            newCarNode.setSiblingIndex(this.node.parent.getChildByName("BoxNode").getSiblingIndex())
            this.carNode = newCarNode;
        } else {
            console.log("No Car");
        }

        // Space: low gravity, and the car tuned for it
        const inSpace = Global_Script.ThemeName === "Space";
        // Undersea: light and floaty (half gravity), held back by the water, with a lower top speed
        this.underSea = Global_Script.ThemeName === "Undersea";
        TerrainManager.setWorldGravity(inSpace ? SPACE_GRAVITY_SCALE : this.underSea ? SEA_GRAVITY_SCALE : 1);
        if (inSpace) this.tuning = spaceTuning(this.tuning);
        if (this.underSea) {
            this.tuning = seaTuning(this.tuning);
            this.ventXs = TerrainManager.planVents();
        }
        // Nature: two chasms with rope bridges, a third and two thirds of the way along (a level is about 30 000
        // px; the first is after where a first-time tutorial ends)
        Global_Script.bridgeZones = [];
        if (Global_Script.ThemeName === "Nature" && this.bridgePrefab) {
            const ends = this.bridgePrefab.data;
            const p1 = ends?.getChildByName("point_1"), p2 = ends?.getChildByName("point_2");
            const span = p1 && p2 ? Math.abs(p2.position.x - p1.position.x) : 620;
            for (const at of [12000 + Math.random() * 3000, 23000 + Math.random() * 3000]) {
                Global_Script.bridgeZones.push({ start: at, end: at + span });
            }
        }
        // Beach: water-filled trenches with a ramp before each; jump them, or fall in and paddle out
        // Volcano: the same, filled with lava (the car sinks in it slowly and crawls out, and it costs fruit)
        this.lava = Global_Script.ThemeName === "Volcano";
        Global_Script.trenchZones = Global_Script.ThemeName === "Beach" || this.lava ? TerrainManager.planTrenches() : [];
        Global_Script.sizeTrench = Global_Script.trenchZones.length ? (z) => this.sizeTrench(z) : null;
        this.lipSpeed = this.tuning.topSpeed * TerrainManager.LIP_SPEED_GUESS;
        // Jungle: dark mud patches on the track that grab the car (jump them to keep the speed)
        // (The ground sinks a little under each, so the car sits down in the mud: planned on the plain ground first)
        Global_Script.mudZones = [];
        this.mudZones = Global_Script.ThemeName === "Jungle" ? TerrainManager.planMud() : [];
        Global_Script.mudZones = this.mudZones;
        // Snow: icy ground
        this.onIce = Global_Script.ThemeName === "Snow";
        if (this.onIce) this.tuning = snowTuning(this.tuning);

        let gameData = localStorage.getItem("gameData")
        let obj = JSON.parse(gameData)
        this.starCount = obj.StarCount;
        this.hudStarCount = obj.StarCount;
        this.node.parent.getChildByPath("UI/Star_Collect/Star_Count").getComponent(Label).string = obj.StarCount;
    }

    start() {
        this.car = this.carNode.getChildByName("Body");
        this.carBody = this.car.getComponent(RigidBody2D);
        this.carSkeleton = this.car.children[0].getComponent(sp.Skeleton)
        this.blendDriver();

        this.rearWheel = this.car.components[3];
        this.frontWheel = this.car.components[4];

        this.maxSpawnsBeforeForce = randomRangeInt(8, 20);

        this.wheel1RB = this.carNode.getChildByName("Wheel_1").getComponent(RigidBody2D);
        this.wheel2RB = this.carNode.getChildByName("Wheel_2").getComponent(RigidBody2D);
        this.car.inverseTransformPoint(this.wheelOffset1, this.wheel1RB.node.worldPosition);
        this.car.inverseTransformPoint(this.wheelOffset2, this.wheel2RB.node.worldPosition);

        // Rotation is handled by the drive code (tuning.airDamping etc.). Some prefabs (Crocodile, Giraffe)
        // have a body angular damping of 15, which would stop them from flipping in the air.
        this.carBody.angularDamping = 0;

        // Wheel size in metres, so the motor can spin the wheels at the real road speed
        const wheelNode = this.wheel1RB.node;
        const wheelCollider = wheelNode.getComponent(CircleCollider2D);
        if (wheelCollider) {
            this.wheelRadiusM = Math.max(0.1, wheelCollider.radius * Math.abs(wheelNode.worldScale.x) / PTM_RATIO);
        }
        this.wheelRadiusPx = this.wheelRadiusM * PTM_RATIO / Math.max(0.0001, Math.abs(this.node.worldScale.y));

        // Sample points around the body outline for the body-on-ground check
        const bodyCollider = this.car.getComponent(PolygonCollider2D);
        if (bodyCollider && bodyCollider.points.length > 0) {
            // Every outline point: skipping some lets the real contact point fall between samples
            const pts = bodyCollider.points;
            for (let i = 0; i < pts.length; i++) {
                this.bodySamplePoints.push(new Vec2(pts[i].x + bodyCollider.offset.x, pts[i].y + bodyCollider.offset.y));
            }
        }

        // Ice: the tyres slip (the motors spin them faster than the car goes)
        if (this.onIce) {
            for (const rb of [this.wheel1RB, this.wheel2RB]) {
                rb.getComponents(Collider2D).forEach(c => {
                    c.friction *= ICE_WHEEL_FRICTION;
                    c.apply();
                });
            }
        }

        this.cachedCam = this.camera.getComponent(Camera);
        this.uiCam = this.node.parent.getChildByName("UICamera").getComponent(Camera);
        this.uiCam.orthoHeight = this.cachedCam.orthoHeight;
        this.cachedUITransform = this.node.parent.getComponent(UITransform);

        this.startCarX = this.car.worldPosition.x;
        Global_Script.startCarX = this.startCarX
        this.kmStartX = this.startCarX;

        PhysicsSystem2D.instance.on(Contact2DType.BEGIN_CONTACT, this.beginContact, this);
        game.on(Game.EVENT_HIDE, this.saveStars, this);

        // Rope bridges go in their own layer, same space as the ground, drawn just behind the car
        if (Global_Script.bridgeZones.length) {
            this.bridgeLayer = this.makeGroundLayer("Bridges");
            // (Their posts in front of the car: it drives past behind them)
            this.bridgeFrontLayer = this.makeGroundLayer("Bridge_Posts");
            this.bridgeFrontLayer.setSiblingIndex(this.carNode.getSiblingIndex() + 1);
        }
        // ...and so do the Beach ramps, and the water (Beach trenches, Nature streams under the bridges); a
        // see-through layer of it goes in front of the car
        if (Global_Script.trenchZones.length) this.rampLayer = this.makeGroundLayer("Ramps");
        if (this.mudZones.length) {
            this.mudLayer = this.makeGroundLayer("Mud");
            this.mudFrontLayer = this.makeGroundLayer("Mud_Front");
            this.mudFrontLayer.setSiblingIndex(this.carNode.getSiblingIndex() + 1);
        }
        if (this.ventXs.length) {
            this.ventLayer = this.makeGroundLayer("Vents");
            this.ventFrontLayer = this.makeGroundLayer("Vent_Front");
            this.ventFrontLayer.setSiblingIndex(this.carNode.getSiblingIndex() + 1);
        }
        if (Global_Script.trenchZones.length || Global_Script.bridgeZones.length) {
            this.waterBackLayer = this.makeGroundLayer("Water_Back");
            this.waterFrontLayer = this.makeGroundLayer("Water_Front");
            this.waterFrontLayer.setSiblingIndex(this.carNode.getSiblingIndex() + 1);
            HitEffects.prewarmWaterSplash(this.node.parent);
            if (this.lava) this.lavaFx = new LavaSmoke(this.waterFrontLayer);
        }

        for (let i = 0; i < 10; i++) {
            this.recycleChunk()
        }
        this.driving = true;

        const bgRoot = this.bgNode;
        if (bgRoot) {
            this.bgBaseY = bgRoot.position.y;
            this.makeSkyEndless(bgRoot);
            for (const child of bgRoot.children) {
                const name = child.name;
                if (name.startsWith("Sky")) this.skyLayers.push(child);
                if (name.startsWith("Mountain")) this.mountainLayers.push(child);
                if (name.startsWith("Grass")) this.grassLayers.push(child);
                if (name.startsWith("Tree")) this.treeLayers.push(child);
            }
        }

        const carPos = this.car.getWorldPosition();
        const localPos = this.cachedUITransform.convertToNodeSpaceAR(new Vec3(carPos.x, carPos.y, 0));
        this.smoothBgX = localPos.x;

        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this.onKeyUp, this);

        // Dirt from the tyres, drawn just behind the car
        this.dirt = DirtSpray.create(this.node.parent, this.carNode.getSiblingIndex(), Global_Script.ThemeName);
        const terrainNode = this.node;
        this.dirt.groundAt = (x: number) => {
            const h = this.groundHeightAt(x - terrainNode.position.x);
            return h === null ? null : h + terrainNode.position.y;
        };

        // Collect / hit effects ready before the first hit
        HitBurst.prewarm(this.node.parent, 4);
        HitBurst.prewarm(this.node.parent.getChildByName("UI"), 6);
        this.planSnowmen();
        // Snow: the snowman burst ready too (its first time would otherwise hitch the game)
        if (Global_Script.ThemeName === "Snow" && this.snowmanFrame) HitEffects.prewarmSnowBurst(this.node.parent);

        // Air time / flip pop-ups, styled like the "Level" label, with the flip counter under the stars
        const uiNode = this.node.parent.getChildByName("UI");
        if (uiNode) {
            const styleLabel = uiNode.getChildByPath("Progress_Bar/Level_Label")?.getComponent(Label) ?? null;
            this.stunts = new StuntTracker(uiNode, styleLabel, uiNode.getChildByName("Star_Collect"));
            // A new player's first level: how to play, then the level itself
            if (Tutorial.shouldShow()) {
                this.tutorialRunning = true;
                Tutorial.begin(uiNode, () => this.gameEnded, this);
            }
        }

        // Night: dark beyond the headlight beam (over the car and the boxes, under the buttons)
        if (Global_Script.ThemeName === "Night") {
            const parent = this.carNode.parent;
            const boxes = parent.getChildByName("BoxNode");
            const over = Math.max(this.carNode.getSiblingIndex(), boxes ? boxes.getSiblingIndex() : 0) + 1;
            this.night = new NightLights(parent, over, {
                car: Global_Script.selectedCar,
                body: this.car,
                wheels: [this.wheel1RB.node, this.wheel2RB.node],
                wheelRadius: this.wheelRadiusPx * Math.abs(this.node.worldScale.y),
                camera: this.cachedCam,
                ended: () => this.gameEnded,
            });
        }

        // Dunes: gusts of wind that push the car back or forward (most in the air)
        if (Global_Script.ThemeName === "Dunes" && uiNode) {
            this.wind = new WindGusts(this.node.parent, uiNode, Global_Script.level);
        }
        // Cave: a rumble and a shake, then rocks drop from above (speed up or brake to get out from under them)
        if (Global_Script.ThemeName === "Cave") this.startRockfall();
        this.levelSound = new LevelSound(this.node, Global_Script.ThemeName);
        this.makeOpponent(uiNode);

        // e.g. "Jungle_Level_3"
        GoogleAdMob.getInstance().LevelStartLog(`${Global_Script.ThemeName}_Level_${Global_Script.level}`);
    }

    /**
     * The sky has no top: removes the invisible ceiling colliders that stopped the car (they were there so the
     * view couldn't rise past the end of the background picture), and stretches the plain sky colour above the
     * sky picture ("Blue_Sky") far upwards, keeping its bottom edge where it is.
     */
    private makeSkyEndless(bgRoot: Node) {
        bgRoot.walk(n => {
            if (n.name === "topCollider") n.active = false;
        });

        // The cave's top is a rock wall picture, not sky: a plain colour above it would show where the rock ends
        // ...and the pillars and stalactites in front of it would stop at the cave's ceiling line
        if (Global_Script.ThemeName === "Cave") {
            this.stackRockUpwards(bgRoot);
            this.stackPillarsUpwards(bgRoot);
        }

        const skyFill = bgRoot.getChildByName("Blue_Sky");
        if (skyFill) {
            const SKY_FILL_HEIGHT = 40000;
            const pos = skyFill.position;
            const scale = skyFill.scale;
            const bottom = pos.y - scale.y / 2;
            skyFill.setScale(scale.x, SKY_FILL_HEIGHT, scale.z);
            skyFill.setPosition(pos.x, bottom + SKY_FILL_HEIGHT / 2, pos.z);
        }
    }

    /**
     * Cave: stacks copies of the rock wall picture (the "BG" quad in each Mountain layer) above the original, so
     * the rock carries on however high the car flies. Every other copy is upside down, so each join is the
     * picture's own edge meeting its mirror image (no seam). The copies are children of the layer, so they
     * scroll with it.
     */
    private stackRockUpwards(bgRoot: Node) {
        const COPIES = 6; // with the background following the camera this covers far more than any flight
        for (const layer of bgRoot.children) {
            if (!layer.name.startsWith("Mountain")) continue;
            const rock = layer.getChildByName("BG");
            if (!rock || !rock.getComponent(MeshRenderer)) continue;

            const height = Math.abs(rock.scale.y);
            for (let k = 1; k <= COPIES; k++) {
                const copy = instantiate(rock);
                copy.name = `BG_Up_${k}`;
                layer.addChild(copy);
                copy.setPosition(rock.position.x, rock.position.y + height * k, rock.position.z);
                if (k % 2 === 1) {
                    copy.setScale(rock.scale.x, -height, rock.scale.z);
                    // A mirrored quad faces away from the camera, so it must not be culled
                    copy.getComponent(MeshRenderer).getMaterialInstance(0)
                        .overridePipelineStates({ rasterizerState: { cullMode: gfx.CullMode.NONE } });
                }
            }
        }
    }

    /**
     * Cave: the pillars ("Grass" layers, each node is the pillar picture itself) reach up to the ceiling line, where
     * the stalactites ("Upper_Part" in the "Tree" layers) hang. Above that line there was only the rock wall, so
     * on a high jump the pillars visibly ended. This stacks pillar copies above, every other one upside down so
     * the pillar shapes carry on across each join (a ceiling join, where pillar tops meet, then a floor join where
     * pillar bases meet, and so on). Every ceiling join gets stalactites hanging down, plus a mirrored row pointing
     * up into the upside-down pillars above. Copies are children of their layer, so they scroll with it.
     * The copies leave out the dark strip of ground along the bottom of the picture (normally hidden behind the
     * track), which would otherwise show as dark bars where the pillar bases meet.
     */
    private stackPillarsUpwards(bgRoot: Node) {
        const COPIES = 4;
        const SHOWN = 0.94; // share of the picture each copy shows, from the top (the rest is the ground strip)
        const noCull = (copy: Node) => copy.getComponent(MeshRenderer).getMaterialInstance(0)
            .overridePipelineStates({ rasterizerState: { cullMode: gfx.CullMode.NONE } });

        let copyHeight = 0; // in background units
        for (const layer of bgRoot.children) {
            if (!layer.name.startsWith("Grass") || !layer.getComponent(MeshRenderer)) continue;
            copyHeight = Math.abs(layer.scale.y) * SHOWN;

            const template = instantiate(layer); // taken before any copies are added under the layer
            for (let k = 1; k <= COPIES; k++) {
                const copy = instantiate(template);
                copy.name = `Pillars_Up_${k}`;
                layer.addChild(copy);
                // Local units of the layer are one whole picture, whose top edge is at 0.5
                copy.setPosition(0, 0.5 + (k - 0.5) * SHOWN, 0);
                copy.setScale(1, (k % 2 === 1 ? -1 : 1) * SHOWN, 1);
                const material = copy.getComponent(MeshRenderer).getMaterialInstance(0);
                material.setProperty("tilingOffset", new Vec4(1, SHOWN, 0, 0));
                if (k % 2 === 1) noCull(copy);
            }
            template.destroy();
        }
        if (copyHeight <= 0) return;

        for (const layer of bgRoot.children) {
            if (!layer.name.startsWith("Tree")) continue;
            const stalactites = layer.getChildByName("Upper_Part");
            if (!stalactites || !stalactites.getComponent(MeshRenderer)) continue;

            // Everything in the layer's own units
            const pos = stalactites.position;
            const scale = stalactites.scale;
            const ceiling = pos.y + Math.abs(scale.y) / 2; // the stalactites' top edge is the ceiling line
            const twoPillars = 2 * copyHeight / Math.abs(layer.scale.y);

            // Ceiling joins: the original line, then every two pillar pictures up
            for (let m = 0; 2 * m <= COPIES; m++) {
                const line = ceiling + m * twoPillars;
                if (m > 0) {
                    // Hanging down, like the original row
                    const down = instantiate(stalactites);
                    down.name = `Stalactites_Up_${m}`;
                    layer.addChild(down);
                    down.setPosition(pos.x, pos.y + m * twoPillars, pos.z);
                }
                if (2 * m < COPIES) {
                    // Mirrored above the line, pointing up into the upside-down pillars
                    const up = instantiate(stalactites);
                    up.name = `Stalactites_Mirror_${m}`;
                    layer.addChild(up);
                    up.setPosition(pos.x, 2 * line - pos.y, pos.z);
                    up.setScale(scale.x, -Math.abs(scale.y), scale.z);
                    noCull(up);
                }
            }
        }
    }

    /** How far the background is raised for a camera at height camY (0 during normal driving). */
    private bgFollowY(camY: number): number {
        const d = camY - this.BG_FOLLOW_FROM_Y;
        if (d <= 0) return 0;
        const ease = this.BG_FOLLOW_EASE;
        // Follow share eases in from 0 over `ease`, so the raise has no kink
        const raise = d < ease ? d * d / (2 * ease) : d - ease / 2;
        return this.BG_FOLLOW_SHARE * raise;
    }

    /** The world's normal gravity (from the project settings), kept the first time it is changed. */
    private static normalGravity: Vec2 = null;

    /** Sets the physics world's gravity to this share of normal (1 = normal). */
    static setWorldGravity(scale: number) {
        const physics = PhysicsSystem2D.instance;
        if (!TerrainManager.normalGravity) TerrainManager.normalGravity = physics.gravity.clone();
        const g = TerrainManager.normalGravity;
        physics.gravity = new Vec2(g.x * scale, g.y * scale);
    }

    onDestroy() {
        this.saveStars();
        game.off(Game.EVENT_HIDE, this.saveStars, this);
        // Leaving the level before it was completed or failed (pause menu Levels/Replay, back key)
        if (!this.gameEnded) {
            GoogleAdMob.getInstance().LevelExitLog();
        }
        // Back to normal gravity and speed (they are shared by the whole game), and no chasms in the next level
        TerrainManager.setWorldGravity(1);
        Global_Script.bridgeZones = [];
        Global_Script.trenchZones = [];
        Global_Script.sizeTrench = null;
        Global_Script.mudZones = [];
        this.night?.destroy();
        this.lavaFx?.destroy();
        this.rockfall?.destroy();
        this.levelSound?.destroy();
        this.wind?.destroy();
        WorldTime.reset();
        // The rain of a failed level loops (and thunder rolls on): they must not follow the player out
        Celebration.stopWeatherSounds();
    }

    /**
     * Dunes: a gust speeds the car up or slows it down along x (the body and both wheels alike, so it doesn't tip it):
     * a little on the ground, much more in the air.
     */
    private applyWind(dt: number) {
        const push = this.wind.push;
        if (push === 0) return;
        const airborne = !this.wheel1Grounded && !this.wheel2Grounded;
        const dv = push * (airborne ? WIND_AIR : WIND_GROUND) * dt;
        for (const rb of [this.carBody, this.wheel1RB, this.wheel2RB]) {
            const v = rb.linearVelocity;
            rb.linearVelocity = this.windVel.set(v.x + dv, v.y);
        }
    }

    lateUpdate(dt: number) {
        // (After the camera has moved this frame)
        this.night?.update(dt * WorldTime.scale);
    }

    /** The driver moves smoothly from one animation to the next (idle, driving, happy, sad) instead of jumping. */
    private blendDriver() {
        const names = ["Idle_EB", "Run", "Run_Happy", "Run_Sad"].filter(n => this.carSkeleton?.findAnimation(n));
        for (const from of names) for (const to of names) if (from !== to) this.carSkeleton.setMix(from, to, 0.2);
    }

    update(dt: number) {
        // The world standing still (the tutorial waiting for a tap) is the world's time, not the UI's
        WorldTime.tick(dt);
        this.realDt = dt;
        dt *= WorldTime.scale;
        // The rivals and the countdown go by the physics' clock, as the player's car does (see WorldTime.install:
        // a slow frame doesn't move the car further than 1/30 s), so a slow phone gives the rivals no head start
        const raceDt = WorldTime.frozen ? 0 : Math.min(1 / 30, Math.max(1 / 120, this.realDt)) * Math.max(0.02, WorldTime.scale);
        for (const r of this.rivals) r.update(raceDt);
        this.raceHud?.update(raceDt);
        // (The car's body is part of the driver's animation: it stops with the world. See UI_Script.showDriver)
        if (this.carSkeleton) this.carSkeleton.timeScale = WorldTime.scale;

        if (this.gameEnded) {
            this.wind?.update(dt, false);
            this.rockfall?.update(dt, false, () => { }, () => { });
            this.updateSounds(dt);
            this.stopShake();
            if (this.finishing) this.updateFinish(dt);
            return;
        }

        if (WorldTime.frozen) {
            this.updateSounds(0);
            return;
        }

        this.updateGroundContact();
        this.updateWater(dt);
        this.updateMud(dt);

        this.car.getWorldPosition(this.carPos);

        const carX = this.carPos.x;

        const distanceMeters = (carX - this.kmStartX) / 10;
        const distanceKm = distanceMeters / 100;

        if (distanceKm >= this.nextKM) {
            this.currentKM++;
            this.nextKM++;
            this.onKilometerReached(this.currentKM);
        }

        this.carSpeed = this.carBody.linearVelocity.x;

        // No tilt cap: the car rotates freely and can flip
        const currentAngleDeg = this.getBodyAngleDeg();

        // On the start line until the race countdown's GO (holding the gas through it starts the car on GO)
        const onGrid = this.raceHud?.holding ?? false, pedal = Global_Script.driveInput;
        if (onGrid) {
            Global_Script.driveInput = 0;
            Global_Script.jumpRequested = false;
        }
        this.applyDrive(dt, currentAngleDeg);
        if (onGrid) Global_Script.driveInput = pedal;
        if (this.wind) {
            this.wind.update(dt, !this.tutorialRunning);
            this.applyWind(dt);
        }
        // (No rockfall once the progress is full: the run to the flag is safe)
        this.rockfall?.update(dt, !this.tutorialRunning && !Global_Script.isGameFinished && this.fillRange < 1,
            (k) => this.shakeCamera(2 + 6 * k, 0.2), () => this.rockKnock());
        if (this.underSea) {
            this.applySea(dt);
            this.applyVents(dt);
        }

        const distanceFromStart = (carX - this.startCarX) / 10;
        if (distanceFromStart <= 0 && this.carSpeed < 0) {
            this.carBody.linearVelocity = new Vec2(0, this.carBody.linearVelocity.y);
        }

        this.cachedUITransform.convertToNodeSpaceAR(new Vec3(this.carPos.x, this.carPos.y, 0),);

        const converted = this.cachedUITransform.convertToNodeSpaceAR(new Vec3(this.carPos.x, this.carPos.y, 0));
        this.localPos.set(converted.x, converted.y, converted.z);
        // Past the finish flag without touching it (flown over it, or blown over it by a Dunes gust): it still counts
        if (this.finishLineX !== null && this.localPos.x > this.finishLineX + 150) this.finishHere();

        // Where the camera would be without the shake
        const currentCamPos = this.camera.getPosition().subtract(this.shakeOffset);

        // Looks ahead of the car by its speed: a smoothed speed, as the measured one wobbles from frame to frame
        // on bumpy ground (17 px per m/s, so a wobble would shake the camera at high speed)
        this.lookSpeed += (this.carSpeed - this.lookSpeed) * (1 - Math.exp(-4 * dt));
        this.targetPos.set(this.localPos.x + this.lookSpeed * 17, this.localPos.y, 1000);

        // Eases towards it at the same rate per second whatever the frame rate (as 5% / 3% a frame did at 60 fps)
        const lerpX = 1 - Math.pow(1 - 0.05, dt * 60);
        const lerpY = 1 - Math.pow(1 - 0.03, dt * 60);

        const smoothX = currentCamPos.x + (this.targetPos.x - currentCamPos.x) * lerpX;
        const smoothY = currentCamPos.y + (this.targetPos.y - currentCamPos.y) * lerpY;

        this.tempVec.set(smoothX, smoothY, 1000);
        this.updateShake(dt);
        this.camera.setPosition(this.tempVec.x + this.shakeOffset.x, this.tempVec.y + this.shakeOffset.y, 1000);

        this.keepGround(this.carPos.x);
        // (Bridges far from the car rest: they only swing and draw their ropes near it)
        for (const b of this.bridges) if (b.isValid) b.near = this.carPos.x > b.leftX - 2500 && this.carPos.x < b.rightX + 2500;

        const inAir = !this.wheel1Grounded && !this.wheel2Grounded;

        const isTouchingGround = this.wheel1Grounded || this.wheel2Grounded;

        if (isTouchingGround) {
            this.lastGroundedTime = 0;
        } else {
            this.lastGroundedTime += dt;
        }

        this.isGroundedStable = this.lastGroundedTime < this.groundedBuffer;
        // Time with neither the wheels nor the body touching the ground
        // (Floating in the water isn't flying)
        this.airborneTime = (isTouchingGround || this.bodyTouching || this.inWater) ? 0 : this.airborneTime + dt;

        if (this.stunts) {
            // The game turning the car (rolling it back onto its wheels, or levelling it in the air with no pedal
            // held) doesn't count towards a flip: only the player's own turning does
            const levelling = this.recoveringTime > 0
                || (this.airborneTime > 0.15 && this.spinDir === 0 && this.tuning.airReturnStrength > 0);
            this.stunts.update(dt, this.airborneTime > 0, currentAngleDeg, this.isOnWheels(currentAngleDeg), this.recoveringTime > 0, levelling);
        }
        this.updateSounds(dt);
        Global_Script.isGrounded = this.isGroundedStable;

        if (!inAir) {
            this.groundY = this.carPos.y;

            if (this.isZoomedOut) {
                this.isZoomedOut = false;
                tween(this.cachedCam).stop();
                tween(this.cachedCam).to(0.35, { orthoHeight: this.normalZoom }).start();
            }
        } else {
            const jumpHeight = this.carPos.y - this.groundY;

            if (jumpHeight > this.minJumpHeight) {
                const targetHeight = this.remap(
                    jumpHeight,
                    this.minJumpHeight,
                    this.maxJumpHeight,
                    this.normalZoom,
                    this.airZoom
                );

                this.isZoomedOut = true;
                this.cachedCam.orthoHeight += (targetHeight - this.cachedCam.orthoHeight) * Math.min(dt * 6, 1);
            } else {
                if (this.isZoomedOut) {
                    this.isZoomedOut = false;
                    tween(this.cachedCam).stop();
                    tween(this.cachedCam).to(0.35, { orthoHeight: this.normalZoom }).start();
                }
            }
        }

        this.scrollBackground(dt, this.carSpeed, this.tempVec.x, this.tempVec.y);

        this.emitDirt(dt);
    }

    /** Dirt thrown by each wheel on the ground, from how its tyre is really moving (see DirtSpray). */
    private emitDirt(dt: number) {
        if (!this.dirt) return;
        const rbs = [this.wheel1RB, this.wheel2RB];
        const grounded = [this.wheel1Grounded, this.wheel2Grounded];
        const nodeX = this.node.position.x, nodeY = this.node.position.y;
        for (let i = 0; i < 2; i++) {
            if (!grounded[i]) continue;
            const rb = rbs[i];
            const c = this.cachedUITransform.convertToNodeSpaceAR(rb.node.getWorldPosition(this.groundTmpA), this.groundTmpB);
            // The ground's slope under the wheel (this node's space) for its normal
            const hb = this.groundHeightAt(c.x - nodeX - 18), hf = this.groundHeightAt(c.x - nodeX + 18);
            let nx = 0, ny = 1;
            if (hb !== null && hf !== null) {
                const a = Math.atan2(hf - hb, 36);
                nx = -Math.sin(a);
                ny = Math.cos(a);
            }
            const v = rb.linearVelocity;
            const omega = rb.angularVelocity;
            const speedM = Math.hypot(v.x, v.y);
            // The tyres hardly ever really slip, so the driver's effort decides how the dirt flies:
            // - engine pulling (its target spin well above the wheel's): the tread digs in and throws dirt back
            //   as if spinning towards that speed. Strong when setting off, fading near top speed.
            // - braking (motor holding the wheel at 0 while the car still moves): dirt is ploughed forwards
            const joint = i === 0 ? this.rearWheel : this.frontWheel;
            const target = joint?.enableMotor ? joint.motorSpeed : 0;
            let spin = omega, brake = 0;
            const sameWay = Math.abs(omega) < 0.5 || Math.sign(target) === Math.sign(omega);
            if (this.gameEnded) {
                // Level over: the wheels are locked (the motor's last setting no longer turns them), so the car
                // only skids to a stop, ploughing a little dirt, and none once it stands still
                spin = 0;
                brake = speedM > 1.5 ? Math.min(1, speedM / 25) : 0;
            } else if (Math.abs(target) > 1 && sameWay) {
                const effort = Math.max(0, Math.min(1, (Math.abs(target) - Math.abs(omega)) / Math.abs(target)));
                spin = omega + (target - omega) * effort * 0.85;
            } else if ((Global_Script.isBraking || joint?.enableMotor) && speedM > 3) {
                // Braking (the wheels locked, skidding), or the motor pulling against the way it rolls
                spin = Global_Script.isBraking ? 0 : spin;
                brake = Math.min(1, speedM / 25);
            }
            this.dirt.mud = this.inMud;
            // (No dirt thrown up under the lava)
            if (this.lava && this.inWater) continue;
            this.dirt.emit(i, dt, c.x, c.y, v.x * PTM_RATIO, v.y * PTM_RATIO, spin, this.wheelRadiusPx, nx, ny, brake);
        }
    }

    updateLayers(layers: Node[], offset: number, prevOffset: number) {
        const delta = offset - prevOffset;
        for (const node of layers) {
            let x = node.position.x + delta;

            if (x < this.LAYER_RESET_LEFT) {
                x = this.LAYER_RESET_RIGHT + (x - this.LAYER_RESET_LEFT);
            } else if (x > this.LAYER_RESET_RIGHT) {
                x = this.LAYER_RESET_LEFT + (x - this.LAYER_RESET_RIGHT);
            }

            node.setPosition(x, node.position.y, node.position.z);
        }
    }

    /**
     * All driving physics in one place (touch buttons and keyboard only set Global_Script.driveInput).
     *
     * Pedals work like a hill-climb game:
     *  - Gas: drives forward. If the car is rolling backwards, it brakes first.
     *  - Brake: brakes while the car is moving forward, then reverses once it has slowed down.
     *  - On the ground the body leans back a little on gas and forward on brake.
     *  - In the air gas spins the car backwards (nose up) and brake spins it forwards, so the
     *    player can do back flips and front flips. There is no tilt cap.
     *
     * Speed comes mostly from a push through the body's centre of mass along the ground. A push
     * through the centre of mass does not rotate the car, so high speed does not cause wheelies.
     */
    applyDrive(dt: number, pitchDeg: number) {
        const T = this.tuning;
        let input = Global_Script.driveInput;

        const grounded = this.isGroundedStable;
        // Also when only the body rests on the ground (nose dug into a slope, belly on a crest)
        this.groundAngleDeg = (grounded || this.bodyTouching) ? this.getGroundAngleDeg() : 0;
        // Nose-up angle relative to the ground (positive = nose up while facing right)
        const relPitch = this.wrapDeg(pitchDeg - this.groundAngleDeg);

        const rad = this.groundAngleDeg * DEG_TO_RAD;
        const tx = Math.cos(rad);
        const ty = Math.sin(rad);
        const vel = this.carBody.linearVelocity;
        // Signed speed along the ground: positive = moving forward (to the right)
        const speedAlong = vel.x * tx + vel.y * ty;

        // Pressing against the direction of travel brakes; only below brakeToReverseSpeed does it drive the other way
        const braking = input !== 0 && speedAlong * input < -T.brakeToReverseSpeed;

        // No reversing behind the start line (braking there is still fine)
        if (input < 0 && !braking && this.car.worldPosition.x <= this.startCarX) input = 0;

        const mass = this.carBody.getMass() + this.wheel1RB.getMass() + this.wheel2RB.getMass();

        // Traction: only wheels actually on the ground can push or brake (half each), and never more than
        // tyre grip allows, which shrinks on steeper ground. So the car can't drive up a tall ridge on its
        // front tyre alone, and doesn't keep accelerating during the short "still grounded" grace period.
        // No drive while the car is tipped far over (e.g. standing on its tail with only the rear wheel down):
        // fades out between (maxDriveTiltDeg - 20) and maxDriveTiltDeg from the ground. The body touching the
        // ground doesn't stop it on its own: an upright car resting on its belly in a sharp valley must still
        // be able to drive out.
        const upright = this.clamp01((T.maxDriveTiltDeg - Math.abs(relPitch)) / 20);
        const wheelShare = (this.wheel1Grounded ? 0.5 : 0) + (this.wheel2Grounded ? 0.5 : 0);
        // An upright car stuck on its belly (on a sharp crest, both wheels off the ground) gets a gentle push,
        // as if sliding off, so it doesn't just sit there until the recovery hop
        const belly = (wheelShare === 0 && this.bodyTouching && Math.abs(relPitch) < 25) ? T.bellyTraction : 0;
        const wheelsTouching = (wheelShare > 0 ? wheelShare : belly) * upright;
        const gravityAccel = Math.abs(PhysicsSystem2D.instance.gravity.y) / PTM_RATIO;
        const gripAccel = T.gripCoefficient * gravityAccel * Math.max(0, Math.cos(rad)) * wheelsTouching;
        Global_Script.isBraking = braking && wheelsTouching > 0;

        this.wheel1RB.fixedRotation = false;
        this.wheel2RB.fixedRotation = false;

        if (braking) {
            // On the ground the wheels lock and the car skids on them (they don't turn), plus a steady slow-down
            // along the ground: not an instant stop, from top speed it takes a couple of seconds. In the air the
            // brake doesn't hold the wheels: they spin on freely.
            this.wheel1RB.angularDamping = 0;
            this.wheel2RB.angularDamping = 0;
            this.carBody.linearDamping = 0;
            this.setMotors(false, 0, 0);
            if (wheelsTouching > 0) {
                for (const rb of [this.wheel1RB, this.wheel2RB]) {
                    rb.angularVelocity = 0;
                    rb.fixedRotation = true;
                }
            }

            if (wheelsTouching > 0) {
                const decel = Math.min(T.brakeDecel * wheelsTouching, gripAccel);
                const dv = Math.min(Math.abs(speedAlong), decel * dt);
                const dir = -Math.sign(speedAlong);
                this.driveImpulse.set(tx * dv * mass * dir, ty * dv * mass * dir);
                this.carBody.applyLinearImpulseToCenter(this.driveImpulse, true);
            }
        } else if (input !== 0) {
            const topSpeed = input > 0 ? T.topSpeed : T.reverseSpeed;

            // How far the front has lifted past the gas lean: 0 = fine, 1 = fully lifted
            const leanTarget = input > 0 ? T.gasLeanDeg : 0;
            const lift = grounded ? this.clamp01(((relPitch - leanTarget) * input - T.liftStartDeg) / (T.liftFullDeg - T.liftStartDeg)) : 0;
            const torque = grounded ? T.motorTorque * (1 - T.liftTorqueCut * lift) : T.airMotorTorque;

            this.wheel1RB.angularDamping = 0;
            this.wheel2RB.angularDamping = 0;
            this.carBody.linearDamping = 0;
            this.setMotors(true, -input * topSpeed / this.wheelRadiusM, torque);

            if (wheelsTouching > 0) {
                const along = speedAlong * input;
                if (along < topSpeed) {
                    // Full push from standstill, fading out towards top speed, limited by grip
                    const fade = 1 - Math.max(0, along) / topSpeed;
                    const accel = Math.min(T.acceleration * fade * wheelsTouching, gripAccel);
                    const dv = accel * dt;
                    this.driveImpulse.set(tx * dv * mass * input, ty * dv * mass * input);
                    this.carBody.applyLinearImpulseToCenter(this.driveImpulse, true);
                }
            }
        } else {
            // Coasting (on ice it glides on)
            this.wheel1RB.angularDamping = this.onIce ? 0.1 : 0.5;
            this.wheel2RB.angularDamping = this.onIce ? 0.1 : 0.5;
            this.carBody.linearDamping = this.onIce ? ICE_COAST_DRAG : 0.3;
            this.setMotors(false, 0, 500);
        }

        // Pitch control
        let angVel = this.carBody.angularVelocity;

        // A flip in progress ends when the pedal is let go (or changed), on recovery, or once the car is back on
        // its wheels (a tyre down and roughly level with the slope, even if the belly scrapes too). Touching the
        // ground with the roof, nose or tail, or a tyre at a steep angle, on the way round doesn't end it, unless
        // it stays on the ground (rolling along it): then it ends after MAX_GROUND_SPIN.
        const landedOnWheels = (this.wheel1Grounded || this.wheel2Grounded) && Math.abs(relPitch) < this.stunts.goodLandingDeg;
        if (!this.settledOnTrack && this.airborneTime === 0 && landedOnWheels) this.settledOnTrack = true;
        this.groundSpinTime = (this.spinDir !== 0 && this.airborneTime === 0) ? this.groundSpinTime + dt : 0;
        if (this.spinDir !== 0 && (Global_Script.driveInput !== this.spinDir || this.recoveringTime > 0
            || (this.airborneTime === 0 && landedOnWheels) || this.groundSpinTime > TerrainManager.MAX_GROUND_SPIN)) {
            this.spinDir = 0;
            this.groundSpinTime = 0;
        }

        if (this.recoveringTime > 0) {
            // Recovery (automatic roll on the ground, or the hop from pressing Jump while stuck): steer the body
            // to upright until it is properly back on its wheels
            this.recoveringTime = this.isOnWheels(pitchDeg) ? 0 : this.recoveringTime - dt;
            const targetAngVel = Math.max(-T.recoverSpin, Math.min(T.recoverSpin, -pitchDeg * DEG_TO_RAD * 5));
            angVel += (targetAngVel - angVel) * Math.min(1, 10 * dt);
        } else if (this.spinDir !== 0 && this.airborneTime <= 0.15) {
            // Mid-flip and touching the ground (roof or tail scraping, a tyre clipping a crest) but not yet back
            // on its wheels: the held pedal keeps turning it exactly as in the air
            // ...with a firmer hold, since the ground's friction drags on the spin (the air has nothing to slow it)
            angVel = this.airSpin(dt, this.spinDir, angVel, T.pitchResponse);
        } else if (this.wheel1Grounded && Math.abs(relPitch) < 60) {
            // (Needs the rear wheel down: hanging from the front wheel on a ridge face, physics decides)
            // Lean back a little on gas, forward on brake; otherwise follow the ground
            const pedal = Global_Script.driveInput;
            const leanTarget = pedal > 0 ? T.gasLeanDeg : (pedal < 0 ? -T.brakeLeanDeg : 0);
            const err = relPitch - leanTarget;
            // Firm when leaning past the target in the pedal's direction (wheelie on gas, nose-dive on brake)
            const pastLean = pedal !== 0 && err * (pedal > 0 ? 1 : -1) > 0;
            const strength = pastLean ? T.antiWheelie : T.groundAlign;
            // Capped, so a steep landing (e.g. tail first on a ridge) is levelled off smoothly instead of
            // the car being flung forward; the cap also softens a violent spin from a hard landing
            // ...but well past a safe wheelie on gas (e.g. a strong car rearing up on a steep wall) it may correct
            // up to twice as fast, so powerful cars don't tip over backwards
            const rearingUp = pastLean && pedal > 0 ? this.clamp01((err - 15) / 20) : 0;
            const cap = T.maxPitchCorrection * (1 + rearingUp);
            const targetAngVel = Math.max(-cap, Math.min(cap, -err * strength));
            angVel += (targetAngVel - angVel) * Math.min(1, T.pitchResponse * dt);
        } else if (this.wheel2Grounded && !this.wheel1Grounded && relPitch < 0 && relPitch > -60
            && this.groundAngleDeg < T.frontOnlyLeanBackMaxSlope) {
            // Only the front tyre touches a driveable slope and the car is nose-down compared with it (e.g. coming
            // out of a dip onto an upslope): ease it back so the rear tyre comes down. Never on steep walls, so it
            // can't rotate a car onto a wall and stick it there; only ever turns nose-up. Ground contact only.
            const targetAngVel = Math.min(T.frontOnlyLeanBackCap, -relPitch * DEG_TO_RAD * T.frontOnlyLeanBack);
            if (angVel < targetAngVel) angVel += (targetAngVel - angVel) * Math.min(1, T.pitchResponse * dt);
        } else if (!this.wheel2Grounded && this.bodyTouching && relPitch > 25 && relPitch < 100) {
            // Landed on its tail (e.g. flew off a steep crest still pointing up) and wedged there with the front
            // tyre off the ground: ease it forward so it falls onto its wheels. The mirror image of the lean-back
            // above; ground contact only, so the air is not affected.
            const targetAngVel = -Math.min(T.frontOnlyLeanBackCap, relPitch * DEG_TO_RAD * T.frontOnlyLeanBack);
            if (angVel > targetAngVel) angVel += (targetAngVel - angVel) * Math.min(1, T.pitchResponse * dt);
        } else if (this.airborneTime > 0.15) {
            // Air control (only when nothing touches the ground, so it can't roll the car along on its roof):
            // gas spins backwards (nose up), brake spins forwards (nose down).
            // Eased like a hill-climb game: the pedal's effect ramps in smoothly, the spin glides towards
            // its target instead of jumping to it, and on release it keeps turning and slows down gently.
            let pedal = Global_Script.driveInput;
            // A pedal still held from before take-off (gas held over a ridge) doesn't turn the car, so it
            // flies level and lands on its wheels. Releasing it and pressing again in the air turns it (flips).
            if (pedal !== 0 && pedal === this.pedalAtTakeoff && T.airSpinNeedsFreshPress) pedal = 0;
            // The drop onto the track at the start isn't a jump: no turning until it has landed once
            if (!this.settledOnTrack) pedal = 0;

            if (pedal !== 0) {
                this.spinDir = pedal;
                angVel = this.airSpin(dt, pedal, angVel);
            } else if (T.airReturnStrength > 0) {
                this.airSpin(dt, 0, angVel); // eases the pedal ramp back down
                // Glide towards the slope of the ground below (no spring, so no wobble), so both wheels touch
                // down together. Levelling to flat instead would land the rear wheel first on a downhill and
                // fling the nose down.
                const tiltFromGround = this.wrapDeg(pitchDeg - this.getGroundAngleDeg());
                const targetAngVel = -tiltFromGround * DEG_TO_RAD * T.airReturnStrength;
                angVel += (targetAngVel - angVel) * (1 - Math.exp(-T.airLevelResponse * dt));
            } else {
                this.airSpin(dt, 0, angVel);
                angVel *= Math.exp(-T.airDamping * dt);
            }
        }

        // (Mid-flip, a touch is not a landing: the spin keeps its pedal ramp, and the held pedal stays "fresh")
        if (this.airborneTime <= 0.15 && this.spinDir === 0) this.airPedal = 0;
        // Remember the pedal held on the ground, to tell it apart from a fresh press in the air;
        // releasing or changing it in the air makes any later press "fresh"
        if (this.airborneTime === 0 && this.spinDir === 0) this.pedalAtTakeoff = Global_Script.driveInput;
        else if (Global_Script.driveInput !== this.pedalAtTakeoff) this.pedalAtTakeoff = 0;

        // Boost: holding gas in the air gives a gentle forward push (through the centre of mass, so it doesn't
        // turn the car). Better cars have more, which is what lets them pull ahead on hilly levels where cars
        // spend most of their time in the air. Fades out towards top speed.
        if (T.airBoost > 0 && this.airborneTime > 0.1 && Global_Script.driveInput > 0 && this.recoveringTime <= 0) {
            const forward = this.carBody.linearVelocity.x;
            if (forward < T.topSpeed) {
                const fade = 1 - Math.max(0, forward) / T.topSpeed;
                this.driveImpulse.set(mass * T.airBoost * fade * dt, 0);
                this.carBody.applyLinearImpulseToCenter(this.driveImpulse, true);
            }
        }

        // Soft landing: right after touching down, an impact can't whip the body round (e.g. the rear wheel
        // hitting the far side of a ridge first and flinging the nose down into a forward roll)
        // (Mid-flip it allows the car's full air spin, so touching the ground doesn't brake the flip)
        const spinCap = this.spinDir !== 0 ? Math.max(T.landingSpinCap, T.maxAirSpin) : T.landingSpinCap;
        if (this.airborneTime < T.landingWindow && this.recoveringTime <= 0 && Math.abs(angVel) > spinCap) {
            angVel = Math.sign(angVel) * spinCap;
        }

        // Tutorial's lean lesson: the car leans, it doesn't flip. Holding a pedal holds the lean: past
        // LESSON_LEAN_LIMIT a soft wall stops the turn (and eases it back a little).
        if (this.leanAssistBase && this.airborneTime > 0) {
            const limit = TerrainManager.LESSON_LEAN_LIMIT;
            const toBack = (limit - pitchDeg) * DEG_TO_RAD * 6, toFront = (-limit - pitchDeg) * DEG_TO_RAD * 6;
            angVel = Math.max(toFront, Math.min(toBack, angVel));
        }

        this.carBody.angularVelocity = angVel;

        // A bit more gravity in the air so flights over crests are lower and shorter
        const gravity = this.airborneTime > 0.1 ? T.airGravityScale : 1;
        if (this.carBody.gravityScale !== gravity) {
            this.carBody.gravityScale = gravity;
            this.wheel1RB.gravityScale = gravity;
            this.wheel2RB.gravityScale = gravity;
        }

        this.handleJump(dt);
        this.recoverIfStuck(dt, pitchDeg);
    }

    /**
     * Jump button / up arrow set Global_Script.jumpRequested. The car only jumps with a tyre actually on
     * the ground (not during the short "still grounded" grace period after leaving it). If it is stuck off its
     * wheels (roof, side, belly, tail), Jump instead hops it and rolls it upright: this is the only way out,
     * nothing happens automatically. The request waits a short moment, so a press just before a tyre touches
     * down still jumps.
     */
    private handleJump(dt: number) {
        if (!Global_Script.jumpRequested) {
            this.jumpRequestAge = 0;
            return;
        }

        if (this.stuckOffWheels && this.recoveringTime <= 0) {
            Global_Script.jumpRequested = false;
            this.jumpRequestAge = 0;
            this.recoverWithJump();
            return;
        }

        if (this.wheel1Grounded || this.wheel2Grounded) {
            Global_Script.jumpRequested = false;
            this.jumpRequestAge = 0;
            Global_Script.isGrounded = false;
            this.isGroundedStable = false;

            const mass = this.carBody.getMass() + this.wheel1RB.getMass() + this.wheel2RB.getMass();
            // Cancel any downward speed first, so a jump pressed just before touching down still launches at
            // the full jump speed instead of a weak hop
            const falling = Math.max(0, -this.carBody.linearVelocity.y);
            this.driveImpulse.set(0, mass * (this.tuning.jumpSpeed + falling));
            this.carBody.applyLinearImpulseToCenter(this.driveImpulse, true);
            Audio_Script.instance.play(`Jump_${randomRangeInt(1, 3)}`);
            return;
        }

        this.jumpRequestAge += dt;
        if (this.jumpRequestAge > 0.15) {
            Global_Script.jumpRequested = false;
            this.jumpRequestAge = 0;
        }
    }

    /**
     * If the car is stuck and not properly on its wheels (on its roof, side, belly, or standing on its tail with
     * only the rear wheel down) and isn't moving, hop it back onto its wheels.
     */
    /**
     * Works out whether the car is stuck off its wheels (on its roof, side, belly, or standing on its tail) and
     * not moving. After a moment it rolls itself back upright on the ground, with no hop; the player can also
     * press Jump to get out straight away (see handleJump).
     */
    private recoverIfStuck(dt: number, pitchDeg: number) {
        const T = this.tuning;
        const vel = this.carBody.linearVelocity;
        const touchingSomething = this.wheel1Grounded || this.wheel2Grounded || this.bodyTouching;
        this.stuckOffWheels = touchingSomething && !this.isOnWheels(pitchDeg) && vel.length() < 2.5;

        // Count down rather than reset when the car briefly looks un-stuck (rocking, a wobble), so it still recovers
        this.stuckTime = this.stuckOffWheels ? this.stuckTime + dt : Math.max(0, this.stuckTime - dt);

        // Once properly back on its wheels, forget the last recovery
        if (this.isOnWheels(pitchDeg)) this.lastHopX = null;

        // Stuck for a while: roll back upright on the ground (no jump). applyDrive steers it while recoveringTime runs.
        if (this.stuckTime >= T.recoverAfterSec && this.recoveringTime <= 0 && Math.abs(pitchDeg) > 30) {
            this.stuckTime = 0;
            this.recoveringTime = 2;
        }
        // High-centred at a rope bridge's end (level, its nose on the ledge, the driven wheel in the air over the
        // dip) with the gas held: the hop Jump would give, done for the player
        // (Sooner than the roll back upright: the player is pressing on and it's plain the car can't move)
        else if (this.stuckTime >= 0.7 && this.recoveringTime <= 0 && Global_Script.driveInput > 0 && this.nearBridge(150)) {
            this.stuckTime = 0;
            this.recoverWithJump();
        }
    }

    /** Jump pressed while stuck: hop and roll upright, or if the last hop didn't move it at all, set it back down. */
    private recoverWithJump() {
        const T = this.tuning;

        // If the previous recovery hop didn't move the car at all, it is jammed into the ground (a hop can't free
        // it): put it back down on the nearest gentle stretch of ground ahead, upright and matched to the slope
        const here = this.car.worldPosition;
        const jammed = this.lastHopX !== null && Math.abs(here.x - this.lastHopX) + Math.abs(here.y - this.lastHopY) < 32;
        this.lastHopX = here.x;
        this.lastHopY = here.y;
        if (jammed && this.placeCarOnGround(96)) {
            this.lastHopX = null;
            return;
        }

        const mass = this.carBody.getMass() + this.wheel1RB.getMass() + this.wheel2RB.getMass();
        // Up, plus a nudge forward so it doesn't land back on whatever trapped it (e.g. high-centred on a crest)
        this.driveImpulse.set(mass * T.recoverHopForward, mass * T.recoverHopSpeed);
        this.carBody.applyLinearImpulseToCenter(this.driveImpulse, true);
        // applyDrive then steers it to upright until it lands (or for at most 1.5 s)
        this.recoveringTime = 1.5;
        Audio_Script.instance.play(`Jump_${randomRangeInt(1, 3)}`);
    }

    /**
     * Last-resort recovery: puts the car down on the ground `aheadPx` further on, upright and matched to the
     * slope, with no speed. Used only when the car is jammed into the terrain and a hop can't free it.
     */
    private placeCarOnGround(aheadPx: number): boolean {
        this.node.inverseTransformPoint(this.groundTmpA, this.car.worldPosition);
        // Nearest gentle stretch (under 25°) from aheadPx onwards, so it is never set down against a wall
        let x = NaN, g = 0, slope = 0;
        for (let probe = this.groundTmpA.x + aheadPx; probe < this.groundTmpA.x + aheadPx + 1600; probe += 32) {
            const h = this.groundHeightAt(probe), hb = this.groundHeightAt(probe - 40), hf = this.groundHeightAt(probe + 40);
            if (h === null || hb === null || hf === null) continue;
            const a = Math.atan2(hf - hb, 80);
            if (Math.abs(a) < 25 * DEG_TO_RAD) { x = probe; g = h; slope = a; break; }
        }
        if (isNaN(x)) return false;
        // Lift the body so the lower wheel sits just above the ground
        const lift = Math.max(-this.wheelOffset1.y, -this.wheelOffset2.y) + this.wheelRadiusPx + 15;
        this.groundTmpA.set(x - Math.sin(slope) * lift, g + Math.cos(slope) * lift, 0);
        Vec3.transformMat4(this.groundTmpB, this.groundTmpA, this.node.worldMatrix);

        this.car.setWorldPosition(this.groundTmpB);
        this.car.setWorldRotationFromEuler(0, 0, slope / DEG_TO_RAD);
        const m = this.car.worldMatrix;
        Vec3.transformMat4(this.groundTmpA, this.wheelOffset1, m);
        this.wheel1RB.node.setWorldPosition(this.groundTmpA);
        Vec3.transformMat4(this.groundTmpA, this.wheelOffset2, m);
        this.wheel2RB.node.setWorldPosition(this.groundTmpA);

        for (const rb of [this.carBody, this.wheel1RB, this.wheel2RB]) {
            rb.linearVelocity = new Vec2(0, 0);
            rb.angularVelocity = 0;
        }
        this.recoveringTime = 0;
        // (Set down upright: that turn isn't a flip)
        this.stunts?.skipTurn();
        return true;
    }

    /**
     * Works out, from positions alone, whether each wheel and the body touch the ground. It compares them
     * with the actual top edge of the grass colliders, so it can't be fooled by missed or doubled
     * physics contact events.
     */
    private updateGroundContact() {
        this.wheel1Grounded = this.isWheelOnGround(this.wheel1RB.node);
        this.wheel2Grounded = this.isWheelOnGround(this.wheel2RB.node);
        this.bodyTouching = this.isBodyOnGround();
    }

    private isWheelOnGround(wheel: Node): boolean {
        this.node.inverseTransformPoint(this.groundTmpA, wheel.worldPosition);
        const cx = this.groundTmpA.x;
        const cy = this.groundTmpA.y;
        const reach = this.wheelRadiusPx + this.WHEEL_GROUND_TOLERANCE;

        const below = this.groundHeightAt(cx);
        if (below === null) return false;
        // Straight below is within reach (or the wheel has sunk in): touching
        if (cy - below <= reach) return true;
        // On a slope the closest ground point is off to the side: check the nearby ground segments
        if (cy - below > reach * 2) return false;

        let touching = false;
        this.forEachGroundSegment(cx - reach, cx + reach, (x0, y0, x1, y1) => {
            if (!touching && this.distanceToSegment(cx, cy, x0, y0, x1, y1) <= reach) touching = true;
        });
        return touching;
    }

    private isBodyOnGround(): boolean {
        const m = this.car.worldMatrix;
        for (const p of this.bodySamplePoints) {
            this.groundTmpA.set(p.x, p.y, 0);
            Vec3.transformMat4(this.groundTmpA, this.groundTmpA, m);
            this.node.inverseTransformPoint(this.groundTmpB, this.groundTmpA);
            const px = this.groundTmpB.x;
            const py = this.groundTmpB.y;
            const ground = this.groundHeightAt(px);
            if (ground !== null && py <= ground + this.BODY_GROUND_TOLERANCE) return true;
        }
        return false;
    }

    /** Height of the ground collider's top edge at x (this node's space), or null if no ground exists there. */
    private groundHeightAt(x: number): number | null {
        // Over a rope bridge, its deck is the ground
        const deck = this.bridgeAt(x)?.deckHeightAt(x);
        if (deck !== null && deck !== undefined) return deck;
        // On a wooden ramp, its deck (where it's above the ground)
        const ramp = this.rampAt(x)?.heightAt(x) ?? null;
        const ground = this.grassHeightAt(x);
        if (ramp === null) return ground;
        return ground === null ? ramp : Math.max(ramp, ground);
    }

    /** Height of the grass collider's top edge alone at x (this node's space), or null if there's none. */
    private grassHeightAt(x: number): number | null {
        const pts = this.groundPointsNear(x);
        if (!pts) return null;
        for (let i = 0; i + 3 < pts.length; i += 2) {
            const x0 = pts[i], x1 = pts[i + 2];
            if (x >= x0 && x <= x1) {
                const t = x1 > x0 ? (x - x0) / (x1 - x0) : 0;
                return pts[i + 1] + (pts[i + 3] - pts[i + 1]) * t;
            }
        }
        return null;
    }

    private forEachGroundSegment(xMin: number, xMax: number, visit: (x0: number, y0: number, x1: number, y1: number) => void) {
        for (const b of this.bridges) {
            if (b.isValid && xMax >= b.leftX && xMin <= b.rightX) b.forEachDeckSegment(xMin, xMax, visit);
        }
        for (const r of this.ramps) {
            if (r.isValid && xMax >= r.leftX && xMin <= r.rightX) r.forEachSegment(xMin, xMax, visit);
        }
        const first = this.groundChunkIndex(xMin);
        const last = this.groundChunkIndex(xMax);
        if (first === null || last === null) return;
        for (let c = first; c <= last; c++) {
            const pts = this.groundSurface(c);
            if (!pts) continue;
            for (let i = 0; i + 3 < pts.length; i += 2) {
                if (pts[i + 2] < xMin || pts[i] > xMax) continue;
                visit(pts[i], pts[i + 1], pts[i + 2], pts[i + 3]);
            }
        }
    }

    private groundPointsNear(x: number): number[] | null {
        const c = this.groundChunkIndex(x);
        if (c === null) return null;
        const pts = this.groundSurface(c);
        if (pts && pts.length >= 4 && x > pts[pts.length - 2] && c + 1 < this.grassChunks.length) {
            return this.groundSurface(c + 1);
        }
        return pts;
    }

    /** Index of the grass chunk under x (chunks are laid side by side, chunkWidth apart). */
    private groundChunkIndex(x: number): number | null {
        if (this.grassChunks.length === 0) return null;
        if (this.firstGroundX === null) {
            const pts = this.groundSurface(0);
            if (!pts) return null;
            this.firstGroundX = pts[0];
        }
        const c = Math.floor((x - this.firstGroundX) / this.chunkWidth);
        return Math.max(0, Math.min(this.grassChunks.length - 1, c));
    }

    /** The top edge of a piece of ground's collider (by its place in grassChunks), converted to this node's space once
     *  and cached (also for after the piece has been moved on). */
    private groundSurface(index: number): number[] | null {
        const cached = this.groundSurfaceCache.get(index);
        if (cached) return cached;
        const chunk = this.grassChunks[index];
        if (!chunk || !chunk.isValid) return null;

        const collider = chunk.getComponentInChildren(PolygonCollider2D);
        if (!collider || collider.points.length < 3) return null;

        // The collider is the ground's top edge plus two bottom corners; keep the top edge only
        const local = collider.points;
        let minY = Infinity;
        for (const p of local) minY = Math.min(minY, p.y);

        const m = collider.node.worldMatrix;
        const top: { x: number, y: number }[] = [];
        for (const p of local) {
            if (p.y <= minY + 1) continue;
            this.surfaceTmpA.set(p.x + collider.offset.x, p.y + collider.offset.y, 0);
            Vec3.transformMat4(this.surfaceTmpA, this.surfaceTmpA, m);
            this.node.inverseTransformPoint(this.surfaceTmpB, this.surfaceTmpA);
            top.push({ x: this.surfaceTmpB.x, y: this.surfaceTmpB.y });
        }
        if (top.length < 2) return null;
        top.sort((a, b) => a.x - b.x);

        const flat: number[] = [];
        for (const p of top) flat.push(p.x, p.y);
        this.groundSurfaceCache.set(index, flat);
        return flat;
    }

    private distanceToSegment(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
        const dx = x1 - x0, dy = y1 - y0;
        const lenSq = dx * dx + dy * dy;
        let t = lenSq > 0 ? ((px - x0) * dx + (py - y0) * dy) / lenSq : 0;
        t = Math.max(0, Math.min(1, t));
        const ex = x0 + dx * t - px, ey = y0 + dy * t - py;
        return Math.sqrt(ex * ex + ey * ey);
    }

    /** True when the wheels (and not the body) touch the ground and the car is roughly level with it. */
    /**
     * The player's pedal spin, eased like a hill-climb game: the pedal's effect ramps in smoothly and the spin
     * glides towards its target instead of jumping to it. pedal 0 just eases the ramp back down.
     * Gas (1) spins backwards (nose up), brake (-1) forwards (nose down).
     */
    private airSpin(dt: number, pedal: number, angVel: number, response = this.tuning.airSpinResponse): number {
        const T = this.tuning;
        const rampStep = dt / Math.max(0.01, T.airSpinRampSec);
        this.airPedal += Math.max(-rampStep, Math.min(rampStep, pedal - this.airPedal));
        if (pedal === 0) return angVel;

        const m = Math.abs(this.airPedal);
        const eased = Math.sign(this.airPedal) * m * m * (3 - 2 * m); // smoothstep
        const targetAngVel = eased * T.maxAirSpin;
        return angVel + (targetAngVel - angVel) * (1 - Math.exp(-response * dt));
    }

    private isOnWheels(angleDeg: number): boolean {
        if (!(this.wheel1Grounded || this.wheel2Grounded) || this.bodyTouching) return false;
        return Math.abs(this.wrapDeg(angleDeg - this.getGroundAngleDeg())) < this.stunts.goodLandingDeg;
    }

    private setMotors(enable: boolean, speed: number, maxTorque: number) {
        this.rearWheel.enableMotor = enable;
        this.rearWheel.motorSpeed = speed;
        this.rearWheel.maxMotorTorque = maxTorque;
        this.frontWheel.enableMotor = enable;
        this.frontWheel.motorSpeed = speed;
        this.frontWheel.maxMotorTorque = maxTorque;
    }

    /** Slope of the ground between the two wheels, in degrees (positive = uphill to the right). */
    private getGroundAngleDeg(): number {
        // Terrain chunks are placed at spawnX in this node, and built from worldHeight(globalTerrainX + x)
        const terrainOffset = this.globalTerrainX - this.spawnX;
        this.node.inverseTransformPoint(this.wheelPosA, this.wheel1RB.node.worldPosition);
        this.node.inverseTransformPoint(this.wheelPosB, this.wheel2RB.node.worldPosition);

        // Measure left to right whichever way up the car is (upside down, the wheels swap sides,
        // which would otherwise give a slope near 180°)
        let x1 = Math.min(this.wheelPosA.x, this.wheelPosB.x);
        let x2 = Math.max(this.wheelPosA.x, this.wheelPosB.x);
        if (x2 - x1 < 1) x2 = x1 + 1;

        // (On a rope bridge, its deck; on a ramp, its deck where it's above the ground)
        const at = (x: number) => this.bridgeAt(x)?.deckHeightAt(x)
            ?? Math.max(worldHeight(x + terrainOffset), this.rampAt(x)?.heightAt(x) ?? -Infinity);
        const h1 = at(x1), h2 = at(x2);
        return Math.atan2(h2 - h1, x2 - x1) / DEG_TO_RAD;
    }

    /**
     * Body angle in degrees (-180..180, positive = nose up while facing right), read from the direction
     * the body actually points. eulerAngles.z can't be used once the car tips past 90°: the rotation
     * can come back as an equivalent flipped 3D rotation with z near 0, so an upside-down car reads as level.
     */
    private getBodyAngleDeg(): number {
        const q = this.car.worldRotation;
        const axisX = 1 - 2 * (q.y * q.y + q.z * q.z);
        const axisY = 2 * (q.x * q.y + q.w * q.z);
        return Math.atan2(axisY, axisX) / DEG_TO_RAD;
    }

    /** Angle in degrees wrapped to -180..180. */
    private wrapDeg(deg: number): number {
        deg = deg % 360;
        if (deg > 180) deg -= 360;
        if (deg < -180) deg += 360;
        return deg;
    }

    private clamp01(v: number): number {
        return Math.max(0, Math.min(1, v));
    }

    private remap(value: number, inMin: number, inMax: number, outMin: number, outMax: number): number {
        return outMin + (outMax - outMin) * Math.max(0, Math.min(1, (value - inMin) / (inMax - inMin)));
    }

    /**
     * Keeps ground around the car, at most one piece a frame: new ground ahead as it drives on, and the ground it
     * already passed when it turns back. The pieces left far behind (or ahead) are used again for it, so driving makes
     * nothing new and the level doesn't fill up with ground nobody sees (both made the game stutter on phones).
     */
    private keepGround(carX: number) {
        const pieces = this.chunks.length, lo = this.groundLo, hi = this.groundHi;
        this.keepGroundPiece(carX);
        // One thing a frame: new ground, or else the next thing waiting to be put on it
        if (this.chunks.length === pieces && this.groundLo === lo && this.groundHi === hi) this.dueWork.shift()?.();
    }

    /** Things to put on the ground far ahead (bridges in steps, water, stars and fruit), one a frame. Made all at once
     *  they were a visible hitch on a phone. */
    private dueWork: (() => void)[] = [];
    /** The level has been set up (until then nobody sees a long frame, and things are made at once). */
    private driving = false;
    private soon(work: () => void) {
        if (this.driving) this.dueWork.push(work); else work();
    }

    private keepGroundPiece(carX: number) {
        const leftOf = (i: number) => this.spawnX - (this.chunks.length - i) * this.chunkWidth;
        if (this.groundLo > 0 && leftOf(this.groundLo) > carX - TerrainManager.GROUND_BEHIND) {
            this.placeGround(this.groundLo - 1, carX);
        } else if (this.groundHi < this.chunks.length - 1) {
            if (leftOf(this.groundHi + 1) < carX + TerrainManager.GROUND_AHEAD) this.placeGround(this.groundHi + 1, carX);
        } else if (carX + TerrainManager.GROUND_AHEAD > this.spawnX) {
            this.recycleChunk(carX);
        }
    }

    /** Puts a piece of ground in place `index` (next to the ones there): a spare one from far off, or else a new one. */
    private placeGround(index: number, carX: number) {
        const back = (this.chunks.length - index) * this.chunkWidth;
        const x = this.spawnX - back, worldX = this.globalTerrainX - back;
        let [chunk, grass] = this.takeSpareGround(carX, index > this.groundHi);
        if (!chunk) {
            chunk = instantiate(this.terrainChunkPrefab);
            grass = instantiate(this.grassChunkPrefab);
            this.node.addChild(chunk);
            this.grassNode.addChild(grass);
        }
        chunk.setPosition(x, 0, 0);
        grass.setPosition(x, 0, 0);

        const heights = this.groundHeights;
        for (let i = 0; i < GroundStrip.POINTS; i++) heights[i] = worldHeight(worldX + i * GroundStrip.STEP);
        chunk.getComponent(TerrainChunk).generate(heights);
        grass.getComponentInChildren(Grass_Script).generate(worldX, heights);
        grass.getComponentInChildren(Grass_Fill_Script).generate(worldX, heights);

        this.chunks[index] = chunk;
        this.grassChunks[index] = grass;
        this.groundLo = Math.min(this.groundLo, index);
        this.groundHi = Math.max(this.groundHi, index);
    }

    /** Takes the furthest piece behind the car (`ahead`: ground is needed ahead) or ahead of it, if it is out of sight. */
    private takeSpareGround(carX: number, ahead: boolean): [Node, Node] | [null, null] {
        if (this.groundHi <= this.groundLo) return [null, null];
        const i = ahead ? this.groundLo : this.groundHi;
        const left = this.spawnX - (this.chunks.length - i) * this.chunkWidth;
        const spare = ahead ? left + this.chunkWidth < carX - TerrainManager.GROUND_BEHIND
            : left > carX + TerrainManager.GROUND_AHEAD + this.chunkWidth;
        if (!spare) return [null, null];
        // (Its surface is still asked for after it has gone)
        this.groundSurface(i);
        const pair: [Node, Node] = [this.chunks[i], this.grassChunks[i]];
        this.chunks[i] = null;
        this.grassChunks[i] = null;
        if (ahead) this.groundLo++; else this.groundHi--;
        return pair;
    }

    /** Makes the next piece of ground, and what stands on it. */
    recycleChunk(carX = -Infinity) {
        this.placeGround(this.chunks.length, carX);

        this.spawnX += this.chunkWidth;
        this.globalTerrainX += this.chunkWidth;
        this.buildDueBridges();
        this.fillDueTrenches();
        this.drawDueMud();
        this.drawDueVents();

        if (this.fillRange === 1 && !Global_Script.isGameFinished) {
            Global_Script.isGameFinished = true;
            Global_Script.endFlatStartX = finishFlatStart(this.globalTerrainX);

            this.node.parent.getChildByName("BoxNode").active = false;

            this.scheduleOnce(() => {
                const fullyFlatX = Global_Script.endFlatStartX + Global_Script.endFadeRange;
                this.spawnFinishFlag(fullyFlatX);
            }, 0.05);
        }
    }

    /**
     * Hangs a rope bridge across each chasm once the ground past it has been made. Once the level is over, chasms
     * not reached yet are dropped (the ground flattens out for the finish).
     */
    private buildDueBridges() {
        if (!this.bridgeLayer || !this.bridgePrefab) return;
        const offset = this.globalTerrainX - this.spawnX;   // ground's world x - this node's x
        Global_Script.bridgeZones.forEach((z, i) => {
            if (this.bridgedZones.has(i)) return;
            if (Global_Script.isGameFinished && z.start > Global_Script.endFlatStartX) {
                this.bridgedZones.add(i);
                return;
            }
            if (this.globalTerrainX < z.end + BRIDGE_LEDGE) return;
            this.bridgedZones.add(i);
            // Level with the ledges (their height, worked out with the ground; the walls start dropping just
            // before the bridge's ends, so the ground right at its ends is lower)
            if (z.height === undefined) worldHeight(z.start - BRIDGE_LEDGE);
            const y = z.height;
            RopeBridge.build(this.bridgePrefab, this.bridgeLayer, this.bridgeFrontLayer, z.start - offset, z.end - offset, y,
                b => this.bridges.push(b)).forEach(step => this.soon(step));
            // The stream along the bottom of the gorge
            if (this.waterBackLayer) {
                this.soon(() => this.pools.push(new WaterPool(this.waterBackLayer, this.waterFrontLayer, z.start, z.end, chasmWaterLevel(z), offset)));
            }
        });
    }

    /** Beach: where the trenches' ramps end (world x of each lip). The first a little after the start, then one every
     *  10 500-13 500 px (room for the widest trench and plenty of hills between). Their widths come later (sizeTrench). */
    private static planTrenches(): { start: number }[] {
        const zones: { start: number }[] = [];
        let x = 5200 + Math.random() * 1500;
        while (x < 90000) {
            zones.push({ start: x });
            x += TerrainManager.TRENCH_MAX_SPAN + 7000 + Math.random() * 3000;
        }
        return zones;
    }

    /** Beach trench sizing: how far a car flies off the ramp holding gas, per (m/s)² of speed at the lip (px)... */
    private static readonly TRENCH_REACH = 2.05;
    /** ...the share of that the water spans, level 1 to 10 (over 1 needs more speed, or Jump at the lip)... */
    private static readonly TRENCH_NEED = [0.55, 0.95];
    /** ...Volcano's lava trenches are wider: full speed from the start, and Jump at the lip later on. */
    private static readonly LAVA_NEED = [0.72, 1.08];
    /** ...and the widest a trench gets (lip to far ledge, px), so fast cars don't get lakes. */
    private static readonly TRENCH_MAX_SPAN = 2800;
    /** Before the first trench: the car's speed at the lip as a share of its top speed (about what holding gas gives). */
    private static readonly LIP_SPEED_GUESS = 0.75;
    /** Speed at the lips (m/s): the guess, then what the car really did at the last one. */
    private lipSpeed = 0;

    /**
     * Beach: a trench's width, set just before its ground is made: wide enough that the car, at the speed it took
     * the last ramp, would land a share of the way across the water (more in later levels). So every car, slow or
     * fast, gets a fair jump: early on, holding gas clears it; later it takes all the speed you can get, or Jump
     * at the lip.
     */
    private sizeTrench(z: { start: number; end?: number }) {
        const lv = (Math.max(1, Math.min(10, Global_Script.level)) - 1) / 9;
        const range = this.lava ? TerrainManager.LAVA_NEED : TerrainManager.TRENCH_NEED;
        const need = range[0] + (range[1] - range[0]) * lv;
        const water = need * TerrainManager.TRENCH_REACH * this.lipSpeed * this.lipSpeed;
        z.end = z.start + Math.min(TerrainManager.TRENCH_MAX_SPAN, trenchSpanFor(water));
    }

    /**
     * Beach: fills each trench with water as soon as the ground reaches its run-up, well before the car gets
     * there (a wide trench's far side is made later, as the car comes, but its water must already be showing from
     * the ramp). Once the level is over, water over ground not made yet goes (that ground flattens for the finish).
     */
    private fillDueTrenches() {
        if (!this.waterBackLayer) return;
        const offset = this.globalTerrainX - this.spawnX;   // ground's world x - this node's x
        Global_Script.trenchZones.forEach((z, i) => {
            if (this.filledTrenches.has(i) || this.globalTerrainX < z.start - 1500) return;
            this.filledTrenches.add(i);
            if (Global_Script.isGameFinished && z.start > Global_Script.endFlatStartX) return;
            // (Works out the trench's width and height now, if the ground hasn't yet)
            worldHeight(z.start + 1);
            if (z.end === undefined || z.height === undefined) return;
            this.pools.push(new WaterPool(this.waterBackLayer, this.waterFrontLayer, z.start, z.end, z.height - TRENCH_WATER, offset, this.lava));
            // The wooden ramp on the ledge, its high end at the lip; solid like the ground
            const grass = this.grassChunks[this.grassChunks.length - 1]?.getComponentInChildren(PolygonCollider2D);
            this.ramps.push(new WoodRamp(this.rampLayer, z.start - offset, z.height, TRENCH_RAMP, TRENCH_RAMP_H,
                grass ? grass.group : 1, grass ? grass.friction : 1));
        });
        if (Global_Script.isGameFinished) {
            for (let i = this.ramps.length - 1; i >= 0; i--) {
                if (this.ramps[i].rightX + offset > Global_Script.endFlatStartX) { this.ramps[i].destroy(); this.ramps.splice(i, 1); }
            }
            for (let i = this.pools.length - 1; i >= 0; i--) {
                if (this.pools[i].right > Global_Script.endFlatStartX) { this.pools[i].destroy(); this.pools.splice(i, 1); }
            }
        }
    }

    private readonly waterTmp = new Vec3();
    private readonly waterTmp2 = new Vec3();
    private readonly waterImpulse = new Vec2();
    private readonly waterPoint = new Vec2();
    /**
     * Beach: the water. Each frame: ripples move on; if the car is in the water it floats like a real thing would
     * (the water holds up each part by how much of it is under, at the middle of that part, so it bobs and tips
     * level), it slows right down, and the turning tyres paddle it along slowly until it reaches the far slope
     * and drives out. Falling in throws up a splash and ripples; bubbles come up while it is under.
     * Also cheers a trench crossed without touching the water.
     */
    private updateWater(dt: number) {
        this.inWater = false;
        this.lavaFx?.update(dt);
        if (!this.pools.length) return;
        const offset = this.globalTerrainX - this.spawnX;
        const carLocal = this.node.inverseTransformPoint(this.waterTmp, this.car.worldPosition);
        const carX = carLocal.x + offset, carY = carLocal.y;
        for (const p of this.pools) if (carX > p.left - 2500 && carX < p.right + 2500) p.update(dt);
        this.judgeTrenches(carX);

        const pool = this.pools.find(p => carX > p.left - 250 && carX < p.right + 250);
        if (!pool) { this.lastSubmerged = 0; return; }

        // How much of the body is under: its outline points below the surface, and their middle
        const m = this.car.worldMatrix;
        let under = 0, cx = 0, cy = 0;
        for (const pt of this.bodySamplePoints) {
            const w = Vec3.transformMat4(this.waterTmp2, this.waterTmp2.set(pt.x, pt.y, 0), m);
            const l = this.node.inverseTransformPoint(this.waterTmp, w);
            const wx = l.x + offset;
            if (pool.covers(wx) && l.y < pool.surfaceAt(wx)) { under++; cx += w.x; cy += w.y; }
        }
        const bodyFrac = this.bodySamplePoints.length ? under / this.bodySamplePoints.length : 0;
        const wheelFracs = [this.wheel1RB, this.wheel2RB].map(rb => {
            const l = this.node.inverseTransformPoint(this.waterTmp, rb.node.worldPosition);
            const wx = l.x + offset;
            if (!pool.covers(wx)) return 0;
            return this.clamp01((pool.surfaceAt(wx) - l.y) / (2 * this.wheelRadiusPx) + 0.5);
        });
        const submerged = bodyFrac + (wheelFracs[0] + wheelFracs[1]) * 0.25;
        this.inWater = bodyFrac > 0.05 || wheelFracs[0] > 0.3 || wheelFracs[1] > 0.3;

        if (submerged > 0) {
            const g = Math.abs(PhysicsSystem2D.instance.gravity.y) / PTM_RATIO;
            // Lava: too thick and heavy to float in; the car sinks in it slowly and crawls
            const lava = this.lava;
            const buoyancy = lava ? LAVA_BUOYANCY : WATER_BUOYANCY;
            // Held up
            if (under > 0) {
                const J = this.carBody.getMass() * g * this.carBody.gravityScale * buoyancy * bodyFrac * dt;
                this.waterImpulse.set(0, J);
                this.waterPoint.set(cx / under, cy / under);
                this.carBody.applyLinearImpulse(this.waterImpulse, this.waterPoint, true);
            }
            [this.wheel1RB, this.wheel2RB].forEach((rb, i) => {
                if (wheelFracs[i] <= 0) return;
                this.waterImpulse.set(0, rb.getMass() * g * rb.gravityScale * buoyancy * wheelFracs[i] * dt);
                rb.applyLinearImpulseToCenter(this.waterImpulse, true);
            });
            // Slowed: moving and turning
            const drag = (f: number) => Math.exp(-(lava ? LAVA_DRAG : WATER_DRAG) * f * dt);
            [[this.carBody, bodyFrac], [this.wheel1RB, wheelFracs[0]], [this.wheel2RB, wheelFracs[1]]].forEach(([rb, f]: [RigidBody2D, number]) => {
                if (f <= 0) return;
                const v = rb.linearVelocity, k = drag(f);
                rb.linearVelocity = new Vec2(v.x * k, v.y * k);
            });
            this.carBody.angularVelocity *= Math.exp(-(lava ? LAVA_TURN_DRAG : WATER_TURN_DRAG) * bodyFrac * dt);

            if (this.inWater) {
                // Settling level on the water
                const tilt = this.wrapDeg(this.car.angle);
                const target = Math.max(-2, Math.min(2, -tilt * DEG_TO_RAD * 2.5));
                this.carBody.angularVelocity += (target - this.carBody.angularVelocity) * Math.min(1, 5 * dt) * Math.min(1, bodyFrac * 3 + 0.3);
                // Paddling: the tyres push it along (the drive code can't, with no ground under them). The push goes
                // through the tyres, low down where the water drags too, so it doesn't tip the car on its nose.
                const input = Global_Script.driveInput;
                const vx = this.carBody.linearVelocity.x;
                const paddleMax = lava ? LAVA_CRAWL_MAX : WATER_PADDLE_MAX;
                if (input !== 0 && vx * input < paddleMax && !this.gameEnded) {
                    const mass = this.carBody.getMass() + this.wheel1RB.getMass() + this.wheel2RB.getMass();
                    this.waterImpulse.set(mass * (lava ? LAVA_CRAWL : WATER_PADDLE) * input * dt / 2, 0);
                    this.wheel1RB.applyLinearImpulseToCenter(this.waterImpulse, true);
                    this.wheel2RB.applyLinearImpulseToCenter(this.waterImpulse, true);
                }
                // Lava: however it's going (driving along the trench floor, too), no faster than a crawl
                if (lava) {
                    const keep = Math.exp(-LAVA_GRAB * dt);
                    for (const rb of [this.carBody, this.wheel1RB, this.wheel2RB]) {
                        const v = rb.linearVelocity, over = Math.abs(v.x) - LAVA_CRAWL_MAX;
                        if (over > 0) rb.linearVelocity = new Vec2(Math.sign(v.x) * (LAVA_CRAWL_MAX + over * keep), v.y);
                    }
                }
            }

            // Falling in: splash and a dip in the surface; moving about in it stirs the surface
            const vyPx = this.carBody.linearVelocity.y * PTM_RATIO;
            if (this.lastSubmerged === 0) {
                const speed = Math.abs(this.carBody.linearVelocity.y) + Math.abs(this.carBody.linearVelocity.x) * 0.3;
                const at = this.cachedUITransform.convertToNodeSpaceAR(this.car.worldPosition);
                const surfaceY = pool.surfaceAt(carX) - carY;
                if (lava) {
                    // Into the lava: a burst of embers and smoke, and it hurts like hitting an obstacle (some fruit lost)
                    pool.push(carX, -Math.min(300, 30 + speed * 12), 80);
                    this.lavaFx?.burst(carX - offset, pool.surfaceAt(carX), this.carDir());
                    this.obstacleKnock("fx_lava_in");
                } else {
                    HitEffects.waterSplash(this.node.parent, new Vec3(at.x, at.y + surfaceY, 0), Math.min(150, 70 + speed * 5), this.carBody.linearVelocity.x * PTM_RATIO);
                    pool.push(carX, -Math.min(600, 40 + speed * 26), 80);
                    this.shakeCamera(4 + Math.min(6, speed * 0.3), 0.3);
                    Audio_Script.instance?.oneShot("fx_splash", Math.min(1, 0.45 + speed * 0.04));
                }
            } else {
                pool.push(carX, vyPx * 0.6 * dt, 70);
            }
            // Lava: a plume of smoke (and embers) rising off the hot car, thicker the deeper it is in
            if (lava && this.lavaFx && bodyFrac > 0.1) {
                this.lavaFx.plume(dt, carX - offset, (x: number) => pool.surfaceAt(x + offset), Math.min(1, 0.4 + bodyFrac));
            }
            // Water: bubbles while mostly under
            this.bubbleIn -= dt;
            if (!lava && bodyFrac > 0.45 && this.bubbleIn <= 0) {
                this.bubbleIn = 0.18 + Math.random() * 0.2;
                const at = this.cachedUITransform.convertToNodeSpaceAR(this.car.worldPosition);
                HitEffects.bubbles(this.node.parent, new Vec3(at.x, at.y, 0), 2 + Math.floor(Math.random() * 3));
            }
        }
        this.lastSubmerged = submerged;
    }

    /**
     * Jungle: where the mud patches go (world x): the first a little after the start, then one every 2 500-5 000 px
     * (closer in later levels), each at the bottom of the next hollow, where the ground gets a level bed let in for
     * it (see TerrainNoise.hillX), so they keep coming however hilly the ground gets. Their sizes are mixed, drawn
     * from a shuffled bag so the same size rarely comes twice running: small splats you hop over easily, medium
     * pools, and big bogs (longer in later levels) that are hard to clear and leave the car crawling through.
     * (Planned on the plain hills: Global_Script.mudZones is empty meanwhile.)
     */
    private static planMud(): { start: number; end: number }[] {
        const lv = (Math.max(1, Math.min(10, Global_Script.level)) - 1) / 9;
        const SIZES: { [k: string]: [number, number] } = {
            S: [140, 260],
            M: [380, 620],
            L: [950, 1500 + 300 * lv],
        };
        const zones: { start: number; end: number }[] = [];
        let bag: string[] = [], last = "";
        const next = () => {
            if (!bag.length) {
                bag = ["S", "S", "M", "M", "L"];
                for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
            }
            // (Not the same size as the last one, if the bag has another)
            const i = Math.max(0, bag.findIndex(k => k !== last));
            return bag.splice(i, 1)[0];
        };
        // u: along the plain hills; shift: how far the beds so far have moved them on
        let u = 3800 + Math.random() * 1200, shift = 0;
        while (u + shift < 90000) {
            const want = next();
            const [lo, hi] = SIZES[want];
            const len = Math.round(lo + Math.random() * (hi - lo));
            const at = TerrainManager.findHollow(u);
            zones.push({ start: at + shift, end: at + shift + len });
            shift += len;
            last = want;
            u = at + 2400 + Math.random() * 2600 - 900 * lv;
        }
        return zones;
    }

    /** Jungle: the bottom of the first hollow in the plain hills at or after u (or, on a long steady slope with
     *  none, its gentlest spot), so a level bed let in there meets the ground without a kink. */
    private static findHollow(u: number): number {
        const STEP = 20, SEARCH = 6000;
        let best = u, bestSlope = Infinity;
        for (let x = u; x < u + SEARCH; x += STEP) {
            const h = worldHeight(x), a = worldHeight(x - STEP), b = worldHeight(x + STEP);
            if (h <= a && h <= b) {
                // Its lowest point, to the px
                let low = x, lowH = h;
                for (let v = x - STEP; v <= x + STEP; v++) { const hv = worldHeight(v); if (hv < lowH) { lowH = hv; low = v; } }
                return low;
            }
            const slope = Math.abs(b - a);
            if (slope < bestSlope) { bestSlope = slope; best = x; }
        }
        return best;
    }

    /** Undersea: where the bubble vents go (world x), every few thousand px, closer at higher levels, each at the
     *  gentlest spot near where it falls (so its rocky mouth sits well on the ground). */
    private static planVents(): number[] {
        const lv = (Math.max(1, Math.min(10, Global_Script.level)) - 1) / 9;
        const xs: number[] = [];
        let u = 3200 + Math.random() * 1500;
        while (u < 90000) {
            let best = u, bestSlope = Infinity;
            for (let x = u - 300; x <= u + 300; x += 20) {
                const slope = Math.abs(worldHeight(x + 70) - worldHeight(x - 70));
                if (slope < bestSlope) { bestSlope = slope; best = x; }
            }
            xs.push(best);
            u = best + 2600 + Math.random() * 2400 - 900 * lv;
        }
        return xs;
    }

    /** Whether world x is by a bubble vent (no boxes there). */
    private nearVent(worldX: number): boolean {
        return this.ventXs.some(x => Math.abs(worldX - x) < BubbleVent.HALF_WIDTH + 260);
    }

    /** Undersea: puts in each bubble vent once the ground under it has been made (none past the finish). */
    private drawDueVents() {
        if (!this.ventLayer) return;
        const offset = this.globalTerrainX - this.spawnX;   // ground's world x - this node's x
        this.ventXs.forEach((x, i) => {
            if (this.drawnVents.has(i) || this.globalTerrainX < x + 200) return;
            this.drawnVents.add(i);
            if (Global_Script.isGameFinished && x > Global_Script.endFlatStartX) return;
            this.vents.push(new BubbleVent(this.ventLayer, this.ventFrontLayer, x, offset));
        });
    }

    /**
     * Undersea: the water holds the car back. Sideways speed drains away while it is in the air or not driving
     * (driving, the lower top speed is the limit), and in the air falls sink slowly and rises slow down sooner.
     * The same for the body and both wheels, so it doesn't turn the car.
     */
    private applySea(dt: number) {
        const air = this.airborneTime > 0.08;
        const driving = !air && Global_Script.driveInput !== 0;
        const fx = driving ? 1 : Math.exp(-SEA_DRAG * dt);
        for (const rb of [this.carBody, this.wheel1RB, this.wheel2RB]) {
            const v = rb.linearVelocity;
            const vy = air ? v.y * Math.exp(-(v.y < 0 ? SEA_SINK_DRAG : SEA_RISE_DRAG) * dt) : v.y;
            rb.linearVelocity = this.seaVel.set(v.x * fx, vy);
        }
    }

    /** Undersea: a bubble vent's stream lifts the car while it is in it (see BubbleVent.lift), up to its top. */
    private applyVents(dt: number) {
        if (!this.vents.length) return;
        const offset = this.globalTerrainX - this.spawnX;
        const p = this.node.inverseTransformPoint(this.ventTmp, this.car.worldPosition);
        const cx = offset + p.x, cy = p.y;
        let lift = 0, riding: BubbleVent = null;
        for (const v of this.vents) {
            if (Math.abs(v.x - cx) > 1800) continue;
            const l = v.lift(cx, cy);
            if (l > lift) { lift = l; riding = v; }
        }
        for (const v of this.vents) if (Math.abs(v.x - cx) < 1800) v.update(dt, v === riding ? lift : 0);
        if (lift > 0) {
            const dv = VENT_LIFT * lift * dt;
            for (const rb of [this.carBody, this.wheel1RB, this.wheel2RB]) {
                const v = rb.linearVelocity;
                if (v.y < VENT_MAX_RISE) rb.linearVelocity = this.seaVel.set(v.x, Math.min(VENT_MAX_RISE, v.y + dv));
            }
        }
        // A whoosh as the car comes into a stream (the stream's lift starts small at its edge)
        if (lift > 0.05 && !this.inVent) Audio_Script.instance?.oneShot("fx_vent_in", 0.8, 400);
        this.ventLift = lift;
        this.inVent = lift > 0.05;
    }

    /** Whether world x is in or right by a mud patch (no boxes there). */
    private nearMud(worldX: number, margin = 200): boolean {
        return this.mudZones.some(z => worldX > z.start - margin && worldX < z.end + margin);
    }

    /** Jungle: draws each mud patch once the ground under it has been made (none past the finish). */
    private drawDueMud() {
        if (!this.mudLayer) return;
        const offset = this.globalTerrainX - this.spawnX;   // ground's world x - this node's x
        this.mudZones.forEach((z, i) => {
            if (this.drawnMud.has(i) || this.globalTerrainX < z.end + 60) return;
            this.drawnMud.add(i);
            if (Global_Script.isGameFinished && z.start > Global_Script.endFlatStartX) return;
            this.mudPatches.push(new MudPatch(this.mudLayer, this.mudFrontLayer, z.start, z.end, offset));
        });
    }

    /**
     * Jungle: while a tyre on the ground is in a mud patch, the mud grabs the car: any speed over MUD_SPEED of its
     * top speed (MUD_SPEED_DEEP in a deep bog) drains away fast (twice as fast with both tyres in), while the tyres spin and throw mud. Hitting it
     * throws up a splat. Jumping a patch without touching it gets a cheer.
     */
    private updateMud(dt: number) {
        if (!this.mudPatches.length) { this.inMud = false; return; }
        const offset = this.globalTerrainX - this.spawnX;
        const carX = offset + this.node.inverseTransformPoint(this.mudTmp, this.car.worldPosition).x;
        const v = this.carBody.linearVelocity;
        const dir = Math.abs(v.x) > 0.5 ? Math.sign(v.x) : 0;

        // Which tyres are down in the mud (they press ruts into it)
        let wheels = 0, deep = false;
        let hitAt: Node = null;
        const inPatch = new Map<MudPatch, { x: number; r: number; dir: number }[]>();
        for (const [rb, grounded] of [[this.wheel1RB, this.wheel1Grounded], [this.wheel2RB, this.wheel2Grounded]] as [RigidBody2D, boolean][]) {
            if (!grounded) continue;
            const x = offset + this.node.inverseTransformPoint(this.mudTmp, rb.node.worldPosition).x;
            const p = this.mudPatches.find(m => m.covers(x));
            if (!p) continue;
            wheels++; hitAt = rb.node; deep = deep || p.deep;
            if (!inPatch.has(p)) inPatch.set(p, []);
            inPatch.get(p).push({ x, r: this.wheelRadiusPx, dir });
        }
        for (const p of this.mudPatches) if (carX > p.start - 2500 && carX < p.end + 2500) p.update(dt, inPatch.get(p));
        this.judgeMud(carX, wheels > 0);
        const was = this.inMud;
        this.inMud = wheels > 0;
        if (!this.inMud) return;

        if (!was && hitAt && this.dirt) {
            // Splat
            const at = this.cachedUITransform.convertToNodeSpaceAR(hitAt.worldPosition);
            const speed = Math.abs(v.x);
            this.dirt.splat(at.x, at.y - this.wheelRadiusPx * 0.8, v.x * PTM_RATIO, v.y * PTM_RATIO, Math.round(8 + Math.min(26, speed)));
            Audio_Script.instance?.oneShot("fx_mud", Math.min(1, 0.5 + speed * 0.03));
        }

        // The grab: speed over the mud's limit drains away
        const limit = this.tuning.topSpeed * (deep ? MUD_SPEED_DEEP : MUD_SPEED);
        const keep = Math.exp(-MUD_GRAB * (wheels / 2) * dt);
        for (const rb of [this.carBody, this.wheel1RB, this.wheel2RB]) {
            const rv = rb.linearVelocity, sp = Math.abs(rv.x);
            if (sp <= limit) continue;
            rb.linearVelocity = this.mudVel.set(Math.sign(rv.x) * (limit + (sp - limit) * keep), rv.y);
        }

        // Sticky: it always takes some speed away, a lot when coasting (the car soon sticks fast, tyres stopped),
        // only a little while driving on through it
        const input = Global_Script.driveInput;
        const driving = input !== 0 && input * this.carBody.linearVelocity.x >= 0;
        const stick = (driving ? MUD_STICK_DRIVING : MUD_STICK) * (wheels / 2) * dt;
        for (const rb of [this.carBody, this.wheel1RB, this.wheel2RB]) {
            const rv = rb.linearVelocity, sp = Math.abs(rv.x);
            rb.linearVelocity = this.mudVel.set(Math.sign(rv.x) * Math.max(0, sp - stick), rv.y);
        }
        if (!driving) {
            const k = Math.exp(-MUD_WHEEL_STOP * (wheels / 2) * dt);
            this.wheel1RB.angularVelocity *= k;
            this.wheel2RB.angularVelocity *= k;
        }
    }

    private static readonly MUD_PRAISE = ["Mud Dodged!", "Clean Jump!", "Over the Mud!", "Spotless!", "Nice Hop!"];
    /** Jungle: a mud patch crossed without a tyre touching it gets a cheer, once the car is down past it. */
    private judgeMud(carX: number, touching: boolean) {
        for (const p of this.mudPatches) {
            let c = this.mudCrossing.get(p);
            if (!c) {
                if (carX < p.start - 40 || carX > p.end) continue;
                c = { touched: false, done: false };
                this.mudCrossing.set(p, c);
            }
            if (c.done) continue;
            if (touching && carX > p.start - 120 && carX < p.end + 120) c.touched = true;
            if (carX > p.end + 80 && (this.wheel1Grounded || this.wheel2Grounded)) {
                c.done = true;
                if (!c.touched && !this.gameEnded && this.stunts) {
                    this.stunts.showPraise(TerrainManager.MUD_PRAISE[randomRangeInt(0, TerrainManager.MUD_PRAISE.length)]);
                    Audio_Script.instance.play("effect_clap");
                }
            }
        }
    }

    private static readonly PRAISE = ["Awesome Jump!", "Great Leap!", "Splash-Free!", "Super Jump!", "What a Jump!"];
    private static readonly LAVA_PRAISE = ["Awesome Jump!", "Great Leap!", "Fireproof!", "Super Jump!", "What a Jump!"];
    /** Beach: a trench crossed without getting wet gets a cheer, once the car is down on the far side. */
    private judgeTrenches(carX: number) {
        Global_Script.trenchZones.forEach((z, i) => {
            let c = this.trenchCrossing.get(i);
            if (c?.done || carX < z.start - 40 || z.end === undefined) return;
            if (!c) {
                c = { wet: false, done: false };
                this.trenchCrossing.set(i, c);
                // How fast it took the ramp: the next trench is sized for that (if it was really going for it)
                const v = this.carBody.linearVelocity.x;
                if (v > this.tuning.topSpeed * 0.5) this.lipSpeed = (this.lipSpeed + v) / 2;
            }
            if (this.inWater || this.lastSubmerged > 0) c.wet = true;
            if (carX > z.end + 40 && (this.wheel1Grounded || this.wheel2Grounded)) {
                c.done = true;
                if (!c.wet && !this.gameEnded && this.stunts) {
                    const praise = this.lava ? TerrainManager.LAVA_PRAISE : TerrainManager.PRAISE;
                    this.stunts.showPraise(praise[randomRangeInt(0, praise.length)]);
                    Audio_Script.instance.play("effect_clap");
                    HitEffects.starCollect(this.node.parent, this.cachedUITransform.convertToNodeSpaceAR(this.car.worldPosition), 120);
                }
            }
        });
    }

    /** A layer in the same space as the ground, drawn just behind the car (bridges). */
    private makeGroundLayer(name: string): Node {
        const layer = new Node(name);
        layer.layer = this.node.layer;
        layer.addComponent(UITransform);
        this.node.parent.addChild(layer);
        layer.setSiblingIndex(this.carNode.getSiblingIndex());
        layer.setPosition(this.node.position);
        layer.setScale(this.node.scale);
        return layer;
    }

    /**
     * What the tyres are doing on the ground, for their sounds (0-1 each). Measured from the wheels themselves, how
     * fast each one's tread moves against the ground, not from the pedals: nothing in the air or in deep water.
     *  - roll: rolling along, louder with speed
     *  - skid: sliding. Wheels locked by the brakes drag at the car's speed and fade out as it stops; wheels coming
     *    down spinning too fast chirp until they match the ground. (Pulling away they grip: no screech. A lightly
     *    loaded wheel always slips a bit at speed, so a small spin is ignored.)
     */
    private tyreSounds(): { roll: number, skid: number } {
        let roll = 0, drag = 0, spin = 0;
        if (!this.inWater) {
            const a = this.groundAngleDeg * DEG_TO_RAD;
            const tx = Math.cos(a), ty = Math.sin(a);
            for (const [rb, grounded] of [[this.wheel1RB, this.wheel1Grounded], [this.wheel2RB, this.wheel2Grounded]] as [RigidBody2D, boolean][]) {
                if (!grounded) continue;
                const v = rb.linearVelocity;
                const along = v.x * tx + v.y * ty;
                const tread = -rb.angularVelocity * this.wheelRadiusM;
                const slip = Math.abs(along - tread);
                if (Math.abs(tread) < Math.abs(along)) drag += slip / 2;
                else spin += slip / 2;
                roll += Math.min(Math.abs(along), Math.abs(tread)) / 2;
            }
        }
        // (Slow motion quietens them: the world's sounds slow down with it)
        const slow = Math.min(1, WorldTime.scale);
        return {
            roll: Math.sqrt(this.clamp01((roll - 1) / Math.max(1, this.tuning.topSpeed))) * slow,
            skid: Math.max(Math.sqrt(this.clamp01((drag - 2) / 20)), 0.7 * this.clamp01((spin - 6) / 12)) * slow,
        };
    }

    /**
     * The level's sounds, every frame: the running loops (LevelSound), and the one-shots that come from how the
     * car moves: a thump on landing (a wooden knock on a bridge or ramp, a crunch on snow; harder, louder), the
     * planks knocking and the ropes creaking as it rolls over a bridge, snow crunching under the tyres, mud
     * squelching.
     */
    private updateSounds(dt: number) {
        const audio = Audio_Script.instance;
        const v = this.carBody.linearVelocity;
        const speed = v.length();
        const speedK = Math.min(1, speed / Math.max(1, this.tuning.topSpeed));
        // (While the tutorial holds the world still, the engine idles)
        const frozen = WorldTime.frozen;
        const pulling = !this.gameEnded && !frozen && !!this.rearWheel?.enableMotor;
        const tyres = this.tyreSounds();
        this.levelSound?.update(this.realDt, {
            running: !this.gameEnded,
            // (Along the ground: falling doesn't turn the wheels)
            speed: frozen ? 0 : Math.abs(v.x * Math.cos(this.groundAngleDeg * DEG_TO_RAD) + v.y * Math.sin(this.groundAngleDeg * DEG_TO_RAD)),
            topSpeed: this.tuning.topSpeed,
            // (The motors run only while the pedal drives the car: not braking, not held at the start line)
            pulling, braking: !pulling && !frozen && Global_Script.driveInput !== 0,
            // (Not for a little bump: the revs would jump about on rough ground)
            airborne: !frozen && this.airborneTime > 0.15 && !this.inWater,
            roll: tyres.roll, skid: tyres.skid, loose: this.inMud || LOOSE_GROUND.has(Global_Script.ThemeName),
            water: this.inWater && !this.lava ? 1 : 0,
            lava: this.inWater && this.lava ? 1 : 0,
            vent: this.ventLift,
            wind: this.wind?.gustLevel ?? 0,
        });
        if (!audio || this.gameEnded || frozen) return;

        const x = this.node.inverseTransformPoint(this.groundTmpA, this.car.worldPosition).x;
        const onBridge = !!this.bridgeAt(x);
        const grounded = this.wheel1Grounded || this.wheel2Grounded;
        // Landing: after a real flight (not a bump), as loud as it came down hard
        if (this.airborneTime > 0) {
            this.fallSpeed = Math.max(this.fallSpeed, -v.y);
            this.wasFlying = this.airborneTime;
        } else {
            if (this.wasFlying > 0.25 && !this.inWater && this.fallSpeed > 3) {
                const hard = Math.min(1, (this.fallSpeed - 3) / 14);
                const space = Global_Script.ThemeName === "Space" ? 0.7 : 1;
                const wood = onBridge || !!this.rampAt(x);
                audio.oneShot(wood ? "fx_land_wood" : Global_Script.ThemeName === "Snow" ? "fx_land_snow" : "fx_land", (0.35 + 0.65 * hard) * space, 120);
                if (onBridge && hard > 0.3) audio.oneShot("fx_creak", 0.8, 300);
            }
            this.fallSpeed = 0;
            this.wasFlying = 0;
        }
        if (!grounded) return;
        const rolled = Math.abs(v.x) * PTM_RATIO * dt;
        // Over a rope bridge: a knock at each plank (about 52 px apart), and a creak now and then
        if (onBridge) {
            this.plankRoll += rolled;
            if (this.plankRoll > 52) { this.plankRoll = 0; audio.oneShot("fx_plank", 0.3 + 0.5 * speedK, 0); }
            this.creakAt -= dt;
            if (this.creakAt <= 0 && speed > 1) { this.creakAt = 1 + Math.random() * 1.5; audio.oneShot("fx_creak", 0.55); }
        } else if (Global_Script.ThemeName === "Snow") {
            // Snow crunching under the tyres
            this.snowRoll += rolled;
            if (this.snowRoll > 170) { this.snowRoll = 0; audio.oneShot("fx_snow", 0.2 + 0.35 * speedK, 0); }
        }
        if (this.inMud) {
            this.mudRoll += rolled;
            if (this.mudRoll > 230) { this.mudRoll = 0; audio.oneShot("fx_mud", 0.35, 0); }
        }
    }

    /** Whether the car is on a rope bridge, or within `margin` px of one's ends. */
    private nearBridge(margin: number): boolean {
        if (!this.bridges.length) return false;
        const x = this.node.inverseTransformPoint(this.groundTmpA, this.car.worldPosition).x;
        return this.bridges.some(b => b.isValid && x > b.leftX - margin && x < b.rightX + margin);
    }

    /** The bridge over x (this node's space), if any. */
    private bridgeAt(x: number): RopeBridge | null {
        for (const b of this.bridges) if (b.isValid && x >= b.leftX && x <= b.rightX) return b;
        return null;
    }

    /** Beach: the wooden ramp over x (this node's space), if any. */
    private rampAt(x: number): WoodRamp | null {
        for (const r of this.ramps) if (r.isValid && x >= r.leftX && x <= r.rightX) return r;
        return null;
    }

    onKilometerReached(km: number) {
        if (km < 3 || this.tutorialRunning) return;

        if ((km / 20) === 3 && !Global_Script.isGameFinished) {
            Global_Script.isGameFinished = true;
            Global_Script.endFlatStartX = finishFlatStart(this.globalTerrainX);
            this.levelFailed = true;

            this.node.parent.getChildByName("BoxNode").active = false;

            this.scheduleOnce(() => {
                const fullyFlatX = Global_Script.endFlatStartX + Global_Script.endFadeRange;
                this.spawnFinishFlag(fullyFlatX);
            }, 0.05);
        }

        const spawnXSnapshot = this.spawnX;
        const terrainXSnapshot = this.globalTerrainX;
        // (Nothing in or right by a chasm)
        const clear = (x: number) => !nearChasm(x) && !this.nearMud(x) && !this.nearVent(x);
        const spawnPoints = generateObjects(terrainXSnapshot, 512, Global_Script.level).filter(sp => clear(sp.x));
        // An item lost to a trench (or the like) comes later, halfway between two others (see below)
        const item = spawnPoints.find(sp => sp.type === 'coin');
        if (!item) this.owedItems++;
        const gapFrom = this.gapFromX;
        this.gapFromX = -Infinity;
        const offset = spawnXSnapshot - terrainXSnapshot;

        const config = this.getLevelConfig(Global_Script.level);

        // Snow: a planned snowman (on the first gentle spot of this stretch; none, then on the next stretch)
        const snowmanAt = this.snowmanKms.indexOf(km);
        if (snowmanAt >= 0) {
            const spot = spawnPoints.find(sp => sp.type === 'hurdle');
            if (spot) {
                this.snowmanKms.splice(snowmanAt, 1);
                this.placeSnowman(spot.x + offset, spot.y, km);
                for (const sp of spawnPoints) {
                    if (sp.type === 'coin' && Math.abs(sp.x - spot.x) > 150) this.soon(() => this.spawnCoin(sp.x + offset, sp.y));
                }
                return;
            }
            // No spot: this one and the planned ones after it move on a stretch (so they stay well apart)
            for (let i = 0; i < this.snowmanKms.length; i++) if (this.snowmanKms[i] >= km) this.snowmanKms[i]++;
        }

        const kmGapSinceLastHurdle = km - this.lastHurdleSpawnKm;
        const gapSatisfied = kmGapSinceLastHurdle >= config.minKmGapBetweenHurdles;
        const consecutiveAllowed = this.consecutiveHurdleCount < config.maxConsecutiveHurdleChunks;
        const shouldSpawnHurdle = Math.random() < config.hurdleChance && gapSatisfied && consecutiveAllowed;

        if (shouldSpawnHurdle) {
            const hurdlePoints = spawnPoints
                .filter(sp => sp.type === 'hurdle')
                .slice(0, config.maxHurdlesPerChunk);

            // Snow: at most one snowman in these (the rest are boxes), and only when it isn't close to another
            let snowmanOk = this.snowmanAllowedAt(km);
            for (const sp of hurdlePoints) {
                if (this.spawnHurdle(sp.x + offset, sp.y, snowmanOk, km)) snowmanOk = false;
            }

            this.lastHurdleSpawnKm = km;
            this.consecutiveHurdleCount++;
        } else {
            if (!gapSatisfied || !consecutiveAllowed) {
                this.consecutiveHurdleCount = 0;
            }

            if (item) {
                // Halfway from the last item to this one (about 500 px from each), with no obstacles between, and not
                // in two gaps in a row: right behind each other they came in a crowd after every bridge and trench
                const x = (gapFrom + item.x) / 2;
                const gap = item.x - gapFrom;
                if (this.owedItems > 0 && gap > 900 && gap < 1200 && clear(x)) {
                    this.owedItems--;
                    const y = worldHeight(x);
                    this.soon(() => this.spawnCoin(x + offset, y));
                } else {
                    this.gapFromX = item.x;
                }
                this.soon(() => this.spawnCoin(item.x + offset, item.y));
            }
        }
    }

    getLevelConfig(level: number): {
        hurdleChance: number, maxHurdlesPerChunk: number, minKmGapBetweenHurdles: number, maxConsecutiveHurdleChunks: number
    } {
        const configs = {
            1: { hurdleChance: 0.08, maxHurdlesPerChunk: 1, minKmGapBetweenHurdles: 4, maxConsecutiveHurdleChunks: 1 },
            2: { hurdleChance: 0.10, maxHurdlesPerChunk: 1, minKmGapBetweenHurdles: 4, maxConsecutiveHurdleChunks: 1 },
            3: { hurdleChance: 0.12, maxHurdlesPerChunk: 2, minKmGapBetweenHurdles: 3, maxConsecutiveHurdleChunks: 1 },
            4: { hurdleChance: 0.14, maxHurdlesPerChunk: 2, minKmGapBetweenHurdles: 3, maxConsecutiveHurdleChunks: 2 },
            5: { hurdleChance: 0.16, maxHurdlesPerChunk: 2, minKmGapBetweenHurdles: 3, maxConsecutiveHurdleChunks: 2 },
            6: { hurdleChance: 0.18, maxHurdlesPerChunk: 3, minKmGapBetweenHurdles: 2, maxConsecutiveHurdleChunks: 2 },
            7: { hurdleChance: 0.20, maxHurdlesPerChunk: 3, minKmGapBetweenHurdles: 2, maxConsecutiveHurdleChunks: 3 },
            8: { hurdleChance: 0.22, maxHurdlesPerChunk: 4, minKmGapBetweenHurdles: 2, maxConsecutiveHurdleChunks: 3 },
            9: { hurdleChance: 0.25, maxHurdlesPerChunk: 4, minKmGapBetweenHurdles: 1, maxConsecutiveHurdleChunks: 3 },
            10: { hurdleChance: 0.30, maxHurdlesPerChunk: 5, minKmGapBetweenHurdles: 1, maxConsecutiveHurdleChunks: 4 },
        };
        return configs[level] ?? configs[1];
    }

    onKeyDown(event: EventKeyboard) {
        const carX = this.car.worldPosition.x;
        const atStartLimit = carX <= this.startCarX;

        // Accelerate
        if (event.keyCode === KeyCode.ARROW_RIGHT && !this.isAccelerating) {
            this.isAccelerating = true;
            this.isReversing = false;
            Global_Script.driveInput = 1;
        }

        // Reverse
        if (event.keyCode === KeyCode.ARROW_LEFT && !this.isReversing) {
            if (atStartLimit) return;
            this.isReversing = true;
            this.isAccelerating = false;
            Global_Script.driveInput = -1;
        }

        // Jump (applied by handleJump when the wheels are on the ground)
        if (event.keyCode === KeyCode.ARROW_UP) {
            Global_Script.jumpRequested = true;
            Global_Script.onDriveButton?.('jump');
        }

        // Space is the brake pedal too (brakes, then reverses), same as the left arrow
        if (event.keyCode === KeyCode.SPACE && Global_Script.driveInput !== -1) {
            this.isReversing = true;
            this.isAccelerating = false;
            Global_Script.driveInput = -1;
        }
    }

    onKeyUp(event: EventKeyboard) {
        if (event.keyCode === KeyCode.ARROW_RIGHT || event.keyCode === KeyCode.ARROW_LEFT || event.keyCode === KeyCode.SPACE) {
            if (event.keyCode === KeyCode.ARROW_RIGHT) this.isAccelerating = false;
            if (event.keyCode === KeyCode.ARROW_LEFT || event.keyCode === KeyCode.SPACE) this.isReversing = false;

            Global_Script.driveInput = this.isAccelerating ? 1 : (this.isReversing ? -1 : 0);
        }
    }

    beginContact(selfCollider: Collider2D, otherCollider: Collider2D) {
        const selfName = selfCollider.node.name;
        const otherName = otherCollider.node.name;

        const resolve = (nameA: string, nameB: string): [Node | null, Node | null] => {
            let a: Node | null = null;
            let b: Node | null = null;
            if (selfName === nameA) a = selfCollider.node;
            else if (otherName === nameA) a = otherCollider.node;
            if (selfName === nameB) b = selfCollider.node;
            else if (otherName === nameB) b = otherCollider.node;
            return [a, b];
        };

        const [antenna, grassA] = resolve("Antenna", "Grass");
        if (antenna && grassA) {
            const hinge = antenna.getComponent(HingeJoint2D);
            const rb = antenna.getComponent(RigidBody2D);
            const collider = antenna.getComponent(Collider2D);
            if (hinge) hinge.enabled = false;
            rb.gravityScale = 1;
            collider.density = 1;
            collider.friction = 1.2;
        }

        const [headLight, grassH] = resolve("HeadLight", "Grass");
        if (headLight && grassH) {
            const hinge = headLight.getComponent(HingeJoint2D);
            const rb = headLight.getComponent(RigidBody2D);
            const collider = headLight.getComponent(Collider2D);
            if (hinge) hinge.enabled = false;
            rb.gravityScale = 1;
            collider.density = 1;
            collider.friction = 1.2;
        }

        const [flag, grassF] = resolve("Flag", "Grass");
        if (flag && grassF) {
            const hinge = flag.getComponent(HingeJoint2D);
            const rb = flag.getComponent(RigidBody2D);
            const collider = flag.getComponent(Collider2D);

            if (!rb || !collider) return;
            if ((flag as any)._detached) return;
            (flag as any)._detached = true;

            if (hinge) hinge.enabled = false;
            rb.gravityScale = 1;
            collider.density = 1;
            collider.friction = 1.2;

            const car = flag.parent;

            Vec3.subtract(this.dir3, flag.worldPosition, car.worldPosition);
            this.dir3.normalize();

            flag.setWorldPosition(
                flag.worldPosition.clone().add(this.dir3.clone().multiplyScalar(2))
            );

            this.flagMaterial.setProperty('speed', 0);

            flag.getComponent(RigidBody2D).getWorldCenter(this.contactCenter);
            this.contactDir2.set(this.dir3.x, this.dir3.y);
            this.contactImpulse.set(this.contactDir2.x * 2, this.contactDir2.y * 2);
            rb.applyLinearImpulse(this.contactImpulse, this.contactCenter, true);
        }

        const [body, obstacleA] = resolve("Body", "Obstacle");
        if (body && obstacleA) {
            this.handleObstacleCollision(obstacleA);
        }

        const [wheel1, obstacleB] = resolve("Wheel_1", "Obstacle");
        if (wheel1 && obstacleB) {
            this.handleObstacleCollision(obstacleB);
        }

        const [wheel2, obstacleC] = resolve("Wheel_2", "Obstacle");
        if (wheel2 && obstacleC) {
            this.handleObstacleCollision(obstacleC);
        }
    }

    gameOver() {
        console.log("Game Over");
        WorldTime.reset();
        this.gameEnded = true;
        // The camera follows the car while it brakes to a stop, then zooms in on it and the popup comes up
        // (see updateFinish)
        this.finishing = true;
        this.finishTime = 0;
        this.finishStillTime = 0;
        if (!this.levelFailed) {
            GoogleAdMob.getInstance().LevelCompleteLog();
            this.celebrateFinish();
            if (this.rivals.length) {
                for (const r of this.rivals) r.lost();
                this.stunts?.showPraise(`You beat ${this.rivals.map(r => r.name).join(" and ")}!`, 2.2);
            }
        }
    }

    /** Where the finish flag stands (the level root's x), once it's there. */
    private finishLineX: number | null = null;

    /** The rival cars racing the player to the flag (see RaceOpponent): every third level, none in the others. */
    private rivals: RaceOpponent[] = [];
    /** The race's countdown and the player's place in it (race levels only). */
    private raceHud: RaceHud | null = null;

    private makeOpponent(uiNode: Node | null) {
        const terrain = this.node;
        // The level's own x is the ground's (this node's) x less this (see placeGround)
        const shift = () => this.spawnX - this.globalTerrainX;
        this.rivals = RaceOpponent.createRivals({
            root: this.node.parent,
            playerCar: this.carNode,
            playerBody: this.car,
            ui: uiNode,
            camera: this.cachedCam,
            uiCamera: this.uiCam,
            topSpeed: this.tuning.topSpeed,
            jumpSpeed: this.tuning.jumpSpeed,
            airGravityScale: this.tuning.airGravityScale,
            groundAt: (x: number) => {
                const t = terrain.position, s = terrain.scale;
                const h = this.groundHeightAt((x - t.x) / s.x);
                return h === null ? null : t.y + h * s.y;
            },
            worldX: (x: number) => (x - terrain.position.x) / terrain.scale.x - shift(),
            rootX: (wx: number) => terrain.position.x + (wx + shift()) * terrain.scale.x,
            plannedGround: (wx: number) => terrain.position.y + worldHeight(wx) * terrain.scale.y,
            deckAt: (x: number) => this.bridgeAt((x - terrain.position.x) / terrain.scale.x) !== null,
            ended: () => this.gameEnded,
            onWon: (rival: RaceOpponent) => this.rivalWon(rival),
        });
        if (this.rivals.length && uiNode) this.raceHud = new RaceHud(uiNode, this.rivals, this.uiCam, () => this.gameEnded,
            this.finishFlag?.data?.getComponent(Sprite)?.spriteFrame ?? null);
        if (this.tutorialRunning) for (const r of this.rivals) r.hold();
        else this.raceHud?.startCountdown();
    }

    /** A rival reached the flag first: the level is lost (the same ending as running out of road). */
    private rivalWon(winner: RaceOpponent) {
        if (this.gameEnded) return;
        this.levelFailed = true;
        for (const r of this.rivals) if (r !== winner) r.lost();
        this.stunts?.showPraise(`${winner.name} won the race!`, 2.2);
        this.finishHere();
    }

    /**
     * The car reaches the end (the finish flag, or where a failed level stops): the wheels lock like brakes and
     * it stops going forward, but it keeps falling and turning, so it comes to rest the right way up (see
     * rightCarAtFinish) instead of frozen at whatever angle it had.
     */
    finishHere() {
        this.gameEnded = true;
        this.carBody.fixedRotation = false;
        this.carBody.linearVelocity = new Vec2(0, Math.min(0, this.carBody.linearVelocity.y));
        this.wheel1RB.fixedRotation = true;
        this.wheel2RB.fixedRotation = true;
        this.finishOffWheels = 0;
        this.finishHopWait = 0;
        this.finishPlaced = false;
        this.gameOver();
    }

    /**
     * While the car comes to rest at the end: in the air it turns to match the slope below, so it lands on its
     * wheels; on its roof or side it hops and rolls over, like the recovery during a level.
     */
    private rightCarAtFinish(dt: number) {
        const pitch = this.getBodyAngleDeg();
        if (this.isOnWheels(pitch)) {
            this.finishOffWheels = 0;
            return;
        }
        this.finishHopWait -= dt;
        const tilt = this.wrapDeg(pitch - this.getGroundAngleDeg());
        const touching = this.wheel1Grounded || this.wheel2Grounded || this.bodyTouching;
        if (touching) {
            this.finishOffWheels += dt;
            if (this.finishOffWheels > 0.25 && this.finishHopWait <= 0) {
                const mass = this.carBody.getMass() + this.wheel1RB.getMass() + this.wheel2RB.getMass();
                this.driveImpulse.set(0, mass * this.tuning.recoverHopSpeed * 1.15);
                this.carBody.applyLinearImpulseToCenter(this.driveImpulse, true);
                this.finishHopWait = 1.0;
            }
        } else {
            this.finishOffWheels = 0;
        }
        // Turn the short way round towards the ground's slope
        const target = Math.max(-6, Math.min(6, -tilt * DEG_TO_RAD * 4));
        const av = this.carBody.angularVelocity;
        this.carBody.angularVelocity = av + (target - av) * Math.min(1, 8 * dt);
    }

    /** Level complete: flash, confetti cannons and fireworks the moment the car crosses the line. */
    private celebrateFinish() {
        const ui = this.node.parent.getChildByName("UI");
        if (ui) {
            Celebration.flash(ui, 190);
            Celebration.confettiCannons(ui, 110);
            Celebration.fireworkShow(ui, 4, 0.3, 1.25, (fn, delay) => this.scheduleOnce(fn, delay));
        }
    }

    /**
     * After the finish flag: the camera keeps following the car (and the background the camera) while the car
     * brakes. Once it has stood still for a moment (or after FINISH_MAX_WAIT at most), the driver cheers, the
     * camera zooms in on it and then the popup comes up.
     */
    private updateFinish(dt: number) {
        this.finishTime += dt;
        // The braking (skidding) car keeps throwing dirt
        this.updateGroundContact();
        this.emitDirt(dt);
        this.car.getWorldPosition(this.carPos);
        const carLocal = this.cachedUITransform.convertToNodeSpaceAR(this.carPos, this.localPos);

        const cam = this.camera.position;
        const k = 1 - Math.exp(-5 * dt);
        const camX = cam.x + (carLocal.x - cam.x) * k;
        const camY = cam.y + (carLocal.y + 30 - cam.y) * k;
        this.camera.setPosition(camX, camY, 1000);
        const speed = this.wheel1RB.linearVelocity.x;
        this.scrollBackground(dt, speed, camX, camY);

        // Comes to rest the right way up; at rest means still and on its wheels
        this.rightCarAtFinish(dt);
        const upright = this.isOnWheels(this.getBodyAngleDeg());
        const moving = Math.abs(speed) > 0.3 || Math.abs(this.wheel1RB.linearVelocity.y) > 0.3 || !upright;
        this.finishStillTime = moving ? 0 : this.finishStillTime + dt;
        if (this.finishTime >= this.FINISH_MAX_WAIT && !upright && !this.finishPlaced) {
            // Still not on its wheels (wedged somewhere): set it down upright, and give it a moment to settle
            this.finishPlaced = true;
            this.placeCarOnGround(0);
            this.finishTime = this.FINISH_MAX_WAIT - 0.6;
            return;
        }
        if (this.finishStillTime < 0.2 && this.finishTime < this.FINISH_MAX_WAIT) return;

        // Stopped: zoom in, cheer (or a sad face under a rain cloud), then the popup
        this.finishing = false;
        const failed = this.levelFailed;
        this.carSkeleton?.setAnimation(0, failed ? "Run_Sad" : "Run_Happy", false);
        let lookY = carLocal.y + 30;
        let zoom = this.normalZoom * 0.78;
        if (failed) {
            // Fit the rain clouds (tops kept below the HUD) and the ground under the car with a margin
            const terrain = this.node.position;
            const groundH = this.groundHeightAt(carLocal.x - terrain.x);
            const ground = groundH === null ? carLocal.y - 70 : groundH + terrain.y;
            const top = Celebration.failCloudsTop(carLocal.y), bottom = ground - 55;
            const hudShare = 115 / 320;   // the HUD covers about this much of the screen's top half
            zoom = Math.min(this.normalZoom * 1.25, Math.max(this.normalZoom * 0.85, (top - bottom) / (2 - hudShare)));
            lookY = bottom + zoom;
        }
        tween(this.cachedCam).to(0.7, { orthoHeight: zoom }, { easing: 'backOut' }).start();
        tween(this.camera).to(0.7, { position: new Vec3(carLocal.x, lookY, 1000) }, { easing: 'quadOut' }).start();
        if (failed) {
            // The same sad cloud picture as the Failed popup's (its script holds it)
            const cloudArt = (this.node.parent.getChildByName("Failed_Popup")?.getComponent("Failed_Popup_Script") as any)?.sadCloud ?? null;
            Celebration.failClouds(this.node.parent, carLocal.clone(), cloudArt, this.rainFloor(carLocal.clone()));
            // Flash with the lightning
            this.scheduleOnce(() => {
                const ui = this.node.parent.getChildByName("UI");
                if (ui) Celebration.flash(ui, 110);
            }, 0.75);
        }
        this.scheduleOnce(() => {
            this.saveStars();
            this.node.parent.getChildByName(failed ? "Failed_Popup" : "Complete_Popup").active = true;
        }, failed ? 1.9 : 0.9);
    }

    /**
     * Where rain lands, for x in the level's (Canvas) space: on the car's roof over the car (it has stopped),
     * otherwise on the ground there.
     */
    private rainFloor(carLocal: Vec3): (x: number) => number | null {
        const canvasTr = this.cachedUITransform;
        let left = Infinity, right = -Infinity, roof = -Infinity;
        // The car's outline from its body and wheels, in Canvas space
        for (const n of [this.car, this.wheel1RB.node, this.wheel2RB.node]) {
            const tr = n.getComponent(UITransform);
            if (!tr) continue;
            const b = tr.getBoundingBoxToWorld();
            const a = canvasTr.convertToNodeSpaceAR(new Vec3(b.xMin, b.yMin, 0));
            const c = canvasTr.convertToNodeSpaceAR(new Vec3(b.xMax, b.yMax, 0));
            left = Math.min(left, a.x, c.x);
            right = Math.max(right, a.x, c.x);
            if (n === this.car) roof = Math.max(a.y, c.y);
        }
        // The body's box is generous: land a little inside it
        const inset = (right - left) * 0.1;
        const terrain = this.node.position;
        return (x: number) => {
            if (roof > -Infinity && x > left + inset && x < right - inset) return roof - 18;
            const h = this.groundHeightAt(x - terrain.x);
            return h === null ? null : h + terrain.y;
        };
    }

    /** Moves the background with the camera and scrolls its layers (parallax) at the car's speed. */
    private scrollBackground(dt: number, speed: number, camX: number, camY: number) {
        this.bgNode.setPosition(camX - 200, this.bgBaseY + this.bgFollowY(camY), this.bgNode.position.z);

        if (Math.abs(speed) > 2) {
            this.skyOffset -= speed * dt * this.SKY_SPEED;
            this.mountainOffset -= speed * dt * this.MOUNTAIN_SPEED;
            this.grassOffset -= speed * dt * this.GRASS_SPEED;

            this.updateLayers(this.skyLayers, this.skyOffset, this.prevSkyOffset);
            this.updateLayers(this.mountainLayers, this.mountainOffset, this.prevMountainOffset);
            this.updateLayers(this.grassLayers, this.grassOffset, this.prevGrassOffset);
            this.updateLayers(this.treeLayers, this.grassOffset, this.prevGrassOffset);

            this.prevSkyOffset = this.skyOffset;
            this.prevMountainOffset = this.mountainOffset;
            this.prevGrassOffset = this.grassOffset;
        }
    }

    /**
     * First-time tutorial: puts a box, fruit or star (prefab name) on the ground `ahead` px in front of the car.
     * Returns it and its x in the level's (Canvas) space.
     */
    spawnAhead(kind: string, ahead: number): { node: Node; x: number } | null {
        const prefab = this.collectablePrefabs.find(p => p.name === kind);
        if (!prefab) return null;
        const x = this.levelCarX() + ahead;
        const terrain = this.node.position;
        const h = this.groundHeightAt(x - terrain.x);
        this.car.getWorldPosition(this.carPos);
        const ground = h === null ? this.cachedUITransform.convertToNodeSpaceAR(this.carPos, new Vec3()).y : h + terrain.y;
        const item = instantiate(prefab);
        item.name = "Obstacle";
        item.layer = Layers.Enum.UI_2D;
        const crash = kind === "Box" || kind === "Tree";
        // Picked up, not crashed into (see spawnCoin)
        if (!crash) item.getComponents(Collider2D).forEach(col => col.sensor = true);
        this.node.parent.getChildByName(crash ? "BoxNode" : "CoinNode").addChild(item);
        // Standing on the ground like spawnHurdle's boxes; floating above it like spawnCoin's fruit and stars
        item.setWorldPosition(this.cachedUITransform.convertToWorldSpaceAR(new Vec3(x, ground + (crash ? 40 : 80), 0)));
        return { node: item, x };
    }

    /** The car's x in the level's (Canvas) space. */
    levelCarX(): number {
        this.car.getWorldPosition(this.carPos);
        return this.cachedUITransform.convertToNodeSpaceAR(this.carPos, new Vec3()).x;
    }

    /** Tutorial: the car is (almost) standing still. */
    isStill(): boolean {
        return this.carBody.linearVelocity.length() < 1.5;
    }

    /** Tutorial: seconds from a jump to its highest point. */
    private jumpRiseTime(): number {
        const g = Math.abs(PhysicsSystem2D.instance.gravity.y) / PTM_RATIO;
        return this.tuning.jumpSpeed / Math.max(1, g * this.tuning.airGravityScale);
    }

    /** Tutorial: how far (px) the car would travel by the top of a jump made now. */
    jumpReach(): number {
        return Math.max(0, this.carBody.linearVelocity.x) * this.jumpRiseTime() * PTM_RATIO;
    }

    /** Tutorial: speeds the car up, if it is too slow, to be at the top of its jump `gap` px ahead. */
    reachWithJump(gap: number) {
        const need = gap / (this.jumpRiseTime() * PTM_RATIO) - this.carBody.linearVelocity.x;
        if (need <= 0) return;
        for (const rb of [this.carBody, this.wheel1RB, this.wheel2RB]) {
            const v = rb.linearVelocity;
            rb.linearVelocity = new Vec2(v.x + need, v.y);
        }
    }

    /** Tutorial: whether the car is in the air (not just a bump). */
    isAirborne(): boolean {
        return this.airborneTime > 0.12;
    }

    /** Tutorial: seconds in the air so far. */
    airTime(): number {
        return this.airborneTime;
    }

    /** Tutorial: the car's tilt in degrees (nose up positive). */
    pitch(): number {
        return this.getBodyAngleDeg();
    }

    /** Tutorial: a pedal pressed now turns the car in the air even if it was already held at take-off. */
    freshAirPedal() {
        this.pedalAtTakeoff = 0;
    }

    /**
     * Tutorial's lean lesson: a higher jump and quicker air control, so there is time to lean back and then
     * forward in one jump.
     */
    setLeanAssist(on: boolean) {
        if (on && !this.leanAssistBase) {
            const t = this.leanAssistBase = this.tuning;
            // A big, floaty jump (about 1.8x the time in the air) and quick air control
            this.tuning = {
                ...t,
                jumpSpeed: t.jumpSpeed * 1.35,
                airGravityScale: t.airGravityScale * 0.75,
                airSpinRampSec: t.airSpinRampSec * 0.5,
                airSpinResponse: t.airSpinResponse * 1.5,
            };
        } else if (!on && this.leanAssistBase) {
            this.tuning = this.leanAssistBase;
            this.leanAssistBase = null;
        }
    }

    /** Tutorial: on its wheels, the right way up. */
    isUpright(): boolean {
        return this.isOnWheels(this.getBodyAngleDeg());
    }

    /** The tutorial is over: the level starts here, as if from its start (distance, spawns). */
    endTutorial() {
        this.tutorialRunning = false;
        for (const r of this.rivals) r.release();
        this.raceHud?.startCountdown();
        this.planSnowmen();
        this.setLeanAssist(false);
        this.kmStartX = this.car.worldPosition.x;
        this.currentKM = 0;
        this.nextKM = 1;
    }

    /** The bar should be full by about this stretch (the level is failed at 60): behind that, more fruit comes. */
    private static readonly FULL_BY_KM = 48;

    /**
     * The next star or fruit. Never more than two stars in a row, and when the progress bar is behind where it
     * should be by now, at most one: purely by luck, stars alone could come for so long that the level was lost.
     */
    private pickItem(): string {
        // (The basket is rare: one in a level)
        if (!this.isFruitBasketSpawnedOnce && Math.random() < 0.05) return "Fruit_Basket";
        const short = (this.currentKM - 3) / TerrainManager.FULL_BY_KM - this.fillRange;
        const behind = short > 0;
        // (Well behind, such as after missing the only basket: mostly fruit)
        const starChance = short > 0.15 ? 0.25 : behind ? 0.5 : 0.82;
        if (this.starsInARow < (behind ? 1 : 2) && Math.random() < starChance) return "Star";
        return ["Apple", "Banana", "Orange", "Watermelon"][randomRangeInt(0, 4)];
    }

    spawnCoin(posX: number, posY: number) {
        if (Global_Script.isGameFinished) return;

        this.spawnCount++;

        let selectedName = "";

        if (!this.isFruitBasketSpawnedOnce && this.spawnCount >= this.maxSpawnsBeforeForce) {
            selectedName = "Fruit_Basket";
            this.isFruitBasketSpawnedOnce = true;
        } else {
            selectedName = this.pickItem();
            if (selectedName === "Fruit_Basket") this.isFruitBasketSpawnedOnce = true;
        }
        this.starsInARow = selectedName === "Star" ? this.starsInARow + 1 : 0;

        let prefab = this.collectablePrefabs.find(p => p.name === selectedName);

        let star = instantiate(prefab);
        star.name = "Obstacle";
        star.layer = Layers.Enum.UI_2D;
        // Stars and fruit are picked up, not crashed into: as sensors they still report the touch but don't
        // push back, so driving through them at speed doesn't knock the car. (Set before the node is added,
        // when its physics shape gets created.)
        star.getComponents(Collider2D).forEach(col => col.sensor = true);

        const starNode = this.node.parent.getChildByName("CoinNode");
        starNode.addChild(star);
        star.setPosition(posX, posY + 80);
    }

    /** Puts an obstacle at (posX, posY). Snow: a snowman if `snowmanOk` (most times), else a box. True if a snowman. */
    spawnHurdle(posX: number, posY: number, snowmanOk = false, km = 0): boolean {
        if (Global_Script.isGameFinished) {
            return false
        }

        const boxNode = this.node.parent.getChildByName("BoxNode");
        // Snow: snowmen (and boxes) instead of tree stumps
        if (Global_Script.ThemeName === "Snow" && this.snowmanFrame && snowmanOk && Math.random() < 0.7) {
            this.placeSnowman(posX, posY, km);
            return true;
        }

        let offset = 0;
        let obstacleArray = Global_Script.ThemeName === "Snow" ? ["Box"] : ["Tree", "Box"]
        let randomIndex = randomRangeInt(0, obstacleArray.length)

        if (obstacleArray[randomIndex] === "Box") {
            offset = 40;
        }

        let item = this.collectablePrefabs.find(prefab => prefab.name === obstacleArray[randomIndex])

        let star = instantiate(item)
        star.name = "Obstacle"
        star.layer = Layers.Enum.UI_2D;

        boxNode.addChild(star);
        star.setPosition(posX, posY + offset);
        return false;
    }

    /** Puts a snowman standing on the ground at (posX, posY) in the obstacles' space (like spawnHurdle's). */
    private placeSnowman(posX: number, posY: number, km: number) {
        if (Global_Script.isGameFinished) return;
        this.lastSnowmanKm = km;
        this.snowmenPlaced++;
        const snowman = this.makeSnowman();
        this.node.parent.getChildByName("BoxNode").addChild(snowman);
        snowman.setPosition(posX, posY + snowman.getComponent(UITransform).height * TerrainManager.SNOWMAN_SCALE / 2 - 4);
    }

    /** Snow: the stretches (km counts, see onKilometerReached) that get a snowman, so every level has a few,
     *  spread out: early, middle and later on (a level is about 30). */
    private snowmanKms: number[] = [];
    private lastSnowmanKm = -1000;
    private snowmenPlaced = 0;
    private planSnowmen() {
        this.snowmanKms = Global_Script.ThemeName === "Snow" && this.snowmanFrame
            ? [randomRangeInt(4, 9), randomRangeInt(14, 19), randomRangeInt(24, 29)]
            : [];
        this.lastSnowmanKm = -1000;
        this.snowmenPlaced = 0;
    }

    /** Snowmen are a treat, not a wall of them: at least this many km apart (a km is about half a screen)... */
    private static readonly SNOWMAN_MIN_GAP_KM = 6;
    /** ...and at most this many in a level, the planned ones included. */
    private static readonly SNOWMEN_MAX = 4;

    /** Whether an extra (unplanned) snowman may go at `km`: not too many, not near another, nor near a planned one. */
    private snowmanAllowedAt(km: number): boolean {
        const gap = TerrainManager.SNOWMAN_MIN_GAP_KM;
        return this.snowmenPlaced + this.snowmanKms.length < TerrainManager.SNOWMEN_MAX
            && km - this.lastSnowmanKm >= gap
            && this.snowmanKms.every(k => Math.abs(k - km) >= gap);
    }

    /** A snowman's drawn size, as a share of its picture: big enough to stand out from the background's snowmen. */
    private static readonly SNOWMAN_SCALE = 0.62;

    /** A snowman (Snow): its picture on a body the car passes through, bursting it into snow (see handleObstacleCollision). */
    private makeSnowman(): Node {
        const node = new Node("Obstacle");
        node.layer = Layers.Enum.UI_2D;
        const tr = node.addComponent(UITransform);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.RAW;
        sprite.spriteFrame = this.snowmanFrame;
        node.setScale(TerrainManager.SNOWMAN_SCALE, TerrainManager.SNOWMAN_SCALE, 1);
        const rb = node.addComponent(RigidBody2D);
        rb.type = ERigidBody2DType.Static;
        const col = node.addComponent(BoxCollider2D);
        // Just for fun: the car goes straight through (a sensor only reports the touch), bursting it
        col.sensor = true;
        col.size = new Size(tr.width * 0.62, tr.height * 0.85);
        col.offset = new Vec2(0, -tr.height * 0.07);
        return node;
    }


    spawnFinishFlag(flatX: number) {
        const starNode = this.node.parent.getChildByName("CoinNode");

        starNode.children.forEach(child => {
            if (child.getComponent(Sprite).spriteFrame.name != "Star_Popup") {
                child.active = false
            }
        })

        this.scheduleOnce(() => {
            let flagNode = instantiate(this.finishFlag);
            flagNode.name = "Obstacle"

            flagNode.layer = Layers.Enum.UI_2D;

            if (this.levelFailed) {
                console.log("Failed");

                flagNode.getComponent(Sprite).enabled = false;
            }

            starNode.addChild(flagNode);
            flagNode.setPosition(flatX, 0);
            if (!this.levelFailed) for (const r of this.rivals) r.setFinish(flagNode);
            this.finishLineX = this.node.parent.inverseTransformPoint(new Vec3(), flagNode.worldPosition).x;
        }, 0)
    }

    /** Stars picked up in this level that aren't in the saved game yet. */
    private unsavedStars = 0;
    /**
     * Adds them to the saved game. Writing it takes a phone 5 to 13 ms, so not at every star while driving (the car
     * jerked): when the level ends or is left, and when the player leaves the app.
     */
    private saveStars() {
        if (!this.unsavedStars) return;
        const obj = JSON.parse(localStorage.getItem("gameData"));
        obj.StarCount = (Number(obj.StarCount) || 0) + this.unsavedStars;
        this.unsavedStars = 0;
        localStorage.setItem("gameData", JSON.stringify(obj));
    }

    handleObstacleCollision(obstacleNode: Node) {
        if (!obstacleNode || !obstacleNode.isValid) return;
        if ((obstacleNode as any)._handled) return;
        (obstacleNode as any)._handled = true;

        const col = obstacleNode.getComponent(Collider2D);
        const rb = obstacleNode.getComponent(RigidBody2D);
        if (col) col.enabled = false;
        if (rb) {
            rb.linearVelocity = new Vec2(0, 0);
            rb.angularVelocity = 0;
        }

        const sprite = obstacleNode.getComponent(Sprite);
        if (!sprite) return;

        let spriteName = sprite.spriteFrame.name;

        if (spriteName === "Flag") {
            // (Not again once the level is over: the rival may have got there first)
            if (!this.gameEnded) this.finishHere();

        } else if (spriteName === "Star_Popup") {
            const spot = this.itemSpot(obstacleNode);
            HitEffects.starCollect(this.node.parent, spot.pos, spot.size);
            // The star itself flies up into the HUD counter, which counts it when it lands
            sprite.enabled = false;
            const ui = this.node.parent.getChildByName("UI");
            const hudStar = ui?.getChildByPath("Star_Collect/Star");
            const hudCount = ui?.getChildByPath("Star_Collect/Star_Count");
            const frame = sprite.spriteFrame;
            // (The next frame, so one frame doesn't do it all)
            this.scheduleOnce(() => HitEffects.flyToHud(frame, spot.world, spot.worldSize, this.cachedCam, this.uiCam, ui, hudStar, 0.5, 1, () => {
                this.hudStarCount = Math.min(this.hudStarCount + 1, this.starCount);
                if (hudCount?.isValid) {
                    hudCount.getComponent(Label).string = `${this.hudStarCount}`;
                    HitEffects.punch(hudCount, 1.2);
                }
                if (hudStar?.isValid) {
                    HitEffects.punch(hudStar, 1.35);
                    HitEffects.hudSparkle(ui, hudStar.getWorldPosition());
                }
            }, STAR_TRAIL, [255, 222, 100]), 0);

            Audio_Script.instance.play("Star_Collect");

            this.scheduleOnce(() => { if (obstacleNode?.isValid) obstacleNode.destroy(); }, 0);

            this.starCount++;
            this.unsavedStars++;

        } else if (this.snowmanFrame && spriteName === this.snowmanFrame.name) {
            // Just for fun: no knock, no slow-down, no lost fruit, it bursts into a big cloud of snow
            sprite.enabled = false;
            const spot = this.itemSpot(obstacleNode);
            HitEffects.snowBurst(this.node.parent, spot.pos, spot.size, this.carDir(), (this.carBody?.linearVelocity.x ?? 0) * PTM_RATIO);
            Audio_Script.instance.play(`crush${randomRangeInt(1, 5)}`);
            this.scheduleOnce(() => { if (obstacleNode.isValid) obstacleNode.destroy(); }, 0);

        } else if (spriteName === "Box_1" || spriteName === "Wood") {
            sprite.enabled = false;

            // A box breaks into its planks; a tree stump just splinters
            const spot = this.itemSpot(obstacleNode);
            const planks = obstacleNode.children
                .map(child => child.getComponent(ParticleSystem2D)?.spriteFrame)
                .filter(Boolean);
            if (planks.length) planks.push(planks[0]);
            HitEffects.obstacleHit(this.node.parent, spot.pos, spot.size, planks, spot.scale, this.carDir(), this.dustColor());
            this.obstacleKnock();

        } else if (spriteName === "Fruit_Basket") {
            const spot = this.itemSpot(obstacleNode);
            HitEffects.basketCollect(this.node.parent, spot.pos, spot.size, this.carDir());
            obstacleNode.getComponentsInChildren(Sprite).forEach(s => s.enabled = false);

            // Counts at once; the bar fills when the basket has flown into it
            const before = this.fillRange;
            this.fillRange = Math.min(1, this.fillRange + 0.5);
            this.flyFruitToBasket(sprite.spriteFrame, spot, this.fillRange - before);

            Audio_Script.instance.play(`crush${randomRangeInt(1, 5)}`);

            this.carSkeleton.setAnimation(0, "Run_Happy", false);
            this.carSkeleton.setCompleteListener((entry) => {
                if (entry.animation.name === "Run_Happy") {
                    this.carSkeleton.setAnimation(0, "Idle_EB", true);
                }
            });

            this.scheduleOnce(() => { if (obstacleNode?.isValid) obstacleNode.destroy(); }, 0);

        } else {
            // Counts at once (the finish depends on it); the bar fills when the fruit has flown into the basket
            const before = this.fillRange;
            this.fillRange = Math.min(1, this.fillRange + 0.07);

            Audio_Script.instance.play(`crush${randomRangeInt(1, 5)}`);

            this.carSkeleton.setAnimation(0, "Run_Happy", false);
            this.carSkeleton.setCompleteListener((entry) => {
                if (entry.animation.name === "Run_Happy") {
                    this.carSkeleton.setAnimation(0, "Idle_EB", true);
                }
            });

            // The fruit bursts into juice, and a small one drops into the basket on the progress bar
            const spot = this.itemSpot(obstacleNode);
            HitEffects.fruitCollect(this.node.parent, spot.pos, spot.size, FRUIT_COLORS[spriteName] ?? FRUIT_COLORS.Apple,
                sprite.spriteFrame, this.carDir());
            sprite.enabled = false;
            this.flyFruitToBasket(sprite.spriteFrame, spot, this.fillRange - before);

            this.scheduleOnce(() => { if (obstacleNode?.isValid) obstacleNode.destroy(); }, 0);
        }
    }

    /** Cave: sets up the rockfalls: the dust and shadows behind the car, the rocks in front of it, and what they
     *  need to know about the car and the view. */
    private startRockfall() {
        const back = this.makeGroundLayer("Rockfall_Back");
        const front = this.makeGroundLayer("Rockfall_Front");
        front.setSiblingIndex(this.carNode.getSiblingIndex() + 1);
        const canvas = this.node.parent;
        const local = (n: Node) => this.node.inverseTransformPoint(this.rockTmp, n.worldPosition);
        const offset = () => this.globalTerrainX - this.spawnX;
        // Points on the car, in the body's own space (its middle and its front and back ends) and their radius
        const bodyPts: [number, number, number][] = [[0, 0, 60], [-90, -20, 45], [90, -20, 45]];
        this.rockfall = new RockFall(back, front, Global_Script.level, {
            canvas,
            offset,
            carX: () => offset() + local(this.car).x,
            carVx: () => this.carBody.linearVelocity.x * PTM_RATIO / Math.abs(this.node.worldScale.x || 1),
            carPoints: () => {
                const o = offset(), m = this.car.worldMatrix, pts: { x: number; y: number; r: number }[] = [];
                for (const [x, y, r] of bodyPts) {
                    Vec3.transformMat4(this.rockTmp2, this.rockTmp2.set(x, y, 0), m);
                    const l = this.node.inverseTransformPoint(this.rockTmp, this.rockTmp2);
                    pts.push({ x: o + l.x, y: l.y, r });
                }
                for (const rb of [this.wheel1RB, this.wheel2RB]) {
                    const l = local(rb.node);
                    pts.push({ x: o + l.x, y: l.y, r: this.wheelRadiusPx });
                }
                return pts;
            },
            viewTop: () => {
                const c = this.cachedCam.node.worldPosition;
                this.rockTmp2.set(c.x, c.y + this.cachedCam.orthoHeight, 0);
                return this.node.inverseTransformPoint(this.rockTmp, this.rockTmp2).y;
            },
            viewSpan: () => {
                const c = this.cachedCam.node.worldPosition, vs = view.getVisibleSize();
                const half = this.cachedCam.orthoHeight * vs.width / vs.height;
                const l = this.node.inverseTransformPoint(this.rockTmp, this.rockTmp2.set(c.x - half, c.y, 0)).x;
                const r = this.node.inverseTransformPoint(this.rockTmp, this.rockTmp2.set(c.x + half, c.y, 0)).x;
                return [offset() + Math.min(l, r), offset() + Math.max(l, r)];
            },
            groundAt: (x: number) => worldHeight(x),
            toCanvas: (x: number, y: number) => {
                Vec3.transformMat4(this.rockTmp2, this.rockTmp2.set(x, y, 0), this.node.worldMatrix);
                return canvas.getComponent(UITransform).convertToNodeSpaceAR(this.rockTmp2, new Vec3());
            },
        });
    }

    /** Cave: hit by a falling rock: knocked like by an obstacle, and much of the speed lost. */
    private rockKnock() {
        for (const rb of [this.carBody, this.wheel1RB, this.wheel2RB]) {
            const v = rb.linearVelocity;
            rb.linearVelocity = this.windVel.set(v.x * 0.45, Math.min(v.y, 0) - 2);
        }
        this.obstacleKnock();
    }

    /** Hitting an obstacle (a box, a tree stump; falling into Volcano lava; a Cave rock falling on it): a small knock (the camera shakes, a
     *  little more the faster the car was going), a crash, some of the fruit lost, and a sad face. */
    private obstacleKnock(sound = "Box_Crash") {
        const speed = Math.abs(this.carBody?.linearVelocity.x ?? 0);
        this.shakeCamera(5 + 6 * Math.min(1, speed / 50), 0.3);

        // (The new effects come in variants, played over each other)
        if (sound.startsWith("fx_")) Audio_Script.instance.oneShot(sound);
        else Audio_Script.instance.play(sound);

        // (Once the progress is full the level is won: nothing takes it away on the way to the flag)
        if (this.fillRange < 1 && !Global_Script.isGameFinished) this.fillRange = Math.max(0, this.fillRange - 0.2);

        this.carSkeleton.setAnimation(0, "Run_Sad", false);
        this.carSkeleton.setCompleteListener((entry) => {
            if (entry.animation.name === "Run_Sad") {
                this.carSkeleton.setAnimation(0, "Idle_EB", true);
            }
        });

        this.showProgress();
    }

    /** Where a level item is: in the level's (Canvas) space for effects, in world space for the HUD flight,
     *  its rough size (px) and its scale relative to the level. */
    private itemSpot(item: Node) {
        const world = item.getWorldPosition();
        const canvas = this.node.parent;
        const pos = canvas.getComponent(UITransform).convertToNodeSpaceAR(world, new Vec3());
        const tr = item.getComponent(UITransform);
        const scale = Math.abs(item.worldScale.x / (canvas.worldScale.x || 1));
        const size = tr ? Math.sqrt(tr.width * tr.height) * scale : 70;
        const worldSize = tr ? Math.sqrt(tr.width * tr.height) * Math.abs(item.worldScale.x) : 70;
        return { pos, world, size, worldSize, scale };
    }

    /** Starts a camera shake of up to `strength` px (at normal zoom) that fades out over `duration` s. */
    shakeCamera(strength: number, duration: number) {
        // A new knock doesn't cut short a stronger one still going
        const remaining = this.shakeDuration > 0 ? this.shakeStrength * (this.shakeTime / this.shakeDuration) : 0;
        if (strength < remaining) return;
        this.shakeStrength = strength;
        this.shakeDuration = this.shakeTime = duration;
        this.shakeSeed = Math.random() * 100;
    }

    private updateShake(dt: number) {
        if (this.shakeTime <= 0) {
            this.shakeOffset.set(0, 0, 0);
            return;
        }
        this.shakeTime = Math.max(0, this.shakeTime - dt);
        const left = this.shakeTime / this.shakeDuration;
        // Quick, uneven wobble that dies away; bigger in world units when the camera is zoomed out
        const amp = this.shakeStrength * left * left * (this.cachedCam.orthoHeight / this.normalZoom);
        const t = this.shakeDuration - this.shakeTime + this.shakeSeed;
        this.shakeOffset.set(
            amp * (0.7 * Math.sin(t * 71) + 0.3 * Math.sin(t * 137)),
            amp * (0.7 * Math.sin(t * 59 + 1.3) + 0.3 * Math.sin(t * 113 + 0.4)),
            0,
        );
    }

    private stopShake() {
        if (this.shakeTime <= 0 && this.shakeOffset.x === 0 && this.shakeOffset.y === 0) return;
        const p = this.camera.position;
        this.camera.setPosition(p.x - this.shakeOffset.x, p.y - this.shakeOffset.y, p.z);
        this.shakeOffset.set(0, 0, 0);
        this.shakeTime = 0;
    }

    /** Which way the car is going: 1 right, -1 left (bits fly the way the car hit them). */
    private carDir(): number {
        return this.carBody && this.carBody.linearVelocity.x < -0.5 ? -1 : 1;
    }

    /** Dust from a crash, tinted to the level's ground. */
    private dustColor(): RGB {
        switch (Global_Script.ThemeName) {
            case "Snow": return [236, 244, 252];
            case "Dunes": return [232, 204, 146];
            case "Space": return [196, 194, 214];
            case "Undersea": return [186, 220, 232];
            case "Cave": return [176, 156, 134];
            default: return [218, 194, 152];
        }
    }

    /** A fruit flies into the basket on the progress bar; the bar moves on by `added` when it lands. */
    private flyFruitToBasket(frame: SpriteFrame, spot: { world: Vec3; worldSize: number }, added: number) {
        const ui = this.node.parent.getChildByName("UI");
        const basket = ui?.getChildByPath("Progress_Bar/Basket");
        this.fillInFlight += added;
        this.scheduleOnce(() => HitEffects.flyToHud(frame, spot.world, spot.worldSize * 0.6, this.cachedCam, this.uiCam, ui, basket, 0.42, 0.45, () => {
            this.fillInFlight = Math.max(0, this.fillInFlight - added);
            this.showProgress();
            if (!basket?.isValid) return;
            HitEffects.punch(basket, 1.25);
            HitEffects.hudSparkle(ui, basket.getWorldPosition(), [255, 255, 255]);
        }), 0);
    }

    /**
     * Moves the progress bar (fill and basket marker) to the progress so far, leaving out fruit still flying to
     * it: each fruit only counts on the bar once it has landed in the basket.
     */
    showProgress() {
        const shown = Math.max(0, Math.min(1, this.fillRange - this.fillInFlight));
        const fill = this.node.parent.getChildByPath("UI/Progress_Bar/Fill")?.getComponent(Sprite);
        const basket = this.node.parent.getChildByPath("UI/Progress_Bar/Basket");
        // A newer move replaces one still running (the basket's bounce on landing is a separate tween)
        this.fillTween?.stop();
        this.basketMoveTween?.stop();
        if (fill) this.fillTween = tween(fill).to(0.25, { fillRange: shown }, { easing: 'quadOut' }).start();
        if (basket) {
            const startX = -130, endX = 130;
            const x = startX + (endX - startX) * shown;
            this.basketMoveTween = tween(basket).to(0.25, { position: new Vec3(x, basket.position.y, 0) }, { easing: 'quadOut' }).start();
        }
    }
}