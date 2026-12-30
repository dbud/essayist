import Melt from "#/components/ui/Melt.tsx";

/** Signs in by email alone through /oauth/dev, which only the dev server has. */
export default function DevSignInForm({ next }: { readonly next: string }) {
  return (
    <form method="POST" action="/oauth/dev" class="flex flex-wrap items-center gap-3">
      <input type="hidden" name="next" value={next} />
      <input
        type="email"
        name="email"
        autocomplete="email"
        required
        placeholder="Email"
        aria-label="Email"
        class="border px-3 py-1"
      />
      <Melt class="inline-flex">
        <button type="submit" class="btn">
          Sign in without Google (dev)
        </button>
      </Melt>
    </form>
  );
}
