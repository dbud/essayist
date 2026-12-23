import { assertEquals } from "@std/assert";
import { assertObjectMatch } from "@std/assert/object-match";
import { test } from "vitest";

import type { Anchor } from "./anchor.ts";
import { IndexedText } from "./indexed.ts";
import { resolveAnchors, type ResolveOptions } from "./resolver.ts";

function createAnchor(overrides: Partial<Anchor> & { selectedText: string }): Anchor {
  const {
    selectedText,
    beforeContext = "",
    afterContext = "",
    offset = 0,
    length = selectedText.length,
  } = overrides;
  return { selectedText, beforeContext, afterContext, offset, length };
}

/** Resolves `anchors` in order, with the text of each span in `newContent`. */
function resolve(
  anchors: Anchor[],
  oldContent: string,
  newContent: string,
  options?: ResolveOptions,
) {
  const spans = resolveAnchors(
    new Map(anchors.entries()),
    new IndexedText(oldContent),
    new IndexedText(newContent),
    options,
  );
  return Array.from(spans.values(), (span) => ({
    ...span,
    selectedText: newContent.slice(span.offset, span.offset + span.length),
  }));
}

// Arithmetic mapping (unchanged region)
test("resolveAnchors -- pure insertion inside the anchor (no division by zero)", () => {
  /*
    old: "It has been used as a typing test since the late 1800s."
    new: "It has been used as a typing test since the aaaaaa late 1800s."
                                                      ^^^^^^
                                                      inserted "aaaaaa " inside the anchor

    The diff hunk is a pure insertion (oldStart == oldEnd) fully inside the anchor.
    The anchor expands to include the inserted text.
  */
  const oldContent = "It has been used as a typing test since the late 1800s.";
  const newContent = "It has been used as a typing test since the aaaaaa late 1800s.";
  const insertionLen = "aaaaaa ".length;
  const anchorStart = oldContent.indexOf("since the late");
  const anchors = [
    createAnchor({
      selectedText: "since the late",
      offset: anchorStart,
      beforeContext: "It has been used as a typing test ",
      afterContext: " 1800s.",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: anchorStart,
    length: "since the late".length + insertionLen,
    selectedText: newContent.slice(
      anchorStart,
      anchorStart + "since the late".length + insertionLen,
    ),
  });
});

test("resolveAnchors -- insertion before anchor shifts offset right", () => {
  /*
    "The fox jumps"
    "The quick fox jumps"
         ^^^^^^
         "quick " inserted before anchor

    anchor: "fox" at offset 4 -> offset 10
  */
  const oldContent = "The fox jumps";
  const newContent = "The quick fox jumps";
  const anchors = [createAnchor({ selectedText: "fox", offset: 4 })];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], { status: "found", offset: 10 });
});

test("resolveAnchors -- deletion before anchor shifts offset left", () => {
  /*
    "The quick brown fox"
    "The brown fox"
         ^^^^^^
         "quick " deleted before anchor

    anchor: "brown" at offset 10 -> offset 4
  */
  const oldContent = "The quick brown fox";
  const newContent = "The brown fox";
  const anchors = [createAnchor({ selectedText: "brown", offset: 10 })];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], { status: "found", offset: 4 });
});

test("resolveAnchors -- multiple edits before anchor, cumulative delta", () => {
  /*
    "Alpha. Beta. Gamma. Delta."
    "One. Two. Gamma. Delta."
     ^^^^^^^^

    anchor: "Gamma" at offset 13 -> offset 10
  */
  const oldContent = "Alpha. Beta. Gamma. Delta.";
  const newContent = "One. Two. Gamma. Delta.";
  const anchors = [createAnchor({ selectedText: "Gamma", offset: 13 })];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: newContent.indexOf("Gamma"),
  });
});

test("resolveAnchors -- edit after anchor, offset unchanged", () => {
  /*
    "The fox jumps over"
    "The fox leaps over"
             ^^^^^
             "jumps" -> "leaps" (after the anchor)

    anchor: "The " at offset 0 -> offset 0
  */
  const oldContent = "The fox jumps over";
  const newContent = "The fox leaps over";
  const anchors = [createAnchor({ selectedText: "The ", offset: 0 })];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], { status: "found", offset: 0 });
});

