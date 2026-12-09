import { Color, Graphics, Node, UITransform } from 'cc';
import { worldHeight, mudDip, MUD_DEEP_LENGTH } from './TerrainNoise';

/**
 * Jungle: one dark muddy patch on the track, drawn in the ground's space. The ground sinks a little under it (see
 * TerrainNoise.mudDip), so the car settles down into it, and it is drawn in two parts so the car sits *in* it:
 *  - behind the car, the far bank: a darker band of mud standing a little higher (seen through the ruts), and the
 *    splatters round its ends;
 *  - in front of the car, the near face of the mud, hiding the lower part of the tyres: a wet, lumpy layer thinning
 *    out at its ragged ends, with glossy streaks and bubbles that slowly swell and pop. Tyres press ruts into its top
 *    that close up only slowly behind them, and push a bulge of mud along in front of them.
 * TerrainManager slows the car while a tyre is in it (see TerrainManager.updateMud) and calls update() every frame.
 */
export class MudPatch {
    /** How far the mud's top stands over the (unsunk) track line, and how far down its face reaches. */
    static readonly RAISE = 17;
    static readonly DEPTH = 22;
    /** The far bank stands this much higher than the near face. */
    private static readonly BANK = 4;
    /** The ends thin out over this length. */
    private static readonly TAPER = 46;
    /** The near face's top is kept as columns this far apart (for the ruts). */
    private static readonly STEP = 8;

    /** Ruts: how deep a tyre presses the top down, how high the bulge in front of it rises and how far ahead it
     *  reaches, and how fast ruts close up (slowly) and bulges settle (fast), per second. */
    private static readonly RUT = 5;
    private static readonly BULGE = 6;
    private static readonly BULGE_REACH = 34;
    private static readonly RUT_HEAL = 0.3;
    private static readonly BULGE_HEAL = 5;

    private static readonly BODY = new Color(56, 35, 19, 255);
    private static readonly DARK = new Color(36, 22, 11, 255);
    private static readonly BANK_COLOR = new Color(30, 18, 9, 255);
    private static readonly WET = new Color(104, 74, 48, 255);
    private static readonly SHINE = new Color(196, 168, 136, 170);

    /** Patches at least this long are deep bogs: thicker, bubblier, and they hold the car slower. */
    static readonly DEEP_LENGTH = MUD_DEEP_LENGTH;

    /** World x where the patch starts and ends. */
    readonly start: number;
    readonly end: number;
    /** A deep bog (see DEEP_LENGTH). */
    readonly deep: boolean;
    private raise: number;

    private offset: number;
    private back: Node;
    private front: Node;
    private face: Graphics;
    private bubbles: Graphics;
    private bubbleList: { x: number; r: number; max: number; grow: number }[] = [];
    private time = Math.random() * 10;

    /** The near face's top: column world x, the resting top there, and how far it is pushed down (rut, < 0) or up
     *  (bulge, > 0) now. */
    private xs: number[] = [];
    private rest: number[] = [];
    private dent: number[] = [];
    /** Where the glossy highlights sit (world x). */
    private shines: number[] = [];
    /** Whether the face needs redrawing (it changed). */
    private dirty = true;

    /**
     * @param backLayer   the layer behind the car (the ground's space)
     * @param frontLayer  the layer in front of the car (same space)
     * @param start, end  world x of its ends
     * @param offset      world x minus the layers' x
     */
    constructor(backLayer: Node, frontLayer: Node, start: number, end: number, offset: number) {
        this.start = start;
        this.end = end;
        this.offset = offset;
        this.deep = end - start >= MudPatch.DEEP_LENGTH;
        this.raise = this.deep ? MudPatch.RAISE + 3 : MudPatch.RAISE;

        for (let x = start; x < end; x += MudPatch.STEP) this.xs.push(x);
        this.xs.push(end);
        for (const x of this.xs) { this.rest.push(this.restTop(x)); this.dent.push(0); }
        for (let x = start + 40 + Math.random() * 30; x < end - 50; x += 70 + Math.random() * 60) this.shines.push(x);

        this.back = this.makeNode("Mud_Back", backLayer);
        this.drawBack(this.back.addComponent(Graphics));
        this.front = this.makeNode("Mud_Front", frontLayer);
        this.face = this.front.addComponent(Graphics);
        this.bubbles = this.makeNode("Bubbles", this.front).addComponent(Graphics);
        this.drawFace();
    }

