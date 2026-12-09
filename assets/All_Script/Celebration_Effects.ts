import { _decorator, Component, Node, Graphics, Color, Vec3, UITransform, UIOpacity, Label, Sprite, SpriteFrame, Mask, Rect, view, tween, Tween, sp, Animation } from 'cc';
import { HitBurst, RGB } from './Hit_Effects';
import { RainCloudFx } from './Rain_Cloud_Effect';
import { SpriteBurst } from './Sprite_Burst';
import { FxTextures } from './Fx_Textures';
import { Audio_Script } from './Audio_Script';
import { Global_Script } from './Global_Script';
const { ccclass } = _decorator;

/**
 * Level complete party: confetti (cannons and rain), fireworks and a screen flash, all drawn in code.
 * Everything here works in a screen-sized UI node's space (origin in the middle of the screen).
 */

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];

/** Bright party colours: confetti and fireworks. */
const PARTY: RGB[] = [
    [255, 70, 110],  // pink
    [255, 200, 40],  // yellow
    [60, 200, 255],  // sky blue
    [110, 220, 80],  // green
    [190, 110, 255], // purple
    [255, 140, 40],  // orange
];

/** The visible screen, in UI units: half width and half height. */
function halfScreen(): { w: number; h: number } {
    const size = view.getVisibleSize();
    return { w: size.width / 2, h: size.height / 2 };
}

interface Confetto {
    x: number; y: number; vx: number; vy: number;
    rot: number; spin: number;
    /** Turning over in the air (fakes the paper flipping in 3D). */
    flip: number; flipSpeed: number;
    sway: number; swaySpeed: number; swayAmount: number;
    w: number; h: number;
    color: number;
    round: boolean;
    age: number; life: number;
}

/**
 * Paper confetti: little rectangles (and a few dots) that burst out, then flutter, sway and tumble down,
 * flashing a darker side as they flip over.
 */
@ccclass('ConfettiFx')
export class ConfettiFx extends Component {
    private pieces: Confetto[] = [];
    private gfx: Graphics = null;
    private readonly tmpColor = new Color();
    private rainLeft = 0;
    private rainRate = 0;
    private rainCarry = 0;

    static create(parent: Node): ConfettiFx {
        const node = new Node('Confetti');
        node.layer = parent.layer;
        node.addComponent(UITransform);
        parent.addChild(node);
        const fx = node.addComponent(ConfettiFx);
        fx.gfx = node.addComponent(Graphics);
        return fx;
    }

    /** A burst from (x, y) towards `angleDeg` (0 = right, 90 = up), fanned out by `spreadDeg`. */
    cannon(x: number, y: number, angleDeg: number, spreadDeg: number, count: number, speedMin: number, speedMax: number) {
        for (let i = 0; i < count; i++) {
            const ang = (angleDeg + rand(-spreadDeg, spreadDeg) / 2) * Math.PI / 180;
            const speed = rand(speedMin, speedMax);
            this.addPiece(x + rand(-10, 10), y + rand(-10, 10), Math.cos(ang) * speed, Math.sin(ang) * speed);
        }
    }

    /** Confetti falling from the top of the screen for `seconds`, `perSecond` pieces a second. */
    rain(seconds: number, perSecond: number) {
        this.rainLeft = seconds;
        this.rainRate = perSecond;
    }

    private addPiece(x: number, y: number, vx: number, vy: number) {
        const round = Math.random() < 0.15;
        const w = round ? rand(9, 12) : rand(10, 15);
        this.pieces.push({
            x, y, vx, vy,
            rot: rand(0, Math.PI * 2), spin: rand(-7, 7),
            flip: rand(0, Math.PI * 2), flipSpeed: rand(7, 15),
            sway: rand(0, Math.PI * 2), swaySpeed: rand(3, 6), swayAmount: rand(30, 70),
            w, h: round ? w : w * rand(1.5, 2.1),
            color: Math.floor(Math.random() * PARTY.length),
            round, age: 0, life: rand(4.5, 6.5),
        });
    }

    update(dt: number) {
        const half = halfScreen();
        if (this.rainLeft > 0) {
            this.rainLeft -= dt;
            this.rainCarry += this.rainRate * dt;
            while (this.rainCarry >= 1) {
                this.rainCarry -= 1;
                this.addPiece(rand(-half.w, half.w), half.h + rand(10, 40), rand(-40, 40), rand(-160, -60));
            }
        }

        const drag = Math.exp(-2.3 * dt);
        const bottom = -half.h - 30;
        this.pieces = this.pieces.filter(p => {
            p.age += dt;
            p.vx *= drag;
            p.vy = p.vy * drag - 720 * dt;
            p.sway += p.swaySpeed * dt;
            p.x += (p.vx + Math.sin(p.sway) * p.swayAmount) * dt;
            p.y += p.vy * dt;
            p.rot += p.spin * dt;
            p.flip += p.flipSpeed * dt;
            return p.age < p.life && p.y > bottom;
        });

        this.draw();
        if (this.pieces.length === 0 && this.rainLeft <= 0) this.node.destroy();
    }

    /** One fill per colour and side, so hundreds of pieces cost a handful of draw steps. */
    private draw() {
        const g = this.gfx;
        g.clear();
        for (let c = 0; c < PARTY.length; c++) {
            for (const backSide of [false, true]) {
                let any = false;
                for (const p of this.pieces) {
                    if (p.color !== c) continue;
                    const turn = Math.cos(p.flip);
                    if ((turn < 0) !== backSide) continue;
                    any = true;
                    if (p.round) {
                        g.circle(p.x, p.y, p.w * 0.5 * (0.35 + 0.65 * Math.abs(turn)));
                        continue;
                    }
                    // A rectangle squeezed by the flip, then turned
                    const hw = p.w * 0.5 * Math.max(0.12, Math.abs(turn)), hh = p.h * 0.5;
                    const cs = Math.cos(p.rot), sn = Math.sin(p.rot);
                    g.moveTo(p.x + (-hw * cs - -hh * sn), p.y + (-hw * sn + -hh * cs));
                    g.lineTo(p.x + (hw * cs - -hh * sn), p.y + (hw * sn + -hh * cs));
                    g.lineTo(p.x + (hw * cs - hh * sn), p.y + (hw * sn + hh * cs));
                    g.lineTo(p.x + (-hw * cs - hh * sn), p.y + (-hw * sn + hh * cs));
                    g.close();
                }
                if (!any) continue;
                const [r, gr, b] = PARTY[c];
                const k = backSide ? 0.68 : 1;
                this.tmpColor.set(Math.round(r * k), Math.round(gr * k), Math.round(b * k), 255);
                g.fillColor = this.tmpColor;
                g.fill();
            }
        }
    }
}

