/**
 * Checkout service — checkout orchestration.
 *
 * Rules (from implementation plan §6.9):
 * - Customer calls POST /api/checkout with paymentProvider choice.
 * - Cart items are grouped by storeId; one Order per store is created.
 * - Order placement runs inside a MongoDB ClientSession transaction.
 * - Price calculation is server-side only (never trusts client totals).
 * - After transaction commit, customer is redirected to payment gateway
 *   (SSLCommerz initiate or COD selection).
 * - Customer receives one consolidated checkout UI but multiple order IDs
 *   behind the scenes (multi-store split).
 */

import { ObjectId } from 'mongodb';
import { carts, products } from '../db/collections.js';
import { Order, OrderItem, Payment, PaymentProvider, Product } from '../types/database.js';
import {
  calculateOrderPrices,
  placeOrderTransaction,
} from './orderService.js';
import { getCartItemCount, calculateCartTotal } from './cartService.js';
import { sendError, sendSuccess } from '../lib/response.js';

/**
 * Checkout request body (validated at controller boundary).
 */
export interface CheckoutRequest {
  paymentProvider: PaymentProvider;
  address: Record<string, unknown>;
}

/**
 * Execute the checkout flow.
 *
 * Steps:
 * 1. Retrieve the user's cart.
 * 2. Validate that cart has items.
 * 3. Validate product stock (already checked at add time, but re-validate here for safety).
 * 4. Place the order(s) inside a ClientSession transaction:
 *    - One Order per distinct storeId (multi-store split).
 *    - Inventory deduction atomically.
 *    - Payment record created per Order.
 *    - Cart cleared on successful commit.
 * 5. Return order IDs and payment information.
 *
 * @param userId The authenticated user's profile ID.
 * @param request Checkout request with paymentProvider and address.
 * @returns Order orchestration result with orders, payment IDs, and cart summary.
 */
export async function executeCheckout(
  userId: ObjectId,
  request: CheckoutRequest
): Promise<{
  success: boolean;
  orders: Array<{ orderId: ObjectId; order: Order; paymentId: ObjectId }>;
  error?: string;
  status?: number;
}> {
  // Retrieve the user's cart
  const cart = await carts().findOne({ userId });
  if (!cart || !cart.items || cart.items.length === 0) {
    return { success: false, orders: [], error: 'Cart is empty', status: 400 };
  }

  // Validate payment provider
  const validProviders: PaymentProvider[] = ['sslcommerz', 'cod'];
  if (!validProviders.includes(request.paymentProvider)) {
    return { success: false, orders: [], error: 'Invalid payment provider', status: 400 };
  }

  // Prepare cart items for order placement
  const cartItems = cart.items.map((item): { productId: ObjectId; quantity: number; priceAtAdd: number } => ({
    productId: item.productId,
    quantity: item.quantity,
    priceAtAdd: item.priceAtAdd,
  }));

  // Execute the transactional order placement
  let result: { orders: Order[]; paymentIds: ObjectId[] };
  try {
    result = await placeOrderTransaction(
      userId,
      cartItems,
      request.address,
      request.paymentProvider
    );
  } catch (error: any) {
    // Stock validation failed or transaction error
    return { success: false, orders: [], error: error.message || 'Checkout failed', status: 500 };
  }

  // Build the response with order details
  // Pair each order with its corresponding payment ID by index
  const pairedOrders = result.orders.map((_order, index) => ({
    orderId: result.paymentIds[index] as ObjectId,
    order: _order,
    paymentId: result.paymentIds[index] as ObjectId,
  }));

  return {
    success: true,
    orders: pairedOrders,
  };
}

/**
 * Get checkout summary for the user's cart (prices recalculated server-side).
 */
export async function getCheckoutSummaryAsync(
  userId: ObjectId
): Promise<{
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
  const cart = await carts().findOne({ userId });
  if (!cart || !cart.items || cart.items.length === 0) {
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

  // Build cart items array for price calculation
  const cartItems = cart.items.map((item): { productId: ObjectId; quantity: number; priceAtAdd: number } => ({
    productId: item.productId,
    quantity: item.quantity,
    priceAtAdd: item.priceAtAdd,
  }));

  // Resolve products
  const productMap = new Map<ObjectId, Product>();
  cartItems.forEach((item) => {
    const product = await products().findOne({ _id: item.productId });
    if (product) productMap.set(item.productId, product);
  });

  // Calculate prices
  const { priceCalc, itemsByStore } = calculateOrderPrices(
    cartItems.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
    })),
    productMap
  );

  return {
    cartItemCount: getCartItemCount(cart),
    subtotal: priceCalc.subtotal,
    tax: priceCalc.tax,
    shippingFee: priceCalc.shippingFee,
    discount: priceCalc.discount,
    total: priceCalc.total,
    itemsByStore: Array.from(itemsByStore.entries()).map(
      ([storeId, items]) => ({
        storeId,
        productCount: items.length,
        estimatedTotal: items.reduce(
          (sum, item) => {
            const product = productMap.get(item.productId);
            return sum + (product?.price ?? 0) * item.quantity;
          },
          0
        ),
      })
    ),
  };
}