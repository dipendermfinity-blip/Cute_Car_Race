import { AudioSource } from 'cc';

/** What the engine needs to know each frame. */
export interface EngineState {
    /** The car's speed (m/s) and its top speed. */
    speed: number;
    topSpeed: number;
    /** The pedal is driving the car (gas, or backing up). */
    pulling: boolean;
    /** The brakes are holding it. */
    braking: boolean;
    /** No wheel on the ground: the engine has nothing to push. */
    airborne: boolean;
}

/** One rev step of one layer. */
type Voice = { source: AudioSource; volume: number };

/**
 * The car's engine: how fast it turns (rpm) and how hard it works, from the car's speed through an automatic
 * gearbox, and the sound of that.
 *
 * Driving off it revs up against the clutch, climbs through each gear, and drops as the next one goes in. Letting
 * go of the gas, the wheels keep it turning but it goes quiet; under the brakes it falls to idle; in the air with
 * the gas held it races; landing pulls it back to the car's speed.
 *
 * The sound is a toy car's, cute rather than real: at many speeds, each a little quicker and higher than the last
 * (Cocos can't change a sound's pitch), in two layers: "body" (a wind-up toy's soft whirr and tick) and "gas" (a
 * brighter whirr on top, only with the throttle open). One step is heard at a time, with a quick crossfade to the next. The steps beside it already run silently,
 * so a change never waits for a sound to start; all others are stopped (phones play only 24 sounds at once, and a
 * paused one still counts).
 */
export class EngineSound {
    /** The speeds the clips stand for: `steps` of them, by equal ratios, from IDLE to MAX. */
    private static readonly IDLE = 850;
    private static readonly MAX = 6000;
    static readonly steps = 43;

    /** The speed each gear reaches at full revs, as a share of the car's top speed (the last one is long, so the
     *  engine settles down at full speed instead of screaming). */
    private static readonly GEARS = [0.28, 0.5, 0.78, 1.25];
    private static readonly REDLINE = 5900;
    private static readonly SHIFT_UP = 5300;
    private static readonly SHIFT_DOWN = 2300;
    /** Off the line the clutch slips: the engine doesn't go below this while pulling in first. */
    private static readonly LAUNCH = 2300;
    private static readonly AIR_REVS = 5500;
    /** How long a gear change takes the engine off the gas, and the shortest time in a gear (seconds). */
    private static readonly SHIFT_TIME = 0.17;
    private static readonly GEAR_MIN_TIME = 0.4;

    /** Layers' loudness (share of the effects volume). */
    private static readonly BODY_IDLE = 0.62;
    private static readonly BODY_FULL = 0.78;
    private static readonly GAS = 0.8;
    /** How fast steps crossfade (per second). */
    private static readonly FADE = 20;

    /** The sounds' clips, by layer and step. */
    static clipName(layer: "body" | "gas", step: number) { return `fx_eng_${layer}_${step}`; }

    rpm = EngineSound.IDLE;
    gear = 0;
    /** 0-1: how hard it works. */
    throttle = 0;

    private body: Voice[];
    private gas: Voice[];
    /** Each step's share of the sound (0-1), and the one it is moving to. */
    private mix: number[];
    private step = 0;
    private shift = 0;
    private inGear = 0;
    private time = 0;

    constructor(body: AudioSource[], gas: AudioSource[]) {
        this.body = body.map(source => ({ source, volume: 0 }));
        this.gas = gas.map(source => ({ source, volume: 0 }));
        this.mix = body.map(() => 0);
    }

    /** Every frame. `volume` 0-1: the effects volume, and the fade at the end of the level. */
    update(dt: number, s: EngineState, volume: number, paused: boolean) {
        this.turn(dt, s);
        this.sound(dt, s, volume, paused);
    }

