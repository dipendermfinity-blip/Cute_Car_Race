import { _decorator, Component, Node, Label, Color, Graphics, Sprite, SpriteFrame, UITransform, UIOpacity, Vec3, tween, Tween, view } from 'cc';
import { Global_Script, DriveButton } from './Global_Script';
import { Audio_Script } from './Audio_Script';
import { Celebration } from './Celebration_Effects';
import { FxTextures } from './Fx_Textures';
import { SpriteBurst, RGB } from './Sprite_Burst';
import { WorldTime } from './World_Time';
const { ccclass } = _decorator;

/** One lesson: what to point at, what to say, and what the player must do to move on. */
interface Step {
    /** Child of the level's UI node to point at. */
    target: string;
    text: string;
    /** The button the player has to use (a lesson), or none (just information, shown for `info` seconds). */
    press?: DriveButton;
    /** For RACE: seconds of driving before it counts. */
    hold?: number;
    info?: number;
    /** Darken everything except the button until it is pressed (`near`: only once the box is close). */
    dim?: boolean | 'near';
    /** The world stands still until the tap (then runs at normal speed straight away). */
    freeze?: boolean;
    /** The lean lesson: JUMP, then in the air RACE to lean back and BREAK to lean forward. */
    lean?: boolean;
    /** Something put on the ground ahead to try it on (prefab name): a box to jump over, a fruit or star to
     *  collect. The step ends once the player has done it. */
    spawn?: string;
}

type LeanPhase = 'jump' | 'rise' | 'back' | 'leaningBack' | 'front' | 'leaningFront';

/** What the tutorial needs from the level (TerrainManager). */
export interface TutorialHost {
    /** Puts a box, fruit or star `ahead` px in front of the car; returns it and its x in the level's space. */
    spawnAhead(kind: string, ahead: number): { node: Node; x: number } | null;
    /** The car's x in the level's space. */
    levelCarX(): number;
    /** The tutorial is over: the level starts. */
    endTutorial(): void;
    /** In the air (not just a bump). */
    isAirborne(): boolean;
    /** Seconds in the air so far (0 on the ground). */
    airTime(): number;
    /** The car is (almost) standing still. */
    isStill(): boolean;
    /** How far (px) the car would travel by the top of a jump made now. */
    jumpReach(): number;
    /** Speeds the car up, if it is too slow, to be at the top of its jump `gap` px ahead. */
    reachWithJump(gap: number): void;
    /** The car's tilt in degrees (nose up positive). */
    pitch(): number;
    /** On its wheels, the right way up. */
    isUpright(): boolean;
    /** A pedal pressed now turns the car in the air, even if it was held at take-off. */
    freshAirPedal(): void;
    /** A higher jump and quicker air control, so there is time to lean both ways in one jump. */
    setLeanAssist(on: boolean): void;
}

const STEPS: Step[] = [
    { target: "Accelerate_Btn", text: "Hold RACE to drive!", press: 'race', hold: 1.3, dim: true },
    { target: "Reverse_Btn", text: "Tap BREAK to slow down.\nHold it to go back!", press: 'brake', dim: true, freeze: true },
    { target: "Jump", text: "Tap JUMP to hop\nover the box!", press: 'jump', spawn: "Box", dim: 'near', freeze: true },
    { target: "Jump", text: "Tap JUMP, then lean\nin the air!", press: 'jump', lean: true, freeze: true },
    { target: "Progress_Bar", text: "Collect fruits to fill the bar\nand finish the level!", spawn: "Apple" },
    { target: "Star_Collect", text: "Grab stars to unlock\nnew cars and worlds!", spawn: "Star" },
];

/** How far ahead of the car the practice box / fruit / star is put (just off the right of the screen). */
const SPAWN_AHEAD = 950;
/** Goes on without it after this many misses. */
const MAX_TRIES = 3;
const PRAISE = ["Great!", "Nice!", "Awesome!", "Perfect lean!", "Yummy!", "Super!"];
/** The lean lesson's prompts, once the car is in the air. */
const LEAN_BACK_TEXT = "Hold RACE to\nlean back!";
const LEAN_FRONT_TEXT = "Hold BREAK to\nlean forward!";
const KEEP_BACK_TEXT = "Keep holding\nRACE!";
const KEEP_FRONT_TEXT = "Keep holding\nBREAK!";
/** When the car stands still while there is something ahead to reach. */
const DRIVE_TEXT = "Hold RACE\nto drive!";
/** How far (degrees) the car must tip back, then forward from the furthest back it got, for each lean to count. */
const LEAN_BACK_DEG = 18;
const LEAN_FRONT_DEG = 18;
/** Tipped back this far counts too, however it took off (near the furthest the lesson lets the car lean). */
const LEANED_BACK = 35;
/** The world freezes for the JUMP tap where the jump goes right over the box: this close (px ahead of the car) at
 *  least and at most. */
