import { Global_Script } from "./Global_Script";

/**
 * Ground shape: a sum of sine waves (big rolling hills plus smaller ripples on top), growing from flat at the
 * start of a level up to full size. Used for the terrain mesh, the grass collider, item placement and the car's
 * ground checks, so the shape stays the same everywhere.
 */

// Per level: [base frequency, how fast the hills grow with distance]
const FREQUENCY_VALUES = [
    [0.001, 0.001],
    [0.002, 0.002],
    [0.003, 0.003],
    [0.004, 0.004],
    [0.005, 0.005],
    [0.005, 0.006],
    [0.004, 0.007],
    [0.003, 0.008],
    [0.003, 0.009],
    [0.003, 0.009],
];

// The waves that make up the ground: frequency (times the level's base frequency) and share of the hill height
const HARMONICS = [
    { mult: 1.00, weight: 0.50 },
    { mult: 0.43, weight: 0.30 },
    { mult: 1.73, weight: 0.20 },
    { mult: 2.91, weight: 0.12 },
    { mult: 5.37, weight: 0.06 },
];

const FLAT_ZONE = 1000;
const MAX_AMP = 600;

const weightCache: { [key: string]: number[] } = {};

/**
 * Wave weights for a level, with the short ripples softened so the ground never bends tighter than
 * Global_Script.terrainMinRadius (px). The cars sit low between their wheels, so sharp little ridges made the
 * body hit the ground and tip the car. Only the ripples (waves faster than the main hill wave) are touched,
 * fastest first: the big hills keep their height and steepness, so the levels stay as hard as before.
 */
function harmonicWeights(f: number, minRadius: number): number[] {
    const key = `${f}|${minRadius}`;
    const cached = weightCache[key];
    if (cached) return cached;

    const weights = HARMONICS.map(h => h.weight);
    if (minRadius > 0) {
        // Curvature each wave adds at full hill size (amplitude x wavenumber squared); the worst case is when
        // they all bend the same way at once
        const curvature = HARMONICS.map(h => MAX_AMP * h.weight * Math.pow(f * h.mult, 2));
        let total = curvature.reduce((a, b) => a + b, 0);
        const maxCurvature = 1 / minRadius;
        const ripplesFastestFirst = HARMONICS.map((h, i) => i)
            .filter(i => HARMONICS[i].mult > 1)
            .sort((a, b) => HARMONICS[b].mult - HARMONICS[a].mult);
        for (const i of ripplesFastestFirst) {
            if (total <= maxCurvature) break;
            const cut = Math.min(curvature[i], total - maxCurvature);
            weights[i] *= (curvature[i] - cut) / curvature[i];
            total -= cut;
        }
    }

    weightCache[key] = weights;
    return weights;
}

/**
 * Chasms for rope bridges (Global_Script.bridgeZones): a flat ledge each side at one height (the bridge hangs
 * between the ledges' edges), the hills easing into the ledges over BRIDGE_BLEND, and between the ledges a gorge
 * made of the ground itself: a rounded lip, walls curving down steep and then easing out onto a flat floor, with a
 * stream along the bottom (TerrainManager fills it).
 */
export const BRIDGE_LEDGE = 170;
const BRIDGE_BLEND = 1200;
/** The walls start dropping this far before the bridge's ends, so the end planks hang free instead of resting on
 *  the lip. */
const BRIDGE_LIP = 22;
/** The lip is rounded over this width (from the flat ledge into the wall). */
const BRIDGE_ROUND = 24;
const BRIDGE_DEPTH = 300;
/** The gorge's flat floor, this wide. */
const BRIDGE_FLOOR = 140;
/** The stream: its surface this far above the floor. */
export const BRIDGE_WATER = 95;
/** The chasm floor never goes below this (the terrain is drawn down to -512). */
const BRIDGE_FLOOR_MIN = -430;

/** A chasm's ledge height (worked out once, with the ground). */
function chasmHeight(z: { start: number; end: number; height?: number }): number {
    if (z.height === undefined) {
        // Between the hills either side, so neither side has to climb far; high enough for the full depth
        z.height = (hillHeight(z.start - BRIDGE_LEDGE) + hillHeight(z.end + BRIDGE_LEDGE)) / 2;
        z.height = Math.max(z.height, BRIDGE_FLOOR_MIN + 20 + BRIDGE_DEPTH);
    }
    return z.height;
}

