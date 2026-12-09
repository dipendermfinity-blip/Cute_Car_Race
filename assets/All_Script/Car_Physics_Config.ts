/**
 * Driving feel for every car. Tune here instead of in the drive code.
 *
 * Why the car used to lift its nose: a wheel motor pushes the car body back with the same
 * torque it puts into the wheel, so more motor torque = more wheelie. Now most of the
 * acceleration is a push through the body's centre of mass along the ground, which does not
 * rotate the car, and the wheel motors only add grip and wheel spin.
 *
 * Speeds are in metres per second (32 px = 1 m).
 */
export interface CarTuning {
    /** Top speed going forward, m/s. */
    topSpeed: number;
    /** Top speed in reverse, m/s. */
    reverseSpeed: number;
    /** How quickly the car reaches top speed on flat ground, m/s². */
    acceleration: number;
    /** Tyre grip, as a multiple of gravity. Caps the push (and braking) at grip x gravity x cos(slope) x share of
     *  wheels touching: 3 keeps full acceleration on flat ground, while a steep ridge needs both wheels down
     *  and one wheel alone can't climb it. Lower = more wheel spin on hills. */
    gripCoefficient: number;
    /** The push only works while the car is within this tilt (degrees) of the ground, fading out over the last 20°,
     *  so a car on its tail or side can't drive off. */
    maxDriveTiltDeg: number;
    /** Wheel motor torque. Keep it moderate: this is what makes the nose lift. */
    motorTorque: number;
    /** Nose-up angle relative to the ground (degrees) at which the anti-wheelie starts. */
    liftStartDeg: number;
    /** Nose-up angle relative to the ground (degrees) at which the anti-wheelie is fully on. */
    liftFullDeg: number;
    /** Share of the motor torque removed when the nose is fully lifted (0..1). */
    liftTorqueCut: number;
    /** How strongly the body is held level with the ground while lifting (higher = flatter). */
    antiWheelie: number;
    /** How strongly the body follows the ground slope otherwise (low keeps the bouncy feel). */
    groundAlign: number;
    /** How fast the pitch correction reacts, per second. */
    pitchResponse: number;
    /** Fastest the pitch correction may turn the body, rad/s (1.5 ≈ 86°/s). Keeps steep landings from flinging the car. */
    maxPitchCorrection: number;
    /** Front tyre only, nose-down compared with the slope: how quickly the car leans back so the rear tyre comes
     *  down, per second (turn rate = tilt x this). */
    frontOnlyLeanBack: number;
    /** Fastest that lean-back may turn the car, rad/s (1.5 ≈ 86°/s, gentle rather than a snap). */
    frontOnlyLeanBackCap: number;
    /** Lean-back only on slopes up to this steep (degrees), so it never rotates a car onto a wall. */
    frontOnlyLeanBackMaxSlope: number;
    /** Push (as a share of one wheel's) for an upright car stuck on its belly on a crest with both wheels off. */
    bellyTraction: number;
    /** On the ground: how far the body leans back while holding gas (degrees). */
    gasLeanDeg: number;
    /** On the ground: how far the body leans forward while braking (degrees). */
    brakeLeanDeg: number;
    /** Slow-down while braking, m/s². Higher = shorter stop (the old brake stopped instantly). */
    brakeDecel: number;
    /** Wheel brake torque while braking. */
    brakeTorque: number;
    /** Below this speed (m/s) the brake pedal starts reversing instead of braking. */
    brakeToReverseSpeed: number;
    /** In the air: seconds for a pedal press to ramp up to full effect (eases the spin in). */
    airSpinRampSec: number;
    /** In the air: how quickly the spin glides towards the pedal's target, per second (lower = softer). */
    airSpinResponse: number;
    /** In the air: fastest spin the pedals can reach (rad/s). 3.14 rad/s = half a turn per second. Gas = back flip, brake = front flip. */
    maxAirSpin: number;
    /** In the air: true = only a pedal pressed after take-off turns the car. A pedal held over a ridge is ignored,
     *  so the car flies level instead of rolling; to flip, let go and press again in the air. */
    airSpinNeedsFreshPress: boolean;
    /** Soft landing: fastest the body may spin (rad/s) just after touching down. 2.5 ≈ 143°/s. */
    landingSpinCap: number;
    /** Soft landing: how long after a touchdown (seconds) that limit applies. */
    landingWindow: number;
    /** Boost: forward push (m/s²) while holding gas in the air. 0 = none. Helps better cars pull ahead on hills. */
    airBoost: number;
    /** In the air: wheel motor / brake torque (kept low so the wheels don't jerk the body around). */
    airMotorTorque: number;
    /** Gravity multiplier while airborne (higher = lower, shorter flights). */
    airGravityScale: number;
    /** Jump: upward speed given by the jump button, m/s. High enough to clear a box (the sky is endless). */
    jumpSpeed: number;
    /** In the air with no (fresh) pedal: how quickly the car turns to match the slope below, per second, so it lands
     *  on both wheels (1.5 = a 30° difference is matched in about a second; 0 = none, it keeps turning freely). */
    airReturnStrength: number;
    /** How quickly that levelling turn builds up, per second (higher = follows sooner, lower = floatier). */
    airLevelResponse: number;
    /** In the air with no pedal: how quickly the spin eases out / settles towards the levelling turn rate, per second. */
    airDamping: number;
    /** Seconds stuck on its roof or side before the car rolls itself back upright (on the ground, no jump). */
    recoverAfterSec: number;
    /** Recovery when stuck off its wheels (only when the player presses Jump): upward speed of the hop, m/s. */
    recoverHopSpeed: number;
    /** Forward speed of that hop, m/s, so the car lands past whatever trapped it. */
    recoverHopForward: number;
    /** Fastest roll back to upright during that hop, rad/s. */
    recoverSpin: number;
}

