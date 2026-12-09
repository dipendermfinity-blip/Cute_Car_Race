import { _decorator, Component, Node, RigidBody2D, BoxCollider2D, HingeJoint2D, Sprite, UITransform, Graphics, Color, Vec2, Size, Prefab, instantiate, ERigidBody2DType, PhysicsSystem2D, director } from 'cc';
import { FxTextures } from './Fx_Textures';
const { ccclass } = _decorator;

/**
 * A rope bridge across a chasm, built from the Bridge prefab (two fixed anchor points and a row of planks hinged
 * end to end), set up so it behaves like a real one:
 *  - the planks are spaced evenly, each hinged to the next at their touching ends (the prefab's spacing and
 *    anchors didn't line up, so the chain jumped on the first frame);
 *  - the chain is a little longer than the gap, so it hangs in a gentle sag and dips more under the car;
 *  - the planks are heavy enough and damped, and the physics solver works harder, so the chain holds the car
 *    without stretching apart or jittering, and stops swinging instead of bouncing on forever;
 *  - wooden planks, a post at each end, a sagging hand rope with hangers down to the deck, and the rope the
 *    planks are threaded on, drawn every frame as the bridge moves.
 *
 * It also reports its deck (the planks' top surface) so the car can treat it as ground.
 */
@ccclass('RopeBridge')
export class RopeBridge extends Component {
    /** The chain's length as a share of the gap (the slack that makes it sag). */
    static readonly SLACK = 1.035;
    /** Plank thickness (px). */
    static readonly THICK = 16;
    /** Height of the posts and the hand rope above the deck (px). */
    static readonly RAIL = 82;
    /** The posts stand this far back from the bridge's ends, on the flat of the ledges (clear of the gorge's lip). */
    static readonly POST_OUT = 34;
    /** The fastest a plank may rise (m/s), and how hard one above the ends' line is pulled back down (per s). */
    static readonly MAX_RISE = 1.5;
    /** The steepest the end planks may tilt (degrees). Steeper, a car that reaches the far end slowly (after a hard
     *  landing) sits so low in the dip that its nose catches on the ledge, high-centred, its driven wheel in the air. */
    static readonly END_TILT = 10;
    static readonly PULL_DOWN = 8;

    private planks: Node[] = [];
    private bodies: RigidBody2D[] = [];
    /** Where the planks were (x, y, angle of each) when the ropes were last drawn. */
    private drawnAt: number[] = [];
    /** Whether the car is anywhere near (TerrainManager sets it). */
    near = true;
    private drawn = false;
    private vTmp = new Vec2();
    private pitch = 50;
    private half = 0;
    private back: Graphics = null;
    private front: Graphics = null;
    /** In a layer in front of the car (it drives past behind them): the posts, the near hand rope and its hangers. */
    private frontNode: Node = null;
    /** The deck's top surface (x, y pairs in the container's space), worked out once a frame. */
    private deck: number[] = [];
    private deckFrame = -1;
    private readonly dark = new Color(92, 60, 32, 255);
    private readonly rope = new Color(204, 158, 98, 255);
    private readonly post = new Color(150, 98, 52, 255);

    /**
     * Builds a bridge in `container` (same space as the terrain) with its deck's ends at (leftX, y) and (rightX, y):
     * the edges of the ledges either side of the chasm. Its posts and near hand rope go in `frontLayer` (same space, in
     * front of the car).
     *
     * Returned as steps, to do in order: all in one frame it is a visible hitch on a phone, so they are spread over
     * a few. The last one gives the finished bridge to `done`.
     */
    static build(prefab: Prefab, container: Node, frontLayer: Node, leftX: number, rightX: number, y: number, done: (b: RopeBridge) => void): (() => void)[] {
        let root: Node = null, bridge: RopeBridge = null;
        return [
            () => {
                root = instantiate(prefab);
                root.name = "Rope_Bridge";
                root.layer = container.layer;
                // Planks hang from their centres: the deck's top level with the ledges at the ends
                root.setPosition((leftX + rightX) / 2, y - RopeBridge.THICK / 2, 0);
            },
            () => {
                bridge = root.addComponent(RopeBridge);
                bridge.setUp(root, rightX - leftX);
            },
            () => {
                // In front of the car: the near hand rope and its hangers (redrawn as the bridge moves), and in
                // front of them the posts (they don't move: drawn once)
                const front = new Node("Bridge_Front");
                front.layer = frontLayer.layer;
                front.addComponent(UITransform);
                front.setPosition(root.position);
                frontLayer.addChild(front);
                bridge.frontNode = front;
                bridge.front = bridge.makeLayer(front, "Ropes_Front", 0);
                const g = bridge.makeLayer(front, "Posts", 1);
                const out = bridge.half + RopeBridge.POST_OUT, top = RopeBridge.RAIL + 18;
                for (const side of [-1, 1]) bridge.drawPost(g, side * out, top);
            },
            () => {
                container.addChild(root);
                done(bridge);
            },
        ];
    }

