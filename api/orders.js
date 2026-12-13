export const config = { runtime: 'nodejs' };
import { randomBytes, randomUUID } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { hasValidOrigin, requireAdmin } from './_lib/adminAuth.js';
import { validateCreateOrder } from './_lib/orderValidation.js';
import { deliveryDistanceKm } from './_lib/delivery.js';
import { ensureOrdersTable } from './_lib/orderSchema.js';
import { isOrderReservationExpired, ORDER_RESERVATION_DURATION_MS } from './_lib/orderStock.js';

const sql = neon(process.env.DATABASE_URL);
const ORDER_STATUSES = new Set([
  'received',
  'confirmed',
  'preparing',
  'out_for_delivery',
  'delivered',
  'cancelled',
]);
const ORDER_PAGE_SIZE = 100;
const ORDER_ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function normalizeRows(result) {
  const rows = Array.isArray(result) ? result : result?.rows;
  if (!Array.isArray(rows)) throw new Error('Unexpected query result');
  return rows;
}

function normalizeOrder(row) {
  const reservationExpiresAt = row.reservationExpiresAt === null
    || row.reservationExpiresAt === undefined
    ? null
    : Number(row.reservationExpiresAt);
  return {
    ...row,
    items: typeof row.items === 'string' ? JSON.parse(row.items) : row.items,
    reservationExpiresAt,
    reservationExpired: isOrderReservationExpired({
      status: row.status,
      reservationExpiresAt,
    }),
  };
}

function parseOrderCursor(value) {
  if (value === undefined) return { ok: true, cursor: null };
  if (typeof value !== 'string' || value.length > 200) return { ok: false };

  try {
    if (Buffer.from(value, 'base64url').toString('base64url') !== value) return { ok: false };
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    const createdAt = Number(parsed?.createdAt);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
      || !Number.isSafeInteger(createdAt) || createdAt < 0
      || typeof parsed.id !== 'string' || !ORDER_ID_PATTERN.test(parsed.id)) {
      return { ok: false };
    }
    return { ok: true, cursor: { createdAt, id: parsed.id } };
  } catch {
    return { ok: false };
  }
}

function encodeOrderCursor(order) {
  return Buffer.from(JSON.stringify({
    createdAt: Number(order.createdAt),
    id: order.id,
  })).toString('base64url');
}

async function findOrderByRequestId(requestId) {
  const result = await sql`
    SELECT
      orders.id,
      orders.order_number AS "orderNumber",
      orders.customer_name AS "customerName",
      orders.customer_phone AS "customerPhone",
      orders.postal_code AS "postalCode",
      orders.delivery_address AS address,
      orders.address_number AS "addressNumber",
      orders.complement,
      orders.payment_method AS "paymentMethod",
      orders.items,
      orders.subtotal,
      orders.delivery_fee AS "deliveryFee",
      orders.delivery_method AS "deliveryMethod",
      orders.delivery_distance_km AS "deliveryDistanceKm",
      orders.delivery_fee_status AS "deliveryFeeStatus",
      orders.total,
      orders.latitude,
      orders.longitude,
      orders.status,
      orders.consent_at AS "consentAt",
      orders.created_at AS "createdAt",
      orders.updated_at AS "updatedAt",
      reservation.status AS "reservationStatus",
      reservation.expires_at AS "reservationExpiresAt"
    FROM orders AS orders
    LEFT JOIN order_stock_reservations AS reservation ON reservation.order_id = orders.id
    WHERE orders.request_id = ${requestId}
    LIMIT 1
  `;
  const rows = normalizeRows(result);
  return rows[0] ? normalizeOrder(rows[0]) : null;
}

