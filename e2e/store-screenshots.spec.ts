import { expect, test } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  clickPanelButton,
  closeExtension,
  launchExtension,
  openSidePanel,
  runScan,
  REPO_ROOT,
  type ExtensionContext
} from "./support/extension";

/**
 * Captures the five Chrome Web Store screenshots, at the size the form demands.
 *
 * Each slot has a job. A shot that only proves the software has a user interface
 * is a wasted slot, so this drives the panel into five specific *states* rather
 * than taking five pictures of the same tab.
 *
 * The panel images are real pixels from a real scan of a real page. A drawn mock
 * would drift from the product the moment the UI changes, and shipping one as a
 * product screenshot misrepresents what a user is installing. Only the caption
 * around the panel is authored.
 *
 * The panel is 380px wide and the store wants 1280x800, so the panel is
 * composited onto a canvas at exactly those dimensions — the store rejects
 * anything else, and a window sized by hand on a display with 125% scaling
 * produces neither of its two accepted sizes.
 *
 * Runs only in the "capture" Playwright project, so `pnpm e2e` never rewrites a
 * published asset as a side effect. Regenerate with: pnpm capture:screenshots
 */

const WIDTH = 1280;
const HEIGHT = 800;
const OUT = path.join(REPO_ROOT, "docs/chrome-store/assets");

// The publishing docs and the existing listing point at this name. Slot 1 is
// also written here so a regeneration does not break links that already exist.
const LEGACY_SLOT_1 = "agentsafe-store-screenshot-1280x800.png";

