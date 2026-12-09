import { Color, Graphics, Node, Sprite, UITransform } from 'cc';
import { worldHeight } from './TerrainNoise';
import { FxTextures } from './Fx_Textures';

type Bubble = { node: Node; sprite: Sprite; color: Color; x: number; y: number; vy: number; size: number; phase: number; age: number };

/**
 * Undersea: a vent in the sea floor that streams bubbles straight up. Driving over it, the bubbles lift the car
 * (TerrainManager applies `lift()`: see VENT_LIFT in Car_Physics_Config), up to the top of the stream.
 *
 * Drawn in the ground's space: the rocky vent and most of the bubbles behind the car, a few bubbles in front of it
 * (so the car is inside the stream), and a faint shimmer up the column, so the vent can be seen coming.
 * TerrainManager calls update() every frame while it is near the car.
 */
export class BubbleVent {
    /** How high the bubbles lift the car (px over the vent; the lift fades over the top part), and how wide the
     *  stream is (px each side of the middle; the lift fades over the outer part). */
    static readonly HEIGHT = 560;
    static readonly HALF_WIDTH = 150;
    /** The rocky vent: half its width and its height. */
    private static readonly MOUND_HALF = 78;
    private static readonly MOUND_H = 34;
    /** Bubbles: how many a second, how fast they rise (px/s, random between), how big (px, random between). */
    private static readonly RATE = 42;
    private static readonly RISE: [number, number] = [230, 360];
    private static readonly SIZE: [number, number] = [12, 34];
    /** Share of the bubbles that go in front of the car. */
    private static readonly FRONT_SHARE = 0.35;

    private static readonly ROCK = new Color(66, 92, 134, 255);
    private static readonly ROCK_LIGHT = new Color(108, 144, 180, 255);
    private static readonly MOUTH = new Color(22, 40, 66, 255);
    private static readonly RIM = new Color(190, 240, 255, 230);
    private static readonly BUBBLE = new Color(214, 244, 255, 255);
    private static readonly SHIMMER = new Color(190, 236, 255, 255);

    /** Where it is: world x of its middle, and the ground's height there (ground space). */
    readonly x: number;
    readonly y: number;
    private offset: number;
    private back: Node;
    private backBubbles: Node;
    private front: Node;
    private shimmer: Sprite;
    private shimmerColor = new Color();
    private bubbles: Bubble[] = [];
    private spare: Bubble[] = [];
    private spawn = 0;
    private time = Math.random() * 10;
    /** How much the stream is surging now (more bubbles while the car rides it). */
    private surge = 0;

    /**
     * @param backLayer   behind the car (the ground's space)
     * @param frontLayer  in front of the car (the ground's space)
     * @param x           world x of its middle
     * @param offset      world x minus the layers' x
     */
    constructor(backLayer: Node, frontLayer: Node, x: number, offset: number) {
        this.x = x;
        this.y = worldHeight(x);
        this.offset = offset;
        const lx = x - offset;

        this.back = this.makeNode("Vent", backLayer);
        // The shimmer up the stream (a soft glow stretched tall)
        const sh = this.makeNode("Shimmer", this.back);
        sh.getComponent(UITransform).setContentSize(BubbleVent.HALF_WIDTH * 1.9, BubbleVent.HEIGHT * 1.25);
        sh.setPosition(lx, this.y + BubbleVent.HEIGHT * 0.5, 0);
        this.shimmer = sh.addComponent(Sprite);
        this.shimmer.sizeMode = Sprite.SizeMode.CUSTOM;
        this.shimmer.spriteFrame = FxTextures.glow();
        this.shimmer.color = this.shimmerColor.set(BubbleVent.SHIMMER.r, BubbleVent.SHIMMER.g, BubbleVent.SHIMMER.b, 70);
        this.backBubbles = this.makeNode("Bubbles", this.back);
        this.drawMound(this.makeNode("Rock", this.back).addComponent(Graphics), lx);
        this.drawRim(this.makeNode("Rim", this.back).addComponent(Graphics), lx);
        this.front = this.makeNode("Vent_Bubbles", frontLayer);
    }

    private makeNode(name: string, parent: Node): Node {
        const node = new Node(name);
        node.layer = parent.layer;
        node.addComponent(UITransform);
        parent.addChild(node);
        return node;
    }

    /** The vent: a rocky lump on the ground with a dark mouth in its top. */
    private drawMound(g: Graphics, lx: number) {
        const H = BubbleVent.MOUND_HALF, T = BubbleVent.MOUND_H, x0 = this.x;
        const top = (dx: number) => {
            const k = dx / H;
            const hump = Math.pow(Math.max(0, 1 - k * k), 0.7) * T;
            // (A bit lumpy, and a dip at the middle where the mouth is)
            const lump = 3 * Math.sin(dx * 0.21) + 2 * Math.sin(dx * 0.53 + 1);
            const dip = 9 * Math.exp(-(dx * dx) / (26 * 26));
            return worldHeight(x0 + dx) + Math.max(0, hump + lump * (hump / T) - dip);
        };
        const outline = (shrink: number, lift: number) => {
            g.moveTo(lx - H * shrink, worldHeight(x0 - H * shrink) - 26);
            for (let dx = -H * shrink; dx <= H * shrink + 0.1; dx += 6) g.lineTo(lx + dx, top(dx) - (1 - shrink) * 10 + lift);
            g.lineTo(lx + H * shrink, worldHeight(x0 + H * shrink) - 26);
            g.close();
        };
        g.fillColor = BubbleVent.ROCK;
        outline(1, 0);
        g.fill();
        // Lighter rock on its upper part
        g.fillColor = BubbleVent.ROCK_LIGHT;
        g.moveTo(lx - H * 0.62, top(-H * 0.62) - 6);
        for (let dx = -H * 0.62; dx <= H * 0.62 + 0.1; dx += 6) g.lineTo(lx + dx, top(dx) - 1);
        for (let dx = H * 0.62; dx >= -H * 0.62 - 0.1; dx -= 6) g.lineTo(lx + dx, top(dx) - 9 - 5 * (1 - Math.abs(dx) / (H * 0.62)));
        g.close();
        g.fill();
        // The dark mouth
        const my = top(0) + 1;
        g.fillColor = BubbleVent.MOUTH;
        g.ellipse(lx, my, 24, 7);
        g.fill();
    }

