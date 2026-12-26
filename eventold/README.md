# EventFlow

EventFlow creates a branded registration page, QR visitor pass and check-in desk for each event. Erode GenZ Agri Expo 2027 is seeded on the first request. New installations begin with zero registrations.

## Organizer workflow

1. Sign in to the organizer dashboard and create or edit an event.
2. Set branding, dates, registration hours, duplicate rules and attendance mode. Use the form builder to edit the fields and privacy notice.
3. Publish the event and copy its registration link. Visitors can save the QR pass as a PNG or PDF, or print it.
4. Open the event's check-in desk. Use the device camera, upload a QR image, paste a pass code or search by visitor details.
5. Review attendance in the event dashboard and download the visitor report as a CSV that opens in Excel.

The seeded expo uses daily attendance in Asia/Kolkata. Single-entry mode counts the first visit across the entire event. Staff can record scans offline with the desk tab left open. Offline scans are pending until the server verifies them on reconnect. The pending queue is saved in local storage when available, with a tab-memory fallback.

## Prebuilt QR tags

The **Prebuilt QRs** page is available to owners and assigned event managers. The feature is off by default for each event.

1. Select an event, enable prebuilt QRs, and save the setting.
2. Generate up to 30,000 codes per batch (100,000 total per event). Codes start unassigned and contain only a random identifier. QR numbers are unique within an event.
3. Search or filter the inventory, select individual codes, a page, or a number range, and open **Print selected**. Print batches contain up to 500 codes. Choose QR only, Wristband, or ID card. Select A4/A3, orientation, QR size, margins, spacing, and readable numbers. The preview arranges the codes automatically. Choose **Print / Save PDF** to open a print-ready PDF in a new tab (or download it if popups are blocked). Use the PDF viewer?s print control at 100% / Actual size with matching paper.
4. At the desk, scan a visitor's registration pass or find the visitor. For a visitor without an assigned tag, attendance waits while staff scan the physical preprinted QR. The camera, image upload, or code entry can supply the second scan. **Link tag & check in** commits the mapping and attendance together.
5. Later scans of either the original visitor pass or the assigned tag use the same visitor record and attendance rules. A repeat check-in never consumes another tag. The result includes a QR reprint option.

Assignment requires a connection. Offline scans remain pending; after reconnect, a visitor without a tag must complete the linking step. Assigned tags continue to work when the feature is disabled. Only unused tags can be voided. Deleting a visitor voids their tag permanently instead of making it available for reuse.

Print-request counts track preparation of print-ready PDFs, not successful physical printing. Handtag codes resolve through authorized staff check-in and approved exhibitor scanning; they are not public visitor-detail links.

### Download complete QR batches

Use **Full export** to select a generation batch or all generation batches, then **Download full batch ZIP**. This includes all non-void codes in that scope, independently of table filters and checkboxes. The designer previews the first 50 codes; **Download full ZIP** exports the complete scope, including a 30,000-code batch, in one download.

Choose approximately 500, 1,000, 2,500, or 5,000 codes per PDF. Splits occur on full-sheet boundaries so intermediate PDFs do not waste partial sheets. The ZIP contains numbered PDFs, a CSV manifest mapping QR numbers to PDF/page, and print instructions. Existing tokens are reused. Codes generated after the export is opened are excluded; reopen the export to include them. Voided codes are skipped, and print validation stops the export if a prepared part contains a newly voided code.

Keep the tab open while progress runs; **Cancel export** stops preparation. This is a browser export, not a durable background job. Already prepared parts may increment print-request counts even if cancellation or a later error prevents the ZIP download. Exporting again never creates new QR codes. The browser holds finished PDF bytes until packaging; exports above approximately 500 MB stop with a suggestion to export individual generation batches. Small selections and desk reprints retain their 500-code limit.

### Wristband and ID-card designs

In the print designer, choose **Wristband** or **ID card**, then enter the physical width and height in millimetres. Upload PNG, JPG, or WebP artwork (up to 12 MB and 30 million pixels). Fit preserves the entire image; Fill crops it to the design proportions. Uploaded artwork is optimized to fit the saved-template size limit, and the editor shows the resulting pixel dimensions and approximate print DPI.

Drag the QR over the design, enter its left/top coordinates, or focus it and use the arrow keys (Shift moves 5 mm). The QR and optional readable number must fit fully within the design. QR size includes the white scanning border. Optional cutting guides mark each item's edges. **Rotate items for best fit** automatically rotates whole designs by 90 degrees when that fits more items on the selected sheet.

Owners and assigned event managers can **Save design for event**, with one saved layout per format. Artwork and settings are stored in the event's database, so S3 is not required. Desk staff can load and print saved layouts without modifying the shared template. The most recently saved design opens by default. Concurrent changes are detected; reload the saved designs to resolve a conflict. The print-ready PDF embeds artwork once and draws QR graphics as vectors. It uses the preview layout coordinates directly, with one PDF page per sheet, so HTML print pagination cannot split bands across pages. It does not depend on browser background-graphics settings.

