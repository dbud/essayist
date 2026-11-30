import essayist from "@essayist/quill/ductus/essayist";

import Quill from "#/components/ui/Quill.tsx";

export default function Page() {
  return (
    <main class="flex h-svh items-center justify-center p-[6vmin] [container-type:size]">
      <Quill ductus={essayist} fit />
    </main>
  );
}