/** The stream's surface in a chasm (ground-space y). */
export function chasmWaterLevel(z: { start: number; end: number; height?: number }): number {
    return chasmHeight(z) - BRIDGE_DEPTH + BRIDGE_WATER;
}

function withChasms(worldX: number, height: number): number {
    for (const z of Global_Script.bridgeZones) {
        const a = z.start - BRIDGE_LEDGE - BRIDGE_BLEND, b = z.end + BRIDGE_LEDGE + BRIDGE_BLEND;
        if (worldX < a || worldX > b) continue;
        // Once the level is over, chasms not reached yet are left out (the ground flattens for the finish)
        if (Global_Script.isGameFinished && a >= Global_Script.endFlatStartX) continue;
        const H = chasmHeight(z);
        if (worldX < z.start - BRIDGE_LEDGE) return height + (H - height) * smootherstep((worldX - a) / BRIDGE_BLEND);
        if (worldX > z.end + BRIDGE_LEDGE) return H + (height - H) * smootherstep((worldX - z.end - BRIDGE_LEDGE) / BRIDGE_BLEND);
        if (worldX <= z.start - BRIDGE_LIP || worldX >= z.end + BRIDGE_LIP) return H;
        // Each wall: a quarter sine (steep at the top, flattening onto the floor), its top corner rounded off
        const floor = H - BRIDGE_DEPTH;
        const wall = (z.end - z.start + 2 * BRIDGE_LIP - BRIDGE_FLOOR) / 2;
        const fromLip = Math.min(worldX - (z.start - BRIDGE_LIP), (z.end + BRIDGE_LIP) - worldX);
        const drop = Math.sin(Math.PI / 2 * Math.min(1, fromLip / wall)) * smootherstep(fromLip / BRIDGE_ROUND);
        return H - (H - floor) * drop;
    }
    return height;
}

/**
 * Beach: water-filled trenches (Global_Script.trenchZones). Coming from the left: the hills ease into a flat
 * ledge, where a wooden ramp stands (Wood_Ramp, built by TerrainManager, its high end right at the lip). From the
 * lip the ground curves down a long smooth slope to the trench floor; across the floor, the same slope climbs
 * back up to the far ledge (the way out for a car that fell in the water), then a short flat landing and the
 * hills again. The water fills the trench to TRENCH_WATER below the ledges.
 */
/** The wooden ramp: its length along the ledge, ending at the lip, and how high its end is. */
export const TRENCH_RAMP = 380;
export const TRENCH_RAMP_H = 80;
const TRENCH_RUNUP = 260;
const TRENCH_BLEND = 1100;
export const TRENCH_DEPTH = 270;
/** The slopes into and out of the trench: this wide (a gentle S, steepest about 33° in the middle)... */
const TRENCH_SLOPE = 640;
/** ...or narrower (steeper, down to about 45°) in a narrow trench, with at least this much floor between them. */
const TRENCH_SLOPE_MIN = 420;
const TRENCH_FLOOR_MIN = 60;
const TRENCH_LANDING = 320;
/** The water's surface, this far below the ledges. */
export const TRENCH_WATER = 40;

/** Narrowest a trench can be (lip to far ledge): the slope in, a little floor and the slope out. */
export const TRENCH_MIN_SPAN = 2 * TRENCH_SLOPE_MIN + TRENCH_FLOOR_MIN;

/** Width of each of a trench's slopes, for its span (lip to far ledge). */
function trenchSlope(span: number): number {
    return Math.max(TRENCH_SLOPE_MIN, Math.min(TRENCH_SLOPE, (span - TRENCH_FLOOR_MIN) / 2));
}

/** How far up a slope (from its foot) the water's surface reaches, as a share of the slope's width. */
const WET_SHARE = Math.acos(1 - 2 * (TRENCH_DEPTH - TRENCH_WATER) / TRENCH_DEPTH) / Math.PI;

/** The span (lip to far ledge) that puts the water's far edge this far past the lip. */
export function trenchSpanFor(waterRight: number): number {
    // span - dry = waterRight, where dry (the far slope above the water) = (1 - WET_SHARE) * slope(span)
    const dry = 1 - WET_SHARE;
    const wide = waterRight + dry * TRENCH_SLOPE;
    if (trenchSlope(wide) >= TRENCH_SLOPE) return wide;
    return Math.max(TRENCH_MIN_SPAN, (waterRight - dry * TRENCH_FLOOR_MIN / 2) / (1 - dry / 2));
}

