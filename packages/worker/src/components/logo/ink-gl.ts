/**
 * Turns the ink laid on a 2D canvas into liquid ink on a WebGL canvas. The 2D canvas holds, in
 * its red channel, how long the pen soaked each place, as 1 - exp(-soak / SOAK_SCALE), and in its
 * alpha how much of the place the nib covered. The pass blurs the coverage, weighting it up where
 * the pen soaked longer, and cuts the blurred field at a half: like surface tension, that rounds
 * the outline, joins what touches, and swells it into blobs where the pen slows or stops. A gentle
 * noise bends the cut. Lengths are in font units, so the ink looks the same at every size.
 */

/** The soak, in milliseconds, that the red channel of the ink canvas fills to 1 - 1/e. */
export const SOAK_SCALE = 20;

const VERTEX = `#version 300 es
in vec2 corner;
out vec2 place;
void main() {
  place = corner * 0.5 + 0.5;
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D laid;
uniform vec2 size;
uniform vec2 origin;
uniform float scale;
uniform vec3 colour;
uniform float spread;
uniform float swell;
uniform float wobble;
in vec2 place;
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
  // the place in font units, y going down as in the ductus
  vec2 font = origin + vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / scale;
  // a font unit in texture coordinates, which go up
  vec2 unit = vec2(scale, -scale) / size;
  float sigma = max(spread, 0.25);
  float field = 0.0;
  float total = 0.0;
  // taps on a golden-angle spiral, out to two sigma, weighted as a Gaussian
  for (int k = 0; k < 40; k++) {
    float r = sqrt((float(k) + 0.5) / 40.0) * 2.0 * sigma;
    float turn = float(k) * 2.39996;
    vec4 ink = texture(laid, place + vec2(cos(turn), sin(turn)) * r * unit);
    float weight = exp(-0.5 * r * r / (sigma * sigma));
    field += weight * ink.a * (1.0 + swell * ink.r);
    total += weight;
  }
  float level = field / total + (fbm(font / 60.0) - 0.5) * wobble;
  float soft = max(fwidth(level), 1e-4);
  float alpha = smoothstep(0.5 - soft, 0.5 + soft, level);
  result = vec4(colour * alpha, alpha);
}`;

export interface InkLook {
  /** How far the ink spreads into a smooth outline, in font units. */
  spread: number;
  /** How much more the ink swells where the pen soaks longer. */
  swell: number;
  /** How much a gentle noise bends the outline. */
  wobble: number;
  /** The colour of the ink, red, green and blue from 0 to 1. */
  colour: [number, number, number];
}

/** Where the canvas sits in font units: its top left corner and its pixels to a font unit. */
export interface InkFrame {
  left: number;
  top: number;
  scale: number;
}

export interface InkPass {
  /** Draws the ink canvas with the look, at the size of the WebGL canvas. */
  draw(laid: HTMLCanvasElement, frame: InkFrame, look: InkLook): void;
}

function compiled(gl: WebGL2RenderingContext, kind: number, source: string): WebGLShader | null {
  const shader = gl.createShader(kind);
  if (shader === null) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  console.warn(gl.getShaderInfoLog(shader));
  return null;
}

/** The pass on a canvas, or null where WebGL2 or the shader is not available. */
export function createInkPass(canvas: HTMLCanvasElement): InkPass | null {
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true });
  if (gl === null) return null;
  const vertex = compiled(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compiled(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (vertex === null || fragment === null) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // the soak is read back as stored, not multiplied by the coverage
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.useProgram(program);
  const at = (name: string) => gl.getUniformLocation(program, name);

  return {
    draw(laid, frame, look) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, laid);
      gl.uniform2f(at("size"), canvas.width, canvas.height);
      gl.uniform2f(at("origin"), frame.left, frame.top);
      gl.uniform1f(at("scale"), frame.scale);
      gl.uniform3f(at("colour"), ...look.colour);
      gl.uniform1f(at("spread"), look.spread);
      gl.uniform1f(at("swell"), look.swell);
      gl.uniform1f(at("wobble"), look.wobble);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}