test("captures the five store screenshots from the running side panel", async () => {
  const extension: ExtensionContext = await launchExtension();

  try {
    // Served from a documentation domain rather than a localhost fixture server:
    // findings display the frame URL they came from, and a random loopback port
    // in a store screenshot reads as a test artefact. The page, the scan, and the
    // findings are all real; only the origin is routed.
    const fixture = await readFile(path.join(REPO_ROOT, "fixtures/malicious/hidden-instruction.html"), "utf8");
    await extension.context.route("https://example.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: fixture })
    );

    const page = await extension.context.newPage();
    await page.goto("https://example.com/blog/product-review");
    const panel = await openSidePanel(extension, page);
    await panel.setViewportSize({ width: 380, height: 560 });

    const status = await runScan(panel);
    expect(status).toContain("page findings");

    await mkdir(OUT, { recursive: true });

    // Every panel image is captured before any other tab is opened.
    //
    // The panel resolves its target through `chrome.tabs.query({ active: true })`,
    // so opening the compositing tab makes the panel re-target it and drop the
    // scan — the first version of this file composited between shots and
    // captured five pictures of an empty panel reading "No findings yet."
    const pending: Array<{ n: number; name: string; html: string }> = [];
    const queue = (n: number, name: string, html: string) => pending.push({ n, name, html });

    // Switching tabs does not reset the scroll position, so a shot taken after
    // one that scrolled to a finding starts halfway down and clips the nav.
    const toTop = async () => {
      await panel.evaluate(() => {
        window.scrollTo(0, 0);
        document.scrollingElement?.scrollTo(0, 0);
        document.querySelector("main")?.scrollTo(0, 0);
      });
      await panel.waitForTimeout(250);
    };

    // Guards the bug above rather than trusting the ordering to stay correct.
    // A panel that has lost its scan renders this text, and an asset showing it
    // is worse than no asset: it is a screenshot of the product doing nothing.
    const panelShot = async () => {
      const body = (await panel.locator("main").textContent()) ?? "";
      expect(body, "the panel lost its scan — see the tab-activation note above").not.toContain("No findings yet.");
      return (await panel.screenshot()).toString("base64");
    };

    // --- 1. The verdict, and the findings behind it ---------------------------
    //
    // The whole pitch in one frame: a page that looks ordinary, a risk score
    // that does not, and the findings list that explains the difference.

    const summaryImage = await panelShot();
    await clickPanelButton(panel, "Findings");
    await panel.evaluate(() => document.querySelector(".rule-chips")?.scrollIntoView({ block: "start" }));
    const findingsImage = await panelShot();

    queue(1, "overview", frame({
      panels: [summaryImage, findingsImage],
      title: "AgentSafe",
      tagline: "See what a page is telling your AI that it is not telling you.",
      heading: "What a scan gives you",
      bullets: [
        ["Hidden instructions surfaced.", "Text concealed with CSS, metadata, comments, and Unicode tricks that a reader never sees."],
        ["Every frame and shadow root.", "Embedded widgets and web components are scanned, not skipped."],
        ["Explained, not just flagged.", "Each finding carries evidence, impact, confidence, and what to do next."],
        ["Sanitized copy.", "Export Markdown with the suspicious content removed, plus a diff of what changed."],
        ["Yours to tune.", "Ignore a rule per site when it does not apply."]
      ]
    }));

    // --- 2. One finding, fully explained --------------------------------------
    //
    // The objection this slot answers is "a scanner that just says BAD is
    // useless". Scrolled to a single finding so the evidence, the selector, and
    // the recommended action are all legible at store resolution.

    await panel.evaluate(() => document.querySelector(".finding")?.scrollIntoView({ block: "start" }));
    await panel.waitForTimeout(400);
    const explainedImage = await panelShot();

    queue(2, "explained-finding", frame({
      panels: [explainedImage],
      title: "Every finding explains itself",
      tagline: "Evidence, severity, confidence, and the reason it was scored that way.",
      heading: "Why this matters",
      bullets: [
        ["The evidence, quoted.", "The matched text is shown with its surrounding context, redacted where it needs to be."],
        ["Where it lives.", "A CSS selector for the element, plus the frame it came from."],
        ["How sure, and why.", "Confidence is reported with the reason behind it, not as a bare number."],
        ["What to do.", "A recommended action per finding, so triage does not start from scratch."],
        ["False positives named.", "Each rule says what benign content it can catch, so you can judge it."]
      ]
    }));

    // --- 3. Hidden content, listed on its own ---------------------------------
    //
    // A separate tab because this is the category people arrive for: content
    // served to an extractor but never painted for a reader.

    await clickPanelButton(panel, "Hidden Content");
    await toTop();
    await panel.waitForTimeout(400);
    const hiddenImage = await panelShot();

    queue(3, "hidden-content", frame({
      panels: [hiddenImage],
      title: "The text you were never shown",
      tagline: "Content a reader never sees, that an AI extractor collects anyway.",
      heading: "What counts as hidden",
      bullets: [
        ["CSS-hidden nodes.", "display:none, zero opacity, zero font size, clipped boxes, and off-screen positioning."],
        ["Source-only content.", "HTML comments and metadata that never render but travel with the page."],
        ["Unicode obfuscation.", "Zero-width characters, bidi controls, and tag-block smuggling."],
        ["Reveal it in place.", "Temporarily un-hide the element on the page to see it in context."],
        ["Highlight and step through.", "Jump from a finding straight to the element it came from."]
      ]
    }));

    // --- 4. The sanitized copy ------------------------------------------------
    //
    // The output half of the product. Detection alone leaves the user holding a
    // page they still cannot safely paste anywhere.

    await clickPanelButton(panel, "Sanitized Content");
    await toTop();
    await panel.waitForTimeout(400);
    const sanitizedImage = await panelShot();

    queue(4, "sanitized-export", frame({
      panels: [sanitizedImage],
      title: "Copy the page, not the payload",
      tagline: "Sanitized Markdown with the suspicious content stripped out.",
      heading: "Safe to hand to a model",
      bullets: [
        ["Readable Markdown.", "The article content, extracted and cleaned, ready to paste into a prompt."],
        ["Suspicious content removed.", "Hidden instructions and encoded payloads are neutralized, not just flagged."],
        ["A record of what changed.", "The export lists what was removed so the cleanup is auditable."],
        ["Markdown or JSON.", "A readable copy for people, a structured report for tooling."],
        ["Saved locally.", "Exports are written by the browser; nothing is uploaded anywhere."]
      ]
    }));

    // --- 5. The settings, and the privacy posture -----------------------------
    //
    // Unusual for a screenshot slot and the most persuasive one for this
    // audience: the claims on the listing are checkable here in ten seconds.

    await clickPanelButton(panel, "Settings");
    await toTop();
    await panel.waitForTimeout(400);
    const settingsImage = await panelShot();

    queue(5, "local-only", frame({
      panels: [settingsImage],
      title: "Local only, and checkable",
      tagline: "No backend, no telemetry, no remote AI calls, no host permissions by default.",
      heading: "What that means concretely",
      bullets: [
        ["Nothing leaves the browser.", "Scanning, scoring, sanitizing, and export all run on your machine."],
        ["No default host access.", "The manifest ships with no static host permissions; access is asked for per site."],
        ["Scans only when asked.", "The extension reads a page after you press Scan, not in the background."],
        ["Settings stay local.", "Preferences live in chrome.storage.local; scan results are memory-backed per tab."],
        ["Tune the noise.", "Scan mode, sensitivity, rule categories, and allowlists are all yours to set."]
      ]
    }));

    // --- Render ---------------------------------------------------------------
    //
    // Only now, with every panel pixel already captured, is a second tab safe to
    // open. The dimensions live in the filename because the upload form asks for
    // a specific size in each slot, and matching them by reading the name beats
    // opening five files to check.
    const composite = await extension.context.newPage();
    await composite.setViewportSize({ width: WIDTH, height: HEIGHT });

    for (const { n, name, html } of pending) {
      await composite.setContent(html);
      await composite.waitForLoadState("networkidle");
      const image = await composite.screenshot({ clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } });
      await writeFile(path.join(OUT, `screenshot-${String(n).padStart(2, "0")}-${WIDTH}x${HEIGHT}-${name}.png`), image);
      expect(image.byteLength).toBeGreaterThan(10_000);
      if (n === 1) await writeFile(path.join(OUT, LEGACY_SLOT_1), image);
      console.log(`  shot   ${n}. ${name}`);
    }

    console.log(`\n  wrote  ${OUT}\n`);
  } finally {
    await closeExtension(extension);
  }
});

