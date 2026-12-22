import { z } from 'zod';
import { ObjectId } from 'mongodb';

/**
 * Reusable ObjectId validator for API inputs.
 * ObjectIds arrive from clients as 24-character hex strings.
 */
export const ObjectIdSchema = z
  .string({ error: 'Invalid ObjectId format' })
  .refine((value) => ObjectId.isValid(value), {
    message: 'Invalid ObjectId format',
  });

function isHttpImageUrl(value: string): boolean {
  if (value !== value.trim() || !/^https?:\/\//i.test(value)) return false;

  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !!url.hostname;
  } catch {
    return false;
  }
}

export const ImageUrlSchema = z
  .string({ error: 'Image URL is required' })
  .refine((value) => value === value.trim(), 'Image URL must not contain surrounding whitespace')
  .url('Image URL must be a valid absolute URL')
  .refine(isHttpImageUrl, 'Image URL must use http:// or https://');

/**
 * Reusable non-negative number validator.
 */
export const NonNegativeNumberSchema = z
  .number({ error: 'Value must be a number' })
  .min(0, 'Value must be non-negative')
  .refine((value) => Number.isFinite(value), {
    message: 'Value must be a valid number',
  });

/**
 * Reusable non-negative integer validator.
 */
export const NonNegativeIntSchema = z
  .number({ error: 'Value must be an integer' })
  .int('Value must be an integer')
  .min(0, 'Value must be non-negative')
  .refine((value) => Number.isFinite(value), {
    message: 'Value must be a valid number',
  });

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

export const profileSchema = z.object({
  betterAuthId: z
    .string({ error: 'betterAuthId is required' })
    .min(1, 'betterAuthId must not be empty'),
  email: z.string({ error: 'Email is required' }).email('Invalid email address'),
  name: z.string({ error: 'Name is required' }).min(1, 'Name must not be empty'),
  image: ImageUrlSchema.nullable().optional(),
  phone: z.string().optional(),
  role: z.enum(['customer', 'store_manager', 'admin'] as const, { error: 'Role is required' }),
  isActive: z.boolean({ error: 'isActive is required' }),
  isApproved: z.boolean({ error: 'isApproved is required' }),
  approvedBy: ObjectIdSchema.optional(),
  approvedAt: z.date().optional(),
  storeId: ObjectIdSchema.optional(),
});

export type ProfileInput = z.infer<typeof profileSchema>;

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const storeSchema = z.object({
  name: z.string({ error: 'Name is required' }).min(1, 'Name must not be empty'),
  slug: z.string({ error: 'Slug is required' }).min(1, 'Slug must not be empty'),
  ownerId: ObjectIdSchema,
  description: z.string().optional(),
  image: ImageUrlSchema.optional(),
  isActive: z.boolean({ error: 'isActive is required' }),
  acceptsCod: z.boolean({ error: 'acceptsCod is required' }),
});

export type StoreInput = z.infer<typeof storeSchema>;

// ---------------------------------------------------------------------------
// Category
// ---------------------------------------------------------------------------

export const categorySchema = z.object({
  name: z.string({ error: 'Name is required' }).min(1, 'Name must not be empty'),
  slug: z.string({ error: 'Slug is required' }).min(1, 'Slug must not be empty'),
  parentId: ObjectIdSchema.optional().nullable(),
  storeId: ObjectIdSchema,
  image: ImageUrlSchema.optional(),
  isActive: z.boolean({ error: 'isActive is required' }),
});

export type CategoryInput = z.infer<typeof categorySchema>;

// ---------------------------------------------------------------------------
// Product
// ---------------------------------------------------------------------------

export const productSchema = z
  .object({
    name: z.string({ error: 'Name is required' }).min(1, 'Name must not be empty'),
    slug: z.string({ error: 'Slug is required' }).min(1, 'Slug must not be empty'),
    description: z.string().optional(),
    price: z.number({ error: 'Price is required' }).min(0, 'Price must be non-negative'),
    comparePrice: z.number().min(0, 'comparePrice must be non-negative').optional(),
    discountPrice: z.number().min(0, 'discountPrice must be non-negative').optional(),
    stock: z
      .number({ error: 'Stock is required' })
      .int('Stock must be an integer')
      .min(0, 'Stock must be non-negative'),
    sku: z.string().optional(),
    unit: z.enum(['kg', 'gram', 'litre', 'piece', 'dozen', 'pack'] as const, {
      error: 'Unit is required',
    }),
    categoryId: ObjectIdSchema.optional(),
    storeId: ObjectIdSchema,
    images: z.array(ImageUrlSchema).default([]),
    isActive: z.boolean({ error: 'isActive is required' }),
    isFeatured: z.boolean({ error: 'isFeatured is required' }),
    weight: z.number().min(0, 'Weight must be non-negative').optional(),
  })
  .superRefine((product, context) => {
    if (product.discountPrice !== undefined && product.discountPrice > product.price) {
      context.addIssue({
        code: 'custom',
        path: ['discountPrice'],
        message: 'discountPrice must not exceed price',
      });
    }
  });