export class Celebration {

    /**
     * Gently scales a button in and out forever. Pauses while it is held, so it doesn't fight the button's own
     * press animation.
     */
    static pulse(node: Node, amount = 1.1, period = 0.9) {
        if (!node?.isValid) return;
        let loop: Tween<Node> = null;
        const start = () => {
            loop?.stop();
            loop = tween(node)
                .to(period / 2, { scale: new Vec3(amount, amount, 1) }, { easing: 'sineInOut' })
                .to(period / 2, { scale: new Vec3(1, 1, 1) }, { easing: 'sineInOut' })
                .union()
                .repeatForever()
                .start();
        };
        const stop = () => { loop?.stop(); loop = null; };
        node.on(Node.EventType.TOUCH_START, stop);
        node.on(Node.EventType.TOUCH_END, () => tween(node).delay(0.15).call(start).start());
        node.on(Node.EventType.TOUCH_CANCEL, () => tween(node).delay(0.15).call(start).start());
        start();
    }

    /** Level failed, at the finish: a sad rain cloud over the car (in its space), with one lightning strike. */
    /** Sounds of the failed-level weather, kept playing from the finish line into the popup. */
    static readonly WEATHER_SOUNDS = ["Rain", "Thunder_1", "Thunder_2"];

    /** Rain pattering, looped (stopped when the level is left: TerrainManager.onDestroy). Already raining:
     *  just the volume changes, so the rain carries on without a restart. */
    static startRainSound(volume: number) {
        const audio = Audio_Script.instance;
        if (!audio || audio.isMute) return;
        const rain = audio.audioSourceMap.get("Rain");
        if (rain?.playing) rain.volume = Global_Script.Sound * volume;
        else audio.play("Rain", true, volume);
    }

    /** Stops the rain and any thunder still rolling (leaving the level). */
    static stopWeatherSounds() {
        Celebration.WEATHER_SOUNDS.forEach(name => Audio_Script.instance?.stop(name));
    }

    /** A thunderclap: close and cracking, or a distant rumble. */
    static thunderSound(close: boolean, volume = 1) {
        Audio_Script.instance?.play(close ? "Thunder_1" : "Thunder_2", false, volume);
    }

    /**
     * Level failed, at the finish: three sad rain clouds over the car (in its space), the middle one higher
     * and raining on the car, the side ones on the ground around it. Rain sound, and one lightning strike with
     * a thunderclap.
     */
    /** Height above the car of the middle finish-line cloud (the highest). */
    private static readonly FAIL_CLOUD_Y = 234;

    /** Top of the finish-line rain clouds (the level's space) for a car at carY: the camera keeps it in view. */
    static failCloudsTop(carY: number): number {
        // The cloud picture is 307 px tall; its cloud reaches about 42% of that above its middle
        return carY + Celebration.FAIL_CLOUD_Y + 307 * RainCloudFx.ART_SCALE * 0.42;
    }

    static failClouds(parent: Node, carPos: Vec3, art: SpriteFrame = null, floorAt: (x: number) => number | null = null) {
        const roof = 70, ground = -65;
        // The cloud picture's clouds are all the same size (RainCloudFx.ART_SCALE), so they're spread a bit wider
        const middleY = Celebration.FAIL_CLOUD_Y, sideY = art ? 197 : 205, apart = art ? 250 : 180;
        const middle = RainCloudFx.create(parent, new Vec3(carPos.x, carPos.y + middleY, 0), 210, middleY - roof, 2.6, 45, art);
        middle.floorAt = floorAt;
        middle.strike(0.75);
        middle.onStrike = () => Celebration.thunderSound(true);
        [-1, 1].forEach((side, i) => {
            const fx = RainCloudFx.create(parent, new Vec3(carPos.x + side * apart, carPos.y + sideY, 0), 160, sideY - ground, 2.6, 32, art);
            fx.floorAt = floorAt;
            fx.startAfter(0.15 + i * 0.15);
        });
        Celebration.startRainSound(0.55);
    }

    /**
     * Level failed popup: six sad clouds, three a side. They are sized and spaced from the actual room beside
     * the popup so neighbours always overlap (no gaps, whatever the screen's shape), and set at staggered
     * heights, not in one line. Rain sound; now and then a flash of lightning with thunder.
     */
    static failPopupClouds(parent: Node, behind: number, art: SpriteFrame = null) {
        const half = halfScreen();
        const popupHalf = 290;
        const PER_SIDE = 3;
        // From a little behind the popup's corner to just past the screen edge
        const inner = popupHalf - 70;
        const outer = half.w + 30;
        const step = (outer - inner) / PER_SIDE;
        // A cloud is about as wide as its size; 1.3 steps wide makes neighbours overlap by about a third
        const w = Math.min(240, Math.max(140, step * 1.3));
        // Heights (share of half the screen), inner to outer: up and down, a different pattern on each side
        const heights = { [-1]: [0.68, 0.5, 0.74], [1]: [0.52, 0.72, 0.56] } as { [side: number]: number[] };
        let n = 0;
        // Picture clouds (RainCloudFx.ART_SCALE): spread from just past the popup's corner out to the screen edge,
        // overlapping a little, a touch lower so the tops stay on screen
        const artW = art ? art.originalSize.width * RainCloudFx.ART_SCALE * 0.8 : 0;
        const artStep = art ? Math.max(artW * 0.34, (outer - (popupHalf - 40) - artW * 0.5) / (PER_SIDE - 1)) : 0;
        for (const side of [-1, 1]) {
            for (let i = 0; i < PER_SIDE; i++) {
                const x = art
                    ? side * (popupHalf - 40 + artW * 0.25 + i * artStep + rand(-12, 12))
                    : side * (inner + step * (i + 0.5) + rand(-0.08, 0.08) * step);
                let y = half.h * ((art ? heights[side][i] + 0.04 : heights[side][i]) + rand(-0.025, 0.025));
                // ...but never so high that the top of the picture's cloud goes off the screen
                if (art) y = Math.min(y, half.h - art.originalSize.height * RainCloudFx.ART_SCALE * 0.4);
                const size = w * rand(0.92, 1.08);
                const fx = RainCloudFx.create(parent, new Vec3(x, y, 0), size, y + half.h + 20, Infinity, Math.round(size / 6), art);
                fx.node.setSiblingIndex(behind);
                fx.startAfter(n * 0.12 + rand(0, 0.08));
                // About one strike every 3.5 s across all six clouds, alternating close and distant thunder
                const first = 1.0 + n * 3.5 + rand(0, 0.8);
                for (let k = 0; k < 10; k++) fx.strike(first + k * 21 + rand(0, 2));
                const close = n % 2 === 0;
                fx.onStrike = () => Celebration.thunderSound(close, close ? 0.75 : 0.9);
                n++;
            }
        }
        Celebration.startRainSound(0.45);
    }