async function createOrder(data) {
  await ensureOrdersTable(sql);

  const existingOrder = await findOrderByRequestId(data.requestId);
  if (existingOrder) {
    if (isOrderReservationExpired(existingOrder)) {
      return {
        order: null,
        message: 'A reserva deste pedido expirou. Atualize o carrinho e envie o pedido novamente.',
      };
    }
    return { order: existingOrder, created: false };
  }

  const deliveryDistance = deliveryDistanceKm(data.deliveryLatitude, data.deliveryLongitude);
  const now = Date.now();
  const id = randomUUID();
  const orderNumber = `LE-${new Date(now).getFullYear()}-${randomBytes(4).toString('hex').toUpperCase()}`;
  const expiresAt = now + ORDER_RESERVATION_DURATION_MS;
  const [rows] = await sql.transaction(tx => [
    tx`
      WITH request_items AS MATERIALIZED (
        SELECT item."productId" AS product_id, item.quantity
        FROM jsonb_to_recordset(${JSON.stringify(data.items)}::jsonb)
          AS item("productId" TEXT, quantity INTEGER)
      ),
      active_reservations AS MATERIALIZED (
        SELECT
          item->>'productId' AS product_id,
          SUM((item->>'quantity')::INTEGER)::INTEGER AS reserved_stock
        FROM order_stock_reservations AS reservation
        JOIN orders AS reserved_order ON reserved_order.id = reservation.order_id
        CROSS JOIN LATERAL jsonb_array_elements(reservation.items) AS item
        WHERE reservation.status = 'active'
          AND reservation.expires_at > ${now}
          AND reserved_order.status = 'received'
        GROUP BY item->>'productId'
      ),
      product_lines AS MATERIALIZED (
        SELECT
          requested.product_id,
          requested.quantity,
          product.name,
          product.brand,
          product.price,
          product.stock,
          product.is_available,
          COALESCE(reservation.reserved_stock, 0) AS reserved_stock,
          ROUND(product.price * 100)::BIGINT * requested.quantity AS line_total_cents
        FROM request_items AS requested
        JOIN products AS product ON product.id = requested.product_id
        LEFT JOIN active_reservations AS reservation ON reservation.product_id = product.id
      ),
      availability_check AS (
        SELECT
          COUNT(*) = (SELECT COUNT(*) FROM request_items)
          AND COALESCE(BOOL_AND(
            product_lines.is_available
            AND product_lines.stock - product_lines.reserved_stock >= product_lines.quantity
          ), FALSE) AS can_reserve
        FROM product_lines
      ),
      order_items AS (
        SELECT
          jsonb_agg(jsonb_build_object(
            'productId', product_id,
            'name', name,
            'brand', brand,
            'quantity', quantity,
            'unitPrice', price,
            'lineTotal', line_total_cents::NUMERIC / 100
          )) AS items,
          SUM(line_total_cents) AS subtotal_cents
        FROM product_lines
      ),
      created_order AS (
        INSERT INTO orders (
          id, request_id, order_number, customer_name, customer_phone, postal_code,
          delivery_address, address_number, complement, payment_method, items,
          subtotal, delivery_fee, delivery_method, delivery_distance_km,
          delivery_fee_status, total, latitude, longitude, status, consent_at,
          consent_version, created_at, updated_at
        )
        SELECT
          ${id}, ${data.requestId}, ${orderNumber}, ${data.customerName},
          ${data.customerPhone}, ${data.postalCode}, ${data.address},
          ${data.addressNumber}, ${data.complement}, ${data.paymentMethod},
          order_items.items,
          order_items.subtotal_cents::NUMERIC / 100,
          delivery_calc.fee_cents::NUMERIC / 100,
          ${data.deliveryMethod},
          ${deliveryDistance},
          delivery_calc.fee_status,
          (order_items.subtotal_cents + delivery_calc.fee_cents)::NUMERIC / 100,
          ${data.latitude}, ${data.longitude}, 'received', ${now}, 'orders-v1',
          ${now}, ${now}
        FROM order_items
        CROSS JOIN availability_check
        CROSS JOIN LATERAL (
          SELECT
            CASE
              WHEN ${data.deliveryMethod} = 'pickup' THEN 0
              WHEN ${data.deliveryMethod} = 'immediate' THEN 0
              WHEN ${deliveryDistance}::double precision IS NULL
                OR ${deliveryDistance}::double precision > 20 THEN 0
              WHEN order_items.subtotal_cents >= 20000
                AND ${deliveryDistance}::double precision <= 10 THEN 0
              WHEN order_items.subtotal_cents >= 20000 THEN
                (CASE
                  WHEN ${deliveryDistance}::double precision <= 5 THEN 1000
                  WHEN ${deliveryDistance}::double precision <= 10 THEN 1500
                  WHEN ${deliveryDistance}::double precision <= 15 THEN 2000
                  ELSE 2500
                END) - 1500
              ELSE
                CASE
                  WHEN ${deliveryDistance}::double precision <= 5 THEN 1000
                  WHEN ${deliveryDistance}::double precision <= 10 THEN 1500
                  WHEN ${deliveryDistance}::double precision <= 15 THEN 2000
                  ELSE 2500
                END
            END AS fee_cents,
            CASE
              WHEN ${data.deliveryMethod} = 'pickup' THEN 'pickup'
              WHEN ${data.deliveryMethod} = 'immediate' THEN 'to_confirm'
              WHEN ${deliveryDistance}::double precision IS NULL
                OR ${deliveryDistance}::double precision > 20 THEN 'to_confirm'
              WHEN order_items.subtotal_cents >= 20000
                AND ${deliveryDistance}::double precision <= 10 THEN 'free'
              ELSE 'fixed'
            END AS fee_status
        ) AS delivery_calc
        WHERE availability_check.can_reserve AND order_items.items IS NOT NULL
        RETURNING *
      )
      SELECT
        orders.id,
        orders.order_number AS "orderNumber",
        orders.customer_name AS "customerName",
        orders.customer_phone AS "customerPhone",
        orders.postal_code AS "postalCode",
        orders.delivery_address AS address,
        orders.address_number AS "addressNumber",
        orders.complement,
        orders.payment_method AS "paymentMethod",
        orders.items,
        orders.subtotal,
        orders.delivery_fee AS "deliveryFee",
        orders.delivery_method AS "deliveryMethod",
        orders.delivery_distance_km AS "deliveryDistanceKm",
        orders.delivery_fee_status AS "deliveryFeeStatus",
        orders.total,
        orders.latitude,
        orders.longitude,
        orders.status,
        orders.consent_at AS "consentAt",
        orders.created_at AS "createdAt",
        orders.updated_at AS "updatedAt",
        ${expiresAt} AS "reservationExpiresAt",
        'active' AS "reservationStatus"
      FROM created_order AS orders
    `,
    tx`
      INSERT INTO order_stock_reservations (
        order_id, items, expires_at, status, created_at, updated_at
      )
      SELECT id, items, ${expiresAt}, 'active', ${now}, ${now}
      FROM orders
      WHERE id = ${id}
      ON CONFLICT (order_id) DO NOTHING
    `,
  ], { isolationLevel: 'Serializable' });
  if (!rows[0]) {
    return {
      order: null,
      message: 'Uma ou mais unidades não estão mais disponíveis. Atualize o catálogo e tente novamente.',
    };
  }
  return { order: normalizeOrder(rows[0]), created: true };
}

