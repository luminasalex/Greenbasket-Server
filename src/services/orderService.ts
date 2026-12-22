import { ClientSession, ObjectId } from 'mongodb';
import {
  carts,
  getMongoClient,
  orders,
  payments,
  products,
  profiles,
  stores,
} from '../db/collections.js';
import {
  Cart,
  Order,
  OrderItem,
  Payment,
  PaymentProvider,
  Product,
  Store,
} from '../types/database.js';
import { isValidMoney } from '../validators/schemas.js';
import { getCustomerProfile } from './customerService.js';
import { addStock, deductStock } from './productService.js';
import { ServiceError } from './serviceError.js';
import { positiveInteger, toObjectId } from './serviceValidation.js';

export interface OrderLine {
  productId: ObjectId;
  quantity: number;
}

export interface OrderPriceCalculation {
  subtotal: number;
  tax: number;
  shippingFee: number;
  discount: number;
  total: number;
}

export interface StoreOrderGroup {
  storeId: ObjectId;
  items: OrderLine[];
}

export function validateCodStoreEligibility(
  store: Pick<Store, 'name' | 'isActive' | 'acceptsCod'> | null
): void {
  if (!store || !store.isActive) {
    throw new ServiceError('A store in this cart is no longer active', 409);
  }
  if (!store.acceptsCod) {
    throw new ServiceError(`${store.name} does not accept cash on delivery`, 400);
  }
}

export function createPendingCodPayment(
  orderId: ObjectId,
  userId: ObjectId,
  storeId: ObjectId,
  amount: number,
  now: Date = new Date()
): Omit<Payment, '_id'> {
  if (!isValidMoney(amount)) {
    throw new ServiceError('COD payment amount is invalid', 400);
  }
  return {
    orderId,
    userId,
    storeId,
    amount,
    currency: 'USD',
    status: 'pending',
    provider: 'cod',
    createdAt: now,
    updatedAt: now,
  };
}

export function getCodCancellationUpdates(): {
  orderPaymentStatus: 'failed';
  paymentStatus: 'failed';
} {
  return { orderPaymentStatus: 'failed', paymentStatus: 'failed' };
}

function getDiscountCents(product: Product, priceCents: number): number {
  if (product.discountPrice === undefined) return 0;
  if (!isValidMoney(product.discountPrice) || product.discountPrice > product.price) {
    throw new ServiceError(
      `Product ${product._id?.toHexString() ?? ''} has an invalid discount price`,
      500
    );
  }
  return Math.max(0, priceCents - Math.round(product.discountPrice * 100));
}

/**
 * Validate and combine duplicate product lines. Client price fields are discarded.
 */
export function normalizeOrderItems(
  items: readonly { productId: ObjectId | string; quantity: number }[]
): OrderLine[] {
  if (!Array.isArray(items) || items.length === 0) {
    throw new ServiceError('At least one cart item is required', 400);
  }

  const grouped = new Map<string, OrderLine>();
  for (const item of items) {
    if (!item || typeof item !== 'object') {
      throw new ServiceError('Cart item is invalid', 400);
    }
    const productId = toObjectId(item.productId, 'Product ID');
    const quantity = positiveInteger(item.quantity);
    const key = productId.toHexString();
    const existing = grouped.get(key);
    const nextQuantity = (existing?.quantity ?? 0) + quantity;
    if (!Number.isSafeInteger(nextQuantity)) {
      throw new ServiceError('Requested quantity is too large', 400);
    }
    grouped.set(key, { productId, quantity: nextQuantity });
  }
  return [...grouped.values()];
}

export function normalizeRefundItems(
  items: readonly { productId: ObjectId | string; quantity: number }[]
): Array<{ productId: ObjectId; quantity: number }> {
  if (!Array.isArray(items)) {
    throw new ServiceError('Stored order items are invalid', 400);
  }

  const grouped = new Map<string, { productId: ObjectId; quantity: number }>();
  for (const item of items) {
    if (!item || typeof item !== 'object') {
      throw new ServiceError('Stored order item is invalid', 400);
    }
    const productId = toObjectId(item.productId, 'Product ID');
    const quantity = positiveInteger(item.quantity, 'Stored order quantity');
    const key = productId.toHexString();
    const existing = grouped.get(key);
    const combinedQuantity = (existing?.quantity ?? 0) + quantity;
    if (!Number.isSafeInteger(combinedQuantity)) {
      throw new ServiceError('Stored order quantity exceeds the supported range', 400);
    }
    grouped.set(key, { productId, quantity: combinedQuantity });
  }
  return [...grouped.values()];
}