const FREEZE_GAP_MIN = 300;
const FREEZE_GAP_MAX = 620;
/** Short taps add up: the lean counts once the pedal was let go too soon this many times. */
const LET_GO_ENOUGH = 3;
/** A pedal already held when its prompt comes counts after this long (seconds), so the prompt is seen. */
const HELD_COUNTS_AFTER = 0.8;
/** Lean lesson: the RACE prompt comes this long into the jump (clear of the ground). */
const LEAN_PROMPT_AIR = 0.25;

const SAVE_KEY = "TutorialDone";
const TEXT_COLOR = new Color(22, 78, 170, 255);
const BORDER_COLOR = new Color(0, 143, 255, 255);

/**
 * First-time "how to play", in the first level a new player starts: a hand points at RACE, BREAK and JUMP in
 * turn and waits for the player to use each one (with a short tip in a bubble), the screen darkened round the
 * button and the world standing still until it is tapped, then at normal speed at once: no slow motion, so the car
 * answers just as it does in the game. For JUMP a box is put ahead to jump over (the world stops as it gets close);
 * then leaning in the air: JUMP, then RACE to lean back and BREAK to lean forward. Then an arrow shows what the fruit bar and the stars are for, with a fruit and then a star put ahead to
 * collect. It ends with "LET'S GO!" and the level itself starts (nothing of the level spawns until then). Shown once: only for a brand-new save (TutorialDone: false), and
 * marked done when it ends. If the level ends or is left first, it shows again next time.
 */
@ccclass('Tutorial')
export class Tutorial extends Component {
    private ui: Node = null;
    private isOver: () => boolean = null;
    private host: TutorialHost = null;
    /** This step's practice item, where it is, and how many tries so far. */
    private item: Node = null;
    private itemX = 0;
    private tries = 0;
    private placing = false;
    /** Box step: the world has stopped for the tap on this box. */
    private froze = false;
    /** How long the car has stood still with something ahead to reach, and whether the tip says to drive. */
    private still = 0;
    private askedToDrive = false;
    /** Lean lesson: where it is (JUMP, take-off, RACE prompt, leaning back, BREAK prompt, leaning forward),
     *  since when, and the tilt it is measured from. */
    private leanPhase: LeanPhase = 'jump';
    private leanPhaseTime = 0;
    private leanFrom = 0;
    /** Lean lesson: this lean has begun (letting go of the pedal pauses it, it doesn't start over). */
    private leanBegun = false;
    /** How many times the pedal was let go too soon during this lean. */
    private letGo = 0;
    /** Lean lesson: how long the car has been back on the ground (a scrape isn't a landing). */
    private groundedFor = 0;
    /** Where the current target is (for the darkness). */
    private targetBox: { x: number; y: number; w: number; h: number } = null;
    private step = -1;
    /** Seconds before the next step starts (gaps between steps, info steps' time on screen). */
    private wait = 1.0;
    private held = 0;
    private pressed: DriveButton = null;
    private finished = false;

    private hand: Node = null;
    private bubble: Node = null;
    private ring: Node = null;
    private spot: { fadeOut: () => void } = null;
    private font = null;
    private useSystemFont = true;
    /** The hint pictures (set on the level UI's UI_Script). */
    private handFrame: SpriteFrame = null;
    private arrowFrame: SpriteFrame = null;

    /** A brand-new player (their save was made with the tutorial still to do). Old saves don't have the flag. */
    static shouldShow(): boolean {
        try {
            return JSON.parse(localStorage.getItem("gameData"))?.[SAVE_KEY] === false;
        } catch (e) {
            return false;
        }
    }

    private static markDone() {
        try {
            const obj = JSON.parse(localStorage.getItem("gameData"));
            if (!obj) return;
            obj[SAVE_KEY] = true;
            localStorage.setItem("gameData", JSON.stringify(obj));
        } catch (e) { /* nothing saved: shows again next time */ }
    }

    /** Starts the tutorial over the level's UI. `isOver` says when the level has ended (it then goes away). */
    static begin(ui: Node, isOver: () => boolean, host: TutorialHost = null): Tutorial {
        const node = new Node("Tutorial");
        node.layer = ui.layer;
        node.addComponent(UITransform);
        ui.addChild(node);
        const t = node.addComponent(Tutorial);
        t.ui = ui;
        t.isOver = isOver;
        t.host = host;
        const art = ui.getComponent("UI_Script") as any;
        t.handFrame = art?.hintHand ?? null;
        t.arrowFrame = art?.hintArrow ?? null;
        const style = ui.getChildByPath("Progress_Bar/Level_Label")?.getComponent(Label);
        if (style) {
            t.font = style.font;
            t.useSystemFont = style.useSystemFont;
        }
        return t;
    }