async function listOrders(cursor) {
  await ensureOrdersTable(sql);
  const result = await sql`
    SELECT
      orders.id,
      orders.order_number AS "orderNumber",
      orders.customer_name AS "customerName",
      orders.customer_phone AS "customerPhone",
      orders.postal_code AS "postalCode",
      orders.delivery_address AS address,
      orders.address_number AS "addressNumber",
      orders.complement,
      orders.payment_method AS "paymentMethod",
      orders.items,
      orders.subtotal,
      orders.delivery_fee AS "deliveryFee",
      orders.delivery_method AS "deliveryMethod",
      orders.delivery_distance_km AS "deliveryDistanceKm",
      orders.delivery_fee_status AS "deliveryFeeStatus",
      orders.total,
      orders.latitude,
      orders.longitude,
      orders.status,
      orders.consent_at AS "consentAt",
      orders.created_at AS "createdAt",
      orders.updated_at AS "updatedAt",
      reservation.status AS "reservationStatus",
      reservation.expires_at AS "reservationExpiresAt"
    FROM orders AS orders
    LEFT JOIN order_stock_reservations AS reservation ON reservation.order_id = orders.id
    WHERE (
      ${cursor === null}
      OR (orders.created_at, orders.id) < (${cursor?.createdAt ?? 0}::bigint, ${cursor?.id ?? ''}::text)
    )
    ORDER BY orders.created_at DESC, orders.id DESC
    LIMIT ${ORDER_PAGE_SIZE + 1}
  `;
  const rows = normalizeRows(result);
  const hasMore = rows.length > ORDER_PAGE_SIZE;
  const items = rows.slice(0, ORDER_PAGE_SIZE).map(normalizeOrder);
  return {
    items,
    hasMore,
    nextCursor: hasMore ? encodeOrderCursor(items[items.length - 1]) : null,
  };
}

