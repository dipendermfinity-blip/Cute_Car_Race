import { SpriteFrame, ImageAsset, Texture2D, Material, builtinResMgr, gfx } from 'cc';

/**
 * Effect pictures made in code (no files to load or forget to include in a build): soft glows, lens-flare
 * sparkles, soft shockwave rings, a light beam, smoke, and shaded gold metal shards. Each is made once and
 * shared. Plus a "glow" (additive) sprite material, so bright effects light up what is behind them instead of
 * covering it.
 *
 * Most are white, to be tinted with the sprite's colour; the shards carry their own gold shading.
 */

type Pixel = (x: number, y: number) => [number, number, number, number]; // x, y in -1..1; returns rgba 0..1

const cache: { [name: string]: SpriteFrame | SpriteFrame[] } = {};
let additive: Material = null;

function makeFrame(w: number, h: number, pixel: Pixel): SpriteFrame {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const [r, g, b, a] = pixel((x + 0.5) / w * 2 - 1, (y + 0.5) / h * 2 - 1);
            const i = (y * w + x) * 4;
            data[i] = Math.round(Math.max(0, Math.min(1, r)) * 255);
            data[i + 1] = Math.round(Math.max(0, Math.min(1, g)) * 255);
            data[i + 2] = Math.round(Math.max(0, Math.min(1, b)) * 255);
            data[i + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
        }
    }
    const image = new ImageAsset({ _data: data, _compressed: false, width: w, height: h, format: Texture2D.PixelFormat.RGBA8888 });
    const texture = new Texture2D();
    texture.image = image;
    texture.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
    const frame = new SpriteFrame();
    frame.texture = texture;
    // The dynamic atlas can't copy pictures made from raw pixels (it would crash the renderer)
    frame.packable = false;
    return frame;
}

function once(name: string, make: () => SpriteFrame): SpriteFrame {
    return (cache[name] as SpriteFrame) ?? (cache[name] = make()) as SpriteFrame;
}

const smooth = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

export class FxTextures {

    /** Spotlight darkness: solid everywhere except a soft-edged round hole in the middle (radius HOLE of the
     *  half-width). Scale it so the hole fits the target; the solid part covers the rest of the screen. */
    static readonly HOLE = 0.14;
    static spotlight(): SpriteFrame {
        return once('spotlight', () => makeFrame(256, 256, (x, y) => {
            const r = Math.hypot(x, y);
            const a = smooth((r - FxTextures.HOLE) / 0.05);
            return [1, 1, 1, a];
        }));
    }

    /** Plain white, to be tinted and stretched (e.g. a solid dark cover). */
    static solid(): SpriteFrame {
        return once('solid', () => makeFrame(4, 4, () => [1, 1, 1, 1]));
    }

    /** A wooden plank (for the rope bridge): warm brown with grain lines, darker edges and a nail at each end. */
    static woodPlank(): SpriteFrame {
        return once('woodPlank', () => makeFrame(64, 16, (x, y) => {
            const edge = Math.max(Math.abs(x), Math.abs(y));
            const grain = 0.5 + 0.5 * Math.sin(x * 9 + Math.sin(x * 23) * 0.6 + y * 2.2);
            let r = 0.62 + 0.08 * grain, g = 0.40 + 0.06 * grain, b = 0.2 + 0.03 * grain;
            // Lighter top, darker bottom, dark rim
            const light = 1.08 - 0.22 * (y + 1) / 2;
            r *= light; g *= light; b *= light;
            if (edge > 0.82) { r *= 0.62; g *= 0.58; b *= 0.55; }
            // Nails near each end
            if (Math.hypot((Math.abs(x) - 0.8) * 4, y * 1.1) < 0.28) { r = g = b = 0.32; }
            return [r, g, b, 1];
        }));
    }

    /** A snowflake dot like the Snow background's falling snow: solid and round, with a soft rim. */
    static snowDot(): SpriteFrame {
        return once('snowDot', () => makeFrame(32, 32, (x, y) => {
            const r = Math.hypot(x, y);
            return [1, 1, 1, smooth((1 - r) / 0.35)];
        }));
    }

    /** Soft round glow: bright middle, fading smoothly to nothing. */
    static glow(): SpriteFrame {
        return once('glow', () => makeFrame(64, 64, (x, y) => {
            const r2 = x * x + y * y;
            const a = Math.exp(-r2 * 4.2) * smooth((1 - Math.sqrt(r2)) * 4);
            return [1, 1, 1, a];
        }));
    }