    onEnable() {
        Global_Script.onDriveButton = (b: DriveButton) => { this.pressed = b; };
    }

    onDestroy() {
        if (Global_Script.onDriveButton) Global_Script.onDriveButton = null;
        this.spot?.fadeOut();
        this.spot = null;
        WorldTime.release("tutorial", 0.2);
        this.host?.setLeanAssist(false);
    }

    update(dt: number) {
        if (this.isOver?.()) {
            this.node.destroy();
            return;
        }
        if (this.finished) return;

        if (this.step >= 0 && this.wait <= 0) {
            const s = STEPS[this.step];
            if (s.lean && this.host) this.leanLesson(s, dt);
            else if (s.spawn && this.host) this.practice(s, dt);
            else if (s.press && this.lessonDone(s, dt)) this.nextAfter(true, 0.7);
            else if (!s.press) this.nextAfter(false, 0.35);
        }
        this.pressed = null;
        if (this.wait > 0) {
            this.wait -= dt;
            if (this.wait <= 0 && this.step < 0) this.show(0);
        }
    }

    /**
     * A practice step: done once the car is past the box without hitting it, or has collected the fruit / star.
     * Hitting the box or driving past the fruit / star puts another one ahead ("Oops!").
     */
    private practice(s: Step, dt: number) {
        if (this.placing) return;
        const gap = this.itemX - this.host.levelCarX();
        if (s.dim === 'near') {
            // The box close and the car on the ground: everything stops and waits for the JUMP tap
            const near = Math.max(FREEZE_GAP_MIN, Math.min(FREEZE_GAP_MAX, this.host.jumpReach()));
            if (!this.froze && this.item && gap > FREEZE_GAP_MIN * 0.6 && gap < near && this.host.airTime() === 0 && this.host.isUpright()) {
                this.askToDrive(s, false);
                this.froze = true;
                this.darken();
                this.freeze();
            }
            if (this.froze && this.spot && this.pressed === 'jump') {
                this.host.reachWithJump(gap);
                this.lighten();
            }
        }
        // Standing still, it never gets there: points at RACE until the car drives
        this.still = !this.froze && this.host.isStill() && Global_Script.driveInput !== 1 ? this.still + dt : 0;
        if (this.still > 1.2) this.askToDrive(s, true);
        else if (this.askedToDrive && Global_Script.driveInput === 1 && !this.host.isStill()) this.askToDrive(s, false);

        const item = this.item;
        const touched = !!item && (!item.isValid || (item as any)._handled);
        const past = this.host.levelCarX() > this.itemX + 220;
        if (s.spawn === "Box") {
            if (touched) this.again("Oops! Jump\na bit sooner!");
            else if (past) this.nextAfter(true, 0.7);
        } else {
            // Collected: a moment to watch it fly to the bar / counter
            if (touched) this.nextAfter(true, 1.1);
            else if (past) this.again("Missed it!\nHere's another!");
        }
    }

    /** Swaps the step's own tip for "Hold RACE to drive!", or back. */
    private askToDrive(s: Step, on: boolean) {
        if (on === this.askedToDrive) return;
        this.askedToDrive = on;
        this.clear();
        if (on) this.present("Accelerate_Btn", DRIVE_TEXT, true, false);
        else this.present(s.target, s.text, false, false);
    }

    /** Just above the tip's bubble (where "Great!" / "Oops!" pop up, clear of its text). */
    private aboveBubble(): Vec3 {
        if (!this.bubble?.isValid) return new Vec3();
        const p = this.bubble.position, h = this.bubble.getComponent(UITransform).height;
        return new Vec3(p.x, Math.min(view.getVisibleSize().height / 2 - 60, p.y + h / 2 + 42), 0);
    }

