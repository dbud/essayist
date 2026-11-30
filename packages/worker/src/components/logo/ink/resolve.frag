// Thresholds the blurred field at 0.5 to get the ink outline, distorted slightly by noise in font
// units, and fills it with the ink colour.

uniform sampler2D u_field;
uniform vec2 u_size;
uniform vec2 u_origin;
uniform float u_scale;
uniform vec3 u_colour;
uniform float u_wobble;

in vec2 v_place;

out vec4 result;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float sum = 0.0;
  float weight = 0.5;
  for (int octave = 0; octave < 4; octave++) {
    sum += weight * noise(p);
    p = p * 2.03 + 17.0;
    weight *= 0.5;
  }
  return sum / 0.9375;
}

void main() {
  // Position in font units, with y down as in the ductus.
  vec2 font = u_origin + vec2(v_place.x, 1.0 - v_place.y) * u_size / u_scale;
  float level = texture(u_field, v_place).r + (fbm(font / 60.0) - 0.5) * u_wobble;
  float soft = max(fwidth(level), 1e-4);
  float alpha = smoothstep(0.5 - soft, 0.5 + soft, level);
  result = vec4(u_colour * alpha, alpha);
}
