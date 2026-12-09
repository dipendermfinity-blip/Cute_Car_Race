import { _decorator, Component, Node, Graphics, Color, Vec3, UITransform, UIOpacity, Sprite, SpriteFrame } from 'cc';
const { ccclass } = _decorator;

// (Its own file: Cocos allows only one component class per script.)

const rand = (a: number, b: number) => a + Math.random() * (b - a);

interface RainDrop { x: number; y: number; vx: number; vy: number; len: number; floor: number; }
interface Splash { x: number; y: number; vx: number; vy: number; age: number; life: number; }

/**
 * A grumpy little rain cloud (with a sad face) that pops up, bobs about and rains, with the odd lightning
 * bolt. Level failed. The rain falls `rainDepth` px below the cloud and splashes there.
 */
@ccclass('RainCloudFx')
export class RainCloudFx extends Component {
    private rainGfx: Graphics = null;
    private cloud: Node = null;
    private cloudOpacity: UIOpacity = null;
    private width = 200;
    private rainDepth = 200;
    private life = 3;
    private perSecond = 40;
    private age = 0;
    private carry = 0;
    private drops: RainDrop[] = [];
    private splashes: Splash[] = [];
    private bolt: { age: number; pts: number[] } = null;
    private strikes: number[] = [];
    private readonly tmpColor = new Color();
    private baseY = 0;
    /**
     * What the rain lands on: the height (parent's space) of the first thing under parent-space x, e.g. the
     * ground or a car's roof. Without it, the rain falls `rainDepth` below the cloud.
     */
    floorAt: (x: number) => number | null = null;

    /** Where a drop falling at x (cloud space) lands, in cloud space. */
    private floorBelow(x: number): number {
        const p = this.node.position;
        const y = this.floorAt ? this.floorAt(p.x + x) : null;
        return y === null || y === undefined ? -this.rainDepth : y - p.y;
    }

    /** Called as each lightning bolt strikes (thunder). */
    onStrike: () => void = null;

    /** `life` seconds (Infinity = until removed); rain starts once the cloud has popped up. */
    /** Where the rain and lightning start, as a share of the width below the cloud's middle. */
    private rainTop = 0.1;

    /** How big a cloud picture is shown, as a share of its own size. */
    static readonly ART_SCALE = 0.7;

    /**
     * `art`: a cloud picture to show (at ART_SCALE of its own size) instead of the drawn cloud. `width` is then
     * not used: the rain falls across the picture's cloud, about 80% of its width.
     */
    static create(parent: Node, pos: Vec3, width: number, rainDepth: number, life: number, perSecond = 40, art: SpriteFrame = null): RainCloudFx {
        const node = new Node('RainCloud');
        node.layer = parent.layer;
        node.addComponent(UITransform);
        parent.addChild(node);
        node.setPosition(pos.x, pos.y, 0);
        const fx = node.addComponent(RainCloudFx);
        fx.rainGfx = node.addComponent(Graphics);
        fx.rainGfx.lineCap = Graphics.LineCap.ROUND;
        fx.width = width;
        fx.rainDepth = rainDepth;
        fx.life = life;
        fx.perSecond = perSecond;

        fx.cloud = new Node('Cloud');
        fx.cloud.layer = parent.layer;
        fx.cloud.addComponent(UITransform);
        fx.cloudOpacity = fx.cloud.addComponent(UIOpacity);
        node.addChild(fx.cloud);
        if (art) {
            const sprite = fx.cloud.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.spriteFrame = art;
            const w = art.originalSize.width * RainCloudFx.ART_SCALE, h = art.originalSize.height * RainCloudFx.ART_SCALE;
            fx.cloud.getComponent(UITransform).setContentSize(w, h);
            fx.width = w * 0.8;
            // The rain falls from just inside the cloud's lower edge
            fx.rainTop = h * 0.3 / fx.width;
        } else {
            fx.drawCloud(fx.cloud.addComponent(Graphics));
        }
        fx.cloud.setScale(0, 0, 1);
        return fx;
    }

    /** Pops up `delay` s from now instead of straight away (so a group of clouds doesn't appear as one). */
    startAfter(delay: number) {
        this.age = -delay;
    }

    /** A lightning bolt `delay` s after the cloud has popped up. */
    strike(delay: number) {
        this.strikes.push(this.age + delay);
    }

