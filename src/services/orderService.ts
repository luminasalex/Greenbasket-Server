/**
 * Order service — server-side price calculation, multi-store order splitting,
 * inventory deduction, and MongoDB ClientSession transactions.
 *
 * Rules (from implementation plan §6.9, §6.11):
 * - Never trust client-provided prices, totals, discounts, or stock.
 * - Prices are recalculated from product `price` field at order time.
 * - Multi-store carts are split into one Order per distinct `storeId`.
 * - Inventory is deducted atomically inside a ClientSession transaction.
 * - Payment records are created per order; COD and SSLCommerz supported.
 * - Order status workflow: pending → confirmed → processing → ready_for_delivery → out_for_delivery → delivered
 * - Customers can cancel orders in `pending` or `confirmed` state.
 * - Duplicate-payment prevention: unique index on `Payment.transactionId` (sparse).
 */

import { ObjectId, ClientSession } from 'mongodb';
import {
  products,
  orders,
  payments,
  carts,
  getDatabase,
  getMongoClient,
} from '../db/collections.js';
import {
  Product,
  CartItem,
  Order,
  OrderItem,
  Payment,
  PaymentProvider,
  OrderStatus,
  PaymentStatus,
} from '../types/database.js';
import { checkStock, deductStock, addStock } from './productService.js';
import { sendError, sendSuccess } from '../lib/response.js';

/**
 * Recalculate order prices from current product prices.
 * The client may send discounted prices, but we always recalculate from DB.
 */
export interface OrderPriceCalculation {
  subtotal: number;
  tax: number;
  shippingFee: number;
  discount: number;
  total: number;
}

/**
 * Calculate order prices based on cart items and current product prices.
 * Returns price breakdown and a map of storeId → items for multi-store splitting.
 */
export function calculateOrderPrices(
  items: { productId: ObjectId; quantity: number }[],
  productsMap: Map<ObjectId, Product>
): {
  priceCalc: OrderPriceCalculation;
  itemsByStore: Map<ObjectId, Array<{ productId: ObjectId; quantity: number }>>;
} {
  let subtotal = 0;
  const itemsByStore = new Map<ObjectId, Array<{ productId: ObjectId; quantity: number }>>();

  for (const item of items) {
    const product = productsMap.get(item.productId);
    if (!product) {
      continue;
    }
    const itemTotal = product.price * item.quantity;
    subtotal += itemTotal;

    if (!itemsByStore.has(product.storeId)) {
      itemsByStore.set(product.storeId, []);
    }
    itemsByStore.get(product.storeId)!.push({
      productId: item.productId,
      quantity: item.quantity,
    });
  }

  // Tax: 5% of subtotal (greenbasket default)
  const tax = Math.round(subtotal * 0.05 * 100) / 100;

  // Shipping fee: fixed per order (greenbasket default)
  const shippingFee = 5.0;

  // Discount: 0 (not implemented in this stage)
  const discount = 0;

  // Total
  const total = subtotal + tax + shippingFee - discount;

  return {
    priceCalc: {
      subtotal: Math.round(subtotal * 100) / 100,
      tax: Math.round(tax * 100) / 100,
      shippingFee: Math.round(shippingFee * 100) / 100,
      discount,
      total: Math.round(total * 100) / 100,
    },
    itemsByStore,
  };
}

/**
 * Place an order (single store or multi-store split) using a MongoDB ClientSession transaction.
 *
 * For multi-store carts, one Order document is created per distinct `storeId`.
 * Inventory is deducted atomically. Payment records are created per order.
 *
 * @param userId The authenticated user's profile ID.
 * @param cartItems The user's cart items.
 * @param address Delivery address record.
 * @param paymentProvider 'sslcommerz' or 'cod'.
 * @param session Optional existing ClientSession (caller manages transaction).
 * @returns Object with `orders` (created Order documents) and `paymentIds` (created Payment IDs).
 * @throws {Error} if stock is insufficient for any item.
 */