/**
 * Calculate one store order using current product prices, 5% tax, and fixed $5 shipping.
 */
export function calculateOrderPrices(
  items: readonly OrderLine[],
  productsById: ReadonlyMap<string, Product>
): {
  priceCalc: OrderPriceCalculation;
  itemsByStore: Map<string, StoreOrderGroup>;
} {
  if (items.length === 0) {
    throw new ServiceError('At least one order item is required', 400);
  }

  let subtotalCents = 0;
  let discountCents = 0;
  const itemsByStore = new Map<string, StoreOrderGroup>();

  for (const item of items) {
    const productId = toObjectId(item.productId, 'Product ID');
    const quantity = positiveInteger(item.quantity);
    const product = productsById.get(productId.toHexString());
    if (!product) {
      throw new ServiceError(`Product ${productId.toHexString()} was not found`, 404);
    }
    if (!isValidMoney(product.price)) {
      throw new ServiceError(
        `Product ${product._id?.toHexString() ?? ''} has an invalid price`,
        500
      );
    }
    if (!product.isActive) {
      throw new ServiceError(`Product ${productId.toHexString()} is no longer available`, 409);
    }
    if (!Number.isSafeInteger(product.stock) || product.stock < 0) {
      throw new ServiceError(`Product ${productId.toHexString()} has invalid stock`, 500);
    }
    if (quantity > product.stock) {
      throw new ServiceError(`Insufficient stock for product ${productId.toHexString()}`, 409);
    }
    if (
      product.comparePrice !== undefined &&
      (!Number.isFinite(product.comparePrice) ||
        product.comparePrice < 0 ||
        product.comparePrice < product.price)
    ) {
      throw new ServiceError(
        `Product ${product._id?.toHexString() ?? ''} has an invalid compare price`,
        500
      );
    }

    const unitPriceCents = Math.round(product.price * 100);
    subtotalCents += unitPriceCents * quantity;
    discountCents += getDiscountCents(product, unitPriceCents) * quantity;
    if (!Number.isSafeInteger(subtotalCents)) {
      throw new ServiceError('Order total exceeds the supported amount', 400);
    }

    const storeKey = product.storeId.toHexString();
    const storeGroup = itemsByStore.get(storeKey) ?? { storeId: product.storeId, items: [] };
    storeGroup.items.push({ productId, quantity });
    itemsByStore.set(storeKey, storeGroup);
  }

  const taxCents = Math.round((subtotalCents - discountCents) * 0.05);
  const shippingCents = 500;
  const totalCents = subtotalCents + taxCents + shippingCents - discountCents;
  if (!Number.isSafeInteger(totalCents)) {
    throw new ServiceError('Order total exceeds the supported amount', 400);
  }
  return {
    priceCalc: {
      subtotal: subtotalCents / 100,
      tax: taxCents / 100,
      shippingFee: shippingCents / 100,
      discount: discountCents / 100,
      total: totalCents / 100,
    },
    itemsByStore,
  };
}

/**
 * Create one order/payment per store and deduct stock in a MongoDB transaction.
 */
