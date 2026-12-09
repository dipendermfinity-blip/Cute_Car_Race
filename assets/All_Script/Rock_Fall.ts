import { Color, Graphics, Node, Sprite, UITransform, Vec3 } from 'cc';
import { FxTextures } from './Fx_Textures';
import { Audio_Script } from './Audio_Script';

/** What RockFall needs to know about the car and the view each frame (TerrainManager gives it). All in the
 *  ground's space (the layers'), x as world x along the track. */
export interface RockFallView {
    /** The car's middle, and how fast it is going along x (px/s). */
    carX(): number;
    carVx(): number;
    /** Points on the car (its body and wheels) with a radius each, to see whether a rock hits it. */
    carPoints(): { x: number; y: number; r: number }[];
    /** The top of the screen (height, the ground's space). */
    viewTop(): number;
    /** The left and right edges of the screen (world x). */
    viewSpan(): [number, number];
    /** The ground's height at world x. */
    groundAt(x: number): number;
    /** A point in the ground's space, in the level's (Canvas) space, for hit effects. */
    toCanvas(x: number, y: number): Vec3;
    /** The level's (Canvas) root, for hit effects. */
    canvas: Node;
    /** World x minus the layers' x. */
    offset(): number;
}

type Rock = { node: Node; frame: number; x: number; y: number; vx: number; vy: number; r: number; spin: number; delay: number; extra: number; hit: boolean; shadow: Node; shadowSprite: Sprite };
/** A bit of a broken boulder: a chunk or gravel (bouncing and rolling on the ground), or a puff of dust. */
type Piece = { node: Node; sprite: Sprite; color: Color; dust: boolean; x: number; y: number; vx: number; vy: number; half: number;
    size: number; end: number; age: number; life: number; alpha: number; bounce: number };
type Grain = { x: number; y: number; vy: number; size: number };

/**
 * Cave: every so often the cave shakes and rocks drop from the ceiling. First a warning: a rumble, the screen
 * shaking harder and harder, dust and pebbles trickling down and shadows darkening on the ground where the rocks
 * will land; then a few boulders drop there and smash. They're aimed at where the car will be if it keeps going as
 * it is, so speed up or brake to get out from under them. A boulder that hits the car knocks it like an obstacle
 * (TerrainManager's onHit), and bounces off.
 *
 * Drawn in the ground's space: the dust and shadows behind the car, the rocks in front of it. TerrainManager calls
 * update() every frame.
 */
export class RockFall {
    /** How long the warning lasts (s), how hard rocks fall (px/s²), and how far above the screen they start (px). */
    static readonly WARN = 1.9;
    private static readonly GRAVITY = 2600;
    private static readonly ABOVE = 80;
    /** Calm between rockfalls (s, random between), at level 1 and level 10; the first one after this long. */
    private static readonly GAP_FIRST: [number, number] = [7, 11];
    private static readonly GAP_LAST: [number, number] = [4.5, 7];
    private static readonly FIRST: [number, number] = [5, 7];
    /** How many boulders (level 1, level 10), how far apart they land (px), and how big they are (radius px). */
    private static readonly COUNT: [number, number] = [3, 5];
    private static readonly SPACING = 150;
    private static readonly SIZE: [number, number] = [32, 52];

    private static readonly DUST = new Color(168, 132, 120, 255);

    private view: RockFallView;
    private back: Node;
    private front: Node;
    private dustG: Graphics;
    /** The warning sign at the top of the screen, over where the rocks will fall (or at the edge, pointing on) */
    private sign: Node;
    private level: number;
    private phase: "calm" | "warn" | "drop" = "calm";
    private timer: number;
    /** Where this rockfall's boulders land (world x), and the boulders on their way. */
    private targets: { x: number; r: number }[] = [];
    private rocks: Rock[] = [];
    private grains: Grain[] = [];
    private pebbles: Rock[] = [];
    private struck = false;
    private dustDue = 0;
    private wideDue = 0;
    private pieces: Piece[] = [];
    /** The broken bits: dust under the chunks */
    private burstDust: Node;
    private burstChunks: Node;
    private time = 0;

    constructor(backLayer: Node, frontLayer: Node, level: number, view: RockFallView) {
        this.view = view;
        this.level = (Math.max(1, Math.min(10, level)) - 1) / 9;
        this.timer = RockFall.rand(RockFall.FIRST);
        this.back = this.makeNode("Rockfall_Back", backLayer);
        this.dustG = this.makeNode("Dust", this.back).addComponent(Graphics);
        this.front = this.makeNode("Rockfall", frontLayer);
        this.burstDust = this.makeNode("Burst_Dust", this.front);
        this.burstChunks = this.makeNode("Burst_Chunks", this.front);
        this.makeSign();
    }