/** A trench's far ledge, sized now if it hasn't been yet (see Global_Script.sizeTrench). */
function trenchEnd(z: { start: number; end?: number }): number {
    if (z.end === undefined) {
        if (Global_Script.sizeTrench) Global_Script.sizeTrench(z);
        if (z.end === undefined) z.end = z.start + TRENCH_MIN_SPAN + 300;
    }
    return z.end;
}

/** Where a trench's stretch begins (the hills start easing into its run-up). */
function trenchFrom(z: { start: number }): number {
    return z.start - TRENCH_RAMP - TRENCH_RUNUP - TRENCH_BLEND;
}

function withTrenches(worldX: number, height: number): number {
    for (const z of Global_Script.trenchZones) {
        const a = trenchFrom(z);
        if (worldX < a || worldX > trenchEnd(z) + TRENCH_LANDING + TRENCH_BLEND) continue;
        // Once the level is over, trenches not reached yet are left out (the ground flattens for the finish)
        if (Global_Script.isGameFinished && a >= Global_Script.endFlatStartX) continue;
        if (z.height === undefined) {
            z.height = (hillHeight(z.start - TRENCH_RAMP - TRENCH_RUNUP) + hillHeight(trenchEnd(z) + TRENCH_LANDING)) / 2;
            // Deep enough everywhere: the trench floor stays above the bottom of the drawn ground
            z.height = Math.max(z.height, BRIDGE_FLOOR_MIN + 20 + TRENCH_DEPTH);
        }
        const H = z.height, floor = H - TRENCH_DEPTH;
        const runup = z.start - TRENCH_RAMP - TRENCH_RUNUP;
        const end = trenchEnd(z), landingEnd = end + TRENCH_LANDING;
        if (worldX < runup) return height + (H - height) * smootherstep((worldX - a) / TRENCH_BLEND);
        if (worldX > landingEnd) return H + (height - H) * smootherstep((worldX - landingEnd) / TRENCH_BLEND);
        if (worldX <= z.start || worldX >= end) return H;
        // Down from the lip, across the floor and back up: the same smooth S both sides
        const slope = trenchSlope(end - z.start), exitStart = end - slope;
        if (worldX < z.start + slope) return floor + (H - floor) * (1 + Math.cos(Math.PI * (worldX - z.start) / slope)) / 2;
        if (worldX < exitStart) return floor;
        return floor + (H - floor) * (1 - Math.cos(Math.PI * (worldX - exitStart) / slope)) / 2;
    }
    return height;
}

/**
 * Where the ground can start flattening for the finish, once the level is over with the ground made up to world x.
 * If that's partway through a Beach trench or a Nature chasm (part of it already made), it's kept whole (water,
 * ramp and bridge and all) and the flattening starts after it instead: one cut off there would be left half dug,
 * dry, or with no bridge.
 */
export function finishFlatStart(worldX: number): number {
    for (const z of Global_Script.mudZones) {
        if (worldX > z.start - 100 && worldX < z.end + 100) return z.end + 100;
    }
    for (const z of Global_Script.bridgeZones) {
        if (worldX > z.start - BRIDGE_LEDGE - BRIDGE_BLEND && worldX < z.end + BRIDGE_LEDGE) return z.end + BRIDGE_LEDGE;
    }
    for (const z of Global_Script.trenchZones) {
        if (worldX > trenchFrom(z) && worldX < trenchEnd(z) + TRENCH_LANDING) return trenchEnd(z) + TRENCH_LANDING;
    }
    return worldX;
}

/** Beach: the water's surface over world x (at rest), or null where there's no trench water. */
export function trenchWaterAt(worldX: number): { level: number; zone: { start: number; end?: number; height?: number } } | null {
    for (const z of Global_Script.trenchZones) {
        if (worldX < z.start || z.height === undefined || worldX > trenchEnd(z)) continue;
        const level = z.height - TRENCH_WATER;
        return level > worldHeight(worldX) ? { level, zone: z } : null;
    }
    return null;
}

