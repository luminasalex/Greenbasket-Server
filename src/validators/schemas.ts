import { z } from 'zod';
import { validateFixedCategoryPair } from '../config/fixedCategories.js';
import { ObjectId } from 'mongodb';
import { PAYMENT_PROVIDERS, PAYMENT_STATUSES } from '../types/database.js';

const PaymentStatusSchema = z.enum(PAYMENT_STATUSES);
const PaymentProviderSchema = z.enum(PAYMENT_PROVIDERS);

/**
 * Reusable ObjectId validator for API inputs.
 * ObjectIds arrive from clients as 24-character hex strings.
 */
export const ObjectIdSchema = z
  .string({ error: 'Invalid ObjectId format' })
  .refine((value) => ObjectId.isValid(value), {
    message: 'Invalid ObjectId format',
  });

const BooleanQuerySchema = z.union([
  z.boolean(),
  z.enum(['true', 'false']).transform((value) => value === 'true'),
]);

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

const geminiChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string().trim().min(1).max(4_000),
});

export const geminiChatRequestSchema = z
  .object({
    messages: z.array(geminiChatMessageSchema).min(1).max(20),
  })
  .strict()
  .superRefine(({ messages }, context) => {
    const totalLength = messages.reduce((length, message) => length + message.text.length, 0);
    if (totalLength > 12_000) {
      context.addIssue({ code: 'custom', path: ['messages'], message: 'Conversation is too long' });
    }
    if (messages[messages.length - 1]?.role !== 'user') {
      context.addIssue({
        code: 'custom',
        path: ['messages'],
        message: 'The latest conversation message must be from the user',
      });
    }
  });

export const geminiRecommendationRouteSchema = z
  .object({
    query: z.string().trim().min(1).max(1_000),
  })
  .strict();

export const geminiRecommendationRequestSchema = z
  .object({
    query: z.string().trim().min(1).max(1_000),
    products: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(128),
            name: z.string().trim().min(1).max(160),
            description: z.string().trim().max(500).optional(),
            price: z.number().finite().nonnegative(),
            unit: z.string().trim().min(1).max(40),
            stock: z.number().int().nonnegative(),
          })
          .strict()
      )
      .min(1)
      .max(50),
  })
  .strict();

export const geminiShoppingListRequestSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(120),
            quantity: z.string().trim().min(1).max(60).optional(),
          })
          .strict()
      )
      .min(1)
      .max(50),
    preferences: z.string().trim().max(1_000).optional(),
  })
  .strict();

export const geminiMealPlanRequestSchema = z
  .object({
    days: z.number().int().min(1).max(14),
    servings: z.number().int().min(1).max(20),
    preferences: z.string().trim().max(1_000).optional(),
    dietaryRestrictions: z.array(z.string().trim().min(1).max(100)).max(10).optional(),
  })
  .strict();

export const geminiUnitGuidanceRequestSchema = z
  .object({
    productName: z.string().trim().min(1).max(160),
    quantity: z.number().finite().positive().max(100_000),
    unit: z.string().trim().min(1).max(40),
    question: z.string().trim().min(1).max(1_000).optional(),
  })
  .strict();

/**
 * Reusable non-negative number validator.
 */
export const NonNegativeNumberSchema = z
  .number({ error: 'Value must be a number' })
  .min(0, 'Value must be non-negative')
  .finite('Value must be a finite number')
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
  .max(Number.MAX_SAFE_INTEGER, 'Value exceeds the supported integer range')
  .refine((value) => Number.isFinite(value), {
    message: 'Value must be a valid number',
  });

export function isValidMoney(value: number): boolean {
  if (!Number.isFinite(value) || value < 0) return false;
  const cents = value * 100;
  const roundedCents = Math.round(cents);
  return Number.isSafeInteger(roundedCents) && Math.abs(cents - roundedCents) < 1e-8;
}

export const MoneySchema = z
  .number({ error: 'Value must be a number' })
  .refine(isValidMoney, 'Value must be non-negative and have at most two decimal places');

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