    /** The gearbox and the revs. */
    private turn(dt: number, s: EngineState) {
        const E = EngineSound;
        this.time += dt;
        this.inGear += dt;
        this.shift = Math.max(0, this.shift - dt);
        const speedK = s.speed / Math.max(1, s.topSpeed);
        const revsIn = (gear: number) => E.REDLINE * speedK / E.GEARS[gear];

        // Gears follow the speed on the ground. Only a change up on the gas is heard (the engine let off for a moment)
        if (!s.airborne && this.inGear > E.GEAR_MIN_TIME) {
            const revs = revsIn(this.gear);
            let gear = this.gear;
            if (revs > E.SHIFT_UP && gear < E.GEARS.length - 1) gear++;
            else if (revs < E.SHIFT_DOWN && gear > 0) gear--;
            if (gear !== this.gear) {
                if (gear > this.gear && s.pulling) this.shift = E.SHIFT_TIME;
                this.gear = gear;
                this.inGear = 0;
            }
        }

        let target: number, rate: number;
        if (s.airborne) {
            target = s.pulling ? E.AIR_REVS : E.IDLE;
            rate = s.pulling ? 5 : 2;
        } else if (s.braking) {
            target = E.IDLE;        // (the wheels are locked: clutch in)
            rate = 4;
        } else {
            target = revsIn(this.gear);
            if (s.pulling && this.gear === 0) target = Math.max(target, E.LAUNCH + 0.35 * target);
            rate = this.shift > 0 ? 16 : s.pulling ? 11 : 7;
        }
        target = Math.max(E.IDLE, Math.min(E.REDLINE, target));
        this.rpm += (target - this.rpm) * Math.min(1, dt * rate);

        // Works hardest pulling away; less to do near top speed, and nothing to push in the air
        const work = !s.pulling || this.shift > 0 ? 0 : s.airborne ? 0.6 : 1 - 0.35 * Math.min(1, speedK);
        this.throttle += (work - this.throttle) * Math.min(1, dt * (work > this.throttle ? 14 : 16));
    }

    private sound(dt: number, s: EngineState, volume: number, paused: boolean) {
        const E = EngineSound;
        // Never perfectly steady
        const wobble = 1 + 0.006 * Math.sin(this.time * 7.1) + 0.005 * Math.sin(this.time * 12.7);
        const at = this.stepAt(this.rpm * wobble);
        if (Math.abs(at - this.step) > 0.6) this.step = Math.max(0, Math.min(this.mix.length - 1, Math.round(at)));

        const revK = (this.rpm - E.IDLE) / (E.MAX - E.IDLE);
        const body = (E.BODY_IDLE + (E.BODY_FULL - E.BODY_IDLE) * Math.sqrt(revK)) * (0.75 + 0.25 * Math.min(1, this.throttle * 2)) * volume;
        const gas = E.GAS * this.throttle * volume;
        for (let i = 0; i < this.mix.length; i++) {
            const on = i === this.step ? 1 : 0;
            const d = on - this.mix[i];
            this.mix[i] += Math.sign(d) * Math.min(Math.abs(d), E.FADE * dt);
            const k = Math.sin(this.mix[i] * Math.PI / 2);
            const near = volume > 0.003 && Math.abs(i - this.step) <= 1;
            this.set(this.body[i], body * k, near, paused);
            this.set(this.gas[i], gas * k, near, paused);
        }
    }

    private set(v: Voice, volume: number, near: boolean, paused: boolean) {
        if (volume !== v.volume) { v.volume = volume; v.source.volume = volume; }
        if (paused) return;
        const run = near || volume > 0.003;
        if (run && !v.source.playing) v.source.play();
        else if (!run && v.source.playing) v.source.stop();
    }

    /** Where `rpm` falls among the steps. */
    private stepAt(rpm: number): number {
        const E = EngineSound;
        const r = Math.max(E.IDLE, Math.min(E.MAX, rpm));
        return (E.steps - 1) * Math.log(r / E.IDLE) / Math.log(E.MAX / E.IDLE);
    }

    /** The game paused, or the level is being left: silent at once (it picks up again by itself). */
    stop() {
        for (const v of [...this.body, ...this.gas]) if (v.source.isValid && v.source.playing) v.source.stop();
    }
}
