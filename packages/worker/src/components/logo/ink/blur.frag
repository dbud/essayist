// One direction of a separable Gaussian blur along u_step, with TAPS filtered samples on each side
// out to two sigma. The first pass reads the drawn nibs, clips their coverage to the letters and
// weights it by soak; the second pass blurs the result.

uniform sampler2D u_source;
uniform sampler2D u_letters;
uniform vec2 u_step;
uniform bool u_first;
uniform float u_swell;

in vec2 v_place;

out vec4 result;

float value(vec2 at) {
  if (!u_first) return texture(u_source, at).r;
  vec4 ink = texture(u_source, at);
  return min(ink.a, texture(u_letters, at).a) * (1.0 + u_swell * ink.r);
}

void main() {
  float sum = 0.0;
  float total = 0.0;
  for (int k = -TAPS; k <= TAPS; k++) {
    // Tap offset in sigmas, from -2 to 2.
    float x = 2.0 * float(k) / float(TAPS);
    float weight = exp(-0.5 * x * x);
    sum += weight * value(v_place + u_step * x);
    total += weight;
  }
  result = vec4(sum / total, 0.0, 0.0, 1.0);
}
