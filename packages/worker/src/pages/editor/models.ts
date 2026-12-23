import { CategoriesModel } from "#/models/categories.ts";
import { createCaretSpanIds, EditorSelectionModel } from "#/models/editorSelection.ts";
import { FileContentsModel } from "#/models/fileContents.ts";
import { FileReviewByKeyModel } from "#/models/fileReviewByKey.ts";
import { createFileSelection } from "#/models/fileSelection.ts";
import { FileTreesModel } from "#/models/fileTrees.ts";
import { FileVersionsByKeyModel } from "#/models/fileVersionsByKey.ts";
import { createFileWritability } from "#/models/fileWritability.ts";
import { LayoutModel } from "#/models/layout.ts";
import { LinesModel } from "#/models/lines.ts";
import { MarksModel } from "#/models/marks.ts";
import { createReviewed } from "#/models/reviewed.ts";
import { ReviewRunsByKeyModel } from "#/models/reviewRunsByKey.ts";
import { SidenotesModel } from "#/models/sidenotes.ts";
import { SpansModel } from "#/models/spans.ts";
import { createModelContext } from "#/models/utils/context.ts";
import { WorkspacesModel } from "#/models/workspaces.ts";

import type { EditorData } from "./data.ts";

export default function createModels(data: EditorData) {
  const workspaces = new WorkspacesModel(data.workspaces);
  const fileTrees = new FileTreesModel(workspaces.selectedId, data.fileTrees);
  const selected = createFileSelection({ workspaces, fileTrees });
  const fileContents = new FileContentsModel({ selected, fileTrees }, data.fileView?.content);
  const fileVersions = new FileVersionsByKeyModel(selected, data.fileView?.versions);
  const reviewRuns = new ReviewRunsByKeyModel(selected, data.reviewRuns ?? undefined);
  const reviews = new FileReviewByKeyModel({ selected, reviewRuns }, data.fileView?.review);
  const categories = new CategoriesModel(data.categories);
  const writable = createFileWritability({ selected, fileVersions });
  const reviewed = createReviewed(reviews);
  const spans = new SpansModel({ fileContents, reviewed });
  const layout = new LayoutModel();
  const selection = new EditorSelectionModel();
  const caretSpanIds = createCaretSpanIds(selection);
  const marks = new MarksModel({ reviewed, spans, caretSpanIds, layout, categories });
  const lines = new LinesModel({ reviewed, spans, caretSpanIds, layout });
  const sidenotes = new SidenotesModel({ marks, layout });
  return {
    workspaces,
    fileTrees,
    selected,
    writable,
    fileContents,
    fileVersions,
    reviews,
    reviewRuns,
    spans,
    marks,
    lines,
    layout,
    selection,
    sidenotes,
    categories,
  };
}

export type EditorModels = ReturnType<typeof createModels>;

export const { Provider: EditorModelsProvider, use: useEditorModels } =
  createModelContext<EditorModels>("EditorModels");
