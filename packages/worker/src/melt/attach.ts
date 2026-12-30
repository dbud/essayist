import { acquireMeltContext } from "./context.ts";
import { findShapes, type ShapeNode } from "./discover.ts";
import { layoutFrame, type MeltFrame } from "./layout.ts";
import { createFrameLoop } from "./loop.ts";
import { measure, readShapeStyle, type ShapeStyle } from "./measure.ts";
import { createMotionReader, shapesAndAncestors, watchMotion } from "./motion.ts";
import { packFrame } from "./pack.ts";
import { createResolutionScale, isHighDpiTouchDevice } from "./resolutionScale.ts";

const LEFT_OUT = "data-melt-left-out";
// The step in device pixels that the edges of the frame snap to. While a shadow grows, the canvas
// then moves only in whole steps, so its pixels, the grain on them and the coarser field grid stay
// put on the page. It holds a whole number of field texels at a field scale of 1, 1/2 or 1/4.
const FRAME_GRID = 16;

/** Draws the melt of a group root on a canvas behind its content, and returns a function to stop.
    While the canvas draws, the root has the data-melt-drawn attribute, which turns off the
    backgrounds of the shapes in it. With debug, the canvas also outlines the measured box of each
    shape. */
export function attachMelt(
  root: HTMLElement,
  { debug = false }: { debug?: boolean } = {},
): () => void {
  const canvas = document.createElement("canvas");
  canvas.className = "melt-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const target = canvas.getContext("2d");
  if (target === null) return () => {};

  // Writes only on a change, as every attribute write wakes the loop through the observer below.
  const drawn = (on: boolean) => {
    canvas.hidden = !on;
    if (on === "meltDrawn" in root.dataset) return;
    if (on) root.dataset.meltDrawn = "";
    else delete root.dataset.meltDrawn;
  };
  const context = acquireMeltContext();
  if (context === null) return () => {};
  root.insertBefore(canvas, root.firstChild);

  let nodes: ShapeNode[] = [];
  const elements = () => nodes.map(({ element }) => element);
  // Shapes the canvas can't fit keep their own background. Writes only on a change, like drawn.
  const markLeftOut = (indexes: readonly number[]) => {
    const leftOut = new Set(indexes);
    nodes.forEach(({ element }, i) => {
      const out = leftOut.has(i);
      if (out !== element.hasAttribute(LEFT_OUT)) element.toggleAttribute(LEFT_OUT, out);
    });
  };
  // Styles are kept between the frames of a running animation. Anything that wakes the loop from
  // outside, such as a mutation, a hover or a resize, may restyle any shape, so it clears them. It
  // may also come with new animations.
  const styles = new Map<Element, ShapeStyle>();
  const animations = createMotionReader(root);
  const resolutionScale = createResolutionScale();
  const restyle = () => {
    styles.clear();
    animations.refresh();
    loop.wake();
  };
  const styleOf = (restyled: readonly Element[]) => (element: HTMLElement) => {
    const kept = styles.get(element);
    if (kept !== undefined && !restyled.some((animated) => animated.contains(element))) return kept;
    const style = readShapeStyle(element);
    styles.set(element, style);
    return style;
  };
  // The animations are read once at the start of each frame. Whether shapes still move then decides
  // whether to draw the next one; an animation that starts in between wakes the loop by its event.
  let withShapes = new Set<Element>();
  let moving = false;
  // The style kept from the last frame of an animation is not yet the value it ends at, and on the
  // next frame the animation is no longer running. So the shapes restyled on a frame are read again
  // on the frame after it.
  let restyledLastFrame: readonly Element[] = [];
  const loop = createFrameLoop(
    () => {
      if (!context.ready.peek()) {
        moving = false;
        return;
      }
      const frameMotion = animations.read(withShapes);
      moving = frameMotion.moving;
      const restyled = [...frameMotion.restyled, ...restyledLastFrame];
      restyledLastFrame = frameMotion.restyled;
      const measurement = measure(root, nodes, styleOf(restyled));
      const ratio = devicePixelRatio;
      const frame = layoutFrame(measurement, FRAME_GRID / ratio);
      markLeftOut(frame?.leftOut ?? []);
      if (frame === null) {
        canvas.hidden = true;
        return;
      }
      const scale = isHighDpiTouchDevice()
        ? resolutionScale(frame, ratio, moving, performance.now())
        : 1;
      const packed = packFrame(frame, ratio * scale, { debug });
      placeCanvas(canvas, frame, packed, ratio * scale);
      drawn(context.render(packed, target));
    },
    () => moving,
  );
  const motion = watchMotion(root, restyle);
  const discover = () => {
    nodes = findShapes(root);
    withShapes = shapesAndAncestors(root, elements());
    motion.track(elements());
  };
  discover();

  // An attribute can change how a shape looks. New elements or classes can add or remove shapes, so
  // they are found again. The canvas changes its own attributes on every draw.
  const mutations = new MutationObserver((records) => {
    const changes = records.filter((record) => record.target !== canvas);
    if (changes.length === 0) return;
    if (changes.some((record) => record.type === "childList" || record.attributeName === "class")) {
      discover();
    }
    restyle();
  });
  mutations.observe(root, { childList: true, attributes: true, subtree: true });
  const stopWatching = context.ready.subscribe((ready) => (ready ? restyle() : drawn(false)));
  // Draws before the next paint, so a group mounted in the browser never shows unmelted.
  loop.drawNow();

  return () => {
    stopWatching();
    mutations.disconnect();
    motion.dispose();
    loop.dispose();
    markLeftOut([]);
    drawn(false);
    canvas.remove();
    context.release();
  };
}

// The CSS size follows the rounded pixel size, so the canvas is never scaled.
function placeCanvas(
  canvas: HTMLCanvasElement,
  frame: MeltFrame,
  size: { width: number; height: number },
  pixelRatio: number,
) {
  if (canvas.width !== size.width) canvas.width = size.width;
  if (canvas.height !== size.height) canvas.height = size.height;
  canvas.style.left = `${frame.left}px`;
  canvas.style.top = `${frame.top}px`;
  canvas.style.width = `${size.width / pixelRatio}px`;
  canvas.style.height = `${size.height / pixelRatio}px`;
}