export default async function handler(req, res) {
  if (req.method === 'POST') {
    if (!hasValidOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Origem da requisição não autorizada.' });
      return;
    }

    let body = req.body || {};
    try {
      if (typeof body === 'string') body = body ? JSON.parse(body) : {};
      if (Buffer.isBuffer(body)) body = body.length ? JSON.parse(body.toString('utf8')) : {};
    } catch {
      res.status(400).json({ ok: false, message: 'Corpo da requisição inválido.' });
      return;
    }

    const validation = validateCreateOrder(body);
    if (!validation.ok) {
      res.status(400).json({ ok: false, message: validation.message });
      return;
    }

    try {
      const result = await createOrder(validation.value);
      if (!result.order) {
        res.status(409).json({ ok: false, message: result.message });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.status(result.created ? 201 : 200).json({ ok: true, order: result.order });
    } catch (error) {
      if (error?.code === '40001') {
        res.status(409).json({
          ok: false,
          message: 'O estoque foi alterado por outro pedido. Atualize o catálogo e tente novamente.',
        });
        return;
      }
      if (error?.code === '23505') {
        try {
          const existingOrder = await findOrderByRequestId(validation.value.requestId);
          if (existingOrder) {
            res.setHeader('Cache-Control', 'no-store');
            res.status(200).json({ ok: true, order: existingOrder });
            return;
          }
        } catch (lookupError) {
          console.error('Failed to resolve duplicate order request', lookupError);
        }
      }
      console.error('Failed to create order', error);
      res.status(500).json({ ok: false, message: 'Não foi possível registrar o pedido. Tente novamente.' });
    }
    return;
  }

  if (req.method === 'GET') {
    if (!requireAdmin(req, res)) return;
    const parsedCursor = parseOrderCursor(req.query?.cursor);
    if (!parsedCursor.ok) {
      res.status(400).json({ ok: false, message: 'Cursor de paginação inválido.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    try {
      const page = await listOrders(parsedCursor.cursor);
      res.status(200).json({ ok: true, ...page });
    } catch (error) {
      console.error('Failed to list orders', error);
      res.status(500).json({ ok: false, message: 'Não foi possível carregar os pedidos.' });
    }
    return;
  }

  if (req.method === 'PATCH') {
    if (!requireAdmin(req, res)) return;
    const id = typeof req.query?.id === 'string' ? req.query.id : '';
    if (!id) {
      res.status(400).json({ ok: false, message: 'ID do pedido obrigatório.' });
      return;
    }

    let body = req.body || {};
    try {
      if (typeof body === 'string') body = body ? JSON.parse(body) : {};
      if (Buffer.isBuffer(body)) body = body.length ? JSON.parse(body.toString('utf8')) : {};
    } catch {
      res.status(400).json({ ok: false, message: 'Corpo da requisição inválido.' });
      return;
    }
    if (!ORDER_STATUSES.has(body.status)) {
      res.status(400).json({ ok: false, message: 'Status do pedido inválido.' });
      return;
    }

    try {
      await ensureOrdersTable(sql);
      const now = Date.now();
      const [result] = await sql.transaction(tx => [tx`
        WITH locked_order AS MATERIALIZED (
          SELECT * FROM orders WHERE id = ${id} FOR UPDATE
        ),
        locked_reservation AS MATERIALIZED (
          SELECT *
          FROM order_stock_reservations
          WHERE order_id = ${id}
          FOR UPDATE
        ),
        base_plan AS MATERIALIZED (
          SELECT
            order_row.*,
            reservation.status AS reservation_status,
            reservation.items AS reservation_items,
            reservation.expires_at AS reservation_expires_at,
            CASE
              WHEN order_row.status = ${body.status} THEN 'unchanged'
              WHEN order_row.status = 'received'
                AND ${body.status} = 'confirmed'
                AND reservation.status = 'active'
                AND reservation.expires_at > ${now} THEN 'confirm'
              WHEN order_row.status = 'received'
                AND ${body.status} = 'confirmed' THEN 'revalidate'
              WHEN order_row.status = 'received'
                AND ${body.status} = 'cancelled' THEN 'release'
              WHEN order_row.status IN ('confirmed', 'preparing', 'out_for_delivery')
                AND ${body.status} = 'cancelled'
                AND reservation.status = 'committed' THEN 'restock'
              WHEN order_row.status = 'confirmed' AND ${body.status} = 'preparing' THEN 'status'
              WHEN order_row.status = 'preparing' AND ${body.status} = 'out_for_delivery' THEN 'status'
              WHEN order_row.status = 'out_for_delivery' AND ${body.status} = 'delivered' THEN 'status'
              ELSE 'invalid'
            END AS action
          FROM locked_order AS order_row
          LEFT JOIN locked_reservation AS reservation ON reservation.order_id = order_row.id
        ),
        plan AS MATERIALIZED (
          SELECT
            base_plan.*,
            CASE
              WHEN base_plan.action IN ('confirm', 'release', 'restock', 'revalidate')
                THEN COALESCE(base_plan.reservation_items, base_plan.items)
              ELSE base_plan.items
            END AS action_items
          FROM base_plan
        ),
        active_reservations AS MATERIALIZED (
          SELECT
            item->>'productId' AS product_id,
            SUM((item->>'quantity')::INTEGER)::INTEGER AS reserved_stock
          FROM order_stock_reservations AS reservation
          JOIN orders AS reserved_order ON reserved_order.id = reservation.order_id
          CROSS JOIN LATERAL jsonb_array_elements(reservation.items) AS item
          WHERE reservation.status = 'active'
            AND reservation.expires_at > ${now}
            AND reserved_order.status = 'received'
          GROUP BY item->>'productId'
        ),
        product_locks AS MATERIALIZED (
          SELECT
            product.id,
            product.stock,
            COALESCE(active_reservations.reserved_stock, 0) AS reserved_stock,
            (item->>'quantity')::INTEGER AS quantity
          FROM plan
          CROSS JOIN LATERAL jsonb_array_elements(plan.action_items) AS item
          JOIN products AS product ON product.id = item->>'productId'
          LEFT JOIN active_reservations ON active_reservations.product_id = product.id
          WHERE plan.action IN ('confirm', 'revalidate', 'restock')
          FOR UPDATE OF product
        ),
        inventory_check AS MATERIALIZED (
          SELECT
            COUNT(product_locks.id) = jsonb_array_length(plan.action_items)
            AND COALESCE(BOOL_AND(
              plan.action = 'restock'
              OR (
                plan.action = 'confirm'
                AND product_locks.stock >= product_locks.quantity
              )
              OR (
                plan.action = 'revalidate'
                AND product_locks.stock - product_locks.reserved_stock >= product_locks.quantity
              )
            ), FALSE) AS ok
          FROM plan
          CROSS JOIN LATERAL jsonb_array_elements(plan.action_items) AS item
          LEFT JOIN product_locks
            ON product_locks.id = item->>'productId'
          WHERE plan.action IN ('confirm', 'revalidate', 'restock')
          GROUP BY plan.id, plan.action_items, plan.action
        ),
        reservation_updated AS (
          UPDATE order_stock_reservations AS reservation
          SET
            status = CASE plan.action
              WHEN 'confirm' THEN 'committed'
              WHEN 'revalidate' THEN 'committed'
              WHEN 'release' THEN 'released'
              WHEN 'restock' THEN 'restocked'
            END,
            updated_at = ${now}
          FROM plan
          LEFT JOIN inventory_check ON TRUE
          WHERE reservation.order_id = plan.id
            AND (
              (plan.action = 'confirm' AND reservation.status = 'active'
                AND reservation.expires_at > ${now} AND inventory_check.ok)
              OR (plan.action = 'revalidate'
                AND reservation.status IN ('active', 'expired', 'released')
                AND inventory_check.ok)
              OR (plan.action = 'release' AND reservation.status IN ('active', 'expired'))
              OR (plan.action = 'restock' AND reservation.status = 'committed'
                AND inventory_check.ok)
            )
          RETURNING reservation.order_id, reservation.status
        ),
        reservation_inserted AS (
          INSERT INTO order_stock_reservations (
            order_id, items, expires_at, status, created_at, updated_at
          )
          SELECT plan.id, plan.action_items, ${now}, 'committed', ${now}, ${now}
          FROM plan
          JOIN inventory_check ON inventory_check.ok
          WHERE plan.action = 'revalidate'
            AND plan.reservation_status IS NULL
          ON CONFLICT (order_id) DO NOTHING
          RETURNING order_id, status
        ),
        reservation_change AS (
          SELECT order_id, status FROM reservation_updated
          UNION ALL
          SELECT order_id, status FROM reservation_inserted
        ),
        inventory_change AS (
          UPDATE products AS product
          SET stock = CASE
            WHEN plan.action IN ('confirm', 'revalidate') THEN product.stock - product_locks.quantity
            ELSE product.stock + product_locks.quantity
          END
          FROM plan
          CROSS JOIN inventory_check
          JOIN product_locks ON TRUE
          JOIN reservation_change ON reservation_change.order_id = plan.id
          WHERE product.id = product_locks.id
            AND inventory_check.ok
            AND plan.action IN ('confirm', 'revalidate', 'restock')
          RETURNING product.id
        ),
        updated_order AS (
          UPDATE orders AS order_row
          SET status = ${body.status}, updated_at = ${now}
          FROM plan
          WHERE order_row.id = plan.id
            AND (
              plan.action = 'status'
              OR (plan.action = 'release'
                AND (plan.reservation_status IS NULL
                  OR plan.reservation_status IN ('active', 'expired')))
              OR (plan.action = 'confirm'
                AND EXISTS (
                  SELECT 1 FROM reservation_change
                  WHERE reservation_change.order_id = plan.id
                    AND reservation_change.status = 'committed'
                )
                AND (SELECT COUNT(*) FROM inventory_change)
                  = jsonb_array_length(plan.action_items))
              OR (plan.action = 'revalidate'
                AND EXISTS (
                  SELECT 1 FROM reservation_change
                  WHERE reservation_change.order_id = plan.id
                    AND reservation_change.status = 'committed'
                )
                AND (SELECT COUNT(*) FROM inventory_change)
                  = jsonb_array_length(plan.action_items))
              OR (plan.action = 'restock'
                AND EXISTS (
                  SELECT 1 FROM reservation_change
                  WHERE reservation_change.order_id = plan.id
                    AND reservation_change.status = 'restocked'
                )
                AND (SELECT COUNT(*) FROM inventory_change)
                  = jsonb_array_length(plan.action_items))
            )
          RETURNING order_row.*
        )
        SELECT
          plan.id,
          COALESCE(updated_order.order_number, plan.order_number) AS "orderNumber",
          COALESCE(updated_order.customer_name, plan.customer_name) AS "customerName",
          COALESCE(updated_order.customer_phone, plan.customer_phone) AS "customerPhone",
          COALESCE(updated_order.postal_code, plan.postal_code) AS "postalCode",
          COALESCE(updated_order.delivery_address, plan.delivery_address) AS address,
          COALESCE(updated_order.address_number, plan.address_number) AS "addressNumber",
          COALESCE(updated_order.complement, plan.complement) AS complement,
          COALESCE(updated_order.payment_method, plan.payment_method) AS "paymentMethod",
          COALESCE(updated_order.items, plan.items) AS items,
          COALESCE(updated_order.subtotal, plan.subtotal) AS subtotal,
          COALESCE(updated_order.delivery_fee, plan.delivery_fee) AS "deliveryFee",
          COALESCE(updated_order.delivery_method, plan.delivery_method) AS "deliveryMethod",
          COALESCE(updated_order.delivery_distance_km, plan.delivery_distance_km) AS "deliveryDistanceKm",
          COALESCE(updated_order.delivery_fee_status, plan.delivery_fee_status) AS "deliveryFeeStatus",
          COALESCE(updated_order.total, plan.total) AS total,
          COALESCE(updated_order.latitude, plan.latitude) AS latitude,
          COALESCE(updated_order.longitude, plan.longitude) AS longitude,
          COALESCE(updated_order.status, plan.status) AS status,
          COALESCE(updated_order.consent_at, plan.consent_at) AS "consentAt",
          COALESCE(updated_order.created_at, plan.created_at) AS "createdAt",
          COALESCE(updated_order.updated_at, plan.updated_at) AS "updatedAt",
          COALESCE(reservation_change.status, plan.reservation_status) AS "reservationStatus",
          plan.reservation_expires_at AS "reservationExpiresAt",
          CASE
            WHEN updated_order.id IS NOT NULL THEN 'updated'
            WHEN plan.action = 'unchanged' THEN 'unchanged'
            WHEN plan.action IN ('confirm', 'restock') THEN 'stock_conflict'
            WHEN plan.action = 'revalidate' THEN 'stock_conflict'
            ELSE 'invalid_transition'
          END AS outcome
        FROM plan
        LEFT JOIN updated_order ON updated_order.id = plan.id
        LEFT JOIN reservation_change ON reservation_change.order_id = plan.id
        LEFT JOIN inventory_check ON TRUE
      `], { isolationLevel: 'Serializable' });
      const rows = normalizeRows(result);
      if (!rows[0]) {
        res.status(404).json({ ok: false, message: 'Pedido não encontrado.' });
        return;
      }
      if (rows[0].outcome === 'expired') {
        res.status(409).json({
          ok: false,
          message: 'A reserva deste pedido expirou. Confirme a disponibilidade novamente antes de continuar.',
        });
        return;
      }
      if (rows[0].outcome === 'stock_conflict') {
        res.status(409).json({
          ok: false,
          message: 'O estoque mudou e não permite esta alteração. Atualize os produtos e confira os pedidos pendentes.',
        });
        return;
      }
      if (rows[0].outcome === 'invalid_transition') {
        res.status(409).json({
          ok: false,
          message: 'Esta mudança de status não é permitida. Atualize a lista de pedidos.',
        });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      const { outcome, ...item } = rows[0];
      res.status(200).json({ ok: true, item: normalizeOrder(item) });
    } catch (error) {
      if (error?.code === '40001') {
        res.status(409).json({
          ok: false,
          message: 'O estoque foi alterado por outro pedido. Atualize a lista e tente novamente.',
        });
        return;
      }
      console.error('Failed to update order status', error);
      res.status(500).json({ ok: false, message: 'Não foi possível atualizar o pedido.' });
    }
    return;
  }

  if (req.method === 'DELETE') {
    if (!requireAdmin(req, res)) return;
    const id = typeof req.query?.id === 'string' ? req.query.id : '';
    if (!id) {
      res.status(400).json({ ok: false, message: 'ID do pedido obrigatório.' });
      return;
    }

    try {
      await ensureOrdersTable(sql);
      const result = await sql`
        WITH locked_order AS MATERIALIZED (
          SELECT * FROM orders WHERE id = ${id} FOR UPDATE
        ),
        locked_reservation AS MATERIALIZED (
          SELECT reservation.*
          FROM order_stock_reservations AS reservation
          JOIN locked_order ON locked_order.id = reservation.order_id
          FOR UPDATE OF reservation
        ),
        released_reservation AS (
          UPDATE order_stock_reservations AS reservation
          SET status = 'released', updated_at = ${Date.now()}
          FROM locked_order
          WHERE reservation.order_id = locked_order.id
            AND locked_order.status = 'received'
            AND reservation.status IN ('active', 'expired')
          RETURNING reservation.order_id
        ),
        deleted_order AS (
          DELETE FROM orders AS order_row
          USING locked_order
          WHERE order_row.id = locked_order.id
            AND (
              locked_order.status = 'cancelled'
              OR (
                locked_order.status = 'received'
                AND (
                  EXISTS (
                    SELECT 1 FROM released_reservation
                    WHERE released_reservation.order_id = locked_order.id
                  )
                  OR NOT EXISTS (
                    SELECT 1
                    FROM locked_reservation
                    WHERE locked_reservation.status = 'active'
                      AND locked_reservation.expires_at > ${Date.now()}
                  )
                )
              )
            )
          RETURNING order_row.id
        )
        SELECT locked_order.id, locked_order.status,
          deleted_order.id AS deleted_id
        FROM locked_order
        LEFT JOIN deleted_order ON deleted_order.id = locked_order.id
      `;
      const rows = normalizeRows(result);
      if (!rows.length) {
        res.status(404).json({ ok: false, message: 'Pedido não encontrado.' });
        return;
      }
      if (!rows[0].deleted_id) {
        res.status(409).json({
          ok: false,
          message: 'Cancele o pedido antes de excluí-lo. Pedidos recebidos com reserva ativa não podem ser apagados.',
        });
        return;
      }
      res.status(200).json({ ok: true });
    } catch (error) {
      console.error('Failed to delete order', error);
      res.status(500).json({ ok: false, message: 'Não foi possível excluir o pedido.' });
    }
    return;
  }

  res.status(405).json({ ok: false, message: 'Método não permitido.' });
}
