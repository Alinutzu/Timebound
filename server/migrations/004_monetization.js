module.exports = {
  up(db) {
    const cols = db.prepare("PRAGMA table_info(users)").all().map(c => c.name);

    if (!cols.includes('stripe_customer_id')) {
      db.exec("ALTER TABLE users ADD COLUMN stripe_customer_id TEXT");
    }
    if (!cols.includes('vip_until')) {
      db.exec("ALTER TABLE users ADD COLUMN vip_until INTEGER DEFAULT 0");
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        package_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        currency TEXT DEFAULT 'usd',
        stripe_session TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id)
      );
    `);

    db.exec("CREATE INDEX IF NOT EXISTS idx_purchases_user ON purchases(user_id);");
    db.exec("CREATE INDEX IF NOT EXISTS idx_purchases_session ON purchases(stripe_session);");
  }
};
