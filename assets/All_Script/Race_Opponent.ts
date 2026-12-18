import { Camera, Collider2D, Color, Graphics, Joint2D, Label, Node, PhysicsSystem2D, Prefab, RigidBody2D, sp, Sprite, UITransform, UIOpacity, SpriteFrame, Vec3, instantiate, CircleCollider2D, tween, Tween } from 'cc';
import { Global_Script } from './Global_Script';
import { WorldTime } from './World_Time';
import { Audio_Script } from './Audio_Script';
import { trenchWaterAt } from './TerrainNoise';

/** What the opponent needs from the level (TerrainManager), all in the level root's space (where the cars are). */
export interface OpponentHost {
    /** The level root: the cars, boxes and coins are in it. */
    root: Node;
    /** The player's car (root node): the opponent is drawn just behind it. */
    playerCar: Node;
    /** The player's car body, for where it is. */
    playerBody: Node;
    /** The screen's buttons layer (the marker for an opponent off the screen goes in it). */
    ui: Node;
    camera: Camera;
    uiCamera: Camera;
    /** The player car's tuning for this scene (m/s): the opponent's pace is a share of its top speed. */
    topSpeed: number;
    jumpSpeed: number;
    /** Extra pull while in the air (as the player's car has). */
    airGravityScale: number;
    /** Top of the ground at x, or null where none has been made. */
    groundAt(x: number): number | null;
    /** The level's own x (the one the terrain is planned in) for x, and back. */
    worldX(x: number): number;
    rootX(worldX: number): number;
    /** The ground's planned height at the level's own x (in the root's space), for where none has been made. */
    plannedGround(worldX: number): number;
    /** Whether a rope bridge's deck is over x. */
    deckAt(x: number): boolean;
    /** The level has ended (the player crossed the line, or the level was lost). */
    ended(): boolean;
    /** This rival crossed the line first. */
    onWon(rival: RaceOpponent): void;
}

/**
 * How a rival drives. Each race has one of each, so the two never move as one: they gain and lose ground on
 * different stretches and keep passing each other (and the player).
 */
interface DrivingStyle {
    /** Speed lost per sine of the slope going up, gained going down; its speed on the level (share of its pace). */
    uphill: number;
    downhill: number;
    flat: number;
    /** How hard it pulls away at the start (share of the usual acceleration). */
    launch: number;
    /** How much its speed swells and dips as it drives (share of its pace), and over how long (s). */
    surge: number;
    periods: [number, number];
    /** A burst of speed every so often (s, random between), for how long (s), and how much faster. */
    boostEvery: [number, number];
    boostTime: number;
    boost: number;
}
const STYLES: DrivingStyle[] = [
    // A sprinter: quick off the line, fast on the level and downhill, slows a lot on climbs, big bursts
    { uphill: 0.8, downhill: 0.4, flat: 1.04, launch: 1.5, surge: 0.13, periods: [9, 3.7], boostEvery: [6, 11], boostTime: 1.4, boost: 1.28 },
    // A climber: slower to start and on the level, but keeps going up the hills
    { uphill: 0.25, downhill: 0.12, flat: 0.95, launch: 0.85, surge: 0.08, periods: [12.5, 5.3], boostEvery: [9, 15], boostTime: 1.1, boost: 1.18 },
];

/** Scenes in the order they unlock (later ones get a slightly faster opponent). */
const THEMES = ["Nature", "Snow", "Beach", "Jungle", "Night", "Space", "Dunes", "Undersea", "Volcano", "Cave"];

/**
 * A rival animal car racing the player to the finish flag. Easy in the first levels (slow, and never far ahead) and
 * harder level by level, and a little harder in each later scene.
 *
 * It isn't a physics car: it drives along the ground's surface (a ghost that nothing hits and that hits nothing), so
 * it never gets stuck, flips or knocks the boxes about. It still behaves like a car: it slows down uphill, speeds up
 * downhill, flies off crests and lands with a bounce of its springs, jumps the boxes, the water and lava trenches
 * and a chasm with no bridge, and crawls through mud.
 *
 * The level ends when the player has filled the fruit basket and reaches the flag. Until the flag shows up the
 * opponent stays within reach of the player (it waits when far ahead, and catches up when far behind), so the race
 * is decided in the run to the flag: from wherever it is then, at its own pace.
 *
 * It never looks as if it waits: it only slows down to wait once it is out of sight ahead, well past the edge of the
 * screen, and it is back up to its speed before the screen reaches it again. On the screen it is always driving on.
 *
 * Races are every RACE_EVERY levels, with two rivals: the second a little slower than the first.
 */
export class RaceOpponent {
    /** The rival's name for the words on screen ("Fox"). */
    readonly name: string;

    private host: OpponentHost;
    private car: Node;
    private body: Node;
    private wheels: Node[] = [];
    private skeleton: sp.Skeleton | null = null;
    private scale: number;
    /** Wheel centres from the body's centre (body space, root units) and their midpoint; wheel radius. */
    private rel: Vec3[] = [];
    private relMid = new Vec3();
    private wheelR: number;

    /** How hard: 0 (Nature level 3) to 1 (Cave level 9). */
    private difficulty: number;
    /** Its pace as a share of the player's own (see refV), how far ahead it may get before the flag shows, how far
     *  behind it lets itself fall. */
    private ratio: number;
    /** The player's usual speed (px/s): their speed averaged over the last several seconds of the race. */
    private refV: number;
    /** Speed on level ground now (px/s). */
    private cruise: number;
    private lead: number;
    private trail: number;
    private accel: number;
    /** The player car's top speed (px/s). */
    private topPx: number;
    private gravity: number;

