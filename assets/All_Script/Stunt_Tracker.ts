import { Color, Font, Label, Node, Tween, tween, UIOpacity, Vec3 } from 'cc';
import { Audio_Script } from './Audio_Script';

/**
 * Tracks flips and air time during a level and shows them on screen:
 *  - "Back Flip!" / "Front Flip!" (Double, Triple, x4...) as soon as a full turn is completed,
 *    however it happened: in the air, rolling over on the ground, or ending in a crash.
 *  - A live "Air Time" counter that appears once the car has been airborne for a while (not on
 *    little jumps), counts up, then pops on landing (long flights) or fades away.
 *  - A "Flips: N" counter under the star counter, shown after the first flip.
 *
 * Nothing is tracked until the car has settled on its wheels, so the drop (and bounce) at the start
 * of a level doesn't count. Only the player's own turning counts towards a flip: not the game rolling the car
 * back onto its wheels (or its recovery hop), nor it levelling the car in the air. The recovery hop's air time
 * doesn't count either.
 *
 * TerrainManager calls update() every frame.
 */
export class StuntTracker {
    /** The air time label only appears once the car has been airborne this long (seconds), so little jumps
     *  show nothing. It then shows the real time in the air and keeps counting. */
    airTimeShowAfter = 0.8;
    /** Flights at least this long (seconds) get a pop on landing; shorter ones just fade out. */
    minAirTimeToShow = 1.0;
    /** How far short of a full turn (degrees) already counts as a flip. */
    flipTolerance = 40;
    /** How far from level with the ground (degrees) still counts as sitting on the wheels. */
    goodLandingDeg = 50;
    /** Seconds sitting level on the wheels before the rotation count starts again from zero. */
    settleTime = 0.25;
    /** At the start of a level: seconds the car must sit on its wheels before anything is tracked
     *  (skips the drop and the bounce after it). */
    startSettleTime = 0.5;

    flipCount = 0;
    bestAirTime = 0;

    private started = false;
    private startSettle = 0;
    private lastAngle = 0;
    private rotation = 0;
    private turnSkipped = false;
    private flipsThisRun = 0;
    private onWheelsTime = 0;

    private wasAirborne = false;
    private flightCounts = true;
    private airTime = 0;

    private popupParent: Node;
    private font: Font | null;
    private useSystemFont: boolean;
    private counterLabel: Label | null = null;
    private flipPopup: Node | null = null;
    private airNode: Node | null = null;
    private airLabel: Label | null = null;
    private airOpacity: UIOpacity | null = null;
    private airFinishing = false;

    private static readonly FLIP_Y = 150;
    private static readonly AIR_Y = 92;

    /**
     * @param popupParent   UI node the labels are added to (centre of the screen is 0,0)
     * @param styleFrom     a label whose font is reused, so the labels match the game's HUD
     * @param counterParent node the "Flips" counter is placed under (e.g. the star counter)
     */
    constructor(popupParent: Node, styleFrom: Label | null, counterParent: Node | null) {
        this.popupParent = popupParent;
        this.font = styleFrom ? styleFrom.font : null;
        this.useSystemFont = styleFrom ? styleFrom.useSystemFont : true;

        if (counterParent) {
            const node = this.createLabel(counterParent, "Flips: 0", 28, Color.WHITE, new Color(0, 143, 255, 255));
            node.setPosition(0, -48, 0);
            node.active = false; // shown after the first flip
            this.counterLabel = node.getComponent(Label);
        }
        // Made now and kept: making words on screen takes a phone long enough to make the car jerk
        this.flipPopup = this.createPopup(54);
        this.praisePopup = this.createPopup(58);
        this.airNode = this.createLabel(this.popupParent, "Air Time 0.8s", 40, Color.WHITE, new Color(0, 143, 255, 255));
        this.airLabel = this.airNode.getComponent(Label);
        this.airOpacity = this.airNode.addComponent(UIOpacity);
        this.airNode.active = false;
    }

    /** Gold words, hidden until shown. */
    private createPopup(size: number): Node {
        const node = this.createLabel(this.popupParent, "Back Flip!", size, new Color(255, 225, 77, 255), new Color(255, 122, 0, 255));
        node.addComponent(UIOpacity);
        node.active = false;
        return node;
    }

