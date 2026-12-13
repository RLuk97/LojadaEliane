import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateOrderTotals, validateCreateOrder } from '../api/_lib/orderValidation.js';
import { calculateDelivery, deliveryDistanceKm } from '../api/_lib/delivery.js';

const validPayload = {
  requestId: '4b9e6d5f-0fa3-4f66-87d1-92d7847081f3',
  consent: true,
  customerName: 'Cliente',
  customerPhone: '(92) 99999-1234',
  postalCode: '69000-000',
  address: 'Rua das Flores, Manaus',
  addressNumber: '10',
  complement: '',
  paymentMethod: 'pix',
  items: [{ productId: 'produto-1', quantity: 1 }],
  latitude: null,
  longitude: null,
};

test('validates checkout data and normalizes CEP and product IDs', () => {
  const result = validateCreateOrder(validPayload);

  assert.equal(result.ok, true);
  assert.equal(result.value.postalCode, '69000000');
  assert.deepEqual(result.value.items, [{ productId: 'produto-1', quantity: 1 }]);
  assert.equal(result.value.latitude, null);
});

test('requires explicit consent and valid customer and item data', () => {
  assert.equal(validateCreateOrder({ ...validPayload, consent: false }).ok, false);
  assert.equal(validateCreateOrder({ ...validPayload, customerName: '' }).ok, false);
  assert.equal(validateCreateOrder({ ...validPayload, items: [{ productId: 'produto-1', quantity: 0 }] }).ok, false);
});

test('accepts GPS coordinates only as a valid complete pair', () => {
  assert.equal(validateCreateOrder({ ...validPayload, latitude: -3.1, longitude: -60.0 }).ok, true);
  assert.equal(validateCreateOrder({ ...validPayload, latitude: -3.1 }).ok, false);
  assert.equal(validateCreateOrder({ ...validPayload, latitude: 91, longitude: 0 }).ok, false);
});

test('calculates scheduled delivery bands from server-side prices using cents', () => {
  const items = [{ unitPrice: 80, quantity: 1 }];
  assert.deepEqual(
    calculateOrderTotals(items, { method: 'scheduled', distanceKm: 3 }),
    { subtotal: 80, deliveryFee: 10, deliveryFeeStatus: 'fixed', total: 90 },
  );
  assert.equal(calculateOrderTotals(items, { method: 'scheduled', distanceKm: 8 }).total, 95);
  assert.equal(calculateOrderTotals(items, { method: 'scheduled', distanceKm: 12 }).total, 100);
  assert.equal(calculateOrderTotals(items, { method: 'scheduled', distanceKm: 18 }).total, 105);
});

test('applies the R$ 200 benefit to scheduled delivery', () => {
  const items = [{ unitPrice: 250, quantity: 1 }];
  assert.deepEqual(
    calculateOrderTotals(items, { method: 'scheduled', distanceKm: 8 }),
    { subtotal: 250, deliveryFee: 0, deliveryFeeStatus: 'free', total: 250 },
  );
  assert.deepEqual(
    calculateOrderTotals(items, { method: 'scheduled', distanceKm: 14 }),
    { subtotal: 250, deliveryFee: 5, deliveryFeeStatus: 'fixed', total: 255 },
  );
});

test('never invents a fee for immediate, unknown or far delivery', () => {
  assert.deepEqual(
    calculateDelivery({ method: 'scheduled', subtotalCents: 8000, distanceKm: 25 }),
    { feeCents: 0, status: 'to_confirm', baseFeeCents: null, discountCents: 0 },
  );
  assert.equal(
    calculateDelivery({ method: 'scheduled', subtotalCents: 8000, distanceKm: null }).status,
    'to_confirm',
  );
  assert.deepEqual(
    calculateOrderTotals([{ unitPrice: 80, quantity: 1 }], { method: 'immediate', distanceKm: 8 }),
    { subtotal: 80, deliveryFee: 0, deliveryFeeStatus: 'to_confirm', total: 80 },
  );
  assert.equal(
    calculateDelivery({ method: 'immediate', subtotalCents: 25000, distanceKm: 8 }).discountCents,
    1500,
  );
});

test('pickup is free and does not require a delivery address', () => {
  assert.deepEqual(
    calculateOrderTotals([{ unitPrice: 80, quantity: 1 }], { method: 'pickup' }),
    { subtotal: 80, deliveryFee: 0, deliveryFeeStatus: 'pickup', total: 80 },
  );
  const result = validateCreateOrder({
    ...validPayload,
    deliveryMethod: 'pickup',
    postalCode: '',
    address: '',
    addressNumber: '',
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.deliveryMethod, 'pickup');
  assert.equal(result.value.address, '');
});

test('validates delivery method and delivery coordinates', () => {
  assert.equal(validateCreateOrder({ ...validPayload, deliveryMethod: 'drone' }).ok, false);
  assert.equal(validateCreateOrder({ ...validPayload, deliveryLatitude: -3.1 }).ok, false);
  const result = validateCreateOrder({
    ...validPayload,
    deliveryMethod: 'immediate',
    deliveryLatitude: -3.1,
    deliveryLongitude: -60.0,
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.deliveryMethod, 'immediate');
});

test('measures straight-line distance from the store', () => {
  assert.equal(deliveryDistanceKm(null, null), null);
  const distance = deliveryDistanceKm(-3.018525, -59.963452);
  assert.ok(Math.abs(distance) < 0.001);
});