    /** A pale rim round the mouth (its own node: strokes after a fill in one drawing get lost). */
    private drawRim(g: Graphics, lx: number) {
        const my = worldHeight(this.x) + BubbleVent.MOUND_H - 8;
        g.strokeColor = BubbleVent.RIM;
        g.lineWidth = 3;
        g.ellipse(lx, my, 25, 8);
        g.stroke();
    }

    /** Whether world x is near it (no boxes there). */
    near(worldX: number, margin: number): boolean {
        return Math.abs(worldX - this.x) < BubbleVent.HALF_WIDTH + margin;
    }

    /**
     * How strongly the stream lifts at a point (world x, height in the ground's space): 1 in the stream, fading
     * out at its sides and over its top part; 0 outside it.
     */
    lift(x: number, y: number): number {
        const ss = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
        const across = 1 - ss(BubbleVent.HALF_WIDTH * 0.55, BubbleVent.HALF_WIDTH, Math.abs(x - this.x));
        const h = y - this.y;
        if (h < -60) return 0;
        const up = 1 - ss(BubbleVent.HEIGHT * 0.6, BubbleVent.HEIGHT, h);
        return across * up;
    }

    /**
     * Every frame while near the car (world time).
     * @param riding  how strongly the stream is lifting the car now (0-1): it surges with more bubbles
     */
    update(dt: number, riding: number) {
        this.time += dt;
        this.surge += (riding - this.surge) * Math.min(1, dt * 6);
        const lx = this.x - this.offset;

        // New bubbles from the mouth (in little bursts)
        const pulse = 0.75 + 0.25 * Math.sin(this.time * 3.1) + 0.15 * Math.sin(this.time * 7.7);
        this.spawn += BubbleVent.RATE * pulse * (1 + 1.2 * this.surge) * dt;
        while (this.spawn >= 1) {
            this.spawn -= 1;
            this.addBubble(lx);
        }
        // The shimmer brightens a little while the car rides it
        this.shimmerColor.a = Math.round(66 + 14 * Math.sin(this.time * 2.3) + 40 * this.surge);
        this.shimmer.color = this.shimmerColor;

        const H = BubbleVent.HEIGHT * 1.1;
        for (let i = this.bubbles.length - 1; i >= 0; i--) {
            const b = this.bubbles[i];
            b.age += dt;
            b.vy += 40 * dt;
            b.y += b.vy * dt;
            const k = (b.y - this.y) / H;
            if (k >= 1) {
                b.node.active = false;
                this.bubbles.splice(i, 1);
                this.spare.push(b);
                continue;
            }
            // Wobbling, spreading out as they go up, swelling a little; fading in at the mouth and out at the top
            const wob = Math.sin(this.time * 5 + b.phase) * (3 + 9 * k);
            const size = b.size * (1 + 0.45 * k);
            const a = Math.min(1, b.age / 0.15) * (1 - Math.max(0, (k - 0.7) / 0.3));
            b.color.a = Math.round(255 * a);
            b.sprite.color = b.color;
            b.node.setPosition(b.x + wob, b.y, 0);
            b.node.getComponent(UITransform).setContentSize(size, size * (1 - 0.08 * Math.sin(this.time * 9 + b.phase)));
        }
    }

    private addBubble(lx: number) {
        const front = Math.random() < BubbleVent.FRONT_SHARE;
        const parent = front ? this.front : this.backBubbles;
        let b = this.spare.pop();
        if (!b) {
            const node = this.makeNode("Bubble", parent);
            const sprite = node.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.spriteFrame = FxTextures.bubble();
            b = { node, sprite, color: new Color(), x: 0, y: 0, vy: 0, size: 0, phase: 0, age: 0 };
        } else if (b.node.parent !== parent) {
            b.node.setParent(parent);
        }
        const spread = (Math.random() - 0.5) * 2;
        b.x = lx + spread * BubbleVent.HALF_WIDTH * 0.45 * Math.abs(spread);
        b.y = this.y + BubbleVent.MOUND_H - 10;
        b.vy = BubbleVent.RISE[0] + Math.random() * (BubbleVent.RISE[1] - BubbleVent.RISE[0]);
        b.size = BubbleVent.SIZE[0] + Math.pow(Math.random(), 1.6) * (BubbleVent.SIZE[1] - BubbleVent.SIZE[0]);
        b.phase = Math.random() * 6.3;
        b.age = 0;
        b.color.set(BubbleVent.BUBBLE.r, BubbleVent.BUBBLE.g, BubbleVent.BUBBLE.b, 0);
        b.sprite.color = b.color;
        b.node.active = true;
        this.bubbles.push(b);
    }

    destroy() {
        if (this.back.isValid) this.back.destroy();
        if (this.front.isValid) this.front.destroy();
    }
}
