import { expect, test } from "@playwright/test";
import { copyFile, mkdir, readFile, rm } from "node:fs/promises";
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
 * Records the README demo: a real scan of a real page, start to finish.
 *
 * The demo is an interaction, not a screenshot. The argument being made is that
 * a page which looks ordinary is carrying instructions aimed at an AI, and that
 * AgentSafe finds them in the time it takes to press one button. A still frame
 * cannot make that argument; it can only assert the outcome.
 *
 * Capture comes from Playwright's own video recording, which asks Chrome for its
 * frames rather than grabbing a desktop window — see `LaunchOptions.recordVideo`
 * for why that distinction matters on Windows.
 *
 * The side panel is what gets recorded, because the panel is where the product
 * is. Pacing is deliberate: the waits below exist so a viewer can read the
 * screen, not because anything needs settling.
 *
 * Runs only in the "demo" Playwright project. Regenerate with:
 *   pnpm capture:demo && pnpm make:gif
 */

const MEDIA = path.join(REPO_ROOT, "docs/media");
const VIDEO_DIR = path.join(REPO_ROOT, "test-results/demo-video");
const TARGET = path.join(MEDIA, "demo.webm");

// The panel ships at 380px. Recording at 400x620 leaves a little breathing room
// around the content without changing the layout the user actually sees.
const SIZE = { width: 400, height: 620 };

test("records the README demo of a real scan", async () => {
  await rm(VIDEO_DIR, { recursive: true, force: true });
  await mkdir(VIDEO_DIR, { recursive: true });

  const extension: ExtensionContext = await launchExtension({
    recordVideo: { dir: VIDEO_DIR, size: SIZE }
  });

  // Held outside the try so the video can be collected after the context closes;
  // Playwright only flushes the file on close.
  let panelVideo: ReturnType<Awaited<ReturnType<typeof openSidePanel>>["video"]> | undefined;

  try {
    // The same routed origin the store screenshots use: findings display the
    // frame URL they came from, and a loopback port with a random port number
    // reads as a test artefact rather than a page someone might visit.
    const fixture = await readFile(path.join(REPO_ROOT, "fixtures/malicious/hidden-instruction.html"), "utf8");
    await extension.context.route("https://example.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: fixture })
    );

    const page = await extension.context.newPage();
    await page.goto("https://example.com/blog/product-review");

    const panel = await openSidePanel(extension, page);
    panelVideo = panel.video();
    await panel.setViewportSize(SIZE);

    // Beat 1: the panel at rest. Establishes that nothing has happened yet, so
    // the findings that appear later are visibly a result of the scan.
    await panel.waitForTimeout(1200);

    // Beat 2: the scan itself, including its progress. The progress meter is
    // part of the pitch on a large page, so it is not skipped past.
    const status = await runScan(panel);
    expect(status).toContain("page findings");
    await panel.waitForTimeout(1600);

    // Beat 3: the findings behind the score.
    await clickPanelButton(panel, "Findings");
    await panel.waitForTimeout(1800);

    // Beat 4: one finding, scrolled into view and explained. This is the beat
    // that separates AgentSafe from a checker that only prints a verdict.
    await panel.evaluate(() => document.querySelector(".finding")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    await panel.waitForTimeout(2200);

    // Beat 5: the hidden content on its own, which is what a viewer came for.
    await clickPanelButton(panel, "Hidden Content");
    await panel.waitForTimeout(2400);
  } finally {
    await closeExtension(extension);
  }

  const recorded = await panelVideo?.path();
  if (!recorded) throw new Error("Playwright recorded no video for the side panel.");

  await mkdir(MEDIA, { recursive: true });
  await copyFile(recorded, TARGET);

  console.log(`\n  wrote  ${TARGET}`);
  console.log(`  next   scripts/make-gif.sh docs/media/demo.webm\n`);
});