export async function placeOrderTransaction(
  userId: ObjectId,
  cartItems: readonly { productId: ObjectId | string; quantity: number }[],
  address: Record<string, unknown>,
  paymentProvider: PaymentProvider,
  session?: ClientSession,
  expectedCart?: Pick<Cart, 'items' | 'updatedAt'>
): Promise<{ orders: Order[]; paymentIds: ObjectId[] }> {
  await getCustomerProfile(userId);
  if (paymentProvider !== 'sslcommerz' && paymentProvider !== 'cod') {
    throw new ServiceError('Invalid payment provider', 400);
  }
  if (!address || typeof address !== 'object' || Array.isArray(address)) {
    throw new ServiceError('A valid delivery address is required', 400);
  }

  const normalizedItems = normalizeOrderItems(cartItems);
  const client = getMongoClient();
  if (!session && !client) {
    throw new ServiceError('MongoDB client not connected', 503);
  }
  const activeSession = session ?? client!.startSession();
  const shouldManageTransaction = !activeSession.inTransaction();
  const ownsSession = !session;

  try {
    if (shouldManageTransaction) activeSession.startTransaction();

    const productIds = normalizedItems.map((item) => item.productId);
    const productList = await products()
      .find({ _id: { $in: productIds } }, { session: activeSession })
      .toArray();
    const productsById = new Map(
      productList.map((product) => [product._id!.toHexString(), product])
    );

    for (const item of normalizedItems) {
      const product = productsById.get(item.productId.toHexString());
      if (!product) {
        throw new ServiceError(`Product ${item.productId.toHexString()} was not found`, 404);
      }
      if (!product.isActive) {
        throw new ServiceError(`${product.name} is no longer available`, 409);
      }
      if (item.quantity > product.stock) {
        throw new ServiceError(`Insufficient stock for ${product.name}`, 409);
      }
    }

    const { itemsByStore } = calculateOrderPrices(normalizedItems, productsById);
    const storeIds = [...itemsByStore.values()].map(({ storeId }) => storeId);
    const activeStores = await stores()
      .find({ _id: { $in: storeIds }, isActive: true }, { session: activeSession })
      .toArray();
    const activeStoresById = new Map(
      activeStores.map((store) => [store._id!.toHexString(), store])
    );

    for (const group of itemsByStore.values()) {
      const store = activeStoresById.get(group.storeId.toHexString());
      if (paymentProvider === 'cod') {
        validateCodStoreEligibility(store ?? null);
      }
    }

    const createdOrders: Order[] = [];
    const createdPaymentIds: ObjectId[] = [];
    const now = new Date();

    for (const group of itemsByStore.values()) {
      const { priceCalc } = calculateOrderPrices(group.items, productsById);
      const orderItems: OrderItem[] = group.items.map((item) => {
        const product = productsById.get(item.productId.toHexString())!;
        const unitPrice = Math.round(product.price * 100) / 100;
        return {
          productId: item.productId,
          name: product.name,
          slug: product.slug,
          quantity: item.quantity,
          price: unitPrice,
          total: Math.round(unitPrice * item.quantity * 100) / 100,
        };
      });

      const order: Omit<Order, '_id'> = {
        userId,
        storeId: group.storeId,
        items: orderItems,
        ...priceCalc,
        status: 'pending',
        paymentStatus: 'pending',
        paymentProvider,
        address,
        createdAt: now,
        updatedAt: now,
      };
      const orderResult = await orders().insertOne(order, { session: activeSession });
      const orderId = orderResult.insertedId;

      const payment: Omit<Payment, '_id'> =
        paymentProvider === 'cod'
          ? createPendingCodPayment(orderId, userId, group.storeId, priceCalc.total, now)
          : {
              orderId,
              userId,
              storeId: group.storeId,
              amount: priceCalc.total,
              currency: 'USD',
              status: 'pending',
              provider: paymentProvider,
              createdAt: now,
              updatedAt: now,
            };
      if (paymentProvider === 'cod') {
        const existingCodPayment = await payments().findOne(
          { orderId, provider: 'cod' },
          { session: activeSession }
        );
        if (existingCodPayment) {
          throw new ServiceError('A COD payment record already exists for this order', 409);
        }
      }
      const paymentResult = await payments().insertOne(payment, { session: activeSession });
      const linkedOrder = await orders().updateOne(
        { _id: orderId, userId },
        { $set: { paymentId: paymentResult.insertedId } },
        { session: activeSession }
      );
      if (linkedOrder.matchedCount !== 1) {
        throw new ServiceError('Could not link payment to order', 500);
      }

      createdOrders.push({
        ...order,
        _id: orderId,
        paymentId: paymentResult.insertedId,
      });
      createdPaymentIds.push(paymentResult.insertedId);
    }

    for (const item of normalizedItems) {
      const product = productsById.get(item.productId.toHexString());
      if (!product) {
        throw new ServiceError(`Product ${item.productId.toHexString()} was not found`, 404);
      }
      const deduction = await deductStock(
        item.productId,
        item.quantity,
        activeSession,
        product.storeId
      );
      if (!deduction.success) {
        throw new ServiceError(
          deduction.error ?? 'Stock changed during checkout; please retry',
          409
        );
      }
    }

    if (expectedCart) {
      const deletion = await carts().deleteOne(
        { userId, items: expectedCart.items, updatedAt: expectedCart.updatedAt },
        { session: activeSession }
      );
      if (deletion.deletedCount !== 1) {
        throw new ServiceError('Cart changed during checkout; please retry', 409);
      }
    } else {
      await carts().deleteOne({ userId }, { session: activeSession });
    }

    if (createdOrders.length !== createdPaymentIds.length) {
      throw new ServiceError('Checkout payment allocation failed', 500);
    }

    if (shouldManageTransaction) await activeSession.commitTransaction();
    return { orders: createdOrders, paymentIds: createdPaymentIds };
  } catch (error) {
    if (shouldManageTransaction && activeSession.inTransaction()) {
      await activeSession.abortTransaction();
    }
    throw error;
  } finally {
    if (ownsSession) await activeSession.endSession();
  }
}