The sheet grid is centered within the margins by default. Turn off **Center grid on sheet** for top-left placement. Enable **Separate edge margins and spacing** to calibrate each edge and the horizontal/vertical gaps independently. A5 and Custom paper are also available; custom dimensions are entered before applying orientation. Corner crop marks and cutting guides are independent options. Partial final sheets keep the same positions as full sheets.

**Best fit — keep size** compares both paper orientations and uniform item rotation while preserving the entered dimensions. **Best fit — adjust size** also scales the design and QR down to maximize the grid count, respecting the chosen minimum QR size (12 mm or larger). Among equally dense layouts it keeps the largest design. Margins, spacing, paper size and readable-number height are preserved. The preview reports actual printed dimensions; **Undo best fit** restores the previous settings. This optimizes uniform grids, not mixed-orientation nesting.

Use **Test sheet with sample QRs** to print a full sheet without consuming codes or increasing print-request counts. These sample codes cannot check in visitors. For compact bands, QR size can be as small as 12 mm; print a proof at actual size and check scanning on the intended devices before printing a batch. The summary reports sheet utilization and the number of items on the final sheet.

Apply `drizzle/0005_prebuilt_qrs.sql` and `drizzle/0006_qr_print_templates.sql` before deploying this version to an existing D1 database. Local SQLite and the Turso adapter apply numbered migrations on startup. S3 event-data snapshots include QR inventory, print records, and saved designs.

## Exhibitors

The teammate archive comparison and integration scope are recorded in [docs/teammate-comparison.md](docs/teammate-comparison.md).

Owners and assigned event managers can open **Exhibitors** for an event, enable registrations, customize the application fields and privacy notice, and copy `/exhibit/<event-slug>`. Exhibitors are off by default. Name, business name, and email remain required; username and consent are collected separately.

Applications require approval by default. Managers can approve, reject, or suspend an application and assign its stall and rental dates. Approved bookings for the same stall cannot overlap. The contact-sharing setting is off by default.

New applicants receive an emailed, single-use password setup link valid for 24 hours. Passwords are never emailed. Existing accounts can apply to additional events using their same email and username. The portal at `/exhibitor` provides event selection, application status, stall information, visitor counts, a searchable visitor table, and camera, image-upload, or manual QR scanning. Password changes send an email notification and sign out other sessions. Password recovery uses another single-use link.

A stall scan requires an approved application, an enabled event, an assigned stall, valid event and rental dates, entrance attendance, and visitor consent. Original visitor passes and assigned prebuilt tags both work. Repeat scans count once per visitor per stall per day. Exhibitors can see only their own stall visits. Email and phone are shown only when the event enables contact sharing and the visitor explicitly consents to it when scanned. Disabling contact sharing hides these details again.

Filter the stall visitor table by name and an inclusive IST date range, then download the filtered CSV. Exports include up to 100,000 visits and follow the same contact-sharing permissions as the table. Dashboard totals remain all-time totals, with a separate count for today.

Email uses the configured SMTP mailer or Resend provider. The application remains saved if sending fails, and the manager can retry the setup email. Check provider delivery logs to confirm actual inbox delivery. Setup and recovery requests are rate limited.

Apply `drizzle/0007_exhibitors.sql` to existing D1 installations before deployment. SQLite and Turso apply it on startup. Event-data backups include exhibitor accounts, applications, visits, and email status; active sessions and setup tokens are excluded.

## Development

Node.js 24 or later is required.

```sh
npm ci
npm run dev
npm run build
npm test
```

Development uses SQLite at `.local/eventflow.sqlite`, applying numbered SQL migrations in order. The development server simulates a local organizer. The deployment bundle does not include its simulated identity.

## Deployment

The build produces an ES module Worker in `dist/server/index.js`. Publish it through Sites with `.openai/hosting.json`, the `drizzle/` migrations, and the `DB` D1 binding. Configure `EVENTFLOW_OWNER_EMAIL` with the signed-in Sites owner's email. Production identity comes from the Sites sign-in layer. After the initial setup, the organizer can issue expiring, single-use invitations for event managers and check-in desk staff. Invitations grant access only to assigned events.

The registration and pass routes need anonymous Site access for links to work for the public. Admin and check-in APIs require an authorized account. A QR contains an unguessable token. The token grants access to the named pass, so visitors should keep their passes private.

Keep a backup of the D1 database according to your hosting recovery policy, and verify migrations against staging before publishing changes. After a release, test publishing a separate test event, visitor registration, QR check-in and duplicate handling before opening an event to traffic.

### Pass delivery

EventFlow emails a PDF visitor pass automatically after a registration with an email address when the Resend settings are present. The confirmation screen shows email status, and the visitor can download or print the pass immediately. A failed email leaves the registration and QR pass valid. Visitors can retry delivery from their pass page.

Verify the sender domain in Resend. In the EventFlow Site settings, add `RESEND_API_KEY` as a secret and `EMAIL_FROM` as a sender address on that domain. Publish the Site to apply the environment change. EventFlow's Settings page reports whether the two values are configured. Resend acceptance confirms submission to the provider. Use the Resend activity log to check inbox delivery or bounces.

To enable WhatsApp, configure `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, and an approved `WHATSAPP_TEMPLATE` with one body parameter for the pass link. Set the language and Graph API version for your template as needed. Review the event privacy notice and provider opt-in requirements before enabling delivery.
