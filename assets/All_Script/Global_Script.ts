import { _decorator, Component } from 'cc';
const { ccclass, property } = _decorator;

/** The three driving buttons (the first-time tutorial waits for each). */
export type DriveButton = 'race' | 'brake' | 'jump';

@ccclass('Global_Script')
export class Global_Script extends Component {
    static Music = 0.2;
    static Sound = 0.4;
    static Vibrate = 0;
    static ThemeName = null;
    static startCarX = null;
    static Level_Scroll = true;
    static bgMusicStarted = false;
    static Current_Level = "Start";

    static carArray = [];
    static selectedCar = null;

    static level = 1;
    static starCount = 0;
    static frequency = 0.001;
    static rampSpeed = 0.001;
    /** Tightest bend the ground may have (px): only the small ripples on the hills are softened to keep to it.
     *  Smaller = sharper little ridges that catch the cars' low bodies and tip them. 0 = original terrain.
     *  150 measured best: cars stopped getting stuck on ridges, levels 8-10 still have 50°+ climbs. */
    static terrainMinRadius = 150;
    static endFlatStartX: number = 0;
    /** Distance (px) over which the hills ease down to flat ground when the level ends. Longer = gentler. */
    static endFadeRange: number = 2400;
    static isBraking: boolean = false;
    /** Driver input read by TerrainManager every frame: 1 = accelerate, -1 = reverse, 0 = none. */
    static driveInput: number = 0;
    /** Set by the jump button / up arrow; TerrainManager jumps when the wheels are on the ground. */
    static jumpRequested: boolean = false;
    /** Told about every press of a driving button (touch or key), while the tutorial is listening. */
    static onDriveButton: ((button: DriveButton) => void) | null = null;
    static isGrounded: boolean = false;
    static isGameFinished: boolean = false;
    /** Nature: chasms that rope bridges span, in the terrain's world x (see TerrainNoise). Set per level. */
    static bridgeZones: { start: number; end: number; height?: number }[] = [];
    /** Beach: water-filled trenches, each with a ramp before it (see TerrainNoise). World x of the ramp's lip (where
     *  the trench starts) and of the far ledge (where it ends: set by sizeTrench just before the ground there is
     *  made); the ledges' height is worked out with the ground. */
    static trenchZones: { start: number; end?: number; height?: number }[] = [];
    /** Jungle: the mud patches (world x); the ground sinks a little under each (see TerrainNoise.mudDip). */
    static mudZones: { start: number; end: number }[] = [];
    /** Sets a trench's end (its width) when the ground first needs it. */
    static sizeTrench: ((zone: { start: number; end?: number }) => void) | null = null;
    /** Set by the main screen's Play button: the car screen (and the theme screen right after it) open with the
     *  card row gliding in. Not when coming back to them from a level or a back button. */
    static playScrollEntry: boolean = false;

    public static instance: Global_Script;
    public static getInstance(): Global_Script {
        if (!Global_Script.instance) {
            Global_Script.instance = new Global_Script();
        }
        return Global_Script.instance;
    }
}