const productFieldsSchema = z.object({
  name: z.string({ error: 'Name is required' }).min(1, 'Name must not be empty'),
  slug: z.string({ error: 'Slug is required' }).min(1, 'Slug must not be empty'),
  description: z.string().optional(),
  price: MoneySchema,
  comparePrice: MoneySchema.optional(),
  discountPrice: MoneySchema.optional(),
  stock: z
    .number({ error: 'Stock is required' })
    .int('Stock must be an integer')
    .min(0, 'Stock must be non-negative')
    .max(Number.MAX_SAFE_INTEGER, 'Stock exceeds the supported integer range'),
  sku: z.string().optional(),
  unit: z.enum(['kg', 'gram', 'litre', 'piece', 'dozen', 'pack'] as const, {
    error: 'Unit is required',
  }),
  categoryId: ObjectIdSchema.optional(),
  fixedCategorySlug: z.string().trim().min(1).optional(),
  fixedSubcategorySlug: z.string().trim().min(1).optional(),
  storeId: ObjectIdSchema,
  images: z
    .array(ImageUrlSchema)
    .min(1, 'At least one product image is required')
    .max(5, 'A product can have at most 5 images')
    .default([]),
  isActive: z.boolean({ error: 'isActive is required' }),
  isFeatured: z.boolean({ error: 'isFeatured is required' }),
  weight: z
    .number()
    .min(0, 'Weight must be non-negative')
    .finite('Weight must be a finite number')
    .optional(),
});

export const productSchema = productFieldsSchema.superRefine((product, context) => {
  if (product.discountPrice !== undefined && product.discountPrice > product.price) {
    context.addIssue({
      code: 'custom',
      path: ['discountPrice'],
      message: 'discountPrice must not exceed price',
    });
  }
  if (product.comparePrice !== undefined && product.comparePrice < product.price) {
    context.addIssue({
      code: 'custom',
      path: ['comparePrice'],
      message: 'comparePrice must not be less than price',
    });
  }
});

export type ProductInput = z.infer<typeof productSchema>;

export const adminProductUpdateSchema = productFieldsSchema
  .partial()
  .strict()
  .superRefine((product, context) => {
    if (
      product.fixedCategorySlug !== undefined ||
      product.fixedSubcategorySlug !== undefined
    ) {
      if (
        product.fixedCategorySlug === undefined ||
        product.fixedSubcategorySlug === undefined
      ) {
        context.addIssue({
          code: 'custom',
          path: ['fixedSubcategorySlug'],
          message: 'Fixed category and subcategory must be provided together',
        });
      } else {
        const fixedCategory = validateFixedCategoryPair(
          product.fixedCategorySlug,
          product.fixedSubcategorySlug
        );
        if (!fixedCategory.valid) {
          context.addIssue({
            code: 'custom',
            path: ['fixedSubcategorySlug'],
            message: fixedCategory.message,
          });
        }
      }
    }
    if (
      product.price !== undefined &&
      product.discountPrice !== undefined &&
      product.discountPrice > product.price
    ) {
      context.addIssue({
        code: 'custom',
        path: ['discountPrice'],
        message: 'discountPrice must not exceed price',
      });
    }
    if (
      product.price !== undefined &&
      product.comparePrice !== undefined &&
      product.comparePrice < product.price
    ) {
      context.addIssue({
        code: 'custom',
        path: ['comparePrice'],
        message: 'comparePrice must not be less than price',
      });
    }
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one product field is required',
  });

export const adminProductIdParamsSchema = z.object({
  id: ObjectIdSchema,
});

export const adminProductListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    search: z.string().trim().max(200).optional(),
    minPrice: z.coerce
      .number()
      .nonnegative()
      .refine(isValidMoney, 'Minimum price must have at most two decimal places')
      .optional(),
    maxPrice: z.coerce
      .number()
      .nonnegative()
      .refine(isValidMoney, 'Maximum price must have at most two decimal places')
      .optional(),
    minStock: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    maxStock: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    unit: z.enum(['kg', 'gram', 'litre', 'piece', 'dozen', 'pack'] as const).optional(),
    storeId: ObjectIdSchema.optional(),
    categoryId: ObjectIdSchema.optional(),
    isActive: BooleanQuerySchema.optional(),
    isFeatured: BooleanQuerySchema.optional(),
  })
  .strict()
  .superRefine((query, context) => {
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      context.addIssue({
        code: 'custom',
        path: ['maxPrice'],
        message: 'Maximum price must be greater than or equal to minimum price',
      });
    }
    if (
      query.minStock !== undefined &&
      query.maxStock !== undefined &&
      query.minStock > query.maxStock
    ) {
      context.addIssue({
        code: 'custom',
        path: ['maxStock'],
        message: 'Maximum stock must be greater than or equal to minimum stock',
      });
    }
    if ((query.page - 1) * query.limit > 1_000_000) {
      context.addIssue({
        code: 'custom',
        path: ['page'],
        message: 'Page is too large',
      });
    }
  });
