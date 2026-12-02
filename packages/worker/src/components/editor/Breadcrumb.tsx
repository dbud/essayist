import FitsOneLine from "#/components/ui/FitsOneLine.tsx";

interface BreadcrumbProps {
  readonly path: string;
  readonly name: string;
}

// Shows the path and the file name on one line. If they don't fit, the name goes on a second line
// and the path gets a smaller font.
export default function Breadcrumb({ path, name }: BreadcrumbProps) {
  return (
    <FitsOneLine>
      {(fits) => (
        <span class={`flex items-baseline gap-x-1 leading-tight${fits ? "" : " flex-wrap"}`}>
          <span class={`max-w-full truncate${fits ? "" : " text-[0.65rem]"}`}>{path}</span>
          <span class="max-w-full truncate">{name}</span>
        </span>
      )}
    </FitsOneLine>
  );
}
