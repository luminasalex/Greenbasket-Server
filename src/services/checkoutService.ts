import { ObjectId } from 'mongodb';
import { addresses, carts, products, stores } from '../db/collections.js';
import { Address, Order, PaymentProvider, Product } from '../types/database.js';
import { getCartItemCount } from './cartService.js';
import { getCustomerProfile } from './customerService.js';
import { ServiceError } from './serviceError.js';
import { addressCreateSchema } from '../validators/schemas.js';
import {
  calculateOrderPrices,
  normalizeOrderItems,
  placeOrderTransaction,
} from './orderService.js';
import { checkStock } from './productService.js';
import { toObjectId } from './serviceValidation.js';

export interface CheckoutRequest {
  paymentProvider: PaymentProvider;
  addressId: ObjectId | string;
}

export interface CheckoutOrder {
  orderId: ObjectId;
  order: Order;
  paymentId: ObjectId;
}

function toAddressSnapshot(address: Address): Record<string, unknown> {
  const parsed = addressCreateSchema.safeParse({
    label: address.label,
    firstName: address.firstName,
    lastName: address.lastName,
    street: address.street,
    city: address.city,
    state: address.state,
    zipCode: address.zipCode,
    country: address.country,
    phone: address.phone,
  });
  if (!parsed.success) {
    throw new ServiceError('Saved delivery address is invalid', 400);
  }
  return {
    label: parsed.data.label,
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
    street: parsed.data.street,
    city: parsed.data.city,
    state: parsed.data.state,
    zipCode: parsed.data.zipCode,
    country: parsed.data.country,
    phone: parsed.data.phone,
  };
}

function mapProductsToCartItems(
  items: ReturnType<typeof normalizeOrderItems>,
  productList: Product[]
): Map<string, Product> {
  const found = new Map(productList.map((product) => [product._id!.toHexString(), product]));
  for (const item of items) {
    const product = found.get(item.productId.toHexString());
    if (!product) {
      throw new ServiceError(`Product ${item.productId.toHexString()} was not found`, 404);
    }
  }
  return found;
}

/**
 * Validate ownership of the saved address, then atomically place the checkout.
 */
export async function executeCheckout(
  userId: ObjectId,
  request: CheckoutRequest
): Promise<{ success: true; orders: CheckoutOrder[] }> {
  await getCustomerProfile(userId);
  if (!request || typeof request !== 'object') {
    throw new ServiceError('Checkout request is invalid', 400);
  }
  if (request.paymentProvider !== 'sslcommerz' && request.paymentProvider !== 'cod') {
    throw new ServiceError('Invalid payment provider', 400);
  }

  const addressId = toObjectId(request.addressId, 'Address ID');
  const address = await addresses().findOne({ _id: addressId, userId });
  if (!address) {
    throw new ServiceError('Delivery address not found', 404);
  }

  const cart = await carts().findOne({ userId });
  if (!cart?.items.length) {
    throw new ServiceError('Cart is empty', 400);
  }

  const cartItems = normalizeOrderItems(cart.items);
  const { orders: createdOrders, paymentIds } = await placeOrderTransaction(
    userId,
    cartItems,
    toAddressSnapshot(address),
    request.paymentProvider,
    undefined,
    cart
  );

  if (createdOrders.length !== paymentIds.length) {
    throw new ServiceError('Checkout payment allocation failed', 500);
  }

  return {
    success: true,
    orders: createdOrders.map((order, index) => {
      const orderId = order._id;
      const paymentId = paymentIds[index];
      if (!orderId || !paymentId) {
        throw new ServiceError('Checkout returned incomplete order data', 500);
      }
      return { orderId, order, paymentId };
    }),
  };
}

/**
 * Recalculate a checkout estimate from active products, including one shipping
 * fee per store. The estimate does not reserve stock.
 */
export async function getCheckoutSummaryAsync(userId: ObjectId): Promise<{
  cartItemCount: number;
  subtotal: number;
  tax: number;
  shippingFee: number;
  discount: number;
  total: number;
  itemsByStore: Array<{
    storeId: ObjectId;
    productCount: number;
    estimatedTotal: number;
  }>;
}> {
  await getCustomerProfile(userId);
  const cart = await carts().findOne({ userId });
  if (!cart?.items.length) {
    return {
      cartItemCount: 0,
      subtotal: 0,
      tax: 0,
      shippingFee: 0,
      discount: 0,
      total: 0,
      itemsByStore: [],
    };
  }

  const items = normalizeOrderItems(cart.items);
  const stockResults = await checkStock(items);
  const unavailable = stockResults.find((item) => !item.sufficient);
  if (unavailable) {
    throw new ServiceError(unavailable.error ?? 'Product is unavailable', 409);
  }

  const productList = await products()
    .find({ _id: { $in: items.map((item) => item.productId) }, isActive: true })
    .toArray();
  const productsById = mapProductsToCartItems(items, productList);
  const { itemsByStore } = calculateOrderPrices(items, productsById);
  const activeStoreIds = await stores()
    .find(
      { _id: { $in: [...itemsByStore.values()].map(({ storeId }) => storeId) }, isActive: true },
      { projection: { _id: 1 } }
    )
    .toArray();
  if (activeStoreIds.length !== itemsByStore.size) {
    throw new ServiceError('A store in this cart is no longer active', 409);
  }

  let subtotalCents = 0;
  let taxCents = 0;
  let shippingCents = 0;
  let discountCents = 0;
  const storeSummaries = [];
  for (const group of itemsByStore.values()) {
    const { priceCalc } = calculateOrderPrices(group.items, productsById);
    subtotalCents += Math.round(priceCalc.subtotal * 100);
    taxCents += Math.round(priceCalc.tax * 100);
    shippingCents += Math.round(priceCalc.shippingFee * 100);
    discountCents += Math.round(priceCalc.discount * 100);
    storeSummaries.push({
      storeId: group.storeId,
      productCount: group.items.length,
      estimatedTotal: priceCalc.subtotal,
    });
  }

  const subtotal = subtotalCents / 100;
  const tax = taxCents / 100;
  const shippingFee = shippingCents / 100;
  const discount = discountCents / 100;
  return {
    cartItemCount: getCartItemCount(cart),
    subtotal,
    tax,
    shippingFee,
    discount,
    total: subtotal + tax + shippingFee - discount,
    itemsByStore: storeSummaries,
  };
}
