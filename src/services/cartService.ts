import { ObjectId } from 'mongodb';
import { carts, products } from '../db/collections.js';
import { Cart, CartItem } from '../types/database.js';
import { isValidMoney } from '../validators/schemas.js';
import { getCustomerProfile } from './customerService.js';
import { ServiceError } from './serviceError.js';
import { nonNegativeInteger, positiveInteger, toObjectId } from './serviceValidation.js';

const MAX_CART_WRITE_ATTEMPTS = 5;

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

async function getRequiredCart(userId: ObjectId): Promise<Cart> {
  const cart = await carts().findOne({ userId });
  if (!cart) {
    throw new ServiceError('Cart not found', 404);
  }
  return cart;
}

export async function getUserCart(userId: ObjectId): Promise<Cart | null> {
  await getCustomerProfile(userId);
  return carts().findOne({ userId });
}

/**
 * Add an item using the current database price. Client-supplied prices are ignored.
 */
export async function addItemToCart(
  userId: ObjectId,
  productId: ObjectId | string,
  quantity: number,
  _priceAtAdd?: number
): Promise<{ cart: Cart; item: CartItem }> {
  await getCustomerProfile(userId);
  const id = toObjectId(productId, 'Product ID');
  const amount = positiveInteger(quantity);
  const product = await products().findOne({ _id: id });
  if (!product) {
    throw new ServiceError('Product not found', 404);
  }
  if (!product.isActive) {
    throw new ServiceError('Product is inactive', 409);
  }
  if (amount > product.stock) {
    throw new ServiceError('Insufficient stock', 409);
  }

  const newItem: CartItem = { productId: id, quantity: amount, priceAtAdd: product.price };
  for (let attempt = 0; attempt < MAX_CART_WRITE_ATTEMPTS; attempt += 1) {
    const cart = await carts().findOne({ userId });
    if (!cart) {
      try {
        const newCart: Omit<Cart, '_id'> = {
          userId,
          items: [newItem],
          updatedAt: new Date(),
        };
        const inserted = await carts().insertOne(newCart);
        return { cart: { ...newCart, _id: inserted.insertedId }, item: newItem };
      } catch (error) {
        if (isDuplicateKeyError(error)) continue;
        throw error;
      }
    }

    const currentItem = cart.items.find((item) => item.productId.equals(id));
    if (currentItem) {
      const currentQuantity = positiveInteger(currentItem.quantity, 'Stored cart quantity');
      const nextQuantity = currentQuantity + amount;
      if (!Number.isSafeInteger(nextQuantity) || nextQuantity > product.stock) {
        throw new ServiceError('Requested quantity exceeds available stock', 409);
      }
      const update = await carts().updateOne(
        {
          userId,
          items: { $elemMatch: { productId: id, quantity: currentQuantity } },
        },
        {
          $inc: { 'items.$.quantity': amount },
          $set: { 'items.$.priceAtAdd': product.price, updatedAt: new Date() },
        }
      );
      if (update.matchedCount === 0) continue;
    } else {
      const update = await carts().updateOne(
        { userId, items: { $not: { $elemMatch: { productId: id } } } },
        { $push: { items: newItem }, $set: { updatedAt: new Date() } }
      );
      if (update.matchedCount === 0) continue;
    }

    const updatedCart = await carts().findOne({ userId });
    if (!updatedCart) {
      throw new ServiceError('Cart update could not be confirmed', 500);
    }
    const savedItem = updatedCart.items.find((item) => item.productId.equals(id));
    if (!savedItem) {
      throw new ServiceError('Cart item update could not be confirmed', 500);
    }
    return { cart: updatedCart, item: savedItem };
  }

  throw new ServiceError('Cart changed concurrently; retry the request', 409);
}

export async function updateItemQuantity(
  userId: ObjectId,
  productId: ObjectId | string,
  newQuantity: number
): Promise<{ cart: Cart; item?: CartItem }> {
  await getCustomerProfile(userId);
  const id = toObjectId(productId, 'Product ID');
  const quantity = nonNegativeInteger(newQuantity);

  if (quantity === 0) {
    const cart = await carts().findOne({ userId });
    if (!cart) throw new ServiceError('Cart not found', 404);
    if (!cart.items.some((item) => item.productId.equals(id))) {
      throw new ServiceError('Item not found in cart', 404);
    }

    await carts().updateOne(
      { userId },
      { $pull: { items: { productId: id } }, $set: { updatedAt: new Date() } }
    );
    return { cart: await getRequiredCart(userId) };
  }

  const product = await products().findOne({ _id: id });
  if (!product) throw new ServiceError('Product not found', 404);
  if (!product.isActive) throw new ServiceError('Product is inactive', 409);
  if (quantity > product.stock)
    throw new ServiceError('Requested quantity exceeds available stock', 409);

  const result = await carts().updateOne(
    { userId, items: { $elemMatch: { productId: id } } },
    {
      $set: {
        'items.$.quantity': quantity,
        'items.$.priceAtAdd': product.price,
        updatedAt: new Date(),
      },
    }
  );
  if (result.matchedCount === 0) {
    throw new ServiceError('Item not found in cart', 404);
  }

  const updatedCart = await getRequiredCart(userId);
  return {
    cart: updatedCart,
    item: updatedCart.items.find((item) => item.productId.equals(id)),
  };
}

export async function removeItemFromCart(
  userId: ObjectId,
  productId: ObjectId | string
): Promise<Cart | null> {
  await getCustomerProfile(userId);
  const id = toObjectId(productId, 'Product ID');
  const result = await carts().updateOne(
    { userId, items: { $elemMatch: { productId: id } } },
    { $pull: { items: { productId: id } }, $set: { updatedAt: new Date() } }
  );

  if (result.matchedCount === 0) {
    return carts().findOne({ userId });
  }
  return getRequiredCart(userId);
}

export async function clearCart(userId: ObjectId): Promise<boolean> {
  await getCustomerProfile(userId);
  const result = await carts().deleteOne({ userId });
  return result.deletedCount > 0;
}

export function getCartItemCount(cart: Cart | null): number {
  return cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
}

/**
 * Return the product subtotal using current database prices, never cart snapshots.
 */
export async function calculateCartTotal(cart: Cart | null): Promise<number> {
  if (!cart?.items.length) return 0;

  const items = cart.items.map((item) => ({
    productId: toObjectId(item.productId, 'Product ID'),
    quantity: positiveInteger(item.quantity),
  }));
  const productList = await products()
    .find({ _id: { $in: items.map((item) => item.productId) }, isActive: true })
    .toArray();
  const productsById = new Map(productList.map((product) => [product._id!.toHexString(), product]));

  let totalCents = 0;
  for (const item of items) {
    const product = productsById.get(item.productId.toHexString());
    if (!product) {
      throw new ServiceError(`Product ${item.productId.toHexString()} is unavailable`, 409);
    }
    if (!product.isActive) {
      throw new ServiceError(`Product ${item.productId.toHexString()} is unavailable`, 409);
    }
    if (!Number.isSafeInteger(product.stock) || item.quantity > product.stock) {
      throw new ServiceError(`Insufficient stock for product ${item.productId.toHexString()}`, 409);
    }
    if (!isValidMoney(product.price)) {
      throw new ServiceError(`Product ${item.productId.toHexString()} has an invalid price`, 500);
    }
    const lineCents = Math.round(product.price * 100) * item.quantity;
    if (!Number.isSafeInteger(lineCents) || !Number.isSafeInteger(totalCents + lineCents)) {
      throw new ServiceError('Cart total exceeds the supported amount', 400);
    }
    totalCents += lineCents;
  }
  return totalCents / 100;
}