    /** Where it is: the wheels' midpoint (x, y), its speed along and up, its angle (rad). */
    private x = 0;
    private y = 0;
    private vx = 0;
    private vy = 0;
    private angle = 0;
    private onGround = true;
    /** The springs: how far the body has sunk (px) and how fast. */
    private sink = 0;
    private sinkV = 0;
    private spin = 0;
    /** A jump across a gap: where it lands (no ground check before it). */
    private gapLand = -Infinity;
    private jumpedGaps = new Set<object>();
    private jumpedBoxes = new Set<Node>();
    /** Waiting for the start (the player's first move, or the end of the tutorial). */
    private waiting = true;
    private held = false;
    private waitTime = 0;
    private startPlayerX = 0;
    private finishX: number | null = null;
    private result: "racing" | "won" | "lost" = "racing";
    private lastPlayerX = 0;
    private playerV = 0;
    /** The planned ground's offset from the real one (they match, but it is measured rather than assumed). */
    private plannedOffset = 0;
    private anim = "";

    private marker: Node | null = null;
    private markerArrow: Graphics | null = null;
    private markerSide = 0;
    /** Where the marker is on the screen (pixels up from the bottom). */
    private markerY = 0;

    private readonly tmp = new Vec3();
    private readonly tmp2 = new Vec3();

    /** A race every this many levels (levels 3, 6 and 9). */
    static readonly RACE_EVERY = 3;
    /** The second rival: its pace and how far ahead it may get, as shares of the first's. */
    private static readonly SECOND_PACE = 0.92;
    private static readonly SECOND_LEAD = 0.7;
    /** How bright the rivals are drawn (the player's car stands out). */
    private static readonly DIM = 0.78;

    /** The rivals for this level (two different animals, neither the player's), or none if it isn't a race level. */
    static createRivals(host: OpponentHost): RaceOpponent[] {
        const level = Math.max(1, Math.min(10, Global_Script.level || 1));
        if (level % RaceOpponent.RACE_EVERY !== 0) return [];
        const cars: Prefab[] = (Global_Script.carArray || []).filter((p: Prefab) => p && p.name !== `${Global_Script.selectedCar}_Car`);
        if (cars.length === 0) return [];
        const theme = Math.max(0, THEMES.indexOf(Global_Script.ThemeName));
        // Different rivals in each race, in a different pair each time (the same ones each time a level is played)
        const n = cars.length, race = theme * 3 + Math.floor(level / RaceOpponent.RACE_EVERY) - 1;
        const first = race % n;
        const picks = n > 1 ? [first, (first + 1 + (race * 5) % (n - 1)) % n] : [first];
        const rivals: RaceOpponent[] = [];
        picks.forEach((p, i) => rivals.push(new RaceOpponent(host, cars[p], theme, level, i, rivals)));
        return rivals;
    }

    private style: DrivingStyle;
    /** Race time (s), the starting points of its swells, the next burst and how long the current one has left. */
    private time = 0;
    private phases = [Math.random() * 6.3, Math.random() * 6.3];
    private nextBoost = 0;
    private boostLeft = 0;
    /** Just after the start (s left of its launch). */
    private launching = 0;
    private gridHold = false;
    /** Chasing the player down from behind (faster than them until it's right behind them). */
    private chasing = false;
    /** The body tipping back on its springs as it puts on speed (radians), and how fast. */
    private pitch = 0;
    private pitchV = 0;
    /** Ahead of the player (1) or behind (-1), for its reactions when one passes the other; when it last reacted. */
    private side = 0;
    private lastReaction = -99;

    /** Which rival (0: the faster one), and all of this level's rivals (their markers keep out of each other's way). */
    private index: number;
    private peers: RaceOpponent[];

