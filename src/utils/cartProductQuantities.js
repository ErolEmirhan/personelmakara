/** Qty shown on a product card includes all variants and gift lines in the current cart. */
export function getCartProductQuantities(cart = []) {
  const quantities = new Map();
  for (const item of cart) {
    const quantity = Number(item?.quantity);
    if (item?.id == null || !Number.isFinite(quantity) || quantity <= 0) continue;
    const key = String(item.id);
    quantities.set(key, (quantities.get(key) || 0) + quantity);
  }
  return quantities;
}
