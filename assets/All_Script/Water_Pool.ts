import { Color, Graphics, Node, Sprite, UITransform } from 'cc';
import { worldHeight } from './TerrainNoise';
import { FxTextures } from './Fx_Textures';

/**
 * Beach: the water in one trench. Its surface is a row of little columns joined by springs, so anything that
 * falls in makes real ripples that spread out, bounce off the sides and die away, on top of a gentle swell.
 *
 * Drawn twice, in the ground's space: deep water behind the car (it hides the trench behind it) and a light
 * see-through layer in front, with the bright surface line, so a car in the water looks under water.
 * TerrainManager calls update() every frame.
 *
 * Volcano: the same, filled with lava instead: glowing orange, its waves thick and slow, dark crust drifting on it,
 * bubbles swelling up on its surface and popping, and a hot glow over it.
 */
export class WaterPool {
    /** Surface columns this far apart (px). */
    private static readonly STEP = 10;
    private static readonly SPRING = 60;
    private static readonly DAMP = 2.2;
    private static readonly SPREAD = 0.24;

    /** World x of the water's left and right ends, and its surface at rest (ground-space y). */
    readonly left: number;
    readonly right: number;
    readonly level: number;

    private offset: number;
    private h: number[] = [];
    private v: number[] = [];
    private time = Math.random() * 10;
    private back: Graphics;
    private front: Graphics;
    private bottom: number[] = [];
    private lava: boolean;
    /** Lava: bubbles on the surface (world x, how big it gets, how far through its life), and the glow over it. */
    private domes: { x: number; r: number; age: number; life: number }[] = [];
    private domeIn = 0;
    private glow: Sprite = null;
    private glowColor = new Color();

    /**
     * @param start, end  world x of the trench (lip and far ledge)
     * @param level       the water's surface (ground-space y)
     * @param offset      world x minus the layers' x (the ground's space)
     * @param lava        Volcano: lava, not water
     */
    constructor(backLayer: Node, frontLayer: Node, start: number, end: number, level: number, offset: number, lava = false) {
        this.level = level;
        this.lava = lava;
        this.offset = offset;
        // The water reaches from the near wall to where the far slope comes out of it
        let l = start, r = end;
        while (l < end && worldHeight(l) >= level) l += 2;
        while (r > l && worldHeight(r) >= level) r -= 2;
        this.left = l;
        this.right = r;
        const n = Math.max(2, Math.ceil((r - l) / WaterPool.STEP) + 1);
        for (let i = 0; i < n; i++) {
            this.h.push(0);
            this.v.push(0);
            this.bottom.push(worldHeight(this.xAt(i)));
        }
        this.back = WaterPool.makeGraphics(backLayer, lava ? "Lava_Back" : "Water_Back");
        this.front = WaterPool.makeGraphics(frontLayer, lava ? "Lava_Front" : "Water_Front");
        if (lava) {
            // A hot glow over the lava (behind the car)
            const node = new Node("Lava_Glow");
            node.layer = backLayer.layer;
            node.addComponent(UITransform).setContentSize((r - l) * 1.25 + 200, 260);
            node.setPosition((l + r) / 2 - offset, level + 10, 0);
            backLayer.addChild(node);
            node.setSiblingIndex(this.back.node.getSiblingIndex());
            this.glow = node.addComponent(Sprite);
            this.glow.sizeMode = Sprite.SizeMode.CUSTOM;
            this.glow.spriteFrame = FxTextures.glow();
            this.glow.customMaterial = FxTextures.additiveMaterial();
        }
        this.draw();
    }

    private static makeGraphics(layer: Node, name: string): Graphics {
        const node = new Node(name);
        node.layer = layer.layer;
        node.addComponent(UITransform);
        layer.addChild(node);
        return node.addComponent(Graphics);
    }

    private xAt(i: number): number {
        return Math.min(this.right, this.left + i * WaterPool.STEP);
    }

    /** Whether world x is over this water. */
    covers(worldX: number): boolean {
        return worldX >= this.left && worldX <= this.right;
    }