    /** Lens-flare sparkle: a hot core, a soft halo, long thin light streaks across and up, faint diagonals. */
    static flare(): SpriteFrame {
        return once('flare', () => makeFrame(128, 128, (x, y) => {
            const r2 = x * x + y * y, r = Math.sqrt(r2);
            const edge = smooth((1 - r) * 3);
            const core = Math.exp(-r2 * 60);
            const halo = 0.35 * Math.exp(-r2 * 9);
            const across = Math.exp(-y * y * 2200) * Math.pow(Math.max(0, 1 - Math.abs(x)), 2.2);
            const up = Math.exp(-x * x * 2200) * Math.pow(Math.max(0, 1 - Math.abs(y)), 2.2);
            const d1 = x - y, d2 = x + y;
            const diag = 0.35 * (Math.exp(-d1 * d1 * 1500) + Math.exp(-d2 * d2 * 1500)) * Math.pow(Math.max(0, 1 - r * 1.25), 2);
            return [1, 1, 1, Math.min(1, (core + halo + across + up + diag) * edge)];
        }));
    }

    /** A soft ring (shockwave): a bright thin line with a soft glow on both sides. */
    static ring(): SpriteFrame {
        return once('ring', () => makeFrame(128, 128, (x, y) => {
            const d = Math.sqrt(x * x + y * y) - 0.84;
            const a = Math.exp(-d * d * 900) + 0.3 * Math.exp(-d * d * 90);
            return [1, 1, 1, Math.min(1, a) * smooth((1 - Math.sqrt(x * x + y * y)) * 12 + 0.5)];
        }));
    }

    /** A puff of smoke: solid in the middle, a slightly lumpy soft edge, faint swirls inside. */
    static smoke(): SpriteFrame {
        return once('smoke', () => {
            const bumps: [number, number][] = [];
            for (let i = 0; i < 7; i++) bumps.push([(i / 7) * Math.PI * 2 + (Math.random() - 0.5) * 0.6, 0.06 + Math.random() * 0.08]);
            return makeFrame(64, 64, (x, y) => {
                const ang = Math.atan2(y, x);
                let edge = 0.82;
                for (const [a, h] of bumps) {
                    const d = Math.atan2(Math.sin(ang - a), Math.cos(ang - a));
                    edge += h * Math.exp(-d * d * 6);
                }
                const t = Math.max(0, Math.min(1, 1 - Math.hypot(x, y) / Math.min(1, edge)));
                const swirl = 0.88 + 0.12 * Math.sin(x * 7.3 + Math.sin(y * 5.1) * 2) * Math.sin(y * 6.7 + x * 2.3);
                return [1, 1, 1, t * t * (3 - 2 * t) * swirl];
            });
        });
    }

    /** A billowing cloud of dust (for a sand storm): a wide soft blob, thicker at its heart, with wispy, uneven
     *  density through it. Tint it sandy. */
    static dustCloud(): SpriteFrame {
        return once('dustCloud', () => {
            const seed = Math.random() * 10;
            return makeFrame(128, 64, (x, y) => {
                const r = Math.hypot(x, y * 1.05);
                const body = Math.max(0, 1 - r);
                const n = 0.55
                    + 0.2 * Math.sin(x * 4.1 + seed + Math.sin(y * 3.3) * 1.6)
                    + 0.15 * Math.sin(y * 7.7 - x * 2.9 + seed * 2)
                    + 0.1 * Math.sin(x * 11.3 + y * 6.1 - seed);
                const a = Math.min(1, Math.pow(body, 0.9) * 1.6) * Math.max(0, Math.min(1, n * 1.5));
                return [1, 1, 1, a];
            });
        });
    }

    /** Thick at the bottom, thinning out upwards (for a haze lying low over the ground). Tint it. */
    static fadeUp(): SpriteFrame {
        return once('fadeUp', () => makeFrame(4, 64, (_x, y) => {
            // (y runs -1 at the top of the picture to 1 at its bottom)
            const k = (y + 1) / 2;
            return [1, 1, 1, 0.4 + 0.6 * k * k];
        }));
    }

    /** An air bubble: a clear middle, a bright thin rim, and a shine at its top left. */
    static bubble(): SpriteFrame {
        return once('bubble', () => makeFrame(32, 32, (x, y) => {
            const r = Math.hypot(x, y);
            const rim = Math.exp(-(r - 0.8) * (r - 0.8) * 90);
            const inside = r < 0.8 ? 0.16 + 0.14 * r : 0;
            const shine = Math.exp(-((x + 0.32) ** 2 + (y + 0.36) ** 2) * 40);
            const a = Math.min(1, rim * 0.95 + inside + shine) * smooth((1 - r) * 10);
            return [1, 1, 1, a];
        }));
    }

