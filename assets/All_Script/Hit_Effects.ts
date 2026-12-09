import { _decorator, Component, Node, Graphics, Sprite, SpriteFrame, Color, Vec3, UITransform, tween, Tween, Camera } from 'cc';
import { SpriteBurst } from './Sprite_Burst';
import { FxTextures } from './Fx_Textures';
const { ccclass } = _decorator;

/**
 * Collect / hit effects, drawn in code instead of with a particle system: a glow flash, rings, twinkling
 * sparkles, juice drops, dust puffs and splinters (all drawn with Graphics), plus real sprite pieces (fruit
 * chunks, box planks) that fly off with gravity and spin. Collected stars and fruit also fly up to their place
 * in the HUD.
 *
 * Every effect is a short-lived node that removes itself when it is done.
 */

type Shape = 'glow' | 'ring' | 'spark' | 'drop' | 'dot' | 'puff' | 'splinter' | 'ray' | 'burst' | 'sunburst' | 'flash';

/** One shape drawn with Graphics. Positions are relative to the effect's node; angles in radians. */
interface Bit {
    shape: Shape;
    /** Drawn in front of the sprite pieces (otherwise behind them). */
    front: boolean;
    x: number; y: number; vx: number; vy: number;
    gravity: number;
    /** Speed lost per second (exponential): higher = stops sooner. */
    drag: number;
    size: number; endSize: number;
    width: number;
    rot: number; spin: number;
    delay: number; life: number; age: number;
    r: number; g: number; b: number; a: number;
    /** How many rays (sunburst). */
    n: number;
}

/** A sprite that flies off (fruit chunk, plank) or just pops (the collected item swelling and fading). */
interface Piece {
    node: Node; sprite: Sprite;
    x: number; y: number; vx: number; vy: number;
    gravity: number; drag: number;
    /** Degrees, and degrees per second. */
    rot: number; spin: number;
    delay: number; life: number; age: number;
    scale: number;
    /** Swell and fade in place instead of flying. */
    pop: boolean;
}

