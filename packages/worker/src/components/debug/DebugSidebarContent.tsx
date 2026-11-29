import ExportPreviewSection from "./ExportPreviewSection.tsx";
import LexicalTreeViewSection from "./LexicalTreeViewSection.tsx";
import MarksSection from "./MarksSection.tsx";
import ReviewHistorySection from "./ReviewHistorySection.tsx";

export default function DebugSidebarContent() {
  return (
    <>
      <ExportPreviewSection />
      <ReviewHistorySection />
      <MarksSection />
      <LexicalTreeViewSection />
    </>
  );
}