    private makeNode(name: string, parent: Node): Node {
        const node = new Node(name);
        node.layer = parent.layer;
        node.addComponent(UITransform);
        parent.addChild(node);
        return node;
    }

    /** Whether world x is in the mud. */
    covers(worldX: number): boolean {
        return worldX >= this.start && worldX <= this.end;
    }

    /** The track line before it sank under the mud (world x → ground space). */
    private static base(x: number): number {
        return worldHeight(x) + mudDip(x);
    }

    /** How thick the mud is at world x (0 at the ends, 1 in the middle), with a ragged edge. */
    private thickness(x: number): number {
        const t = MudPatch.TAPER;
        const k = Math.min(1, (x - this.start) / t, (this.end - x) / t);
        if (k <= 0) return 0;
        const eased = k * k * (3 - 2 * k);
        return Math.min(1, eased * (1 + 0.12 * Math.sin(x * 0.11) + 0.08 * Math.sin(x * 0.29 + 1.3)));
    }

    /** The mud's lumpy top at world x when nothing has pressed into it (ground space). */
    private restTop(x: number): number {
        const lump = 2.2 * Math.sin(x * 0.045) + 1.4 * Math.sin(x * 0.13 + 2) + 0.8 * Math.sin(x * 0.31);
        return MudPatch.base(x) + (this.raise + lump) * this.thickness(x);
    }

    /** The near face's top at world x now (ruts and bulges in it). */
    private top(x: number): number {
        const f = (x - this.start) / MudPatch.STEP;
        const i = Math.max(0, Math.min(this.xs.length - 2, Math.floor(f)));
        const k = Math.max(0, Math.min(1, (x - this.xs[i]) / (this.xs[i + 1] - this.xs[i])));
        return this.rest[i] + this.dent[i] + (this.rest[i + 1] + this.dent[i + 1] - this.rest[i] - this.dent[i]) * k;
    }

    /** The bottom of the mud at world x (down the sunk ground's face). */
    private bottom(x: number, grow = 0): number {
        return worldHeight(x) - (MudPatch.DEPTH + grow) * this.thickness(x);
    }

    /** Behind the car (drawn once): the far bank, a little higher and darker, and splatters past the ends. */
    private drawBack(g: Graphics) {
        const o = this.offset, xs = this.xs;
        g.fillColor = MudPatch.BANK_COLOR;
        g.moveTo(xs[0] - o - 3, MudPatch.base(xs[0]));
        for (let i = 0; i < xs.length; i++) g.lineTo(xs[i] - o, this.rest[i] + MudPatch.BANK * this.thickness(xs[i]));
        for (let i = xs.length - 1; i >= 0; i--) g.lineTo(xs[i] - o, this.bottom(xs[i], 2));
        g.close();
        g.fill();

        g.fillColor = MudPatch.BODY;
        for (const side of [-1, 1]) {
            const edge = side < 0 ? this.start : this.end;
            for (let i = 0; i < 4; i++) {
                const x = edge + side * (10 + Math.random() * 40);
                g.circle(x - o, worldHeight(x) + 2 + Math.random() * 3, 2.5 + Math.random() * 3.5);
            }
        }
        g.fill();
    }

    /** In front of the car: the near face, its top as it is now. */
    private drawFace() {
        const g = this.face, o = this.offset, xs = this.xs;
        g.clear();

        // A dark rim, then the mud itself just inside it
        for (const [color, grow] of [[MudPatch.DARK, 2.5], [MudPatch.BODY, 0]] as [Color, number][]) {
            g.fillColor = color;
            g.moveTo(xs[0] - o - grow, MudPatch.base(xs[0]));
            for (let i = 0; i < xs.length; i++) {
                g.lineTo(xs[i] - o, this.rest[i] + this.dent[i] + grow * this.thickness(xs[i]));
            }
            for (let i = xs.length - 1; i >= 0; i--) g.lineTo(xs[i] - o, this.bottom(xs[i], grow));
            g.close();
            g.fill();
        }

        // Wetter, lighter streaks along the top, and short glossy highlights on them
        g.lineCap = Graphics.LineCap.ROUND;
        g.strokeColor = MudPatch.WET;
        g.lineWidth = 3;
        let on = false;
        for (let i = 0; i < xs.length; i++) {
            const x = xs[i];
            const want = this.thickness(x) > 0.7 && Math.sin(x * 0.021 + 0.7) > -0.25;
            const y = this.rest[i] + this.dent[i] - 4;
            if (want && !on) { g.moveTo(x - o, y); on = true; } else if (want) g.lineTo(x - o, y);
            else on = false;
        }
        g.stroke();
        g.strokeColor = MudPatch.SHINE;
        g.lineWidth = 2;
        for (const x of this.shines) {
            g.moveTo(x - o, this.top(x) - 3);
            g.lineTo(x + 16 - o, this.top(x + 16) - 3);
        }
        g.stroke();
        this.dirty = false;
    }