    private constructor(host: OpponentHost, prefab: Prefab, theme: number, level: number, index: number, peers: RaceOpponent[]) {
        this.host = host;
        this.index = index;
        this.peers = peers;
        // One sprinter and one climber in each race (which is which changes from level to level)
        this.style = STYLES[(index + theme + level / RaceOpponent.RACE_EVERY) % 2];
        this.nextBoost = this.randomIn(this.style.boostEvery) * 0.6;
        this.name = prefab.name.replace(/_Car$/, "");
        // (By race: level 3 the easiest, 9 the hardest; a little harder in each later scene)
        this.difficulty = Math.max(0, Math.min(1, 0.75 * Math.pow(Math.max(0, level - RaceOpponent.RACE_EVERY) / 6, 2) + 0.25 * theme / 9));
        const d = this.difficulty;
        const rootScale = Math.abs(host.root.worldScale.x) || 1;
        const topPx = host.topSpeed * 32 / rootScale;
        this.ratio = (RaceOpponent.PACE[0] + (RaceOpponent.PACE[1] - RaceOpponent.PACE[0]) * d) * (index ? RaceOpponent.SECOND_PACE : 1);
        this.refV = topPx * RaceOpponent.START_PACE;
        this.cruise = this.refV * this.ratio;
        this.lead = (RaceOpponent.LEAD[0] + (RaceOpponent.LEAD[1] - RaceOpponent.LEAD[0]) * d) * (index ? RaceOpponent.SECOND_LEAD : 1);
        this.trail = RaceOpponent.TRAIL[index] ?? RaceOpponent.TRAIL[0];
        this.accel = topPx * 0.9;
        this.topPx = topPx;

        // The car, with its physics switched off before it goes into the scene (nothing collides with it)
        const car = instantiate(prefab);
        car.name = "Opponent_Car";
        for (const c of car.getComponentsInChildren(Joint2D)) c.enabled = false;
        for (const c of car.getComponentsInChildren(Collider2D)) c.enabled = false;
        for (const c of car.getComponentsInChildren(RigidBody2D)) c.enabled = false;
        // Node names the level reacts to on contact: none, but renamed anyway so nothing can mistake it for the player
        this.body = car.getChildByName("Body");
        const w1 = car.getChildByName("Wheel_1"), w2 = car.getChildByName("Wheel_2");
        this.wheels = [w1, w2];
        this.skeleton = this.body.children[0]?.getComponent(sp.Skeleton) ?? null;
        this.scale = Math.abs(car.scale.x) || 1;
        const b = this.body.position;
        for (const w of this.wheels) this.rel.push(new Vec3((w.position.x - b.x) * this.scale, (w.position.y - b.y) * this.scale, 0));
        Vec3.lerp(this.relMid, this.rel[0], this.rel[1], 0.5);
        const circle = w1.getComponent(CircleCollider2D);
        this.wheelR = circle ? circle.radius * Math.abs(w1.scale.y) * this.scale : 22;
        this.body.name = "Opponent_Body";
        w1.name = "Opponent_Wheel_1";
        w2.name = "Opponent_Wheel_2";

        // A little dimmer than the player's car
        const v = Math.round(255 * RaceOpponent.DIM), dim = new Color(v, v, v, 255);
        if (this.skeleton) this.skeleton.color = dim;
        for (const w of this.wheels) { const s = w.getComponent(Sprite); if (s) s.color = dim; }

        host.root.addChild(car);
        car.setSiblingIndex(host.playerCar.getSiblingIndex());
        car.setPosition(0, 0, 0);
        car.setRotationFromEuler(0, 0, 0);
        this.car = car;

        if (this.skeleton) {
            const names = ["Idle_EB", "Run", "Run_Happy", "Run_Sad"].filter(n => this.skeleton.findAnimation(n));
            for (const from of names) for (const to of names) if (from !== to) this.skeleton.setMix(from, to, 0.2);
            this.play(this.idleName(), true);
        }

        const g = Math.abs(PhysicsSystem2D.instance.gravity.y);
        this.gravity = (g > 1 ? g : 320) / rootScale * host.airGravityScale;

        // On the start line: one a car's length ahead of the player, the other one behind
        this.startPlayerX = this.playerX();
        this.lastPlayerX = this.startPlayerX;
        this.placeAt(this.startPlayerX - RaceOpponent.START_BEHIND[index]);
        this.makeMarker();
    }

    /**
     * Its pace, as a share of the player's usual speed (their speed over the last REF_TIME seconds), at the easiest and
     * the hardest. Measured from the player, so it is as hard in a slow scene (Undersea, Space) as in a fast one, and
     * for a slow car as for a fast one: what makes a level harder is this share and how far ahead it may get.
     */
    private static readonly PACE = [0.62, 1.08];
    private static readonly REF_TIME = 12;
    /** Before that is known: the player's usual speed taken as this share of the car's top speed. */
    private static readonly START_PACE = 0.55;
    /** Its pace never goes below or above these shares of the player car's top speed. */
    private static readonly MIN_PACE = 0.22;
    private static readonly MAX_PACE = 0.95;
    /** Furthest ahead of the player it gets before the flag shows (px), easiest and hardest. */
    private static readonly LEAD = [200, 800];
    /** Furthest behind it lets itself fall before the flag shows (px; it only catches up while out of sight). */
    private static readonly TRAIL = [650, 900];

    /** Where the rivals line up at the start, behind the player (px; below 0: ahead of them). */
    private static readonly START_BEHIND = [-280, 280];
    /** Out of sight ahead: it only slows down to wait when this far past the screen's edge, and it is back up to its
     *  speed (going faster than usual to get there) by the time the edge comes within this distance (px). */
    private static readonly RESUME = 1000;

    /** Holds it at the start (while the tutorial runs): it isn't shown. */
    hold() {
        this.held = true;
        this.car.active = false;
    }

    /** The tutorial is over: it joins the race just behind the player. */
    release() {
        if (!this.held) return;
        this.held = false;
        this.car.active = true;
        this.startPlayerX = this.playerX();
        this.placeAt(this.startPlayerX - RaceOpponent.START_BEHIND[this.index]);
        this.waiting = true;
        this.waitTime = 0;
    }

    /** It stays on the start line until go() (the countdown), not just until the player moves. */
    waitForGo() {
        this.gridHold = true;
    }

    /** The countdown is over: off it goes. */
    go() {
        if (!this.waiting) return;
        this.waiting = false;
        this.gridHold = false;
        this.launching = 2;
        this.pitchV += 0.9;
    }

    /** Ahead of the player (or behind), give or take a little. */
    get aheadOfPlayer(): boolean {
        return this.side > 0;
    }

    /** The finish flag is in place. */
    setFinish(flag: Node) {
        this.host.root.inverseTransformPoint(this.tmp, flag.worldPosition);
        this.finishX = this.tmp.x;
    }

    /** Someone else (the player, or the other rival) crossed the line first. */
    lost() {
        if (this.result === "racing") this.result = "lost";
    }

    private playerX(): number {
        this.host.root.inverseTransformPoint(this.tmp2, this.host.playerBody.worldPosition);
        return this.tmp2.x;
    }

    private placeAt(x: number) {
        this.x = x;
        const g = this.groundUnder(x, 0);
        this.y = g.y;
        this.angle = g.angle;
        this.vx = 0;
        this.vy = 0;
        this.onGround = true;
        this.layout();
    }