/*
 * Fast preset. Measured in the editor preview over 15 s of full throttle on Nature levels 3, 8 and 10:
 * 0 -> 30 m/s in about 1.6 s, top speed 58-69 m/s.
 * Rotation is not capped: a pedal pressed in the air spins the car (flips). A pedal just held over a ridge
 * doesn't, the car glides back to level, and landings are softened, so ridges don't roll the car.
 *
 * To go back to the calmer setup (30 m/s in about 2.5 s, top speed 45-54 m/s), use:
 *   topSpeed: 55, acceleration: 16, motorTorque: 250, liftStartDeg: 4, antiWheelie: 0.35
 */
export const DEFAULT_CAR_TUNING: CarTuning = {
    topSpeed: 70,
    reverseSpeed: 18,
    acceleration: 28,
    motorTorque: 600,
    gripCoefficient: 3,
    maxDriveTiltDeg: 60,
    liftStartDeg: 3,
    liftFullDeg: 14,
    liftTorqueCut: 0.8,
    antiWheelie: 0.5,
    groundAlign: 0.06,
    pitchResponse: 8,
    maxPitchCorrection: 1.5,
    frontOnlyLeanBack: 4,
    frontOnlyLeanBackCap: 1.5,
    frontOnlyLeanBackMaxSlope: 35,
    bellyTraction: 0.5,
    gasLeanDeg: 5,
    brakeLeanDeg: 6,
    brakeDecel: 18,
    brakeTorque: 300,
    brakeToReverseSpeed: 1.5,
    airSpinRampSec: 0.45,
    airSpinResponse: 2.5,
    maxAirSpin: 3.2,
    airSpinNeedsFreshPress: true,
    landingSpinCap: 2.5,
    landingWindow: 0.25,
    airBoost: 0,
    airMotorTorque: 40,
    airGravityScale: 1.5,
    jumpSpeed: 11.2,
    airReturnStrength: 1.5,
    airLevelResponse: 3,
    airDamping: 0.6,
    recoverAfterSec: 1.5,
    recoverHopSpeed: 5,
    recoverHopForward: 4,
    recoverSpin: 4,
};

/**
 * Each car's own driving stats, on top of the defaults above, keyed by prefab name.
 * Listed in unlock order (price in stars): the free starter is modest, every car after it is better at
 * something, and the most expensive ones are the best overall.
 * On hilly levels cars spend most of their time in the air, so top speed matters little there; what makes a
 * better car pull ahead is acceleration (regaining speed after each landing), grip (which caps acceleration:
 * keep gripCoefficient >= acceleration / 10), motorTorque (the wheel motors also push the car, uncapped by grip,
 * so they must scale with the car too) and airBoost. The car select screen shows these as
 * Speed / Power / Grip / Flips bars (see getCarStatBars).
 */