    /**
     * A locked car or theme being unlocked, calm and premium:
     * 1. The screen dims softly; the padlock and price fade away
     * 2. The grey silhouette fills with colour from the bottom up, as if being painted, a glowing edge and
     *    glitter running along the paint line
     * 3. A glossy light sweeps across it (only over the art itself), and a soft glow pulses behind
     * 4. Twinkles trace its outline from the bottom round to the top, where they meet in a sparkle
     * 5. A big "UNLOCKED!" title fades in above it, a glint gliding across the letters, then fades away
     * grey / colour: the card's locked and unlocked art. `finish` runs once the colour is fully on (the screen's
     * own tidying); `done` at the very end (~4 s).
     */
    static unlockReveal(screen: Node, card: Node, grey: Node, colour: Node, finish: () => void, done: () => void, sound = "") {
        const later = (fn: () => void, delay: number) => tween(screen).delay(delay).call(fn).start();
        const art = Celebration.artBounds(card);
        const s = Math.max(art.width, art.height) / 300;
        const screenTr = screen.getComponent(UITransform);
        const center = new Vec3(art.center.x, art.center.y, 0);
        const greyTr = grey.getComponent(UITransform);
        const greyW = greyTr.width * Math.abs(grey.scale.x), greyH = greyTr.height * Math.abs(grey.scale.y);
        // The grey art's bottom middle, in the card (its anchor can be anywhere)
        const base = new Vec3(
            grey.position.x + greyW * (0.5 - greyTr.anchorX),
            grey.position.y - greyH * greyTr.anchorY,
            0,
        );
        Tween.stopAllByTarget(card);

        // 1. Soft dim; padlock and price fade away
        const spot = Celebration.spotlight(screen, screenTr ? screenTr.convertToNodeSpaceAR(center, new Vec3()) : center,
            Math.hypot(art.width, art.height) * 0.55 + 30, 95);
        for (const name of ["Lock", "Price_Label"]) {
            const n = card.getChildByName(name);
            if (!n?.active) continue;
            const op = n.getComponent(UIOpacity) ?? n.addComponent(UIOpacity);
            const sc = n.scale.clone();
            tween(n).to(0.35, { scale: new Vec3(sc.x * 0.6, sc.y * 0.6, 1) }, { easing: 'quadIn' })
                .call(() => { n.active = false; n.setScale(sc); op.opacity = 255; }).start();
            tween(op).to(0.3, { opacity: 0 }).start();
        }

        // 2. Paint the colour in from the bottom. The colour art sits in a rectangle mask that grows upwards from
        // the bottom, and the grey art in one that starts at the paint line and goes up: so below the line only
        // colour shows and above it only grey (the two pictures don't line up exactly, so they mustn't overlap).
        const toWorld = card.getComponent(UITransform);
        const colourIndex = colour.getSiblingIndex();
        const greyIndex = grey.getSiblingIndex();
        // Exactly where both pictures sit, to put them back precisely afterwards
        const homes = [grey, colour].map(n => ({ n, pos: n.position.clone(), scale: n.scale.clone(), angle: n.angle }));
        // Some art animates its own position (e.g. Undersea). Inside the mask that would happen in the mask's
        // space and move the art, so its animation is switched off (before it can start) until the paint is done
        const ownAnim = colour.getComponent(Animation);
        const animWasOn = !!ownAnim?.enabled;
        if (ownAnim) ownAnim.enabled = false;
        colour.active = true;
        // The paint covers both pictures, top to bottom and side to side (card space)
        const span = Celebration.localBounds(card, [grey, colour]);
        const spanW = span.width * 1.3;
        const bottom = span.y - 4;
        const height = span.height + 8;
        base.set(span.center.x, bottom, 0);

        const makeMask = (name: string) => {
            const n = new Node(name);
            n.layer = card.layer;
            const tr = n.addComponent(UITransform);
            tr.setAnchorPoint(0.5, 0);
            n.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
            return { n, tr };
        };
        const fillMask = makeMask("Paint_Fill");
        const greyMask = makeMask("Paint_Grey");
        // Each picture goes into its mask at exactly the same place in the card (the masks sit at `base`, unscaled
        // and unturned, so that's the picture's own position minus base). Set directly rather than "keep the
        // screen position": a picture that was hidden until now can have a stale screen position.
        const [greyHomeInCard, colourHomeInCard] = homes;
        card.insertChild(greyMask.n, greyIndex);
        greyMask.n.setPosition(base);
        grey.setParent(greyMask.n, false);
        grey.setPosition(greyHomeInCard.pos.x - base.x, greyHomeInCard.pos.y - base.y, greyHomeInCard.pos.z);
        card.insertChild(fillMask.n, colour.getSiblingIndex());
        fillMask.n.setPosition(base);
        colour.setParent(fillMask.n, false);
        colour.setPosition(colourHomeInCard.pos.x - base.x, colourHomeInCard.pos.y - base.y, colourHomeInCard.pos.z);
        const fill = fillMask.n, fillTr = fillMask.tr;
        const greyHome = grey.position.clone(); // inside its mask, with the mask at the bottom
        const setPaint = (h: number) => {
            fillTr.setContentSize(spanW, h);
            fill.setPosition(base);
            // The grey's mask starts at the paint line; the grey itself is moved back down by as much, so it
            // stays exactly where it was on screen
            greyMask.tr.setContentSize(spanW, Math.max(0, height - h));
            greyMask.n.setPosition(base.x, base.y + h, 0);
            grey.setPosition(greyHome.x, greyHome.y - h, greyHome.z);
        };
        setPaint(0);

        // The paint line: a soft glowing edge across the art, moving up with the colour
        const edge = new Node("Paint_Edge");
        edge.layer = card.layer;
        edge.addComponent(UITransform).setContentSize(span.width * 1.1, 46);
        const edgeSprite = edge.addComponent(Sprite);
        edgeSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        edgeSprite.spriteFrame = FxTextures.glow();
        edgeSprite.customMaterial = FxTextures.additiveMaterial();
        edgeSprite.color = new Color(255, 244, 210, 0);
        card.addChild(edge);
        edge.setPosition(base);

        const glitter = SpriteBurst.create(screen, center, true);
        const paint = { h: 0, glow: 0 };
        let lastSpark = 0;
        const paintTime = 1.35;
        later(() => {
            tween(paint).to(0.2, { glow: 235 }).start();
            tween(paint)
                .to(paintTime, { h: height }, {
                    easing: 'sineInOut',
                    onUpdate: (_t, ratio) => {
                        if (!fill.isValid) return;
                        setPaint(paint.h);
                        edge.setPosition(base.x, base.y + paint.h, 0);
                        edgeSprite.color = new Color(255, 244, 210, Math.round(paint.glow));
                        // Glitter and soft glowing orbs rising off the paint line
                        if ((ratio ?? 0) - lastSpark > 0.02 && toWorld) {
                            lastSpark = ratio ?? 0;
                            for (let k = 0; k < 7; k++) {
                                const lx = base.x + (Math.random() - 0.5) * span.width * 0.85;
                                const w = toWorld.convertToWorldSpaceAR(new Vec3(lx, base.y + paint.h, 0));
                                const orb = k >= 4;
                                glitter.add({
                                    frame: orb ? FxTextures.glow() : FxTextures.flare(), glow: true,
                                    color: pick([[255, 236, 160], [255, 255, 255], [180, 230, 255], [255, 200, 120]] as RGB[]),
                                    alpha: orb ? 0.8 : 1,
                                    x: w.x - center.x, y: w.y - center.y, vx: (Math.random() - 0.5) * 40, vy: 30 + Math.random() * (orb ? 40 : 60), drag: orb ? 0.8 : 1.5,
                                    size: (orb ? 20 + Math.random() * 16 : 16 + Math.random() * 18) * s, endSize: (orb ? 8 : 4) * s,
                                    rot: Math.random() * 45, life: orb ? 0.9 + Math.random() * 0.5 : 0.5 + Math.random() * 0.3,
                                    fadeIn: 0.15, fadeOutFrom: 0.4,
                                });
                            }
                        }
                    },
                })
                .call(() => {
                    // All painted: both pictures go back where they were (masks out first, so the order is right),
                    // and the grey goes
                    if (colour.isValid) colour.setParent(card, false);
                    if (grey.isValid) grey.setParent(card, false);
                    for (const m of [fill, greyMask.n]) {
                        if (!m.isValid) continue;
                        m.removeFromParent();
                        m.destroy();
                    }
                    // Exactly where they were (not just where they appear now)
                    for (const h of homes) {
                        if (!h.n.isValid) continue;
                        h.n.setPosition(h.pos);
                        h.n.setScale(h.scale);
                        h.n.angle = h.angle;
                    }
                    if (grey.isValid) {
                        grey.setSiblingIndex(greyIndex);
                        grey.active = false;
                    }
                    if (colour.isValid) colour.setSiblingIndex(colourIndex);
                    if (ownAnim?.isValid && animWasOn) ownAnim.enabled = true;
                    tween(paint).to(0.3, { glow: 0 }, { onUpdate: () => { if (edge.isValid) edgeSprite.color = new Color(255, 244, 210, Math.round(paint.glow)); } })
                        .call(() => { if (edge.isValid) edge.destroy(); }).start();
                    finish();
                    Celebration.colourComplete(screen, card, center, s, sound);
                })
                .start();
        }, 0.35);

        // Little motes of light floating up around the card the whole time
        const motes = SpriteBurst.create(screen, center, true);
        for (let i = 0; i < 140; i++) {
            const orb = i % 3 !== 0;
            motes.add({
                frame: orb ? FxTextures.glow() : FxTextures.flare(), glow: true,
                color: pick([[255, 226, 140], [255, 255, 255], [170, 225, 255], [255, 190, 120]] as RGB[]),
                alpha: orb ? 0.75 : 0.9,
                x: (Math.random() - 0.5) * art.width * 1.25, y: (Math.random() - 0.6) * art.height * 1.1,
                vx: (Math.random() - 0.5) * 30, vy: 20 + Math.random() * 45,
                size: (orb ? 16 + Math.random() * 22 : 20 + Math.random() * 18) * s, endSize: (orb ? 8 : 5) * s,
                rot: Math.random() * 45, spin: (Math.random() - 0.5) * 60,
                delay: 0.25 + Math.random() * 2.6, life: 1.1 + Math.random() * 0.9, fadeIn: 0.3, fadeOutFrom: 0.55, grow: 'linear',
            });
        }

        // 3. Gloss: a band of light sweeping across, clipped to the art's own shape (the grey picture as stencil)
        later(() => {
            if (!card.isValid || !grey.isValid) return;
            const gloss = new Node("Gloss");
            gloss.layer = card.layer;
            const tr = gloss.addComponent(UITransform);
            tr.setAnchorPoint(greyTr.anchorX, greyTr.anchorY);
            tr.setContentSize(greyTr.width, greyTr.height);
            card.addChild(gloss);
            gloss.setPosition(grey.position);
            gloss.setScale(grey.scale);
            const mask = gloss.addComponent(Mask);
            mask.type = Mask.Type.SPRITE_STENCIL;
            mask.spriteFrame = grey.getComponent(Sprite).spriteFrame;
            mask.alphaThreshold = 0.1;
            // A soft wide sheen with a sharp bright streak beside it, like a reflection on a shiny surface
            const band = new Node("Band");
            band.layer = card.layer;
            band.addComponent(UITransform);
            gloss.addChild(band);
            band.angle = -22;
            for (const [w, x, a] of [[0.3, 0, 150], [0.07, greyTr.width * 0.1, 255], [0.035, greyTr.width * 0.17, 200]] as [number, number, number][]) {
                const streak = new Node("Streak");
                streak.layer = card.layer;
                streak.addComponent(UITransform).setContentSize(greyTr.width * w, greyTr.height * 1.8);
                const sp = streak.addComponent(Sprite);
                sp.sizeMode = Sprite.SizeMode.CUSTOM;
                sp.spriteFrame = FxTextures.glow();
                sp.customMaterial = FxTextures.additiveMaterial();
                sp.color = new Color(255, 255, 255, a);
                band.addChild(streak);
                streak.setPosition(x, 0, 0);
            }
            const midY = greyTr.height * (0.5 - greyTr.anchorY);
            band.setPosition(-greyTr.width * 0.75, midY, 0);
            tween(band).to(0.75, { position: new Vec3(greyTr.width * 0.75, midY, 0) }, { easing: 'sineInOut' })
                .call(() => { if (gloss.isValid) gloss.destroy(); })
                .start();
        }, 0.35 + paintTime + 0.15);

        // 4. Twinkles tracing the outline, then 5. the title
        later(() => Celebration.traceOutline(screen, art, s), 0.35 + paintTime + 0.35);
        later(() => {
            const half = halfScreen();
            const top = screen.worldPosition.y + half.h - 115;
            Celebration.title(screen, new Vec3(art.center.x, Math.min(art.yMax + 55, top), 0), "UNLOCKED!");
        }, 0.35 + paintTime + 0.55);
        later(() => spot.fadeOut(), 3.6);
        later(done, 3.95);
    }