function smootherstep(t: number): number {
    const c = Math.max(0, Math.min(1, t));
    return c * c * c * (c * (c * 6 - 15) + 10);
}

/** Whether world x is in or right by a chasm or a Beach trench (nothing is placed there). */
export function nearChasm(worldX: number, margin = 250): boolean {
    for (const z of Global_Script.bridgeZones) {
        if (worldX > z.start - BRIDGE_LEDGE - margin && worldX < z.end + BRIDGE_LEDGE + margin) return true;
    }
    // Jungle mud
    for (const z of Global_Script.mudZones) {
        if (worldX > z.start - margin && worldX < z.end + margin) return true;
    }
    // Beach trenches: from the run-up to the landing
    for (const z of Global_Script.trenchZones) {
        if (worldX > z.start - TRENCH_RAMP - TRENCH_RUNUP - margin && worldX < trenchEnd(z) + TRENCH_LANDING + margin) return true;
    }
    return false;
}

/** The rolling hills alone (no chasms, no finish). */
function hillHeight(worldX: number): number {
    const values = FREQUENCY_VALUES[Global_Script.level - 1];
    Global_Script.frequency = values[0];
    Global_Script.rampSpeed = values[1];

    const dist = Math.max(0, worldX - FLAT_ZONE);
    const amp = Math.min(dist * Global_Script.rampSpeed, MAX_AMP);

    if (amp <= 0) return 0;

    const f = Global_Script.frequency;
    const w = harmonicWeights(f, Global_Script.terrainMinRadius);

    let height = 0;
    for (let i = 0; i < HARMONICS.length; i++) {
        height += Math.sin(worldX * f * HARMONICS[i].mult) * amp * w[i];
    }

    height += amp * 0.5;
    return height;
}

/** Jungle: patches at least this long are deep bogs. */
export const MUD_DEEP_LENGTH = 800;
/** How far the ground sinks under a mud patch (a small one less, a deep bog further), so the car sits down in it. */
const MUD_DIP_SMALL = 10;
const MUD_DIP = 16;
const MUD_DIP_DEEP = 22;

/** Jungle: how far the ground is sunk under the mud at world x (0 outside the patches). */
export function mudDip(worldX: number): number {
    for (const z of Global_Script.mudZones) {
        if (worldX <= z.start || worldX >= z.end) continue;
        // (None past the finish: the mud isn't drawn there)
        if (Global_Script.isGameFinished && z.start >= Global_Script.endFlatStartX) return 0;
        const len = z.end - z.start, ease = Math.min(110, len / 3);
        const k = Math.min(1, (worldX - z.start) / ease, (z.end - worldX) / ease);
        const dip = len >= MUD_DEEP_LENGTH ? MUD_DIP_DEEP : len >= 300 ? MUD_DIP : MUD_DIP_SMALL;
        return dip * smootherstep(k);
    }
    return 0;
}

/**
 * Jungle: the hills' own x for world x. Each mud patch lies on a level bed let into the bottom of a hollow
 * (TerrainManager.planMud puts its start there): the hills part at it, the bed runs flat for the patch's length,
 * and the rest of the hills carry on after it, moved on by that length. So the mud lies level however hilly the
 * ground gets, with the slopes rising out of it on both sides. (Zones in order along x.)
 */
export function hillX(worldX: number): number {
    let shift = 0;
    for (const z of Global_Script.mudZones) {
        if (worldX >= z.end) { shift += z.end - z.start; continue; }
        if (worldX > z.start) return z.start - shift;
        break;
    }
    return worldX - shift;
}

export function worldHeight(worldX: number): number {
    let height = withTrenches(worldX, withChasms(worldX, hillHeight(hillX(worldX)))) - mudDip(worldX);

    // Level over (completed or failed): the hills shrink away to flat ground for the finish. Eased in and out
    // (smootherstep), so the ground bends gently into the fade and out onto the flat instead of kinking into a
    // straight ramp.
    if (Global_Script.isGameFinished) {
        const start = Global_Script.endFlatStartX;
        const range = Global_Script.endFadeRange;
        if (worldX > start) {
            const t = Math.min(1, (worldX - start) / range);
            const eased = t * t * t * (t * (t * 6 - 15) + 10);
            height *= (1 - eased);
        }
    }

    return height;
}