    /** The cloud never changes, so it is drawn once: dark underside, body, highlights, and a sad face. */
    private drawCloud(g: Graphics) {
        const W = this.width;
        const puffs: [number, number, number][] = [
            [-0.3, -0.02, 0.2], [-0.1, 0.1, 0.26], [0.16, 0.07, 0.24], [0.36, -0.03, 0.17],
            [-0.17, -0.08, 0.19], [0.12, -0.09, 0.2], [0.42, -0.1, 0.1], [-0.4, -0.1, 0.11],
        ];
        const layer = (r: number, gr: number, b: number, dy: number, grow: number) => {
            this.tmpColor.set(r, gr, b, 255);
            g.fillColor = this.tmpColor;
            for (const [x, y, rad] of puffs) g.circle(x * W, (y + dy) * W, rad * W * grow);
            g.fill();
        };
        layer(104, 112, 134, -0.045, 1.02);  // shadow underneath
        layer(160, 168, 190, 0, 1);          // body
        this.tmpColor.set(206, 213, 230, 255);
        g.fillColor = this.tmpColor;
        for (const [x, y, rad] of [[-0.14, 0.17, 0.12], [0.1, 0.15, 0.1], [-0.32, 0.05, 0.08]]) g.circle(x * W, y * W, rad * W);
        g.fill();

        // Sad face: two eyes with a shine, and a frown
        this.tmpColor.set(58, 62, 82, 255);
        g.fillColor = this.tmpColor;
        g.circle(-0.1 * W, 0.0, 0.032 * W);
        g.circle(0.1 * W, 0.0, 0.032 * W);
        g.fill();
        this.tmpColor.set(255, 255, 255, 255);
        g.fillColor = this.tmpColor;
        g.circle(-0.09 * W, 0.012 * W, 0.011 * W);
        g.circle(0.11 * W, 0.012 * W, 0.011 * W);
        g.fill();
        this.tmpColor.set(58, 62, 82, 255);
        g.strokeColor = this.tmpColor;
        g.lineWidth = Math.max(2, 0.016 * W);
        g.lineCap = Graphics.LineCap.ROUND;
        // Start the frown on its own, so it isn't joined to the last shape drawn
        g.moveTo(Math.cos(Math.PI * 0.2) * 0.06 * W, -0.1 * W + Math.sin(Math.PI * 0.2) * 0.06 * W);
        g.arc(0, -0.1 * W, 0.06 * W, Math.PI * 0.2, Math.PI * 0.8, true);
        g.stroke();
    }

    update(dt: number) {
        this.age += dt;
        if (this.age < 0) {
            this.cloud.setScale(0, 0, 1);
            return;
        }
        const W = this.width;
        const ending = this.age > this.life - 0.4;
        const gone = this.age >= this.life;

        // Pop up, bob, then shrink away at the end
        let scale = this.age < 0.35 ? backOutEase(this.age / 0.35) : 1;
        if (ending) scale *= Math.max(0, (this.life - this.age) / 0.4);
        this.cloud.setScale(scale, scale, 1);
        this.cloud.setPosition(0, this.baseY + Math.sin(this.age * 2.2) * 4, 0);
        this.cloud.angle = Math.sin(this.age * 1.7) * 2;

        // Rain
        if (this.age > 0.3 && !ending) {
            this.carry += this.perSecond * dt;
            while (this.carry >= 1) {
                this.carry -= 1;
                const x = rand(-0.36, 0.36) * W;
                // Where it lands: worked out once, from where it will be when it gets down there
                const vy = -rand(650, 850), top = -this.rainTop * W;
                let floor = this.floorBelow(x);
                floor = this.floorBelow(x - 50 * Math.max(0, (top - floor) / -vy));
                this.drops.push({ x, y: top, vx: -50, vy, len: rand(22, 32), floor: Math.min(floor, top - 10) });
            }
        }
        this.drops = this.drops.filter(d => {
            d.x += d.vx * dt;
            d.y += d.vy * dt;
            if (d.y > d.floor) return true;
            for (let i = 0; i < 2; i++) {
                this.splashes.push({ x: d.x, y: d.floor, vx: rand(-70, 70), vy: rand(80, 160), age: 0, life: rand(0.2, 0.3) });
            }
            return false;
        });
        this.splashes = this.splashes.filter(p => {
            p.age += dt;
            p.vy -= 900 * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            return p.age < p.life;
        });

        // Lightning
        if (this.strikes.length && this.age >= this.strikes[0] && !ending) {
            this.strikes.shift();
            const top = (this.rainTop + 0.02) * W;
            const pts: number[] = [rand(-0.1, 0.1) * W, -top];
            // Down to whatever is under it
            const depth = Math.max(top + 20, -this.floorBelow(pts[0]));
            const steps = 6;
            for (let i = 1; i <= steps; i++) {
                pts.push(pts[0] + rand(-18, 18) * (i < steps ? 1 : 0.3), -top - (depth - top) * i / steps);
            }
            this.bolt = { age: 0, pts };
            this.onStrike?.();
        }

        this.drawRain(dt);
        if (gone && this.drops.length === 0 && this.splashes.length === 0) this.node.destroy();
    }

    private drawRain(dt: number) {
        const g = this.rainGfx;
        g.clear();
        if (this.bolt) {
            this.bolt.age += dt;
            const a = Math.max(0, 1 - this.bolt.age / 0.3) * (this.bolt.age < 0.08 || this.bolt.age > 0.14 ? 1 : 0.35);
            if (this.bolt.age > 0.3) this.bolt = null;
            else {
                for (const [w, r, gr, b, k] of [[10, 255, 236, 120, 0.5], [4, 255, 255, 230, 1]]) {
                    this.tmpColor.set(r, gr, b, Math.round(255 * a * k));
                    g.strokeColor = this.tmpColor;
                    g.lineWidth = w;
                    const p = this.bolt.pts;
                    g.moveTo(p[0], p[1]);
                    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
                    g.stroke();
                }
            }
        }
        if (this.drops.length) {
            this.tmpColor.set(70, 140, 250, 240);
            g.strokeColor = this.tmpColor;
            g.lineWidth = 4;
            for (const d of this.drops) {
                const k = d.len / Math.hypot(d.vx, d.vy);
                g.moveTo(d.x, d.y);
                g.lineTo(d.x - d.vx * k, d.y - d.vy * k);
            }
            g.stroke();
        }
        if (this.splashes.length) {
            this.tmpColor.set(110, 170, 255, 240);
            g.fillColor = this.tmpColor;
            for (const p of this.splashes) g.circle(p.x, p.y, 2.2 * (1 - p.age / p.life) + 0.6);
            g.fill();
        }
    }
}

function backOutEase(t: number) { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }
