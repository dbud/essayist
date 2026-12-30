// Shared by the fragment shaders of the multi-pass melt, after common.glsl.

// The size in pixels of the part of the target being drawn, which spans the frame.
uniform vec2 u_target;

// The point of the frame under this fragment.
vec2 framePoint() {
  return vec2(gl_FragCoord.x, u_target.y - gl_FragCoord.y) * (u_size / u_target);
}

// Adds the stroke and the glow to the premultiplied colour of a group, from its field and the
// distance inside its outline in pixels. The glow has the average colour of the shapes nearby.
vec4 withEdge(
  vec4 color,
  float field,
  float inside,
  vec4 stroke,
  float strokeWidth,
  vec3 average,
  float glowStrength
) {
  // The stroke covers the band from the edge to the stroke width inside it.
  float outline = clamp(inside + HALF_PIXEL, 0.0, 1.0);
  float band = outline - clamp(inside - strokeWidth + HALF_PIXEL, 0.0, 1.0);
  color = stroke * band + color * (1.0 - stroke.a * band);

  // The glow sits under the group, and fades with the field from the edge outwards.
  float glow = glowStrength * clamp(field / EDGE_FIELD, 0.0, 1.0);
  return color + vec4(average * glow, glow) * (1.0 - color.a);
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

// Adds noise of a level up and down to a premultiplied colour, so soft gradients don't band. It
// scales with the opacity, which keeps the colour premultiplied.
vec4 dithered(vec4 color, uvec2 pixel) {
  float noise = (random(pixel, 0u) + random(pixel, 1u) - 1.0) / 255.0;
  return vec4(clamp(color.rgb + noise * color.a, 0.0, color.a), color.a);
}