    /** Colour fully on: a soft glow pulse behind the card, a gentle swell, a chime and its own sound. */
    private static colourComplete(screen: Node, card: Node, center: Vec3, s: number, sound: string) {
        Audio_Script.instance?.play("dingdingzi01");
        if (sound) tween(screen).delay(0.25).call(() => Audio_Script.instance?.play(sound)).start();
        if (card.parent) {
            const aura = Celebration.behindCards(card.parent, center);
            aura.add({ frame: FxTextures.glow(), glow: true, color: [255, 226, 150], alpha: 0.75, size: 260 * s, endSize: 520 * s, life: 1.1, fadeIn: 0.25, fadeOutFrom: 0.4 });
            aura.add({ frame: FxTextures.ring(), glow: true, color: [255, 236, 180], alpha: 0.6, size: 200 * s, endSize: 560 * s, life: 0.9, fadeIn: 0.1, fadeOutFrom: 0.3 });
        }
        // A soft burst of glowing orbs drifting outwards
        const burst = SpriteBurst.create(screen, center, true);
        for (let i = 0; i < 80; i++) {
            const ang = (i / 80) * Math.PI * 2 + (Math.random() - 0.5) * 0.3, speed = (110 + Math.random() * 190) * s;
            const orb = i % 3 !== 0;
            burst.add({
                frame: orb ? FxTextures.glow() : FxTextures.flare(), glow: true,
                color: pick([[255, 226, 140], [255, 255, 255], [170, 225, 255], [255, 200, 120]] as RGB[]),
                alpha: orb ? 0.85 : 1,
                vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed + 20, drag: 1.3,
                size: (orb ? 20 + Math.random() * 20 : 24 + Math.random() * 18) * s, endSize: 6 * s,
                rot: Math.random() * 45, spin: (Math.random() - 0.5) * 90,
                life: 0.9 + Math.random() * 0.5, fadeIn: 0.08, fadeOutFrom: 0.45, grow: 'linear',
            });
        }
        const sc = card.scale.clone();
        tween(card)
            .to(0.28, { scale: new Vec3(sc.x * 1.06, sc.y * 1.06, 1) }, { easing: 'sineOut' })
            .to(0.4, { scale: sc }, { easing: 'sineInOut' })
            .start();
        const skeleton = card.getComponentsInChildren(sp.Skeleton).find(k => k.node.activeInHierarchy);
        if (skeleton?.findAnimation("Happy")) {
            skeleton.setAnimation(0, "Happy", false);
            skeleton.addAnimation(0, "Idle_EB", true, 0);
        }
    }