    update(dt: number) {
        if (this.held || !this.car.isValid) return;
        if (this.skeleton) this.skeleton.timeScale = WorldTime.scale;
        if (dt <= 0) return;

        const px = this.playerX();
        this.playerV += ((px - this.lastPlayerX) / dt - this.playerV) * Math.min(1, 6 * dt);
        this.lastPlayerX = px;

        // On the start line until the countdown's GO
        if (this.waiting) {
            this.waitTime += dt;
            // (No countdown: it starts when the player does)
            if (this.waitTime > 12 || !this.gridHold && (this.waitTime > 6 || this.waitTime > 1 && px - this.startPlayerX > 25)) this.go();
            else { this.layout(); this.updateMarker(); this.react(px); return; }
        }
        this.time += dt;
        this.launching = Math.max(0, this.launching - dt);

        // The player's usual speed (while the race is on), and its pace from it
        if (this.result === "racing" && !this.host.ended()) {
            this.refV += (Math.max(0, this.playerV) - this.refV) * Math.min(1, dt / RaceOpponent.REF_TIME);
            this.cruise = Math.max(RaceOpponent.MIN_PACE * this.topPx, Math.min(RaceOpponent.MAX_PACE * this.topPx, this.refV * this.ratio));
        }
        this.drive(dt, px);
        this.layout();
        this.updateMarker();
        this.react(px);

        // First over the line
        if (this.result === "racing" && this.finishX !== null && this.x + this.rel[1].x - this.relMid.x >= this.finishX) {
            if (this.host.ended()) {
                this.result = "lost";
            } else {
                this.result = "won";
                this.host.onWon(this);
            }
        }
    }

    /** The speed it aims for here, and moving on: along the ground, or flying. */
    private drive(dt: number, px: number) {
        const raceOver = this.result !== "racing" || this.host.ended();
        const here = this.groundUnder(this.x, this.angle);
        let target: number;
        /** Out of sight: it may speed up and slow down faster than a car would. */
        let hurry = false;
        if (raceOver) {
            // Over the line it brakes to a stop (and stops where it is if there's no race left: the level was lost)
            const toLine = this.result !== "racing" && this.finishX !== null && this.x < this.finishX + 150;
            target = toLine ? this.cruise * (this.result === "won" ? 1 : 0.85) : 0;
        } else {
            const st = this.style, slope = Math.sin(here.angle);
            // Its own way with the hills: slower uphill, faster downhill
            let k = st.flat * (slope > 0 ? 1 - st.uphill * slope : 1 - st.downhill * slope);
            // Its speed swells and dips as it goes, and now and then it puts on a burst
            const tau = Math.PI * 2;
            k *= 1 + st.surge * (0.65 * Math.sin(tau * this.time / st.periods[0] + this.phases[0]) + 0.35 * Math.sin(tau * this.time / st.periods[1] + this.phases[1]));
            if (this.onGround) {
                this.nextBoost -= dt;
                if (this.nextBoost <= 0) {
                    this.boostLeft = st.boostTime;
                    this.pitchV += 0.55;
                    this.nextBoost = this.randomIn(st.boostEvery);
                }
            }
            if (this.boostLeft > 0) {
                this.boostLeft -= dt;
                k *= st.boost;
            }
            // Right behind the player it pushes to get past (in their slipstream)
            const behind = px - this.x;
            if (behind > 40 && behind < 450) k *= 1.05;
            target = this.cruise * k;
            if (Global_Script.ThemeName === "Jungle" && this.inMud(this.x)) target *= 0.45 + 0.25 * this.difficulty;
            if (this.finishX === null) {
                const ahead = this.x - px;
                const past = this.pastScreen();
                // Never runs away before the flag shows: when far ahead and well out of sight it waits (going at most the
                // player's speed, so it starts moving again as soon as they do)...
                if (ahead > this.lead && past > RaceOpponent.RESUME) {
                    target = Math.min(target, Math.max(0, this.playerV) * Math.max(0, 1 - (past - RaceOpponent.RESUME) / 300));
                    hurry = true;
                } else if (ahead > this.lead && past > 0) {
                    // ...and nearer the screen's edge it is at its own speed again before it comes into sight
                    hurry = true;
                }
                // ...and when it falls far behind it chases them down: back into view faster than them, and on until it's
                // right behind them (it doesn't follow along at their speed)
                if (ahead < -this.trail && this.behindScreen() > 0) this.chasing = true;
                else if (ahead > -0.3 * this.trail) this.chasing = false;
                if (this.chasing) {
                    const hidden = this.behindScreen() > 0;
                    target = Math.max(target, Math.min(this.topPx * 1.15, this.playerV * 1.18 + (hidden ? (-this.trail - ahead) * 1.5 : 0)));
                    hurry = hidden;
                }
            }
        }

        if (this.onGround) {
            const launch = this.launching > 0 ? this.style.launch : 1;
            const rate = (target > this.vx ? this.accel * launch : this.accel * 2.2) * (hurry ? 3 : 1);
            this.vx += Math.max(-rate * dt, Math.min(rate * dt, target - this.vx));
            if (target > 0) this.jumpAhead();
        }
        else if (!raceOver && this.finishX === null && this.x - px > this.lead && this.pastScreen() > RaceOpponent.RESUME) this.vx *= Math.exp(-1.5 * dt);
        this.vx = Math.max(0, this.vx);
        this.x += this.vx * dt;

        // Up and down: glued to the ground unless the ground falls away faster than it can drop (a crest, a jump)
        const ground = this.groundUnder(this.x, this.angle);
        const flyingAGap = this.x < this.gapLand;
        this.vy -= this.gravity * dt;
        this.y += this.vy * dt;
        if (!flyingAGap && this.y <= ground.y) {
            if (!this.onGround) {
                // Landing: the springs take it
                this.sinkV -= Math.min(600, Math.max(0, -this.vy)) * 0.35;
                this.gapLand = -Infinity;
            }
            this.y = ground.y;
            // (Going along the ground's slope)
            this.vy = (ground.y - here.y) / dt;
            this.onGround = true;
        } else if (this.y > ground.y + 2) {
            this.onGround = false;
        }

        // Its angle: the ground's on the ground; in the air, slowly towards the ground below
        const turn = this.onGround ? 14 : 2.2;
        this.angle += (ground.angle - this.angle) * Math.min(1, turn * dt);
        // The springs (and the body tipping back as it speeds up)
        this.pitchV += (-90 * this.pitch - 11 * this.pitchV) * dt;
        this.pitch = Math.max(-0.12, Math.min(0.12, this.pitch + this.pitchV * dt));
        this.sinkV += (-170 * this.sink - 13 * this.sinkV) * dt;
        this.sink = Math.max(-14, Math.min(18, this.sink + this.sinkV * dt));
        // Wheels turn with the speed
        this.spin -= this.vx * dt / Math.max(4, this.wheelR) * 180 / Math.PI;

        const moving = this.vx > 30;
        if (this.result === "racing") this.play(moving ? "Run" : this.idleName(), true);
        else if (this.vx < 5 && this.anim !== "done") {
            this.play(this.result === "won" ? "Run_Happy" : "Run_Sad", false);
            this.anim = "done";
        }
    }

