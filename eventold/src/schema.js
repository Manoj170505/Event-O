export const DEFAULT_FIELDS = [
  { key: 'name', label: 'Full name', type: 'text', required: true, options: [] },
  { key: 'mobile', label: 'Mobile number', type: 'tel', required: true, options: [] },
  { key: 'whatsapp', label: 'WhatsApp number', type: 'tel', required: true, options: [] },
  { key: 'email', label: 'Email address', type: 'email', required: true, options: [] },
  { key: 'organization', label: 'Organization / Company', type: 'text', required: false, options: [] },
  { key: 'category', label: 'Visitor category', type: 'select', required: false,
    options: ['Farmer', 'Business visitor', 'Student', 'Researcher', 'General visitor', 'Other'] },
  { key: 'city', label: 'City / District', type: 'text', required: false, options: [] },
];

export const DEFAULT_PRIVACY =
  'Your details are used to issue your visitor pass and manage attendance at this event. Your pass QR code contains a random token.';

export const DEFAULT_EXHIBITOR_FIELDS = [
  { key: 'name', label: 'Contact name', type: 'text', required: true, options: [] },
  { key: 'organization', label: 'Business name', type: 'text', required: true, options: [] },
  { key: 'email', label: 'Account email', type: 'email', required: true, options: [] },
  { key: 'mobile', label: 'Mobile number', type: 'tel', required: true, options: [] },
  { key: 'description', label: 'Products or services', type: 'textarea', required: false, options: [] },
];

export const EVENT_DEFAULTS = {
  prebuiltQrEnabled: false,
  exhibitorsEnabled: false,
  exhibitorApprovalRequired: true,
  exhibitorShareContacts: false,
  exhibitorFields: DEFAULT_EXHIBITOR_FIELDS,
  exhibitorPrivacy: 'Your details are used to manage your exhibitor application, stall assignment and portal access. Only scan visitors who agree to share their details with your stall.',
  tagline: '',
  description: '',
  venue: '',
  address: '',
  website: '',
  phone: '',
  phone2: '',
  logo: '',
  banner: '',
  color: '#11814c',
  attendanceMode: 'daily',
  fields: DEFAULT_FIELDS,
  privacy: DEFAULT_PRIVACY,
  registrationOpens: '',
  registrationCloses: '',
  duplicateRule: 'mobile',
  emailPassEnabled: true,
  whatsappPassEnabled: true,
  emailGreeting: 'Hi {name},\n\nThank you for registering for {event}. Your registration is confirmed!\n\nVisitor ID: {id}\nDates: {dates}\nVenue: {venue}\n\nYour printable QR visitor pass is attached as a PDF. Please show the QR code at the registration desk.',
};

const firstEvent = {
  id: 'genz-agri-expo-2027',
  slug: 'genz-agri-expo-2027',
  name: 'Erode GENZ Agri Expo 2027',
  status: 'published',
  startsOn: '2026-12-31',
  endsOn: '2027-01-03',
  settings: {
    ...EVENT_DEFAULTS,
    tagline: 'Growing a better tomorrow.',
    description: 'Four days of ideas, innovation and opportunity. Meet the people and technology shaping the future of agriculture, right here in Erode.',
    venue: 'Texvalley, Erode',
    address: 'Texvalley, Erode, Tamil Nadu, India',
    website: 'https://www.genzagriexpo.com/',
    phone: '+91 73057 19636',
    phone2: '+91 73057 49636',
    logo: '/assets/expo-logo.webp',
    banner: '/assets/expo-hero.webp',
    color: '#197243',
  },
};

const initialized = new WeakMap();

export function seedDatabase(db) {
  let initialization = initialized.get(db);
  if (!initialization) {
    initialization = seedFirstEvent(db).catch((error) => {
      initialized.delete(db);
      throw error;
    });
    initialized.set(db, initialization);
  }
  return initialization;
}

async function seedFirstEvent(db) {
  const key = 'seed_first_expo';
  const seeded = await db.prepare('SELECT 1 FROM app_flags WHERE key = ?').bind(key).first();
  if (seeded) return;

  const event = firstEvent;
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(`
      INSERT OR IGNORE INTO events (id, slug, name, status, starts_on, ends_on, settings, created_at, updated_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM app_flags WHERE key = ?)
    `).bind(event.id, event.slug, event.name, event.status, event.startsOn, event.endsOn, JSON.stringify(event.settings), now, now, key),
    db.prepare('INSERT OR IGNORE INTO app_flags (key) VALUES (?)').bind(key),
  ]);
}
