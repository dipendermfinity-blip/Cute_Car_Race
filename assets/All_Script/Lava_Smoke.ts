import { Color, Node, Sprite, UITransform } from 'cc';
import { FxTextures } from './Fx_Textures';

type Bit = {
    node: Node; sprite: Sprite; color: Color; x: number; y: number; vx: number; vy: number; age: number; life: number;
    size: number; end: number; spin: number; alpha: number; phase: number; shade: number; ember: boolean;
};

/**
 * Volcano: the smoke and embers off a car in the lava. A plume: many soft puffs, given off all the time and
 * overlapping, so they merge into one rolling column of smoke. Each starts small, dense and dark at the lava,
 * then rises, slows, swells, sways and turns pale lilac grey (like the volcanoes' smoke in the background) as it
 * thins out and fades. The car crawling on leaves the plume trailing behind it. Glowing embers fly up through it.
 * Falling in throws up a big billow and a spray of embers.
 *
 * Drawn in the ground's space, in front of the car. TerrainManager calls update() every frame.
 */
export class LavaSmoke {
    /** Puffs given off per second at full strength, and embers per second. */
    private static readonly RATE = 42;
    private static readonly EMBERS = 7;
    /** Smoke colour: dark and dense at the lava, pale as it rises and thins (lerped by age). */
    private static readonly DARK = new Color(70, 58, 74, 255);
    private static readonly PALE = new Color(204, 190, 216, 255);
    private static readonly EMBER = [new Color(255, 226, 120, 255), new Color(255, 170, 60, 255), new Color(255, 120, 40, 255)];

    private layer: Node;
    private smokeLayer: Node;
    private emberLayer: Node;
    private bits: Bit[] = [];
    private spareSmoke: Bit[] = [];
    private spareEmbers: Bit[] = [];
    private smokeDue = 0;
    private emberDue = 0;

    constructor(parent: Node) {
        this.layer = this.makeNode("Lava_Smoke", parent);
        // (Embers over the smoke)
        this.smokeLayer = this.makeNode("Smoke", this.layer);
        this.emberLayer = this.makeNode("Embers", this.layer);
    }

    private makeNode(name: string, parent: Node): Node {
        const n = new Node(name);
        n.layer = parent.layer;
        n.addComponent(UITransform);
        parent.addChild(n);
        return n;
    }

    /**
     * Every frame while the car is in the lava: gives off the plume along it.
     * @param x         the car's middle (the ground's space)
     * @param surface   the lava's surface at an x (the ground's space)
     * @param strength  0-1: how thick (how deep the car is in)
     */
    plume(dt: number, x: number, surface: (x: number) => number, strength: number) {
        this.smokeDue += LavaSmoke.RATE * strength * dt;
        while (this.smokeDue >= 1) {
            this.smokeDue -= 1;
            const px = x + (Math.random() - 0.5) * 120;
            this.smoke(px, surface(px) - 4, false);
        }
        this.emberDue += LavaSmoke.EMBERS * strength * dt;
        while (this.emberDue >= 1) {
            this.emberDue -= 1;
            const px = x + (Math.random() - 0.5) * 140;
            this.ember(px, surface(px), (Math.random() - 0.5) * 120, 220 + Math.random() * 220);
        }
    }

    /** A puff of smoke rising from (x, y) (the ground's space). @param big  falling in: a bigger, faster billow */
    private smoke(x: number, y: number, big: boolean) {
        const b = this.take(false);
        b.x = x;
        b.y = y;
        b.vx = (Math.random() - 0.5) * (big ? 220 : 50);
        b.vy = (big ? 170 : 120) + Math.random() * (big ? 130 : 70);
        b.life = (big ? 2.2 : 2.0) + Math.random() * 1.0;
        b.size = (big ? 70 : 46) + Math.random() * 26;
        b.end = (big ? 240 : 170) + Math.random() * 60;
        b.spin = (Math.random() - 0.5) * 40;
        b.alpha = (big ? 0.9 : 0.78) + Math.random() * 0.12;
        b.phase = Math.random() * 6.3;
        // (A little lighter or darker each, so the plume isn't flat)
        b.shade = (Math.random() - 0.5) * 0.25;
        b.node.angle = Math.random() * 360;
    }