    /** Jumps a box just ahead, or a gap (water, lava, a chasm with no bridge) at its edge. */
    private jumpAhead() {
        const front = this.x + (this.rel[1].x - this.relMid.x) + this.wheelR;
        // Boxes, stumps and snowmen
        const boxes = this.host.root.getChildByName("BoxNode");
        if (boxes && boxes.activeInHierarchy) {
            const reach = 40 + this.vx * 0.16;
            for (const box of boxes.children) {
                if (!box.activeInHierarchy || this.jumpedBoxes.has(box) || (box as any)._handled) continue;
                const sprite = box.getComponent(Sprite);
                if (sprite && !sprite.enabled) continue;
                this.host.root.inverseTransformPoint(this.tmp, box.worldPosition);
                const half = (box.getComponent(UITransform)?.width ?? 80) * Math.abs(box.worldScale.x) / 2;
                const gap = this.tmp.x - half - front;
                if (gap > 0 && gap < reach) {
                    this.jumpedBoxes.add(box);
                    this.vy = this.host.jumpSpeed * 32 / (Math.abs(this.host.root.worldScale.y) || 1);
                    this.onGround = false;
                    return;
                }
            }
        }
        // Gaps: the Beach water and Volcano lava trenches, a chasm whose bridge isn't there
        const wx = this.host.worldX(this.x);
        for (const z of Global_Script.trenchZones as { start: number; end?: number }[]) {
            if (z.end === undefined || this.jumpedGaps.has(z)) continue;
            if (wx >= z.start - 30 && wx < z.start + 60 && trenchWaterAt(z.start + 200)) {
                this.jumpedGaps.add(z);
                this.leap(this.host.rootX(z.end) + 110);
                return;
            }
        }
        for (const z of Global_Script.bridgeZones as { start: number; end: number }[]) {
            if (this.jumpedGaps.has(z)) continue;
            const lip = z.start - 40;
            if (wx >= lip - 30 && wx < lip + 40) {
                this.jumpedGaps.add(z);
                if (!this.host.deckAt(this.host.rootX((z.start + z.end) / 2))) this.leap(this.host.rootX(z.end + 40) + 110);
                return;
            }
        }
    }

    /** A jump that lands at x (on the far side of a gap), quick and not too high. */
    private leap(landX: number) {
        const span = Math.max(100, landX - this.x);
        const tMax = 1.3 * Math.sqrt(480 / Math.max(60, this.gravity));
        const time = Math.min(tMax, Math.max(0.6, span / Math.max(1, this.vx)));
        this.vx = span / time;
        const landY = this.groundUnder(landX, 0).y + 25;
        this.vy = (landY - this.y) / time + this.gravity * time / 2;
        this.onGround = false;
        this.gapLand = landX - 40;
    }

    /** How far its back end is past the right edge of the screen (px, in the level root's space; below 0: on the
     *  screen or behind it). */
    private pastScreen(): number {
        const cam = this.host.camera;
        const w = cam.camera?.width ?? 0, h = cam.camera?.height ?? 0;
        if (!w || !h) return -Infinity;
        this.host.root.inverseTransformPoint(this.tmp, cam.node.worldPosition);
        const halfW = cam.orthoHeight * w / h / (Math.abs(this.host.root.worldScale.x) || 1);
        // (The back of the car: its body reaches about this far behind the rear wheel)
        const back = this.x + (this.rel[0].x - this.relMid.x) - this.wheelR - 70;
        return back - (this.tmp.x + halfW);
    }

    /** How far its front is behind the left edge of the screen (px; below 0: on the screen or ahead of it). */
    private behindScreen(): number {
        const cam = this.host.camera;
        const w = cam.camera?.width ?? 0, h = cam.camera?.height ?? 0;
        if (!w || !h) return -Infinity;
        this.host.root.inverseTransformPoint(this.tmp, cam.node.worldPosition);
        const halfW = cam.orthoHeight * w / h / (Math.abs(this.host.root.worldScale.x) || 1);
        const front = this.x + (this.rel[1].x - this.relMid.x) + this.wheelR + 70;
        return (this.tmp.x - halfW) - front;
    }

    private onScreen(): boolean {
        return this.pastScreen() < 0 && this.behindScreen() < 0;
    }

