import { Color, Graphics, Node, Sprite, UITransform } from 'cc';
import { FxTextures } from './Fx_Textures';
import { Audio_Script } from './Audio_Script';

/** A billow of dust rolling across the screen. */
type Cloud = { node: Node; sprite: Sprite; color: Color; x: number; y: number; vx: number; vy: number; alpha: number; age: number; spin: number; w: number; h: number };
/** A fine streak of blown sand. */
type Grain = { x: number; y: number; vx: number; len: number; alpha: number; phase: number };

/**
 * Dunes: every so often a gust of wind sweeps through and pushes the car back or forward (TerrainManager applies
 * `push`: a little on the ground, much more in the air), so jumps are best timed with it. Each gust is announced:
 * a wind arrow pops up under the progress bar pointing the way it will blow, and the first wisps of dust drift in;
 * then the sand storm rolls through (billows of dust tumbling across the screen, a sandy haze thickest near the
 * ground, fine streaks of sand) and dies away. The storm moves at one steady pace all through: as a gust builds
 * up and dies down, there is more or less dust in the air, not faster or slower dust.
 *
 * Drawn on the screen (the buttons' layer, under them), so it doesn't move with the camera.
 */
export class WindGusts {
    /** The warning before a gust, its building up, how long it blows (random between), and its dying away (s). */
    private static readonly WARN = 1.3;
    private static readonly RISE = 1.0;
    private static readonly BLOW: [number, number] = [1.8, 2.8];
    private static readonly FADE = 1.3;
    /** Calm between gusts (s, random between), at level 1 and at level 10 (in between, in between). */
    private static readonly GAP_FIRST: [number, number] = [6, 10];
    private static readonly GAP_LAST: [number, number] = [4, 7];
    /** The first gust comes this long after the start (s, random between). */
    private static readonly FIRST: [number, number] = [4, 6];
    /** How strong gusts are (1 = the full push in Car_Physics_Config), at level 1 and at level 10. */
    private static readonly STRENGTH_FIRST: [number, number] = [0.65, 0.85];
    private static readonly STRENGTH_LAST: [number, number] = [0.85, 1];

    /** The storm: how many dust billows and sand streaks are in the air at its height, and how fast they go (px/s). */
    private static readonly CLOUDS = 18;
    private static readonly GRAINS = 120;
    private static readonly CLOUD_SPEED: [number, number] = [620, 900];
    private static readonly GRAIN_SPEED: [number, number] = [1250, 1750];
    /** How thick the haze gets at the bottom of the screen (alpha; it thins out upwards). */
    private static readonly HAZE_ALPHA = 0.5;

    private static readonly DUST = [new Color(226, 180, 116, 255), new Color(206, 154, 92, 255), new Color(240, 208, 156, 255), new Color(190, 136, 78, 255)];
    private static readonly GRAIN = new Color(255, 236, 196, 255);
    private static readonly HAZE = new Color(222, 176, 112, 255);
    private static readonly ARROW_FILL = new Color(255, 249, 232, 255);
    private static readonly ARROW_EDGE = new Color(150, 88, 34, 255);

    /** Which way the wind pushes now and how hard: -1 (full, backwards) to 1 (full, forwards); 0 when calm. */
    push = 0;
    /** Which way the next or current gust blows (1 forwards, -1 backwards). */
    dir = 1;

    private phase: "calm" | "warn" | "rise" | "blow" | "fade" = "calm";
    private timer: number;
    private blowFor = 2;
    private strength = 1;
    private level: number;
    /** How thick the storm is now (0-1), and the time (for the arrow's bobbing and the dust's swirl). */
    private storm = 0;
    private time = 0;

    private stormNode: Node;
    private haze: Sprite;
    private hazeColor = new Color();
    private cloudLayer: Node;
    private clouds: Cloud[] = [];
    private spareClouds: Cloud[] = [];
    private grainG: Graphics;
    private grains: Grain[] = [];
    private width: number;
    private height: number;
    private arrow: Node;
    private arrowG: Graphics;
    /** The alpha the arrow was last drawn with (it is redrawn when that changes: a Graphics drawing doesn't fade
     *  with UIOpacity). */
    private arrowAlpha = -1;

