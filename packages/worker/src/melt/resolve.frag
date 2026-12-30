// Composes a group from its field, edge and fill passes and draws it over the groups before it. The
// outline is where the field passes its threshold. Inside it are the colours of the shapes, with
// their average between them, and the stroke; the glow and the shadows go under it. Colours are
// premultiplied.

// The field pass, as field.frag.
uniform highp sampler2D u_field;
uniform highp sampler2D u_shadowColor;
uniform highp sampler2D u_shadowBlur;
uniform highp sampler2D u_ambientColor;
// The edge pass, as edge.frag. Its targets hold this group only when u_hasEdge is set.
uniform highp sampler2D u_stroke;
uniform highp sampler2D u_edge;
uniform bool u_hasEdge;
// The fill pass, at the resolution of the canvas.
uniform highp sampler2D u_fill;
// The allocated size of the field targets, and how many of their pixels a device pixel spans in x
// and y.
uniform vec2 u_fieldSize;
uniform vec2 u_fieldScale;
// How strong the grain in the shadows is, as a share of how dark they are.
uniform float u_grain;

// The field on a straight edge of a shape, which is well inside the outline.
const float INNER_FIELD = 0.5;
const float PI = 3.14159265;
const float SQRT2 = 1.41421356;
// The constant of Winitzki's approximation of the inverse error function.
const float ERFINV_A = 0.147;

out vec4 outColor;

// The inverse of the cumulative normal distribution, from Winitzki's approximation of the inverse
// error function. The field of a blurred straight edge is that distribution, so this turns a field
// back into a distance, in units of its blur.
float probit(float field) {
  float x = 2.0 * clamp(field, 1e-4, 1.0 - 1e-4) - 1.0;
  float l = log(1.0 - x * x);
  float a = 2.0 / (PI * ERFINV_A) + 0.5 * l;
  return SQRT2 * sign(x) * sqrt(sqrt(a * a - l / ERFINV_A) - a);
}

// The sRGB value of an amount of light from 0 to 1.
float srgb(float light) {
  return light <= 0.0031308 ? 12.92 * light : 1.055 * pow(light, 1.0 / 2.4) - 0.055;
}

// How much of a light an edge hides, from t = -1, where all of it shows, to t = 1, where it is
// gone. A light with a hard rim would start and stop the fade abruptly, which shows as a crease
// where the penumbra meets the full shadow; real lights soften at their rim, so the fade eases in
// and out.
float penumbra(float t) {
  float u = clamp(0.5 * (t + 1.0), 0.0, 1.0);
  return u * u * u * (u * (u * 6.0 - 15.0) + 10.0);
}

// Reads a target of the field or edge pass. They have no mipmaps, and an explicit level allows
// reads inside branches.
vec4 read(highp sampler2D target, vec2 at) {
  return textureLod(target, at, 0.0);
}

