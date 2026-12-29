// What a shape adds to the field of its group and to the fields of its shadows, blended by adding.
// Each target holds a sum over the shapes of the group. WebGL guarantees only four targets in a
// pass. Colours are premultiplied.

flat in int v_shape;

// The field weighted by colour; its alpha is the field itself, each shape counted by its opacity.
layout(location = 0) out vec4 outField;
// The key shadow colours, each as dark as the key shadow of its shape, weighted by its field.
layout(location = 1) out vec4 outShadowColor;
// The blur of the key shadow, weighted by its field; the ambient shadow field; the blur of the
// ambient shadow, weighted by its field; and the key shadow field.
layout(location = 2) out vec4 outShadowBlur;
// The ambient shadow colours, each as dark as the ambient shadow of its shape, weighted by its
// field.
layout(location = 3) out vec4 outAmbientColor;

void main() {
  int i = v_shape;
  vec4 box = shapeValue(i, ROW_BOX);
  vec4 fill = shapeValue(i, ROW_COLOR);
  vec2 local = framePoint() - box.xy;
  vec2 half_size = box.zw;
  float radius = min(shapeValue(i, ROW_SHAPE).x, min(half_size.x, half_size.y));
  outField = vec4(fill.rgb * fill.a, fill.a) * boxField(local, half_size, radius, u_sigma);

  // Each shadow blurs its shifted shape with sigma and its own blur, so it follows the melted
  // outline, and the resolve pass reads the distance to that outline from it.
  vec4 shadowColor = shapeValue(i, ROW_SHADOW);
  vec4 shadowShape = shapeValue(i, ROW_SHADOW_SHAPE);
  vec4 ambient = shapeValue(i, ROW_SHADOW_AMBIENT);
  float blur = max(shadowShape.z, HALF_PIXEL);
  float ambientBlur = max(ambient.x, HALF_PIXEL);
  float shadowWeight = 0.0;
  float ambientWeight = 0.0;
  if (shadowColor.a > 0.0) {
    float width = sqrt(u_sigma * u_sigma + blur * blur);
    float ambientWidth = sqrt(u_sigma * u_sigma + ambientBlur * ambientBlur);
    shadowWeight = fill.a * boxField(local - shadowShape.xy, half_size, radius, width);
    ambientWeight = fill.a * boxField(local, half_size, radius, ambientWidth);
  }
  vec4 shadowPremultiplied = vec4(shadowColor.rgb * shadowColor.a, shadowColor.a);
  outShadowColor = shadowPremultiplied * shadowShape.w * shadowWeight;
  outShadowBlur =
    vec4(blur * shadowWeight, ambientWeight, ambientBlur * ambientWeight, shadowWeight);
  outAmbientColor = shadowPremultiplied * ambient.y * ambientWeight;
}
