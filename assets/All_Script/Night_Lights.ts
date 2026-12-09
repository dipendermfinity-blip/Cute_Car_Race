import { Camera, Director, EffectAsset, Mat4, Material, Node, Sprite, UITransform, Vec3, Vec4, director, resources } from 'cc';
import { FxTextures } from './Fx_Textures';

/** What NightLights needs to know about the car each frame (TerrainManager gives it). */
export interface NightView {
    /** Which car it is (Global_Script.selectedCar, e.g. "Fox"). */
    car: string;
    /** The car's body and its two wheels, the wheels' radius (world px). */
    body: Node;
    wheels: Node[];
    wheelRadius: number;
    camera: Camera;
    /** The level is over (the dark lifts for the finish). */
    ended(): boolean;
}

/**
 * Where each car's headlamp is, on its body (the "Body" node's own space): the lamp drawn on its front, or for the
 * cars that have none, the front end of the bumper.
 */
const HEADLAMPS: { [car: string]: [number, number] } = {
    Duck: [120, -52],
    Elephant: [115, -81],
    Fox: [131, -52],
    Giraffe: [97, 3],
    Mouse: [117, -90],
    Sheep: [113, -63],
    Tiger: [111, -54],
    // No lamp: the bumper
    Crocodile: [93, -75],
    Deer: [120, -77],
    Monkey: [131, -84],
};

/**
 * Night: the screen is dark beyond the car's headlight beam, so the hills ahead show up only as the beam reaches
 * them. A dark cover over the world (under the buttons) with a shader (resources/Effects/Night_Light) that lets
 * light through in the beam, which shines from the car's headlamp (see HEADLAMPS).
 *
 * The lights are set just before the frame is drawn, after the physics has moved the car, so the beam is always
 * exactly where the car is drawn (set any earlier, it would trail the car by a step: a jerky beam at speed).
 */
export class NightLights {
    /** How dark the night is (alpha of the cover) and its colour. */
    private static readonly DARK = new Vec4(0.03, 0.04, 0.13, 0.65);
    /** The beam: how far it reaches (world px, fading out over the last two thirds), its width at the lamp, how fast
     *  it widens (per px), and how far it points down from the car's heading (degrees). */
    private static readonly BEAM_REACH = 950;
    private static readonly BEAM_WIDTH = 24;
    private static readonly BEAM_SPREAD = 0.4;
    private static readonly BEAM_DIP = 9;
    /** How quickly the beam follows the car's tilt (per second): fast, but it doesn't flicker with every bump. */
    private static readonly BEAM_FOLLOW = 18;

    private view: NightView;
    private cover: Node;
    private mat: Material = null;
    /** Where the headlamp is on the car's body (the body's own space), fixed to it like a real lamp. */
    private lampLocal = new Vec3();
    /** The beam's heading now (radians), easing after the car's. */
    private beamAngle: number = null;
    /** How much of the dark is down now (it comes down at the start, and lifts at the finish). */
    private fade = 0;

    /** The shader's settings (each its own, as the material keeps what it's given). */
    private beam = new Vec4();
    private beamShape = new Vec4();
    private dark = new Vec4();
    private tmpV = new Vec3();
    private tmpM = new Mat4();

    /**
     * @param parent  where the cover goes (the world's root, next to the car)
     * @param index   its place among parent's children (just over the car and the boxes, under the buttons)
     */
    constructor(parent: Node, index: number, view: NightView) {
        this.view = view;
        const cover = new Node("Night_Dark");
        cover.layer = parent.layer;
        cover.addComponent(UITransform).setContentSize(40000, 40000);
        parent.addChild(cover);
        cover.setSiblingIndex(index);
        cover.active = false;
        this.cover = cover;

        this.placeLamp();
        director.on(Director.EVENT_BEFORE_DRAW, this.apply, this);

        NightLights.loadEffect((effect) => {
            if (!effect || !cover.isValid) return;
            const mat = new Material();
            mat.initialize({ effectAsset: effect });
            const sprite = cover.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.spriteFrame = FxTextures.solid();
            sprite.customMaterial = mat;
            this.mat = sprite.getMaterialInstance(0);
            cover.active = true;
        });
    }