    /** A soft puff of smoke for building up plumes: dense in the middle, fading out smoothly over most of its
     *  radius, with a lumpy, uneven edge and faint swirls, so many of them overlapping merge into one cloud. */
    static softPuff(): SpriteFrame {
        return once('softPuff', () => {
            const seed = Math.random() * 10;
            return makeFrame(64, 64, (x, y) => {
                const ang = Math.atan2(y, x);
                const edge = 0.86 + 0.08 * Math.sin(ang * 3 + seed) + 0.06 * Math.sin(ang * 5 - seed * 2);
                const r = Math.hypot(x, y) / edge;
                const body = smooth((1 - r) / 0.75);
                const swirl = 0.82 + 0.18 * Math.sin(x * 6.1 + Math.sin(y * 4.3 + seed) * 2) * Math.sin(y * 5.3 - x * 2.1);
                return [1, 1, 1, Math.pow(body, 1.3) * swirl];
            });
        });
    }

    /** Boulders (for a Cave rockfall), a few different shapes: a lumpy stone with a dark outline, lit from the top
     *  left, a darker underside, and a crack or two. They carry their own colours. */
    static rocks(): SpriteFrame[] {
        const got = cache['rocks'] as SpriteFrame[];
        if (got) return got;
        const frames: SpriteFrame[] = [];
        for (let v = 0; v < 3; v++) {
            const n = 7 + v, radii: number[] = [];
            for (let i = 0; i < n; i++) radii.push(0.74 + Math.random() * 0.2);
            const crackA = Math.random() * Math.PI * 2;
            frames.push(makeFrame(64, 64, (x, y) => {
                // (y runs down the picture: up is -y)
                const ang = Math.atan2(y, x), r = Math.hypot(x, y);
                const f = ((ang + Math.PI) / (Math.PI * 2)) * n, i0 = Math.floor(f) % n, t = f - Math.floor(f);
                const edge = radii[i0] * (1 - t) + radii[(i0 + 1) % n] * t;
                // (A soft edge just outside the outline, so it isn't jagged)
                if (r > edge) return [0.24, 0.15, 0.15, smooth((edge + 0.03 - r) / 0.03)];
                const rim = edge - r;
                // Outline
                if (rim < 0.09) return [0.24, 0.15, 0.15, 1];
                // Lit from the top left, darker underneath
                const light = 0.5 + 0.5 * Math.max(-1, Math.min(1, (-x * 0.6 - y * 0.8) / edge));
                const grain = 0.94 + 0.06 * Math.sin(x * 23 + y * 17) * Math.sin(y * 11 - x * 7);
                let rr = (0.42 + 0.26 * light) * grain, gg = (0.31 + 0.22 * light) * grain, bb = (0.29 + 0.2 * light) * grain;
                // A highlight near the top left
                if (Math.hypot(x + 0.3, y + 0.32) < 0.22) { rr += 0.1; gg += 0.09; bb += 0.08; }
                // A crack
                const ca = Math.cos(crackA), sa = Math.sin(crackA);
                const along = x * ca + y * sa, across = -x * sa + y * ca + 0.08 * Math.sin(along * 9);
                if (Math.abs(across) < 0.035 && along > -0.1 && along < edge * 0.85) { rr *= 0.55; gg *= 0.55; bb *= 0.55; }
                return [rr, gg, bb, 1];
            }));
        }
        cache['rocks'] = frames;
        return frames;
    }

    /** Makes the commonly used pictures now (e.g. while a popup opens), so the first effect doesn't hitch. */
    static prewarm() {
        FxTextures.spotlight();
        FxTextures.glow();
        FxTextures.flare();
        FxTextures.ring();
        FxTextures.additiveMaterial();
    }

    /** Sprite material that adds light (additive blending): glows, flares and beams brighten what's behind. */
    static additiveMaterial(): Material {
        if (additive) return additive;
        const base = builtinResMgr.get<Material>('ui-sprite-material');
        const mat = new Material();
        // The additive blend is passed to copy() as an override, NOT set afterwards with
        // mat.overridePipelineStates(). On a plain Material (not a MaterialInstance) that call is not allowed:
        // on Android/iOS the native engine calls CC_ABORT() and the app crashes (seen after closing an ad, when
        // the unlock popup runs FxTextures.prewarm()); in the browser it only logs a warning and the blend is
        // silently ignored. copy(base, { states }) sets the blend while the passes are built, on every platform.
        mat.copy(base, {
            states: {
                blendState: {
                    targets: [{
                        blend: true,
                        blendSrc: gfx.BlendFactor.SRC_ALPHA, blendDst: gfx.BlendFactor.ONE,
                        blendSrcAlpha: gfx.BlendFactor.SRC_ALPHA, blendDstAlpha: gfx.BlendFactor.ONE,
                    }],
                },
            },
        } as any);
        additive = mat;
        return mat;
    }
}
