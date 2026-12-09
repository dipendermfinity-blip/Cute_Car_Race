import { _decorator, Component, MeshRenderer } from 'cc';
import { GroundStrip } from './Ground_Strip';

const { ccclass } = _decorator;

/** The grass edge along the top of a piece of ground. */
@ccclass('Grass_Script')
export class Grass_Script extends Component {

    readonly capHeight = 30;
    private readonly textureWidth = 512;

    private strip = new GroundStrip();

    /** Shapes it to the ground's heights (one every GroundStrip.STEP px), starting at world x `offsetX`. */
    generate(offsetX: number, heights: ArrayLike<number>): void {
        this.strip.shape(this.getComponent(MeshRenderer)!, heights, top => top - this.capHeight,
            offsetX / this.textureWidth, GroundStrip.WIDTH / this.textureWidth);
    }

    onDestroy() {
        this.strip.destroy();
    }
}