export async function cancelOrder(
  orderId: ObjectId | string,
  userId: ObjectId
): Promise<{
  success: true;
  order: Order;
  refundedItems: Array<{ productId: ObjectId; quantity: number }>;
}> {
  await getCustomerProfile(userId);
  const id = toObjectId(orderId, 'Order ID');
  const client = getMongoClient();
  if (!client) throw new ServiceError('MongoDB client not connected', 503);
  const session = client.startSession();

  try {
    session.startTransaction();
    const order = await orders().findOne({ _id: id, userId }, { session });
    if (!order) throw new ServiceError('Order not found', 404);
    if (!['pending', 'confirmed'].includes(order.status) || order.paymentStatus === 'paid') {
      throw new ServiceError('Order cannot be cancelled in its current state', 409);
    }

    const update = await orders().updateOne(
      {
        _id: id,
        userId,
        status: { $in: ['pending', 'confirmed'] },
        paymentStatus: { $ne: 'paid' },
      },
      {
        $set: {
          status: 'cancelled',
          updatedAt: new Date(),
          ...(order.paymentProvider === 'cod'
            ? { paymentStatus: getCodCancellationUpdates().orderPaymentStatus }
            : {}),
        },
      },
      { session }
    );
    if (update.matchedCount !== 1) {
      throw new ServiceError('Order changed while cancellation was processing', 409);
    }

    if (order.paymentProvider === 'cod') {
      const codCancellation = getCodCancellationUpdates();
      await payments().updateMany(
        { orderId: id, userId, provider: 'cod', status: 'pending' },
        { $set: { status: codCancellation.paymentStatus, updatedAt: new Date() } },
        { session }
      );
    }

    const refundedItems: Array<{ productId: ObjectId; quantity: number }> = [];
    for (const { productId, quantity } of normalizeRefundItems(order.items)) {
      const product = await products().findOne(
        { _id: productId, storeId: order.storeId },
        { session }
      );
      if (!product) {
        throw new ServiceError(
          `Product ${productId.toHexString()} does not belong to this store`,
          409
        );
      }
      const restored = await addStock(productId, quantity, session, order.storeId);
      if (!restored) {
        throw new ServiceError(
          `Product ${productId.toHexString()} could not be restocked safely`,
          409
        );
      }
      refundedItems.push({ productId, quantity });
    }

    await session.commitTransaction();
    return {
      success: true,
      order: { ...order, status: 'cancelled', updatedAt: new Date() },
      refundedItems,
    };
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
}

export async function getOrderById(
  userId: ObjectId,
  orderId: ObjectId | string
): Promise<Order | null> {
  await getCustomerProfile(userId);
  return orders().findOne({ _id: toObjectId(orderId, 'Order ID'), userId });
}

export async function getOrdersByUser(userId: ObjectId): Promise<Order[]> {
  await getCustomerProfile(userId);
  return orders().find({ userId }).sort({ createdAt: -1, _id: -1 }).toArray();
}

/**
 * Store managers are scoped to the store assigned to their server-side profile.
 */
export async function getOrdersByStore(managerProfileId: ObjectId): Promise<Order[]> {
  const manager = await profiles().findOne({
    _id: managerProfileId,
    role: 'store_manager',
    isActive: true,
    isApproved: true,
  });
  if (!manager) {
    throw new ServiceError('Approved store manager profile required', 403);
  }
  if (!manager.storeId) {
    throw new ServiceError('No store is assigned to this manager', 404);
  }
  const store = await stores().findOne({
    _id: manager.storeId,
    ownerId: managerProfileId,
    isActive: true,
  });
  if (!store?._id) {
    throw new ServiceError('No active store is assigned to this manager', 404);
  }
  return orders().find({ storeId: store._id }).sort({ createdAt: -1 }).toArray();
}
