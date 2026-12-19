CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY, email TEXT UNIQUE COLLATE NOCASE NOT NULL,
 username TEXT UNIQUE COLLATE NOCASE NOT NULL, name TEXT NOT NULL,
 password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','engineer','viewer','demo')),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
CREATE TABLE IF NOT EXISTS sessions (
 digest TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users, csrf TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS resets (
 digest TEXT PRIMARY KEY, user_id INTEGER NOT NULL UNIQUE REFERENCES users, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
 id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, username TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
 id INTEGER PRIMARY KEY CHECK(id=1), review_threshold REAL NOT NULL, alert_threshold REAL NOT NULL,
 CHECK(0 < review_threshold AND review_threshold < alert_threshold AND alert_threshold < 1)
);
CREATE TABLE IF NOT EXISTS equipment (
 id TEXT PRIMARY KEY COLLATE NOCASE NOT NULL, name TEXT NOT NULL, model TEXT NOT NULL, location TEXT NOT NULL,
 product_type TEXT NOT NULL CHECK(product_type IN ('L','M','H')), commissioned_on TEXT NOT NULL,
 last_inspection TEXT, interval_days INTEGER NOT NULL CHECK(interval_days>0), notes TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('active','offline','archived'))
);
CREATE TABLE IF NOT EXISTS readings (
 id INTEGER PRIMARY KEY, equipment_id TEXT NOT NULL REFERENCES equipment,
 recorded_at TEXT NOT NULL, source TEXT NOT NULL, product_type TEXT NOT NULL,
 air_temp REAL NOT NULL, process_temp REAL NOT NULL, rpm REAL NOT NULL,
 torque REAL NOT NULL, tool_wear REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS sensor_history ON readings(equipment_id,recorded_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS sensor_time ON readings(recorded_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS predictions (
 id INTEGER PRIMARY KEY, reading_id INTEGER NOT NULL UNIQUE REFERENCES readings,
 created_at TEXT NOT NULL, model TEXT NOT NULL, version TEXT NOT NULL,
 score REAL NOT NULL CHECK(score BETWEEN 0 AND 1), threshold REAL NOT NULL,
 risk TEXT NOT NULL CHECK(risk IN ('Normal','Review','Elevated')), failure INTEGER NOT NULL, contributors TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS alerts (
 id INTEGER PRIMARY KEY, equipment_id TEXT NOT NULL REFERENCES equipment,
 prediction_id INTEGER UNIQUE NOT NULL REFERENCES predictions,
 message TEXT NOT NULL, risk TEXT NOT NULL, acknowledged INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS alert_history ON alerts(equipment_id,created_at);
CREATE TABLE IF NOT EXISTS diagnostics (
 id INTEGER PRIMARY KEY, equipment_id TEXT NOT NULL REFERENCES equipment, created_at TEXT NOT NULL, findings TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS suggestions (
 id INTEGER PRIMARY KEY, equipment_id TEXT NOT NULL REFERENCES equipment, category TEXT NOT NULL,
 description TEXT NOT NULL, created_at TEXT NOT NULL, prediction_id INTEGER REFERENCES predictions,
 due_date TEXT NOT NULL, pending INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS pending_suggestion ON suggestions(equipment_id,category) WHERE pending=1;
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY, equipment_id TEXT NOT NULL REFERENCES equipment,
 category TEXT NOT NULL, description TEXT NOT NULL, priority TEXT NOT NULL,
 due_date TEXT NOT NULL, technician TEXT NOT NULL, notes TEXT NOT NULL, prediction_id INTEGER REFERENCES predictions,
 suggestion_id INTEGER UNIQUE REFERENCES suggestions, status TEXT NOT NULL DEFAULT 'Open',
 created_at TEXT NOT NULL, completed_at TEXT, cancel_reason TEXT,
 CHECK(status IN ('Open','Scheduled','In Progress','Completed','Cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS distinct_work ON orders(equipment_id,category,lower(trim(description)))
 WHERE status NOT IN ('Completed','Cancelled');
CREATE UNIQUE INDEX IF NOT EXISTS distinct_alert ON orders(prediction_id) WHERE prediction_id IS NOT NULL AND status NOT IN ('Completed','Cancelled');
CREATE INDEX IF NOT EXISTS work_calendar ON orders(equipment_id,status,due_date);
CREATE TABLE IF NOT EXISTS events (
 id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders, status TEXT NOT NULL,
 created_at TEXT NOT NULL, notes TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS order_history ON events(order_id,id);
CREATE VIEW IF NOT EXISTS observations AS
 SELECT p.*, r.equipment_id,r.recorded_at,r.source,r.product_type,r.air_temp,r.process_temp,r.rpm,r.torque,r.tool_wear
 FROM readings r JOIN predictions p ON p.reading_id=r.id;
CREATE VIEW IF NOT EXISTS fleet AS
 SELECT e.*,coalesce(p.risk,'Unrated') risk,p.score,r.recorded_at last_reading,
 date(max(coalesce(e.last_inspection,e.commissioned_on),
 coalesce((SELECT substr(max(o.completed_at),1,10) FROM orders o WHERE o.equipment_id=e.id AND o.status='Completed'
 AND o.category IN ('Preventive','Inspection','Overhaul')),e.commissioned_on)), '+'||e.interval_days||' days') next_due
 FROM equipment e LEFT JOIN readings r ON r.id=(SELECT id FROM readings WHERE equipment_id=e.id ORDER BY recorded_at DESC,id DESC LIMIT 1)
 LEFT JOIN predictions p ON p.reading_id=r.id;
