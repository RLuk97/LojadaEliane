export async function ensureOrdersTable(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL UNIQUE,
      order_number TEXT NOT NULL UNIQUE,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      postal_code TEXT NOT NULL,
      delivery_address TEXT NOT NULL,
      address_number TEXT NOT NULL,
      complement TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL CHECK (payment_method IN ('pix', 'dinheiro', 'cartao')),
      items JSONB NOT NULL,
      subtotal NUMERIC NOT NULL,
      delivery_fee NUMERIC NOT NULL,
      delivery_method TEXT NOT NULL DEFAULT 'scheduled',
      delivery_distance_km DOUBLE PRECISION,
      delivery_fee_status TEXT NOT NULL DEFAULT 'fixed',
      total NUMERIC NOT NULL,
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      status TEXT NOT NULL CHECK (status IN ('received', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled')),
      consent_at BIGINT NOT NULL,
      consent_version TEXT NOT NULL,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS order_stock_reservations (
      order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
      items JSONB NOT NULL,
      expires_at BIGINT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'committed', 'released', 'expired', 'restocked')),
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    )
  `;
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_method TEXT NOT NULL DEFAULT 'scheduled'`;
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_distance_km DOUBLE PRECISION`;
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_fee_status TEXT NOT NULL DEFAULT 'fixed'`;
  await sql`CREATE INDEX IF NOT EXISTS orders_created_at_idx ON orders (created_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS orders_created_at_id_idx ON orders (created_at DESC, id DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS order_stock_reservations_active_idx ON order_stock_reservations (expires_at) WHERE status = 'active'`;
}