const CAR_OVERRIDES: { [carName: string]: Partial<CarTuning> } = {
    // Free starter: clearly slow, and has to crawl up the steep ridges of later levels
    Crocodile_Car: { topSpeed: 34, acceleration: 12, gripCoefficient: 2.0, motorTorque: 200, maxAirSpin: 2.8, jumpSpeed: 10.5, airBoost: 0 },
    // 25: the flipper, spins fast in the air
    Monkey_Car: { topSpeed: 40, acceleration: 16, gripCoefficient: 2.2, motorTorque: 280, maxAirSpin: 3.9, jumpSpeed: 11.9, airBoost: 1.5 },
    // 30: floaty jumper, big jumps and a lighter feel in the air
    Duck_Car: { topSpeed: 44, acceleration: 18, gripCoefficient: 2.3, motorTorque: 320, maxAirSpin: 3.5, jumpSpeed: 13.3, airGravityScale: 1.35, airBoost: 2.5 },
    // 35: the sprinter, quick off the line
    Tiger_Car: { topSpeed: 52, acceleration: 28, gripCoefficient: 2.9, motorTorque: 450, maxAirSpin: 2.8, jumpSpeed: 11.2, airBoost: 4 },
    // 40: long legs, high top speed but slow to get there
    Giraffe_Car: { topSpeed: 62, acceleration: 22, gripCoefficient: 2.6, motorTorque: 400, maxAirSpin: 2.6, jumpSpeed: 10.5, airBoost: 5 },
    // 45: the hill climber, huge grip and very stable landings, poor at flips
    Elephant_Car: { topSpeed: 48, acceleration: 26, gripCoefficient: 4.0, motorTorque: 600, maxAirSpin: 2.4, jumpSpeed: 9.8, landingSpinCap: 2.0, airBoost: 4 },
    // 50: fast all-rounder
    Deer_Car: { topSpeed: 60, acceleration: 30, gripCoefficient: 3.1, motorTorque: 500, maxAirSpin: 3.3, jumpSpeed: 11.9, airBoost: 7 },
    // 55: the trickster, best at flips
    Fox_Car: { topSpeed: 58, acceleration: 31, gripCoefficient: 3.2, motorTorque: 500, maxAirSpin: 4.3, jumpSpeed: 12.6, airBoost: 8 },
    // 60: the rocket, fastest acceleration
    Mouse_Car: { topSpeed: 66, acceleration: 37, gripCoefficient: 3.8, motorTorque: 560, maxAirSpin: 3.6, jumpSpeed: 11.9, airBoost: 10 },
    // 65: the champion, best overall
    Sheep_Car: { topSpeed: 76, acceleration: 40, gripCoefficient: 4.2, motorTorque: 650, maxAirSpin: 3.7, jumpSpeed: 12.6, airBoost: 12 },
};

export function getCarTuning(carName: string): CarTuning {
    return { ...DEFAULT_CAR_TUNING, ...(CAR_OVERRIDES[carName] || {}) };
}

/**
 * Space: Moon-like low gravity. The whole world's gravity is this share of normal while a Space level runs, so
 * jumps float high and long and falls are slow.
 */
export const SPACE_GRAVITY_SCALE = 0.4;

/** A car's tuning for low gravity (see SPACE_GRAVITY_SCALE). */
export function spaceTuning(t: CarTuning): CarTuning {
    return {
        ...t,
        // No extra pull in the air (on Earth it keeps flights short): long, floaty flights
        airGravityScale: 1,
        // Grip comes from the car's weight, which is far less here. This brings it back to ~65% of the normal
        // grip: the tyres slip a little more than on Earth, but the hills can still be climbed
        gripCoefficient: t.gripCoefficient * 1.7,
        // Smaller pushes: with so little gravity the normal ones would send the car far too high
        jumpSpeed: t.jumpSpeed * 0.8,
        recoverHopSpeed: t.recoverHopSpeed * 0.65,
        airBoost: t.airBoost * 0.6,
        // Flips a bit slower, to match the slow-motion feel of the flights
        maxAirSpin: t.maxAirSpin * 0.85,
    };
}

/**
 * Snow: icy ground. The tyres hold far less: the car pulls away and climbs more slowly (and slides back down a
 * steep icy slope if it stops), the wheels spin when the gas goes down (see ICE_WHEEL_FRICTION), braking takes
 * much longer, and it glides on when coasting (see ICE_COAST_DRAG).
 */
export function snowTuning(t: CarTuning): CarTuning {
    return {
        ...t,
        gripCoefficient: t.gripCoefficient * 0.32,
        brakeDecel: t.brakeDecel * 0.3,
        brakeTorque: t.brakeTorque * 0.2,
    };
}

/**
 * Undersea: the water holds the car up and holds it back. Gravity is this share of normal, so the car is light and
 * floaty, and see seaTuning (slower) and the drags below.
 */
export const SEA_GRAVITY_SCALE = 0.5;
/** Speed lost per second to the water (exponential): sideways while in the air or not driving, and falling and
 *  rising while in the air. Falling is held back most: falls sink slowly, topping out at about gravity / drag
 *  (5 / 0.85 ≈ 6 m/s). */
export const SEA_DRAG = 0.45;
export const SEA_SINK_DRAG = 0.85;
export const SEA_RISE_DRAG = 0.35;
/** Bubble vents: how hard the bubbles lift the car (m/s², against SEA_GRAVITY_SCALE's 5 m/s² pull: strong, as a car at speed is in the stream only a moment) and the
 *  fastest they carry it up (m/s). */