    /**
     * Passing and being passed by the player, where they can see it: it cheers (and calls out) when it gets past
     * them, and sulks when they get past it.
     */
    private react(px: number) {
        const rel = this.x - px;
        const side = rel > 60 ? 1 : rel < -60 ? -1 : this.side;
        if (side === this.side) return;
        const was = this.side;
        this.side = side;
        if (was === 0 || this.result !== "racing" || this.host.ended() || !this.onScreen()) return;
        if (this.time - this.lastReaction < 3.5 || !this.skeleton) return;
        this.lastReaction = this.time;
        const name = side > 0 ? "Run_Happy" : "Run_Sad";
        if (!this.skeleton.findAnimation(name)) return;
        this.skeleton.setAnimation(0, name, false);
        this.skeleton.addAnimation(0, "Run", true, 0);
        this.anim = "Run";
        if (side > 0) Audio_Script.instance?.oneShot(this.name, 0.45, 5000);
    }

    private randomIn(range: [number, number]): number {
        return range[0] + Math.random() * (range[1] - range[0]);
    }

    private idleName(): string {
        return this.skeleton?.findAnimation("Idle_EB") ? "Idle_EB" : "Idle";
    }

    private inMud(x: number): boolean {
        const wx = this.host.worldX(x);
        for (const z of Global_Script.mudZones as { start: number; end: number }[]) if (wx > z.start && wx < z.end) return true;
        return false;
    }

    /**
     * Where the wheels' midpoint sits on the ground with the middle at x (each wheel on the ground under it), and the
     * angle that puts both wheels down.
     */
    private groundUnder(x: number, angle: number): { y: number; angle: number } {
        const c = Math.cos(angle);
        const x1 = x + (this.rel[0].x - this.relMid.x) * c, x2 = x + (this.rel[1].x - this.relMid.x) * c;
        const y1 = this.groundY(x1) + this.wheelR, y2 = this.groundY(x2) + this.wheelR;
        return { y: (y1 + y2) / 2, angle: Math.atan2(y2 - y1, Math.max(1, x2 - x1)) };
    }

    private groundY(x: number): number {
        const real = this.host.groundAt(x);
        const planned = this.host.plannedGround(this.host.worldX(x));
        if (real !== null) {
            this.plannedOffset += (real - planned - this.plannedOffset) * 0.05;
            return real;
        }
        return planned + this.plannedOffset;
    }

    /** Puts the body and wheels where the car is. */
    private layout() {
        const c = Math.cos(this.angle), s = Math.sin(this.angle);
        const k = 1 / this.scale;
        // The body sits on the springs above the wheels
        const bx = this.x - (this.relMid.x * c - this.relMid.y * s) + s * this.sink;
        const by = this.y - (this.relMid.x * s + this.relMid.y * c) - c * this.sink;
        this.body.setPosition(bx * k, by * k, 0);
        this.body.setRotationFromEuler(0, 0, (this.angle + this.pitch) * 180 / Math.PI);
        for (let i = 0; i < 2; i++) {
            const r = this.rel[i];
            const dx = r.x - this.relMid.x, dy = r.y - this.relMid.y;
            this.wheels[i].setPosition((this.x + dx * c - dy * s) * k, (this.y + dx * s + dy * c) * k, 0);
            this.wheels[i].setRotationFromEuler(0, 0, this.spin);
        }
    }

    private play(name: string, loop: boolean) {
        if (!this.skeleton || this.anim === name || this.anim === "done") return;
        if (!this.skeleton.findAnimation(name)) return;
        this.anim = name;
        this.skeleton.setAnimation(0, name, loop);
    }

    // ---- The marker at the edge of the screen while it's out of sight ----

    private makeMarker() {
        const ui = this.host.ui;
        if (!ui || !this.skeleton) return;
        const node = new Node("Opponent_Marker");
        node.layer = ui.layer;
        node.addComponent(UITransform).setContentSize(100, 100);
        ui.addChild(node);
        // Under the buttons and HUD
        node.setSiblingIndex(0);

        const bubble = new Node("Bubble");
        bubble.layer = ui.layer;
        bubble.addComponent(UITransform);
        node.addChild(bubble);
        const g = bubble.addComponent(Graphics);
        g.lineWidth = 5;
        g.fillColor = new Color(255, 255, 255, 235);
        g.strokeColor = new Color(255, 122, 0, 255);
        g.circle(0, 0, 44);
        g.fill();
        g.stroke();

        // A little live copy of the rival
        const mini = new Node("Rival");
        mini.layer = ui.layer;
        mini.addComponent(UITransform);
        node.addChild(mini);
        const sk = mini.addComponent(sp.Skeleton);
        sk.skeletonData = this.skeleton.skeletonData;
        sk.premultipliedAlpha = this.skeleton.premultipliedAlpha;
        // (Some animals share their picture file with others: the skin picks this one)
        // (The engine's types hide the skin's name)
        const skin = (this.skeleton as unknown as { defaultSkin: string }).defaultSkin;
        if (skin) {
            (sk as unknown as { defaultSkin: string }).defaultSkin = skin;
            sk.setSkin(skin);
        }
        sk.setAnimation(0, sk.findAnimation("Run") ? "Run" : this.idleName(), true);
        const k = 0.27;
        mini.setScale(k, k, 1);
        const off = this.body.children[0].position;
        mini.setPosition(off.x * k, off.y * k + 2, 0);

        const arrowNode = new Node("Arrow");
        arrowNode.layer = ui.layer;
        arrowNode.addComponent(UITransform);
        node.addChild(arrowNode);
        this.markerArrow = arrowNode.addComponent(Graphics);

        const nameNode = new Node("Name");
        nameNode.layer = ui.layer;
        nameNode.addComponent(UITransform);
        node.addChild(nameNode);
        nameNode.setPosition(0, -58, 0);
        const label = nameNode.addComponent(Label);
        const style = ui.getChildByPath("Progress_Bar/Level_Label")?.getComponent(Label);
        if (style?.font) label.font = style.font;
        label.useSystemFont = style ? style.useSystemFont : true;
        label.fontSize = 24;
        label.lineHeight = 28;
        label.string = this.name;
        label.color = Color.WHITE;
        label.enableOutline = true;
        label.outlineColor = new Color(255, 122, 0, 255);
        label.outlineWidth = 3;

        node.active = false;
        this.marker = node;
    }

