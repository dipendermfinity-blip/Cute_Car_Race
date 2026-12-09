import { Node, UITransform, Sprite, Graphics, Color, Vec2, RigidBody2D, PolygonCollider2D, ERigidBody2DType } from 'cc';
import { FxTextures } from './Fx_Textures';

/**
 * Beach: the wooden ramp before a trench, built like the rope bridges: a deck of planks laid end to end along a
 * curve that starts flush with the ground and kicks up ever steeper to its high end at the trench's lip, held up
 * by posts with cross braces standing on the ledge. It is a solid (static) body, and reports its deck so the car
 * can treat it as ground.
 */
export class WoodRamp {
    /** Plank thickness (px). */
    private static readonly THICK = 16;
    private static readonly PLANKS = 8;
    /** The low end sits on the road: a thin wooden wedge this long rising to the first plank, this high. */
    private static readonly TIP = 40;
    private static readonly LIFT = 6;
    /** Under the road in front of the tip, the solid part carries on down this far (out of sight), so a wheel sunk a
     *  little into the ground rides up onto the ramp instead of catching its front end. */
    private static readonly LEAD = 70;

    readonly node: Node;
    private len: number;
    /** The deck's top (x, y pairs in the ramp's own space: its tip on the road at (-len - TIP, 0), the planks from
     *  (-len, LIFT) up to its high end at (0, rise)). */
    private deck: number[] = [];

    private static readonly POST = new Color(150, 98, 52, 255);
    private static readonly DARK = new Color(92, 60, 32, 255);
    private static readonly BEAM = new Color(122, 78, 40, 255);

    /**
     * @param container  the layer it goes in (same space as the ground)
     * @param lipX, y    where its high end stands: the lip's x and the ledge's height (container space)
     * @param len, rise  how long and how high it is
     * @param group, friction  the ground's physics group and friction, so it behaves like the ground
     */
    constructor(container: Node, lipX: number, y: number, len: number, rise: number, group: number, friction: number) {
        this.len = len;
        const node = new Node("Wood_Ramp");
        this.node = node;
        node.layer = container.layer;
        node.addComponent(UITransform);
        node.setPosition(lipX, y, 0);

        // The deck: the thin tip on the road, then a curve of straight planks (a parabola, getting steeper to about
        // 23° at the top)
        const n = WoodRamp.PLANKS, lift = WoodRamp.LIFT;
        this.deck.push(-len - WoodRamp.TIP, 0);
        for (let i = 0; i <= n; i++) {
            const k = i / n;
            this.deck.push(-len + len * k, lift + (rise - lift) * k * k);
        }

        this.drawFrame();
        this.layPlanks();

        // Solid: the deck on top, reaching down into the ground below (out of sight)
        const rb = node.addComponent(RigidBody2D);
        rb.type = ERigidBody2DType.Static;
        rb.group = group;
        const col = node.addComponent(PolygonCollider2D);
        col.group = group;
        col.friction = friction;
        col.restitution = 0;
        const lead = -len - WoodRamp.TIP - WoodRamp.LEAD;
        const pts: Vec2[] = [new Vec2(lead, -12)];
        for (let i = 0; i < this.deck.length; i += 2) pts.push(new Vec2(this.deck[i], this.deck[i + 1]));
        pts.push(new Vec2(0, -40), new Vec2(lead, -40));
        col.points = pts;

        container.addChild(node);
    }

    /** The deck's top at x (container space), or null if x isn't over the ramp. */
    heightAt(x: number): number | null {
        const lx = x - this.node.position.x, d = this.deck;
        if (lx < d[0] || lx > d[d.length - 2]) return null;
        for (let i = 0; i + 3 < d.length; i += 2) {
            if (lx <= d[i + 2]) return this.node.position.y + d[i + 1] + (d[i + 3] - d[i + 1]) * (lx - d[i]) / (d[i + 2] - d[i]);
        }
        return null;
    }

    /** The deck's top as segments between xMin and xMax (container space). */
    forEachSegment(xMin: number, xMax: number, visit: (x0: number, y0: number, x1: number, y1: number) => void) {
        const p = this.node.position, d = this.deck;
        for (let i = 0; i + 3 < d.length; i += 2) {
            if (p.x + d[i + 2] < xMin || p.x + d[i] > xMax) continue;
            visit(p.x + d[i], p.y + d[i + 1], p.x + d[i + 2], p.y + d[i + 3]);
        }
    }

    get leftX(): number { return this.node.position.x - this.len - WoodRamp.TIP; }
    get rightX(): number { return this.node.position.x; }
    get isValid(): boolean { return this.node.isValid; }

    /** The deck's top at x (own space). */
    private top(x: number): number {
        const d = this.deck;
        for (let i = 0; i + 3 < d.length; i += 2) {
            if (x <= d[i + 2]) return d[i + 1] + (d[i + 3] - d[i + 1]) * (x - d[i]) / (d[i + 2] - d[i]);
        }
        return d[d.length - 1];
    }

