// Draws a shape that is alone in its group and casts no shadow, straight onto the canvas. Nothing
// melts into it, so its field is known at every pixel, and it looks as resolve.frag would draw it.
// Colours are premultiplied.

flat in int v_shape;

out vec4 outColor;

// The steepest slope of a field on a straight edge, times sigma: the peak of a Gaussian.
const float PEAK_SLOPE = 1.0 / SQRT_2PI;

void main() {
  vec4 box = shapeValue(v_shape, ROW_BOX);
  vec4 shape = shapeValue(v_shape, ROW_SHAPE);
  float radius = min(shape.x, min(box.z, box.w));
  float strokeWidth = shape.y;
  float glowStrength = shape.z;
  float sigma = shapeValue(v_shape, ROW_SHADOW_AMBIENT).z;
  vec2 local = framePoint() - box.xy;

  vec4 fill = shapeValue(v_shape, ROW_COLOR);
  vec4 stroke = shapeValue(v_shape, ROW_STROKE);
  float steepness = fill.a * PEAK_SLOPE / sigma;

  // Most pixels are clearly outside or inside, which bounds of the field tell without its integral.
  // Outside the box it is at most that of a straight edge, and inside at least that of the circle
  // around the pixel that fits in the box.
  float toEdge = roundBox(local, box.zw, radius) / sigma;
  float most = fill.a * 0.5 * (1.0 - erf(toEdge * INV_SQRT2));
  if (glowStrength <= 0.0 && toEdge > 0.0 && most < EDGE_FIELD - steepness) discard;
  float least = fill.a * (1.0 - exp(-0.5 * toEdge * toEdge));
  if (stroke.a <= 0.0 && toEdge < 0.0 && least > EDGE_FIELD + steepness) {
    outColor = vec4(fill.rgb, 1.0);
    return;
  }

  float field = fill.a * boxField(local, box.zw, radius, sigma);

  // The distance to the outline in pixels, from the field and its slope. The real slope is only
  // worked out near the outline and in the stroke. Further away the colour no longer depends on the
  // exact distance, so the steepest slope will do.
  float fromOutline = field - EDGE_FIELD;
  if (abs(fromOutline) < steepness * (stroke.a > 0.0 ? strokeWidth + 1.0 : 1.0)) {
    vec2 dx = vec2(1.0, 0.0);
    vec2 dy = vec2(0.0, 1.0);
    vec2 slope = 0.5 * fill.a * vec2(
          boxField(local + dx, box.zw, radius, sigma) - boxField(local - dx, box.zw, radius, sigma),
          boxField(local + dy, box.zw, radius, sigma) - boxField(local - dy, box.zw, radius, sigma)
        );
    steepness = max(length(slope), 1e-6);
  }
  float inside = fromOutline / steepness;
  vec4 color = vec4(fill.rgb, 1.0) * clamp(inside + HALF_PIXEL, 0.0, 1.0);
  vec4 premultiplied = vec4(stroke.rgb * stroke.a, stroke.a);
  color = withEdge(color, field, inside, premultiplied, strokeWidth, fill.rgb, glowStrength);
  outColor = glowStrength > 0.0 ? dithered(color, uvec2(gl_FragCoord.xy)) : color;
}