    /**
     * The lean lesson: JUMP; once in the air, RACE held to lean back, then BREAK held to lean forward. The world
     * stands still (dark round the button) until each one is pressed and runs at normal speed while it is held.
     * Letting go too soon only stops the world again. Landing before both: "Almost!" and again.
     */
    private leanLesson(s: Step, dt: number) {
        if (this.placing) return;
        const host = this.host;
        this.leanPhaseTime += dt;
        this.groundedFor = host.isAirborne() ? 0 : this.groundedFor + dt;
        const landed = this.groundedFor > 0.3;
        switch (this.leanPhase) {
            case 'jump':
                // Only a jump from the wheels (a press while stuck just rights the car): waits for that, then stops
                if (!this.spot && host.airTime() === 0 && host.isUpright()) {
                    this.darken();
                    this.freeze();
                }
                if (this.pressed === 'jump' && this.spot) {
                    this.lighten();
                    this.setLeanPhase('rise');
                }
                break;
            case 'rise':
                if (host.airTime() > LEAN_PROMPT_AIR) {
                    this.leanBegun = false;
                    this.prompt("Accelerate_Btn", LEAN_BACK_TEXT, 'back');
                } else if (this.leanPhaseTime > 1.2 && !host.isAirborne()) {
                    // Didn't take off: ask again
                    this.restartLean(s);
                }
                break;
            case 'back':
                if (this.holds(1, 'race')) this.leaning();
                break;
            case 'leaningBack':
                if (host.pitch() - this.leanFrom >= LEAN_BACK_DEG || host.pitch() >= LEANED_BACK || this.gaveUpPedal(1)) {
                    this.leanBegun = false;
                    this.prompt("Reverse_Btn", LEAN_FRONT_TEXT, 'front');
                } else if (landed) this.leanMissed(s);
                else if (Global_Script.driveInput !== 1 && host.isAirborne()) this.prompt("Accelerate_Btn", KEEP_BACK_TEXT, 'back');
                break;
            case 'front':
                if (this.holds(-1, 'brake')) this.leaning();
                break;
            case 'leaningFront':
                // (It may still be tipping back a little as the pedal turns it round: measured from its furthest)
                this.leanFrom = Math.max(this.leanFrom, host.pitch());
                if (this.leanFrom - host.pitch() >= LEAN_FRONT_DEG || this.gaveUpPedal(-1)) this.nextAfter(true, 0.9);
                else if (landed) this.leanMissed(s);
                else if (Global_Script.driveInput !== -1 && host.isAirborne()) this.prompt("Reverse_Btn", KEEP_FRONT_TEXT, 'front');
                break;
        }
    }

    /** Counts the pedal being let go during a lean: true once that has happened often enough to go on anyway. */
    private gaveUpPedal(input: number): boolean {
        if (Global_Script.driveInput === input || !this.host.isAirborne()) return false;
        return ++this.letGo >= LET_GO_ENOUGH;
    }

    /** The pedal asked for is down: just pressed, or held since before the prompt and the prompt has been seen. */
    private holds(input: number, button: DriveButton): boolean {
        return Global_Script.driveInput === input && (this.pressed === button || this.leanPhaseTime > HELD_COUNTS_AFTER);
    }

    /** In the air: points at the pedal to hold next, dark round it, the world standing still until it is pressed. */
    private prompt(button: string, text: string, phase: LeanPhase) {
        this.clear();
        this.present(button, text, true, true);
        this.freeze();
        this.setLeanPhase(phase);
    }

    /** The pedal is down: the darkness lifts and the car leans, at normal speed, measured from here. */
    private leaning() {
        this.lighten();
        this.host.freshAirPedal();
        if (!this.leanBegun) {
            this.leanFrom = this.host.pitch();
            this.letGo = 0;
        }
        this.leanBegun = true;
        this.setLeanPhase(this.leanPhase === 'back' ? 'leaningBack' : 'leaningFront');
    }

    private setLeanPhase(p: LeanPhase) {
        this.leanPhase = p;
        this.leanPhaseTime = 0;
    }

    /** Landed before leaning both ways: "Almost!", then JUMP again (or on after a few tries). */
    private leanMissed(s: Step) {
        this.tries++;
        if (this.tries >= MAX_TRIES) {
            this.nextAfter(false, 0.5);
            return;
        }
        this.praise(this.aboveBubble(), "Almost!\nTry again!");
        this.setLeanPhase('jump');
        this.placing = true;
        this.scheduleOnce(() => {
            this.placing = false;
            if (this.node.isValid && !this.finished) this.restartLean(s);
        }, 1.1);
    }

    /** Back to the start of the lean lesson: the JUMP prompt (dark and still once the car is on its wheels). */
    private restartLean(s: Step) {
        this.clear();
        this.present(s.target, s.text, false, false);
        this.setLeanPhase('jump');
    }

    /** Darkens round the current target (if not already). */
    private darken() {
        const b = this.targetBox;
        if (!this.spot && b) this.spot = this.dim(b.x, b.y, Math.max(b.w, b.h) * 0.62);
    }

    /** The world stops and waits for the tap. */
    private freeze() {
        WorldTime.want("tutorial", 0, 0.1);
    }

    /** The tap came: the darkness lifts and the world runs at normal speed straight away. */
    private lighten() {
        this.spot?.fadeOut();
        this.spot = null;
        WorldTime.release("tutorial", 0.05);
    }

