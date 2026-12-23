import { ObjectId } from 'mongodb';

export type ImageUrl = string;

export type UserRole = 'customer' | 'store_manager' | 'admin';

export type ProductUnit = 'kg' | 'gram' | 'litre' | 'piece' | 'dozen' | 'pack';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'ready_for_delivery'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_PROVIDERS = ['sslcommerz', 'cod'] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

export interface SslCommerzGatewayMetadata extends Record<string, unknown> {
  initiation_status?: string | null;
  status?: string | null;
  tran_id?: string | null;
  val_id?: string | null;
  amount?: number | string | null;
  currency?: string | null;
  card_type?: string | null;
  card_brand?: string | null;
  store_amount?: number | string | null;
}

export type AddressLabel = 'home' | 'work' | 'other';

export interface Profile {
  _id?: ObjectId;
  betterAuthId: string;
  email: string;
  name: string;
  image?: ImageUrl | null;
  phone?: string;
  role: UserRole;
  isActive: boolean;
  isApproved: boolean; // false until admin approves store_manager; customers always true
  approvedBy?: ObjectId;
  approvedAt?: Date;
  storeId?: ObjectId; // set only for store_manager
  createdAt: Date;
  updatedAt: Date;
}

export interface Store {
  _id?: ObjectId;
  name: string;
  slug: string;
  ownerId: ObjectId; // -> profiles._id
  description?: string;
  image?: ImageUrl;
  isActive: boolean;
  acceptsCod: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface Category {
  _id?: ObjectId;
  name: string;
  slug: string;
  parentId: ObjectId | null; // self-reference -> categories._id
  storeId: ObjectId; // -> stores._id
  image?: ImageUrl;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface Product {
  _id?: ObjectId;
  name: string;
  slug: string;
  description?: string;
  price: number;
  comparePrice?: number;
  discountPrice?: number;
  stock: number;
  sku?: string;
  unit: ProductUnit;
  categoryId?: ObjectId; // -> categories._id
  fixedCategorySlug?: string;
  fixedSubcategorySlug?: string;
  storeId: ObjectId; // -> stores._id
  images: ImageUrl[];
  isActive: boolean;
  isFeatured: boolean;
  weight?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface Banner {
  _id?: ObjectId;
  imageUrl: ImageUrl;
  redirectUrl: string;
  altText: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CartItem {
  productId: ObjectId; // -> products._id
  quantity: number;
  priceAtAdd: number;
}

export interface Cart {
  _id?: ObjectId;
  userId: ObjectId; // -> profiles._id
  items: CartItem[];
  updatedAt: Date;
}

export interface Address {
  _id?: ObjectId;
  userId: ObjectId; // -> profiles._id
  label: AddressLabel;
  firstName: string;
  lastName: string;
  street: string;
  city: string;
  state: string;
  zipCode: string;
  country: string;
  phone: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrderItem {
  productId: ObjectId; // -> products._id
  name: string;
  slug: string;
  quantity: number;
  price: number;
  total: number;
}

export interface Order {
  _id?: ObjectId;
  userId: ObjectId; // -> profiles._id
  storeId: ObjectId; // -> stores._id
  items: OrderItem[];
  subtotal: number;
  tax: number;
  shippingFee: number;
  discount: number;
  total: number;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentProvider: PaymentProvider;
  paymentId?: ObjectId; // -> latest payments._id; optional for legacy orders
  address: Record<string, unknown>;
  cartClearedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface Payment {
  _id?: ObjectId;
  orderId: ObjectId; // -> orders._id (NOT unique — allows multiple attempts)
  userId: ObjectId; // -> profiles._id
  storeId: ObjectId; // -> stores._id (same store as the linked order)
  amount: number;
  currency: string;
  status: PaymentStatus;
  provider: PaymentProvider;
  transactionId?: string; // SSLCommerz tran_id; absent for COD and before gateway initiation
  valId?: string; // SSLCommerz validation ID, stored after successful validation
  cardType?: string; // SSLCommerz response metadata
  cardBrand?: string; // SSLCommerz response metadata
  storeAmount?: number; // SSLCommerz response metadata
  gatewayResponse?: SslCommerzGatewayMetadata; // allowlisted fields plus legacy gateway fields
  createdAt: Date;
  updatedAt: Date;
}
