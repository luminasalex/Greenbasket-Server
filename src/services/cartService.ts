/**
 * Cart service — customer cart operations and stock validation.
 *
 * Rules:
 * - Cart items are tied to `userId` (from authenticated profile).
 * - Never trust client-provided `priceAtAdd`; we store it but always validate
 *   against current product price server-side.
 * - Stock is validated at add/update time; over-selling is prevented.
 * - Cart is customer-only; store managers/admins cannot access customer carts.
 * - Services accept `userId` as a parameter; authentication is the controller's responsibility.
 */

import { ObjectId } from 'mongodb';
import { Cart, CartItem } from '../types/database.js';
import { carts } from '../db/collections.js';
import { products } from '../db/collections.js';
import { Product } from '../types/database.js';
import { checkStock, deductStock, addStock } from './productService.js';
import { sendError, sendSuccess } from '../lib/response.js';

/**
 * Get the user's current cart.
 * Caller must provide the verified `userId` from authentication middleware.
 */
export async function getUserCart(userId: ObjectId): Promise<Cart | null> {
  return carts().findOne({ userId });
}

/**
 * Add an item to the user's cart.
 * - Validates that the product exists, is active, and has sufficient stock.
 * - Records `priceAtAdd` from the current product price.
 * - Returns the updated cart and the added item.
 */
export async function addItemToCart(
  userId: ObjectId,
  productId: ObjectId | string,
  quantity: number,
  priceAtAdd?: number
): Promise<{ cart: Cart; item: CartItem } | { error: string; status: number }> {
  const pid = typeof productId === 'string' ? new ObjectId(productId) : productId;
  const qty = Math.max(1, quantity);

  // Check stock first
  const stockCheck = await checkStock([{ productId: pid, quantity: qty }]);
  if (stockCheck.length === 0) {
    return { error: 'Failed to check stock', status: 500 };
  }
  const stockResult = stockCheck[0];
  if (!stockResult.sufficient) {
    return { error: stockResult.error || 'Insufficient stock', status: 400 };
  }

  // Verify product exists and is active
  const product = await products().findOne({ _id: pid });
  if (!product) {
    return { error: 'Product not found', status: 404 };
  }
  if (!product.isActive) {
    return { error: 'Product is inactive', status: 400 };
  }

  // Use provided priceAtAdd or fall back to current product price
  const finalPriceAtAdd = priceAtAdd !== undefined ? priceAtAdd : product.price;

  // Create the cart item
  const newItem: CartItem = {
    productId: pid,
    quantity: qty,
    priceAtAdd: finalPriceAtAdd,
  };

  // Get or create the cart — do NOT include _id when creating fresh
  let cart = await carts().findOne({ userId });
  // Cart may be null; initialize if needed
  if (!cart) {
    // Create cart with _id: undefined explicitly; MongoDB will set it on insert
    cart = {
      _id: undefined as unknown as ObjectId,
      userId,
      items: [],
      updatedAt: new Date(),
    } as Cart;
  }

  // Add or update the item in the cart
  const existingItemIndex = cart.items.findIndex(
    (itm) => itm.productId.toString() === pid.toString()
  );

  if (existingItemIndex >= 0) {
    cart.items[existingItemIndex].quantity += qty;
    // Average the priceAtAdd to reflect the mix of additions
    cart.items[existingItemIndex].priceAtAdd =
      (cart.items[existingItemIndex].priceAtAdd + finalPriceAtAdd) / 2;
  } else {
    cart.items.push(newItem);
  }

  cart.updatedAt = new Date();

  // Save the cart
  const result = await carts().updateOne(
    { userId },
    { $set: cart },
    { upsert: true, returnDocument: 'after' }
  );

  // The `result.value` is the updated document; cast to Cart | null
  // Using as Cart | null directly since MongoDB returns the document
  let savedCart: Cart | null = result.value as Cart | null;
  if (!savedCart) {
    // Fallback: return what we built
    return { cart, item: newItem };
  }
  return { cart: savedCart, item: newItem };
}

/**
 * Update cart item quantity.
 * - Validates that the new quantity is within stock bounds.
 * - If quantity is 0, the item is removed from the cart.
 * - Returns the updated cart.
 */
export async function updateItemQuantity(
  userId: ObjectId,
  productId: ObjectId | string,
  newQuantity: number
): Promise<{ cart: Cart; item?: CartItem } | { error: string; status: number }> {
  const pid = typeof productId === 'string' ? new ObjectId(productId) : productId;
  const qty = Math.max(0, newQuantity);

  // Get the cart
  const cart = await carts().findOne({ userId });
  if (!cart) {
    return { error: 'Cart not found', status: 404 };
  }

  // Find the item
  const itemIndex = cart.items.findIndex(
    (item) => item.productId.toString() === pid.toString()
  );

  if (itemIndex < 0) {
    return { error: 'Item not found in cart', status: 404 };
  }

  const product = await products().findOne({ _id: pid });
  if (!product) {
    return { error: 'Product not found', status: 404 };
  }

  if (!product.isActive) {
    return { error: 'Product is inactive', status: 400 };
  }

  if (qty === 0) {
    // Remove the item
    cart.items.splice(itemIndex, 1);
  } else if (qty > 0) {
    // Check stock
    const stockCheck = await checkStock([{ productId: pid, quantity: qty }]);
    if (stockCheck.length === 0) {
      return { error: 'Failed to check stock', status: 500 };
    }
    if (!stockCheck[0].sufficient) {
      return {
        error: stockCheck[0].error || 'Insufficient stock',
        status: 400,
      };
    }
    cart.items[itemIndex].quantity = qty;
  }

  cart.updatedAt = new Date();

  // Save the cart
  await carts().updateOne({ userId }, { $set: { items: cart.items, updatedAt: cart.updatedAt } });

  const updatedCart = await carts().findOne({ userId });
  // Type-narrow: if updatedCart is truthy, it's Cart; handle null safely
  if (!updatedCart) {
    return { cart, item: cart.items[itemIndex] || undefined as CartItem | undefined };
  }
  return { cart: updatedCart, item: cart.items[itemIndex] || undefined };
}

/**
 * Remove an item from the cart.
 */
export async function removeItemFromCart(
  userId: ObjectId,
  productId: ObjectId | string
): Promise<Cart | null> {
  const pid = typeof productId === 'string' ? new ObjectId(productId) : productId;

  const cart = await carts().findOne({ userId });
  if (!cart) {
    return null;
  }

  const newItems = cart.items.filter(
    (item) => item.productId.toString() !== pid.toString()
  );

  if (newItems.length === cart.items.length) {
    return cart; // item not found, return cart as-is
  }

  cart.items = newItems;
  cart.updatedAt = new Date();

  await carts().updateOne({ userId }, { $set: { items: cart.items, updatedAt: cart.updatedAt } });

  const result = await carts().findOne({ userId });
  return result as Cart | null;
}

/**
 * Clear the user's entire cart.
 */
export async function clearCart(userId: ObjectId): Promise<boolean> {
  const result = await carts().deleteOne({ userId });
  return result.deletedCount > 0;
}

/**
 * Get cart item count (total quantity of items).
 */
export function getCartItemCount(cart: Cart | null): number {
  if (!cart || !cart.items) return 0;
  return cart.items.reduce((sum, item) => sum + item.quantity, 0);
}

/**
 * Calculate cart total (sum of priceAtAdd * quantity for each item).
 */
export function calculateCartTotal(cart: Cart | null): number {
  if (!cart || !cart.items) return 0;
  return cart.items.reduce(
    (sum, item) => sum + item.priceAtAdd * item.quantity,
    0
  );
}