export type AdminProductListQuery = z.infer<typeof adminProductListQuerySchema>;

export const managerProductCreateSchema = productFieldsSchema
  .omit({ storeId: true })
  .extend({
    fixedCategorySlug: z.string().trim().min(1),
    fixedSubcategorySlug: z.string().trim().min(1),
  })
  .strict()
  .superRefine((product, context) => {
    const fixedCategory = validateFixedCategoryPair(
      product.fixedCategorySlug,
      product.fixedSubcategorySlug
    );
    if (!fixedCategory.valid) {
      context.addIssue({
        code: 'custom',
        path: ['fixedSubcategorySlug'],
        message: fixedCategory.message,
      });
    }
    if (product.discountPrice !== undefined && product.discountPrice > product.price) {
      context.addIssue({
        code: 'custom',
        path: ['discountPrice'],
        message: 'discountPrice must not exceed price',
      });
    }
    if (product.comparePrice !== undefined && product.comparePrice < product.price) {
      context.addIssue({
        code: 'custom',
        path: ['comparePrice'],
        message: 'comparePrice must not be less than price',
      });
    }
  });
export type ManagerProductCreateInput = z.infer<typeof managerProductCreateSchema>;

export const managerCategoryCatalogAddSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  })
  .strict();

export const managerProductUpdateSchema = productFieldsSchema
  .omit({ storeId: true, stock: true })
  .extend({
    images: z
      .array(ImageUrlSchema)
      .min(1, 'At least one product image is required')
      .max(5, 'A product can have at most 5 images')
      .optional(),
  })
  .partial()
  .strict()
  .superRefine((product, context) => {
    if (
      product.fixedCategorySlug !== undefined ||
      product.fixedSubcategorySlug !== undefined
    ) {
      if (
        product.fixedCategorySlug === undefined ||
        product.fixedSubcategorySlug === undefined
      ) {
        context.addIssue({
          code: 'custom',
          path: ['fixedSubcategorySlug'],
          message: 'Fixed category and subcategory must be provided together',
        });
      } else {
        const fixedCategory = validateFixedCategoryPair(
          product.fixedCategorySlug,
          product.fixedSubcategorySlug
        );
        if (!fixedCategory.valid) {
          context.addIssue({
            code: 'custom',
            path: ['fixedSubcategorySlug'],
            message: fixedCategory.message,
          });
        }
      }
    }
    if (
      product.price !== undefined &&
      product.discountPrice !== undefined &&
      product.discountPrice > product.price
    ) {
      context.addIssue({
        code: 'custom',
        path: ['discountPrice'],
        message: 'discountPrice must not exceed price',
      });
    }
    if (
      product.price !== undefined &&
      product.comparePrice !== undefined &&
      product.comparePrice < product.price
    ) {
      context.addIssue({
        code: 'custom',
        path: ['comparePrice'],
        message: 'comparePrice must not be less than price',
      });
    }
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one product field is required');
export type ManagerProductUpdateInput = z.infer<typeof managerProductUpdateSchema>;

export const managerProductIdParamsSchema = z.object({
  id: ObjectIdSchema,
});

export const managerStockAdjustmentSchema = z
  .object({
    adjustment: z
      .number()
      .int()
      .min(-Number.MAX_SAFE_INTEGER)
      .max(Number.MAX_SAFE_INTEGER)
      .refine((value) => value !== 0, 'Stock adjustment cannot be zero'),
  })
  .strict();

export const managerProductListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    search: z.string().trim().max(200).optional(),
    minPrice: z.coerce
      .number()
      .nonnegative()
      .refine(isValidMoney, 'Minimum price must have at most two decimal places')
      .optional(),
    maxPrice: z.coerce
      .number()
      .nonnegative()
      .refine(isValidMoney, 'Maximum price must have at most two decimal places')
      .optional(),
    minStock: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    maxStock: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    unit: z.enum(['kg', 'gram', 'litre', 'piece', 'dozen', 'pack'] as const).optional(),
    categoryId: ObjectIdSchema.optional(),
    isActive: BooleanQuerySchema.optional(),
    isFeatured: BooleanQuerySchema.optional(),
  })
  .strict()
  .superRefine((query, context) => {
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      context.addIssue({
        code: 'custom',
        path: ['maxPrice'],
        message: 'Maximum price must be greater than or equal to minimum price',
      });
    }
    if (
      query.minStock !== undefined &&
      query.maxStock !== undefined &&
      query.minStock > query.maxStock
    ) {
      context.addIssue({
        code: 'custom',
        path: ['maxStock'],
        message: 'Maximum stock must be greater than or equal to minimum stock',
      });
    }
    if ((query.page - 1) * query.limit > 1_000_000) {
      context.addIssue({
        code: 'custom',
        path: ['page'],
        message: 'Page is too large',
      });
    }
  });