export type ProductInput = z.infer<typeof productSchema>;

// ---------------------------------------------------------------------------
// Cart / CartItem
// ---------------------------------------------------------------------------

export const cartItemSchema = z.object({
  productId: ObjectIdSchema,
  quantity: z
    .number({ error: 'Quantity is required' })
    .int('Quantity must be an integer')
    .min(1, 'Quantity must be at least 1'),
  priceAtAdd: z
    .number({ error: 'priceAtAdd is required' })
    .min(0, 'priceAtAdd must be non-negative'),
});

export type CartItemInput = z.infer<typeof cartItemSchema>;

export const cartSchema = z.object({
  userId: ObjectIdSchema,
  items: z.array(cartItemSchema).default([]),
});

export type CartInput = z.infer<typeof cartSchema>;

// ---------------------------------------------------------------------------
// Address
// ---------------------------------------------------------------------------

export const addressSchema = z.object({
  userId: ObjectIdSchema,
  label: z.enum(['home', 'work', 'other'] as const, {
    error: 'Label is required',
  }),
  firstName: z.string({ error: 'firstName is required' }).min(1, 'firstName must not be empty'),
  lastName: z.string({ error: 'lastName is required' }).min(1, 'lastName must not be empty'),
  street: z.string({ error: 'street is required' }).min(1, 'street must not be empty'),
  city: z.string({ error: 'city is required' }).min(1, 'city must not be empty'),
  state: z.string({ error: 'state is required' }).min(1, 'state must not be empty'),
  zipCode: z.string({ error: 'zipCode is required' }).min(1, 'zipCode must not be empty'),
  country: z.string({ error: 'country is required' }).min(1, 'country must not be empty'),
  phone: z.string({ error: 'phone is required' }).min(1, 'phone must not be empty'),
  isDefault: z.boolean({ error: 'isDefault is required' }),
});

export type AddressInput = z.infer<typeof addressSchema>;

// ---------------------------------------------------------------------------
// Order / OrderItem
// ---------------------------------------------------------------------------

export const orderItemSchema = z.object({
  productId: ObjectIdSchema,
  name: z.string({ error: 'Name is required' }).min(1, 'Name must not be empty'),
  slug: z.string({ error: 'Slug is required' }).min(1, 'Slug must not be empty'),
  quantity: z
    .number({ error: 'Quantity is required' })
    .int('Quantity must be an integer')
    .min(1, 'Quantity must be at least 1'),
  price: z.number({ error: 'Price is required' }).min(0, 'Price must be non-negative'),
  total: z.number({ error: 'Total is required' }).min(0, 'Total must be non-negative'),
});

export type OrderItemInput = z.infer<typeof orderItemSchema>;

export const orderSchema = z.object({
  userId: ObjectIdSchema,
  storeId: ObjectIdSchema,
  items: z.array(orderItemSchema).min(1, 'At least one item is required'),
  subtotal: z.number({ error: 'Subtotal is required' }).min(0, 'Subtotal must be non-negative'),
  tax: z.number({ error: 'Tax is required' }).min(0, 'Tax must be non-negative'),
  shippingFee: z
    .number({ error: 'Shipping fee is required' })
    .min(0, 'Shipping fee must be non-negative'),
  discount: z.number({ error: 'Discount is required' }).min(0, 'Discount must be non-negative'),
  total: z.number({ error: 'Total is required' }).min(0, 'Total must be non-negative'),
  status: z.enum(
    [
      'pending',
      'confirmed',
      'processing',
      'ready_for_delivery',
      'out_for_delivery',
      'delivered',
      'cancelled',
    ] as const,
    { error: 'Status is required' }
  ),
  paymentStatus: z.enum(['pending', 'paid', 'failed', 'refunded'] as const, {
    error: 'paymentStatus is required',
  }),
  paymentProvider: z.enum(['sslcommerz', 'cod'] as const, {
    error: 'paymentProvider is required',
  }),
  paymentId: ObjectIdSchema.optional(),
  address: z.record(z.string(), z.unknown()),
  cartClearedAt: z.date().optional(),
});

export type OrderInput = z.infer<typeof orderSchema>;

// ---------------------------------------------------------------------------
// Payment
// ---------------------------------------------------------------------------

export const paymentSchema = z.object({
  orderId: ObjectIdSchema,
  userId: ObjectIdSchema,
  amount: z.number({ error: 'Amount is required' }).min(0, 'Amount must be non-negative'),
  currency: z.string({ error: 'Currency is required' }).min(1, 'Currency must not be empty'),
  status: z.enum(['pending', 'paid', 'failed', 'refunded'] as const, {
    error: 'Status is required',
  }),
  provider: z.enum(['sslcommerz', 'cod'] as const, {
    error: 'Provider is required',
  }),
  transactionId: z.string().optional(),
  valId: z.string().optional(),
  cardType: z.string().optional(),
  cardBrand: z.string().optional(),
  storeAmount: z.number().min(0, 'storeAmount must be non-negative').optional(),
  gatewayResponse: z.record(z.string(), z.unknown()).optional(),
});