    /** Puts this step's practice item ahead of the car. */
    private place(s: Step) {
        const placed = this.host?.spawnAhead(s.spawn, SPAWN_AHEAD);
        this.item = placed?.node ?? null;
        this.itemX = placed?.x ?? 0;
        if (!placed) this.nextAfter(false, 0.35);
    }

    /** A miss: says so, then puts another one ahead (or moves on after a few). */
    private again(text: string) {
        this.tries++;
        this.item = null;
        this.froze = false;
        this.lighten();
        if (this.tries >= MAX_TRIES) {
            this.nextAfter(false, 0.5);
            return;
        }
        this.placing = true;
        this.praise(this.aboveBubble(), text);
        this.scheduleOnce(() => {
            this.placing = false;
            if (this.node.isValid && !this.finished) this.place(STEPS[this.step]);
        }, 1.0);
    }

    /** Whether the player has done what this lesson asks. */
    private lessonDone(s: Step, dt: number): boolean {
        if (s.press === 'race') {
            if (Global_Script.driveInput === 1) {
                // Driving now: the darkness can go
                if (this.spot) {
                    this.spot.fadeOut();
                    this.spot = null;
                }
                this.held += dt;
            }
            return this.held >= (s.hold ?? 0);
        }
        if (s.press === 'brake') return this.pressed === 'brake' || Global_Script.driveInput === -1;
        return this.pressed === s.press;
    }

    /** Ends this step (praising the player for a lesson done) and starts the next one `gap` s later. */
    private nextAfter(praise: boolean, gap: number) {
        const at = this.aboveBubble();
        this.clear();
        WorldTime.release("tutorial", 0.05);
        if (STEPS[this.step]?.lean) this.host?.setLeanAssist(false);
        if (praise) this.praise(at);
        const next = this.step + 1;
        if (next >= STEPS.length) {
            this.finish();
            return;
        }
        this.step = next;
        this.wait = 999;
        this.scheduleOnce(() => this.show(next), gap);
    }

    private show(i: number) {
        if (!this.node.isValid || this.isOver?.()) return;
        const s = STEPS[i];
        this.step = i;
        this.held = 0;
        this.pressed = null;
        if (!this.present(s.target, s.text, s.press === 'race', s.dim === true)) {
            // Nothing to point at (a different HUD): skip it
            this.wait = 0;
            if (s.press) this.nextAfter(false, 0);
            return;
        }
        // The world waits for the tap (RACE: the car is standing still anyway; the box and the lean: in their own time)
        if (s.dim === true && s.freeze) this.freeze();

        Audio_Script.instance?.play("pop");
        this.wait = s.info ?? 0;
        this.tries = 0;
        this.placing = false;
        this.item = null;
        this.froze = false;
        this.still = 0;
        this.askedToDrive = false;
        if (s.spawn && this.host) this.place(s);
        if (s.lean && this.host) {
            this.host.setLeanAssist(true);
            this.setLeanPhase('jump');
        }
    }

    /**
     * Points at a HUD item: a ring round it, the hand on it (buttons, `hold` for press-and-hold) or the arrow
     * under it (things at the top), the tip in a bubble next to them, and (`dark`) the screen darkened round it.
     * False if there is no such item.
     */
    private present(targetName: string, text: string, hold: boolean, dark: boolean): boolean {
        const target = this.ui.getChildByName(targetName);
        if (!target) return false;
        const box = this.boxOf(target);
        this.targetBox = box;
        const half = view.getVisibleSize();
        const hw = half.width / 2, hh = half.height / 2;
        const below = box.y > 0;   // things at the top are pointed at from below

        if (dark) this.darken();

        this.ring = this.makeRing(box);
        // The hand taps the buttons; the arrow points out the things at the top
        this.hand = below ? this.makeArrow(box) : this.makeHand(box, hold);

        // The tip right by the hand or arrow (the holder sits at its point): just above the hand, which comes down
        // onto a button from above; beside the arrow under something at the top (keeping the middle of the screen,
        // where the car is, clear)
        this.bubble = this.makeBubble(text);
        const bt = this.bubble.getComponent(UITransform);
        const tip = this.hand.position;
        let bx: number, by: number;
        if (below) {
            const side = box.x > 80 ? -1 : 1;
            bx = tip.x + side * (this.arrowSize().w / 2 + 16 + bt.width / 2);
            by = tip.y - this.arrowSize().h * 0.6;
        } else {
            // Over the hand's body, which leans away from the screen edge
            bx = tip.x + (box.x > 0 ? -1 : 1) * this.handSize().w * 0.45;
            by = tip.y + this.handSize().h * 0.96 + 14 + bt.height / 2;
        }
        bx = Math.max(-hw + bt.width / 2 + 24, Math.min(hw - bt.width / 2 - 24, bx));
        this.bubble.setPosition(bx, Math.max(-hh + bt.height / 2 + 20, Math.min(hh - bt.height / 2 - 20, by)), 0);
        return true;
    }