// The colour of both shadows at a point of the field targets, from the blurs there, as field.frag.
vec4 shadows(vec2 at, vec4 blurs, uvec2 pixel) {
  float shadowSigmas = blurs.x;
  float ambientField = blurs.y;
  float ambientSigmas = blurs.z;
  float shadowField = blurs.w;

  // Each field is the shifted shape blurred by sigma and the blur of its shadow, so along a
  // straight edge its probit gives how far inside the shifted outline a pixel is, wherever it is,
  // unlike the slope of the field.
  float outlineDepth = u_sigma * probit(EDGE_FIELD);

  // The key shadow fades across a penumbra as wide as twice its blur, as an edge hides more and
  // more of the light: dark inside it and clear past it, with no haze beyond.
  float keyBlur = shadowField > 0.0 ? shadowSigmas / shadowField : HALF_PIXEL;
  float keyInside =
    sqrt(u_sigma * u_sigma + keyBlur * keyBlur) * probit(shadowField) - outlineDepth;
  float keyCover = penumbra(keyInside / keyBlur);
  vec4 shadow = shadowField > 0.0 ? read(u_shadowColor, at) / shadowField * keyCover : vec4(0.0);

  // The ambient shadow is a crease along the outline: darkest at it and gone as far out as its
  // blur, falling off steeply.
  float ambientBlur = ambientField > 0.0 ? ambientSigmas / ambientField : HALF_PIXEL;
  float ambientInside =
    sqrt(u_sigma * u_sigma + ambientBlur * ambientBlur) * probit(ambientField) - outlineDepth;
  float ambientFade = 1.0 - clamp(-ambientInside / ambientBlur, 0.0, 1.0);
  float ambientCover = ambientFade * ambientFade;
  vec4 ambient =
    ambientField > 0.0 ? read(u_ambientColor, at) / ambientField * ambientCover : vec4(0.0);

  // The two shadows take light away from the page together, each from what the other lets through.
  // A shadow takes away a share of the light, but the page and the canvas blend stored sRGB values,
  // which hold brightness on a curve. So the shadow becomes the sRGB value of the light left on a
  // white page, and the colour of the tint the sRGB value of the light it adds back.
  vec4 occlusion = shadow + ambient * (1.0 - shadow.a);
  // Grain makes each pixel of the shadow take a little more or less light, in proportion to the
  // shadow, so it fades out with it and leaves the shapes and the bare page smooth.
  float grain = (random(pixel, 2u) + random(pixel, 3u) - 1.0) * u_grain;
  occlusion *= clamp(1.0 + grain, 0.0, 1.0 / max(occlusion.a, 1e-6));
  float lightLeft = 1.0 - occlusion.a;
  float darkened = srgb(lightLeft);
  vec3 tinted = vec3(
      srgb(lightLeft + occlusion.r),
      srgb(lightLeft + occlusion.g),
      srgb(lightLeft + occlusion.b)
    ) - darkened;
  return vec4(tinted, 1.0 - darkened);
}

void main() {
  // The field targets and the canvas both count from the bottom left, so a pixel of the canvas maps
  // to the field by its scale. A device pixel apart in x and y, for the slopes.
  vec2 at = gl_FragCoord.xy * u_fieldScale / u_fieldSize;
  vec2 dx = vec2(u_fieldScale.x / u_fieldSize.x, 0.0);
  vec2 dy = vec2(0.0, u_fieldScale.y / u_fieldSize.y);

  vec4 field = read(u_field, at);
  vec4 shapes = texelFetch(u_fill, ivec2(gl_FragCoord.xy), 0);
  // Most pixels are inside an opaque shape, which hides everything below, or have nothing on them.
  if (!u_hasEdge && shapes.a >= 1.0 && field.a > INNER_FIELD) {
    outColor = shapes;
    return;
  }
  vec4 shadowBlurs = read(u_shadowBlur, at);
  bool hasShadow = shadowBlurs.y > 0.0 || shadowBlurs.w > 0.0;
  if (field.a <= 0.0 && !hasShadow) discard;

  // The distance to the outline in device pixels, from the field and its slope.
  vec2 slope = 0.5 * vec2(
        read(u_field, at + dx).a - read(u_field, at - dx).a,
        read(u_field, at + dy).a - read(u_field, at - dy).a
      );
  float steepness = max(length(slope), 1e-6);
  float inside = (field.a - EDGE_FIELD) / steepness;

  float outline = clamp(inside + HALF_PIXEL, 0.0, 1.0);
  vec3 average = field.a > 0.0 ? field.rgb / field.a : vec3(0.0);
  vec4 around = vec4(average * outline, outline);
  // Each shape keeps its own colour, the space around the shapes takes their average colour, and
  // both are cut to the outline.
  vec4 groupColor = shapes * outline + around * (1.0 - shapes.a);

  if (u_hasEdge && field.a > 0.0) {
    vec4 stroke = read(u_stroke, at) / field.a;
    vec4 edge = read(u_edge, at) / field.a;
    groupColor = withEdge(groupColor, field.a, inside, stroke, edge.x, average, edge.y);
  }

  // The shadows sit under the group and its glow.
  uvec2 pixel = uvec2(gl_FragCoord.xy);
  if (hasShadow && groupColor.a < 1.0) {
    groupColor += shadows(at, shadowBlurs, pixel) * (1.0 - groupColor.a);
  }

  outColor = dithered(groupColor, pixel);
}
