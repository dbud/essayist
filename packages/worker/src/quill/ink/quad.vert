// A quad over the whole target. v_place goes from 0 to 1, with y up as in texture coordinates.

out vec2 v_place;

void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  v_place = corner;
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