    private setUp(root: Node, span: number) {
        const p1 = root.getChildByName("point_1"), p2 = root.getChildByName("point_2");
        const planks = root.children
            .filter(c => c !== p1 && c !== p2 && c.getComponent(RigidBody2D))
            .sort((a, b) => a.position.x - b.position.x);
        const n = planks.length;
        const half = span / 2;
        const pitch = span * RopeBridge.SLACK / n;
        const thick = RopeBridge.THICK;
        this.planks = planks;
        this.bodies = planks.map(p => p.getComponent(RigidBody2D));
        this.pitch = pitch;
        this.half = half;

        // The fixed ends, at the ledges' edges
        for (const [p, x] of [[p1, -half], [p2, half]] as [Node, number][]) {
            p.setPosition(x, 0, 0);
            const rb = p.getComponent(RigidBody2D);
            rb.type = ERigidBody2DType.Static;
        }

        // Start already hanging in its sag (a parabola as long as the chain), so nothing jumps on the first frame
        const sag = Math.sqrt(3 * span * (n * pitch - span) / 8);
        planks.forEach((plank, i) => {
            const x = -half + (i + 0.5) * span / n;
            plank.setPosition(x, -sag * (1 - Math.pow(2 * x / span, 2)), 0);
            plank.angle = Math.atan(8 * sag * x / (span * span)) * 180 / Math.PI;
            plank.layer = root.layer;

            plank.getComponent(UITransform).setContentSize(pitch - 1.5, thick);
            const sprite = plank.getComponent(Sprite);
            if (sprite) {
                sprite.sizeMode = Sprite.SizeMode.CUSTOM;
                sprite.spriteFrame = FxTextures.woodPlank();
            }

            const rb = plank.getComponent(RigidBody2D);
            rb.type = ERigidBody2DType.Dynamic;
            rb.fixedRotation = false;
            rb.linearDamping = 0.5;
            rb.angularDamping = 2.5;

            const col = plank.getComponent(BoxCollider2D);
            if (col) {
                col.size = new Size(pitch, thick);
                col.offset = new Vec2(0, 0);
                // Heavy enough that the car doesn't pull the chain apart
                col.density = 6;
                col.friction = 1.3;
                col.restitution = 0;
            }

            // Hinged to the plank before (or the left end) where they meet
            const joint = plank.getComponent(HingeJoint2D);
            joint.connectedBody = (i === 0 ? p1 : planks[i - 1]).getComponent(RigidBody2D);
            joint.anchor = new Vec2(-pitch / 2, 0);
            joint.connectedAnchor = i === 0 ? new Vec2(0, 0) : new Vec2(pitch / 2, 0);
            joint.collideConnected = false;
            joint.enableLimit = true;
            // (The first plank's limit is its tilt, as the end it hangs from doesn't turn)
            const lim = i === 0 ? RopeBridge.END_TILT : 40;
            joint.lowerAngle = -lim;
            joint.upperAngle = lim;
        });
        const last = p2.getComponent(HingeJoint2D);
        last.connectedBody = planks[n - 1].getComponent(RigidBody2D);
        last.anchor = new Vec2(0, 0);
        last.connectedAnchor = new Vec2(pitch / 2, 0);
        last.collideConnected = false;
        last.enableLimit = true;
        last.lowerAngle = -RopeBridge.END_TILT;
        last.upperAngle = RopeBridge.END_TILT;

        // The solver works harder so the heavy car on light planks doesn't stretch the joints
        const physics = PhysicsSystem2D.instance;
        physics.velocityIterations = Math.max(physics.velocityIterations, 20);
        physics.positionIterations = Math.max(physics.positionIterations, 12);

        // Behind the planks: the ropes they rest on and the far hand rope (the near one, its hangers and the posts
        // go in front of the car: see build). The gorge below is the ground itself.
        this.back = this.makeLayer(root, "Ropes_Back", 0);
        this.layLandings(root, half);
    }

    private makeLayer(root: Node, name: string, index: number): Graphics {
        const n = new Node(name);
        n.layer = root.layer;
        n.addComponent(UITransform);
        root.addChild(n);
        n.setSiblingIndex(index);
        const g = n.addComponent(Graphics);
        g.lineCap = Graphics.LineCap.ROUND;
        g.lineJoin = Graphics.LineJoin.ROUND;
        return g;
    }