    /**
     * Every frame.
     * @param wheels  the tyres in the mud: world x, radius (px), and which way they're going (-1, 0, 1)
     */
    update(dt: number, wheels: { x: number; r: number; dir: number }[] = []) {
        this.time += dt;
        this.pressRuts(dt, wheels);
        if (this.dirty) this.drawFace();
        this.updateBubbles(dt);
    }

    /** Tyres press ruts into the top and push a bulge ahead; ruts close up slowly, bulges settle fast. */
    private pressRuts(dt: number, wheels: { x: number; r: number; dir: number }[]) {
        const d = this.dent, xs = this.xs;
        const rutHeal = Math.exp(-MudPatch.RUT_HEAL * dt), bulgeHeal = Math.exp(-MudPatch.BULGE_HEAL * dt);
        let any = false;
        for (let i = 0; i < d.length; i++) {
            if (d[i] === 0) continue;
            d[i] *= d[i] < 0 ? rutHeal : bulgeHeal;
            if (Math.abs(d[i]) < 0.15) d[i] = 0;
            any = true;
        }
        for (const w of wheels) {
            const reach = w.r * 0.8 + MudPatch.BULGE_REACH;
            const i0 = Math.max(0, Math.floor((w.x - reach - this.start) / MudPatch.STEP));
            const i1 = Math.min(d.length - 1, Math.ceil((w.x + reach - this.start) / MudPatch.STEP));
            for (let i = i0; i <= i1; i++) {
                const th = this.thickness(xs[i]);
                if (th <= 0) continue;
                const off = xs[i] - w.x, a = Math.abs(off) / (w.r * 0.8);
                if (a < 1) {
                    // Under the tyre: pressed down
                    d[i] = Math.min(d[i], -MudPatch.RUT * (1 - a * a) * th);
                } else if (w.dir !== 0 && Math.sign(off) === w.dir) {
                    // Just ahead of it: a bulge of mud pushed along
                    const b = (Math.abs(off) - w.r * 0.8) / MudPatch.BULGE_REACH;
                    if (b < 1) d[i] = Math.max(d[i], MudPatch.BULGE * Math.sin(Math.PI * b) * th);
                }
            }
            any = true;
        }
        if (any) this.dirty = true;
    }

    /** Bubbles that swell on the surface and pop. */
    private updateBubbles(dt: number) {
        const most = 2 + Math.floor((this.end - this.start) / 300);
        if (this.bubbleList.length < most && Math.random() < dt * 0.4 * most) {
            const x = this.start + MudPatch.TAPER + Math.random() * Math.max(1, this.end - this.start - 2 * MudPatch.TAPER);
            this.bubbleList.push({ x, r: 0.5, max: 4 + Math.random() * 5, grow: 4 + Math.random() * 4 });
        }
        const g = this.bubbles, o = this.offset;
        g.clear();
        for (let i = this.bubbleList.length - 1; i >= 0; i--) {
            const b = this.bubbleList[i];
            b.r += b.grow * dt;
            if (b.r >= b.max) { this.bubbleList.splice(i, 1); continue; }
            const y = this.top(b.x) - 1;
            g.fillColor = MudPatch.WET;
            g.circle(b.x - o, y, b.r);
            g.fill();
            g.strokeColor = MudPatch.DARK;
            g.lineWidth = 1.5;
            g.circle(b.x - o, y, b.r);
            g.stroke();
            g.fillColor = MudPatch.SHINE;
            g.circle(b.x - o - b.r * 0.35, y + b.r * 0.35, b.r * 0.25);
            g.fill();
        }
    }

    destroy() {
        if (this.back.isValid) this.back.destroy();
        if (this.front.isValid) this.front.destroy();
    }
}
