import { _decorator, Component, MeshRenderer } from 'cc';
import { GroundStrip } from './Ground_Strip';

const { ccclass } = _decorator;

/** The soil of a piece of ground. */
@ccclass('TerrainChunk')
export class TerrainChunk extends Component {

    readonly bottomY = -512;

    private strip = new GroundStrip();

    /** Shapes it to the ground's heights (one every GroundStrip.STEP px). */
    generate(heights: ArrayLike<number>): void {
        this.strip.shape(this.getComponent(MeshRenderer)!, heights, () => this.bottomY, 0, 1);
    }

    onDestroy() {
        this.strip.destroy();
    }
}