interface FrameInput {
  panels: string[];
  title: string;
  tagline: string;
  heading: string;
  bullets: Array<[string, string]>;
}

/**
 * One canvas shared by all five slots.
 *
 * Consistency across the set is doing real work here: the store shows the
 * screenshots as a strip, and five variations on a layout read as five
 * unrelated products.
 */
function frame(input: FrameInput): string {
  const figures = input.panels
    .map((data, index) => `<figure><img src="data:image/png;base64,${data}" alt="AgentSafe side panel ${index + 1}" /></figure>`)
    .join("");

  const bullets = input.bullets.map(([lead, rest]) => `<li><b>${lead}</b> ${rest}</li>`).join("");

  return `
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        width: ${WIDTH}px;
        height: ${HEIGHT}px;
        font-family: "Segoe UI", system-ui, sans-serif;
        background: linear-gradient(135deg, #f4f8fc 0%, #e2f1ee 100%);
        color: #182030;
        overflow: hidden;
      }
      .page { padding: 30px 48px; height: ${HEIGHT}px; display: flex; flex-direction: column; }
      h1 { font-size: 38px; letter-spacing: -0.5px; }
      .tagline { font-size: 18px; color: #536074; margin-top: 5px; }
      .badges { display: flex; gap: 10px; margin-top: 14px; }
      .badge {
        padding: 7px 14px;
        border-radius: 999px;
        font-size: 13px;
        font-weight: 600;
        background: rgba(22, 85, 220, .1);
        color: #1655dc;
      }
      .badge.teal { background: rgba(15, 171, 150, .14); color: #0f8f7d; }
      .stage { display: flex; gap: 26px; margin-top: 20px; align-items: flex-start; }
      figure {
        background: #fff;
        border: 1px solid #dae1eb;
        border-radius: 10px;
        overflow: hidden;
        box-shadow: 0 16px 40px rgba(24, 32, 48, .12);
        flex: none;
      }
      figure img { display: block; width: 380px; height: 560px; }
      .notes { flex: 1; padding-top: 4px; }
      .notes h2 { font-size: 17px; margin-bottom: 12px; }
      .notes li {
        list-style: none;
        font-size: 14px;
        line-height: 1.45;
        color: #3c4759;
        padding: 9px 0 9px 20px;
        border-bottom: 1px solid rgba(24, 32, 48, .07);
        position: relative;
      }
      .notes li::before { content: ""; position: absolute; left: 0; top: 16px; width: 8px; height: 8px; border-radius: 2px; background: #0fab96; }
      .notes li b { color: #182030; }
      .footnote { margin-top: auto; font-size: 12px; color: #6b7688; }
    </style>
    <div class="page">
      <h1>${input.title}</h1>
      <p class="tagline">${input.tagline}</p>
      <div class="badges">
        <span class="badge">Local only</span>
        <span class="badge teal">No backend, no telemetry</span>
        <span class="badge">Open source</span>
      </div>
      <div class="stage">
        ${figures}
        <div class="notes">
          <h2>${input.heading}</h2>
          <ul>${bullets}</ul>
        </div>
      </div>
      <p class="footnote">Detection is advisory. AgentSafe can miss attacks and can flag benign content, so review the evidence before relying on a result.</p>
    </div>
  `;
}
