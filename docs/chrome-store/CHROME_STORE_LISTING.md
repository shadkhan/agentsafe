# Chrome Store Listing

The canonical listing copy. This is the text to paste into the Developer
Dashboard's listing fields.

It merges two earlier copies of this document: one carried the long description
and the other the required statements, so neither was complete on its own.
`docs/chrome-store/CHROME_PUBLISHING_FORM_DETAILS.md` links here rather than
restating any of it.

## Fields

| Field | Value |
| --- | --- |
| Primary title | AgentSafe - Prompt Injection Detector |
| Short name | AgentSafe |
| Short description | Detect hidden AI instructions and copy sanitized webpage content safely. |
| Category | Productivity |
| Language | English |

## Detailed Description

Paste this into the detailed description field:

```text
AgentSafe scans the current webpage for content that may manipulate AI agents, browser assistants, web-to-LLM pipelines, or people copying page content into an LLM.

It highlights suspicious hidden text, Unicode controls, instruction-like phrases, suspicious metadata, HTML comments, delimiter blocks, and encoded instructions.

AgentSafe is local-only. It uses no external servers, collects no data, has no telemetry, and does not call remote AI APIs. Scanning, scoring, sanitizing, and report export happen inside the browser extension.

Key features:
- User-triggered page scanning
- Quick, standard, and deep scan modes
- Hidden text and metadata detection
- Unicode and encoded-content checks
- Confidence, severity, evidence, and selector details
- Finding explanations with possible impact and recommended action
- Highlight and reveal tools for page review
- Sanitized Markdown and JSON report export
- Local settings and scoped exceptions

AgentSafe also includes an experimental WebMCP Security Scanner for supported Chrome testing environments. It passively reviews WebMCP tool metadata exposed by the active page and does not execute, intercept, or block WebMCP tools.

Detection is advisory, not a guarantee of safety. AgentSafe can miss attacks and can flag benign content, so users should review the evidence before relying on any result.
```

## Required Statements

Claims the listing must keep making, because each one is either a policy
commitment or a limit a user needs to know before trusting a result:

- Local-only scanning.
- Rust/WASM scanning runs from packaged extension assets, not remote code.
- No external servers.
- No data collection.
- Open-source implementation.
- Detection is advisory and not a guarantee of safety.
- Large-page scans are bounded and may report partial status when configured limits are reached.
- Experimental WebMCP review is passive, browser-support-dependent, and does not execute, intercept, or block tools.

## Single Purpose

Paste this into the Privacy Practices tab's single-purpose field:

```text
AgentSafe helps users inspect the active webpage for hidden, encoded, obfuscated, metadata-based, or instruction-like content that may affect AI agents and web-to-LLM workflows, then lets them review findings and export sanitized content locally.
```