    /** Planks end to end along the curve, their top edges on it (thinner near the bottom, so none dips under the road). */
    private layPlanks() {
        const d = this.deck, frame = FxTextures.woodPlank();
        for (let i = 2; i + 3 < d.length; i += 2) {
            const t = Math.max(4, Math.min(WoodRamp.THICK, d[i + 1]));
            const dx = d[i + 2] - d[i], dy = d[i + 3] - d[i + 1];
            const l = Math.hypot(dx, dy), c = dx / l, s = dy / l;
            const plank = new Node("Plank");
            plank.layer = this.node.layer;
            plank.addComponent(UITransform).setContentSize(l + 1.5, t);
            const sprite = plank.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.spriteFrame = frame;
            // Centred half a plank below the chord's middle
            plank.setPosition((d[i] + d[i + 2]) / 2 + s * t / 2, (d[i + 1] + d[i + 3]) / 2 - c * t / 2, 0);
            plank.angle = Math.atan2(dy, dx) * 180 / Math.PI;
            this.node.addChild(plank);
        }
    }

    /** Under the deck (drawn once): a beam along its underside, posts down to the ground, cross braces between them. */
    private drawFrame() {
        const gNode = new Node("Frame");
        gNode.layer = this.node.layer;
        gNode.addComponent(UITransform);
        this.node.addChild(gNode);
        const g = gNode.addComponent(Graphics);
        g.lineCap = Graphics.LineCap.ROUND;
        g.lineJoin = Graphics.LineJoin.ROUND;
        const t = WoodRamp.THICK, len = this.len;
        const under = (x: number) => this.top(x) - t;

        // Posts where the deck is high enough to need holding up, the last one right at the lip
        const posts = [-0.36, -0.18].map(f => f * len).concat([-7]);
        const postW = 12, foot = 0;

        // Cross braces first (behind the posts): from each post's foot to the next post's top, and back
        g.strokeColor = WoodRamp.DARK;
        g.lineWidth = 8;
        for (let i = 0; i + 1 < posts.length; i++) {
            const a = posts[i], b = posts[i + 1];
            if (b - a < 30) continue;
            g.moveTo(a, foot + 8);
            g.lineTo(b, under(b) - 4);
            g.moveTo(a, under(a) - 4);
            g.lineTo(b, foot + 8);
        }
        g.stroke();
        g.strokeColor = WoodRamp.BEAM;
        g.lineWidth = 5;
        for (let i = 0; i + 1 < posts.length; i++) {
            const a = posts[i], b = posts[i + 1];
            if (b - a < 30) continue;
            g.moveTo(a, foot + 8);
            g.lineTo(b, under(b) - 4);
            g.moveTo(a, under(a) - 4);
            g.lineTo(b, foot + 8);
        }
        g.stroke();

        // A beam along the deck's underside, from where it leaves the ground to the lip
        const from = -0.5 * len;
        g.fillColor = WoodRamp.DARK;
        g.moveTo(from, under(from));
        for (let x = from + 10; x < 0; x += 10) g.lineTo(x, under(x));
        g.lineTo(0, under(0));
        g.lineTo(0, under(0) - 10);
        for (let x = -10; x > from; x -= 10) g.lineTo(x, Math.max(foot + 8, under(x) - 10));
        g.lineTo(from, Math.max(foot + 8, under(from) - 10));
        g.close();
        g.fill();

        // Posts: darker rim, lighter face
        for (const x of posts) {
            const h = under(x) - foot;
            if (h < 8) continue;
            g.fillColor = WoodRamp.DARK;
            g.rect(x - postW / 2, foot, postW, h);
            g.fill();
            g.fillColor = WoodRamp.POST;
            g.rect(x - postW / 2 + 2.5, foot, postW - 5, h - 2);
            g.fill();
        }

        // A sill along the ground the posts stand on
        g.fillColor = WoodRamp.DARK;
        g.rect(posts[0] - 14, foot, -posts[0] + 14, 9);
        g.fill();
        g.fillColor = WoodRamp.BEAM;
        g.rect(posts[0] - 12, foot + 2, -posts[0] + 10, 5);
        g.fill();

        // The tip: a thin wedge of wood on the road, up to the first plank
        const tipX = -len - WoodRamp.TIP, lift = WoodRamp.LIFT;
        g.fillColor = WoodRamp.DARK;
        g.moveTo(tipX - 2, -1);
        g.lineTo(-len + 1, lift + 1);
        g.lineTo(-len + 1, -1);
        g.close();
        g.fill();
        g.fillColor = new Color(158, 102, 50, 255);
        g.moveTo(tipX + 3, 0.5);
        g.lineTo(-len, lift - 1);
        g.lineTo(-len, 0.5);
        g.close();
        g.fill();

        // Red and white stripes on the lip post, so the jump's edge stands out
        const lip = posts[posts.length - 1], top = under(lip) - 2;
        for (let y = foot + 4, i = 0; y < top - 4; y += 12, i++) {
            g.fillColor = i % 2 ? new Color(250, 250, 245, 255) : new Color(222, 58, 48, 255);
            g.rect(lip - postW / 2 + 2.5, y, postW - 5, Math.min(12, top - y));
            g.fill();
        }
    }

    destroy() {
        if (this.node.isValid) this.node.destroy();
    }
}
