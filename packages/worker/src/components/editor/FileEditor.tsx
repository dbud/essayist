import es from "@essayist/quill/ductus/es";
import type { ComponentChildren } from "preact";

import { Caret } from "#/components/Caret.tsx";
import ErrorBoundary from "#/components/ErrorBoundary.tsx";
import { useDarkTheme } from "#/components/ThemeToggle.tsx";
import Overlay from "#/components/ui/Overlay.tsx";
import Quill from "#/components/ui/Quill.tsx";
import { useAutoSave } from "#/hooks/useAutoSave.ts";
import { useKeydown } from "#/hooks/useKeydown.ts";
import { useScrollViewport, type ScrollContainerRef } from "#/hooks/useScrollViewport.ts";
import { getEditorSelection } from "#/models/editorSelection.ts";
import type { VersionKey } from "#/models/fileSelection.ts";
import { useEditorModels } from "#/pages/editor/models.ts";
import type { InkLook } from "#/quill/ink/ink.ts";

import Editor from "./Editor.tsx";
import EditorToolbar from "./EditorToolbar.tsx";
import FileNavigation from "./FileNavigation.tsx";
import FileStats from "./FileStats.tsx";
import { LineHighlights } from "./LineHighlights.tsx";
import { MarkBadges } from "./MarkBadges.tsx";
import { MarkHighlights } from "./MarkHighlights.tsx";
import ReviewButton from "./ReviewButton.tsx";
import SidenoteControls from "./SidenoteControls.tsx";
import Sidenotes from "./Sidenotes.tsx";
import VersionPicker from "./VersionPicker.tsx";

const LOGO_LOOK: InkLook = { spread: 5, swell: 12, wobble: 0 };

interface FileEditorProps {
  readonly trailing?: ComponentChildren;
}

// The editor scrolls under a top bar and a bottom row with the file stats. While a file loads, an
// overlay covers the editor and both bars, except the file menu and the controls on the right of
// the top bar, which sit above it on `z-panel`.
export default function FileEditor({ trailing }: FileEditorProps) {
  const { selected, sidenotes, fileContents } = useEditorModels();
  const scrollRef = useScrollViewport(
    sidenotes.scrollTop,
    sidenotes.viewportHeight,
    sidenotes.viewportWidthRem,
  );
  const dark = useDarkTheme();

  const selection =
    selected.value !== null && selected.value.fileId !== null ? selected.value : null;
  const file =
    fileContents.current.value !== null && !fileContents.current.value.error.value
      ? fileContents.current.value
      : null;

  return (
    <div class="relative isolate flex-1 min-h-0 flex flex-col @container [timeline-scope:--vellum-scroll]">
      <div
        class="relative flex-1 min-h-0 overflow-y-auto bg-paper [scroll-timeline:--vellum-scroll_y]"
        ref={scrollRef}
      >
        {selection !== null && (
          <FileSurface
            key={`${selection.fileId}:${selection.versionId}`}
            scrollContainerRef={scrollRef}
            {...selection}
          />
        )}
      </div>
      <Overlay when={file !== null && file.state.value === null} local capture />
      <div
        class="content-layout z-toolbar absolute inset-x-0 bottom-0 pointer-events-none"
        data-scroll-gap="bottom"
      >
        <div class="content-main flex justify-end pb-4">
          {selection !== null && file !== null && (
            <FileStats key={`${selection.fileId}:${selection.versionId}`} />
          )}
        </div>
      </div>
      <div class="absolute inset-x-0 top-0 pointer-events-none" data-scroll-gap="top">
        <div class="content-layout relative">
          <div class="content-main col-span-full @container/toolbar flex items-start gap-4 py-3 tight:gap-2">
            <ErrorBoundary>
              <div class="relative flex min-w-0 items-start gap-4 tight:gap-2 *:pointer-events-auto vellum-patch">
                <Quill
                  key={String(dark)}
                  ductus={es}
                  look={LOGO_LOOK}
                  oversample={2}
                  class="relative h-8 w-auto shrink-0 text-ink hidden"
                />
                <FileNavigation />
                {file !== null && <VersionPicker />}
                {file !== null && <ReviewButton />}
              </div>
            </ErrorBoundary>
            {/* The patch is outside `z-panel`, so it stays under the buttons on the left. */}
            <div class="relative ml-auto shrink-0 vellum-patch">
              <div class="relative z-panel flex items-center gap-4 tight:gap-2 pointer-events-auto">
                {trailing}
              </div>
            </div>
          </div>
        </div>
        {selection !== null && file !== null && (
          <div class="content-layout z-toolbar">
            <div class="content-main" />
            <div class="content-side flex items-start">
              <SidenoteControls />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function FileSurface({
  wsId,
  fileId,
  versionId,
  scrollContainerRef,
}: VersionKey & { scrollContainerRef: ScrollContainerRef }) {
  const { fileContents, marks, lines, sidenotes, writable } = useEditorModels();
  const file = fileContents.current.value;
  const selection = getEditorSelection({ wsId, fileId, versionId });

  useKeydown((e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "s") {
      e.preventDefault();
      void file?.save();
    }
  });

  useAutoSave(file);

  if (file === null) {
    return <div class="bg-paper min-h-full p-4 pt-28 text-ink/70">no file selected</div>;
  }
  if (file.error.value) {
    return (
      <div class="bg-paper min-h-full p-4 pt-28">
        <p class="badge badge--error">{file.error.value}</p>
      </div>
    );
  }

  const withSidePane = marks.all.value.length > 0;
  const layoutMode = sidenotes.layoutMode.value;

  return (
    <div
      class={`isolate content-layout relative bg-paper min-h-full${
        withSidePane && layoutMode === "aside" ? " content-layout--side" : ""
      }`}
      data-sidenote-layout={layoutMode}
    >
      <div class="relative min-w-0 isolate col-start-1 row-start-1">
        {/* isolate: stacking context for MarkHighlights z-index; the
        overlay divs come after the editor so wavy strokes and badges
        paint over the native selection, while the negative-z band layer
        stays behind the text */}
        {file.state.value ? (
          <>
            <Editor
              wsId={wsId}
              fileId={fileId}
              versionId={versionId}
              initialState={file.state.value}
              onChange={file.setModifiedState}
              className="content-main pt-28 pb-32"
            />
            <LineHighlights rects={lines.rects.value} activeIds={lines.activeIds.value} />
            <MarkHighlights
              rects={marks.rects.value}
              colorById={marks.colorById.value}
              activeIds={marks.activeMarkIds.value}
              innerId={marks.innerMarkId.value}
            />
            <MarkBadges badges={marks.badges.value} />
            <Caret rect={selection.caretRect} />
          </>
        ) : (
          <div class="content-main pt-28 pb-32">
            <p class="text-ink/70">{file.loading.value ? "loading" : "empty"}</p>
          </div>
        )}
      </div>
      {layoutMode === "stacked" ? (
        // Drawn over the text column, in the bottom spacers. The layer ignores pointer events, so
        // only the sidenotes take clicks.
        <div class="content-main col-start-1 row-start-1 pointer-events-none">
          <div class="ml-6 h-full">
            <Sidenotes scrollContainerRef={scrollContainerRef} />
          </div>
        </div>
      ) : (
        <div class="content-side">
          <Sidenotes scrollContainerRef={scrollContainerRef} />
        </div>
      )}
      <EditorToolbar wsId={wsId} fileId={fileId} versionId={versionId} disabled={!writable.value} />
    </div>
  );
}