export type PaymentInput = z.infer<typeof paymentSchema>;

// ---------------------------------------------------------------------------
// Product search (public, paginated)
// ---------------------------------------------------------------------------

export const productSearchQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  search: z.string().trim().max(200).optional(),
  minPrice: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().nonnegative().optional(),
  minStock: z.coerce.number().int().nonnegative().optional(),
  maxStock: z.coerce.number().int().nonnegative().optional(),
  unit: z.enum(['kg', 'gram', 'litre', 'piece', 'dozen', 'pack'] as const).optional(),
  isFeatured: z.coerce.boolean().optional(),
  storeId: ObjectIdSchema.optional(),
  categoryId: ObjectIdSchema.optional(),
});

export type ProductSearchQuery = z.infer<typeof productSearchQuerySchema>;

// ---------------------------------------------------------------------------
// Cart (customer-owned; client prices are never trusted)
// ---------------------------------------------------------------------------

export const addToCartSchema = z.object({
  productId: ObjectIdSchema,
  quantity: z
    .number({ error: 'Quantity is required' })
    .int('Quantity must be an integer')
    .min(1, 'Quantity must be at least 1'),
});

export type AddToCartInput = z.infer<typeof addToCartSchema>;

// `priceAtAdd` and any other extra fields are stripped: price is always read
// from the database, never accepted from the client.
export const updateCartItemSchema = z.object({
  quantity: z
    .number({ error: 'Quantity is required' })
    .int('Quantity must be an integer')
    .min(0, 'Quantity must be non-negative'),
});

export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;

// A cart route item is identified by its product ID (the `:itemId` param).
export const cartItemParamsSchema = z.object({
  itemId: ObjectIdSchema,
});

export type CartItemParams = z.infer<typeof cartItemParamsSchema>;

// ---------------------------------------------------------------------------
// Checkout (customer-owned)
// ---------------------------------------------------------------------------

export const checkoutSchema = z.object({
  paymentProvider: z.enum(['sslcommerz', 'cod'] as const, {
    error: 'Payment provider must be sslcommerz or cod',
  }),
  addressId: ObjectIdSchema,
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;

// ---------------------------------------------------------------------------
// Addresses (customer-owned; userId comes from the session, never the client)
// ---------------------------------------------------------------------------

const addressFields = {
  label: z.enum(['home', 'work', 'other'] as const, {
    error: 'Label is required',
  }),
  firstName: z.string({ error: 'firstName is required' }).min(1, 'firstName must not be empty'),
  lastName: z.string({ error: 'lastName is required' }).min(1, 'lastName must not be empty'),
  street: z.string({ error: 'street is required' }).min(1, 'street must not be empty'),
  city: z.string({ error: 'city is required' }).min(1, 'city must not be empty'),
  state: z.string({ error: 'state is required' }).min(1, 'state must not be empty'),
  zipCode: z.string({ error: 'zipCode is required' }).min(1, 'zipCode must not be empty'),
  country: z.string({ error: 'country is required' }).min(1, 'country must not be empty'),
  phone: z.string({ error: 'phone is required' }).min(1, 'phone must not be empty'),
} as const;

export const addressCreateSchema = z
  .object({ ...addressFields, isDefault: z.boolean().default(false) })
  .strict();

export type AddressCreateInput = z.infer<typeof addressCreateSchema>;

export const addressUpdateSchema = z
  .object({ ...addressFields, isDefault: z.boolean().optional() })
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one address field must be provided',
  });

export type AddressUpdateInput = z.infer<typeof addressUpdateSchema>;

export const addressParamsSchema = z.object({
  id: ObjectIdSchema,
});

export type AddressParams = z.infer<typeof addressParamsSchema>;

// ---------------------------------------------------------------------------
// Customer profile (customer-owned; HTTP(S) image URLs only)
// ---------------------------------------------------------------------------

export const customerProfileUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    phone: z.string().trim().max(40).optional(),
    image: ImageUrlSchema.optional(),
  })
  .strict()
  .refine((updates) => Object.keys(updates).length > 0, {
    message: 'At least one profile field must be provided',
  });

export type CustomerProfileUpdateInput = z.infer<typeof customerProfileUpdateSchema>;

export const orderParamsSchema = z.object({
  id: ObjectIdSchema,
});

export type OrderParams = z.infer<typeof orderParamsSchema>;

export const productSlugParamsSchema = z.object({
  slug: z.string({ error: 'Slug is required' }).min(1, 'Slug must not be empty'),
});

export type ProductSlugParams = z.infer<typeof productSlugParamsSchema>;

// ---------------------------------------------------------------------------
// Exported schema registry (all 8 resources)
// ---------------------------------------------------------------------------

export const resourceSchemas = {
  profile: profileSchema,
  store: storeSchema,
  category: categorySchema,
  product: productSchema,
  cart: cartSchema,
  address: addressSchema,
  order: orderSchema,
  payment: paymentSchema,
} as const;