    /** A glowing ember flying up from (x, y), at (vx, vy) px/s. */
    private ember(x: number, y: number, vx: number, vy: number) {
        const b = this.take(true);
        b.x = x;
        b.y = y;
        b.vx = vx;
        b.vy = vy;
        b.life = 0.6 + Math.random() * 0.5;
        b.size = 9 + Math.random() * 7;
        b.end = 3;
        b.spin = 0;
        b.alpha = 1;
        b.phase = Math.random() * 6.3;
        b.color.set(LavaSmoke.EMBER[Math.floor(Math.random() * LavaSmoke.EMBER.length)]);
    }

    /** Falling in: a big billow of smoke and a spray of embers at (x, y). */
    burst(x: number, y: number, dir: number) {
        for (let i = 0; i < 16; i++) this.smoke(x + (Math.random() - 0.5) * 180, y + Math.random() * 30, true);
        for (let i = 0; i < 18; i++) {
            const ang = Math.PI / 2 + (Math.random() - 0.5) * 2.2 - dir * 0.25;
            const speed = 260 + Math.random() * 380;
            this.ember(x + (Math.random() - 0.5) * 60, y, Math.cos(ang) * speed, Math.sin(ang) * speed);
        }
    }

    private take(ember: boolean): Bit {
        let b = (ember ? this.spareEmbers : this.spareSmoke).pop();
        if (!b) {
            const node = this.makeNode(ember ? "Ember" : "Puff", ember ? this.emberLayer : this.smokeLayer);
            const sprite = node.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.spriteFrame = ember ? FxTextures.glow() : FxTextures.softPuff();
            if (ember) sprite.customMaterial = FxTextures.additiveMaterial();
            b = { node, sprite, color: new Color(), x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, size: 1, end: 1, spin: 0, alpha: 1, phase: 0, shade: 0, ember };
        }
        b.age = 0;
        b.node.active = true;
        // (Newer smoke under the older, so the plume rises over its root)
        if (!ember) b.node.setSiblingIndex(0);
        this.bits.push(b);
        return b;
    }

    update(dt: number) {
        const D = LavaSmoke.DARK, P = LavaSmoke.PALE;
        for (let i = this.bits.length - 1; i >= 0; i--) {
            const b = this.bits[i];
            b.age += dt;
            const k = b.age / b.life;
            if (k >= 1) {
                b.node.active = false;
                this.bits.splice(i, 1);
                (b.ember ? this.spareEmbers : this.spareSmoke).push(b);
                continue;
            }
            let size: number;
            if (b.ember) {
                // Thrown up, slowed by the air, falling back a little, flickering
                b.vx *= Math.exp(-1.5 * dt);
                b.vy = b.vy * Math.exp(-1.5 * dt) - 260 * dt;
                const flick = 0.75 + 0.25 * Math.sin(b.age * 40 + b.phase);
                b.color.a = Math.round(255 * b.alpha * (1 - k * k) * flick);
                b.x += b.vx * dt;
                size = b.size + (b.end - b.size) * k;
            } else {
                // Rising and slowing, swaying as it goes, swelling fast at first; dark at the lava, paling as it
                // rises; fading in quickly, then thinning out
                b.vx *= Math.exp(-0.9 * dt);
                b.vy *= Math.exp(-0.55 * dt);
                b.x += (b.vx + 26 * Math.sin(b.age * 1.9 + b.phase) * Math.min(1, k * 3)) * dt;
                b.node.angle += b.spin * dt;
                const c = Math.min(1, Math.max(0, Math.pow(k, 0.8) * 1.1 + b.shade));
                b.color.set(D.r + (P.r - D.r) * c, D.g + (P.g - D.g) * c, D.b + (P.b - D.b) * c, 0);
                const fade = Math.min(1, b.age / 0.2) * Math.pow(1 - k, 1.2);
                b.color.a = Math.round(255 * b.alpha * fade);
                size = b.size + (b.end - b.size) * (1 - Math.pow(1 - k, 2.2));
            }
            b.y += b.vy * dt;
            b.node.getComponent(UITransform).setContentSize(size, size);
            b.node.setPosition(b.x, b.y, 0);
            b.sprite.color = b.color;
        }
    }

    destroy() {
        if (this.layer.isValid) this.layer.destroy();
    }
}
