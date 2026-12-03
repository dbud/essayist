import FitsOneLine from "#/components/ui/FitsOneLine.tsx";

interface BreadcrumbProps {
  readonly path: string;
  readonly name: string;
}

// Shows the path and the file name on one line, as tall as the icons beside it. If they don't fit,
// the name goes on a second line and the path gets a smaller font.
export default function Breadcrumb({ path, name }: BreadcrumbProps) {
  return (
    <FitsOneLine>
      {(fits) => (
        <span
          class={`flex items-baseline gap-x-1 ${fits ? "leading-none" : "flex-wrap leading-tight"}`}
        >
          <span class={`clip-line ${fits ? "" : "text-[0.65rem]"}`}>{path}</span>
          <span class="clip-line">{name}</span>
        </span>
      )}
    </FitsOneLine>
  );
}