    /**
     * @param canvas  the screen's root (the storm goes in it, just under the buttons)
     * @param ui      the buttons' node (the arrow goes in it, under the progress bar)
     */
    constructor(canvas: Node, ui: Node, level: number) {
        this.level = (Math.max(1, Math.min(10, level)) - 1) / 9;
        this.timer = WindGusts.rand(WindGusts.FIRST);
        const size = canvas.getComponent(UITransform).contentSize;
        this.width = size.width + 200;
        this.height = size.height;

        // The storm: over the world, under the buttons, in screen space (where the buttons are)
        const storm = this.makeNode("Sand_Storm", canvas, ui.layer);
        storm.setSiblingIndex(ui.getSiblingIndex());
        storm.setWorldPosition(ui.worldPosition);
        this.stormNode = storm;

        // A haze lying thickest over the ground (a sprite: a Graphics fill doesn't fade, and swallowed what was
        // drawn after it)
        const haze = this.makeNode("Haze", storm, ui.layer);
        haze.getComponent(UITransform).setContentSize(this.width, this.height);
        this.haze = haze.addComponent(Sprite);
        this.haze.sizeMode = Sprite.SizeMode.CUSTOM;
        this.haze.spriteFrame = FxTextures.fadeUp();
        this.haze.color = this.hazeColor.set(WindGusts.HAZE.r, WindGusts.HAZE.g, WindGusts.HAZE.b, 0);

        this.cloudLayer = this.makeNode("Dust", storm, ui.layer);
        this.grainG = this.makeNode("Grains", storm, ui.layer).addComponent(Graphics);

        // The wind arrow, under the progress bar
        const arrow = this.makeNode("Wind_Arrow", ui, ui.layer);
        arrow.getComponent(UITransform).setContentSize(180, 100);
        const bar = ui.getChildByName("Progress_Bar");
        arrow.setPosition(0, (bar ? bar.position.y : 260) - 120, 0);
        this.arrowG = arrow.addComponent(Graphics);
        arrow.active = false;
        this.arrow = arrow;
    }

    private makeNode(name: string, parent: Node, layer: number): Node {
        const n = new Node(name);
        n.layer = layer;
        n.addComponent(UITransform);
        parent.addChild(n);
        return n;
    }

    /**
     * Every frame (world time).
     * @param active  gusts may start (not while the level is over or a tutorial is running); one under way dies down
     */
    /** How hard the storm is blowing now (0-1): the wind's sound follows it (see LevelSound). */
    get gustLevel(): number {
        return this.storm * (0.75 + 0.25 * Math.min(1, this.strength));
    }

    update(dt: number, active: boolean) {
        this.time += dt;
        this.timer -= dt;
        switch (this.phase) {
            case "calm":
                if (this.timer <= 0 && active) {
                    this.phase = "warn";
                    this.timer = WindGusts.WARN;
                    this.dir = Math.random() < 0.5 ? -1 : 1;
                    this.strength = WindGusts.rand(WindGusts.mix(WindGusts.STRENGTH_FIRST, WindGusts.STRENGTH_LAST, this.level));
                    this.blowFor = WindGusts.rand(WindGusts.BLOW);
                }
                break;
            case "warn":
                if (this.timer <= 0) { this.phase = "rise"; this.timer = WindGusts.RISE; }
                break;
            case "rise":
                if (this.timer <= 0) { this.phase = "blow"; this.timer = this.blowFor; }
                break;
            case "blow":
                if (this.timer <= 0) { this.phase = "fade"; this.timer = WindGusts.FADE; }
                break;
            case "fade":
                if (this.timer <= 0) {
                    this.phase = "calm";
                    this.timer = WindGusts.rand(WindGusts.mix(WindGusts.GAP_FIRST, WindGusts.GAP_LAST, this.level));
                }
                break;
        }
        // Calm while the level isn't going (it ends, or a tutorial): a gust under way dies down
        if (!active && this.phase !== "calm" && this.phase !== "fade") { this.phase = "fade"; this.timer = WindGusts.FADE; }

        // How hard it pushes, and how thick the storm is: both build up and die down smoothly (eased in and out)
        const ease = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };
        let force = 0, storm = 0;
        if (this.phase === "warn") storm = 0.18 * ease(1 - this.timer / WindGusts.WARN);
        else if (this.phase === "rise") { const k = ease(1 - this.timer / WindGusts.RISE); force = k; storm = 0.18 + 0.82 * k; }
        else if (this.phase === "blow") { force = 1; storm = 1; }
        else if (this.phase === "fade") { const k = ease(this.timer / WindGusts.FADE); force = k; storm = k; }
        // (A gust swells and slackens a little as it blows)
        if (force > 0) force *= 0.9 + 0.1 * Math.sin(this.time * 4.1);
        this.push = this.dir * force * this.strength;
        this.storm = storm;