    /** A yellow warning triangle with a "!" (fill and outline on their own nodes: strokes after a fill get lost). */
    private makeSign() {
        this.sign = this.makeNode("Rockfall_Sign", this.front);
        const tri = (g: Graphics, s: number) => {
            const r = 6;
            const pts = [[0, 46 * s], [-50 * s, -38 * s], [50 * s, -38 * s]];
            // (Rounded corners)
            for (let i = 0; i < 3; i++) {
                const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % 3];
                const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
                if (i === 0) g.moveTo(ax + dx / d * r, ay + dy / d * r);
                g.lineTo(bx - dx / d * r, by - dy / d * r);
                const [cx, cy] = pts[(i + 2) % 3];
                const ex = cx - bx, ey = cy - by, e = Math.hypot(ex, ey);
                g.quadraticCurveTo(bx, by, bx + ex / e * r, by + ey / e * r);
            }
            g.close();
        };
        const fill = this.makeNode("Fill", this.sign).addComponent(Graphics);
        fill.fillColor = new Color(70, 30, 20, 255);
        tri(fill, 1.18);
        fill.fill();
        fill.fillColor = new Color(255, 200, 40, 255);
        tri(fill, 1);
        fill.fill();
        // The "!"
        fill.fillColor = new Color(70, 30, 20, 255);
        fill.moveTo(-6, 22); fill.lineTo(6, 22); fill.lineTo(4, -12); fill.lineTo(-4, -12); fill.close();
        fill.fill();
        fill.circle(0, -24, 6);
        fill.fill();
        this.sign.active = false;
    }

    private makeNode(name: string, parent: Node): Node {
        const n = new Node(name);
        n.layer = parent.layer;
        n.addComponent(UITransform);
        parent.addChild(n);
        return n;
    }

    /**
     * Every frame (world time).
     * @param active   a rockfall may start (not while the level is over or a tutorial runs); one under way finishes
     * @param onRumble how hard the cave shakes now (0-1), every frame of the warning
     * @param onHit    a boulder hit the car (once per rockfall)
     */
    update(dt: number, active: boolean, onRumble: (k: number) => void, onHit: () => void) {
        this.time += dt;
        this.timer -= dt;
        const v = this.view;
        if (this.phase === "calm") {
            if (this.timer <= 0 && active) this.startWarning();
        } else if (this.phase === "warn") {
            if (!active) { this.endWarning(); }
            else {
                const k = 1 - this.timer / RockFall.WARN;
                onRumble(k);
                if (this.timer <= 0) this.drop();
            }
        } else if (this.phase === "drop" && !this.rocks.length) {
            this.phase = "calm";
            this.timer = RockFall.rand(RockFall.mix(RockFall.GAP_FIRST, RockFall.GAP_LAST, this.level));
        }

        this.updateRocks(dt, onHit);
        this.updatePieces(dt);
        this.updateDust(dt);
    }

    /** The warning starts: picks where the boulders land, where the car will be by then if it keeps going. */
    private startWarning() {
        const v = this.view;
        this.phase = "warn";
        this.timer = RockFall.WARN;
        this.struck = false;
        const n = Math.round(RockFall.COUNT[0] + (RockFall.COUNT[1] - RockFall.COUNT[0]) * this.level * Math.random() + Math.random() * 0.6);
        // Each lands where the car will be by then if it keeps going as it is (plus its place in the spread): the
        // warning, its turn to let go, and its fall from above the screen
        const x0 = v.carX(), vx = v.carVx(), top = v.viewTop() + RockFall.ABOVE;
        this.targets = [];
        for (let i = 0; i < n; i++) {
            const r = RockFall.SIZE[0] + Math.random() * (RockFall.SIZE[1] - RockFall.SIZE[0]);
            const rock = this.makeRock(r);
            rock.delay = i * 0.07 + Math.random() * 0.12;
            rock.extra = Math.random() * 60;
            const spread = (i - (n - 1) / 2) * RockFall.SPACING + (Math.random() - 0.5) * 50;
            let x = x0 + spread;
            for (let k = 0; k < 3; k++) {
                const h = Math.max(50, top + r + rock.extra - r * 0.6 - v.groundAt(x));
                const fall = (-150 + Math.sqrt(150 * 150 + 2 * RockFall.GRAVITY * h)) / RockFall.GRAVITY;
                x = x0 + vx * (RockFall.WARN + rock.delay + fall) + spread;
            }
            rock.x = x;
            rock.node.active = false;
            this.targets.push({ x, r });
            this.rocks.push(rock);
        }
        this.sign.active = true;
        Audio_Script.instance?.oneShot("fx_rumble", 0.9);
    }

    /** The level stopped (it ended, or a tutorial): no rockfall after all. */
    private endWarning() {
        for (const r of this.rocks) { r.node.destroy(); r.shadow.destroy(); }
        this.rocks = [];
        this.sign.active = false;
        this.phase = "calm";
        this.timer = RockFall.rand(RockFall.mix(RockFall.GAP_FIRST, RockFall.GAP_LAST, this.level));
    }

    /** The boulders let go, one after another, from just above the screen. */
    private drop() {
        this.phase = "drop";
        this.sign.active = false;
        const top = this.view.viewTop() + RockFall.ABOVE;
        for (const r of this.rocks) {
            r.y = top + r.r + r.extra;
            r.vy = -150;
            r.vx = 0;
        }
    }

    private makeRock(radius: number): Rock {
        const frames = FxTextures.rocks(), frame = Math.floor(Math.random() * frames.length);
        const node = this.makeNode("Boulder", this.front);
        node.getComponent(UITransform).setContentSize(radius * 2.3, radius * 2.3);
        const sp = node.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = frames[frame];
        node.angle = Math.random() * 360;
        const shadow = this.makeNode("Shadow", this.back);
        shadow.setSiblingIndex(0);
        const ss = shadow.addComponent(Sprite);
        ss.sizeMode = Sprite.SizeMode.CUSTOM;
        ss.spriteFrame = FxTextures.glow();
        ss.color = new Color(20, 8, 8, 0);
        return { node, frame, x: 0, y: 0, vx: 0, vy: 0, r: radius, spin: (Math.random() - 0.5) * 400, delay: 0, extra: 0, hit: false, shadow, shadowSprite: ss };
    }

    private updateRocks(dt: number, onHit: () => void) {
        const v = this.view, o = v.offset();
        const warnK = this.phase === "warn" ? 1 - this.timer / RockFall.WARN : 1;
        for (let i = this.rocks.length - 1; i >= 0; i--) {
            const r = this.rocks[i];
            const ground = v.groundAt(r.x);
            // The shadow: darker and tighter as the rock comes down
            let near = 0.35 * warnK;
            if (this.phase === "drop") {
                const h = Math.max(0, r.y - r.r - ground);
                near = 0.35 + 0.4 * Math.max(0, 1 - h / 700);
            }
            const sw = r.r * (3.2 - 1.2 * near);
            r.shadow.getComponent(UITransform).setContentSize(sw, sw * 0.32);
            r.shadow.setPosition(r.x - o, ground + 2, 0);
            r.shadowSprite.color = new Color(20, 8, 8, Math.round(255 * near * (0.85 + 0.15 * Math.sin(this.time * 9))));
            if (this.phase !== "drop") continue;

            if (r.delay > 0) { r.delay -= dt; continue; }
            r.node.active = true;
            r.vy -= RockFall.GRAVITY * dt;
            r.x += r.vx * dt;
            r.y += r.vy * dt;
            r.node.angle += r.spin * dt;
            r.node.setPosition(r.x - o, r.y, 0);

            // Hits the car (once per rockfall): bounces off it
            if (!r.hit && !this.struck) {
                for (const p of v.carPoints()) {
                    if (Math.hypot(p.x - r.x, p.y - r.y) < r.r * 0.85 + p.r) {
                        r.hit = this.struck = true;
                        r.vy = 520;
                        r.vx = (r.x < v.carX() ? -1 : 1) * 260;
                        r.spin *= -1.5;
                        this.smash(r, 0.6);
                        onHit();
                        break;
                    }
                }
            }
            // Lands: smashes to pieces
            if (r.vy < 0 && r.y - r.r * 0.6 <= ground) {
                this.smash(r, 1);
                r.node.destroy();
                r.shadow.destroy();
                this.rocks.splice(i, 1);
            }
        }
    }

    /**
     * A boulder breaks up: a few big chunks of it thrown up and out, bouncing and rolling to a stop; a spray of
     * gravel; and a cloud of dust rolling out low along the ground both ways.
     * @param size  1 on the ground; smaller where it breaks on the car (it carries on and breaks again on the ground)
     */
    private smash(r: Rock, size: number) {
        const v = this.view, s = r.r / 40 * size;
        const ground = v.groundAt(r.x);
        const y0 = Math.max(ground + 6, r.y - r.r * 0.4);
        const rnd = (a: number, b: number) => a + Math.random() * (b - a);
        // Dust: rolling out along the ground, rising a little
        const dusts = Math.round(13 * size + 3);
        for (let i = 0; i < dusts; i++) {
            const side = i % 2 ? 1 : -1;
            const p = this.piece(true);
            p.x = r.x + side * rnd(0, r.r * 1.2);
            p.y = ground + rnd(10, 50) * s;
            p.vx = side * rnd(250, 900) * s;
            p.vy = rnd(40, 260) * s;
            p.size = rnd(70, 110) * s;
            p.end = rnd(230, 330) * s;
            p.life = rnd(0.9, 1.5);
            p.alpha = rnd(0.75, 0.95);
            p.node.angle = Math.random() * 360;
            const c = rnd(-14, 14);
            p.color.set(RockFall.DUST.r + c, RockFall.DUST.g + c, RockFall.DUST.b + c, 0);
        }
        // Chunks of the boulder (the same stone), and gravel
        const chunks = Math.round(rnd(5, 7) * size + 1), gravel = Math.round(16 * size);
        for (let i = 0; i < chunks + gravel; i++) {
            const big = i < chunks;
            const p = this.piece(false, r.frame);
            const out = (Math.random() - 0.5) * 2;
            p.half = big ? r.r * rnd(0.34, 0.52) * Math.max(0.7, size) : rnd(7, 13) * Math.max(0.8, s);
            p.x = r.x + out * r.r * 0.5;
            p.y = y0 + Math.random() * r.r * 0.4;
            p.vx = (out + 0.25 * Math.sign(out)) * (big ? rnd(320, 680) : rnd(500, 1100)) * s;
            p.vy = (big ? rnd(600, 1050) : rnd(700, 1350)) * Math.sqrt(s);
            p.size = p.half * 2.3;
            p.life = big ? rnd(1.6, 2.3) : rnd(0.8, 1.3);
            p.alpha = 1;
            p.bounce = big ? 0.32 : 0.45;
            p.node.angle = Math.random() * 360;
            p.color.set(big ? 255 : 225, big ? 255 : 215, big ? 255 : 210, 255);
        }
        // (Quieter the further from the car; a smaller crack where it breaks on the car)
        const near = Math.max(0.25, 1 - Math.abs(r.x - v.carX()) / 1400);
        Audio_Script.instance?.oneShot("fx_rock_smash", (0.45 + 0.55 * size) * near, 0);
    }

    private piece(dust: boolean, frame = 0): Piece {
        const node = this.makeNode(dust ? "Dust" : "Chunk", dust ? this.burstDust : this.burstChunks);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = dust ? FxTextures.softPuff() : FxTextures.rocks()[frame];
        const p: Piece = { node, sprite, color: new Color(255, 255, 255, 255), dust, x: 0, y: 0, vx: 0, vy: 0, half: 0, size: 1, end: 1, age: 0, life: 1, alpha: 1, bounce: 0 };
        this.pieces.push(p);
        return p;
    }

    private updatePieces(dt: number) {
        const v = this.view, o = v.offset();
        for (let i = this.pieces.length - 1; i >= 0; i--) {
            const p = this.pieces[i];
            p.age += dt;
            const k = p.age / p.life;
            if (k >= 1) { p.node.destroy(); this.pieces.splice(i, 1); continue; }
            let size = p.size;
            if (p.dust) {
                // Slowing as it spreads, swelling; in fast, thinning out
                p.vx *= Math.exp(-2.6 * dt);
                p.vy *= Math.exp(-1.8 * dt);
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.node.angle += p.vx * 0.04 * dt;
                size = p.size + (p.end - p.size) * (1 - Math.pow(1 - k, 2.5));
                p.color.a = Math.round(255 * p.alpha * Math.min(1, p.age / 0.08) * Math.pow(1 - k, 1.4));
            } else {
                // Flying, then bouncing and rolling along the ground to a stop
                p.vy -= RockFall.GRAVITY * 0.85 * dt;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                const floor = v.groundAt(p.x) + p.half * 0.75;
                if (p.y < floor) {
                    p.y = floor;
                    if (p.vy < -90) { p.vy = -p.vy * p.bounce; p.vx *= 0.7; }
                    else p.vy = 0;
                    p.vx *= Math.exp(-3.5 * dt);
                    // (Rolling: turns with its speed)
                    p.node.angle -= p.vx / p.half * 57.3 * dt;
                } else {
                    p.node.angle -= p.vx * 0.9 * dt;
                }
                p.color.a = Math.round(255 * Math.min(1, (1 - k) / 0.25));
            }
            p.sprite.color = p.color;
            p.node.getComponent(UITransform).setContentSize(size, size);
            p.node.setPosition(p.x - o, p.y, 0);
        }
    }

    /** During the warning: dust and pebbles trickle down from the ceiling over where the rocks will land. */
    private updateDust(dt: number) {
        const v = this.view, o = v.offset();
        if (this.phase === "warn") {
            const k = 1 - this.timer / RockFall.WARN;
            this.dustDue += (25 + 70 * k) * this.targets.length * dt;
            const top = v.viewTop() + 10;
            const [left, right] = v.viewSpan();
            // The whole ceiling crumbles a little (so it's seen even while the rocks will fall off the screen ahead)
            this.wideDue += (30 + 150 * k) * dt * (right - left) / 1000;
            while (this.wideDue >= 1) {
                this.wideDue -= 1;
                this.grains.push({ x: left + Math.random() * (right - left), y: top, vy: -(120 + Math.random() * 200), size: 1.5 + Math.random() * 2.5 });
            }
            if (Math.random() < dt * (0.5 + 3 * k)) {
                const p = this.makeRock(4 + Math.random() * 5);
                p.shadow.destroy();
                p.x = left + Math.random() * (right - left);
                p.y = top + 20;
                p.vy = -100;
                this.pebbles.push(p);
            }
            // The sign: over the first rock's spot, or at the screen's edge if that's off it; bobbing and pulsing
            const tx = this.targets[0].x, m = 130;
            const sx = Math.max(left + m, Math.min(right - m, tx));
            const pulse = 1 + 0.12 * Math.sin(this.time * 14);
            this.sign.setPosition(sx - o, top - 175 + 6 * Math.sin(this.time * 7), 0);
            const grow = Math.min(1, (RockFall.WARN - this.timer) / 0.2);
            this.sign.setScale(pulse * grow, pulse * grow, 1);
            this.sign.angle = 6 * Math.sin(this.time * 23) * (0.4 + k);
            while (this.dustDue >= 1) {
                this.dustDue -= 1;
                const t = this.targets[Math.floor(Math.random() * this.targets.length)];
                this.grains.push({ x: t.x + (Math.random() - 0.5) * t.r * 1.4, y: top, vy: -(150 + Math.random() * 200), size: 1.5 + Math.random() * 2.5 });
            }
            // A pebble now and then
            if (Math.random() < dt * 5 * this.targets.length * k) {
                const t = this.targets[Math.floor(Math.random() * this.targets.length)];
                const p = this.makeRock(5 + Math.random() * 6);
                p.shadow.destroy();
                p.x = t.x + (Math.random() - 0.5) * t.r;
                p.y = top + 20;
                p.vy = -100;
                this.pebbles.push(p);
            }
        }
        const g = this.dustG;
        g.clear();
        g.fillColor = RockFall.DUST;
        for (let i = this.grains.length - 1; i >= 0; i--) {
            const d = this.grains[i];
            d.vy -= 900 * dt;
            d.y += d.vy * dt;
            if (d.y < v.groundAt(d.x)) { this.grains.splice(i, 1); continue; }
            g.circle(d.x - o, d.y, d.size);
        }
        g.fill();
        for (let i = this.pebbles.length - 1; i >= 0; i--) {
            const p = this.pebbles[i];
            p.vy -= RockFall.GRAVITY * dt;
            p.y += p.vy * dt;
            p.node.angle += p.spin * dt;
            p.node.setPosition(p.x - o, p.y, 0);
            if (p.y - p.r < v.groundAt(p.x)) { p.node.destroy(); this.pebbles.splice(i, 1); }
        }
    }

    private static mix(a: [number, number], b: [number, number], k: number): [number, number] {
        return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    }

    private static rand([lo, hi]: [number, number]): number {
        return lo + Math.random() * (hi - lo);
    }

    destroy() {
        if (this.back.isValid) this.back.destroy();
        if (this.front.isValid) this.front.destroy();
    }
}