export type ManagerProductListQuery = z.infer<typeof managerProductListQuerySchema>;

export const managerOrderListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    orderId: ObjectIdSchema.optional(),
    status: z
      .enum([
        'pending',
        'confirmed',
        'processing',
        'ready_for_delivery',
        'out_for_delivery',
        'delivered',
        'cancelled',
      ] as const)
      .optional(),
    paymentStatus: PaymentStatusSchema.optional(),
    paymentProvider: PaymentProviderSchema.optional(),
  })
  .strict()
  .superRefine((query, context) => {
    if ((query.page - 1) * query.limit > 1_000_000) {
      context.addIssue({
        code: 'custom',
        path: ['page'],
        message: 'Page is too large',
      });
    }
  });
export type ManagerOrderListQuery = z.infer<typeof managerOrderListQuerySchema>;

export const managerOrderStatusBodySchema = z
  .object({
    status: z.enum([
      'confirmed',
      'processing',
      'ready_for_delivery',
      'out_for_delivery',
      'delivered',
      'cancelled',
    ] as const),
  })
  .strict();
export type ManagerOrderStatusInput = z.infer<typeof managerOrderStatusBodySchema>;

// ---------------------------------------------------------------------------
// Cart / CartItem
// ---------------------------------------------------------------------------

export const cartItemSchema = z.object({
  productId: ObjectIdSchema,
  quantity: z
    .number({ error: 'Quantity is required' })
    .int('Quantity must be an integer')
    .min(1, 'Quantity must be at least 1')
    .max(Number.MAX_SAFE_INTEGER, 'Quantity exceeds the supported integer range'),
  priceAtAdd: MoneySchema,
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

export const addressSchema = z
  .object({
    label: z.enum(['home', 'work', 'other'] as const, {
      error: 'Label is required',
    }),
    firstName: z
      .string({ error: 'firstName is required' })
      .trim()
      .min(1, 'firstName must not be empty'),
    lastName: z
      .string({ error: 'lastName is required' })
      .trim()
      .min(1, 'lastName must not be empty'),
    street: z.string({ error: 'street is required' }).trim().min(1, 'street must not be empty'),
    city: z.string({ error: 'city is required' }).trim().min(1, 'city must not be empty'),
    state: z.string({ error: 'state is required' }).trim().min(1, 'state must not be empty'),
    zipCode: z.string({ error: 'zipCode is required' }).trim().min(1, 'zipCode must not be empty'),
    country: z.string({ error: 'country is required' }).trim().min(1, 'country must not be empty'),
    phone: z.string({ error: 'phone is required' }).trim().min(1, 'phone must not be empty'),
    isDefault: z.boolean().default(false),
  })
  .strict();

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
    .min(1, 'Quantity must be at least 1')
    .max(Number.MAX_SAFE_INTEGER, 'Quantity exceeds the supported integer range'),
  price: MoneySchema,
  total: MoneySchema,
});

export type OrderItemInput = z.infer<typeof orderItemSchema>;

export const orderSchema = z.object({
  userId: ObjectIdSchema,
  storeId: ObjectIdSchema,
  items: z.array(orderItemSchema).min(1, 'At least one item is required'),
  subtotal: MoneySchema,
  tax: MoneySchema,
  shippingFee: MoneySchema,
  discount: MoneySchema,
  total: MoneySchema,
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
  paymentStatus: PaymentStatusSchema,
  paymentProvider: PaymentProviderSchema,
  paymentId: ObjectIdSchema.optional(),
  address: z.record(z.string(), z.unknown()),
  cartClearedAt: z.date().optional(),
});

export type OrderInput = z.infer<typeof orderSchema>;