        this.updateHaze();
        this.updateClouds(dt);
        this.updateGrains(dt);
        this.updateArrow();
    }

    private updateHaze() {
        this.hazeColor.a = Math.round(255 * WindGusts.HAZE_ALPHA * this.storm * (0.85 + 0.15 * this.strength));
        this.haze.color = this.hazeColor;
    }

    /** Billows of dust tumbling across from the windward side at the storm's pace; more of them as it thickens. */
    private updateClouds(dt: number) {
        const w = this.width, h = this.height;
        const want = Math.round(WindGusts.CLOUDS * this.storm);
        // New ones come in just off the windward edge
        if (this.clouds.length < want && Math.random() < dt * 20) this.addCloud();

        for (let i = this.clouds.length - 1; i >= 0; i--) {
            const c = this.clouds[i];
            c.age += dt;
            c.x += c.vx * dt;
            c.y += (c.vy + 14 * Math.sin(this.time * 0.9 + c.spin * 9)) * dt;
            const gone = c.vx > 0 ? c.x - c.w / 2 > w / 2 : c.x + c.w / 2 < -w / 2;
            if (gone) {
                c.node.active = false;
                this.spareClouds.push(c);
                this.clouds.splice(i, 1);
                continue;
            }
            // (Fading in as it comes, so none pops up; and thinner as the storm dies away)
            const a = c.alpha * Math.min(1, c.age / 0.5) * Math.min(1, this.storm * 1.6);
            c.color.a = Math.round(255 * a);
            c.sprite.color = c.color;
            c.node.setPosition(c.x, c.y, 0);
            c.node.angle += c.spin * dt;
            const puff = 1 + 0.06 * Math.sin(this.time * 1.7 + c.spin * 5);
            c.node.setScale(puff, puff, 1);
        }
    }

    private addCloud() {
        const w = this.width, h = this.height;
        const c = this.spareClouds.pop() ?? this.makeCloud();
        // Mostly low down, rolling along over the dunes; bigger ones lower
        const low = Math.pow(Math.random(), 1.1);
        c.w = 380 + Math.random() * 420 + (1 - low) * 200;
        c.h = c.w * (0.45 + Math.random() * 0.2);
        c.node.getComponent(UITransform).setContentSize(c.w, c.h);
        c.x = this.dir > 0 ? -w / 2 - c.w / 2 : w / 2 + c.w / 2;
        c.y = -h / 2 + 40 + low * h * 0.85;
        c.vx = this.dir * WindGusts.rand(WindGusts.CLOUD_SPEED) * (0.9 + 0.2 * this.strength);
        c.vy = (Math.random() - 0.5) * 30;
        c.alpha = 0.28 + Math.random() * 0.22;
        c.age = 0;
        c.spin = (Math.random() - 0.5) * 16;
        const tint = WindGusts.DUST[Math.floor(Math.random() * WindGusts.DUST.length)];
        c.color.set(tint.r, tint.g, tint.b, 0);
        c.sprite.color = c.color;
        c.node.angle = (Math.random() - 0.5) * 20;
        c.node.setPosition(c.x, c.y, 0);
        c.node.active = true;
        this.clouds.push(c);
    }

    private makeCloud(): Cloud {
        const node = this.makeNode("Billow", this.cloudLayer, this.cloudLayer.layer);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = FxTextures.dustCloud();
        return { node, sprite, color: new Color(), x: 0, y: 0, vx: 0, vy: 0, alpha: 0, age: 0, spin: 0, w: 1, h: 1 };
    }

    /** Fine streaks of sand whipping past, a little quicker than the dust. */
    private updateGrains(dt: number) {
        const g = this.grainG, w = this.width, h = this.height;
        const want = WindGusts.GRAINS * this.storm;
        let spawn = want * dt * 1.2;
        while (spawn > 0 && this.grains.length < WindGusts.GRAINS * 1.5) {
            if (spawn < 1 && Math.random() > spawn) break;
            spawn -= 1;
            this.grains.push({
                x: this.dir > 0 ? -w / 2 - Math.random() * 80 : w / 2 + Math.random() * 80,
                y: -h / 2 + h * Math.pow(Math.random(), 1.5),
                vx: this.dir * WindGusts.rand(WindGusts.GRAIN_SPEED),
                len: 26 + Math.random() * 70, alpha: 0.35 + Math.random() * 0.45, phase: Math.random() * 6.3,
            });
        }
        g.clear();
        g.lineCap = Graphics.LineCap.ROUND;
        const fade = Math.min(1, this.storm * 1.6);
        for (const [lo, hi, width] of [[0, 0.6, 1.6], [0.6, 1, 2.6]]) {
            g.strokeColor = new Color(WindGusts.GRAIN.r, WindGusts.GRAIN.g, WindGusts.GRAIN.b, Math.round(255 * (lo + hi) / 2 * fade));
            g.lineWidth = width;
            let any = false;
            for (const p of this.grains) {
                if (p.alpha < lo || p.alpha >= hi) continue;
                const y = p.y + Math.sin(this.time * 6 + p.phase) * 3;
                g.moveTo(p.x, y);
                g.lineTo(p.x - Math.sign(p.vx) * p.len, y + Math.sin(this.time * 6 + p.phase - 0.5) * 2);
                any = true;
            }
            if (any) g.stroke();
        }
        for (let i = this.grains.length - 1; i >= 0; i--) {
            const p = this.grains[i];
            p.x += p.vx * dt;
            p.y += Math.sin(this.time * 2.5 + p.phase) * 10 * dt;
            if (p.x < -w / 2 - 150 || p.x > w / 2 + 150) this.grains.splice(i, 1);
        }
    }

    /** The arrow: pops up blinking during the warning, holds and bobs the wind's way while it blows, then fades. */
    private updateArrow() {
        const a = this.arrow;
        let alpha = 0, scale = 1, shift = 0;
        if (this.phase === "warn") {
            const k = 1 - this.timer / WindGusts.WARN;
            alpha = 0.45 + 0.55 * (0.5 + 0.5 * Math.cos(this.time * 16));
            scale = 0.6 + 0.4 * Math.min(1, k * 4);
        } else if (this.phase === "rise" || this.phase === "blow") {
            alpha = 1;
            scale = 1.05 + 0.05 * Math.sin(this.time * 9);
            shift = 10 * Math.sin(this.time * 9);
        } else if (this.phase === "fade") {
            alpha = Math.max(0, this.timer / WindGusts.FADE);
        }
        a.active = alpha > 0;
        if (!a.active) return;
        const a8 = Math.round(255 * alpha);
        if (a8 !== this.arrowAlpha) { this.arrowAlpha = a8; WindGusts.drawArrow(this.arrowG, alpha); }
        const size = scale * (0.85 + 0.25 * this.strength);
        a.setScale(this.dir * size, size, 1);
        a.setPosition(this.dir * shift, a.position.y, 0);
    }

    /** A chunky arrow pointing right (flipped for a backward gust), with wind lines trailing behind it. */
    private static drawArrow(g: Graphics, alpha: number) {
        const c = (col: Color, a = 1) => new Color(col.r, col.g, col.b, Math.round(col.a * a * alpha));
        g.clear();
        g.lineJoin = Graphics.LineJoin.ROUND;
        g.lineCap = Graphics.LineCap.ROUND;
        const outline = () => {
            g.moveTo(-40, 13);
            g.lineTo(12, 13);
            g.lineTo(12, 32);
            g.lineTo(58, 0);
            g.lineTo(12, -32);
            g.lineTo(12, -13);
            g.lineTo(-40, -13);
            g.close();
        };
        // Shadow, then the arrow
        g.fillColor = c(new Color(80, 45, 15, 90));
        g.moveTo(-37, 9); g.lineTo(15, 9); g.lineTo(15, 28); g.lineTo(61, -4); g.lineTo(15, -36); g.lineTo(15, -17); g.lineTo(-37, -17); g.close();
        g.fill();
        outline();
        g.fillColor = c(WindGusts.ARROW_FILL);
        g.fill();
        outline();
        g.strokeColor = c(WindGusts.ARROW_EDGE);
        g.lineWidth = 5;
        g.stroke();
        // Wind lines trailing behind it (edged like the arrow)
        const lines: [number, number, number][] = [[27, -58, -84], [0, -52, -96], [-27, -58, -78]];
        for (const [color, width] of [[WindGusts.ARROW_EDGE, 10], [WindGusts.ARROW_FILL, 5]] as [Color, number][]) {
            g.strokeColor = c(color);
            g.lineWidth = width;
            for (const [y, x0, x1] of lines) { g.moveTo(x0, y); g.lineTo(x1, y); }
            g.stroke();
        }
    }

    private static mix(a: [number, number], b: [number, number], k: number): [number, number] {
        return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    }

    private static rand([lo, hi]: [number, number]): number {
        return lo + Math.random() * (hi - lo);
    }

    destroy() {
        if (this.stormNode.isValid) this.stormNode.destroy();
        if (this.arrow.isValid) this.arrow.destroy();
    }
}
