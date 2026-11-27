const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'eventora_super_secret_mvp_key_2026';
const DB_FILE = path.join(__dirname, 'eventora.db');

app.use(cors());
app.use(express.json());

let db;

function saveDb() {
  if (!db) return;
  const data = db.export();
  fs.writeFileSync(DB_FILE, Buffer.from(data));
}

function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function runSql(sql, params = []) {
  db.run(sql, params);
  saveDb();
}

// Financial Calculation Engine (Server-side source of truth)
function calculateBookingFinancials({
  guestCount,
  venueRentalFee = 0,
  sellingPricePerGuest = 0,
  foodCostPerGuest = 0,
  otherExpenses = 0,
  advancePaid = 0,
}) {
  const guests = Math.max(0, Number(guestCount) || 0);
  const rental = Number(venueRentalFee) || 0;
  const pricePerGuest = Number(sellingPricePerGuest) || 0;
  const costPerGuest = Number(foodCostPerGuest) || 0;
  const fixedExp = Number(otherExpenses) || 0;
  const advance = Number(advancePaid) || 0;

  const cateringRevenue = guests * pricePerGuest;
  const totalRevenue = rental + cateringRevenue;
  const foodExpenses = guests * costPerGuest;
  const totalExpenses = foodExpenses + fixedExp;
  const profit = totalRevenue - totalExpenses;
  const profitMargin = totalRevenue > 0 ? (profit / totalRevenue) * 100 : 0;
  const remainingPayment = Math.max(0, totalRevenue - advance);

  return {
    guestCount: guests,
    venueRentalFee: rental,
    sellingPricePerGuest: pricePerGuest,
    foodCostPerGuest: costPerGuest,
    cateringRevenue,
    totalRevenue,
    foodExpenses,
    otherExpenses: fixedExp,
    totalExpenses,
    profit,
    profitMargin,
    advancePaid: advance,
    remainingPayment,
  };
}