test("resolveAnchors -- identical content, offset unchanged", () => {
  const content = "The quick brown fox";
  const anchors = [createAnchor({ selectedText: "quick", offset: 4 })];

  const result = resolve(anchors, content, content);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], { status: "found", offset: 4 });
});

// Phase 1: selected text found (exact or fuzzy)
test("resolveAnchors -- minor typo fix inside anchored text (fuzzy)", () => {
  /*
    "The quick brown fox"
    "The quik brown fox"
         ^^^^
         "quick" -> "quik" (1 char deletion)

    similarity: 4/5 = 80%, at default threshold
    Phase 1: fuzzy match finds "quik" near expected offset
  */
  const oldContent = "The quick brown fox";
  const newContent = "The quik brown fox";
  const anchors = [
    createAnchor({
      selectedText: "quick",
      offset: 4,
      beforeContext: "The ",
      afterContext: " brown",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    selectedText: "quik",
    offset: 4,
  });
});

// Phase 2: context-driven resolution
test("resolveAnchors -- single word substituted (Phase 1 fails, Phase 2 resolves)", () => {
  /*
    "The quick brown fox"
    "The slow brown fox"
              ^^^^
              "quick" -> "slow"

    Phase 1: "quick" vs "slow" = 1/5 = 20% similarity -> fails
    Phase 2: beforeContext "The " matches, afterContext " brown" matches
             gap = "slow" -> resolved
  */
  const oldContent = "The quick brown fox";
  const newContent = "The slow brown fox";
  const anchors = [
    createAnchor({
      selectedText: "quick",
      offset: 4,
      beforeContext: "The ",
      afterContext: " brown",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], { status: "found", selectedText: "slow" });
});

test("resolveAnchors -- sentence completely rewritten, both contexts intact", () => {
  /*
    old: "Writing is a craft that requires patience and dedication."
    new: "Writing is an art that demands patience and dedication."

    beforeContext: "Writing is ",
    selectedText:  "a craft that requires",
    afterContext:  " patience and dedication"

    Phase 1: "a craft that requires" vs "an art that demands" -> low similarity
    Phase 2: beforeContext "Writing is " matches identically
             afterContext " patience and dedication" matches identically
             gap = "an art that demands" -> resolved
  */
  const oldContent = "Writing is a craft that requires patience and dedication.";
  const newContent = "Writing is an art that demands patience and dedication.";
  const anchors = [
    createAnchor({
      selectedText: "a craft that requires",
      offset: 11,
      beforeContext: "Writing is ",
      afterContext: " patience and dedication",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: 11,
    selectedText: "an art that demands",
  });
});

test("resolveAnchors -- paragraph rewritten, context fuzzy-matches at boundary", () => {
  /*
    old: "The conclusion of the previous section was clear and well supported. The entire paragraph needs complete revision. The next section begins with an introduction."
    new: "The conclusion of the previous section was clear and somewhat supported. The entire paragraph was completely rewritten from scratch. The next section begins with an introduction."

    The user rewrote the anchored paragraph and tweaked the sentence before it.

    beforeContext: "The conclusion of the previous section was clear and well supported. "
    selectedText:  "The entire paragraph needs complete revision."
    afterContext:  " The next section begins with an introduction."

    Phase 1: selected text completely changed -> low similarity -> fails
    Phase 2: beforeContext fuzzy-matches (1 word changed in a long string)
             afterContext matches exactly
             gap = "The entire paragraph was completely rewritten from scratch." -> resolved
  */
  const oldContent =
    "The conclusion of the previous section was clear and well supported. The entire paragraph needs complete revision. The next section begins with an introduction.";
  const newContent =
    "The conclusion of the previous section was clear and somewhat supported. The entire paragraph was completely rewritten from scratch. The next section begins with an introduction.";
  const anchors = [
    createAnchor({
      selectedText: "The entire paragraph needs complete revision.",
      offset: oldContent.indexOf("The entire paragraph needs complete revision."),
      beforeContext: "The conclusion of the previous section was clear and well supported. ",
      afterContext: " The next section begins with an introduction.",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: 73,
    length: 59,
    selectedText: "The entire paragraph was completely rewritten from scratch.",
  });
});

test("resolveAnchors -- sentence deleted, contexts abut, zero-length resolved span", () => {
  /*
    old: "Keep this.Delete this.Keep that."
    new: "Keep this.Keep that."

    beforeContext: "Keep this."
    selectedText:  "Delete this."
    afterContext:  "Keep that."

    Phase 1: "Delete this." not found -> fails
    Phase 2: beforeContext "Keep this." matches at offset 0
             afterContext "Keep that." matches at offset 10
             gap = "" (zero-length, contexts abut)
             "Delete this." doesn't exist elsewhere -> resolved zero-length
  */
  const oldContent = "Keep this.Delete this.Keep that.";
  const newContent = "Keep this.Keep that.";
  const anchors = [
    createAnchor({
      selectedText: "Delete this.",
      offset: oldContent.indexOf("Delete this."),
      beforeContext: "Keep this.",
      afterContext: "Keep that.",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    length: 0,
    offset: newContent.indexOf("Keep that."),
  });
});

test("resolveAnchors -- long context with small edit near boundary", () => {
  /*
    Context is long (~200 chars) and covers the edited region.
    Fuzzy matching should still find it because most of the context is unchanged.

    old: "<200 chars preamble> The marked text. <200 chars postamble>"
    new: "<same preamble> Completely rewritten. <same postamble>"

    A small change at the far end of a long context string still yields high similarity.
  */
  const preamble = "This is a long preamble that provides context. ".repeat(4);
  const postamble = " This is a long postamble that provides trailing context. ".repeat(4);
  const oldContent = `${preamble}The marked text.${postamble}`;
  const newContent = `${preamble}Completely rewritten.${postamble}`;

  const anchors = [
    createAnchor({
      selectedText: "The marked text.",
      offset: preamble.length,
      beforeContext: preamble,
      afterContext: postamble,
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: newContent.indexOf("Completely rewritten."),
    selectedText: "Completely rewritten.",
  });
});

test("resolveAnchors -- only beforeContext matches, a lost span at the end of the match", () => {
  /*
    old: "The quick brown fox jumps over the lazy dog."
    new: "The quick brown cat leaps over something entirely different."

    beforeContext: "The quick brown "
    selectedText:  "fox"
    afterContext:  " jumps over the lazy dog"

    Phase 1: "fox" not found near expected offset -> fails
    Phase 2: beforeContext "The quick brown " matches
             afterContext " jumps over the lazy dog" vs " leaps over something..."
             fuzzy similarity too low -> fails
    -> only one context matches -> lost, zero-length at end of beforeContext match
  */
  const oldContent = "The quick brown fox jumps over the lazy dog.";
  const newContent = "The quick brown cat leaps over something entirely different.";
  const anchors = [
    createAnchor({
      selectedText: "fox",
      offset: oldContent.indexOf("fox"),
      beforeContext: "The quick brown ",
      afterContext: " jumps over the lazy dog",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "lost",
    length: 0,
    offset: "The quick brown ".length,
  });
});

test("resolveAnchors -- only afterContext matches, a lost span at the start of the match", () => {
  /*
    old: "The opening sentence was changed completely. The quick brown fox jumps over the lazy dog."
    new: "Totally new opening here. A fast gray cat leaps over the lazy dog."

    beforeContext: "The opening sentence was changed completely. "
    selectedText:  "The quick brown fox"
    afterContext:  " jumps over the lazy dog"

    Phase 1: "The quick brown fox" not found -> fails
    Phase 2: beforeContext -> too different, fails
             afterContext " jumps over the lazy dog" fuzzy-matches
               " leaps over the lazy dog" (high similarity, 1 word diff)
             -> only one context matches -> lost, zero-length at start of afterContext match
  */
  const oldContent =
    "The opening sentence was changed completely. The quick brown fox jumps over the lazy dog.";
  const newContent = "Totally new opening here. A fast gray cat leaps over the lazy dog.";
  const anchors = [
    createAnchor({
      selectedText: "The quick brown fox",
      offset: oldContent.indexOf("The quick brown fox"),
      beforeContext: "The opening sentence was changed completely. ",
      afterContext: " jumps over the lazy dog",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "lost",
    length: 0,
    offset: newContent.indexOf("leaps"),
  });
});

test("resolveAnchors -- empty beforeContext (anchor at content start)", () => {
  /*
    old: "Hello world today"
    new: "Goodbye world today"

    beforeContext: "" (empty -- anchor starts at content beginning)
    selectedText:  "Hello"
    afterContext:  " world"

    Phase 1: "Hello" not found -> fails
    Phase 2: no beforeContext to match
             afterContext " world" matches exactly
             -> only one context matches -> resolved to gap from content start
               to start of afterContext
  */
  const oldContent = "Hello world today";
  const newContent = "Goodbye world today";
  const anchors = [
    createAnchor({
      selectedText: "Hello",
      offset: 0,
      beforeContext: "",
      afterContext: " world",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: 0,
    length: newContent.indexOf(" world"),
    selectedText: "Goodbye",
  });
});

test("resolveAnchors -- empty afterContext (anchor at content end)", () => {
  /*
    old: "Hello world today"
    new: "Hello world yesterday"

    beforeContext: "Hello world "
    selectedText:  "today"
    afterContext:  "" (empty -- anchor ends at content end)

    Phase 1: "today" not found -> fails
    Phase 2: beforeContext "Hello world " matches exactly
             no afterContext to match
             -> only one context matches -> resolved to gap from end of beforeContext
                        to content end
           */
  const oldContent = "Hello world today";
  const newContent = "Hello world yesterday";
  const anchors = [
    createAnchor({
      selectedText: "today",
      offset: oldContent.indexOf("today"),
      beforeContext: "Hello world ",
      afterContext: "",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  const offset = "Hello world ".length;
  assertObjectMatch(result[0], {
    status: "found",
    offset,
    length: newContent.length - offset,
    selectedText: "yesterday",
  });
});

test("resolveAnchors -- both contexts empty (selectedText is entire content)", () => {
  /*
    old: "Hello world"
    new: "Goodbye world"

    beforeContext: "" (empty)
    selectedText:  "Hello world"
    afterContext: "" (empty)

    The anchor covers the entire content and the edit ("Hello " -> "Goodbye ")
    is inside the anchor, so the anchor stays resolved and covers the
    new content. This is consistent with the "insertion inside an anchor
    spanning multiple lines" and "deletion and insertion inside
    full-content anchor" tests above.
  */
  const oldContent = "Hello world";
  const newContent = "Goodbye world";
  const anchors = [
    createAnchor({
      selectedText: "Hello world",
      offset: 0,
      beforeContext: "",
      afterContext: "",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: 0,
    length: newContent.length,
    selectedText: newContent,
  });
});

// Phase 3: full-content exact match (moved text)
test("resolveAnchors -- selected text cut and pasted elsewhere", () => {
  /*
    old: "First part. Middle part. Last part."
    new: "First part. Last part. Middle part."

    beforeContext: "First part. "
    selectedText:  "Middle part"
    afterContext:  " Last part"

    Phase 1: "Middle part" not near original offset -> fails
    Phase 2: beforeContext "First part. " matches at offset 0
             afterContext " Last part" matches at offset 10
             gap is empty -> contexts abut, selected text was moved
             fall through to Phase 3
    Phase 3: "Middle part" found via full-content scan -> resolved at new location
  */
  const oldContent = "First part. Middle part. Last part.";
  const newContent = "First part. Last part. Middle part.";
  const anchors = [
    createAnchor({
      selectedText: "Middle part",
      offset: oldContent.indexOf("Middle part"),
      beforeContext: "First part. ",
      afterContext: " Last part",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: newContent.indexOf("Middle part"),
  });
});

test("resolveAnchors -- Phase 3 finds moved text when contexts become adjacent", () => {
  /*
    The selected text appears in the new content but far from the
    expected offset. Phase 1's search radius is too small to reach it.
    Phase 2 finds both contexts adjacent (empty gap).
    Phase 3 full-content scan finds the nearest occurrence.
  */
  const selected = "selected_text";
  const before = "before ";
  const after = " after ";
  const filler = "filler. ";

  const oldContent = filler + filler + before + selected + after + filler + filler;
  const newContent = selected + filler + filler + filler + before + after + filler;

  const anchors = [
    createAnchor({
      selectedText: selected,
      offset: oldContent.indexOf(selected),
      beforeContext: before,
      afterContext: after,
    }),
  ];

  // With a small search radius, Phase 1 can't reach selectedText at offset 0. Phase 2 finds
  // before/after adjacent -> empty gap -> fall through. Phase 3 finds selectedText at offset 0.
  const result = resolve(anchors, oldContent, newContent, {
    minSearchRadius: 2,
    searchRadiusMultiplier: 1,
  });

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: 0,
    length: 13,
    selectedText: "selected_text",
  });
});

// Stale
test("resolveAnchors -- anchored text and all context deleted entirely", () => {
  /*
    old: "Unique preamble. Marked text. Unique postamble."
    new: "Completely different content with no overlap."

    Phase 1: "Marked text" not found -> fails
    Phase 2: beforeContext "Unique preamble. " -> not found -> fails
             afterContext " Unique postamble" -> not found -> fails
    Phase 3: "Marked text" not found -> lost
  */
  const oldContent = "Unique preamble. Marked text. Unique postamble.";
  const newContent = "Completely different content with no overlap.";
  const anchors = [
    createAnchor({
      selectedText: "Marked text",
      offset: oldContent.indexOf("Marked text"),
      beforeContext: "Unique preamble. ",
      afterContext: " Unique postamble",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], { status: "lost", length: 0 });
});

// Options/parameters
test("resolveAnchors -- selected text with 1-char edit resolves via context", () => {
  /*
    old: "The quick brown fox jumps over the lazy dog."
    new: "The quik brown fox leaps over the lazy dog."

    beforeContext: "The "
    selectedText:  "quick"  (Phase 1 exact-only -> "quick" not in new -> fails)
    afterContext: " brown"

    Phase 2: contexts match; gap = "quik" -> resolves to "quik".
  */
  const oldContent = "The quick brown fox jumps over the lazy dog.";
  const newContent = "The quik brown fox leaps over the lazy dog.";
  const anchors = [
    createAnchor({
      selectedText: "quick",
      offset: 4,
      beforeContext: "The ",
      afterContext: " brown",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent, {
    contextFuzzyThreshold: 0.7,
  });

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], { status: "found", selectedText: "quik" });
});

test("resolveAnchors -- insertion inside an anchor spanning multiple lines", () => {
  /*
    The anchor spans the entire content. A insertion (".     ") is made inside
    the anchor (after "fox"). The anchor should expand to include the
    inserted text.
  */
  const oldContent = [
    "The quick brown fox jumps over the lazy dog.",
    "This sentence contains every letter of the alphabet.",
    "It has been used as a typing test since the late 1800s.",
  ].join("\n");
  const newContent =
    "The quick brown fox.     jumps over the lazy dog." +
    "\n" +
    "This sentence contains every letter of the alphabet." +
    "\n" +
    "It has been used as a typing test since the late 1800s.";
  const anchors = [
    createAnchor({
      selectedText: oldContent,
      offset: 0,
      length: oldContent.length,
      beforeContext: "",
      afterContext: "",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: 0,
    length: newContent.length,
    selectedText: newContent,
  });
});

test("resolveAnchors -- deletion and insertion inside full-content anchor", () => {
  /*
    old: "The quick brown fox jumps over a lazy dog"
    new: "The quick fox jumps over a very lazy dog"
                    ^^^^^^           ^^^^
                    deleted "brown   inserted "very

    The anchor spans the entire old content. The anchor should shrink by the
    deletion and grow by the insertion.
  */
  const oldContent = "The quick brown fox jumps over a lazy dog";
  const newContent = "The quick fox jumps over a very lazy dog";

  const anchors = [
    createAnchor({
      selectedText: oldContent,
      offset: 0,
      length: oldContent.length,
      beforeContext: "",
      afterContext: "",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: 0,
    length: newContent.length,
    selectedText: newContent,
  });
});

// Corner cases (previously mishandled)// These cover edge cases the resolver used to get wrong.
// Each fix is described inline.

// Bug 1: mapOffset double-counts the accumulated shift when several separated hunks come before the
// anchor. `offsetDelta += hunk.newEnd - hunk.oldEnd` re-adds the prior hunks' shift that is already
// baked into `hunk.newEnd`. The correct delta is the net length change of the hunk itself: `(newEnd
// - newStart) - (oldEnd - oldStart)`.
test("resolveAnchors -- multiple separated hunks before anchor apply only their own net delta", () => {
  /*
      old: "A B C MARK"
      new: "AAAA B Y MARK"
             ^^^^         (A -> AAAA, +3)
                    ^      (C -> Y, net 0)
      Two separated replace hunks; only the first changes length (+3).
      The anchor on "MARK" at old offset 6 should move to new offset 9.
      Current code returns offset 12 with selectedText "K".
    */
  const oldContent = "A B C MARK";
  const newContent = "AAAA B Y MARK";
  const anchors = [createAnchor({ selectedText: "MARK", offset: 6 })];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: 9,
    length: 4,
    selectedText: "MARK",
  });
});

// Bug 2: an anchor whose start coincides with the start of a hunk (e.g. a whole-document anchor
// with an edit at offset 0) is NOT treated as "strictly inside" -- `start < hunk.oldStart` is
// strict -- so it falls through to fuzzy matching, which shrinks and shifts the anchor.
test("resolveAnchors -- whole-content anchor with edit at start boundary stays resolved", () => {
  /*
      old: "Hello world."
      new: "Jello world."
      The anchor spans the whole content. A 1-char edit at offset 0 is inside
      the anchor, so the anchor should cover the whole new content.
      Current code returns offset 1, length 11, selectedText "ello world.".
    */
  const oldContent = "Hello world.";
  const newContent = "Jello world.";
  const anchors = [
    createAnchor({
      selectedText: oldContent,
      offset: 0,
      length: oldContent.length,
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: 0,
    length: newContent.length,
    selectedText: newContent,
  });
});

// Bug 3: same boundary issue at the END of a whole-content anchor. `end > hunk.oldEnd` is strict,
// so an edit whose hunk ends exactly at the end of the anchor goes fuzzy and the anchor shrinks.
test("resolveAnchors -- whole-content anchor with edit at end boundary stays resolved", () => {
  /*
      old: "Hello world foo"
      new: "Hello world FOO"
      The anchor spans the whole content; only the last word changes case.
      The anchor should cover the whole new content.
      Current code returns length 14, selectedText "Hello world FO".
    */
  const oldContent = "Hello world foo";
  const newContent = "Hello world FOO";
  const anchors = [
    createAnchor({
      selectedText: oldContent,
      offset: 0,
      length: oldContent.length,
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: 0,
    length: newContent.length,
    selectedText: newContent,
  });
});

// Bug 4: the word-token diff drops leading whitespace (the tokenizer `\S+\s*` only captures
// trailing whitespace per token). Inserting whitespace at the very start of the document produces
// NO hunks, so anchors keep their old offsets and selectedText drifts.
test("resolveAnchors -- leading-whitespace insertion migrates anchor offsets", () => {
  /*
      old: "Hello world"
      new: "  Hello world"
      Two spaces inserted at the start. The anchor on "Hello" should shift to
      offset 2. Current code keeps offset 0 and yields selectedText "  Hel".
    */
  const oldContent = "Hello world";
  const newContent = "  Hello world";
  const anchors = [createAnchor({ selectedText: "Hello", offset: 0 })];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: 2,
    length: 5,
    selectedText: "Hello",
  });
});

// Bug 5: in fuzzyResolve, Phase 1's exact-match step used `text.indexOf(pattern, start)`,
// which returns the LEFTMOST occurrence in the search window -- not the occurrence nearest
// `expectedNewOffset`. With repeated text the anchor could latch onto the wrong copy.
test("resolveAnchors -- Phase 1 exact match picks nearest occurrence among duplicates", () => {
  /*
      old: "word   word"
      new: "word word   "
      The anchor is on the SECOND "word" (old offset 7). The diff pairs the old
      "word   " with the new second word, so it inserts "word " at the start and
      deletes exactly the anchor, and the anchor goes through fuzzy resolution.
      "word" occurs twice in the new content (offsets 0 and 5); Phase 1's exact
      match must pick the one nearest the expected offset (5), not the leftmost
      (0).
    */
  const oldContent = "word   word";
  const newContent = "word word   ";
  const anchors = [createAnchor({ selectedText: "word", offset: 7 })];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: 5,
    length: 4,
    selectedText: "word",
  });
});

// When Phase 1 fails and both contexts match in reversed order (afterContext before beforeContext
// in the new text), `beforeEnd` is greater than `afterStart`, and the anchor is lost.
test("resolveAnchors -- reversed contexts produce a lost span", () => {
  /*
      old: "BEFORE XXX AFTER"
      new: "AFTER YYY BEFORE"
      The selected text "XXX" is gone, and the surrounding contexts were
      swapped, so the span is lost.
    */
  const oldContent = "BEFORE XXX AFTER";
  const newContent = "AFTER YYY BEFORE";
  const anchors = [
    createAnchor({
      selectedText: "XXX",
      offset: oldContent.indexOf("XXX"),
      beforeContext: "BEFORE ",
      afterContext: " AFTER",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], { status: "lost", length: 0 });
});

// Token-based context matching (Phase 2 robustness)
test("resolveAnchors -- clause reorder within afterContext stays resolved", () => {
  /*
    beforeContext is intact, the anchored word is rewritten, and the
    afterContext has its clauses reordered ("she needed milk and eggs"
    -> "milk and eggs were needed"). Token-based context matching treats
    the moved words as a few token edits and resolves.
  */
  const oldContent =
    "She quickly ran to the store MARKED because she needed milk and eggs for the cake recipe.";
  const newContent =
    "She quickly ran to the store CHANGED because milk and eggs were needed for the cake recipe.";
  const anchors = [
    createAnchor({
      selectedText: "MARKED",
      offset: oldContent.indexOf("MARKED"),
      beforeContext: "She quickly ran to the store ",
      afterContext: " because she needed milk and eggs for the cake recipe.",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: newContent.indexOf("CHANGED"),
    selectedText: "CHANGED",
  });
});

test("resolveAnchors -- punctuation tweak in context does not break Phase 2", () => {
  /*
    The anchored word is rewritten (Phase 2 invoked) and a comma in the
    beforeContext is removed. Token matching ignores punctuation, so
    the context still matches and the anchor resolves to the rewritten word.
  */
  const oldContent = "She said, hello there friend.";
  const newContent = "She said hi there friend.";
  const anchors = [
    createAnchor({
      selectedText: "hello",
      offset: oldContent.indexOf("hello"),
      beforeContext: "She said, ",
      afterContext: " there friend.",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    selectedText: "hi",
  });
});

test("resolveAnchors -- paragraph reflow (newline to space) in context stays resolved", () => {
  /*
    The anchored word is rewritten and the paragraph break before it is
    joined into a space. Token matching is blind to whitespace shape,
    so the context still anchors.
  */
  const oldContent = "First paragraph ends here.\n\nSecond paragraph has the MARKED word in it.";
  const newContent = "First paragraph ends here. Second paragraph has the REWRITTEN word in it.";
  const anchors = [
    createAnchor({
      selectedText: "MARKED",
      offset: oldContent.indexOf("MARKED"),
      beforeContext: "First paragraph ends here.\n\nSecond paragraph has the ",
      afterContext: " word in it.",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    selectedText: "REWRITTEN",
  });
});

test("resolveAnchors -- resolved selectedText excludes surrounding whitespace", () => {
  /*
    A word anchor resolved via context matching should not pick up the
    spaces around the selected word (the contexts own those separators).
  */
  const oldContent = "The quick brown fox jumps.";
  const newContent = "The slow brown fox jumps.";
  const anchors = [
    createAnchor({
      selectedText: "quick",
      offset: oldContent.indexOf("quick"),
      beforeContext: "The ",
      afterContext: " brown",
    }),
  ];

  const result = resolve(anchors, oldContent, newContent);

  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    status: "found",
    offset: newContent.indexOf("slow"),
    length: 4,
    selectedText: "slow",
  });
});

test("resolveAnchors -- keeps the key of each anchor, found or lost", () => {
  const oldContent = "The quick brown fox";
  const anchor = createAnchor({
    selectedText: "quick",
    offset: 4,
    beforeContext: "The ",
    afterContext: " brown",
  });
  for (const newContent of [oldContent, `${oldContent} jumps`, "The qwick brown fox", "gone"]) {
    const spans = resolveAnchors(
      new Map([["m1", anchor]]),
      new IndexedText(oldContent),
      new IndexedText(newContent),
    );
    assertEquals([...spans.keys()], ["m1"]);
  }
  assertEquals(resolve([anchor], oldContent, "gone")[0].status, "lost");
});

test("resolveAnchors -- a kept text resolves each edit as a fresh one does", () => {
  const oldContent = "The quick brown fox jumps over the lazy dog.";
  const anchors = new Map([
    [
      "fox",
      createAnchor({
        selectedText: "fox",
        offset: 16,
        beforeContext: "brown ",
        afterContext: " jumps",
      }),
    ],
    [
      "lazy",
      createAnchor({
        selectedText: "lazy",
        offset: 35,
        beforeContext: "the ",
        afterContext: " dog.",
      }),
    ],
  ]);
  const before = new IndexedText(oldContent);
  for (const newContent of [
    "The quick red fox jumps over the lazy dog.",
    "A quick brown fox leaps over the very lazy dog.",
    "The fox jumps over the dog.",
  ]) {
    assertEquals(
      resolveAnchors(anchors, before, new IndexedText(newContent)),
      resolveAnchors(anchors, new IndexedText(oldContent), new IndexedText(newContent)),
    );
  }
});

// Repeated text gives an edit next to an anchor edge several equal positions; it goes outside.
test("resolveAnchors -- text appended after an anchor at the end of the content stays outside", () => {
  const mark = "A draft can run.";
  const oldContent = `They stop. ${mark}`;
  const anchors = [createAnchor({ selectedText: mark, offset: 11 })];
  const result = resolve(anchors, oldContent, `${oldContent}\n\nMore text.`);
  assertObjectMatch(result[0], { status: "found", offset: 11, selectedText: mark });
});

test("resolveAnchors -- a copy of the paragraph appended after it stays outside the anchor", () => {
  const mark = "A draft can run.";
  const oldContent = `They stop. ${mark}`;
  const anchors = [createAnchor({ selectedText: mark, offset: 11 })];
  const result = resolve(anchors, oldContent, `${oldContent}\n\n${oldContent}`);
  assertObjectMatch(result[0], { status: "found", offset: 11, selectedText: mark });
});

test("resolveAnchors -- a repeated word typed before an anchor stays outside", () => {
  const anchors = [createAnchor({ selectedText: "b c", offset: 2 })];
  const result = resolve(anchors, "a b c", "a b b c");
  assertObjectMatch(result[0], { status: "found", offset: 4, selectedText: "b c" });
});

test("resolveAnchors -- a repeated word deleted before an anchor leaves it whole", () => {
  const anchors = [createAnchor({ selectedText: "b c", offset: 4 })];
  const result = resolve(anchors, "a b b c", "a b c");
  assertObjectMatch(result[0], { status: "found", offset: 2, selectedText: "b c" });
});