// ---------------------------------------------------------------------------
// Payment
// ---------------------------------------------------------------------------

const GatewayMoneySchema = z.union([MoneySchema, z.string().trim().min(1)]);

export const paymentGatewayMetadataSchema = z
  .object({
    initiation_status: z.string().trim().min(1).nullish(),
    status: z.string().trim().min(1).nullish(),
    tran_id: z.string().trim().min(1).nullish(),
    val_id: z.string().trim().min(1).nullish(),
    amount: GatewayMoneySchema.nullish(),
    currency: z.string().trim().min(1).nullish(),
    card_type: z.string().nullish(),
    card_brand: z.string().nullish(),
    store_amount: GatewayMoneySchema.nullish(),
  })
  .passthrough();

export const paymentSchema = z
  .object({
    orderId: ObjectIdSchema,
    userId: ObjectIdSchema,
    storeId: ObjectIdSchema,
    amount: MoneySchema,
    currency: z.string({ error: 'Currency is required' }).trim().min(1).max(10),
    status: PaymentStatusSchema,
    provider: PaymentProviderSchema,
    transactionId: z.string().trim().min(1).max(128).optional(),
    valId: z.string().trim().min(1).max(128).optional(),
    cardType: z.string().optional(),
    cardBrand: z.string().optional(),
    storeAmount: MoneySchema.optional(),
    gatewayResponse: paymentGatewayMetadataSchema.optional(),
  })
  .superRefine((payment, context) => {
    const metadata = payment.gatewayResponse;
    if (!metadata) return;

    if (payment.transactionId && metadata.tran_id && payment.transactionId !== metadata.tran_id) {
      context.addIssue({
        code: 'custom',
        path: ['gatewayResponse', 'tran_id'],
        message: 'Gateway transaction ID must match transactionId',
      });
    }
    if (payment.valId && metadata.val_id && payment.valId !== metadata.val_id) {
      context.addIssue({
        code: 'custom',
        path: ['gatewayResponse', 'val_id'],
        message: 'Gateway validation ID must match valId',
      });
    }
    if (metadata.currency && payment.currency !== metadata.currency) {
      context.addIssue({
        code: 'custom',
        path: ['gatewayResponse', 'currency'],
        message: 'Gateway currency must match payment currency',
      });
    }
    if (metadata.amount !== undefined && metadata.amount !== null) {
      const gatewayAmount = Number(metadata.amount);
      if (
        !isValidMoney(gatewayAmount) ||
        Math.round(gatewayAmount * 100) !== Math.round(payment.amount * 100)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['gatewayResponse', 'amount'],
          message: 'Gateway amount must match payment amount',
        });
      }
    }
    if (
      metadata.store_amount !== undefined &&
      metadata.store_amount !== null &&
      payment.storeAmount !== undefined
    ) {
      const gatewayStoreAmount = Number(metadata.store_amount);
      if (
        !isValidMoney(gatewayStoreAmount) ||
        Math.round(gatewayStoreAmount * 100) !== Math.round(payment.storeAmount * 100)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['gatewayResponse', 'store_amount'],
          message: 'Gateway store amount must match storeAmount',
        });
      }
    }
  });

export const sslCommerzInitiationSchema = z
  .object({
    orderId: ObjectIdSchema,
  })
  .strict();

export const sslCommerzVerificationSchema = z
  .object({
    transactionId: z.string().trim().min(1).max(128),
    validationId: z.string().trim().min(1).max(128),
  })
  .strict();

export type PaymentInput = z.infer<typeof paymentSchema>;

// ---------------------------------------------------------------------------
// Product search (public, paginated)
// ---------------------------------------------------------------------------