    /**
     * Two twinkling lights running round the card's outline (a rounded box around its art) from the bottom
     * middle, one each way, leaving a trail of sparkles, and meeting at the top in a bright sparkle.
     */
    private static traceOutline(screen: Node, art: Rect, s: number) {
        const pad = 14 * s;
        const x0 = art.xMin - pad, x1 = art.xMax + pad, y0 = art.yMin + art.height * 0.06, y1 = art.yMax + pad * 0.5;
        const cx = (x0 + x1) / 2, r = Math.min(40 * s, (x1 - x0) / 4, (y1 - y0) / 4);
        // Half the outline (bottom middle -> right side -> top middle), as points; the other half is its mirror
        const pts: [number, number][] = [];
        const arc = (ax: number, ay: number, from: number, to: number) => {
            for (let i = 0; i <= 6; i++) { const a = from + (to - from) * i / 6; pts.push([ax + Math.cos(a) * r, ay + Math.sin(a) * r]); }
        };
        pts.push([cx, y0]);
        arc(x1 - r, y0 + r, -Math.PI / 2, 0);
        arc(x1 - r, y1 - r, 0, Math.PI / 2);
        pts.push([cx, y1]);
        const lens: number[] = [0];
        for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        const total = lens[lens.length - 1];
        const at = (d: number): [number, number] => {
            let i = 1;
            while (i < lens.length - 1 && lens[i] < d) i++;
            const t = (d - lens[i - 1]) / Math.max(1e-6, lens[i] - lens[i - 1]);
            return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
        };

        const origin = new Vec3(cx, (y0 + y1) / 2, 0);
        const fx = SpriteBurst.create(screen, origin, true);
        const heads = [-1, 1].map(() => {
            const n = new Node("Twinkle");
            n.layer = screen.layer;
            n.addComponent(UITransform).setContentSize(70 * s, 70 * s);
            const sp = n.addComponent(Sprite);
            sp.sizeMode = Sprite.SizeMode.CUSTOM;
            sp.spriteFrame = FxTextures.flare();
            sp.customMaterial = FxTextures.additiveMaterial();
            sp.color = new Color(255, 246, 210, 255);
            screen.addChild(n);
            return n;
        });
        const state = { d: 0 };
        let lastTrail = 0;
        tween(state)
            .to(1.0, { d: total }, {
                easing: 'sineInOut',
                onUpdate: () => {
                    const [px, py] = at(state.d);
                    // A sparkle left behind every few px of travel
                    const drop = state.d - lastTrail > 6 * s;
                    if (drop) lastTrail = state.d;
                    [1, -1].forEach((side, i) => {
                        const wx = cx + (px - cx) * side;
                        const head = heads[i];
                        if (!head.isValid) return;
                        head.setWorldPosition(wx, py, 0);
                        head.angle += 6;
                        if (drop) {
                            fx.add({
                                frame: FxTextures.flare(), glow: true, color: pick([[255, 236, 160], [255, 255, 255]] as RGB[]),
                                x: wx - origin.x + (Math.random() - 0.5) * 6, y: py - origin.y + (Math.random() - 0.5) * 6,
                                vx: (Math.random() - 0.5) * 20, vy: (Math.random() - 0.5) * 20,
                                size: (18 + Math.random() * 14) * s, endSize: 3 * s, rot: Math.random() * 45,
                                life: 0.55 + Math.random() * 0.25, fadeIn: 0.05, fadeOutFrom: 0.3,
                            });
                        }
                    });
                },
            })
            .call(() => {
                heads.forEach(h => h.isValid && h.destroy());
                // They meet at the top: one bright sparkle
                const top = new Vec3(cx, y1, 0);
                const pop = SpriteBurst.create(screen, top, true);
                pop.add({ frame: FxTextures.flare(), glow: true, color: [255, 250, 225], size: 60 * s, endSize: 220 * s, rot: 0, spin: 60, life: 0.6, fadeIn: 0.05, fadeOutFrom: 0.3, grow: 'out' });
                pop.add({ frame: FxTextures.glow(), glow: true, color: [255, 226, 150], alpha: 0.7, size: 40 * s, endSize: 160 * s, life: 0.5, fadeIn: 0.05, fadeOutFrom: 0.3 });
                Audio_Script.instance?.play("Effect_S3", false, 0.6);
            })
            .start();
    }

