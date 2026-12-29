// The stroke and the glow of a shape, weighted by its field and blended by adding, so the resolve
// pass can divide the field out. Drawn only for groups with a stroke or a glow. Colours are
// premultiplied.

flat in int v_shape;

layout(location = 0) out vec4 outStroke;
// The stroke width and the glow, with the last two unused.
layout(location = 1) out vec4 outEdge;

void main() {
  int i = v_shape;
  vec4 box = shapeValue(i, ROW_BOX);
  vec4 sizes = shapeValue(i, ROW_SHAPE);
  vec4 stroke = shapeValue(i, ROW_STROKE);
  float radius = min(sizes.x, min(box.z, box.w));
  float weight =
    shapeValue(i, ROW_COLOR).a * boxField(framePoint() - box.xy, box.zw, radius, u_sigma);
  outStroke = vec4(stroke.rgb * stroke.a, stroke.a) * weight;
  outEdge = vec4(sizes.yz * weight, 0.0, 0.0);
}