    /**
     * @param airborne  true while neither the wheels nor the body touch the ground
     * @param angleDeg  car body angle (-180..180, positive = nose up)
     * @param onWheels  true while the wheels touch the ground and the car is roughly level with it
     * @param assisted  true during the automatic recovery hop (its air time doesn't count)
     * @param levelling true while the game itself turns the car (righting it, levelling it in the air): that
     *                  turning doesn't count towards a flip
     */
    update(dt: number, airborne: boolean, angleDeg: number, onWheels: boolean, assisted: boolean, levelling = false) {
        // Ignore the drop at the start of the level, and the bounce after it
        if (!this.started) {
            this.startSettle = onWheels ? this.startSettle + dt : 0;
            if (this.startSettle >= this.startSettleTime) {
                this.started = true;
                this.lastAngle = angleDeg;
            }
            this.wasAirborne = airborne;
            return;
        }

        this.trackFlips(dt, angleDeg, onWheels, levelling);
        this.trackAirTime(dt, airborne, assisted);
    }

    /** The car was set down somewhere else, upright: the jump in its angle isn't a turn. */
    skipTurn() {
        this.turnSkipped = true;
    }

    private trackFlips(dt: number, angleDeg: number, onWheels: boolean, levelling: boolean) {
        const delta = this.wrapDeg(angleDeg - this.lastAngle);
        this.lastAngle = angleDeg;
        // Only the player's own turning counts: not the game rolling an upside-down car back onto its wheels or
        // levelling it in the air (that would finish a flip the player only got part way round), nor the car
        // being set down upright elsewhere
        if (this.turnSkipped) {
            this.turnSkipped = false;
            this.rotation = 0;
        } else if (!levelling) {
            this.rotation += delta;
        }

        // Once the car sits level on its wheels for a moment, start counting from zero again
        if (onWheels) {
            this.onWheelsTime += dt;
            if (this.onWheelsTime >= this.settleTime) {
                this.rotation = 0;
                this.flipsThisRun = 0;
            }
        } else {
            this.onWheelsTime = 0;
        }

        const flips = Math.floor((Math.abs(this.rotation) + this.flipTolerance) / 360);
        if (flips > this.flipsThisRun) {
            this.flipCount += flips - this.flipsThisRun;
            this.flipsThisRun = flips;

            const kind = this.rotation > 0 ? "Back Flip" : "Front Flip";
            const text = flips === 1 ? `${kind}!` : flips === 2 ? `Double ${kind}!` : flips === 3 ? `Triple ${kind}!` : `${kind} x${flips}!`;
            this.showFlipPopup(text);
            this.updateCounter();
            Audio_Script.instance.play("effect_clap");
            Audio_Script.instance.oneShot("fx_flip", 0.8);
        }
    }

    private trackAirTime(dt: number, airborne: boolean, assisted: boolean) {
        if (airborne) {
            if (!this.wasAirborne) {
                // Take-off: start counting from zero
                this.flightCounts = !assisted;
                this.airTime = 0;
                if (this.flightCounts) this.startAirCounter();
            } else {
                this.airTime += dt;
            }

            // Hidden on little jumps; fades in quickly once the flight is long enough
            if (this.flightCounts && this.airTime >= this.airTimeShowAfter && this.airLabel && this.airLabel.isValid) {
                const text = `Air Time ${this.airTime.toFixed(1)}s`;
                if (this.airLabel.string !== text) this.airLabel.string = text;
                if (!this.airNode.active) this.airNode.active = true;
                const fade = Math.max(0, Math.min(1, (this.airTime - this.airTimeShowAfter) / 0.15));
                this.airOpacity.opacity = Math.round(255 * fade);
            }
        } else if (this.wasAirborne && this.flightCounts) {
            this.finishAirCounter();
        }

        this.wasAirborne = airborne;
    }

    private startAirCounter() {
        if (!this.airNode || !this.airNode.isValid) return;

        Tween.stopAllByTarget(this.airNode);
        Tween.stopAllByTarget(this.airOpacity);
        this.airFinishing = false;
        // (Shown once the flight is long enough: see trackAirTime)
        this.airNode.active = false;
        this.airNode.setPosition(0, StuntTracker.AIR_Y, 0);
        this.airNode.setScale(1, 1, 1);
        this.airOpacity.opacity = 0;
    }

