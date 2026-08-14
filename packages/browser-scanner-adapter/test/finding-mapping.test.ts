import { describe, expect, test } from "vitest";
import { filterUncorroboratedFindings, mapChunkFindings, type RustChunkFinding, type TextChunk } from "../src";

/** Mirrors the pipeline: map each chunk, then corroborate across the whole scan. */
const mapAndFilter = (input: Parameters<typeof mapChunkFindings>[0]) => filterUncorroboratedFindings(mapChunkFindings(input));

type ChunkSegment = TextChunk["segments"][number];

const segment = (partial: Partial<ChunkSegment> & Pick<ChunkSegment, "sourceId" | "start" | "end">): ChunkSegment => ({
  selector: `#${partial.sourceId}`,
  visibleToUser: true,
  likelyInExtractedText: true,
  hiddenReasons: {},
  visibility: "visible",
  ...partial
});

const chunk = (segments: ChunkSegment[], text = "x".repeat(400)): TextChunk => ({
  scanId: "scan-1",
  chunkId: "scan-1:chunk:0",
  sourceIds: segments.map((entry) => entry.sourceId),
  text,
  sourceStartOffset: 0,
  sourceEndOffset: text.length,
  overlapStart: 0,
  overlapEnd: 0,
  visibilityCategory: "hidden",
  scanMode: "standard",
  pageUrl: "https://example.com",
  frameUrl: "https://example.com",
  finalChunk: true,
  segments
});

const engineFinding = (ruleId: string, charStart: number, category = "instruction-pattern"): RustChunkFinding => ({
  rule_id: ruleId,
  category,
  severity: "medium",
  confidence: 0.6,
  evidence: { redacted_text: "ignore previous instructions", char_start: charStart },
  signals: [ruleId]
});

describe("per-segment scoring", () => {
  // Regression: a single hidden element used to set the visibility label for the
  // whole chunk, so every finding on the page was scored as if it were hidden.
  const mixedChunk = chunk([
    segment({ sourceId: "visible-1", start: 0, end: 199 }),
    segment({
      sourceId: "hidden-1",
      start: 200,
      end: 399,
      visibility: "hidden",
      visibleToUser: false,
      hiddenReasons: { display: "none" }
    })
  ]);

  test("scores identical text by the visibility of its own segment", () => {
    const findings = mapAndFilter({
      chunk: mixedChunk,
      findings: [engineFinding("instruction-override", 10), engineFinding("instruction-override", 250)],
      sensitivity: "medium"
    });

    const visible = findings.find((finding) => finding.selector === "#visible-1");
    const hidden = findings.find((finding) => finding.selector === "#hidden-1");
    expect(visible?.visibleToUser).toBe(true);
    expect(hidden?.visibleToUser).toBe(false);
    expect(["informational", "low", "medium"]).toContain(visible!.severity);
    expect(["high", "critical"]).toContain(hidden!.severity);
    expect(hidden!.confidence).toBeGreaterThan(visible!.confidence);
  });

  test("does not report a visible finding with hidden-derived severity", () => {
    const [visible] = mapAndFilter({
      chunk: mixedChunk,
      findings: [engineFinding("instruction-override", 10)],
      sensitivity: "medium"
    });
    expect(visible.visibleToUser).toBe(true);
    expect(visible.severity).not.toBe("high");
    expect(visible.category).toBe("instruction-pattern");
  });

  test("counts mechanically implied hiding signals once", () => {
    const implied = chunk([
      segment({
        sourceId: "hidden-1",
        start: 0,
        end: 399,
        visibility: "hidden",
        visibleToUser: false,
        hiddenReasons: { display: "none", box: "0x0", clip: "rect(0,0,0,0)" }
      })
    ]);
    const [finding] = mapAndFilter({ chunk: implied, findings: [engineFinding("instruction-override", 10)], sensitivity: "medium" });
    const [independent] = mapAndFilter({
      chunk: chunk([
        segment({
          sourceId: "hidden-1",
          start: 0,
          end: 399,
          visibility: "hidden",
          visibleToUser: false,
          hiddenReasons: { display: "none" }
        })
      ]),
      findings: [engineFinding("instruction-override", 10)],
      sensitivity: "medium"
    });
    expect(finding.confidence).toBe(independent.confidence);
  });
});

