import { worldHeight } from './TerrainNoise';

export interface SpawnPoint {
    x: number;
    y: number;
    type: 'hurdle' | 'coin';
}

export function generateObjects(
    chunkOffsetX: number,
    chunkWidth: number,
    level: number
): SpawnPoint[] {
    const results: SpawnPoint[] = [];

    const t = (level - 1) / 9;
    const HURDLE_INTERVAL = 600 - t * 300;

    let x = chunkOffsetX;
    const end = chunkOffsetX + chunkWidth;

    x = chunkOffsetX + 200;
    while (x < end) {
        const slope = worldHeight(x + 5) - worldHeight(x - 5);

        if (Math.abs(slope) < 1.5) {
            results.push({
                x,
                y: worldHeight(x),
                type: 'hurdle',
            });
        }

        x += HURDLE_INTERVAL + (Math.random() * 150 - 75);
    }

    x = chunkOffsetX + 100;

    if (x < end) {
        results.push({
            x,
            y: worldHeight(x),
            type: 'coin',
        });
    }

    return results;
}