    /**
     * Darkens the screen except a soft round hole of radius `r` round (x, y), under the hand and the bubble.
     * The hole picture is sized to the hole; plain dark edges cover the rest of the screen.
     */
    private dim(x: number, y: number, r: number): { fadeOut: () => void } {
        const node = new Node("Tutorial_Dim");
        node.layer = this.node.layer;
        node.addComponent(UITransform);
        this.ui.addChild(node);
        node.setSiblingIndex(this.node.getSiblingIndex());
        node.setPosition(x, y, 0);
        const size = r * 2 / FxTextures.HOLE, h = size / 2, far = 4000;
        const sprites: Sprite[] = [];
        // The hole, then above, below, left and right of it
        const parts: [SpriteFrame, number, number, number, number][] = [
            [FxTextures.spotlight(), 0, 0, size, size],
            [FxTextures.solid(), 0, h + far / 2, far * 2, far],
            [FxTextures.solid(), 0, -h - far / 2, far * 2, far],
            [FxTextures.solid(), -h - far / 2, 0, far, size],
            [FxTextures.solid(), h + far / 2, 0, far, size],
        ];
        for (const [frame, px, py, w, ht] of parts) {
            const n = new Node("Shade");
            n.layer = this.node.layer;
            n.addComponent(UITransform).setContentSize(w, ht);
            const sp = n.addComponent(Sprite);
            sp.sizeMode = Sprite.SizeMode.CUSTOM;
            sp.spriteFrame = frame;
            node.addChild(n);
            n.setPosition(px, py, 0);
            sprites.push(sp);
        }
        const state = { a: 0 };
        const paint = () => {
            for (const sp of sprites) if (sp.isValid) sp.color = new Color(8, 6, 28, Math.round(state.a));
        };
        paint();
        tween(state).to(0.4, { a: 150 }, { easing: 'quadOut', onUpdate: paint }).start();
        return {
            fadeOut: () => {
                if (!node.isValid) return;
                Tween.stopAllByTarget(state);
                tween(state).to(0.35, { a: 0 }, { onUpdate: paint }).call(() => { if (node.isValid) node.destroy(); }).start();
            },
        };
    }

    /** The target's centre and size in the UI node's space. */
    private boxOf(target: Node): { x: number; y: number; w: number; h: number } {
        const uiTr = this.ui.getComponent(UITransform);
        const b = target.getComponent(UITransform).getBoundingBoxToWorld();
        const a = uiTr.convertToNodeSpaceAR(new Vec3(b.xMin, b.yMin, 0));
        const c = uiTr.convertToNodeSpaceAR(new Vec3(b.xMax, b.yMax, 0));
        return { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2, w: Math.abs(c.x - a.x), h: Math.abs(c.y - a.y) };
    }

    /** A soft golden ring pulsing round the target. */
    private makeRing(box: { x: number; y: number; w: number; h: number }): Node {
        const n = new Node("Tutorial_Ring");
        n.layer = this.node.layer;
        const size = Math.max(box.w, box.h) * 1.35;
        n.addComponent(UITransform).setContentSize(size, size);
        const sp = n.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = FxTextures.ring();
        sp.customMaterial = FxTextures.additiveMaterial();
        sp.color = new Color(255, 226, 120, 255);
        this.node.addChild(n);
        n.setPosition(box.x, box.y, 0);
        const op = n.addComponent(UIOpacity);
        n.setScale(0.9, 0.9, 1);
        tween(n).repeatForever(tween(n)
            .to(0.7, { scale: new Vec3(1.15, 1.15, 1) }, { easing: 'sineOut' })
            .to(0.7, { scale: new Vec3(0.9, 0.9, 1) }, { easing: 'sineIn' })).start();
        tween(op).repeatForever(tween(op).to(0.7, { opacity: 120 }).to(0.7, { opacity: 255 })).start();
        return n;
    }

    /** How big the hint pictures are drawn. */
    private static readonly HAND_SCALE = 1.1;
    private static readonly ARROW_SCALE = 0.85;

    private handSize(): { w: number; h: number } {
        const o = this.handFrame?.originalSize;
        return o ? { w: o.width * Tutorial.HAND_SCALE, h: o.height * Tutorial.HAND_SCALE } : { w: 110, h: 130 };
    }

    private arrowSize(): { w: number; h: number } {
        const o = this.arrowFrame?.originalSize;
        return o ? { w: o.width * Tutorial.ARROW_SCALE, h: o.height * Tutorial.ARROW_SCALE } : { w: 76, h: 100 };
    }

