import { AudioClip, AudioSource, director, Director, Node } from 'cc';
import { Audio_Script } from './Audio_Script';
import { Global_Script } from './Global_Script';
import { EngineSound } from './Engine_Sound';

/** What the level sounds need to know each frame (TerrainManager fills it in). */
export interface LevelSoundState {
    /** The level is going (not over, not a tutorial pause): otherwise everything fades out. */
    running: boolean;
    /** The car's speed (m/s) and its top speed. */
    speed: number;
    topSpeed: number;
    /** What the engine is doing: pulling the car (gas, or backing up), or not while the brakes hold it, or neither. */
    pulling: boolean;
    braking: boolean;
    /** Neither wheel on the ground: the engine spins freely. */
    airborne: boolean;
    /** 0-1, from the tyres on the ground only: how hard they roll along it, and how hard they really slide on it
     *  (locked by the brakes, or coming down spinning faster than the ground goes by). */
    roll: number;
    skid: number;
    /** The ground under them is loose or wet (sand, snow, mud...): a slide scrapes instead of squeaking. */
    loose: boolean;
    /** 0-1: how much the car is in water (Beach), in lava (Volcano), riding a bubble vent (Undersea), and how hard
     *  the sand storm is blowing (Dunes). */
    water: number;
    lava: number;
    vent: number;
    wind: number;
}

/** `up` / `down`: how fast its volume follows (per second). */
type Loop = { source: AudioSource; volume: number; target: number; up: number; down: number };

/**
 * The sounds that run all through a level, as loops whose volumes follow the game:
 *  - the engine, with its gears and throttle: see EngineSound;
 *  - the tyres: rolling along the ground, and sliding on it (a rubbery squeak, or a soft scrape on loose ground). Only from
 *    what the wheels are really doing, so never in the air;
 *  - the air rushing past at speed (not where there is none, or under water);
 *  - the scene's background (birds, waves, crickets, wind, the deep sea, a cave's drips...);
 *  - what the car is in: paddling through water, crackling lava, the roar of a bubble vent, the sand storm.
 * Everything pauses with the game and fades out when the level ends. One-shot effects (landings, splashes...)
 * go through Audio_Script.oneShot instead.
 */
export class LevelSound {
    /** Each scene's background loop and how loud it is (share of the effects volume). */
    private static readonly AMBIENCE: { [theme: string]: [string, number] } = {
        Nature: ["amb_nature", 0.55], Snow: ["amb_snow", 0.5], Beach: ["amb_beach", 0.6], Jungle: ["amb_jungle", 0.6],
        Night: ["amb_night", 0.5], Space: ["amb_space", 0.6], Dunes: ["amb_dunes", 0.45], Undersea: ["amb_undersea", 0.6],
        Volcano: ["amb_volcano", 0.55], Cave: ["amb_cave", 0.6],
    };
    /** Scenes where no air rushes past. */
    private static readonly NO_AIR = new Set(["Space", "Undersea"]);

    private node: Node;
    private engine: EngineSound | null = null;
    /** The engine's fade in and out with the level (0-1). */
    private engineOn = 0;
    private loops: { [name: string]: Loop } = {};
    private ambience: Loop | null = null;
    private ambienceLevel = 0;
    private paused = false;

    private theme: string;
    private ready = false;

    constructor(parent: Node, theme: string) {
        this.node = new Node("Level_Sound");
        parent.addChild(this.node);
        this.theme = theme;
        this.build();
        // The game paused (the settings popup): pause too (updates stop then, but drawing goes on)
        director.on(Director.EVENT_BEFORE_DRAW, this.checkPause, this);
    }