    /** A big title fading and growing in gently, a glint gliding across it, then fading away. */
    static title(screen: Node, worldPos: Vec3, text: string) {
        const node = new Node("Unlocked_Title");
        node.layer = screen.layer;
        node.addComponent(UITransform);
        screen.addChild(node);
        node.setWorldPosition(worldPos);

        // A soft golden glow behind the words
        const glowNode = new Node("Glow");
        glowNode.layer = screen.layer;
        glowNode.addComponent(UITransform).setContentSize(520, 150);
        const gs = glowNode.addComponent(Sprite);
        gs.sizeMode = Sprite.SizeMode.CUSTOM;
        gs.spriteFrame = FxTextures.glow();
        gs.customMaterial = FxTextures.additiveMaterial();
        gs.color = new Color(255, 200, 80, 150);
        node.addChild(glowNode);

        const textNode = new Node("Text");
        textNode.layer = screen.layer;
        textNode.addComponent(UITransform);
        node.addChild(textNode);
        const label = textNode.addComponent(Label);
        const style = screen.getComponentInChildren(Label);
        if (style?.font) label.font = style.font;
        label.string = text;
        label.fontSize = 84;
        label.lineHeight = 96;
        label.color = new Color(255, 222, 90, 255);
        label.enableOutline = true;
        label.outlineColor = new Color(122, 58, 8, 255);
        label.outlineWidth = 6;
        label.enableShadow = true;
        label.shadowColor = new Color(0, 0, 0, 120);
        label.shadowOffset.set(0, -5);
        label.updateRenderData(true);
        const width = textNode.getComponent(UITransform).width;

        const op = node.addComponent(UIOpacity);
        op.opacity = 0;
        node.setScale(0.8, 0.8, 1);
        tween(op).to(0.45, { opacity: 255 }, { easing: 'sineOut' }).delay(1.15).to(0.45, { opacity: 0 }, { easing: 'sineIn' }).start();
        tween(node)
            .to(0.55, { scale: new Vec3(1, 1, 1) }, { easing: 'sineOut' })
            .to(1.0, { scale: new Vec3(1.04, 1.04, 1) }, { easing: 'sineInOut' })
            .start();

        // A glint gliding across the letters
        const glint = new Node("Glint");
        glint.layer = screen.layer;
        glint.addComponent(UITransform).setContentSize(120, 120);
        const fs = glint.addComponent(Sprite);
        fs.sizeMode = Sprite.SizeMode.CUSTOM;
        fs.spriteFrame = FxTextures.flare();
        fs.customMaterial = FxTextures.additiveMaterial();
        fs.color = new Color(255, 255, 255, 0);
        node.addChild(glint);
        glint.setPosition(-width / 2, 8, 0);
        const g = { a: 0 };
        tween(g).delay(0.6)
            .to(0.15, { a: 255 }, { onUpdate: () => { if (glint.isValid) fs.color = new Color(255, 255, 255, Math.round(g.a)); } })
            .delay(0.45)
            .to(0.15, { a: 0 }, { onUpdate: () => { if (glint.isValid) fs.color = new Color(255, 255, 255, Math.round(g.a)); } })
            .start();
        tween(glint).delay(0.6).to(0.75, { position: new Vec3(width / 2, 8, 0), angle: 90 }, { easing: 'sineInOut' }).start();

        // Twinkles popping around the words
        const twinkles = SpriteBurst.create(screen, worldPos, true);
        for (let i = 0; i < 22; i++) {
            twinkles.add({
                frame: FxTextures.flare(), glow: true, color: pick([[255, 236, 160], [255, 255, 255]] as RGB[]),
                x: (Math.random() - 0.5) * (width + 60), y: (Math.random() - 0.5) * 90,
                size: 10, endSize: 40 + Math.random() * 30, rot: Math.random() * 45, spin: 40,
                delay: 0.2 + Math.random() * 1.2, life: 0.45, fadeIn: 0.3, fadeOutFrom: 0.5, grow: 'pop',
            });
        }

        tween(node).delay(2.2).call(() => node.destroy()).start();
    }

    /** Box (in the card's own space) around what these children of the card draw: their own size and every
     *  picture in them. */
    private static localBounds(card: Node, nodes: Node[]): Rect {
        const cardTr = card.getComponent(UITransform);
        let box: Rect = null;
        const add = (r: Rect) => { box = box ? Rect.union(box, box, r) : r.clone(); };
        for (const n of nodes) {
            const own = n.getComponent(UITransform);
            if (own && own.width * own.height > 0) add(own.getBoundingBoxToWorld());
            for (const sp of n.getComponentsInChildren(Sprite)) {
                const tr = sp.node.getComponent(UITransform);
                if (sp.node.activeInHierarchy && sp.spriteFrame && tr && tr.width * tr.height > 0) add(tr.getBoundingBoxToWorld());
            }
        }
        if (!box) return new Rect(-100, 0, 200, 200);
        const a = cardTr.convertToNodeSpaceAR(new Vec3(box.xMin, box.yMin, 0));
        const b = cardTr.convertToNodeSpaceAR(new Vec3(box.xMax, box.yMax, 0));
        return new Rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    }