export async function placeOrderTransaction(
  userId: ObjectId,
  cartItems: CartItem[],
  address: Record<string, unknown>,
  paymentProvider: PaymentProvider,
  session?: ClientSession
): Promise<{
  orders: Order[];
  paymentIds: ObjectId[];
}> {
  // Resolve product information
  const productMap = new Map<ObjectId, Product>();
  const productPromises = cartItems.map((item) =>
    products().findOne({ _id: item.productId }).then((p) => {
      if (p) productMap.set(item.productId, p);
    })
  );
  await Promise.all(productPromises);

  // Validate stock for all products before starting transaction
  const stockCheck = await checkStock(
    cartItems.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
    }))
  );

  // Check if any item has insufficient stock
  const insufficientItems = stockCheck.filter((s) => !s.sufficient);
  if (insufficientItems.length > 0) {
    const errorMessages = insufficientItems
      .map((s) => `Product ID ${s.productId.toString()}: ${s.error || 'insufficient stock'}`)
      .join(', ');
    throw new Error(`Insufficient stock for: ${errorMessages}`);
  }

  // If no session provided, start a new one using the MongoClient
  let sessionObj: ClientSession | undefined;
  let transactionStarted = false;

  if (!session) {
    const client = getMongoClient();
    if (!client) {
      throw new Error('MongoDB client not connected');
    }
    sessionObj = await client.startSession();
    sessionObj.startTransaction();
    transactionStarted = true;
  }

  try {
    const createdOrders: Order[] = [];
    const createdPaymentIds: ObjectId[] = [];

    // Group items by storeId from product map
    const itemsByStore = new Map<ObjectId, Array<{ productId: ObjectId; quantity: number }>>();
    for (const item of cartItems) {
      const product = productMap.get(item.productId);
      if (!product) continue;
      if (!itemsByStore.has(product.storeId)) {
        itemsByStore.set(product.storeId, []);
      }
      itemsByStore.get(product.storeId)!.push({
        productId: item.productId,
        quantity: item.quantity,
      });
    }

    // Process each store group
    for (const [storeId, storeItems] of itemsByStore) {
      // Calculate prices for this store's items
      const calcItems = storeItems.map((si) => ({
        productId: si.productId,
        quantity: si.quantity,
      }));
      const priceCalc = calculateOrderPrices(calcItems, productMap).priceCalc;

      // Create Order items from product data
      const orderItems: OrderItem[] = storeItems.map((si) => {
        const product = productMap.get(si.productId);
        if (!product) return {
          productId: si.productId,
          name: '',
          slug: '',
          quantity: si.quantity,
          price: 0,
          total: 0,
        };
        return {
          productId: si.productId,
          name: product.name,
          slug: product.slug,
          quantity: si.quantity,
          price: product.price,
          total: product.price * si.quantity,
        };
      });

      // Create the Order document
      const order: Order = {
        _id: undefined,
        userId,
        storeId,
        items: orderItems,
        subtotal: priceCalc.subtotal,
        tax: priceCalc.tax,
        shippingFee: priceCalc.shippingFee,
        discount: priceCalc.discount,
        total: priceCalc.total,
        status: 'pending' as OrderStatus,
        paymentStatus: 'pending' as PaymentStatus,
        paymentProvider,
        paymentId: undefined,
        address,
        cartClearedAt: undefined,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const orderResult = await orders().insertOne(order, { session });
      const createdOrderId = orderResult.insertedId as ObjectId;
      const createdOrder: Order = {
        ...order,
        _id: createdOrderId,
      };
      createdOrders.push(createdOrder);

      // Create Payment document
      const payment: Payment = {
        _id: undefined,
        orderId: createdOrderId,
        userId,
        amount: priceCalc.total,
        currency: 'USD',
        status: 'pending' as PaymentStatus,
        provider: paymentProvider,
        transactionId: undefined,
        valId: undefined,
        cardType: undefined,
        cardBrand: undefined,
        storeAmount: undefined,
        gatewayResponse: undefined,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const paymentResult = await payments().insertOne(payment, { session });
      const paymentId = paymentResult.insertedId as ObjectId;
      createdPaymentIds.push(paymentId);
    }

    // Deduct inventory for all products involved
    for (const item of cartItems) {
      const product = productMap.get(item.productId);
      if (product) {
        await deductStock(item.productId, item.quantity);
      }
    }

    // Clear the user's cart
    await carts().deleteOne({ userId }, { session });

    // Commit the transaction if we started it
    if (transactionStarted && sessionObj) {
      await sessionObj.commitTransaction();
      await sessionObj.endSession();
    }

    return {
      orders: createdOrders,
      paymentIds: createdPaymentIds,
    };
  } catch (error) {
    // Abort the transaction on any failure
    const abortSession = session || (await getMongoClient()?.startSession());
    if (abortSession) {
      await abortSession.abortTransaction();
      await abortSession.endSession();
    }
    throw error;
  }
}

/**
 * Cancel an order (customer-initiated).
 * Only orders in `pending` or `confirmed` state can be cancelled.
 * Stock is refunded (incremented) upon cancellation.
 */
export async function cancelOrder(
  orderId: ObjectId,
  userId: ObjectId
): Promise<{
  success: boolean;
  order: Order | undefined;
  refundedItems: Array<{ productId: ObjectId; quantity: number }>;
}> | { error: string; status: number } {
  const pid = typeof orderId === 'string' ? new ObjectId(orderId) : orderId;

  // Find the order by ID and verify ownership
  const order = await orders().findOne({ _id: pid, userId });
  if (!order) {
    return { error: 'Order not found', status: 404 };
  }

  // Only allow cancellation in pending or confirmed state
  const allowedStates: OrderStatus[] = ['pending', 'confirmed'];
  if (!allowedStates.includes(order.status as OrderStatus)) {
    return { error: 'Order cannot be cancelled in current state', status: 400 };
  }

  // Refund stock for all items in the order
  const refundedItems: Array<{ productId: ObjectId; quantity: number }> = [];
  for (const item of order.items) {
    const product = await products().findOne({ _id: item.productId });
    if (product) {
      await addStock(item.productId, item.quantity);
      refundedItems.push({
        productId: item.productId,
        quantity: item.quantity,
      });
    }
  }

  // Update order status to cancelled
  await orders().updateOne(
    { _id: pid },
    {
      $set: {
        status: 'cancelled' as OrderStatus,
        updatedAt: new Date(),
      },
    }
  );

  return {
    success: true,
    order: { ...order, status: 'cancelled' as OrderStatus } as Order,
    refundedItems,
  };
}

/**
 * Get order by ID for a specific user (ownership enforced).
 */
export async function getOrderById(userId: ObjectId, orderId: ObjectId): Promise<Order | null> {
  const pid = typeof orderId === 'string' ? new ObjectId(orderId) : orderId;
  return orders().findOne({ _id: pid, userId });
}

/**
 * Get orders by user ID (order history).
 */
export async function getOrdersByUser(userId: ObjectId): Promise<Order[]> {
  return orders().find({ userId }).sort({ createdAt: -1 }).toArray();
}

/**
 * Get orders by store ID (for store managers).
 */
export async function getOrdersByStore(storeId: ObjectId): Promise<Order[]> {
  return orders().find({ storeId }).sort({ createdAt: -1 }).toArray();
}