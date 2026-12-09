import { _decorator, Component, Node, Graphics, Color, UITransform, Sprite, SpriteFrame } from 'cc';
import { closeSimple } from './Graphics_Memory';
import { FxTextures } from './Fx_Textures';
import { WorldTime } from './World_Time';
const { ccclass } = _decorator;

type RGB = [number, number, number];

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** A bit of ground thrown by a tyre. Positions px, velocities px/s (the spray node's parent space). */
interface Clod {
    x: number; y: number; vx: number; vy: number;
    size: number; rot: number; spin: number;
    color: number;
    age: number; life: number;
    /** Hit the ground this many times (bounces once, then lies there and fades). */
    landed: number;
}

/** A puff of dust smoke at the tyre, drifting, rising a little and spreading. Drawn with a soft round smoke
 *  picture (fades smoothly to nothing at its edge), tinted to the ground's dust colour. */
interface Puff {
    x: number; y: number; vx: number; vy: number;
    /** Radius (px) it starts at and spreads to. */
    size: number; endSize: number;
    rot: number; spin: number;
    /** A little wider than tall, or the other way, so puffs don't all look alike. */
    stretch: number;
    age: number; life: number;
}

/**
 * Ground colours per theme, taken from each theme's own ground textures (Background/BG_n): three shades of the
 * soil (Front_bg), one of the surface strip the tyres roll on (Line: grass, snow...), and the dust a lighter tone
 * of the soil.
 */
const GROUND: { [theme: string]: { clods: RGB[]; dust: RGB } } = {
    // Tan soil, green grass on top
    Nature: { clods: [[198, 122, 61], [226, 154, 95], [240, 184, 128], [112, 178, 36]], dust: [236, 200, 156] },
    // Icy blue, white snow on top
    Snow: { clods: [[64, 196, 244], [104, 238, 255], [196, 246, 255], [244, 253, 255]], dust: [226, 247, 255] },
    // Periwinkle stones
    Beach: { clods: [[66, 67, 110], [86, 87, 130], [111, 112, 155], [159, 160, 203]], dust: [192, 192, 222] },
    // Dark brown soil, green on top
    Jungle: { clods: [[78, 46, 14], [96, 58, 18], [123, 76, 23], [112, 164, 34]], dust: [168, 130, 92] },
    // Brown soil, teal on top
    Night: { clods: [[82, 37, 28], [101, 57, 15], [132, 82, 34], [40, 190, 150]], dust: [150, 112, 82] },
    // Deep violet-blue moon rock, light blue on top
    Space: { clods: [[27, 19, 110], [36, 44, 144], [68, 117, 191], [60, 213, 244]], dust: [140, 154, 228] },
    // Orange-brown sand, golden on top
    Dunes: { clods: [[119, 62, 20], [153, 87, 33], [213, 120, 58], [234, 155, 26]], dust: [232, 184, 116] },
    // Bright blue, deep blue and aqua on top
    Undersea: { clods: [[0, 89, 222], [26, 171, 247], [84, 192, 249], [57, 243, 254]], dust: [150, 214, 250] },
    // Maroon rock, red on top
    Volcano: { clods: [[110, 38, 32], [144, 52, 44], [182, 72, 62], [240, 79, 71]], dust: [192, 112, 102] },
    // Dark maroon rock, pink highlights
    Cave: { clods: [[69, 25, 27], [89, 43, 46], [105, 59, 62], [200, 112, 106]], dust: [150, 100, 100] },
};
GROUND.default = GROUND.Nature;

const GRAVITY = 1500;       // px/s², a little heavier than the cars' world so dirt reads as heavy
const AIR_DRAG = 1.1;       // per second
const MAX_CLODS = 380;
const MAX_PUFFS = 60;
/** How thick the dust smoke is at its densest (0..1). */
const SMOKE_OPACITY = 0.5;

/**
 * Dirt thrown by the tyres, worked out from how each tyre is actually moving.
 *
 * Every bit leaves from a point on the tyre's rim just past where it touches the ground, with that point's real
 * velocity: the wheel's own velocity plus the rim's spin (ω × r). From that one rule:
 * - wheelspin throws a hard spray backwards (the rim is moving much faster than the car)
 * - fast rolling kicks up a light rooster tail that falls behind the car
 * - a locked, skidding wheel pushes dirt forwards ahead of the tyre
 * and it all follows slopes and reverse. How much is thrown grows with how fast the tyre slides over the ground
 * and with the car's speed. Clods fly with gravity and air drag, bounce once on the ground and settle; dust
 * puffs spread and fade.
 */
@ccclass('DirtSpray')
export class DirtSpray extends Component {
    private gfx: Graphics = null;
    private smokeLayer: Node = null;
    private smokeSprites: Sprite[] = [];
    private static smokeFrame: SpriteFrame = null;
    private clods: Clod[] = [];
    private puffs: Puff[] = [];
    private carry = [0, 0];
    private palette = GROUND.default;
    /** Jungle mud: dark wet brown, three shades. */
    private static readonly MUD: RGB[] = [[48, 29, 16], [66, 42, 24], [90, 61, 38]];
    /** The tyres are in mud: they throw more, in mud colours, and no dust. */
    mud = false;
    /** Space: dust and clods fall slowly and hang in the air (low gravity, no air). */
    private gravity = GRAVITY;
    private airDrag = AIR_DRAG;
    private dustDrag = 2.5;
    private dustRise = 35;
    private readonly tmpColor = new Color();
    /** Ground height at x in the parent's space (null = no ground known there). */
    groundAt: (x: number) => number | null = null;

    static create(parent: Node, siblingIndex: number, theme: string): DirtSpray {
        const node = new Node('DirtSpray');
        node.layer = parent.layer;
        node.addComponent(UITransform);
        parent.addChild(node);
        node.setSiblingIndex(siblingIndex);
        const spray = node.addComponent(DirtSpray);
        spray.palette = GROUND[theme] ?? GROUND.default;
        if (theme === "Space") {
            spray.gravity = GRAVITY * 0.3;
            spray.airDrag = 0.15;
            spray.dustDrag = 0.9;
            spray.dustRise = 0;
        }
        // Smoke behind, clods in front
        spray.smokeLayer = spray.addLayer('Smoke');
        spray.gfx = spray.addLayer('Clods').addComponent(Graphics);
        if (!DirtSpray.smokeFrame) DirtSpray.smokeFrame = FxTextures.smoke();
        return spray;
    }

    private addLayer(name: string): Node {
        const n = new Node(name);
        n.layer = this.node.layer;
        n.addComponent(UITransform);
        this.node.addChild(n);
        return n;
    }

    /**
     * One wheel on the ground, this frame. (cx, cy) wheel centre and (vx, vy) its velocity, px and px/s;
     * omega the spin the tread throws dirt with, rad/s (positive = anticlockwise): the wheel's real spin, or more
     * while the engine is pulling hard and the tread digs in; r its radius, px; (nx, ny) the ground's normal
     * there; brake 0..1 how hard the wheel is braking (dirt is ploughed forwards).
     */
    emit(wheel: number, dt: number, cx: number, cy: number, vx: number, vy: number, omega: number, r: number, nx: number, ny: number, brake = 0) {
        // The tread where it touches the ground: its speed over the ground is the slide (spin or skid)
        const rcx = -nx * r, rcy = -ny * r;
        const slideX = vx - omega * rcy, slideY = vy + omega * rcx;
        const slide = Math.hypot(slideX, slideY);
        const speed = Math.hypot(vx, vy);

        const perSecond = Math.min(this.mud ? 260 : 160, (this.mud ? 1.8 : 1) * (
            slide * 0.085                              // tread spinning over the ground
            + Math.max(0, speed - 180) * 0.028         // rooster tail from fast rolling
            + brake * Math.min(speed, 1300) * 0.075)); // ploughing while braking
        this.carry[wheel] += perSecond * dt;
        if (this.carry[wheel] < 1) return;

        // Along the ground, forwards (to the right of the normal)
        const tx = ny, ty = -nx;
        const along = vx * tx + vy * ty;
        const rim = omega * r;
        // The tyre is mostly rolling or spinning (dirt leaves behind the contact, the way the tread turns), or
        // skidding with the wheel (nearly) locked (dirt is pushed out in front of the contact)
        const skidding = (brake > 0.15 || Math.abs(rim) < Math.abs(along) * 0.35) && Math.abs(along) > 60;
        const turn = skidding ? Math.sign(along) : Math.sign(omega || 1);
        const contactAngle = Math.atan2(-ny, -nx);

        while (this.carry[wheel] >= 1) {
            this.carry[wheel] -= 1;
            const theta = contactAngle + turn * rand(0.12, skidding ? 0.6 : 0.95);
            const px = cx + Math.cos(theta) * r * 0.96, py = cy + Math.sin(theta) * r * 0.96;
            let wx: number, wy: number;
            if (skidding) {
                // Ploughed forwards and up, slower than the car
                const k = rand(0.35, 0.75);
                wx = vx * k + nx * rand(90, 260) + tx * rand(-40, 40);
                wy = vy * k + ny * rand(90, 260) + ty * rand(-40, 40);
            } else {
                // The rim's own velocity at that point (ω × r), a share of it passed to the dirt, plus a flick
                // off the ground
                const ox = px - cx, oy = py - cy;
                const k = rand(0.6, 1.0);
                wx = vx + (-omega * oy) * k + nx * rand(30, 150) + tx * rand(-30, 30);
                wy = vy + (omega * ox) * k + ny * rand(30, 150) + ty * rand(-30, 30);
            }
            const fast = Math.hypot(wx, wy);
            if (fast > 1700) { wx *= 1700 / fast; wy *= 1700 / fast; }

            this.clods.push({
                x: px, y: py, vx: wx, vy: wy,
                size: rand(2.2, 5.2) * (Math.random() < 0.12 ? 1.6 : 1),
                rot: rand(0, Math.PI), spin: rand(-14, 14),
                color: this.pickColor(),
                age: 0, life: rand(0.7, 1.3), landed: 0,
            });

            // Some dust with it: more when sliding hard
            if (!this.mud && Math.random() < 0.13 + Math.min(0.22, slide / 4000)) {
                this.puffs.push({
                    x: cx - nx * r * 0.85 + rand(-8, 8), y: cy - ny * r * 0.85 + rand(-4, 6),
                    vx: wx * 0.14 + rand(-30, 30), vy: wy * 0.1 + rand(20, 60),
                    size: rand(12, 18), endSize: rand(40, 60) * (0.85 + Math.min(0.7, slide / 1500)),
                    rot: rand(0, 360), spin: rand(-60, 60), stretch: rand(0.8, 1.25),
                    age: 0, life: rand(0.7, 1.15),
                });
            }
        }
        if (this.clods.length > MAX_CLODS) this.clods.splice(0, this.clods.length - MAX_CLODS);
        if (this.puffs.length > MAX_PUFFS) this.puffs.splice(0, this.puffs.length - MAX_PUFFS);
    }

    /** A clod colour: the ground's, or the mud's (after the ground's in the colour list). */
    private pickColor(): number {
        const n = this.palette.clods.length;
        return this.mud ? n + Math.floor(Math.random() * DirtSpray.MUD.length) : Math.floor(Math.random() * n);
    }

    /** A burst of mud thrown up where a tyre hits a mud patch ((x, y) and the car's velocity (vx, vy), px and px/s). */
    splat(x: number, y: number, vx: number, vy: number, count: number) {
        const n = this.palette.clods.length;
        for (let i = 0; i < count; i++) {
            this.clods.push({
                x: x + rand(-14, 14), y: y + rand(-4, 4),
                vx: vx * rand(0.15, 0.55) + rand(-160, 160), vy: Math.max(0, vy * 0.2) + rand(260, 620),
                size: rand(2.6, 6) * (Math.random() < 0.2 ? 1.6 : 1),
                rot: rand(0, Math.PI), spin: rand(-14, 14),
                color: n + Math.floor(Math.random() * DirtSpray.MUD.length),
                age: 0, life: rand(0.8, 1.4), landed: 0,
            });
        }
        if (this.clods.length > MAX_CLODS) this.clods.splice(0, this.clods.length - MAX_CLODS);
    }

    update(dt: number) {
        // The world's time (slow motion)
        dt *= WorldTime.scale;
        const drag = Math.exp(-this.airDrag * dt);
        this.clods = this.clods.filter(c => {
            c.age += dt;
            if (c.landed < 2) {
                c.vx *= drag;
                c.vy = c.vy * drag - this.gravity * dt;
                c.x += c.vx * dt;
                c.y += c.vy * dt;
                c.rot += c.spin * dt;
                const ground = this.groundAt ? this.groundAt(c.x) : null;
                if (ground !== null && c.vy < 0 && c.y < ground + c.size * 0.5) {
                    c.y = ground + c.size * 0.5;
                    c.landed++;
                    if (c.landed === 1) {
                        // One small bounce, then it lies where it fell
                        c.vy = -c.vy * 0.22;
                        c.vx *= 0.45;
                        c.spin *= 0.4;
                    } else {
                        c.vx = c.vy = 0;
                        c.life = Math.min(c.life, c.age + 0.35);
                    }
                }
            }
            return c.age < c.life;
        });
        this.puffs = this.puffs.filter(p => {
            p.age += dt;
            const k = Math.exp(-this.dustDrag * dt);
            p.vx *= k;
            p.vy = p.vy * k + this.dustRise * dt; // warm dust rises a little (not in space)
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.rot += p.spin * dt;
            return p.age < p.life;
        });
        this.draw();
    }

    private draw() {
        this.drawSmoke();

        const g = this.gfx;
        g.clear();
        // Clods: little turning chunks, one fill per colour
        [...this.palette.clods, ...DirtSpray.MUD].forEach(([r, gr, b], ci) => {
            let any = false;
            for (const c of this.clods) {
                if (c.color !== ci) continue;
                any = true;
                this.clodPath(g, c, 1);
            }
            if (!any) return;
            this.tmpColor.set(r, gr, b, 255);
            g.fillColor = this.tmpColor;
            g.fill();
        });
    }

    /** One soft smoke sprite per puff (reused), tinted, spreading and fading. */
    private drawSmoke() {
        const frame = DirtSpray.smokeFrame;
        if (!frame) return;
        const [dr, dg, db] = this.palette.dust;
        while (this.smokeSprites.length < this.puffs.length) {
            const n = new Node('Puff');
            n.layer = this.node.layer;
            n.addComponent(UITransform);
            const sprite = n.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.spriteFrame = frame;
            this.smokeLayer.addChild(n);
            this.smokeSprites.push(sprite);
        }
        this.smokeSprites.forEach((sprite, i) => {
            const p = this.puffs[i];
            const n = sprite.node;
            if (!p) {
                if (n.active) n.active = false;
                return;
            }
            if (!n.active) n.active = true;
            const t = p.age / p.life;
            const fade = t < 0.12 ? t / 0.12 : Math.pow(1 - (t - 0.12) / 0.88, 1.3);
            const radius = p.size + (p.endSize - p.size) * (1 - Math.pow(1 - t, 2.2));
            // The picture is soft: its visible part is about half its width, so it is drawn at 2.4x the radius
            const d = radius * 2.4;
            n.getComponent(UITransform).setContentSize(d * p.stretch, d / p.stretch);
            n.setPosition(p.x, p.y, 0);
            n.angle = p.rot;
            this.tmpColor.set(dr, dg, db, Math.round(255 * SMOKE_OPACITY * Math.max(0, fade)));
            sprite.color = this.tmpColor;
        });
    }

    /** A slightly uneven four-cornered lump, shrinking away at the end of its life. */
    private clodPath(g: Graphics, c: Clod, grow: number) {
        const t = c.age / c.life;
        const s = c.size * grow * (t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25 * 0.7);
        const cs = Math.cos(c.rot) * s, sn = Math.sin(c.rot) * s;
        g.moveTo(c.x + cs, c.y + sn);
        g.lineTo(c.x - sn * 0.8, c.y + cs * 0.8);
        g.lineTo(c.x - cs * 0.9, c.y - sn * 0.9);
        g.lineTo(c.x + sn * 0.7, c.y - cs * 0.7);
        closeSimple(g);
    }
}