    /**
     * An effect drawn behind a selection screen's whole card row (in the screen, just under the row). Never
     * inside a card's slot: the screens size each car through its slot's first child, so anything put there
     * would be resized instead of the car (and that car would stay big after moving away).
     */
    private static behindCards(slot: Node, worldPos: Vec3): SpriteBurst {
        const row = slot.parent;
        const screen = row?.parent ?? slot;
        const burst = SpriteBurst.create(screen, worldPos, true);
        if (row && row.parent === screen) burst.node.setSiblingIndex(row.getSiblingIndex());
        return burst;
    }

    /** World-space box around everything visible on a card (its own size, and every picture on it). */
    private static artBounds(card: Node): Rect {
        const own = card.getComponent(UITransform);
        let box: Rect = own ? own.getBoundingBoxToWorld() : new Rect(card.worldPosition.x - 100, card.worldPosition.y - 100, 200, 200);
        for (const sprite of card.getComponentsInChildren(Sprite)) {
            if (!sprite.node.activeInHierarchy || !sprite.spriteFrame) continue;
            const tr = sprite.node.getComponent(UITransform);
            if (!tr || tr.width * tr.height === 0) continue;
            Rect.union(box, box, tr.getBoundingBoxToWorld());
        }
        return box;
    }

    /**
     * Dark overlay over the whole screen except a soft-edged spotlight hole on a point, closing in from the
     * whole screen to `radius`. fadeOut() brightens it all again and removes it.
     */
    private static spotlight(screen: Node, center: Vec3, radius: number, darkness = 175) {
        const node = new Node("Spotlight");
        node.layer = screen.layer;
        node.addComponent(UITransform);
        screen.addChild(node);
        node.setPosition(center.x, center.y, 0);
        // One soft-edged picture (no seams): sized so its hole has the wanted radius
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = FxTextures.spotlight();
        const tr = node.getComponent(UITransform);
        const half = halfScreen();
        const reach = Math.hypot(half.w, half.h) * 2;
        const state = { r: reach, a: 0 };
        const color = new Color(8, 6, 28, 0);
        const draw = () => {
            if (!node.isValid) return;
            // The picture must also reach every corner of the screen
            const size = Math.max(state.r * 2 / FxTextures.HOLE, reach * 2.2);
            const r = Math.min(state.r, size * FxTextures.HOLE / 2);
            const fit = r * 2 / FxTextures.HOLE;
            tr.setContentSize(Math.max(size, fit), Math.max(size, fit));
            color.a = Math.round(state.a);
            sprite.color = color;
        };
        draw();
        tween(state).to(0.45, { r: radius, a: darkness }, { easing: 'quadOut', onUpdate: draw }).start();
        return {
            fadeOut: () => {
                tween(state).to(0.45, { r: radius * 3, a: 0 }, { easing: 'quadIn', onUpdate: draw })
                    .call(() => { if (node.isValid) node.destroy(); })
                    .start();
            },
        };
    }

    /**
     * The card row arriving when a selection screen opens: the whole row glides in from the right and eases to a
     * stop on the selected card, the cards popping up one after another as they come, and the selected one
     * landing with a soft glow and a few twinkles. Taps are blocked meanwhile (`blockNode`). ~1.2 s.
     */
    static scrollEntry(container: Node, selectedSlot: Node, blockNode: Node = null, onDone: () => void = null) {
        const half = halfScreen();
        const home = container.position.clone();
        const slots = container.children.filter(c => c.children.length > 0);
        if (blockNode) blockNode.active = true;
        Audio_Script.instance?.play("Select_Move");

        const glide = 0.9;
        container.setPosition(home.x + half.w * 2.4, home.y, home.z);
        tween(container).to(glide, { position: home }, { easing: 'quartOut' }).start();

        slots.forEach((slot, i) => {
            const card = slot.children[0];
            const target = card.scale.clone();
            const isSelected = slot === selectedSlot;
            // Nearly full size all the way in, with a gentle pop as each arrives
            card.setScale(target.x * 0.86, target.y * 0.86, 1);
            const delay = isSelected ? glide * 0.7 : 0.08 + i * 0.07;
            tween(card)
                .delay(Math.min(delay, glide))
                .to(0.26, { scale: new Vec3(target.x * (isSelected ? 1.08 : 1.04), target.y * (isSelected ? 1.08 : 1.04), 1) }, { easing: 'quadOut' })
                .to(0.22, { scale: target }, { easing: 'sineInOut' })
                .start();
        });

        // The selected card settles with a soft glow and twinkles
        tween(container).delay(glide * 0.8).call(() => {
            const card = selectedSlot?.children[0];
            if (!card?.isValid) return;
            const art = Celebration.artBounds(card);
            const s = Math.max(art.width, art.height) / 300;
            const at = new Vec3(art.center.x, art.center.y, 0);
            const glow = Celebration.behindCards(selectedSlot, at);
            glow.add({ frame: FxTextures.glow(), glow: true, color: [255, 228, 160], alpha: 0.7, size: 200 * s, endSize: 460 * s, life: 0.9, fadeIn: 0.25, fadeOutFrom: 0.35 });
            const screen = container.parent;
            const twinkles = SpriteBurst.create(screen, at, true);
            for (let i = 0; i < 10; i++) {
                twinkles.add({
                    frame: FxTextures.flare(), glow: true, color: pick([[255, 236, 160], [255, 255, 255], [180, 230, 255]] as RGB[]),
                    x: (Math.random() - 0.5) * art.width * 1.05, y: (Math.random() - 0.5) * art.height * 0.95,
                    vy: 15 + Math.random() * 25, size: 8 * s, endSize: (36 + Math.random() * 26) * s, rot: Math.random() * 45, spin: 50,
                    delay: Math.random() * 0.4, life: 0.5, fadeIn: 0.3, fadeOutFrom: 0.5, grow: 'pop',
                });
            }
        }).delay(glide * 0.2 + 0.35).call(() => {
            if (blockNode?.isValid) blockNode.active = false;
            onDone?.();
        }).start();
    }

