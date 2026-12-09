import { Graphics, sys } from 'cc';
import { EDITOR } from 'cc/env';

/**
 * Makes drawings that are redrawn every frame (the tyres' dirt, the bridges' ropes, the water, the hit effects)
 * keep their memory.
 *
 * The engine (3.8) throws a Graphics' buffers away each time it is cleared and makes new ones: about 80 KB a redraw,
 * so some MB a frame with a few of them on screen. The phone then has to stop and clean up over and over, 20 to
 * 40 ms each time: the car jerked while driving. Here clear() empties the buffers and they are filled again; they are
 * only let go when the drawing itself is destroyed.
 *
 * It takes effect by being loaded (once, for every Graphics in the game). If an engine update changes the parts it
 * relies on, it leaves the engine's own clear() as it is.
 */
function keepGraphicsMemory() {
    const proto = Graphics.prototype as any;
    if (proto.keepsMemory) return;
    proto.keepsMemory = true;

    const clear = proto.clear;
    let keep = false, patched = false;

    const patchImpl = (impl: any) => {
        patched = true;
        const implProto = Object.getPrototypeOf(impl);
        const letGo = implProto.clear;
        if (typeof letGo !== 'function' || !Array.isArray(impl._renderDataList) || !Array.isArray(impl._points)) return;
        implProto.clear = function (this: any) {
            // (Being destroyed: the engine's own way)
            if (!keep) { letGo.call(this); return; }
            this.pathLength = 0;
            this.pathOffset = 0;
            this.pointsOffset = 0;
            this.dataOffset = 0;
            this.updatePathOffset = false;
            this._curPath = null;
            for (const data of this._renderDataList) {
                // Empty, its arrays kept
                data._vc = 0;
                data._ic = 0;
                data._byteLength = 0;
                data.vertexStart = 0;
                data.vertexRange = 0;
                data.indexStart = 0;
                data.indexRange = 0;
                data.lastFilledVertex = 0;
                data.lastFilledIndex = 0;
                if (sys.isNative) data.material = this._comp.getMaterialInstance(0);
            }
        };
    };

    proto.clear = function (this: any) {
        if (!patched && this.impl) patchImpl(this.impl);
        keep = true;
        try {
            clear.call(this);
        } finally {
            keep = false;
        }
    };
}

if (!EDITOR) keepGraphicsMemory();

/**
 * Closes the shape just drawn and says it has no dents, so filling it is simple. Otherwise the engine works out how to
 * cut it into triangles the long way, making a pile of little objects for each shape (hundreds a frame for the dirt).
 */
export function closeSimple(g: Graphics) {
    g.close();
    const path = (g as any).impl?._curPath;
    if (path) path.complex = false;
}