export const productSearchQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  search: z.string().trim().max(200).optional(),
  sortBy: z.enum(['newest', 'price-low', 'price-high', 'name'] as const).optional().default('newest'),
  minPrice: z.coerce
    .number()
    .nonnegative()
    .refine(isValidMoney, 'Minimum price must have at most two decimal places')
    .optional(),
  maxPrice: z.coerce
    .number()
    .nonnegative()
    .refine(isValidMoney, 'Maximum price must have at most two decimal places')
    .optional(),
  minStock: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  maxStock: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  unit: z.enum(['kg', 'gram', 'litre', 'piece', 'dozen', 'pack'] as const).optional(),
  isFeatured: z.coerce.boolean().optional(),
  storeId: ObjectIdSchema.optional(),
  categoryId: ObjectIdSchema.optional(),
  fixedCategorySlug: z.string().trim().min(1).optional(),
  fixedSubcategorySlug: z.string().trim().min(1).optional(),
}).superRefine((query, context) => {
  if (query.fixedSubcategorySlug && !query.fixedCategorySlug) {
    context.addIssue({
      code: 'custom',
      path: ['fixedCategorySlug'],
      message: 'Fixed category is required with subcategory',
    });
  }
  if (query.fixedCategorySlug) {
    const result = query.fixedSubcategorySlug
      ? validateFixedCategoryPair(query.fixedCategorySlug, query.fixedSubcategorySlug)
      : { valid: true as const };
    if (!result.valid) {
      context.addIssue({
        code: 'custom',
        path: ['fixedSubcategorySlug'],
        message: result.message,
      });
    }
  }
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
    .min(1, 'Quantity must be at least 1')
    .max(Number.MAX_SAFE_INTEGER, 'Quantity exceeds the supported integer range'),
});

export type AddToCartInput = z.infer<typeof addToCartSchema>;

// `priceAtAdd` and any other extra fields are stripped: price is always read
// from the database, never accepted from the client.
export const updateCartItemSchema = z.object({
  quantity: z
    .number({ error: 'Quantity is required' })
    .int('Quantity must be an integer')
    .min(0, 'Quantity must be non-negative')
    .max(Number.MAX_SAFE_INTEGER, 'Quantity exceeds the supported integer range'),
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
  paymentProvider: PaymentProviderSchema,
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
  firstName: z
    .string({ error: 'firstName is required' })
    .trim()
    .min(1, 'firstName must not be empty'),
  lastName: z.string({ error: 'lastName is required' }).trim().min(1, 'lastName must not be empty'),
  street: z.string({ error: 'street is required' }).trim().min(1, 'street must not be empty'),
  city: z.string({ error: 'city is required' }).trim().min(1, 'city must not be empty'),
  state: z.string({ error: 'state is required' }).trim().min(1, 'state must not be empty'),
  zipCode: z.string({ error: 'zipCode is required' }).trim().min(1, 'zipCode must not be empty'),
  country: z.string({ error: 'country is required' }).trim().min(1, 'country must not be empty'),
  phone: z.string({ error: 'phone is required' }).trim().min(1, 'phone must not be empty'),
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
// Dashboard query validation
// ---------------------------------------------------------------------------

export const storeDashboardQuerySchema = z.object({
  lowStockThreshold: z.coerce.number().int().min(0).max(100_000).optional(),
  salesDays: z.coerce.number().int().min(1).max(365).optional(),
});

export type StoreDashboardQuery = z.infer<typeof storeDashboardQuerySchema>;

export const customerDashboardOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10),
});

export type CustomerDashboardOrdersQuery = z.infer<typeof customerDashboardOrdersQuerySchema>;

// ---------------------------------------------------------------------------
// Admin API query and mutation validation
// ---------------------------------------------------------------------------

export const adminUserListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    role: z.enum(['customer', 'store_manager', 'admin'] as const).optional(),
    isActive: BooleanQuerySchema.optional(),
    isApproved: BooleanQuerySchema.optional(),
  })
  .strict();

export type AdminUserListQuery = z.infer<typeof adminUserListQuerySchema>;

export const adminPaymentListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    status: PaymentStatusSchema.optional(),
    provider: PaymentProviderSchema.optional(),
  })
  .strict();

export type AdminPaymentListQuery = z.infer<typeof adminPaymentListQuerySchema>;

export const adminRecordIdParamsSchema = z.object({
  id: ObjectIdSchema,
});

function isHttpRedirectUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !!url.hostname;
  } catch {
    return false;
  }
}

export const bannerBodySchema = z
  .object({
    imageUrl: ImageUrlSchema,
    redirectUrl: z
      .string({ error: 'Redirect URL is required' })
      .trim()
      .min(1)
      .max(2_048)
      .refine(isHttpRedirectUrl, 'Redirect URL must use http:// or https://'),
    altText: z.string().trim().min(1).max(160),
    sortOrder: z.number().int().min(0).max(999),
    isActive: z.boolean(),
  })
  .strict();

export const adminManagerApprovalBodySchema = z
  .object({
    isApproved: z.boolean(),
  })
  .strict();

export const adminUserActiveBodySchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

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