    /** A dusty thud where something lands (a star on the failed popup). */
    static thud(parent: Node, worldPos: Vec3) {
        const fx = HitBurst.create(parent, worldPos, true);
        for (let i = 0; i < 7; i++) {
            const side = i % 2 === 0 ? -1 : 1;
            fx.add('puff', {
                color: [205, 196, 180], a: 220, x: side * rand(5, 25), y: rand(-20, -5),
                vx: side * rand(60, 150), vy: rand(10, 60), drag: 3,
                size: rand(9, 14), endSize: rand(22, 32), life: rand(0.45, 0.7), front: true,
            });
        }
    }


    /** Bright white flash over the whole screen. */
    static flash(parent: Node, strength = 200) {
        const half = halfScreen();
        const fx = HitBurst.create(parent, new Vec3());
        fx.add('flash', { color: [255, 255, 255], a: strength, size: half.w + 20, endSize: half.h + 20, life: 0.45 });
    }

    /**
     * A firework: a rocket climbs from (x, y) with a fizzing trail and bursts `height` px higher into a ball of
     * coloured streaks, with a flash, a ring and glitter that crackles a moment later.
     */
    static firework(parent: Node, x: number, y: number, height: number, scale = 1) {
        const fx = HitBurst.create(parent, new Vec3(x, y, 0));
        const gravity = 1500;
        const v0 = Math.sqrt(2 * gravity * height);
        const climb = v0 / gravity;
        const colors: RGB[] = [pick(PARTY), pick(PARTY), [255, 255, 255]];

        // Rocket and its sparks
        fx.add('drop', { color: [255, 236, 180], a: 255, vy: v0, gravity, size: 5 * scale, life: climb, front: true });
        for (let i = 1; i < 10; i++) {
            const t = climb * i / 10;
            const py = v0 * t - gravity * t * t / 2;
            fx.add('dot', {
                color: [255, 210, 120], x: rand(-3, 3), y: py, vx: rand(-30, 30), vy: rand(-80, -20), gravity: 300,
                size: rand(1.5, 3) * scale, endSize: 0.3, delay: t, life: rand(0.25, 0.4),
            });
        }

        // The burst
        const at = { x: 0, y: height, delay: climb };
        fx.add('glow', { color: colors[0], a: 255, size: 20 * scale, endSize: 150 * scale, life: 0.5, ...at });
        fx.add('glow', { color: [255, 255, 255], a: 255, size: 10 * scale, endSize: 60 * scale, life: 0.2, ...at });
        fx.add('ring', { color: colors[1], a: 230, size: 15 * scale, endSize: 170 * scale, width: 6 * scale, life: 0.5, ...at });
        const n = 54;
        for (let i = 0; i < n; i++) {
            const ang = (i / n) * Math.PI * 2 + rand(-0.06, 0.06);
            const speed = rand(380, 500) * scale;
            fx.add('drop', {
                color: i % 3 === 0 ? colors[1] : colors[0], a: 255, ...at,
                vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, drag: 1.5, gravity: 240,
                size: rand(6, 8) * scale, life: rand(1.0, 1.4),
            });
        }
        // An inner ring of slower twinkles
        for (let i = 0; i < 12; i++) {
            const ang = (i / 12) * Math.PI * 2 + rand(-0.2, 0.2);
            const speed = rand(140, 200) * scale;
            fx.add('spark', {
                color: pick(colors), ...at,
                vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, drag: 2, gravity: 120,
                size: rand(9, 14) * scale, rot: rand(0, Math.PI), spin: rand(-5, 5), life: rand(0.7, 1),
            });
        }
        // Crackle: glitter popping all over the burst a moment later
        for (let i = 0; i < 22; i++) {
            const ang = rand(0, Math.PI * 2), r = rand(40, 170) * scale;
            fx.add('dot', {
                color: pick([[255, 255, 255], [255, 240, 170], colors[0]] as RGB[]),
                x: Math.cos(ang) * r, y: height + Math.sin(ang) * r - 40 * scale, vy: rand(-60, -20), gravity: 150,
                size: rand(2.5, 4) * scale, endSize: 0.5, delay: climb + rand(0.45, 0.9), life: rand(0.2, 0.35),
            });
        }
    }

    /** Several fireworks across the top of the screen, one after another. */
    static fireworkShow(parent: Node, count: number, every: number, scale = 1, schedule: (fn: () => void, delay: number) => void) {
        const half = halfScreen();
        for (let i = 0; i < count; i++) {
            schedule(() => {
                if (!parent.isValid) return;
                // Launched from near the bottom, bursting in the top half of the screen
                const x = rand(-half.w * 0.8, half.w * 0.8);
                const startY = -half.h * 0.85;
                const burstY = half.h * rand(0.1, 0.6);
                Celebration.firework(parent, x, startY, burstY - startY, scale);
            }, i * every + rand(0, every * 0.3));
        }
    }

    /** Confetti cannons firing up and inwards from both bottom corners. */
    static confettiCannons(parent: Node, count = 110): ConfettiFx {
        const half = halfScreen();
        const fx = ConfettiFx.create(parent);
        fx.cannon(-half.w + 10, -half.h - 10, 64, 28, count, 1300, 2300);
        fx.cannon(half.w - 10, -half.h - 10, 116, 28, count, 1300, 2300);
        return fx;
    }

    /** A big twinkly pop on a node (a star appearing on the popup). */
    static starPop(parent: Node, worldPos: Vec3) {
        const fx = HitBurst.create(parent, worldPos, true);
        fx.add('sunburst', { color: [255, 226, 110], a: 255, size: 20, endSize: 120, n: 12, rot: rand(0, 1), spin: 1.5, life: 0.7 });
        fx.add('glow', { color: [255, 214, 64], a: 255, size: 20, endSize: 95, life: 0.4 });
        fx.add('ring', { color: [255, 255, 255], a: 230, size: 20, endSize: 105, width: 6, life: 0.4 });
        for (let i = 0; i < 10; i++) {
            const ang = (i / 10) * Math.PI * 2 + rand(-0.2, 0.2);
            const speed = rand(240, 380);
            fx.add('spark', {
                color: pick([[255, 204, 40], [255, 234, 120], [255, 158, 24]] as RGB[]),
                vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, drag: 4.5, gravity: 80,
                size: rand(12, 18), rot: rand(0, Math.PI), spin: rand(-5, 5), life: rand(0.5, 0.75),
            });
        }
    }
}