    /** Where plank i's ends are (its left and right end, centre line), in the bridge's own space. */
    private plankEnds(i: number): [number, number, number, number] {
        const p = this.planks[i];
        const a = p.angle * Math.PI / 180, hx = Math.cos(a) * this.pitch / 2, hy = Math.sin(a) * this.pitch / 2;
        return [p.position.x - hx, p.position.y - hy, p.position.x + hx, p.position.y + hy];
    }

    /** The deck's top surface (x, y pairs in the container's space), updated once a frame. */
    private deckPoints(): number[] {
        const frame = director.getTotalFrames();
        if (frame === this.deckFrame) return this.deck;
        this.deckFrame = frame;
        const root = this.node.position, up = RopeBridge.THICK / 2;
        const pts: number[] = [root.x - this.half, root.y + up];
        for (let i = 0; i < this.planks.length; i++) {
            const p = this.planks[i];
            const a = p.angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), hl = this.pitch / 2;
            // The plank's top edge, its two ends
            pts.push(root.x + p.position.x - c * hl - s * up, root.y + p.position.y - s * hl + c * up);
            pts.push(root.x + p.position.x + c * hl - s * up, root.y + p.position.y + s * hl + c * up);
        }
        pts.push(root.x + this.half, root.y + up);
        this.deck = pts;
        return pts;
    }

    /** Height of the deck's top at x (container space), or null if x isn't over the bridge. */
    deckHeightAt(x: number): number | null {
        const pts = this.deckPoints();
        if (x < pts[0] || x > pts[pts.length - 2]) return null;
        for (let i = 0; i + 3 < pts.length; i += 2) {
            const x0 = pts[i], x1 = pts[i + 2];
            if (x >= x0 && x <= x1) return x1 > x0 ? pts[i + 1] + (pts[i + 3] - pts[i + 1]) * (x - x0) / (x1 - x0) : pts[i + 1];
        }
        return null;
    }

    /** The deck's top surface as segments between xMin and xMax (container space). */
    forEachDeckSegment(xMin: number, xMax: number, visit: (x0: number, y0: number, x1: number, y1: number) => void) {
        const pts = this.deckPoints();
        for (let i = 0; i + 3 < pts.length; i += 2) {
            if (pts[i + 2] < xMin || pts[i] > xMax) continue;
            visit(pts[i], pts[i + 1], pts[i + 2], pts[i + 3]);
        }
    }

    /** The bridge's span in container space. */
    get leftX(): number { return this.node.position.x - this.half; }
    get rightX(): number { return this.node.position.x + this.half; }

    /**
     * Keeps the deck hanging. A hard landing (a fast car dropping onto it from a jump) stretches the chain, and it
     * used to spring back like a trampoline: flinging the car up and backwards, and leaving the planks arched up
     * above the ends, locked there by the hinge limits, with the car stuck on the hump. So the planks may only rise
     * slowly, and any plank above the line between the ends is pulled back down.
     */
    private holdDown() {
        const scale = Math.abs(this.node.worldScale.y) || 1;
        for (let i = 0; i < this.planks.length; i++) {
            const plank = this.planks[i], rb = this.bodies[i];
            const v = rb.linearVelocity;
            // How far above the line between the ends (m), counting a little sag as level
            const above = (plank.position.y + 4) * scale / 32;
            let vy = Math.min(v.y, RopeBridge.MAX_RISE);
            if (above > 0) vy = Math.min(vy, -above * RopeBridge.PULL_DOWN);
            if (vy !== v.y) {
                this.vTmp.set(v.x, vy);
                rb.linearVelocity = this.vTmp;
            }
        }
    }

    /** Whether any plank has moved enough to see since the ropes were last drawn (and if so, notes where they are). */
    private moved(): boolean {
        const at = this.drawnAt, planks = this.planks;
        let moved = at.length === 0;
        for (let i = 0; i < planks.length && !moved; i++) {
            const p = planks[i].position;
            moved = Math.abs(p.x - at[i * 3]) > 0.2 || Math.abs(p.y - at[i * 3 + 1]) > 0.2 || Math.abs(planks[i].angle - at[i * 3 + 2]) > 0.3;
        }
        if (!moved) return false;
        for (let i = 0; i < planks.length; i++) {
            const p = planks[i].position;
            at[i * 3] = p.x;
            at[i * 3 + 1] = p.y;
            at[i * 3 + 2] = planks[i].angle;
        }
        return true;
    }

    update() {
        if (!this.back || this.planks.length === 0) return;
        // Far from the car it is out of sight: once drawn it is left alone, and its planks come to rest
        if (!this.near && this.drawn) return;
        this.drawn = true;
        this.holdDown();
        // (Hanging still: the ropes are drawn already)
        if (!this.moved()) return;
        const g = this.back, f = this.front, rail = RopeBridge.RAIL, half = this.half;

        const post = half + RopeBridge.POST_OUT;
        // Where the planks meet (and the two ends): the rope runs through these, the hangers hang from them
        const joints: [number, number][] = [[-half, 0]];
        for (let i = 0; i < this.planks.length; i++) {
            const [, , rx, ry] = this.plankEnds(i);
            joints.push(i === this.planks.length - 1 ? [half, 0] : [rx, ry]);
        }
        // The hand rope above each joint, sagging with the deck (and a little more in the middle)
        const handRope = joints.map(([x, y]) => [x, y + rail - 10 * (1 - Math.pow(x / half, 2))] as [number, number]);
        const postTop = rail + 18;

        // Behind: the rope the planks rest on (just under them, tied to the posts' feet under the landing boards), and
        // the far side's hand rope
        g.clear();
        const under = joints.map(([x, y]) => [x, y - RopeBridge.THICK / 2 - 1] as [number, number]);
        this.ropeLine(g, [[-post, 2], ...under, [post, 2]], 0, 6, 3.5);
        this.ropeLine(g, [[-post, postTop - 8], ...handRope.slice(1, -1), [post, postTop - 8]], 6, 4, 2.2, 0.75);

        // In front of the car: hangers, the near hand rope
        f.clear();
        f.lineWidth = 2;
        f.strokeColor = this.dark;
        for (let i = 1; i < joints.length - 1; i++) {
            f.moveTo(joints[i][0], joints[i][1] + RopeBridge.THICK / 2);
            f.lineTo(handRope[i][0], handRope[i][1]);
        }
        f.stroke();
        this.ropeLine(f, [[-post, postTop - 6], ...handRope.slice(1, -1), [post, postTop - 6]], 0, 5.5, 3);
    }

    onDestroy() {
        if (this.frontNode?.isValid) this.frontNode.destroy();
    }

    /**
     * A wooden landing board on each ledge, from its post to the bridge's end: the deck starts on solid ground, with
     * no gap at the gorge's edge (drawn behind the planks; level with the deck's ends and the ground).
     */
    private layLandings(root: Node, half: number) {
        const thick = 14, from = half + RopeBridge.POST_OUT + 10, to = half - 3;
        for (const side of [-1, 1]) {
            const board = new Node("Landing");
            board.layer = root.layer;
            board.addComponent(UITransform).setContentSize(from - to, thick);
            const sprite = board.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.spriteFrame = FxTextures.woodPlank();
            // Its top level with the deck's ends (the planks' tops, the ledge)
            board.setPosition(side * (from + to) / 2, RopeBridge.THICK / 2 - thick / 2, 0);
            root.addChild(board);
            board.setSiblingIndex(1);
        }
    }

    /** A rope through the points (smoothed), offset up by `dy`: a dark outline with a lighter strand on top. */
    private ropeLine(g: Graphics, pts: [number, number][], dy: number, outer: number, inner: number, alpha = 1) {
        const draw = (width: number, color: Color) => {
            const c = new Color(color.r, color.g, color.b, Math.round(color.a * alpha));
            g.strokeColor = c;
            g.lineWidth = width;
            g.moveTo(pts[0][0], pts[0][1] + dy);
            for (let i = 1; i < pts.length - 1; i++) {
                const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
                g.quadraticCurveTo(pts[i][0], pts[i][1] + dy, mx, my + dy);
            }
            const lastPt = pts[pts.length - 1];
            g.lineTo(lastPt[0], lastPt[1] + dy);
            g.stroke();
        };
        draw(outer, this.dark);
        draw(inner, this.rope);
    }

    /** A wooden post at x, standing on the ledge up to `top` (bridge space), with a rope wrapped round its top. */
    private drawPost(g: Graphics, x: number, top: number) {
        // (Its foot on the ground: the ledge is level with the deck's top)
        const w = 16, bottom = RopeBridge.THICK / 2 - 2;
        g.fillColor = this.dark;
        g.roundRect(x - w / 2 - 2, bottom, w + 4, top - bottom + 4, 6);
        g.fill();
        g.fillColor = this.post;
        g.roundRect(x - w / 2, bottom, w, top - bottom, 5);
        g.fill();
        // Grain, and the rope wrapped round the top
        g.strokeColor = new Color(118, 76, 40, 255);
        g.lineWidth = 1.5;
        g.moveTo(x - 2, bottom + 6);
        g.lineTo(x - 2, top - 6);
        g.stroke();
        g.fillColor = this.rope;
        for (const y of [top - 14, top - 22]) {
            g.roundRect(x - w / 2 - 3, y, w + 6, 6, 3);
        }
        g.fill();
    }
}