    /** Sets up the loops once the game's sounds have loaded (they load in the background at the start). */
    private build() {
        if (this.ready || !Audio_Script.instance?.audioClipList?.has(EngineSound.clipName("gas", EngineSound.steps - 1))) return;
        this.ready = true;
        const theme = this.theme;
        const layer = (name: "body" | "gas") => Array.from({ length: EngineSound.steps }, (_, i) => this.makeLoop(EngineSound.clipName(name, i))?.source);
        const body = layer("body"), gas = layer("gas");
        if (body.every(x => x) && gas.every(x => x)) this.engine = new EngineSound(body, gas);
        const amb = LevelSound.AMBIENCE[theme];
        if (amb) { this.ambience = this.makeLoop(amb[0]); this.ambienceLevel = amb[1]; }
        for (const name of ["fx_water_loop", "fx_lava_loop", "fx_vent_loop", "fx_wind_loop", "fx_rush_loop"]) {
            const l = this.makeLoop(name);
            if (l) this.loops[name] = l;
        }
        // The tyres' sounds start and stop at once with the ground
        for (const name of ["fx_roll_loop", "fx_skid_loop", "fx_slide_loop"]) {
            const l = this.makeLoop(name, 25, 18);
            if (l) this.loops[name] = l;
        }
    }

    private makeLoop(name: string, up = 8, down = 4): Loop | null {
        const clip: AudioClip = Audio_Script.instance?.audioClipList?.get(name);
        if (!clip) return null;
        const source = this.node.addComponent(AudioSource);
        source.playOnAwake = false;
        source.clip = clip;
        source.loop = true;
        source.volume = 0;
        return { source, volume: 0, target: 0, up, down };
    }

    /** Every frame of the level. */
    update(dt: number, s: LevelSoundState) {
        if (!this.ready) { this.build(); if (!this.ready) return; }
        const master = Audio_Script.instance?.isMute ? 0 : Global_Script.Sound;
        const on = s.running ? 1 : 0;

        const speedK = Math.min(1, s.speed / Math.max(1, s.topSpeed));
        this.engineOn += (on - this.engineOn) * Math.min(1, dt * 5);
        this.engine?.update(dt, s, this.engineOn * master, this.paused);

        if (this.ambience) this.ambience.target = this.ambienceLevel * on;
        const set = (name: string, v: number) => { const l = this.loops[name]; if (l) l.target = Math.max(0, Math.min(1, v)) * on; };
        set("fx_water_loop", s.water * (0.35 + 0.65 * speedK) * 0.8);
        set("fx_lava_loop", s.lava * 0.9);
        set("fx_vent_loop", s.vent * 0.9);
        set("fx_wind_loop", s.wind * 0.85);
        set("fx_roll_loop", s.roll * 0.45);
        set("fx_rush_loop", LevelSound.NO_AIR.has(this.theme) ? 0 : 0.3 * speedK * speedK);
        // (A car sliding to a stop at the finish is still heard)
        const slide = (name: string, v: number) => { const l = this.loops[name]; if (l) l.target = v; };
        slide("fx_skid_loop", s.loose ? 0 : s.skid * 0.45);
        slide("fx_slide_loop", s.skid * (s.loose ? 0.4 : 0.1));

        // Ease every loop to its volume (fast up, gentler down); play while it can be heard
        for (const l of this.allLoops()) {
            l.volume += (l.target - l.volume) * Math.min(1, dt * (l.target > l.volume ? l.up : l.down));
            const v = l.volume * master;
            l.source.volume = v;
            if (v > 0.005) { if (!l.source.playing && !this.paused) l.source.play(); }
            else if (l.source.playing && l.target === 0) l.source.stop();
        }
    }

    private checkPause() {
        const paused = director.isPaused();
        if (paused === this.paused) return;
        this.paused = paused;
        if (paused) this.engine?.stop();
        for (const l of this.allLoops()) {
            if (paused) { if (l.source.playing) l.source.pause(); }
            else if (l.volume > 0.005) l.source.play();
        }
    }

    private allLoops(): Loop[] {
        const all = Object.values(this.loops);
        if (this.ambience) all.push(this.ambience);
        return all;
    }

    destroy() {
        director.off(Director.EVENT_BEFORE_DRAW, this.checkPause, this);
        this.engine?.stop();
        for (const l of this.allLoops()) if (l.source.isValid) l.source.stop();
        if (this.node.isValid) this.node.destroy();
    }
}
