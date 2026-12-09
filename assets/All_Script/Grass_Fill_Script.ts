import { _decorator, Component, Vec2, MeshRenderer, PolygonCollider2D } from 'cc';
import { nearChasm } from './TerrainNoise';
import { GroundStrip } from './Ground_Strip';

const { ccclass } = _decorator;

/** The fill under the grass of a piece of ground, and the solid ground the car drives on. */
@ccclass('Grass_Fill_Script')
export class Grass_Fill_Script extends Component {

    readonly bottomY = -512;

    private strip = new GroundStrip();

    /** Shapes it to the ground's heights (one every GroundStrip.STEP px), starting at world x `offsetX`. */
    generate(offsetX: number, heights: ArrayLike<number>): void {
        this.strip.shape(this.getComponent(MeshRenderer)!, heights, () => this.bottomY, 0, 1);

        // A point every 4 steps is enough for the rolling hills; at a chasm (rope bridge) every point, so the steep
        // walls are solid where they're drawn (a coarse line across them would catch the bridge)
        const points: Vec2[] = [];
        for (let i = 0; i < GroundStrip.POINTS; i++) {
            const x = i * GroundStrip.STEP;
            if (i % 4 === 0 || nearChasm(offsetX + x, 60)) points.push(new Vec2(x, heights[i]));
        }
        points.push(new Vec2(GroundStrip.WIDTH, this.bottomY), new Vec2(0, this.bottomY));

        const collider = this.getComponent(PolygonCollider2D)!;
        collider.points = points;
        this.scheduleOnce(() => {
            if (collider && collider.isValid) collider.apply();
        }, 0.016);
    }

    onDestroy() {
        this.strip.destroy();
    }
}