    private drawArrow(side: number) {
        if (!this.markerArrow || side === this.markerSide) return;
        this.markerSide = side;
        const g = this.markerArrow;
        g.clear();
        g.fillColor = new Color(255, 122, 0, 255);
        const x = side * 46;
        g.moveTo(x + side * 20, 0);
        g.lineTo(x - side * 2, 16);
        g.lineTo(x - side * 2, -16);
        g.close();
        g.fill();
    }

    private updateMarker() {
        const m = this.marker;
        if (!m || !m.isValid) return;
        const cam = this.host.camera, uiCam = this.host.uiCamera;
        const w = cam.camera?.width ?? 0, h = cam.camera?.height ?? 0;
        if (!w || !h) { m.active = false; return; }
        // Where the rival's body is on the screen (pixels)
        cam.worldToScreen(this.body.worldPosition, this.tmp);
        const margin = 0.06 * w;
        const off = this.tmp.x < -margin ? -1 : this.tmp.x > w + margin ? 1 : 0;
        if (off === 0 || this.host.ended() && this.result !== "racing") { m.active = false; return; }
        m.active = true;
        this.drawArrow(off);
        const sx = off < 0 ? 0.075 * w : 0.925 * w;
        // (Between the buttons at the bottom and the HUD at the top)
        const low = 0.42 * h, high = 0.74 * h, apart = 0.24 * h;
        let sy = Math.max(low, Math.min(high, this.tmp.y));
        // Not on top of the other rival's marker
        for (const p of this.peers) {
            if (p === this || p.index > this.index || !p.marker?.active || p.markerSide !== off) continue;
            if (Math.abs(p.markerY - sy) < apart) sy = p.markerY - apart >= low && sy < p.markerY ? p.markerY - apart : p.markerY + apart <= high ? p.markerY + apart : p.markerY - apart;
        }
        this.markerY = sy;
        this.tmp.set(sx, sy, 0);
        uiCam.screenToWorld(this.tmp, this.tmp2);
        this.host.ui.inverseTransformPoint(this.tmp, this.tmp2);
        m.setPosition(this.tmp.x, this.tmp.y, 0);
    }
}

/**
 * The race's own HUD: a 3-2-1-GO countdown on the start line (nobody moves before GO: the level holds the player's
 * car while `holding`), then the player's place in the race (1st, 2nd, 3rd) beside the star counter until the end.
 */
export class RaceHud {
    /** Counting down: the player's car stays where it is (holding the gas through it starts the car on GO). */
    holding = false;

    private badge: Node | null = null;
    private placeLabel: Label | null = null;
    private starCounter: Node | null = null;
    private place = 0;
    private countLabel: Label | null = null;
    private countOpacity: UIOpacity | null = null;
    /** Countdown time (s; below 0: before it shows), and the step last shown (3, 2, 1, 0 = GO). */
    private time = 0;
    private shown = 4;
    private counting = false;
    private readonly tmp = new Vec3();
    private readonly tmp2 = new Vec3();

    /** Delay before "3", and the time between steps (s). */
    private static readonly DELAY = 0.7;
    private static readonly STEP = 0.75;
    /** How far left of the star counter's centre the badge's centre is (px): the counter's star sticks out ~78 px
     *  on its left, the badge's pill is 120 px wide, and a small gap between them. */
    private static readonly BESIDE = 152;

    constructor(private readonly ui: Node, private readonly rivals: RaceOpponent[], private readonly camera: Camera,
        private readonly ended: () => boolean, flag: SpriteFrame | null) {
        this.makeBadge(flag);
        this.makeCountdown();
    }

    /** Lines everyone up and counts down to GO. */
    startCountdown() {
        if (this.counting || !this.countLabel) return;
        for (const r of this.rivals) r.waitForGo();
        this.counting = true;
        this.holding = true;
        this.time = -RaceHud.DELAY;
        this.shown = 4;
    }

    update(dt: number) {
        if (this.counting) this.count(dt);
        this.updateBadge();
    }

    private count(dt: number) {
        this.time += dt;
        if (this.time < 0) return;
        const step = Math.max(0, 3 - Math.floor(this.time / RaceHud.STEP));
        if (step < this.shown) {
            this.shown = step;
            this.showStep(step);
            if (step === 0) {
                // GO!
                this.holding = false;
                for (const r of this.rivals) r.go();
            }
        }
        if (this.time > 4 * RaceHud.STEP + 0.4) this.counting = false;
    }

