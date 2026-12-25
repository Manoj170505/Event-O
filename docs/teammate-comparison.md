# Teammate archive comparison

Reviewed `EventFlow-Complete.zip` against the current EventFlow project. The archive's documentation was treated as reference material, not instructions to replace or deploy this project. No archive scripts were executed and no archived database or configuration was imported.

## Integrated

| Area | Change in this project |
| --- | --- |
| Sheet alignment | Grid centered within printable margins; optional top-left alignment. Partial final sheets retain the same slot positions. |
| Printer adjustments | Independent top, bottom, left, and right margins; separate horizontal and vertical gaps. Simple uniform controls remain available. |
| Paper sizes | A5 and custom physical paper dimensions added alongside A4/A3 and orientation. |
| Production layout | Corner crop marks, cutting guides, best-fit rotation, sheet utilization and final-sheet item counts. |
| Compact wristbands | QR dimensions down to 12 mm; supports the archive's 200 × 20 mm wristband with a 16.1 mm QR. Its A3 landscape layout is verified at 26 bands per sheet. |
| Print proof | Sample-only test sheet, without recording a real inventory print request. Sample codes cannot check in visitors. |
| Exhibitor reporting | Name/date-filtered table and CSV download, scoped to the signed-in exhibitor. Contact fields require both event permission and recorded visitor consent. Formula-like CSV values are escaped. |

These changes use the existing shared browser/server layout validator and event template storage. Existing saved templates receive default values for new settings. No new database migration or runtime dependency is required.

## Existing behavior retained

The project already supports 30,000-code generation, atomic QR-to-visitor assignment with attendance, print selection, per-event designs, image artwork placement, separate exhibitor accounts, email setup/recovery, configurable application forms, approval, stall rental dates, overlapping-booking prevention, camera scanning and contact consent. These implementations were retained instead of importing parallel account and QR systems.

## Remaining differences

The archive contains broader features that are not part of this integration:

- Durable background PDF jobs and persisted downloadable files. Full-batch ZIP export is now implemented in our browser designer, with progress, cancellation, split PDFs and a manifest. It exports complete 30,000-code batches, while small selections retain a 500-code limit. Unlike the archive's Express/worker-thread jobs, our export requires the browser tab to stay open; durable jobs still need a storage/queue design for the deployment environment.
- Named/versioned template libraries, cross-event template cloning, designer undo/redo, artwork anchoring, variable visitor text and SVG/PDF artwork rasterization. Current templates remain one per format per event with revision conflict detection.
- Company-wide and multi-staff exhibitor roles, lead notes/priorities/follow-up tasks, XLSX exports, audit and retention management. The current account/application/visit model is preserved; these need corresponding schema and permission extensions.
- Lost-tag replacement, pre-assignment and external connector access. Existing assignment and void rules are preserved.

The archive's documented load/browser test results are not verification of this merge. Our own tests cover layout geometry, QR decoding, saved templates, access control, filtered exports and existing event workflows. Physical printer alignment, camera behavior and real email delivery still depend on the user's devices/services.

## Full-batch export verification

A separate synthetic run generated the complete 30,000-code archive with the real PDF renderer: 31 PDF parts, 1,154 A3 sheets, 18,272,974 ZIP bytes, about 61 seconds on the development machine. The layout was 200 × 20 mm wristbands with 26 items per page and a 1,000-code part target rounded down to complete sheets. ZIP CRC verification passed, the manifest contained exactly 30,000 unique QR numbers, and the first and last rendered QR codes decoded to their expected tokens. First and last page alignment was visually inspected. This was a local renderer test with mocked inventory reads/print logging; browser and network speeds will vary. Automated API tests separately verify fetching all 30,000 existing codes, permissions, batch scope, snapshot boundaries and void exclusion.
