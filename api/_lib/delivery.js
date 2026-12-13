// Regras da entrega híbrida da Loja da Eliane.
// Mantenha estes valores em sincronia com CONFIG.delivery em frontend/js/data.js.
export const DELIVERY_CONFIG = {
  storeLatitude: -3.018525,
  storeLongitude: -59.963452,
  freeDeliveryThresholdCents: 20000,
  discountCents: 1500,
  freeScheduledMaxDistanceKm: 10,
  // Faixas da entrega programada: [distância máxima em km, taxa em centavos].
  scheduledBands: [
    [5, 1000],
    [10, 1500],
    [15, 2000],
    [20, 2500],
  ],
};

export const DELIVERY_METHODS = new Set(['scheduled', 'immediate', 'pickup']);

export function haversineKm(latitudeA, longitudeA, latitudeB, longitudeB) {
  const toRadians = degrees => degrees * Math.PI / 180;
  const deltaLatitude = toRadians(latitudeB - latitudeA);
  const deltaLongitude = toRadians(longitudeB - longitudeA);
  const a = Math.sin(deltaLatitude / 2) ** 2
    + Math.cos(toRadians(latitudeA)) * Math.cos(toRadians(latitudeB))
    * Math.sin(deltaLongitude / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function deliveryDistanceKm(latitude, longitude) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return haversineKm(
    DELIVERY_CONFIG.storeLatitude,
    DELIVERY_CONFIG.storeLongitude,
    latitude,
    longitude,
  );
}

export function scheduledBaseFeeCents(distanceKm) {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return null;
  const band = DELIVERY_CONFIG.scheduledBands.find(([maxKm]) => distanceKm <= maxKm);
  return band ? band[1] : null;
}

// Retorna a taxa que entra no total do pedido. Quando o valor ainda será
// confirmado no WhatsApp (imediata via Uber, distância desconhecida ou acima
// de 20 km), feeCents é 0 e status é 'to_confirm': o total é parcial.
export function calculateDelivery({ method, subtotalCents, distanceKm }) {
  if (method === 'pickup') {
    return { feeCents: 0, status: 'pickup', baseFeeCents: 0, discountCents: 0 };
  }
  if (method === 'immediate') {
    return {
      feeCents: 0,
      status: 'to_confirm',
      baseFeeCents: scheduledBaseFeeCents(distanceKm),
      discountCents: subtotalCents >= DELIVERY_CONFIG.freeDeliveryThresholdCents
        ? DELIVERY_CONFIG.discountCents
        : 0,
    };
  }
  const baseFeeCents = scheduledBaseFeeCents(distanceKm);
  if (baseFeeCents === null) {
    return { feeCents: 0, status: 'to_confirm', baseFeeCents: null, discountCents: 0 };
  }
  if (subtotalCents >= DELIVERY_CONFIG.freeDeliveryThresholdCents) {
    if (distanceKm <= DELIVERY_CONFIG.freeScheduledMaxDistanceKm) {
      return { feeCents: 0, status: 'free', baseFeeCents, discountCents: baseFeeCents };
    }
    const feeCents = Math.max(0, baseFeeCents - DELIVERY_CONFIG.discountCents);
    return {
      feeCents,
      status: feeCents === 0 ? 'free' : 'fixed',
      baseFeeCents,
      discountCents: baseFeeCents - feeCents,
    };
  }
  return { feeCents: baseFeeCents, status: 'fixed', baseFeeCents, discountCents: 0 };
}
