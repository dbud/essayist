import { Context, Effect, Schema } from "effect";
import { expectTypeOf, test } from "vitest";

import { type ServicesOf, step } from "./step.ts";

class First extends Context.Service<First, { readonly value: string }>()("First") {}
class Second extends Context.Service<Second, { readonly value: string }>()("Second") {}

test("ServicesOf -- the union of the services of the steps", () => {
  const steps = {
    first: step()({
      config: Schema.Null,
      run: () => First.use(() => Effect.succeed([])),
    }),
    second: step()({
      config: Schema.Null,
      run: () => Second.use(() => Effect.succeed([])),
    }),
    none: step()({ config: Schema.Null, run: () => Effect.succeed([]) }),
  };

  expectTypeOf<ServicesOf<typeof steps>>().toEqualTypeOf<First | Second>();
});