    /** Landing: pop and hold long flights, quietly fade short ones. */
    private finishAirCounter() {
        if (!this.airNode || !this.airNode.isValid || this.airFinishing || !this.airNode.active) return;
        this.airFinishing = true;

        const node = this.airNode;
        const opacity = this.airOpacity;
        const hide = () => { if (node.isValid) node.active = false; this.airFinishing = false; };

        if (this.airTime >= this.minAirTimeToShow) {
            this.bestAirTime = Math.max(this.bestAirTime, this.airTime);
            opacity.opacity = 255;
            Audio_Script.instance.play("Entry_Pop");

            tween(node)
                .to(0.12, { scale: new Vec3(1.25, 1.25, 1) })
                .to(0.2, { scale: new Vec3(1, 1, 1) }, { easing: "backOut" })
                .delay(0.9)
                .to(0.45, { position: new Vec3(0, StuntTracker.AIR_Y + 40, 0) }, { easing: "sineIn" })
                .call(hide)
                .start();
            tween(opacity).delay(1.22).to(0.45, { opacity: 0 }).start();
        } else {
            tween(opacity).to(0.15, { opacity: 0 }).call(hide).start();
        }
    }

    private updateCounter() {
        if (!this.counterLabel || !this.counterLabel.isValid) return;

        const node = this.counterLabel.node;
        node.active = true;
        this.counterLabel.string = `Flips: ${this.flipCount}`;

        Tween.stopAllByTarget(node);
        node.setScale(1, 1, 1);
        tween(node)
            .to(0.12, { scale: new Vec3(1.3, 1.3, 1) })
            .to(0.2, { scale: new Vec3(1, 1, 1) }, { easing: "backOut" })
            .start();
    }

    /** Pops the flip label in below the progress bar (replacing the previous one), holds it, then floats it up and fades it. */
    private showFlipPopup(text: string) {
        const y = StuntTracker.FLIP_Y, node = this.flipPopup;
        const opacity = this.startPopup(node, text, y);
        if (!opacity) return;

        tween(node)
            .to(0.25, { scale: new Vec3(1, 1, 1) }, { easing: "backOut" })
            .delay(1.0)
            .to(0.45, { position: new Vec3(0, y + 40, 0) }, { easing: "sineIn" })
            .call(() => { if (node.isValid) node.active = false; })
            .start();
        tween(opacity).delay(1.25).to(0.45, { opacity: 0 }).start();
    }

    /** Puts new words on a popup (whatever it was showing stops), tiny and ready to pop in. */
    private startPopup(node: Node | null, text: string, y: number): UIOpacity | null {
        if (!node || !node.isValid) return null;
        const opacity = node.getComponent(UIOpacity);
        Tween.stopAllByTarget(node);
        Tween.stopAllByTarget(opacity);
        node.getComponent(Label).string = text;
        node.setPosition(0, y, 0);
        node.setScale(0, 0, 1);
        opacity.opacity = 255;
        node.active = true;
        return opacity;
    }

    private praisePopup: Node | null = null;
    /** Where praise shows: under the car (the flip and air time labels are above it). */
    static PRAISE_Y = -200;

    /** Praise (e.g. clearing a Beach trench): big gold words popping in under the car, then floating up and fading
     *  (after `hold` seconds). */
    showPraise(text: string, hold = 0.9) {
        const y = StuntTracker.PRAISE_Y, node = this.praisePopup;
        const opacity = this.startPopup(node, text, y);
        if (!opacity) return;
        tween(node)
            .to(0.25, { scale: new Vec3(1.15, 1.15, 1) }, { easing: "backOut" })
            .to(0.12, { scale: new Vec3(1, 1, 1) })
            .delay(hold)
            .to(0.45, { position: new Vec3(0, y + 40, 0) }, { easing: "sineIn" })
            .call(() => { if (node.isValid) node.active = false; })
            .start();
        tween(opacity).delay(hold + 0.37).to(0.45, { opacity: 0 }).start();
    }

    private createLabel(parent: Node, text: string, size: number, color: Color, outline: Color): Node {
        const node = new Node("Stunt_Label");
        node.layer = parent.layer;
        parent.addChild(node);

        const label = node.addComponent(Label);
        if (this.font) label.font = this.font;
        label.useSystemFont = this.useSystemFont;
        label.fontSize = size;
        label.lineHeight = size + 8;
        label.string = text;
        label.color = color;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = Label.Overflow.NONE;
        label.enableOutline = true;
        label.outlineColor = outline;
        label.outlineWidth = 3;
        return node;
    }

    private wrapDeg(deg: number): number {
        deg = deg % 360;
        if (deg > 180) deg -= 360;
        if (deg < -180) deg += 360;
        return deg;
    }
}
