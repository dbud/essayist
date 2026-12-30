import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { compileProgramSync, compilePrograms } from "./program.ts";

const SOURCES = {
  first: { vertex: "#version 300 es\nvertex", fragment: "#version 300 es\nfragment" },
  second: { vertex: "#version 300 es\nvertex", fragment: "#version 300 es\nfragment" },
};
const COMPLETION_STATUS_KHR = 1;
const LINK_STATUS = 2;

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (frame: () => void) => setTimeout(frame));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A context with the state of its programs set by the test. */
function fakeContext() {
  const status = { compiled: true, linked: true };
  const attached = new Map<object, object[]>();
  const alive = new Set<object>();
  const create = () => {
    const made = {};
    alive.add(made);
    return made;
  };
  const gl = {
    LINK_STATUS,
    getExtension: () => ({ COMPLETION_STATUS_KHR }),
    createProgram: create,
    createShader: create,
    shaderSource() {},
    compileShader() {},
    linkProgram() {},
    attachShader: (program: object, shader: object) =>
      attached.set(program, [...(attached.get(program) ?? []), shader]),
    getAttachedShaders: (program: object) => attached.get(program) ?? [],
    getProgramParameter: (_: object, name: number) =>
      name === LINK_STATUS ? status.linked : status.compiled,
    getShaderInfoLog: () => "shader log",
    getProgramInfoLog: () => "",
    deleteProgram: (program: object) => alive.delete(program),
    deleteShader: (shader: object) => alive.delete(shader),
  };
  return { gl: gl as unknown as WebGL2RenderingContext, status, alive };
}

test("compiled programs are kept by name, without their shaders", async () => {
  const { gl, alive } = fakeContext();
  const programs = await compilePrograms(gl, SOURCES, new AbortController().signal);
  expect(Object.keys(programs)).toEqual(["first", "second"]);
  expect([...alive]).toEqual(Object.values(programs));
});

test("a failed program rejects with its log and leaves nothing behind", async () => {
  const { gl, status, alive } = fakeContext();
  status.linked = false;
  const compiling = compilePrograms(gl, SOURCES, new AbortController().signal);
  await expect(compiling).rejects.toThrow("The first program failed to compile.\nshader log");
  expect(alive.size).toBe(0);
});

test("a program compiled at once is kept without its shaders", () => {
  const { gl, alive } = fakeContext();
  const program = compileProgramSync(gl, "first", SOURCES.first);
  expect([...alive]).toEqual([program]);
});

test("a failed program compiled at once throws its log and leaves nothing behind", () => {
  const { gl, status, alive } = fakeContext();
  status.linked = false;
  expect(() => compileProgramSync(gl, "first", SOURCES.first)).toThrow(
    "The first program failed to compile.\nshader log",
  );
  expect(alive.size).toBe(0);
});

test("an aborted compilation leaves nothing behind", async () => {
  const { gl, status, alive } = fakeContext();
  status.compiled = false;
  const controller = new AbortController();
  const compiling = compilePrograms(gl, SOURCES, controller.signal);
  controller.abort();
  await expect(compiling).rejects.toThrow(expect.objectContaining({ name: "AbortError" }));
  expect(alive.size).toBe(0);
});
