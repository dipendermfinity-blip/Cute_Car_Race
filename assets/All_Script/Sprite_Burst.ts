import { _decorator, Component, Node, Sprite, SpriteFrame, UITransform, Color, Vec3 } from 'cc';
import { FxTextures } from './Fx_Textures';
const { ccclass } = _decorator;

export type RGB = [number, number, number];

/** Options for one sprite particle. Sizes are the picture's width in px (height follows its aspect). */
export interface SpriteBit {
    frame: SpriteFrame;
    /** Adds light (glows, flares, beams) instead of covering. */
    glow?: boolean;
    color?: RGB;
    /** Peak opacity 0..1. */
    alpha?: number;
    x?: number; y?: number; vx?: number; vy?: number;
    gravity?: number;
    /** Speed lost per second (exponential). */
    drag?: number;
    /** Degrees, and degrees per second. */
    rot?: number; spin?: number;
    size?: number; endSize?: number;
    /** Height / width of the picture as drawn. */
    aspect?: number;
    /** Stretch along the direction of travel by this much per px/s of speed (streaks), and point that way. */
    stretch?: number;
    delay?: number; life?: number;
    /** Share of its life spent fading in, and the point after which it fades out. */
    fadeIn?: number; fadeOutFrom?: number;
    /** How the size goes from size to endSize: 'out' fast then slow, 'in' slow then fast, 'pop' overshoots. */
    grow?: 'out' | 'in' | 'pop' | 'linear';
}

interface Live extends Required<Omit<SpriteBit, 'color'>> {
    color: RGB;
    age: number;
    node: Node;
    sprite: Sprite;
    tr: UITransform;
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeIn = (t: number) => t * t * t;
const pop = (t: number) => { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

/**
 * A short-lived group of sprite particles drawn with detailed pictures (see FxTextures): glows, flares,
 * shards, smoke... Each moves with gravity and drag, turns, grows and fades. When all are done the group hides
 * and waits to be reused.
 */
@ccclass('SpriteBurst')
export class SpriteBurst extends Component {
    private bits: Live[] = [];
    private spare: Node[] = [];
    private readonly tmpColor = new Color();
    private static pool: SpriteBurst[] = [];

    /** An empty group at a position in the parent's space (or a world position). */
    static create(parent: Node, pos: Vec3, isWorld = false): SpriteBurst {
        SpriteBurst.pool = SpriteBurst.pool.filter(b => b.isValid && b.node?.isValid);
        const i = SpriteBurst.pool.findIndex(b => b.node.parent === parent);
        let burst: SpriteBurst;
        if (i >= 0) {
            burst = SpriteBurst.pool.splice(i, 1)[0];
            burst.node.active = true;
            burst.node.setSiblingIndex(parent.children.length - 1);
        } else {
            const node = new Node('SpriteBurst');
            node.layer = parent.layer;
            node.addComponent(UITransform);
            parent.addChild(node);
            burst = node.addComponent(SpriteBurst);
        }
        if (isWorld) burst.node.setWorldPosition(pos.x, pos.y, 0);
        else burst.node.setPosition(pos.x, pos.y, 0);
        return burst;
    }

    add(o: SpriteBit): void {
        if (!o.frame) return;
        let node = this.spare.pop();
        if (!node) {
            node = new Node('Bit');
            node.layer = this.node.layer;
            node.addComponent(UITransform);
            const sp = node.addComponent(Sprite);
            sp.sizeMode = Sprite.SizeMode.CUSTOM;
            this.node.addChild(node);
        }
        node.active = false;
        const sprite = node.getComponent(Sprite);
        sprite.spriteFrame = o.frame;
        sprite.customMaterial = o.glow ? FxTextures.additiveMaterial() : null;
        const rect = o.frame.rect;
        this.bits.push({
            frame: o.frame, glow: !!o.glow, color: o.color ?? [255, 255, 255], alpha: o.alpha ?? 1,
            x: o.x ?? 0, y: o.y ?? 0, vx: o.vx ?? 0, vy: o.vy ?? 0,
            gravity: o.gravity ?? 0, drag: o.drag ?? 0,
            rot: o.rot ?? 0, spin: o.spin ?? 0,
            size: o.size ?? 40, endSize: o.endSize ?? o.size ?? 40,
            aspect: o.aspect ?? (rect.width > 0 ? rect.height / rect.width : 1),
            stretch: o.stretch ?? 0,
            delay: o.delay ?? 0, life: o.life ?? 0.6,
            fadeIn: o.fadeIn ?? 0.08, fadeOutFrom: o.fadeOutFrom ?? 0.55,
            grow: o.grow ?? 'out',
            age: 0, node, sprite, tr: node.getComponent(UITransform),
        });
    }

    update(dt: number) {
        let alive = false;
        for (const b of this.bits) {
            b.age += dt;
            if (b.age < b.delay) { alive = true; continue; }
            const t = (b.age - b.delay) / b.life;
            if (t >= 1) {
                if (b.node.active) b.node.active = false;
                continue;
            }
            alive = true;
            if (!b.node.active) b.node.active = true;

            if (b.drag > 0) {
                const k = Math.exp(-b.drag * dt);
                b.vx *= k;
                b.vy *= k;
            }
            b.vy -= b.gravity * dt;
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            b.rot += b.spin * dt;

            const g = b.grow === 'out' ? easeOut(t) : b.grow === 'in' ? easeIn(t) : b.grow === 'pop' ? pop(Math.min(1, t * 2.5)) : t;
            const size = b.size + (b.endSize - b.size) * g;
            let w = size, h = size * b.aspect, angle = b.rot;
            if (b.stretch > 0) {
                const speed = Math.hypot(b.vx, b.vy);
                w = size * (1 + speed * b.stretch);
                angle = Math.atan2(b.vy, b.vx) * 180 / Math.PI;
            }
            b.tr.setContentSize(w, h);
            b.node.setPosition(b.x, b.y, 0);
            b.node.angle = angle;

            const fade = t < b.fadeIn ? t / b.fadeIn : t > b.fadeOutFrom ? 1 - (t - b.fadeOutFrom) / (1 - b.fadeOutFrom) : 1;
            this.tmpColor.set(b.color[0], b.color[1], b.color[2], Math.round(255 * b.alpha * Math.max(0, fade)));
            b.sprite.color = this.tmpColor;
        }
        if (!alive) this.recycle();
    }

    private recycle() {
        for (const b of this.bits) {
            b.node.active = false;
            this.spare.push(b.node);
        }
        this.bits.length = 0;
        this.node.active = false;
        SpriteBurst.pool.push(this);
    }
}
