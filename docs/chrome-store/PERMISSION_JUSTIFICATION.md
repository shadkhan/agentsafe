# Chrome Web Store Permission Justification

The canonical description of what AgentSafe requests and why. This is the text
to paste into the Developer Dashboard's per-permission justification fields, and
the file to correct first if the manifest changes.

It replaces three earlier copies of this document, which had drifted far enough
apart that one still claimed a permission the extension no longer requests.
`docs/chrome-store/CHROME_PUBLISHING_FORM_DETAILS.md` links here rather than
restating any of it.

Verify against the shipping manifest before submitting:

```bash
cat apps/extension/.output/chrome-mv3/manifest.json
```

## Required Permissions

| Permission | Justification |
| --- | --- |
| `activeTab` | Inspects only the active page, and only after the user requests a scan or a page action. |
| `sidePanel` | Displays scan status, findings, explanations, settings, and export actions in Chrome's side panel. |
| `storage` | Stores local user settings: scan mode, sensitivity, enabled rule categories, domain and phrase allowlists, scoped exceptions, and auto-scan and badge preferences. |
| `scripting` | Runs user-triggered page extraction, highlight, reveal, and cleanup scripts on the active tab and its frames. |
| `tabs` | Reads the active tab's URL and title for scan context, per-tab cached results, badge updates, and per-site optional permission prompts. Needed because Chrome expires `activeTab` when the user changes tabs while the side panel stays open. |

## Host Permissions

AgentSafe declares **no static host permissions** and makes no background
network requests of its own.

| Optional host access | When it is requested |
| --- | --- |
| `http://*/*`, `https://*/*` | Per site, from the Scan action, only when Chrome has denied active-tab script access — typically when the side panel stayed open while the user changed tabs. |

Optional host access is never requested at install time and is never used for
background scanning.

## Permissions Not Requested

`downloads` is deliberately absent. Markdown and JSON reports save through an
anchor element in the extension page, which an extension page can already do.
Requesting it would have added a line to the install prompt and a question at
review for no capability the extension lacks.

## Notes For Reviewers

The scan Worker and the Rust/WASM scanner are packaged with the extension. No
remote code is loaded or executed, and no page content is sent to the developer,
third parties, analytics services, telemetry systems, or external AI APIs.

If a reviewer asks why `scripting` injects into all frames: prompt-injection
content is routinely placed in an embedded frame precisely because a
top-frame-only scanner will not see it. Chrome still withholds frames whose
origin the user has not granted, and the extension reports how many frames it
actually covered, so the gap is visible rather than silent.

The experimental WebMCP Security Scanner uses the same active-page access path to
passively inspect tool metadata exposed by the page. It adds no new required host
permissions and never executes, intercepts, or blocks WebMCP tools.
