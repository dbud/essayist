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

// At the outline, the field times the gain plus the bias is a half. A lower field at the outline
// makes the shapes grow and merge from further apart.
const float GAIN = 18.0;
const float BIAS = -6.0;
const float EDGE_FIELD = (0.5 - BIAS) / GAIN;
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

// A number from 0 to 1 that looks random, the same for a pixel and a seed on every frame and GPU.
float random(uvec2 pixel, uint seed) {
  uint h = pixel.x * 1664525u + pixel.y * 1013904223u + seed * 2654435769u;
  h ^= h >> 16;
  h *= 2246822519u;
  h ^= h >> 13;
  h *= 3266489917u;
  h ^= h >> 16;
  return float(h) / 4294967295.0;
}

// How much of a light an edge hides, from t = -1, where all of it shows, to t = 1, where it is
// gone. A light with a hard rim would start and stop the fade abruptly, which shows as a crease
// where the penumbra meets the full shadow; real lights soften at their rim, so the fade eases in
// and out.
float penumbra(float t) {
  float u = clamp(0.5 * (t + 1.0), 0.0, 1.0);
  return u * u * u * (u * (u * 6.0 - 15.0) + 10.0);
}

void main() {
  // The field targets and the canvas both count from the bottom left, so a pixel of the canvas maps
  // to the field by its scale. A device pixel apart in x and y, for the slopes.
  vec2 at = gl_FragCoord.xy * u_fieldScale / u_fieldSize;
  vec2 dx = vec2(u_fieldScale.x / u_fieldSize.x, 0.0);
  vec2 dy = vec2(0.0, u_fieldScale.y / u_fieldSize.y);

  vec4 field = texture(u_field, at);
  vec4 shadowColors = texture(u_shadowColor, at);
  vec4 shadowBlurs = texture(u_shadowBlur, at);
  float shadowSigmas = shadowBlurs.x;
  float ambientField = shadowBlurs.y;
  float ambientSigmas = shadowBlurs.z;
  float shadowField = shadowBlurs.w;
  vec4 ambientColors = texture(u_ambientColor, at);
  vec4 shapes = texelFetch(u_fill, ivec2(gl_FragCoord.xy), 0);

  // The distance to the outline in device pixels, from the field and its slope.
  vec2 slope = 0.5 * vec2(
        texture(u_field, at + dx).a - texture(u_field, at - dx).a,
        texture(u_field, at + dy).a - texture(u_field, at - dy).a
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
    vec4 stroke = texture(u_stroke, at) / field.a;
    vec4 edge = texture(u_edge, at) / field.a;
    float strokeWidth = edge.x;
    float glowStrength = edge.y;

    // The stroke covers the band from the edge to the stroke width inside it.
    float band = outline - clamp(inside - strokeWidth + HALF_PIXEL, 0.0, 1.0);
    groupColor = stroke * band + groupColor * (1.0 - stroke.a * band);

    // The glow sits under the group, and fades with the field from the edge outwards.
    float glow = glowStrength * clamp(field.a / EDGE_FIELD, 0.0, 1.0);
    groupColor += vec4(average * glow, glow) * (1.0 - groupColor.a);
  }

  // The shadows sit under the group and its glow. Each field is the shifted shape blurred by sigma
  // and the blur of its shadow, so along a straight edge its probit gives how far inside the
  // shifted outline a pixel is, wherever it is, unlike the slope of the field.
  float outlineDepth = u_sigma * probit(EDGE_FIELD);

  // The key shadow fades across a penumbra as wide as twice its blur, as an edge hides more and
  // more of the light: dark inside it and clear past it, with no haze beyond.
  float keyBlur = shadowField > 0.0 ? shadowSigmas / shadowField : HALF_PIXEL;
  float keyInside =
    sqrt(u_sigma * u_sigma + keyBlur * keyBlur) * probit(shadowField) - outlineDepth;
  float keyCover = penumbra(keyInside / keyBlur);
  vec4 shadow = shadowField > 0.0 ? shadowColors / shadowField * keyCover : vec4(0.0);

  // The ambient shadow is a crease along the outline: darkest at it and gone as far out as its
  // blur, falling off steeply.
  float ambientBlur = ambientField > 0.0 ? ambientSigmas / ambientField : HALF_PIXEL;
  float ambientInside =
    sqrt(u_sigma * u_sigma + ambientBlur * ambientBlur) * probit(ambientField) - outlineDepth;
  float ambientFade = 1.0 - clamp(-ambientInside / ambientBlur, 0.0, 1.0);
  float ambientCover = ambientFade * ambientFade;
  vec4 ambient = ambientField > 0.0 ? ambientColors / ambientField * ambientCover : vec4(0.0);

  // The two shadows take light away from the page together, each from what the other lets through.
  // A shadow takes away a share of the light, but the page and the canvas blend stored sRGB values,
  // which hold brightness on a curve. So the shadow becomes the sRGB value of the light left on a
  // white page, and the colour of the tint the sRGB value of the light it adds back.
  vec4 occlusion = shadow + ambient * (1.0 - shadow.a);
  // Grain makes each pixel of the shadow take a little more or less light, in proportion to the
  // shadow, so it fades out with it and leaves the shapes and the bare page smooth.
  uvec2 pixel = uvec2(gl_FragCoord.xy);
  float grain = (random(pixel, 2u) + random(pixel, 3u) - 1.0) * u_grain;
  occlusion *= clamp(1.0 + grain, 0.0, 1.0 / max(occlusion.a, 1e-6));
  float lightLeft = 1.0 - occlusion.a;
  float darkened = srgb(lightLeft);
  vec3 tinted = vec3(
      srgb(lightLeft + occlusion.r),
      srgb(lightLeft + occlusion.g),
      srgb(lightLeft + occlusion.b)
    ) - darkened;
  groupColor += vec4(tinted, 1.0 - darkened) * (1.0 - groupColor.a);

  // Noise of a level up and down, so soft gradients don't band. It scales with the opacity, which
  // keeps the colour premultiplied.
  float dither = (random(pixel, 0u) + random(pixel, 1u) - 1.0) / 255.0;
  groupColor.rgb = clamp(groupColor.rgb + dither * groupColor.a, 0.0, groupColor.a);

  outColor = groupColor;
}