export type RGB = [number, number, number];

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const backOut = (t: number) => { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

@ccclass('HitBurst')
export class HitBurst extends Component {
    private bits: Bit[] = [];
    private pieces: Piece[] = [];
    private backGfx: Graphics = null;
    private frontGfx: Graphics = null;
    private piecesNode: Node = null;
    /** Moves along with this node (same parent), growing and shrinking with it. */
    private follow: Node = null;
    private followScale = 1;
    /** Piece sprites from earlier runs of this effect, ready to reuse. */
    private spareNodes: Node[] = [];
    private readonly tmpColor = new Color();

    /**
     * Finished effects, kept (hidden) for reuse. Each Graphics gets its own large GPU vertex buffer the first
     * time it draws, so making new ones on every hit could drop a frame on a phone just as the car hits
     * something.
     */
    private static pool: HitBurst[] = [];

    /** Gets an empty effect at a position in the parent's space (or a world position). */
    static create(parent: Node, pos: Vec3, isWorld = false): HitBurst {
        // Effects from a previous level were destroyed with it
        HitBurst.pool = HitBurst.pool.filter(b => b.isValid && b.node?.isValid);
        const i = HitBurst.pool.findIndex(b => b.node.parent === parent);
        let burst: HitBurst;
        if (i >= 0) {
            burst = HitBurst.pool.splice(i, 1)[0];
            burst.enabled = true;
            burst.node.setSiblingIndex(parent.children.length - 1);
        } else {
            const node = new Node('HitBurst');
            node.layer = parent.layer;
            parent.addChild(node);
            burst = node.addComponent(HitBurst);
            burst.backGfx = burst.addLayer('Back').addComponent(Graphics);
            burst.piecesNode = burst.addLayer('Pieces');
            burst.frontGfx = burst.addLayer('Front').addComponent(Graphics);
            burst.frontGfx.lineCap = Graphics.LineCap.ROUND;
            burst.backGfx.lineCap = Graphics.LineCap.ROUND;
        }
        if (isWorld) burst.node.setWorldPosition(pos.x, pos.y, 0);
        else burst.node.setPosition(pos.x, pos.y, 0);
        return burst;
    }

    /** Makes a few effects ahead of time (drawn once, invisibly) so the first hits of a level don't pay for it. */
    static prewarm(parent: Node, count: number) {
        if (!parent?.isValid) return;
        // All are taken out of the pool at once, so each one here is new; they return to it after drawing
        for (let i = 0; i < count; i++) {
            const b = HitBurst.create(parent, new Vec3());
            b.add('dot', { color: [255, 255, 255], a: 0, size: 1, life: 0.05, front: true });
            b.add('dot', { color: [255, 255, 255], a: 0, size: 1, life: 0.05, front: false });
        }
    }

    /** Keeps the effect on a moving node of the same parent, scaled along with it. */
    followNode(target: Node) {
        this.follow = target;
        this.followScale = Math.abs(target.scale.x) || 1;
    }

    /** Done: hidden and put back in the pool. */
    private recycle() {
        this.follow = null;
        this.node.setScale(1, 1, 1);
        this.backGfx.clear();
        this.frontGfx.clear();
        for (const p of this.pieces) {
            p.node.active = false;
            this.spareNodes.push(p.node);
        }
        this.pieces.length = 0;
        this.bits.length = 0;
        // (Stays active, with nothing drawn: waking its drawings up again takes a phone some ms)
        this.enabled = false;
        HitBurst.pool.push(this);
    }

    private addLayer(name: string): Node {
        const n = new Node(name);
        n.layer = this.node.layer;
        n.addComponent(UITransform);
        this.node.addChild(n);
        return n;
    }

    add(shape: Shape, o: Partial<Bit> & { color: RGB }): void {
        this.bits.push({
            shape,
            front: o.front ?? (shape === 'spark' || shape === 'drop' || shape === 'dot' || shape === 'splinter' || shape === 'ray'),
            x: o.x ?? 0, y: o.y ?? 0, vx: o.vx ?? 0, vy: o.vy ?? 0,
            gravity: o.gravity ?? 0, drag: o.drag ?? 0,
            size: o.size ?? 10, endSize: o.endSize ?? o.size ?? 10,
            width: o.width ?? 4,
            rot: o.rot ?? 0, spin: o.spin ?? 0,
            delay: o.delay ?? 0, life: o.life ?? 0.5, age: 0,
            r: o.color[0], g: o.color[1], b: o.color[2], a: o.a ?? 255,
            n: o.n ?? 12,
        });
    }

    /** A sprite piece about `size` px across (its longest side). */
    addPiece(frame: SpriteFrame, size: number, o: Partial<Piece> = {}): void {
        if (!frame) return;
        let node = this.spareNodes.pop();
        if (node) {
            node.active = true;
        } else {
            node = new Node('Piece');
            node.layer = this.node.layer;
            node.addComponent(UITransform);
            node.addComponent(Sprite).sizeMode = Sprite.SizeMode.RAW;
            this.piecesNode.addChild(node);
        }
        const tr = node.getComponent(UITransform);
        const sprite = node.getComponent(Sprite);
        sprite.spriteFrame = frame;
        tr.setContentSize(frame.originalSize);
        this.tmpColor.set(255, 255, 255, 255);
        sprite.color = this.tmpColor;
        node.angle = 0;
        const longest = Math.max(tr.width, tr.height) || 1;
        const p: Piece = {
            node, sprite,
            x: o.x ?? 0, y: o.y ?? 0, vx: o.vx ?? 0, vy: o.vy ?? 0,
            gravity: o.gravity ?? 0, drag: o.drag ?? 0,
            rot: o.rot ?? 0, spin: o.spin ?? 0,
            delay: o.delay ?? 0, life: o.life ?? 0.6, age: 0,
            scale: size / longest,
            pop: o.pop ?? false,
        };
        node.setPosition(p.x, p.y, 0);
        node.setScale(0, 0, 1);
        this.pieces.push(p);
    }

    update(dt: number) {
        if (this.follow) {
            if (this.follow.isValid) {
                this.node.setPosition(this.follow.position);
                const k = Math.abs(this.follow.scale.x) / this.followScale;
                this.node.setScale(k, k, 1);
            } else {
                this.follow = null; // landed: what is left fades where it is
            }
        }
        let alive = false;
        const back = this.backGfx, front = this.frontGfx;
        back.clear();
        front.clear();

        for (const b of this.bits) {
            b.age += dt;
            if (b.age < b.delay) { alive = true; continue; }
            const t = (b.age - b.delay) / b.life;
            if (t >= 1) continue;
            alive = true;
            this.move(b, dt);
            b.rot += b.spin * dt;
            this.draw(b.front ? front : back, b, t);
        }

        for (const p of this.pieces) {
            p.age += dt;
            if (p.age < p.delay) { alive = true; continue; }
            const t = (p.age - p.delay) / p.life;
            if (t >= 1) {
                if (p.node.active) p.node.active = false;
                continue;
            }
            alive = true;
            let scale: number, alpha: number;
            if (p.pop) {
                scale = p.scale * (1 + 0.45 * easeOut(t));
                alpha = 1 - t * t;
            } else {
                this.move(p, dt);
                p.rot += p.spin * dt;
                scale = p.scale * (t < 0.12 ? lerp(0.6, 1, backOut(t / 0.12)) : 1);
                alpha = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
            }
            p.node.setPosition(p.x, p.y, 0);
            p.node.angle = p.rot;
            p.node.setScale(scale, scale, 1);
            const c = p.sprite.color;
            this.tmpColor.set(c.r, c.g, c.b, Math.round(255 * Math.max(0, alpha)));
            p.sprite.color = this.tmpColor;
        }

        if (!alive) this.recycle();
    }

    private move(o: { x: number; y: number; vx: number; vy: number; gravity: number; drag: number }, dt: number) {
        if (o.drag > 0) {
            const k = Math.exp(-o.drag * dt);
            o.vx *= k;
            o.vy *= k;
        }
        o.vy -= o.gravity * dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
    }

    private setFill(g: Graphics, b: Bit, alpha: number) {
        this.tmpColor.set(b.r, b.g, b.b, Math.max(0, Math.min(255, Math.round(alpha))));
        g.fillColor = this.tmpColor;
    }

    private setStroke(g: Graphics, b: Bit, alpha: number, width: number) {
        this.tmpColor.set(b.r, b.g, b.b, Math.max(0, Math.min(255, Math.round(alpha))));
        g.strokeColor = this.tmpColor;
        g.lineWidth = Math.max(0.5, width);
    }

    /** A star outline with `points` tips (radius outer) and dents (radius inner). */
    private starPath(g: Graphics, x: number, y: number, outer: number, inner: number, points: number, rot: number) {
        const n = points * 2;
        for (let i = 0; i < n; i++) {
            const ang = rot + i * Math.PI / points;
            const rr = i % 2 === 0 ? outer : inner;
            const px = x + Math.cos(ang) * rr, py = y + Math.sin(ang) * rr;
            if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.close();
    }

    private draw(g: Graphics, b: Bit, t: number) {
        switch (b.shape) {
            case 'flash': {
                // Full-screen flash: size = half width, endSize = half height
                this.setFill(g, b, b.a * Math.pow(1 - t, 2));
                g.rect(b.x - b.size, b.y - b.endSize, b.size * 2, b.endSize * 2);
                g.fill();
                break;
            }
            case 'glow': {
                // Soft round flash: stacked see-through circles, brightest in the middle
                const r = lerp(b.size, b.endSize, easeOut(t));
                const a = b.a * Math.pow(1 - t, 1.6) * 0.3;
                for (const k of [1, 0.78, 0.58, 0.4]) {
                    this.setFill(g, b, a);
                    g.circle(b.x, b.y, r * k);
                    g.fill();
                }
                break;
            }
            case 'ring': {
                const r = lerp(b.size, b.endSize, easeOut(t));
                this.setStroke(g, b, b.a * (1 - t * t), b.width * (1 - t));
                g.circle(b.x, b.y, r);
                g.stroke();
                break;
            }
            case 'spark': {
                // Four-pointed twinkle with a white heart: pops in, then shrinks away
                const k = (t - 0.15) / 0.85;
                const s = b.size * (t < 0.15 ? backOut(t / 0.15) : 1 - k * k * 0.95);
                const a = b.a * (t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25);
                this.setFill(g, b, a);
                this.starPath(g, b.x, b.y, s, s * 0.32, 4, b.rot);
                g.fill();
                this.tmpColor.set(255, 255, 255, Math.round(Math.max(0, a)));
                g.fillColor = this.tmpColor;
                this.starPath(g, b.x, b.y, s * 0.5, s * 0.16, 4, b.rot);
                g.fill();
                break;
            }
            case 'sunburst': {
                // Shine: pointed rays of light, brightest in the middle and fading towards their tips. Snaps
                // open, turns slowly, then fades.
                const r = lerp(b.size, b.endSize, backOut(Math.min(1, t / 0.25)));
                const a = b.a * (t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45);
                const half = Math.PI / b.n * 0.42;
                // Stacked see-through copies, each shorter than the last: the overlap makes the light fade
                // outwards (Graphics has no gradients)
                for (const k of [1, 0.84, 0.68, 0.52, 0.36]) {
                    this.setFill(g, b, a * 0.21);
                    for (let i = 0; i < b.n; i++) {
                        const ang = b.rot + i * Math.PI * 2 / b.n;
                        const len = r * k * (i % 2 === 0 ? 1 : 0.68);
                        const w = half * (i % 2 === 0 ? 1 : 0.8);
                        g.moveTo(b.x, b.y);
                        g.lineTo(b.x + Math.cos(ang - w) * len, b.y + Math.sin(ang - w) * len);
                        g.lineTo(b.x + Math.cos(ang) * len * 1.06, b.y + Math.sin(ang) * len * 1.06);
                        g.lineTo(b.x + Math.cos(ang + w) * len, b.y + Math.sin(ang + w) * len);
                        g.close();
                    }
                    g.fill();
                }
                break;
            }
            case 'burst': {
                // Cartoon "bang" flash: a spiky star that snaps open and fades, white in the middle
                const s = lerp(b.size, b.endSize, backOut(Math.min(1, t / 0.35)));
                const a = b.a * (t < 0.4 ? 1 : 1 - (t - 0.4) / 0.6);
                this.setFill(g, b, a);
                this.starPath(g, b.x, b.y, s, s * 0.55, 9, b.rot);
                g.fill();
                this.tmpColor.set(255, 255, 255, Math.round(Math.max(0, a)));
                g.fillColor = this.tmpColor;
                this.starPath(g, b.x, b.y, s * 0.55, s * 0.32, 9, b.rot + 0.2);
                g.fill();
                break;
            }
            case 'drop': {
                // Juice drop, stretched along its flight like a streak
                const w = b.size * (1 - 0.55 * t);
                const stretch = 0.028;
                const a = b.a * (t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4);
                this.setStroke(g, b, a, w);
                g.moveTo(b.x - b.vx * stretch, b.y - b.vy * stretch);
                g.lineTo(b.x, b.y);
                g.stroke();
                break;
            }
            case 'dot': {
                const r = lerp(b.size, b.endSize, t);
                this.setFill(g, b, b.a * (t < 0.5 ? 1 : 1 - (t - 0.5) / 0.5));
                g.circle(b.x, b.y, Math.max(0.5, r));
                g.fill();
                break;
            }
            case 'puff': {
                // Dust cloud: swells and thins out
                const r = lerp(b.size, b.endSize, easeOut(t));
                const a = b.a * (t < 0.15 ? t / 0.15 : Math.pow(1 - (t - 0.15) / 0.85, 1.5));
                this.setFill(g, b, a * 0.55);
                g.circle(b.x, b.y, r);
                g.fill();
                this.setFill(g, b, a * 0.45);
                g.circle(b.x - r * 0.25, b.y + r * 0.2, r * 0.7);
                g.fill();
                break;
            }
            case 'splinter': {
                // Tumbling wood sliver
                const len = b.size * (t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3 * 0.6);
                const a = b.a * (t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3);
                const dx = Math.cos(b.rot) * len * 0.5, dy = Math.sin(b.rot) * len * 0.5;
                this.setStroke(g, b, a, b.width);
                g.moveTo(b.x - dx, b.y - dy);
                g.lineTo(b.x + dx, b.y + dy);
                g.stroke();
                break;
            }
            case 'ray': {
                // Cartoon impact line shooting out from the centre
                const d = lerp(b.size, b.endSize, easeOut(t));
                const len = b.width * 5 * (1 - t);
                const cx = Math.cos(b.rot), cy = Math.sin(b.rot);
                this.setStroke(g, b, b.a * (1 - t), b.width * (1 - t * 0.7));
                g.moveTo(b.x + cx * d, b.y + cy * d);
                g.lineTo(b.x + cx * (d + len), b.y + cy * (d + len));
                g.stroke();
                break;
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------------------
// The effects

const STAR_GOLD: RGB = [255, 204, 40];
const STAR_LIGHT: RGB = [255, 234, 120];
const STAR_ORANGE: RGB = [255, 158, 24];
/** Sparkle colours for a star's trail into the HUD. */
export const STAR_TRAIL: RGB[] = [[255, 204, 40], [255, 234, 120], [255, 158, 24]];
const WHITE: RGB = [255, 255, 255];

/** Juice colours per fruit (sprite frame name): [main, light, extra]. */
export const FRUIT_COLORS: { [name: string]: RGB[] } = {
    Apple: [[226, 32, 48], [255, 104, 104], [255, 70, 80]],
    Banana: [[255, 212, 46], [255, 240, 150], [240, 180, 30]],
    Orange: [[255, 146, 26], [255, 196, 82], [255, 120, 16]],
    Watermelon: [[255, 58, 88], [255, 128, 146], [72, 182, 64]],
};

const punchTweens = new WeakMap<Node, Tween<Node>>();

const WOOD_COLORS: RGB[] = [[204, 136, 48], [158, 98, 34], [232, 178, 96]];

export class HitEffects {

    /** Star picked up: golden flash, ring and a burst of twinkles. (The star itself flies to the HUD.) */
    static starCollect(parent: Node, pos: Vec3, size: number) {
        const fx = HitBurst.create(parent, pos);
        const s = size / 70;
        fx.add('glow', { color: STAR_GOLD, a: 255, size: 24 * s, endSize: 105 * s, life: 0.35 });
        fx.add('glow', { color: WHITE, a: 255, size: 12 * s, endSize: 48 * s, life: 0.18 });
        fx.add('ring', { color: STAR_GOLD, a: 255, size: 22 * s, endSize: 120 * s, width: 10 * s, life: 0.4 });
        fx.add('ring', { color: WHITE, a: 220, size: 14 * s, endSize: 80 * s, width: 4 * s, life: 0.3, delay: 0.06 });

        const n = 10;
        for (let i = 0; i < n; i++) {
            const ang = (i / n) * Math.PI * 2 + rand(-0.25, 0.25);
            const speed = rand(260, 440) * s;
            fx.add('spark', {
                color: i % 3 === 0 ? STAR_ORANGE : (i % 3 === 1 ? STAR_LIGHT : STAR_GOLD),
                vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, drag: 4.5, gravity: 60,
                size: rand(15, 24) * s, rot: rand(0, Math.PI), spin: rand(-5, 5), life: rand(0.5, 0.75),
            });
        }
        for (let i = 0; i < 12; i++) {
            const ang = rand(0, Math.PI * 2);
            const speed = rand(120, 380) * s;
            fx.add('dot', {
                color: pick([STAR_GOLD, STAR_LIGHT, WHITE]),
                vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, drag: 3.5, gravity: 160,
                size: rand(2.5, 4.5) * s, endSize: 0.5, life: rand(0.5, 0.85), delay: rand(0, 0.08),
            });
        }
    }

    /**
     * Fruit squashed: the fruit swells and vanishes in a splash of juice.
     * dir = which way the car was going (1 right, -1 left).
     */
    static fruitCollect(parent: Node, pos: Vec3, size: number, colors: RGB[], fruitFrame: SpriteFrame, dir: number) {
        const fx = HitBurst.create(parent, pos);
        const s = size / 80;
        const [main, light] = colors;

        fx.addPiece(fruitFrame, size, { pop: true, life: 0.18 });
        fx.add('glow', { color: main, a: 170, size: 18 * s, endSize: 85 * s, life: 0.28 });
        fx.add('glow', { color: WHITE, a: 230, size: 10 * s, endSize: 40 * s, life: 0.14 });
        fx.add('ring', { color: light, a: 230, size: 20 * s, endSize: 95 * s, width: 7 * s, life: 0.32 });

        // Juice: mostly up and forwards, falling back down
        for (let i = 0; i < 22; i++) {
            const ang = Math.PI / 2 + rand(-1.35, 1.35) - dir * 0.25;
            const speed = rand(260, 640) * s;
            fx.add('drop', {
                color: pick(colors),
                vx: Math.cos(ang) * speed + dir * 60, vy: Math.sin(ang) * speed, gravity: 1500, drag: 0.8,
                size: rand(8, 14) * s, life: rand(0.45, 0.8), delay: rand(0, 0.04),
            });
        }
        // Little splats close by
        for (let i = 0; i < 8; i++) {
            const ang = rand(0, Math.PI * 2);
            const speed = rand(90, 240) * s;
            fx.add('dot', {
                color: pick([main, light]),
                vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed + 80, gravity: 700, drag: 2,
                size: rand(4, 8) * s, endSize: 1, life: rand(0.35, 0.6),
            });
        }
    }

    /** Big fruit basket collected: a golden burst of twinkles with a splash of mixed fruit juice. */
    static basketCollect(parent: Node, pos: Vec3, size: number, dir: number) {
        const fx = HitBurst.create(parent, pos);
        // A bonus: bigger than a single fruit's splash even though the basket is small in the level
        const s = Math.max(size, 80) / 80 * 1.25;
        fx.add('glow', { color: STAR_GOLD, a: 255, size: 25 * s, endSize: 130 * s, life: 0.4 });
        fx.add('ring', { color: STAR_GOLD, a: 255, size: 25 * s, endSize: 140 * s, width: 10 * s, life: 0.45 });
        fx.add('ring', { color: WHITE, a: 220, size: 15 * s, endSize: 95 * s, width: 4 * s, life: 0.35, delay: 0.08 });
        for (let i = 0; i < 12; i++) {
            const ang = (i / 12) * Math.PI * 2 + rand(-0.2, 0.2);
            const speed = rand(280, 480) * s;
            fx.add('spark', {
                color: pick([STAR_ORANGE, STAR_LIGHT, STAR_GOLD]),
                vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, drag: 4.5, gravity: 60,
                size: rand(13, 21) * s, rot: rand(0, Math.PI), spin: rand(-6, 6), life: rand(0.5, 0.75),
            });
        }
        const allColors = Object.keys(FRUIT_COLORS).map(k => FRUIT_COLORS[k][0]);
        for (let i = 0; i < 16; i++) {
            const ang = Math.PI / 2 + rand(-1.3, 1.3);
            const speed = rand(280, 600) * s;
            fx.add('drop', {
                color: pick(allColors),
                vx: Math.cos(ang) * speed + dir * 60, vy: Math.sin(ang) * speed, gravity: 1500, drag: 0.8,
                size: rand(8, 13) * s, life: rand(0.5, 0.8),
            });
        }
    }

    /**
     * Car crashed into a box or a tree stump (or a snowman): a hit flash with cartoon impact lines, dust, flying
     * splinters (`chipColors`: wood, or snow) and its pieces (a box's planks, a snowman's hat, head and body)
     * tumbling away in the car's direction.
     */
    static obstacleHit(parent: Node, pos: Vec3, size: number, plankFrames: SpriteFrame[], plankScale: number, dir: number, dustColor: RGB, chipColors: RGB[] = WOOD_COLORS) {
        const fx = HitBurst.create(parent, pos);
        const s = size / 80;

        fx.add('burst', { color: [255, 206, 46], a: 255, size: 20 * s, endSize: 62 * s, rot: rand(0, 1), life: 0.22, front: false });
        const rays = 8;
        for (let i = 0; i < rays; i++) {
            fx.add('ray', {
                color: [255, 236, 150], a: 255, rot: (i / rays) * Math.PI * 2 + Math.PI / rays + rand(-0.12, 0.12),
                size: 40 * s, endSize: rand(85, 110) * s, width: rand(6, 8) * s, life: 0.26,
            });
        }

        // Dust, kicked up and rolling a little the way the car was going
        for (let i = 0; i < 8; i++) {
            fx.add('puff', {
                color: dustColor, a: 255,
                x: rand(-25, 25) * s, y: rand(-30, 0) * s,
                vx: rand(-130, 130) * s + dir * 80, vy: rand(20, 140) * s, drag: 2.4,
                size: rand(16, 24) * s, endSize: rand(42, 62) * s, life: rand(0.65, 1.0), delay: rand(0, 0.06),
            });
        }

        for (let i = 0; i < 12; i++) {
            const ang = Math.PI / 2 + rand(-1.4, 1.4) - dir * 0.35;
            const speed = rand(250, 620) * s;
            fx.add('splinter', {
                color: pick(chipColors),
                vx: Math.cos(ang) * speed + dir * 90, vy: Math.sin(ang) * speed, gravity: 1600, drag: 0.6,
                size: rand(14, 28) * s, width: rand(5, 7) * s, rot: rand(0, Math.PI), spin: rand(-16, 16),
                life: rand(0.55, 0.85),
            });
        }

        plankFrames.filter(Boolean).forEach((frame, i) => {
            const side = i % 2 === 0 ? -1 : 1;
            const natural = Math.max(frame.originalSize.width, frame.originalSize.height);
            fx.addPiece(frame, natural * plankScale * rand(0.75, 0.95), {
                x: rand(-10, 10) * s, y: rand(-10, 10) * s,
                vx: dir * rand(120, 380) * s + side * rand(40, 160) * s, vy: rand(380, 680) * s,
                gravity: 1700, drag: 0.3, rot: rand(-30, 30), spin: side * rand(300, 720), life: rand(0.8, 1.0),
            });
        });
    }

    /**
     * A snowman driven through (Snow, just for fun): it bursts. Everything starts at its middle at once: a bright
     * core flashes out, snowflakes (the size of the background's falling snow) shoot out all round, streaking while
     * fast, then the air slows them and they drift down; bigger clumps fly out in a ring and arc back to the
     * ground; a powder haze swells and fades. The whole burst drifts on a little with the car (`carVx`, px/s), so
     * it keeps its round shape instead of smearing.
     */
    static snowBurst(parent: Node, pos: Vec3, size: number, dir: number, carVx = 0) {
        const s = size / 80;
        const fx = SpriteBurst.create(parent, pos);
        const dot = FxTextures.snowDot();
        const drift = carVx * 0.3;
        const white: RGB = [255, 255, 255];
        const icy: RGB[] = [[208, 226, 246], [190, 212, 238]];
        // Mostly upwards and sideways (the ground is below): -30° to 210°
        const outward = () => rand(-0.17, 1.17) * Math.PI;

        // The core: a bright flash of packed snow blowing out
        fx.add({ frame: dot, color: white, alpha: 0.95, size: 40 * s, endSize: 150 * s, life: 0.22, fadeIn: 0.01, fadeOutFrom: 0.2, grow: 'out' });
        fx.add({ frame: FxTextures.glow(), glow: true, color: white, alpha: 0.8, size: 60 * s, endSize: 220 * s, life: 0.28, fadeIn: 0.01, fadeOutFrom: 0.15 });
        // Powder haze swelling out from the middle
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2 + rand(-0.3, 0.3), v = rand(160, 260) * s;
            fx.add({
                frame: FxTextures.smoke(), color: pick([white, [230, 242, 255]]), alpha: rand(0.55, 0.7),
                vx: Math.cos(a) * v + drift, vy: Math.sin(a) * v * 0.8 + 30 * s, drag: 3,
                size: 50 * s, endSize: rand(150, 200) * s, rot: rand(0, 360), spin: rand(-30, 30),
                life: rand(1.0, 1.4), fadeIn: 0.03, fadeOutFrom: 0.25,
            });
        }
        // Snowflakes shooting out all round: streaks while fast, round flakes drifting down once slowed
        for (let i = 0; i < 200; i++) {
            const a = outward(), v = rand(300, 1000) * Math.sqrt(s) * (Math.random() < 0.25 ? 0.5 : 1);
            fx.add({
                frame: dot, alpha: rand(0.85, 1), color: i % 3 === 0 ? pick(icy) : white,
                x: rand(-10, 10) * s, y: rand(-10, 10) * s,
                vx: Math.cos(a) * v + drift, vy: Math.sin(a) * v,
                drag: rand(3, 4.2), gravity: rand(140, 240), stretch: 0.004,
                size: Math.random() < 0.85 ? rand(6, 11) : rand(11, 15),
                life: rand(1.1, 2.0), fadeIn: 0.01, fadeOutFrom: 0.6,
            });
        }
        // Bigger clumps flying out in a ring and arcing back down
        for (let i = 0; i < 18; i++) {
            const a = outward(), v = rand(380, 720) * Math.sqrt(s);
            fx.add({
                frame: dot, alpha: 1, color: i % 2 ? white : icy[0],
                vx: Math.cos(a) * v + drift, vy: Math.sin(a) * v, drag: 1.2, gravity: 1100,
                size: rand(13, 19), endSize: rand(9, 13), life: rand(0.8, 1.1), fadeOutFrom: 0.75, grow: 'linear',
            });
        }
        // Tiny glints catching the light
        for (let i = 0; i < 10; i++) {
            const a = outward(), r = rand(40, 130) * s;
            fx.add({
                frame: FxTextures.flare(), glow: true, color: pick([white, [200, 232, 255]]),
                x: Math.cos(a) * r, y: Math.sin(a) * r, vx: drift, size: 3, endSize: rand(14, 20), rot: rand(0, 45), spin: 90,
                delay: rand(0.05, 0.5), life: rand(0.35, 0.5), fadeIn: 0.35, fadeOutFrom: 0.5, grow: 'pop',
            });
        }
    }

    /**
     * Does the snow burst's one-time work up front (at the start of a Snow level), so the first snowman doesn't
     * hitch: makes its pictures and builds the particles for `bursts` bursts (they are kept and reused). They are
     * drawn once, invisibly, so their pictures are also ready on the graphics card.
     */
    static prewarmSnowBurst(parent: Node, bursts = 2) {
        const dot = FxTextures.snowDot(), smoke = FxTextures.smoke(), flare = FxTextures.flare(), glow = FxTextures.glow();
        FxTextures.additiveMaterial();
        for (let b = 0; b < bursts; b++) {
            const fx = SpriteBurst.create(parent, new Vec3(0, 0, 0));
            const add = (frame: SpriteFrame, n: number, additive = false) => {
                for (let i = 0; i < n; i++) fx.add({ frame, glow: additive, alpha: 0.004, size: 4, life: 0.05, fadeIn: 0, fadeOutFrom: 1 });
            };
            // As many as snowBurst uses: the core, haze, flakes, clumps and glints
            add(dot, 1 + 200 + 18);
            add(glow, 1, true);
            add(smoke, 8);
            add(flare, 10, true);
        }
    }

    /**
     * Beach: the car crashing into the water. Water shoots up and forward in a fan of drops and streaks that fall
     * back down, with white foam, a bright flash and a light spray mist. `carVx` (px/s) carries it along a little.
     */
    static waterSplash(parent: Node, pos: Vec3, size: number, carVx = 0) {
        const s = size / 80;
        const fx = SpriteBurst.create(parent, pos);
        const dot = FxTextures.snowDot();
        const drift = carVx * 0.25;
        const white: RGB = [255, 255, 255];
        const blues: RGB[] = [[120, 214, 250], [80, 190, 240], [170, 232, 255], [60, 165, 225]];
        // Mostly up, leaning forward (the car's way): 20° to 160°
        const fan = () => rand(0.11, 0.89) * Math.PI;

        fx.add({ frame: FxTextures.glow(), glow: true, color: [200, 240, 255], alpha: 0.7, size: 60 * s, endSize: 200 * s, life: 0.25, fadeIn: 0.01, fadeOutFrom: 0.15 });
        // Spray mist
        for (let i = 0; i < 7; i++) {
            const a = fan(), v = rand(120, 240) * s;
            fx.add({
                frame: FxTextures.smoke(), color: pick([white, [205, 238, 255]]), alpha: rand(0.4, 0.55),
                vx: Math.cos(a) * v + drift, vy: Math.sin(a) * v, drag: 2.5, gravity: 60,
                size: 50 * s, endSize: rand(140, 190) * s, rot: rand(0, 360), spin: rand(-30, 30),
                life: rand(0.8, 1.1), fadeIn: 0.03, fadeOutFrom: 0.2,
            });
        }
        // Drops: streaks while fast, falling back down
        for (let i = 0; i < 130; i++) {
            const a = fan(), v = rand(350, 1100) * Math.sqrt(s) * (Math.random() < 0.3 ? 0.55 : 1);
            fx.add({
                frame: dot, alpha: rand(0.8, 1), color: i % 4 === 0 ? white : pick(blues),
                x: rand(-20, 20) * s, y: rand(-5, 10) * s,
                vx: Math.cos(a) * v + drift, vy: Math.sin(a) * v,
                drag: rand(1.2, 2), gravity: rand(1300, 1800), stretch: 0.005,
                size: Math.random() < 0.8 ? rand(6, 11) : rand(11, 16),
                life: rand(0.7, 1.2), fadeIn: 0.01, fadeOutFrom: 0.7,
            });
        }
        // Foam blobs
        for (let i = 0; i < 16; i++) {
            const a = fan(), v = rand(250, 600) * Math.sqrt(s);
            fx.add({
                frame: dot, alpha: 1, color: white,
                vx: Math.cos(a) * v + drift, vy: Math.sin(a) * v, drag: 1.5, gravity: 1400,
                size: rand(14, 22), endSize: rand(8, 12), life: rand(0.6, 0.9), fadeOutFrom: 0.7, grow: 'linear',
            });
        }
    }

    /** Bubbles rising from something under water: a few small light rings wobbling up and fading. */
    static bubbles(parent: Node, pos: Vec3, count = 3) {
        const fx = SpriteBurst.create(parent, pos);
        const dot = FxTextures.ring();
        for (let i = 0; i < count; i++) {
            fx.add({
                frame: dot, alpha: rand(0.6, 0.9), color: [225, 248, 255],
                x: rand(-30, 30), y: rand(-10, 10), vx: rand(-20, 20), vy: rand(60, 130), drag: 0.5,
                size: rand(7, 14), endSize: rand(10, 18), delay: rand(0, 0.25), life: rand(0.5, 0.9), fadeIn: 0.1, fadeOutFrom: 0.7,
            });
        }
    }

    /** The water splash's one-time work up front (see prewarmSnowBurst). */
    static prewarmWaterSplash(parent: Node) {
        const fx = SpriteBurst.create(parent, new Vec3(0, 0, 0));
        const add = (frame: SpriteFrame, n: number, additive = false) => {
            for (let i = 0; i < n; i++) fx.add({ frame, glow: additive, alpha: 0.004, size: 4, life: 0.05, fadeIn: 0, fadeOutFrom: 1 });
        };
        add(FxTextures.snowDot(), 130 + 16);
        add(FxTextures.glow(), 1, true);
        add(FxTextures.smoke(), 7);
    }

    /** Small twinkle on a HUD icon when something lands in it. */
    static hudSparkle(uiNode: Node, worldPos: Vec3, color: RGB = STAR_GOLD) {
        const fx = HitBurst.create(uiNode, worldPos, true);
        fx.add('ring', { color, a: 255, size: 10, endSize: 46, width: 5, life: 0.3 });
        for (let i = 0; i < 6; i++) {
            const ang = (i / 6) * Math.PI * 2 + rand(-0.3, 0.3);
            const speed = rand(110, 190);
            fx.add('spark', {
                color: i % 2 ? STAR_ORANGE : STAR_GOLD,
                vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, drag: 6,
                size: rand(7, 11), rot: rand(0, Math.PI), spin: rand(-6, 6), life: rand(0.3, 0.45),
            });
        }
    }

    /**
     * A copy of a collected item flies from where it was in the level to a HUD icon, then `onArrive` runs.
     * The game camera zooms in and out, so the start is found through the screen position.
     */
    static flyToHud(frame: SpriteFrame, worldPos: Vec3, worldSize: number, gameCam: Camera, uiCam: Camera,
        uiNode: Node, target: Node, duration: number, endScale: number, onArrive: () => void,
        trail: RGB[] = null, shine: RGB = null) {
        if (!frame || !gameCam || !uiCam || !target?.isValid) { onArrive(); return; }

        const uiTr = uiNode.getComponent(UITransform);
        if (!uiTr) { onArrive(); return; }
        const screen = gameCam.worldToScreen(worldPos, new Vec3());
        const startWorld = uiCam.screenToWorld(screen, new Vec3());
        startWorld.z = 0;
        const start = uiTr.convertToNodeSpaceAR(startWorld, new Vec3());
        const end = uiTr.convertToNodeSpaceAR(target.getWorldPosition(), new Vec3());
        start.z = end.z = 0;

        // Rays of light behind the item that travel and shrink with it (made first so they draw behind it)
        const shineFx = shine ? HitBurst.create(uiNode, new Vec3()) : null;

        const node = new Node('FlyToHud');
        node.layer = uiNode.layer;
        uiNode.addChild(node);
        const tr = node.addComponent(UITransform);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = frame;

        const targetTr = target.getComponent(UITransform);
        const endSize = (targetTr ? Math.max(targetTr.width, targetTr.height) * Math.abs(target.worldScale.x) : 50) * endScale;
        const startSize = worldSize * uiCam.orthoHeight / gameCam.orthoHeight;
        const aspect = frame.rect.height > 0 ? frame.rect.width / frame.rect.height : 1;
        // Size the node to the target icon and scale it: starts at the item's on-screen size
        if (aspect >= 1) tr.setContentSize(endSize, endSize / aspect); else tr.setContentSize(endSize * aspect, endSize);
        const s0 = startSize / endSize;
        node.setPosition(start);
        node.setScale(s0, s0, 1);

        if (shineFx) {
            shineFx.followNode(node);
            shineFx.node.setPosition(start);
            shineFx.add('sunburst', {
                color: shine, a: 255, size: startSize * 0.3, endSize: startSize * 1.15,
                n: 12, rot: rand(0, 1), spin: 1.4, life: 0.12 + duration * 0.75,
            });
        }

        // Curve: up and away from the target first, then swooping into it
        const ctrl = new Vec3(
            start.x + (start.x - end.x) * 0.25,
            Math.max(start.y, end.y) + 140,
            0,
        );
        const popTo = new Vec3(start.x, start.y + 25, 0);
        const state = { p: 0 };
        const tmp = new Vec3();

        if (trail?.length) {
            // Twinkles left along the path just as the item passes (the path and timing are known up front),
            // drawn behind the item
            const fx = HitBurst.create(uiNode, new Vec3());
            fx.node.setSiblingIndex(node.getSiblingIndex());
            const steps = 22;
            for (let i = 1; i < steps; i++) {
                const k = i / steps;
                const p = 1 - Math.cos(k * Math.PI / 2); // same 'sineIn' easing as the flight
                const q = 1 - p;
                const x = q * q * popTo.x + 2 * q * p * ctrl.x + p * p * end.x;
                const y = q * q * popTo.y + 2 * q * p * ctrl.y + p * p * end.y;
                const shrink = lerp(1, 0.6, k);
                fx.add('spark', {
                    color: pick(trail), x: x + rand(-6, 6), y: y + rand(-6, 6),
                    vx: rand(-25, 25), vy: rand(-35, 5), drag: 2,
                    size: rand(8, 12) * shrink, rot: rand(0, Math.PI), spin: rand(-4, 4),
                    delay: 0.12 + duration * k, life: rand(0.28, 0.4),
                });
                if (i % 2 === 0) {
                    fx.add('dot', {
                        color: WHITE, x: x + rand(-10, 10), y: y + rand(-10, 10),
                        vx: rand(-20, 20), vy: rand(-50, -10), gravity: 60,
                        size: rand(1.5, 2.5), endSize: 0.5, delay: 0.12 + duration * k, life: rand(0.3, 0.45),
                    });
                }
            }
        }

        tween(node)
            .to(0.12, { scale: new Vec3(s0 * 1.35, s0 * 1.35, 1), position: popTo }, { easing: 'backOut' })
            .call(() => {
                tween(state)
                    .to(duration, { p: 1 }, {
                        easing: 'sineIn',
                        onUpdate: () => {
                            if (!node.isValid) return;
                            const p = state.p, q = 1 - p;
                            tmp.set(
                                q * q * popTo.x + 2 * q * p * ctrl.x + p * p * end.x,
                                q * q * popTo.y + 2 * q * p * ctrl.y + p * p * end.y,
                                0,
                            );
                            node.setPosition(tmp);
                            const sc = lerp(s0 * 1.35, 1, p);
                            node.setScale(sc, sc, 1);
                            node.angle = 360 * easeOut(p);
                        },
                    })
                    .call(() => {
                        // Left the level while it was flying: nothing to land in
                        if (!node.isValid) return;
                        node.destroy();
                        onArrive();
                    })
                    .start();
            })
            .start();
    }

    /** Quick squash-and-stretch on a HUD icon. Only its scale is touched, so other tweens on it keep running. */
    static punch(node: Node, amount = 1.3) {
        if (!node?.isValid) return;
        punchTweens.get(node)?.stop();
        node.setScale(1, 1, 1);
        const t = tween(node)
            .to(0.07, { scale: new Vec3(amount, amount, 1) }, { easing: 'quadOut' })
            .to(0.25, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' })
            .start();
        punchTweens.set(node, t);
    }
}
