// Writes the soak of a nib to red and its pixel coverage to alpha. Blended with MAX, so overlapping
// nibs keep the highest soak and coverage.

uniform float u_scale;

in vec2 v_local;
in vec2 v_axes;
in float v_soak;

out vec4 result;

void main() {
  float l = length(v_local / v_axes);
  // Approximate distance to the edge of the ellipse in pixels, accurate enough for a pixel of
  // antialiasing.
  float d = (l - 1.0) * min(v_axes.x, v_axes.y) * u_scale;
  float cover = clamp(0.5 - d, 0.0, 1.0);
  if (cover <= 0.0) discard;
  result = vec4(v_soak, 0.0, 0.0, cover);
}