    /** The surface at world x right now (ripples and swell included). */
    surfaceAt(worldX: number): number {
        const f = Math.max(0, Math.min(this.h.length - 1, (worldX - this.left) / WaterPool.STEP));
        const i = Math.floor(f), j = Math.min(this.h.length - 1, i + 1), t = f - i;
        return this.level + this.swell(worldX) + this.h[i] * (1 - t) + this.h[j] * t;
    }

    private swell(worldX: number): number {
        // (Lava heaves slowly)
        if (this.lava) return 3 * Math.sin(worldX * 0.012 + this.time * 0.7) + 1.5 * Math.sin(worldX * 0.037 - this.time * 0.5);
        return 2.5 * Math.sin(worldX * 0.025 + this.time * 2.1) + 1.5 * Math.sin(worldX * 0.061 - this.time * 1.4);
    }

    /** Pushes the surface at world x (px/s: negative pushes it down, as something falling in does). */
    push(worldX: number, speed: number, width = 60) {
        const c = (worldX - this.left) / WaterPool.STEP, r = width / WaterPool.STEP;
        for (let i = Math.max(0, Math.floor(c - r)); i <= Math.min(this.h.length - 1, Math.ceil(c + r)); i++) {
            const k = 1 - Math.abs(i - c) / (r + 1);
            if (k > 0) this.v[i] += speed * k;
        }
    }

    update(dt: number) {
        this.time += dt;
        const n = this.h.length;
        const step = Math.min(dt, 1 / 30);
        for (let i = 0; i < n; i++) {
            // (Lava is thick: its waves die away fast)
            const a = -WaterPool.SPRING * this.h[i] - WaterPool.DAMP * (this.lava ? 3 : 1) * this.v[i];
            this.v[i] += a * step;
            this.h[i] += this.v[i] * step;
            this.h[i] = Math.max(-90, Math.min(90, this.h[i]));
        }
        // Ripples spread to the neighbours (a few passes, so they travel at a good speed)
        for (let pass = 0; pass < 4; pass++) {
            for (let i = 0; i < n; i++) {
                if (i > 0) this.v[i - 1] += WaterPool.SPREAD * (this.h[i] - this.h[i - 1]) * step * 60;
                if (i < n - 1) this.v[i + 1] += WaterPool.SPREAD * (this.h[i] - this.h[i + 1]) * step * 60;
            }
        }
        if (this.lava) this.updateLava(dt);
        this.draw();
    }

    private static readonly DEEP = new Color(28, 128, 196, 235);
    private static readonly DEEPER = new Color(16, 86, 150, 150);
    private static readonly TINT = new Color(110, 210, 250, 90);
    private static readonly SURFACE = new Color(225, 250, 255, 255);
    private static readonly SHINE = new Color(150, 228, 255, 200);

    private static readonly LAVA_DEEP = new Color(236, 92, 22, 255);
    private static readonly LAVA_DEEPER = new Color(178, 42, 16, 220);
    private static readonly LAVA_TINT = new Color(255, 112, 24, 96);
    private static readonly LAVA_SURFACE = new Color(255, 226, 110, 255);
    private static readonly LAVA_SHINE = new Color(255, 160, 50, 220);
    private static readonly CRUST = new Color(96, 30, 18, 200);
    private static readonly DOME = new Color(255, 178, 60, 255);
    private static readonly DOME_HOT = new Color(255, 238, 150, 255);

    /** Lava: bubbles swell up and pop (with a little splash in the surface), and the glow flickers. */
    private updateLava(dt: number) {
        this.domeIn -= dt;
        const width = this.right - this.left;
        if (this.domeIn <= 0 && width > 60) {
            this.domeIn = (0.25 + Math.random() * 0.5) * 900 / Math.max(300, width);
            this.domes.push({ x: this.left + 30 + Math.random() * (width - 60), r: 9 + Math.random() * 14, age: 0, life: 0.9 + Math.random() * 0.8 });
        }
        for (let i = this.domes.length - 1; i >= 0; i--) {
            const d = this.domes[i];
            d.age += dt;
            if (d.age >= d.life) {
                this.push(d.x, -60 - d.r * 4, 25);
                this.domes.splice(i, 1);
            }
        }
        if (this.glow) {
            this.glowColor.set(255, 120, 40, Math.round(255 * (0.34 + 0.06 * Math.sin(this.time * 2.3) + 0.04 * Math.sin(this.time * 5.1))));
            this.glow.color = this.glowColor;
        }
    }