    /** A hint picture in its own node, anchored at (ax, ay) of the picture. */
    private picture(frame: SpriteFrame, ax: number, ay: number, scale: number): Node {
        const n = new Node("Picture");
        n.layer = this.node.layer;
        const tr = n.addComponent(UITransform);
        tr.setAnchorPoint(ax, ay);
        tr.setContentSize(frame.originalSize.width * scale, frame.originalSize.height * scale);
        const sp = n.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.trim = false;
        sp.spriteFrame = frame;
        return n;
    }

    /** An empty node at (x, y) that fades in, for the hand or the arrow. */
    private holderAt(name: string, x: number, y: number): Node {
        const holder = new Node(name);
        holder.layer = this.node.layer;
        holder.addComponent(UITransform);
        this.node.addChild(holder);
        holder.setPosition(x, y, 0);
        const op = holder.addComponent(UIOpacity);
        op.opacity = 0;
        tween(op).to(0.25, { opacity: 255 }).start();
        return holder;
    }

    /**
     * The hint hand tapping (or for RACE, pressing and holding) the button again and again, a ripple at each
     * press. The buttons are near the bottom edge, so it comes down onto them from above (the picture, which
     * points up and left, flipped over): from the upper right for buttons on the left, the upper left on the right.
     */
    private makeHand(box: { x: number; y: number; w: number; h: number }, hold: boolean): Node {
        const tipX = box.x, tipY = box.y + box.h * 0.05;
        const holder = this.holderAt("Tutorial_Hand", tipX, tipY);
        holder.setScale(box.x > 0 ? -1 : 1, -1, 1);
        if (!this.handFrame) return holder;
        // The fingertip is the picture's top left corner
        const hand = this.picture(this.handFrame, 0.08, 0.96, Tutorial.HAND_SCALE);
        holder.addChild(hand);

        // Back along the arm, then pressed onto the button
        const away = new Vec3(26, -30, 0), on = new Vec3(0, 0, 0);
        hand.setPosition(away);
        const ripple = () => this.ripple(new Vec3(tipX, tipY, 0));
        tween(hand).repeatForever(tween(hand)
            .to(0.32, { position: on, scale: new Vec3(0.9, 0.9, 1) }, { easing: 'quadIn' })
            .call(ripple)
            .delay(hold ? 0.8 : 0.12)
            .to(0.3, { position: away, scale: new Vec3(1, 1, 1) }, { easing: 'quadOut' })
            .delay(0.35)).start();
        return holder;
    }

    /**
     * The hint arrow under something at the top of the screen, pointing up at it and bouncing. Off-centre (the
     * bar's fill, the star icon), away from the car in the middle.
     */
    private makeArrow(box: { x: number; y: number; w: number; h: number }): Node {
        const tipX = box.x + (box.x > 80 ? -0.25 : 0.25) * box.w, tipY = box.y - box.h * 0.32;
        const holder = this.holderAt("Tutorial_Arrow", tipX, tipY);
        if (!this.arrowFrame) return holder;
        // The picture points down with its tip at the bottom middle: turned over, the tip is on top
        const arrow = this.picture(this.arrowFrame, 0.5, 0, Tutorial.ARROW_SCALE);
        arrow.angle = 180;
        holder.addChild(arrow);
        const off = new Vec3(0, -22, 0), on = new Vec3(0, 0, 0);
        arrow.setPosition(off);
        tween(arrow).repeatForever(tween(arrow)
            .to(0.35, { position: on }, { easing: 'quadOut' })
            .to(0.35, { position: off }, { easing: 'quadIn' })).start();
        return holder;
    }

    /** A ring spreading out from the fingertip as it presses. */
    private ripple(at: Vec3) {
        if (!this.node.isValid) return;
        const fx = SpriteBurst.create(this.node, at);
        fx.add({ frame: FxTextures.ring(), glow: true, color: [255, 255, 255], alpha: 0.9, size: 30, endSize: 130, life: 0.45, fadeIn: 0.02, fadeOutFrom: 0.2 });
    }

