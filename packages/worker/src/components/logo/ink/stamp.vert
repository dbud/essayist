// Draws a nib as a quad around its ellipse, padded by a pixel for antialiasing. Positions are in
// font units and converted to target pixels with u_origin and u_scale, with y down from the top.

layout(location = 0) in vec2 a_centre;
layout(location = 1) in vec2 a_axes;
layout(location = 2) in float a_angle;
layout(location = 3) in float a_soak;

uniform vec2 u_origin;
uniform float u_scale;
uniform vec2 u_size;

out vec2 v_local;
out vec2 v_axes;
out float v_soak;

void main() {
  // Vertices 0 to 3 of a triangle strip are the corners (-1, -1), (1, -1), (-1, 1) and (1, 1).
  vec2 corner = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
  v_axes = a_axes;
  v_local = corner * (a_axes + 1.0 / u_scale);
  v_soak = a_soak;
  float c = cos(a_angle);
  float s = sin(a_angle);
  vec2 font = a_centre + vec2(c * v_local.x - s * v_local.y, s * v_local.x + c * v_local.y);
  vec2 p = (font - u_origin) * u_scale;
  gl_Position = vec4(p.x / u_size.x * 2.0 - 1.0, 1.0 - p.y / u_size.y * 2.0, 0.0, 1.0);
}