async function initDatabase() {
  const SQL = await initSqlJs();
  if (fs.existsSync(DB_FILE)) {
    const fileBuffer = fs.readFileSync(DB_FILE);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      businessName TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      passwordHash TEXT NOT NULL,
      role TEXT NOT NULL,
      isDemoAccount INTEGER DEFAULT 0,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS venues (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      capacity INTEGER NOT NULL,
      baseRate REAL NOT NULL,
      amenities TEXT NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      ownerId TEXT NOT NULL,
      isDemo INTEGER DEFAULT 0,
      customerName TEXT NOT NULL,
      customerPhone TEXT,
      customerEmail TEXT,
      eventType TEXT NOT NULL,
      venueId TEXT NOT NULL,
      venueName TEXT NOT NULL,
      timeSlot TEXT NOT NULL,
      bookingDate TEXT NOT NULL,
      eventDate TEXT NOT NULL,
      status TEXT NOT NULL,
      guestCount INTEGER NOT NULL,
      venueRentalFee REAL NOT NULL,
      sellingPricePerGuest REAL NOT NULL,
      foodCostPerGuest REAL NOT NULL,
      otherExpenses REAL NOT NULL,
      advancePaid REAL NOT NULL,
      totalRevenue REAL NOT NULL,
      foodExpenses REAL NOT NULL,
      totalExpenses REAL NOT NULL,
      profit REAL NOT NULL,
      profitMargin REAL NOT NULL,
      remainingPayment REAL NOT NULL,
      originalSnapshot TEXT NOT NULL,
      assignedVendors TEXT NOT NULL,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS booking_change_history (
      id TEXT PRIMARY KEY,
      ownerId TEXT NOT NULL,
      bookingId TEXT NOT NULL,
      customerName TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      previousGuests INTEGER NOT NULL,
      newGuests INTEGER NOT NULL,
      previousProfit REAL NOT NULL,
      newProfit REAL NOT NULL,
      reason TEXT NOT NULL,
      isDemo INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS catering_orders (
      id TEXT PRIMARY KEY,
      ownerId TEXT NOT NULL,
      isDemo INTEGER DEFAULT 0,
      eventName TEXT NOT NULL,
      clientName TEXT NOT NULL,
      venueName TEXT,
      eventDate TEXT NOT NULL,
      originalGuests INTEGER NOT NULL,
      guestCount INTEGER NOT NULL,
      menuName TEXT,
      sellingPricePerGuest REAL NOT NULL,
      foodCostPerGuest REAL NOT NULL,
      transportCost REAL DEFAULT 0,
      labourCost REAL DEFAULT 0,
      equipmentCost REAL DEFAULT 0,
      otherCost REAL DEFAULT 0,
      status TEXT NOT NULL,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id TEXT PRIMARY KEY,
      ownerId TEXT NOT NULL,
      isDemo INTEGER DEFAULT 0,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      sellingPricePerGuest REAL NOT NULL,
      foodCostPerGuest REAL NOT NULL,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS ingredients (
      id TEXT PRIMARY KEY,
      ownerId TEXT NOT NULL,
      isDemo INTEGER DEFAULT 0,
      name TEXT NOT NULL,
      availableQty REAL NOT NULL,
      unit TEXT NOT NULL,
      minStock REAL NOT NULL,
      purchasePrice REAL NOT NULL,
      perGuestUsage REAL DEFAULT 0.15
    );

    CREATE TABLE IF NOT EXISTS vendors (
      id TEXT PRIMARY KEY,
      ownerId TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      contactPerson TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT,
      rateInfo TEXT,
      rating REAL DEFAULT 4.5,
      shortlisted INTEGER DEFAULT 0,
      isSample INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS maintenance_tasks (
      id TEXT PRIMARY KEY,
      ownerId TEXT NOT NULL,
      isDemo INTEGER DEFAULT 0,
      venueId TEXT NOT NULL,
      venueName TEXT NOT NULL,
      category TEXT NOT NULL,
      vendorId TEXT,
      vendorName TEXT,
      scheduledDate TEXT,
      deadline TEXT NOT NULL,
      estimatedCost REAL NOT NULL,
      status TEXT NOT NULL,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS event_tasks (
      id TEXT PRIMARY KEY,
      ownerId TEXT NOT NULL,
      isDemo INTEGER DEFAULT 0,
      bookingId TEXT,
      eventName TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      dueDate TEXT,
      priority TEXT NOT NULL,
      completed INTEGER DEFAULT 0,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS customer_requests (
      id TEXT PRIMARY KEY,
      referenceNumber TEXT UNIQUE NOT NULL,
      venueId TEXT NOT NULL,
      venueName TEXT NOT NULL,
      eventDate TEXT NOT NULL,
      timeSlot TEXT NOT NULL,
      guestCount INTEGER NOT NULL,
      eventType TEXT NOT NULL,
      customerName TEXT NOT NULL,
      customerEmail TEXT NOT NULL,
      customerPhone TEXT NOT NULL,
      notes TEXT,
      status TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );
  `);

  // Seed default venues if empty
  const existingVenues = queryAll('SELECT id FROM venues');
  if (existingVenues.length === 0) {
    const defaultVenues = [
      ['venue-grand-ballroom', 'The Sovereign Grand Ballroom', 'Banquet Hall', 450, 4500, JSON.stringify(['Crystal Chandeliers', 'Bridal Suite', 'Acoustic Wall Panels', 'Valet Access']), 'Column-free luxury indoor banquet hall ideal for weddings, galas, and corporate summits.'],
      ['venue-emerald-garden', 'Emerald Pavilion & Lawn', 'Garden', 600, 5200, JSON.stringify(['Manicured Botanical Lawn', 'Covered Glass Gazebo', 'Outdoor Bar Deck', 'Ambient Path Lighting']), 'Expansive open-air garden estate surrounded by heritage palms and evening fountain displays.'],
      ['venue-aurelia-hall', 'Aurelia Executive Hall', 'Banquet Hall', 200, 2400, JSON.stringify(['Built-in Stage', '4K Projection Rig', 'Private Lounge', 'Dedicated Prep Kitchen']), 'Intimate mid-sized banquet hall tailored for milestone receptions, engagements, and conferences.'],
    ];
    for (const v of defaultVenues) {
      db.run('INSERT INTO venues (id, name, type, capacity, baseRate, amenities, description) VALUES (?, ?, ?, ?, ?, ?, ?)', v);
    }
  }

  // Seed 3 Examiner Demo Accounts (Start 100% empty of bookings/revenues/inventory)
  const demoUsers = [
    ['demo-owner-01', 'Banquet Owner Demo', 'Sovereign Estate & Banquets', 'owner.demo@eventora.app', 'demo123', 'owner'],
    ['demo-catering-01', 'Catering Manager Demo', 'Gourmet Heritage Kitchens', 'catering.demo@eventora.app', 'demo123', 'catering'],
    ['demo-manager-01', 'Event Manager Demo', 'Apex Event Production', 'manager.demo@eventora.app', 'demo123', 'manager'],
  ];
  for (const [id, name, bName, email, pass, role] of demoUsers) {
    const exists = queryOne('SELECT id FROM users WHERE id = ?', [id]);
    if (!exists) {
      const hash = bcrypt.hashSync(pass, 10);
      db.run(
        'INSERT INTO users (id, name, businessName, email, passwordHash, role, isDemoAccount, createdAt) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
        [id, name, bName, email, hash, role, new Date().toISOString()]
      );
      seedSampleVendorsForUser(id);
    }
  }

  saveDb();
}

function seedSampleVendorsForUser(userId) {
  const samples = [
    ['Royal Heritage Catering Co.', 'Catering services', 'Vikram Rathore', '+91 98290 11223', 'events@royalheritage.example', '₹42 / guest', 4.9, 1],
    ['Pulse Acoustic & DJ Collective', 'DJ services', 'Marcus Vance', '+91 98290 44556', 'bookings@pulsedj.example', '₹1,200 / event', 4.8, 1],
    ['Lumiere Architectural Lighting', 'Lighting providers', 'Elena Rostova', '+91 98290 77889', 'studio@lumierelight.example', '₹950 / setup', 4.7, 0],
    ['Botanica & Silk Event Decor', 'Decoration providers', 'Sophia Chen', '+91 98290 33221', 'design@botanicadecor.example', '₹2,400 / package', 4.9, 1],
    ['Apex Sound & Line-Array Systems', 'Sound and microphone providers', 'David Miller', '+91 98290 66554', 'tech@apexsound.example', '₹750 / event', 4.6, 0],
    ['Pristine Venue Care & Sanitation', 'Cleaning services', 'Maria Gomez', '+91 98290 99887', 'dispatch@pristinecare.example', '₹450 / shift', 4.8, 0],
  ];
  samples.forEach((s, idx) => {
    db.run(
      'INSERT INTO vendors (id, ownerId, name, category, contactPerson, phone, email, rateInfo, rating, shortlisted, isSample) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
      [`sample-v-${userId}-${idx + 1}`, userId, ...s]
    );
  });
}

// Auth Middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Authentication token required.' });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token.' });
    req.user = user;
    next();
  });
}

// ============================================================================
// AUTHENTICATION ROUTES
// ============================================================================
app.post('/api/auth/register', (req, res) => {
  const { name, businessName, email, password, role } = req.body;
  if (!name || !email || !password || !role) {
    return res.status(400).json({ error: 'All required fields must be filled.' });
  }
  const normEmail = email.trim().toLowerCase();
  const existing = queryOne('SELECT id FROM users WHERE email = ?', [normEmail]);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const id = `user-${Date.now()}`;
  const passwordHash = bcrypt.hashSync(password, 10);
  const bName = (businessName || `${name.trim()}'s Enterprise`).trim();

  runSql(
    'INSERT INTO users (id, name, businessName, email, passwordHash, role, isDemoAccount, createdAt) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
    [id, name.trim(), bName, normEmail, passwordHash, role, new Date().toISOString()]
  );
  seedSampleVendorsForUser(id);
  saveDb();

  const userPayload = { id, name: name.trim(), businessName: bName, email: normEmail, role, isDemoAccount: false };
  const token = jwt.sign(userPayload, JWT_SECRET, { expiresIn: '7d' });
  res.status(201).json({ token, user: userPayload });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password, role } = req.body;
  const normEmail = (email || '').trim().toLowerCase();
  const user = queryOne('SELECT * FROM users WHERE email = ?', [normEmail]);
  if (!user || !bcrypt.compareSync(password || '', user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  if (role && user.role !== role) {
    return res.status(403).json({ error: `Account is registered under role '${user.role}'. Please select the matching role tab.` });
  }

  const userPayload = {
    id: user.id,
    name: user.name,
    businessName: user.businessName,
    email: user.email,
    role: user.role,
    isDemoAccount: Boolean(user.isDemoAccount),
  };
  const token = jwt.sign(userPayload, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: userPayload });
});

app.patch('/api/auth/profile', authenticateToken, (req, res) => {
  const { name, businessName } = req.body;
  runSql('UPDATE users SET name = ?, businessName = ? WHERE id = ?', [name, businessName, req.user.id]);
  const updated = queryOne('SELECT id, name, businessName, email, role, isDemoAccount FROM users WHERE id = ?', [req.user.id]);
  res.json({ user: { ...updated, isDemoAccount: Boolean(updated.isDemoAccount) } });
});

// ============================================================================
// PUBLIC CUSTOMER PORTAL ROUTES (No Auth Required)
// ============================================================================
app.get('/api/public/venues', (req, res) => {
  const venues = queryAll('SELECT * FROM venues').map((v) => ({
    ...v,
    amenities: JSON.parse(v.amenities || '[]'),
  }));
  res.json(venues);
});

app.post('/api/public/requests', (req, res) => {
  const { venueId, venueName, eventDate, timeSlot, guestCount, eventType, customerName, customerEmail, customerPhone, notes } = req.body;
  if (!venueId || !eventDate || !customerName || !customerPhone) {
    return res.status(400).json({ error: 'Venue, event date, name, and phone are required.' });
  }
  const id = `req-${Date.now()}`;
  const referenceNumber = `EVT-${Math.floor(100000 + Math.random() * 900000)}`;
  const createdAt = new Date().toISOString();

  runSql(
    'INSERT INTO customer_requests (id, referenceNumber, venueId, venueName, eventDate, timeSlot, guestCount, eventType, customerName, customerEmail, customerPhone, notes, status, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [id, referenceNumber, venueId, venueName, eventDate, timeSlot || 'Evening (6:00 PM - 12:00 AM)', Number(guestCount) || 100, eventType || 'Wedding Reception', customerName, customerEmail || '', customerPhone, notes || '', 'New Inquiry', createdAt]
  );

  res.status(201).json({
    id,
    referenceNumber,
    venueId,
    venueName,
    eventDate,
    timeSlot,
    guestCount: Number(guestCount),
    eventType,
    customerName,
    customerEmail,
    customerPhone,
    notes,
    status: 'New Inquiry',
    createdAt,
  });
});

// ============================================================================
// WORKSPACE AGGREGATE HYDRATION ROUTE
// ============================================================================
app.get('/api/workspace', authenticateToken, (req, res) => {
  const uid = req.user.id;
  const venues = queryAll('SELECT * FROM venues').map((v) => ({ ...v, amenities: JSON.parse(v.amenities || '[]') }));
  const bookings = queryAll('SELECT * FROM bookings WHERE ownerId = ? ORDER BY eventDate DESC', [uid]).map((b) => ({
    ...b,
    isDemo: Boolean(b.isDemo),
    originalSnapshot: JSON.parse(b.originalSnapshot || '{}'),
    assignedVendors: JSON.parse(b.assignedVendors || '[]'),
  }));
  const bookingChangeHistory = queryAll('SELECT * FROM booking_change_history WHERE ownerId = ? ORDER BY rowid DESC', [uid]).map((h) => ({ ...h, isDemo: Boolean(h.isDemo) }));
  const cateringOrders = queryAll('SELECT * FROM catering_orders WHERE ownerId = ? ORDER BY eventDate DESC', [uid]).map((o) => ({ ...o, isDemo: Boolean(o.isDemo) }));
  const menuItems = queryAll('SELECT * FROM menu_items WHERE ownerId = ?', [uid]).map((m) => ({ ...m, isDemo: Boolean(m.isDemo) }));
  const ingredients = queryAll('SELECT * FROM ingredients WHERE ownerId = ?', [uid]).map((i) => ({ ...i, isDemo: Boolean(i.isDemo) }));
  const vendors = queryAll('SELECT * FROM vendors WHERE ownerId = ?', [uid]).map((v) => ({ ...v, shortlisted: Boolean(v.shortlisted), isSample: Boolean(v.isSample) }));
  const maintenanceTasks = queryAll('SELECT * FROM maintenance_tasks WHERE ownerId = ?', [uid]).map((t) => ({ ...t, isDemo: Boolean(t.isDemo) }));
  const eventTasks = queryAll('SELECT * FROM event_tasks WHERE ownerId = ? ORDER BY rowid DESC', [uid]).map((t) => ({ ...t, completed: Boolean(t.completed), isDemo: Boolean(t.isDemo) }));
  const customerRequests = queryAll('SELECT * FROM customer_requests ORDER BY createdAt DESC');

  const demoModeActive = bookings.some((b) => b.isDemo) || cateringOrders.some((o) => o.isDemo) || ingredients.some((i) => i.isDemo) || maintenanceTasks.some((t) => t.isDemo) || eventTasks.some((t) => t.isDemo);

  res.json({
    demoModeActive,
    venues,
    bookings,
    bookingChangeHistory,
    cateringOrders,
    menuItems,
    ingredients,
    vendors,
    maintenanceTasks,
    eventTasks,
    customerRequests,
  });
});

// ============================================================================
// BOOKINGS & LAST-MINUTE GUEST CHANGE ENGINE ROUTES
// ============================================================================
app.post('/api/bookings', authenticateToken, (req, res) => {
  const uid = req.user.id;
  const input = req.body;

  // Server-side Double-Booking Prevention
  const conflict = queryOne(
    `SELECT * FROM bookings WHERE ownerId = ? AND status != 'Cancelled' AND venueId = ? AND eventDate = ? AND (timeSlot = ? OR timeSlot = 'Full Day' OR ? = 'Full Day')`,
    [uid, input.venueId, input.eventDate, input.timeSlot, input.timeSlot]
  );
  if (conflict) {
    return res.status(409).json({
      error: `Double-Booking Prevented: ${conflict.venueName} is already booked on ${conflict.eventDate} (${conflict.timeSlot}) for ${conflict.customerName}.`,
    });
  }

  const venue = queryOne('SELECT * FROM venues WHERE id = ?', [input.venueId]);
  const fin = calculateBookingFinancials({
    guestCount: input.guestCount,
    venueRentalFee: input.venueRentalFee ?? venue?.baseRate ?? 0,
    sellingPricePerGuest: input.sellingPricePerGuest,
    foodCostPerGuest: input.foodCostPerGuest,
    otherExpenses: input.otherExpenses,
    advancePaid: input.advancePaid,
  });

  const id = `bk-${Date.now()}`;
  const venueName = venue ? venue.name : input.venueName || 'Main Hall';
  const bookingDate = input.bookingDate || new Date().toISOString().split('T')[0];

  runSql(
    `INSERT INTO bookings (
      id, ownerId, isDemo, customerName, customerPhone, customerEmail, eventType,
      venueId, venueName, timeSlot, bookingDate, eventDate, status,
      guestCount, venueRentalFee, sellingPricePerGuest, foodCostPerGuest, otherExpenses, advancePaid,
      totalRevenue, foodExpenses, totalExpenses, profit, profitMargin, remainingPayment,
      originalSnapshot, assignedVendors, notes
    ) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, uid, input.customerName, input.customerPhone || '', input.customerEmail || '', input.eventType,
      input.venueId, venueName, input.timeSlot || 'Evening (6:00 PM - 12:00 AM)', bookingDate, input.eventDate, input.status || 'Confirmed',
      fin.guestCount, fin.venueRentalFee, fin.sellingPricePerGuest, fin.foodCostPerGuest, fin.otherExpenses, fin.advancePaid,
      fin.totalRevenue, fin.foodExpenses, fin.totalExpenses, fin.profit, fin.profitMargin, fin.remainingPayment,
      JSON.stringify(fin), JSON.stringify(input.assignedVendors || []), input.notes || ''
    ]
  );

  res.status(201).json({ id, ownerId: uid, isDemo: false, ...input, venueName, bookingDate, ...fin, originalSnapshot: fin, assignedVendors: input.assignedVendors || [] });
});

app.put('/api/bookings/:id', authenticateToken, (req, res) => {
  const uid = req.user.id;
  const bookingId = req.params.id;
  const target = queryOne('SELECT * FROM bookings WHERE id = ? AND ownerId = ?', [bookingId, uid]);
  if (!target) return res.status(404).json({ error: 'Booking not found.' });

  const updates = req.body;
  const merged = { ...target, ...updates };

  // Server-side Double-Booking Prevention
  const conflict = queryOne(
    `SELECT * FROM bookings WHERE ownerId = ? AND id != ? AND status != 'Cancelled' AND venueId = ? AND eventDate = ? AND (timeSlot = ? OR timeSlot = 'Full Day' OR ? = 'Full Day')`,
    [uid, bookingId, merged.venueId, merged.eventDate, merged.timeSlot, merged.timeSlot]
  );
  if (conflict) {
    return res.status(409).json({
      error: `Double-Booking Prevented: ${conflict.venueName} is already booked on ${conflict.eventDate} (${conflict.timeSlot}).`,
    });
  }

  const venue = queryOne('SELECT * FROM venues WHERE id = ?', [merged.venueId]);
  const venueName = venue ? venue.name : merged.venueName;
  const fin = calculateBookingFinancials(merged);
  const originalSnapshot = target.originalSnapshot || JSON.stringify(fin);
  const assignedVendorsStr = Array.isArray(merged.assignedVendors)
    ? JSON.stringify(merged.assignedVendors)
    : target.assignedVendors;

  runSql(
    `UPDATE bookings SET
      customerName = ?, customerPhone = ?, customerEmail = ?, eventType = ?,
      venueId = ?, venueName = ?, timeSlot = ?, eventDate = ?, status = ?,
      guestCount = ?, venueRentalFee = ?, sellingPricePerGuest = ?, foodCostPerGuest = ?, otherExpenses = ?, advancePaid = ?,
      totalRevenue = ?, foodExpenses = ?, totalExpenses = ?, profit = ?, profitMargin = ?, remainingPayment = ?,
      originalSnapshot = ?, assignedVendors = ?, notes = ?
    WHERE id = ? AND ownerId = ?`,
    [
      merged.customerName, merged.customerPhone || '', merged.customerEmail || '', merged.eventType,
      merged.venueId, venueName, merged.timeSlot, merged.eventDate, merged.status,
      fin.guestCount, fin.venueRentalFee, fin.sellingPricePerGuest, fin.foodCostPerGuest, fin.otherExpenses, fin.advancePaid,
      fin.totalRevenue, fin.foodExpenses, fin.totalExpenses, fin.profit, fin.profitMargin, fin.remainingPayment,
      originalSnapshot, assignedVendorsStr, merged.notes || '',
      bookingId, uid
    ]
  );

  // Record Immutable Audit Trail if guest count changed
  if (Number(target.guestCount) !== Number(fin.guestCount)) {
    const reason = (updates.modificationReason || '').trim() || `Guest count revised from ${target.guestCount} to ${fin.guestCount}.`;
    const ts = new Date().toLocaleString('en-IN', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    runSql(
      'INSERT INTO booking_change_history (id, ownerId, bookingId, customerName, timestamp, previousGuests, newGuests, previousProfit, newProfit, reason, isDemo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)',
      [`hist-${Date.now()}`, uid, bookingId, merged.customerName, ts, Number(target.guestCount), fin.guestCount, Number(target.profit), fin.profit, reason]
    );
  }

  res.json({ ok: true });
});

app.delete('/api/bookings/:id', authenticateToken, (req, res) => {
  runSql('DELETE FROM bookings WHERE id = ? AND ownerId = ?', [req.params.id, req.user.id]);
  runSql('DELETE FROM booking_change_history WHERE bookingId = ? AND ownerId = ?', [req.params.id, req.user.id]);
  res.json({ ok: true });
});

// Convert Public Inquiry to Booking
app.post('/api/requests/:id/convert', authenticateToken, (req, res) => {
  const uid = req.user.id;
  const inquiry = queryOne('SELECT * FROM customer_requests WHERE id = ?', [req.params.id]);
  if (!inquiry) return res.status(404).json({ error: 'Inquiry not found.' });

  const venue = queryOne('SELECT * FROM venues WHERE id = ?', [inquiry.venueId]);
  const fin = calculateBookingFinancials({
    guestCount: inquiry.guestCount,
    venueRentalFee: venue ? venue.baseRate : 3500,
    sellingPricePerGuest: 55,
    foodCostPerGuest: 24,
    otherExpenses: 1200,
    advancePaid: 0,
  });

  const bkId = `bk-${Date.now()}`;
  const today = new Date().toISOString().split('T')[0];
  runSql(
    `INSERT INTO bookings (
      id, ownerId, isDemo, customerName, customerPhone, customerEmail, eventType,
      venueId, venueName, timeSlot, bookingDate, eventDate, status,
      guestCount, venueRentalFee, sellingPricePerGuest, foodCostPerGuest, otherExpenses, advancePaid,
      totalRevenue, foodExpenses, totalExpenses, profit, profitMargin, remainingPayment,
      originalSnapshot, assignedVendors, notes
    ) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, '[]', ?)`,
    [
      bkId, uid, inquiry.customerName, inquiry.customerPhone, inquiry.customerEmail, inquiry.eventType,
      inquiry.venueId, inquiry.venueName, inquiry.timeSlot, today, inquiry.eventDate,
      fin.guestCount, fin.venueRentalFee, fin.sellingPricePerGuest, fin.foodCostPerGuest, fin.otherExpenses,
      fin.totalRevenue, fin.foodExpenses, fin.totalExpenses, fin.profit, fin.profitMargin, fin.remainingPayment,
      JSON.stringify(fin), `Converted from inquiry ${inquiry.referenceNumber}. ${inquiry.notes || ''}`
    ]
  );
  runSql(`UPDATE customer_requests SET status = 'Converted to Booking' WHERE id = ?`, [req.params.id]);
  res.json({ ok: true, bookingId: bkId });
});

// ============================================================================
// CATERING ORDERS, MENU & INVENTORY ROUTES
// ============================================================================
app.post('/api/catering-orders', authenticateToken, (req, res) => {
  const o = req.body;
  const id = `cat-${Date.now()}`;
  runSql(
    'INSERT INTO catering_orders (id, ownerId, isDemo, eventName, clientName, venueName, eventDate, originalGuests, guestCount, menuName, sellingPricePerGuest, foodCostPerGuest, transportCost, labourCost, equipmentCost, otherCost, status, notes) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [id, req.user.id, o.eventName, o.clientName, o.venueName || '', o.eventDate, Number(o.guestCount), Number(o.guestCount), o.menuName || '', Number(o.sellingPricePerGuest), Number(o.foodCostPerGuest), Number(o.transportCost) || 0, Number(o.labourCost) || 0, Number(o.equipmentCost) || 0, Number(o.otherCost) || 0, o.status || 'Confirmed', o.notes || '']
  );
  res.status(201).json({ id });
});

app.put('/api/catering-orders/:id', authenticateToken, (req, res) => {
  const o = req.body;
  runSql(
    'UPDATE catering_orders SET eventName=?, clientName=?, venueName=?, eventDate=?, guestCount=?, menuName=?, sellingPricePerGuest=?, foodCostPerGuest=?, transportCost=?, labourCost=?, equipmentCost=?, otherCost=?, status=?, notes=? WHERE id=? AND ownerId=?',
    [o.eventName, o.clientName, o.venueName || '', o.eventDate, Number(o.guestCount), o.menuName || '', Number(o.sellingPricePerGuest), Number(o.foodCostPerGuest), Number(o.transportCost) || 0, Number(o.labourCost) || 0, Number(o.equipmentCost) || 0, Number(o.otherCost) || 0, o.status, o.notes || '', req.params.id, req.user.id]
  );
  res.json({ ok: true });
});

app.delete('/api/catering-orders/:id', authenticateToken, (req, res) => {
  runSql('DELETE FROM catering_orders WHERE id = ? AND ownerId = ?', [req.params.id, req.user.id]);
  res.json({ ok: true });
});

app.post('/api/menu-items', authenticateToken, (req, res) => {
  const m = req.body;
  const id = `menu-${Date.now()}`;
  runSql('INSERT INTO menu_items (id, ownerId, isDemo, name, category, sellingPricePerGuest, foodCostPerGuest, description) VALUES (?, ?, 0, ?, ?, ?, ?, ?)', [id, req.user.id, m.name, m.category, Number(m.sellingPricePerGuest), Number(m.foodCostPerGuest), m.description || '']);
  res.status(201).json({ id });
});

app.put('/api/menu-items/:id', authenticateToken, (req, res) => {
  const m = req.body;
  runSql('UPDATE menu_items SET name=?, category=?, sellingPricePerGuest=?, foodCostPerGuest=?, description=? WHERE id=? AND ownerId=?', [m.name, m.category, Number(m.sellingPricePerGuest), Number(m.foodCostPerGuest), m.description || '', req.params.id, req.user.id]);
  res.json({ ok: true });
});

app.delete('/api/menu-items/:id', authenticateToken, (req, res) => {
  runSql('DELETE FROM menu_items WHERE id = ? AND ownerId = ?', [req.params.id, req.user.id]);
  res.json({ ok: true });
});

app.post('/api/ingredients', authenticateToken, (req, res) => {
  const i = req.body;
  const id = `ing-${Date.now()}`;
  runSql('INSERT INTO ingredients (id, ownerId, isDemo, name, availableQty, unit, minStock, purchasePrice, perGuestUsage) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?)', [id, req.user.id, i.name, Number(i.availableQty), i.unit, Number(i.minStock), Number(i.purchasePrice), Number(i.perGuestUsage) || 0.15]);
  res.status(201).json({ id });
});

app.put('/api/ingredients/:id', authenticateToken, (req, res) => {
  const i = req.body;
  runSql('UPDATE ingredients SET name=?, availableQty=?, unit=?, minStock=?, purchasePrice=?, perGuestUsage=? WHERE id=? AND ownerId=?', [i.name, Number(i.availableQty), i.unit, Number(i.minStock), Number(i.purchasePrice), Number(i.perGuestUsage) || 0.15, req.params.id, req.user.id]);
  res.json({ ok: true });
});

app.delete('/api/ingredients/:id', authenticateToken, (req, res) => {
  runSql('DELETE FROM ingredients WHERE id = ? AND ownerId = ?', [req.params.id, req.user.id]);
  res.json({ ok: true });
});

// ============================================================================
// VENDORS, MAINTENANCE & EVENT MANAGER CHECKLIST ROUTES
// ============================================================================
app.post('/api/vendors', authenticateToken, (req, res) => {
  const v = req.body;
  const id = `vnd-${Date.now()}`;
  runSql('INSERT INTO vendors (id, ownerId, name, category, contactPerson, phone, email, rateInfo, rating, shortlisted, isSample) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)', [id, req.user.id, v.name, v.category, v.contactPerson, v.phone, v.email || '', v.rateInfo || '', Number(v.rating) || 4.5]);
  res.status(201).json({ id });
});

app.put('/api/vendors/:id', authenticateToken, (req, res) => {
  const existing = queryOne('SELECT * FROM vendors WHERE id = ? AND ownerId = ?', [req.params.id, req.user.id]);
  if (!existing) return res.status(404).json({ error: 'Vendor not found.' });
  const m = { ...existing, ...req.body };
  runSql('UPDATE vendors SET name=?, category=?, contactPerson=?, phone=?, email=?, rateInfo=?, rating=?, shortlisted=? WHERE id=? AND ownerId=?', [m.name, m.category, m.contactPerson, m.phone, m.email || '', m.rateInfo || '', Number(m.rating), m.shortlisted ? 1 : 0, req.params.id, req.user.id]);
  res.json({ ok: true });
});

app.delete('/api/vendors/:id', authenticateToken, (req, res) => {
  runSql('DELETE FROM vendors WHERE id = ? AND ownerId = ?', [req.params.id, req.user.id]);
  res.json({ ok: true });
});

app.post('/api/maintenance', authenticateToken, (req, res) => {
  const t = req.body;
  const venue = queryOne('SELECT name FROM venues WHERE id = ?', [t.venueId]);
  const vendor = queryOne('SELECT name FROM vendors WHERE id = ?', [t.vendorId]);
  const id = `maint-${Date.now()}`;
  runSql('INSERT INTO maintenance_tasks (id, ownerId, isDemo, venueId, venueName, category, vendorId, vendorName, scheduledDate, deadline, estimatedCost, status, notes) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [id, req.user.id, t.venueId, venue ? venue.name : 'Main Venue', t.category, t.vendorId || '', vendor ? vendor.name : 'Unassigned', t.scheduledDate || '', t.deadline, Number(t.estimatedCost) || 0, t.status || 'Pending', t.notes || '']);
  res.status(201).json({ id });
});

app.put('/api/maintenance/:id', authenticateToken, (req, res) => {
  const existing = queryOne('SELECT * FROM maintenance_tasks WHERE id = ? AND ownerId = ?', [req.params.id, req.user.id]);
  if (!existing) return res.status(404).json({ error: 'Task not found.' });
  const m = { ...existing, ...req.body };
  runSql('UPDATE maintenance_tasks SET status=?, notes=?, estimatedCost=?, deadline=? WHERE id=? AND ownerId=?', [m.status, m.notes || '', Number(m.estimatedCost), m.deadline, req.params.id, req.user.id]);
  res.json({ ok: true });
});

app.delete('/api/maintenance/:id', authenticateToken, (req, res) => {
  runSql('DELETE FROM maintenance_tasks WHERE id = ? AND ownerId = ?', [req.params.id, req.user.id]);
  res.json({ ok: true });
});

app.post('/api/event-tasks', authenticateToken, (req, res) => {
  const t = req.body;
  const id = `etask-${Date.now()}`;
  runSql('INSERT INTO event_tasks (id, ownerId, isDemo, bookingId, eventName, category, title, dueDate, priority, completed, notes) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, 0, ?)', [id, req.user.id, t.bookingId || '', t.eventName || 'Custom Event', t.category, t.title, t.dueDate || '', t.priority || 'High', t.notes || '']);
  res.status(201).json({ id });
});

app.put('/api/event-tasks/:id', authenticateToken, (req, res) => {
  const existing = queryOne('SELECT * FROM event_tasks WHERE id = ? AND ownerId = ?', [req.params.id, req.user.id]);
  if (!existing) return res.status(404).json({ error: 'Task not found.' });
  const m = { ...existing, ...req.body };
  runSql('UPDATE event_tasks SET completed=?, title=?, priority=? WHERE id=? AND ownerId=?', [m.completed ? 1 : 0, m.title, m.priority, req.params.id, req.user.id]);
  res.json({ ok: true });
});

app.delete('/api/event-tasks/:id', authenticateToken, (req, res) => {
  runSql('DELETE FROM event_tasks WHERE id = ? AND ownerId = ?', [req.params.id, req.user.id]);
  res.json({ ok: true });
});

// ============================================================================
// EXPLICIT DEMO MODE SEED / CLEAR / RESET ENDPOINTS
// ============================================================================
app.post('/api/demo/load', authenticateToken, (req, res) => {
  const uid = req.user.id;
  // Clear old demo rows first so clicking twice doesn't duplicate
  ['bookings', 'booking_change_history', 'catering_orders', 'menu_items', 'ingredients', 'maintenance_tasks', 'event_tasks'].forEach((tbl) => {
    db.run(`DELETE FROM ${tbl} WHERE ownerId = ? AND isDemo = 1`, [uid]);
  });

  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const fmt = (yr, mo, dy) => {
    const d = new Date(yr, mo, dy);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const b1Orig = calculateBookingFinancials({ guestCount: 250, venueRentalFee: 4500, sellingPricePerGuest: 65, foodCostPerGuest: 28, otherExpenses: 2200, advancePaid: 12000 });
  const b1Curr = calculateBookingFinancials({ guestCount: 285, venueRentalFee: 4500, sellingPricePerGuest: 65, foodCostPerGuest: 28, otherExpenses: 2200, advancePaid: 12000 });
  const b2Orig = calculateBookingFinancials({ guestCount: 320, venueRentalFee: 5200, sellingPricePerGuest: 70, foodCostPerGuest: 30, otherExpenses: 2800, advancePaid: 15000 });
  const b2Curr = calculateBookingFinancials({ guestCount: 240, venueRentalFee: 5200, sellingPricePerGuest: 70, foodCostPerGuest: 30, otherExpenses: 2800, advancePaid: 15000 });
  const b3Fin = calculateBookingFinancials({ guestCount: 180, venueRentalFee: 2400, sellingPricePerGuest: 58, foodCostPerGuest: 24, otherExpenses: 1400, advancePaid: 12840 });

  const v1 = `sample-v-${uid}-1`;
  const v2 = `sample-v-${uid}-2`;
  const v3 = `sample-v-${uid}-3`;
  const v4 = `sample-v-${uid}-4`;
  const v6 = `sample-v-${uid}-6`;

  const demoBookings = [
    [`demo-bk-${uid}-1`, uid, 1, 'Aarav & Meera Kapoor', '+91 98290 22334', 'kapoor@example.com', 'Royal Wedding Reception', 'venue-grand-ballroom', 'The Sovereign Grand Ballroom', 'Evening (6:00 PM - 12:00 AM)', fmt(y, m - 1, 10), fmt(y, m, 18), 'Confirmed', 285, 4500, 65, 28, 2200, 12000, b1Curr.totalRevenue, b1Curr.foodExpenses, b1Curr.totalExpenses, b1Curr.profit, b1Curr.profitMargin, b1Curr.remainingPayment, JSON.stringify(b1Orig), JSON.stringify([v1, v2, v4]), 'Client added 35 guests 48 hours prior.'],
    [`demo-bk-${uid}-2`, uid, 1, 'Vanguard Tech Corp', '+91 98290 88771', 'events@vanguard.example', 'Annual Gala & Awards', 'venue-emerald-garden', 'Emerald Pavilion & Lawn', 'Evening (6:00 PM - 12:00 AM)', fmt(y, m - 1, 14), fmt(y, m, 24), 'Confirmed', 240, 5200, 70, 30, 2800, 15000, b2Curr.totalRevenue, b2Curr.foodExpenses, b2Curr.totalExpenses, b2Curr.profit, b2Curr.profitMargin, b2Curr.remainingPayment, JSON.stringify(b2Orig), JSON.stringify([v3]), 'Attendance revised down from 320 to 240.'],
    [`demo-bk-${uid}-3`, uid, 1, 'Dr. Nathan Sterling', '+91 98290 33990', 'sterling@example.com', 'Silver Jubilee Anniversary', 'venue-aurelia-hall', 'Aurelia Executive Hall', 'Afternoon (12:00 PM - 5:00 PM)', fmt(y, m - 2, 5), fmt(y, m - 1, 15), 'Completed', 180, 2400, 58, 24, 1400, 12840, b3Fin.totalRevenue, b3Fin.foodExpenses, b3Fin.totalExpenses, b3Fin.profit, b3Fin.profitMargin, b3Fin.remainingPayment, JSON.stringify(b3Fin), JSON.stringify([v1, v6]), 'Completed smoothly.'],
  ];
  for (const b of demoBookings) {
    db.run(`INSERT INTO bookings VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, b);
  }

  db.run('INSERT INTO booking_change_history VALUES (?,?,?,?,?,?,?,?,?,?,1)', [`demo-hist-${uid}-1`, uid, `demo-bk-${uid}-1`, 'Aarav & Meera Kapoor', fmt(y, m, 15) + ' 14:20', 250, 285, b1Orig.profit, b1Curr.profit, 'Last-minute +35 guest addition.']);
  db.run('INSERT INTO booking_change_history VALUES (?,?,?,?,?,?,?,?,?,?,1)', [`demo-hist-${uid}-2`, uid, `demo-bk-${uid}-2`, 'Vanguard Tech Corp', fmt(y, m, 19) + ' 10:05', 320, 240, b2Orig.profit, b2Curr.profit, 'Corporate attendance reduced (-80 guests).']);

  db.run('INSERT INTO ingredients VALUES (?,?,1,?,?,?,?,?,?)', [`demo-ing-${uid}-1`, uid, 'Aged Basmati Rice', 45, 'kg', 60, 3.5, 0.18]);
  db.run('INSERT INTO ingredients VALUES (?,?,1,?,?,?,?,?,?)', [`demo-ing-${uid}-2`, uid, 'Fresh Paneer & Cheese', 0, 'kg', 30, 9.5, 0.12]);
  db.run('INSERT INTO ingredients VALUES (?,?,1,?,?,?,?,?,?)', [`demo-ing-${uid}-3`, uid, 'Premium Cooking Oil', 85, 'L', 40, 12.0, 0.05]);

  db.run('INSERT INTO menu_items VALUES (?,?,1,?,?,?,?,?)', [`demo-menu-${uid}-1`, uid, 'Imperial 5-Course Wedding Banquet', 'Main Course', 65, 28, 'Welcome mocktails, 4 live appetizer stations, 6 signature mains, artisanal desserts.']);
  db.run('INSERT INTO catering_orders VALUES (?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [`demo-cat-${uid}-1`, uid, 'Kapoor Wedding Reception', 'Aarav & Meera Kapoor', 'The Sovereign Grand Ballroom', fmt(y, m, 18), 250, 285, 'Imperial 5-Course Wedding Banquet', 65, 28, 450, 1100, 350, 200, 'In Preparation', 'Updated from 250 to 285 guests.']);

  db.run('INSERT INTO maintenance_tasks VALUES (?,?,1,?,?,?,?,?,?,?,?,?,?)', [`demo-maint-${uid}-1`, uid, 'venue-emerald-garden', 'Emerald Pavilion & Lawn', 'Grass cutting', v6, 'Pristine Venue Care & Sanitation', fmt(y, m, 14), fmt(y, m, 16), 450, 'In Progress', 'Full lawn mowing prior to weekend event.']);
  db.run('INSERT INTO maintenance_tasks VALUES (?,?,1,?,?,?,?,?,?,?,?,?,?)', [`demo-maint-${uid}-2`, uid, 'venue-grand-ballroom', 'The Sovereign Grand Ballroom', 'Electrical repair', v3, 'Lumiere Architectural Lighting', fmt(y, m, 5), fmt(y, m, 8), 620, 'Pending', 'Chandelier dimmer check (Overdue).']);

  db.run('INSERT INTO event_tasks VALUES (?,?,1,?,?,?,?,?,?,0,?)', [`demo-etask-${uid}-1`, uid, `demo-bk-${uid}-1`, 'Aarav & Meera Kapoor — Royal Wedding Reception', 'Catering Coordination', 'Confirm 35 extra plated dinners with head chef', fmt(y, m, 17), 'High', 'Head chef notified.']);
  db.run('INSERT INTO event_tasks VALUES (?,?,1,?,?,?,?,?,?,0,?)', [`demo-etask-${uid}-2`, uid, `demo-bk-${uid}-1`, 'Aarav & Meera Kapoor — Royal Wedding Reception', 'DJ & Sound', 'Soundcheck wireless lapel mics & line-array speakers at 3:00 PM', fmt(y, m, 18), 'High', 'Pulse Acoustic arriving at 2:30 PM.']);

  saveDb();
  res.json({ ok: true });
});

app.post('/api/demo/clear', authenticateToken, (req, res) => {
  const uid = req.user.id;
  ['bookings', 'booking_change_history', 'catering_orders', 'menu_items', 'ingredients', 'maintenance_tasks', 'event_tasks'].forEach((tbl) => {
    db.run(`DELETE FROM ${tbl} WHERE ownerId = ? AND isDemo = 1`, [uid]);
  });
  saveDb();
  res.json({ ok: true });
});

app.post('/api/account/reset', authenticateToken, (req, res) => {
  const uid = req.user.id;
  ['bookings', 'booking_change_history', 'catering_orders', 'menu_items', 'ingredients', 'maintenance_tasks', 'event_tasks'].forEach((tbl) => {
    db.run(`DELETE FROM ${tbl} WHERE ownerId = ?`, [uid]);
  });
  saveDb();
  res.json({ ok: true });
});

// Health check endpoint (useful for Render & viva API verification)
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'EVENTORA Full-Stack API', timestamp: new Date().toISOString() });
});

// Serve frontend from ./public
app.use(express.static(path.join(__dirname, 'public')));

// SPA fallback to index.html for any non-API route
app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ error: 'API route not found.' });
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

initDatabase().then(() => {
  const server = app.listen(PORT, () => {
    console.log(`EVENTORA Full-Stack App & API running at http://localhost:${PORT}`);
    console.log(`Health Check: http://localhost:${PORT}/api/health`);
    console.log(`SQLite Database persisted at ${DB_FILE}`);
  });

  // Graceful shutdown for cloud hosts like Render
  const shutdown = () => {
    saveDb();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
});