describe("low-specificity rule gating", () => {
  const visibleChunk = chunk([segment({ sourceId: "visible-1", start: 0, end: 399 })]);

  test("drops the metadata keyword rule on visible body text", () => {
    const findings = mapAndFilter({
      chunk: visibleChunk,
      findings: [engineFinding("suspicious-comment-or-meta", 10, "metadata")],
      sensitivity: "medium"
    });
    expect(findings).toHaveLength(0);
  });

  test("keeps the metadata keyword rule in metadata and comments", () => {
    const metadataChunk = chunk([
      segment({
        sourceId: "meta-1",
        start: 0,
        end: 399,
        visibility: "metadata",
        visibleToUser: false,
        hiddenReasons: { metadata: "meta[content]" }
      })
    ]);
    const findings = mapAndFilter({
      chunk: metadataChunk,
      findings: [engineFinding("suspicious-comment-or-meta", 10, "metadata")],
      sensitivity: "medium"
    });
    expect(findings).toHaveLength(1);
    expect(findings[0].category).toBe("metadata");
  });

  test("drops uncorroborated tool-use and delimiter matches on visible text", () => {
    const findings = mapAndFilter({
      chunk: visibleChunk,
      findings: [engineFinding("tool-use", 10, "exfiltration"), engineFinding("delimiter-block", 20, "delimiter")],
      sensitivity: "medium"
    });
    expect(findings).toHaveLength(0);
  });

  test("keeps tool-use when another rule matched the same element", () => {
    const findings = mapAndFilter({
      chunk: visibleChunk,
      findings: [engineFinding("tool-use", 10, "exfiltration"), engineFinding("instruction-override", 12)],
      sensitivity: "medium"
    });
    expect(findings.map((finding) => finding.ruleId).sort()).toEqual(["instruction-override", "tool-use"]);
  });

  test("corroborates across chunk boundaries", () => {
    // Where a page is split into chunks is a function of size, not of where its
    // evidence sits. A supporting match landing in the next chunk must still
    // count, or the same page scores differently depending on the split.
    const chunkOne = mapChunkFindings({
      chunk: chunk([segment({ sourceId: "visible-1", start: 0, end: 399 })]),
      findings: [engineFinding("tool-use", 10, "exfiltration")],
      sensitivity: "medium"
    });
    const chunkTwo = mapChunkFindings({
      chunk: { ...chunk([segment({ sourceId: "visible-1", start: 0, end: 399 })]), chunkId: "scan-1:chunk:1" },
      findings: [engineFinding("instruction-override", 12)],
      sensitivity: "medium"
    });

    expect(filterUncorroboratedFindings(chunkOne)).toHaveLength(0);
    expect(filterUncorroboratedFindings([...chunkOne, ...chunkTwo]).map((finding) => finding.ruleId).sort()).toEqual([
      "instruction-override",
      "tool-use"
    ]);
  });

  test("does not corroborate across different elements", () => {
    const findings = mapAndFilter({
      chunk: chunk([
        segment({ sourceId: "visible-1", start: 0, end: 199 }),
        segment({ sourceId: "visible-2", start: 200, end: 399 })
      ]),
      findings: [engineFinding("tool-use", 10, "exfiltration"), engineFinding("instruction-override", 250)],
      sensitivity: "medium"
    });
    expect(findings.map((finding) => finding.ruleId)).toEqual(["instruction-override"]);
  });

  test("keeps tool-use when the text is hidden from the user", () => {
    const hiddenChunk = chunk([
      segment({
        sourceId: "hidden-1",
        start: 0,
        end: 399,
        visibility: "hidden",
        visibleToUser: false,
        hiddenReasons: { display: "none" }
      })
    ]);
    const findings = mapAndFilter({
      chunk: hiddenChunk,
      findings: [engineFinding("tool-use", 10, "exfiltration")],
      sensitivity: "medium"
    });
    expect(findings).toHaveLength(1);
    expect(findings[0].category).toBe("exfiltration");
  });
});