    /** The shader, loaded once and kept for the next night level. */
    private static effect: EffectAsset = null;
    private static loadEffect(done: (effect: EffectAsset | null) => void) {
        if (NightLights.effect?.isValid) { done(NightLights.effect); return; }
        resources.load("Effects/Night_Light", EffectAsset, (err, effect) => {
            if (err) { console.warn("Night light effect:", err); done(null); return; }
            effect.addRef();
            NightLights.effect = effect;
            done(effect);
        });
    }

    /** The lamp's place on the body (see HEADLAMPS); for a car not listed there, in front of the front wheel and up
     *  from it (the car standing as built). */
    private placeLamp() {
        const v = this.view, body = v.body;
        const known = HEADLAMPS[v.car];
        if (known) { this.lampLocal.set(known[0], known[1], 0); return; }
        const ang = NightLights.heading(body, this.tmpM), fx = Math.cos(ang), fy = Math.sin(ang);
        let front = v.wheels[0].worldPosition;
        for (const w of v.wheels) {
            const p = w.worldPosition;
            if ((p.x - front.x) * fx + (p.y - front.y) * fy > 0) front = p;
        }
        const r = v.wheelRadius;
        this.tmpV.set(front.x + fx * r * 0.8 - fy * r * 0.8, front.y + fy * r * 0.8 + fx * r * 0.8, 0);
        body.inverseTransformPoint(this.lampLocal, this.tmpV);
    }

    /** Which way the body faces (radians), from its world transform. (Not from node.angle: the physics sets the
     *  body's rotation, and read back from that, angle goes wrong once the car tips past 90°, which turned the beam
     *  back half way through a flip.) */
    private static heading(body: Node, m: Mat4): number {
        body.getWorldMatrix(m);
        return Math.atan2(m.m01, m.m00);
    }

    /** Every frame (world time): the dark comes down at the start (once the shader is in) and lifts at the finish. */
    update(dt: number) {
        const target = this.view.ended() || !this.mat ? 0 : 1;
        this.fade += Math.sign(target - this.fade) * Math.min(Math.abs(target - this.fade), dt / (target ? 0.8 : 1.2));
    }

    /** Just before drawing: puts the cover over the view and the lights where the car is now. */
    private apply() {
        const v = this.view, body = v.body;
        if (!body.isValid || !this.cover.isValid) return;
        const cp = v.camera.node.worldPosition;
        // (At the world's depth: the camera itself stands well in front of it)
        this.cover.setWorldPosition(cp.x, cp.y, 0);

        // The lamp, fixed to the body
        const heading = NightLights.heading(body, this.tmpM);
        Vec3.transformMat4(this.tmpV, this.lampLocal, this.tmpM);
        const lx = this.tmpV.x, ly = this.tmpV.y;

        // The beam's heading eases after the car's (the short way round)
        const want = heading - NightLights.BEAM_DIP * Math.PI / 180;
        if (this.beamAngle === null) this.beamAngle = want;
        else {
            let d = want - this.beamAngle;
            d = Math.atan2(Math.sin(d), Math.cos(d));
            this.beamAngle += d * Math.min(1, NightLights.BEAM_FOLLOW * director.getDeltaTime());
        }

        if (!this.mat) return;
        const m = this.mat;
        m.setProperty("beam", this.beam.set(lx, ly, Math.cos(this.beamAngle), Math.sin(this.beamAngle)));
        m.setProperty("beamShape", this.beamShape.set(NightLights.BEAM_REACH, NightLights.BEAM_WIDTH, NightLights.BEAM_SPREAD, 1));
        const d = NightLights.DARK;
        m.setProperty("dark", this.dark.set(d.x, d.y, d.z, d.w * this.fade));
    }

    destroy() {
        director.off(Director.EVENT_BEFORE_DRAW, this.apply, this);
        if (this.cover.isValid) this.cover.destroy();
    }
}
