import { PhysicsSystem2D } from 'cc';

/**
 * Slow motion for the game world only: the physics, the car (its drive code, its and its driver's animation),
 * its dirt and hit effects. The UI keeps normal time, so tips, buttons and popups don't slow down with it.
 *
 * Several things can ask for it at once: each asks under its own key and the slowest wins. It eases there over real
 * seconds. 1 = normal speed, 0 = standing still (the tutorial waiting for a tap).
 *
 * Physics: exactly one step every frame, as long as that frame was (times the world's speed, kept between 1/120
 * and 1/30 s). So the car moves smoothly whatever the frame rate: with fixed 1/60 s steps, frames that don't come
 * every 1/60 s (a 90 Hz screen, a late frame) would move it on some frames and not others (a jerky car at speed),
 * and slow motion is smooth too (one small step a frame). At a steady 60 fps it is the same as fixed steps.
 */
export class WorldTime {
    /** The world's speed now (1 = normal). Scale world frame times by it. */
    static scale = 1;

    /** The world stands completely still (the tutorial waiting for a tap). */
    static get frozen() { return WorldTime.scale < 0.001; }

    private static wants: { [key: string]: number } = {};
    private static target = 1;
    /** How fast `scale` moves towards `target`, per real second. */
    private static rate = 10;
    private static baseStep = 0;
    private static installed = false;

    /** Hooks into the physics (once). */
    static install() {
        if (WorldTime.installed) return;
        const physics = PhysicsSystem2D.instance;
        if (!physics) return;
        WorldTime.installed = true;
        WorldTime.baseStep = physics.fixedTimeStep;
        const simulate = physics.postUpdate.bind(physics);
        physics.postUpdate = (dt: number) => {
            if (WorldTime.frozen) return;
            const step = Math.min(1 / 30, Math.max(1 / 120, dt)) * Math.max(0.02, WorldTime.scale);
            physics.fixedTimeStep = step;
            // Nothing left over from earlier frames: this frame's one step, no more, no less
            (physics as any)._accumulator = 0;
            simulate(step * 1.0001);
        };
    }

    /** Asks for slow motion (`scale` of normal), reached in about `seconds` real seconds. */
    static want(key: string, scale: number, seconds = 0.2) {
        WorldTime.wants[key] = scale;
        WorldTime.retarget(seconds);
    }

    /** No longer needs it: back towards normal (or what something else still wants). */
    static release(key: string, seconds = 0.3) {
        if (!(key in WorldTime.wants)) return;
        delete WorldTime.wants[key];
        WorldTime.retarget(seconds);
    }

    /** Normal speed straight away, nothing asked (a level ending or being left). */
    static reset() {
        WorldTime.wants = {};
        WorldTime.target = 1;
        WorldTime.scale = 1;
        WorldTime.apply();
    }

    private static retarget(seconds: number) {
        let t = 1;
        for (const k in WorldTime.wants) t = Math.min(t, WorldTime.wants[k]);
        WorldTime.target = t;
        WorldTime.rate = Math.abs(t - WorldTime.scale) / Math.max(0.01, seconds);
    }

    /** Once a frame, with the real frame time: eases towards the speed asked for. */
    static tick(realDt: number) {
        const d = WorldTime.target - WorldTime.scale;
        if (d === 0) return;
        const step = WorldTime.rate * realDt;
        WorldTime.scale = Math.abs(d) <= step ? WorldTime.target : WorldTime.scale + Math.sign(d) * step;
        WorldTime.apply();
    }

    /** (The step itself is set each frame by the physics hook in install.) */
    private static apply() { }
}