    /** The tip in a white rounded bubble with a blue border, popping in. */
    private makeBubble(text: string): Node {
        const n = new Node("Tutorial_Bubble");
        n.layer = this.node.layer;
        const tr = n.addComponent(UITransform);
        this.node.addChild(n);

        const textNode = new Node("Text");
        textNode.layer = this.node.layer;
        textNode.addComponent(UITransform);
        const label = textNode.addComponent(Label);
        if (this.font) label.font = this.font;
        label.useSystemFont = this.useSystemFont;
        label.fontSize = 34;
        label.lineHeight = 42;
        label.string = text;
        label.color = TEXT_COLOR;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = Label.Overflow.NONE;
        label.updateRenderData(true);
        const ttr = textNode.getComponent(UITransform);
        const w = ttr.width + 64, h = ttr.height + 36;
        tr.setContentSize(w, h);

        const g = n.addComponent(Graphics);
        g.fillColor = new Color(0, 0, 0, 55);
        g.roundRect(-w / 2 + 4, -h / 2 - 7, w, h, 26);
        g.fill();
        g.fillColor = BORDER_COLOR;
        g.roundRect(-w / 2 - 5, -h / 2 - 5, w + 10, h + 10, 30);
        g.fill();
        g.fillColor = new Color(255, 255, 255, 255);
        g.roundRect(-w / 2, -h / 2, w, h, 25);
        g.fill();
        n.addChild(textNode);

        n.setScale(0.3, 0.3, 1);
        tween(n).to(0.35, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' })
            .call(() => {
                // A gentle bob while it waits
                tween(n).repeatForever(tween(n)
                    .to(0.9, { scale: new Vec3(1.03, 1.03, 1) }, { easing: 'sineInOut' })
                    .to(0.9, { scale: new Vec3(1, 1, 1) }, { easing: 'sineInOut' })).start();
            })
            .start();
        return n;
    }

    /** "Great!" popping up where the tip was, with a few sparkles and a chime. */
    private praise(at: Vec3, oops: string = null) {
        const n = new Node("Tutorial_Praise");
        n.layer = this.node.layer;
        n.addComponent(UITransform);
        this.node.addChild(n);
        n.setPosition(at);
        const label = n.addComponent(Label);
        if (this.font) label.font = this.font;
        label.useSystemFont = this.useSystemFont;
        label.fontSize = 58;
        label.lineHeight = 66;
        label.string = oops ?? PRAISE[Math.min(PRAISE.length - 1, Math.max(0, this.step))];
        label.color = oops ? new Color(255, 150, 110, 255) : new Color(255, 222, 90, 255);
        label.enableOutline = true;
        label.outlineColor = oops ? new Color(120, 30, 20, 255) : new Color(122, 58, 8, 255);
        if (oops) {
            label.fontSize = 44;
            label.lineHeight = 52;
        }
        label.outlineWidth = 5;
        const op = n.addComponent(UIOpacity);
        n.setScale(0.4, 0.4, 1);
        tween(n).to(0.3, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' })
            .by(0.6, { position: new Vec3(0, 40, 0) }).start();
        tween(op).delay(oops ? 1.0 : 0.6).to(0.3, { opacity: 0 }).call(() => n.destroy()).start();
        if (oops) {
            Audio_Script.instance?.play("pop");
            return;
        }

        const fx = SpriteBurst.create(this.node, at);
        for (let i = 0; i < 14; i++) {
            const a = (i / 14) * Math.PI * 2, v = 160 + Math.random() * 120;
            fx.add({
                frame: FxTextures.flare(), glow: true,
                color: ([[255, 236, 160], [255, 255, 255], [170, 225, 255]] as RGB[])[i % 3],
                vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 2.5,
                size: 26 + Math.random() * 14, endSize: 4, rot: Math.random() * 45, spin: 90,
                life: 0.6 + Math.random() * 0.2, fadeIn: 0.05, fadeOutFrom: 0.4,
            });
        }
        Audio_Script.instance?.play("dingdingzi01", false, 0.7);
    }

    /** Takes away this step's hand, ring, bubble and darkness. */
    private clear() {
        this.spot?.fadeOut();
        this.spot = null;
        for (const n of [this.hand, this.ring, this.bubble]) {
            if (!n?.isValid) continue;
            Tween.stopAllByTarget(n);
            n.children.forEach(c => Tween.stopAllByTarget(c));
            const op = n.getComponent(UIOpacity) ?? n.addComponent(UIOpacity);
            Tween.stopAllByTarget(op);
            tween(op).to(0.2, { opacity: 0 }).call(() => n.destroy()).start();
        }
        this.hand = this.ring = this.bubble = null;
    }

    /** All done: "LET'S GO!", saved so it never shows again. */
    private finish() {
        this.finished = true;
        Tutorial.markDone();
        // Now the level itself
        this.host?.endTutorial();
        Global_Script.onDriveButton = null;
        this.scheduleOnce(() => {
            if (!this.node.isValid) return;
            const tr = this.ui.getComponent(UITransform);
            Celebration.title(this.ui, tr.convertToWorldSpaceAR(new Vec3(0, 60, 0)), "LET'S GO!");
        }, 0.4);
        this.scheduleOnce(() => this.node.destroy(), 3);
    }
}