export const VENT_LIFT = 40;
export const VENT_MAX_RISE = 11;

/** A car's tuning under the sea (see SEA_GRAVITY_SCALE): a lower top speed and slower pick-up. */
export function seaTuning(t: CarTuning): CarTuning {
    return {
        ...t,
        topSpeed: t.topSpeed * 0.62,
        reverseSpeed: t.reverseSpeed * 0.7,
        acceleration: t.acceleration * 0.6,
        // No extra pull in the air: the water keeps flights floaty
        airGravityScale: 1,
        // Grip comes from the car's weight, which is half here: brought back up so the hills can be climbed
        gripCoefficient: t.gripCoefficient * 1.6,
        jumpSpeed: t.jumpSpeed * 0.8,
        recoverHopSpeed: t.recoverHopSpeed * 0.75,
        airBoost: t.airBoost * 0.4,
        // Flips turn slower in the thick water
        maxAirSpin: t.maxAirSpin * 0.75,
    };
}

/** Volcano trench lava: too thick and heavy to float in (under 1: the car sinks, slowly), speed lost per second when
 *  fully in (exponential) and the same for turning... */
export const LAVA_BUOYANCY = 0.8;
export const LAVA_DRAG = 3.6;
export const LAVA_TURN_DRAG = 5;
/** ...in it the car crawls along no faster than this (m/s), picking up at this rate (m/s per s), and any speed over
 *  that drains away this fast (per second). */
export const LAVA_CRAWL_MAX = 6;
export const LAVA_CRAWL = 8;
export const LAVA_GRAB = 6;

/** Beach trench water: how strongly it holds the car up (1 = just enough to float fully under; more floats higher). */
export const WATER_BUOYANCY = 1.9;
/** Speed lost per second in the water when fully under (exponential), and the same for turning. */
export const WATER_DRAG = 2.4;
export const WATER_TURN_DRAG = 4;
/** Floating, the tyres paddle the car along this fast at most (m/s), picking up at this rate (m/s per s). */
export const WATER_PADDLE_MAX = 7;
export const WATER_PADDLE = 9;

/** Jungle mud: in it, the car is held down to this share of its top speed (in a deep bog, the second)... */
export const MUD_SPEED = 0.3;
export const MUD_SPEED_DEEP = 0.18;
/** ...losing the speed above that this fast (per second, exponential) with both tyres in the mud. */
export const MUD_GRAB = 12;
/** ...and it's sticky: on top of that it takes away this much speed every second (m/s per s, with both tyres in),
 *  so a car rolling in off the pedal soon sticks fast, while driving it only drags a little and the car crawls on. */
export const MUD_STICK = 26;
export const MUD_STICK_DRIVING = 4;
/** Coasting in the mud, the tyres' spin dies away this fast (per second, exponential). */
export const MUD_WHEEL_STOP = 10;

/** Dunes wind: a full gust speeds the car up or slows it down this much (m/s per s): a little on the ground, much
 *  more in the air, so a jump carries further with the wind and falls short against it. */
export const WIND_GROUND = 20;
export const WIND_AIR = 30;

/** Snow: the wheels' friction on the ice, as a share of normal (low, so the motors spin them faster than the car goes). */
export const ICE_WHEEL_FRICTION = 0.03;
/** Snow: the car's slow-down while coasting (normally 0.3), so it glides on. */
export const ICE_COAST_DRAG = 0.03;

/** Stats shown on the car select screen, each 1 to 5 bars. */
export interface CarStatBars {
    speed: number;
    power: number;
    grip: number;
    flips: number;
}

/**
 * Turns a car's tuning into 1..5 bars for the car select screen. The ranges cover the slowest to the
 * best car above, so the bars always match how the cars actually drive.
 * @param animalName  "Crocodile", "Sheep"... (with or without the "_Car" suffix)
 */
export function getCarStatBars(animalName: string): CarStatBars {
    const t = getCarTuning(animalName.endsWith("_Car") ? animalName : `${animalName}_Car`);
    const bars = (value: number, min: number, max: number) =>
        Math.max(1, Math.min(5, Math.round(1 + 4 * (value - min) / (max - min))));
    // Flips: how fast it spins in the air, helped by how high it jumps
    const flipScore = t.maxAirSpin * Math.sqrt(t.jumpSpeed / 11.2);
    return {
        speed: bars(t.topSpeed, 32, 78),
        // Power: acceleration on the ground plus boost in the air
        power: bars(t.acceleration + 1.5 * t.airBoost, 12, 58),
        grip: bars(t.gripCoefficient, 2.0, 4.2),
        flips: bars(flipScore, 2.2, 4.6),
    };
}
