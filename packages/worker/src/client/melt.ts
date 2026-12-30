import { acquireMeltContext } from "#/melt/context.ts";

import { setupSentry } from "./sentry.ts";

setupSentry();
// Creating a WebGL context blocks the main thread, so this waits for the first paint. The context
// stays open for the life of the page.
requestAnimationFrame(() => setTimeout(acquireMeltContext));
