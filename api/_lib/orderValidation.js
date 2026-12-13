import { calculateDelivery, DELIVERY_METHODS } from './delivery.js';

const PAYMENT_METHODS = new Set(['pix', 'dinheiro', 'cartao']);
const ORDER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isText(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;
}

export function validateCreateOrder(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, message: 'Dados do pedido inválidos.' };
  }
  if (!ORDER_ID_PATTERN.test(data.requestId || '')) {
    return { ok: false, message: 'Identificador do pedido inválido.' };
  }
  if (data.consent !== true) {
    return { ok: false, message: 'É necessário autorizar o uso dos dados para processar o pedido.' };
  }
  if (!isText(data.customerName, 100)) {
    return { ok: false, message: 'Informe um nome válido.' };
  }
  if (!isText(data.customerPhone, 30) || data.customerPhone.replace(/\D/g, '').length < 8
    || data.customerPhone.replace(/\D/g, '').length > 15) {
    return { ok: false, message: 'Informe um telefone válido.' };
  }
  const deliveryMethod = data.deliveryMethod === undefined ? 'scheduled' : data.deliveryMethod;
  if (!DELIVERY_METHODS.has(deliveryMethod)) {
    return { ok: false, message: 'Opção de entrega inválida.' };
  }
  const isPickup = deliveryMethod === 'pickup';
  const postalCode = typeof data.postalCode === 'string' ? data.postalCode.replace(/\D/g, '') : '';
  if (!isPickup && !/^\d{8}$/.test(postalCode)) {
    return { ok: false, message: 'Informe um CEP válido.' };
  }
  if (isPickup && postalCode && !/^\d{8}$/.test(postalCode)) {
    return { ok: false, message: 'Informe um CEP válido.' };
  }
  if (!isPickup && (!isText(data.address, 200) || !isText(data.addressNumber, 30))) {
    return { ok: false, message: 'Informe o endereço e o número.' };
  }
  if (isPickup && ((data.address !== undefined && typeof data.address !== 'string')
    || (typeof data.address === 'string' && data.address.trim().length > 200)
    || (data.addressNumber !== undefined && typeof data.addressNumber !== 'string')
    || (typeof data.addressNumber === 'string' && data.addressNumber.trim().length > 30))) {
    return { ok: false, message: 'O endereço informado é inválido.' };
  }
  if (typeof data.complement !== 'string' || data.complement.trim().length > 100) {
    return { ok: false, message: 'O complemento do endereço é inválido.' };
  }
  if (!PAYMENT_METHODS.has(data.paymentMethod)) {
    return { ok: false, message: 'Forma de pagamento inválida.' };
  }
  if (!Array.isArray(data.items) || data.items.length < 1 || data.items.length > 30) {
    return { ok: false, message: 'O pedido deve conter entre 1 e 30 produtos.' };
  }

  const productIds = new Set();
  const items = [];
  for (const item of data.items) {
    if (!item || typeof item !== 'object' || !isText(item.productId, 100)
      || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) {
      return { ok: false, message: 'Um ou mais produtos do pedido são inválidos.' };
    }
    const productId = item.productId.trim();
    if (productIds.has(productId)) {
      return { ok: false, message: 'O pedido contém produtos repetidos.' };
    }
    productIds.add(productId);
    items.push({ productId, quantity: item.quantity });
  }

  const hasLatitude = data.latitude !== null && data.latitude !== undefined;
  const hasLongitude = data.longitude !== null && data.longitude !== undefined;
  if (hasLatitude !== hasLongitude) {
    return { ok: false, message: 'As coordenadas de localização estão incompletas.' };
  }
  const latitude = hasLatitude ? Number(data.latitude) : null;
  const longitude = hasLongitude ? Number(data.longitude) : null;
  if (hasLatitude && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
    return { ok: false, message: 'As coordenadas de localização são inválidas.' };
  }

  const hasDeliveryLatitude = data.deliveryLatitude !== null && data.deliveryLatitude !== undefined;
  const hasDeliveryLongitude = data.deliveryLongitude !== null && data.deliveryLongitude !== undefined;
  if (hasDeliveryLatitude !== hasDeliveryLongitude) {
    return { ok: false, message: 'As coordenadas de entrega estão incompletas.' };
  }
  const deliveryLatitude = hasDeliveryLatitude ? Number(data.deliveryLatitude) : null;
  const deliveryLongitude = hasDeliveryLongitude ? Number(data.deliveryLongitude) : null;
  if (hasDeliveryLatitude && (!Number.isFinite(deliveryLatitude) || deliveryLatitude < -90
    || deliveryLatitude > 90 || !Number.isFinite(deliveryLongitude)
    || deliveryLongitude < -180 || deliveryLongitude > 180)) {
    return { ok: false, message: 'As coordenadas de entrega são inválidas.' };
  }

  return {
    ok: true,
    value: {
      requestId: data.requestId.toLowerCase(),
      customerName: data.customerName.trim(),
      customerPhone: data.customerPhone.trim(),
      postalCode: isPickup ? '' : postalCode,
      address: isPickup ? '' : data.address.trim(),
      addressNumber: isPickup ? '' : data.addressNumber.trim(),
      complement: isPickup ? '' : data.complement.trim(),
      deliveryMethod,
      deliveryLatitude: isPickup ? null : deliveryLatitude,
      deliveryLongitude: isPickup ? null : deliveryLongitude,
      paymentMethod: data.paymentMethod,
      items,
      latitude,
      longitude,
    },
  };
}

export function calculateOrderTotals(items, delivery = {}) {
  const subtotalCents = items.reduce(
    (total, item) => total + Math.round(Number(item.unitPrice) * 100) * item.quantity,
    0,
  );
  const { feeCents, status } = calculateDelivery({
    method: delivery.method || 'scheduled',
    subtotalCents,
    distanceKm: delivery.distanceKm ?? null,
  });

  return {
    subtotal: subtotalCents / 100,
    deliveryFee: feeCents / 100,
    deliveryFeeStatus: status,
    total: (subtotalCents + feeCents) / 100,
  };
}
