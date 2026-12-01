# EventFlow

EventFlow creates a branded registration page, QR visitor pass and check-in desk for each event. Erode GenZ Agri Expo 2027 is seeded on the first request. New installations begin with zero registrations.

## Organizer workflow

1. Sign in to the organizer dashboard and create or edit an event.
2. Set branding, dates, registration hours, duplicate rules and attendance mode. Use the form builder to edit the fields and privacy notice.
3. Publish the event and copy its registration link. Visitors can save the QR pass as a PNG or PDF, or print it.
4. Open the event's check-in desk. Use the device camera, upload a QR image, paste a pass code or search by visitor details.
5. Review attendance in the event dashboard and download the visitor report as a CSV that opens in Excel.

The seeded expo uses daily attendance in Asia/Kolkata. Single-entry mode counts the first visit across the entire event. Staff can record scans offline with the desk tab left open. Offline scans are pending until the server verifies them on reconnect. The pending queue is held in tab memory.

## Development

Node.js 24 or later is required.

```sh
npm ci
npm run dev
npm run build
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