    private draw() {
        const n = this.h.length, o = this.offset;
        const top = (i: number) => this.level + this.swell(this.xAt(i)) + this.h[i];
        const lava = this.lava;

        // Behind the car: the water body, down to the trench floor, and a deeper band lower down
        const g = this.back;
        g.clear();
        g.fillColor = lava ? WaterPool.LAVA_DEEP : WaterPool.DEEP;
        g.moveTo(this.xAt(0) - o, top(0));
        for (let i = 1; i < n; i++) g.lineTo(this.xAt(i) - o, top(i));
        for (let i = n - 1; i >= 0; i--) g.lineTo(this.xAt(i) - o, this.bottom[i] - 2);
        g.close();
        g.fill();
        g.fillColor = lava ? WaterPool.LAVA_DEEPER : WaterPool.DEEPER;
        const deep = this.level - 70;
        let started = false;
        for (let i = 0; i < n; i++) {
            if (this.bottom[i] >= deep) continue;
            if (!started) { g.moveTo(this.xAt(i) - o, deep); started = true; } else g.lineTo(this.xAt(i) - o, deep);
        }
        if (started) {
            for (let i = n - 1; i >= 0; i--) if (this.bottom[i] < deep) g.lineTo(this.xAt(i) - o, this.bottom[i] - 2);
            g.close();
            g.fill();
        }
        if (lava) {
            // Dark crust drifting slowly along just under the surface
            g.fillColor = WaterPool.CRUST;
            const drift = this.time * 14;
            for (let i = 1; i < n - 1; i++) {
                const x = this.xAt(i), k = Math.sin((x - drift) * 0.021) + 0.6 * Math.sin((x - drift) * 0.047 + 2);
                if (k < 0.75) continue;
                const t = top(i), w = WaterPool.STEP * 0.5 + 1, h = 3 + 5 * (k - 0.75);
                g.ellipse(x - o, t - 9, w + 4, h);
            }
            g.fill();
            // Bubbles swelling up out of the surface (the last of their life: popping)
            for (const d of this.domes) {
                const k = d.age / d.life, r = d.r * Math.sin(Math.min(1, k * 1.15) * Math.PI / 2);
                const sy = this.surfaceAt(d.x);
                g.fillColor = k > 0.85 ? WaterPool.DOME_HOT : WaterPool.DOME;
                g.circle(d.x - o, sy - r * 0.35, r);
                g.fill();
            }
        }

        // In front of the car: a light see-through tint and the surface line with a shine under it
        const f = this.front;
        f.clear();
        f.fillColor = lava ? WaterPool.LAVA_TINT : WaterPool.TINT;
        f.moveTo(this.xAt(0) - o, top(0));
        for (let i = 1; i < n; i++) f.lineTo(this.xAt(i) - o, top(i));
        for (let i = n - 1; i >= 0; i--) f.lineTo(this.xAt(i) - o, this.bottom[i] - 2);
        f.close();
        f.fill();
        f.lineWidth = 5;
        f.strokeColor = lava ? WaterPool.LAVA_SURFACE : WaterPool.SURFACE;
        f.moveTo(this.xAt(0) - o, top(0));
        for (let i = 1; i < n; i++) f.lineTo(this.xAt(i) - o, top(i));
        f.stroke();
        f.lineWidth = 3;
        f.strokeColor = lava ? WaterPool.LAVA_SHINE : WaterPool.SHINE;
        f.moveTo(this.xAt(1) - o, top(1) - 9);
        for (let i = 2; i < n - 1; i++) f.lineTo(this.xAt(i) - o, top(i) - 9);
        f.stroke();
    }

    destroy() {
        if (this.back?.node?.isValid) this.back.node.destroy();
        if (this.front?.node?.isValid) this.front.node.destroy();
        if (this.glow?.node?.isValid) this.glow.node.destroy();
    }
}
