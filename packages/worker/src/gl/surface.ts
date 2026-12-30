/** The size in pixels that the shared canvas and the textures behind it start with. Resizing them
    stalls an animation, so buttons fit, and so does the largest menu on a phone at the resolution
    it moves at. A menu that stops may still outgrow them. */
export const START_SIZE = { width: 1024, height: 1280 };

const GROWTH_STEP = 512;

/** The side of a surface that has to hold `needed` pixels. It only grows, in large steps, as a menu
    that opens needs a little more on every frame. `scale` is that of the surface to the canvas. */
export function grownSide(side: number, needed: number, scale = 1): number {
  const step = GROWTH_STEP * scale;
  return needed <= side ? side : Math.ceil(needed / step) * step;
}
