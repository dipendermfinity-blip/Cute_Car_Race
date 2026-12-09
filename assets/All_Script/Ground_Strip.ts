import { Mesh, MeshRenderer, utils } from 'cc';

/**
 * A strip of ground: a top edge following the hills and a bottom edge, as a mesh that is reshaped in place when its
 * piece of ground is used again further on. (Making a new mesh for every piece cost a visible hitch on phones.)
 */
export class GroundStrip {
    /** Every strip is WIDTH px long, with a point every STEP px. */
    static readonly STEP = 8;
    static readonly WIDTH = 512;
    static readonly POINTS = GroundStrip.WIDTH / GroundStrip.STEP + 1;

    private static indices: Uint16Array = null;

    private readonly positions = new Float32Array(GroundStrip.POINTS * 6);
    private readonly uvs = new Float32Array(GroundStrip.POINTS * 4);
    private mesh: Mesh = null;

    /** The triangles between the two edges: the same for every strip. */
    private static get triangles(): Uint16Array {
        if (!GroundStrip.indices) {
            const a = new Uint16Array((GroundStrip.POINTS - 1) * 6);
            let k = 0;
            for (let v = 2; v < GroundStrip.POINTS * 2; v += 2) {
                a[k++] = v - 2; a[k++] = v - 1; a[k++] = v;
                a[k++] = v; a[k++] = v - 1; a[k++] = v + 1;
            }
            GroundStrip.indices = a;
        }
        return GroundStrip.indices;
    }

    /**
     * Shapes the strip and shows it.
     * @param tops     the top edge's height at each point
     * @param bottomOf the bottom edge's height under a top height
     * @param u        the picture's x at the strip's start, and across the whole strip
     */
    shape(renderer: MeshRenderer, tops: ArrayLike<number>, bottomOf: (top: number) => number, u0: number, uSpan: number) {
        const p = this.positions, t = this.uvs;
        let min = Infinity, max = -Infinity;
        for (let i = 0; i < GroundStrip.POINTS; i++) {
            const x = i * GroundStrip.STEP, top = tops[i], bottom = bottomOf(top), u = u0 + uSpan * x / GroundStrip.WIDTH;
            p[i * 6] = x; p[i * 6 + 1] = top;
            p[i * 6 + 3] = x; p[i * 6 + 4] = bottom;
            t[i * 4] = u; t[i * 4 + 1] = 1;
            t[i * 4 + 2] = u; t[i * 4 + 3] = 0;
            min = Math.min(min, bottom, top);
            max = Math.max(max, bottom, top);
        }
        const geometry = {
            positions: p, uvs: t, indices16: GroundStrip.triangles,
            minPos: { x: 0, y: min, z: 0 }, maxPos: { x: GroundStrip.WIDTH, y: max, z: 0 },
        };
        if (!this.mesh) {
            this.mesh = utils.MeshUtils.createDynamicMesh(0, geometry, undefined, {
                maxSubMeshes: 1, maxSubMeshVertices: GroundStrip.POINTS * 2, maxSubMeshIndices: GroundStrip.triangles.length,
            });
            renderer.mesh = this.mesh;
        } else {
            this.mesh.updateSubMesh(0, geometry);
        }
        // (Its new size: otherwise it could be left out as off-screen)
        renderer.onGeometryChanged();
    }

    destroy() {
        this.mesh?.destroy();
        this.mesh = null;
    }
}