    private showStep(step: number) {
        const node = this.countLabel!.node, label = this.countLabel!;
        const go = step === 0;
        label.string = go ? "GO!" : String(step);
        label.outlineColor = go ? new Color(30, 165, 40, 255) : new Color(255, 122, 0, 255);
        label.fontSize = go ? 150 : 170;
        label.lineHeight = label.fontSize + 10;
        node.active = true;
        Tween.stopAllByTarget(node);
        Tween.stopAllByTarget(this.countOpacity!);
        node.setScale(0.3, 0.3, 1);
        this.countOpacity!.opacity = 255;
        tween(node)
            .to(0.22, { scale: new Vec3(1.15, 1.15, 1) }, { easing: "backOut" })
            .to(0.1, { scale: new Vec3(1, 1, 1) })
            .start();
        tween(this.countOpacity!)
            .delay(go ? 0.55 : 0.4)
            .to(go ? 0.35 : 0.25, { opacity: 0 })
            .call(() => { if (node.isValid && this.shown === step) node.active = false; })
            .start();
        Audio_Script.instance?.oneShot(go ? "Horn" : "Tap_12", go ? 0.8 : 0.9, 100);
    }

    private makeCountdown() {
        const node = new Node("Race_Countdown");
        node.layer = this.ui.layer;
        node.addComponent(UITransform);
        this.ui.addChild(node);
        node.setPosition(0, 70, 0);
        this.countOpacity = node.addComponent(UIOpacity);
        const own = node.addComponent(Label);
        const style = this.ui.getChildByPath("Progress_Bar/Level_Label")?.getComponent(Label);
        if (style?.font) own.font = style.font;
        own.useSystemFont = style ? style.useSystemFont : true;
        own.horizontalAlign = Label.HorizontalAlign.CENTER;
        own.verticalAlign = Label.VerticalAlign.CENTER;
        own.overflow = Label.Overflow.NONE;
        own.color = Color.WHITE;
        own.enableOutline = true;
        own.outlineWidth = 9;
        own.enableShadow = true;
        own.shadowColor = new Color(0, 0, 0, 90);
        own.shadowOffset.set(0, -6);
        this.countLabel = own;
        node.active = false;
    }

    private child(parent: Node, name: string): Node {
        const node = new Node(name);
        node.layer = this.ui.layer;
        node.addComponent(UITransform);
        parent.addChild(node);
        return node;
    }

    /** The place badge: drawn like the level's star counter (its cream pill, font and colour) with the finish flag
     *  where the counter has its star, just left of the counter at the top right. */
    private makeBadge(flag: SpriteFrame | null) {
        const star = this.ui.getChildByName("Star_Collect");
        this.starCounter = star;
        const pill = star?.getChildByName("Popup")?.getComponent(Sprite);
        const count = star?.getChildByName("Star_Count")?.getComponent(Label);

        const node = new Node("Race_Place");
        node.layer = this.ui.layer;
        node.addComponent(UITransform).setContentSize(120, 63);
        this.ui.addChild(node);
        // (Drawn with the HUD: under anything added later, like the popups)
        if (star) node.setSiblingIndex(star.getSiblingIndex() + 1);

        const bg = this.child(node, "Popup");
        if (pill?.spriteFrame) {
            const sprite = bg.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.type = pill.type;
            sprite.spriteFrame = pill.spriteFrame;
            bg.getComponent(UITransform)!.setContentSize(pill.node.getComponent(UITransform)!.contentSize);
        } else {
            const g = bg.addComponent(Graphics);
            g.lineWidth = 2;
            g.fillColor = new Color(255, 246, 228, 255);
            g.strokeColor = new Color(120, 30, 60, 255);
            g.roundRect(-60, -21, 120, 42, 21);
            g.fill();
            g.stroke();
        }
        if (flag) {
            const f = this.child(node, "Flag");
            const sprite = f.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.spriteFrame = flag;
            f.getComponent(UITransform)!.setContentSize(49, 56);
            f.setPosition(-47, 4, 0);
        }
        const label = this.child(node, "Place").addComponent(Label);
        if (count?.font) label.font = count.font;
        label.useSystemFont = count ? count.useSystemFont : true;
        label.fontSize = count?.fontSize ?? 29;
        label.lineHeight = label.fontSize + 6;
        label.color = count ? count.color.clone() : new Color(153, 31, 73, 255);
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.enableWrapText = false;
        label.overflow = Label.Overflow.SHRINK;
        label.node.getComponent(UITransform)!.setContentSize(78, 44);
        label.node.setPosition(16, 3, 0);
        this.placeLabel = label;
        this.badge = node;
    }

    private updateBadge() {
        const b = this.badge;
        if (!b || !b.isValid) return;
        if (this.ended()) { b.active = false; return; }
        const star = this.starCounter;
        if (star?.isValid) {
            // Beside the star counter, wherever the screen's shape puts it (in its place if it's hidden)
            b.setPosition(star.position.x - (star.activeInHierarchy ? RaceHud.BESIDE : 0), star.position.y, 0);
        } else {
            const cam = this.camera, w = cam.camera?.width ?? 0, h = cam.camera?.height ?? 0;
            if (w && h) {
                this.tmp.set(0.88 * w, 0.92 * h, 0);
                cam.screenToWorld(this.tmp, this.tmp2);
                this.ui.inverseTransformPoint(this.tmp, this.tmp2);
                b.setPosition(this.tmp.x, this.tmp.y, 0);
            }
        }
        let place = 1;
        for (const r of this.rivals) if (r.aheadOfPlayer) place++;
        if (place === this.place) return;
        const up = this.place > 0 && place < this.place;
        this.place = place;
        this.placeLabel!.string = place + (place === 1 ? "st" : place === 2 ? "nd" : place === 3 ? "rd" : "th") + "/" + (this.rivals.length + 1);
        // A pop when it changes (a bigger one moving up)
        Tween.stopAllByTarget(b);
        b.setScale(1, 1, 1);
        const k = up ? 1.25 : 1.1;
        tween(b).to(0.12, { scale: new Vec3(k, k, 1) }, { easing: "sineOut" }).to(0.2, { scale: new Vec3(1, 1, 1) }, { easing: "backOut" }).start();
    }
}
