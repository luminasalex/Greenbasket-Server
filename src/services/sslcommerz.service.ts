import { randomBytes } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { getMongoClient, orders, payments } from '../db/collections.js';
import { Order, Payment, Profile } from '../types/database.js';
import { isValidMoney } from '../validators/schemas.js';
import { getCustomerProfile } from './customerService.js';
import { ServiceError } from './serviceError.js';
import { toObjectId } from './serviceValidation.js';

const SANDBOX_INIT_URL = 'https://sandbox.sslcommerz.com/gwprocess/v4/api.php';
const SANDBOX_VALIDATION_URL =
  'https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php';
const REQUEST_TIMEOUT_MS = 10_000;

export interface SslCommerzConfig {
  storeId: string;
  storePassword: string;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  ipnUrl: string;
}

export interface SslCommerzGatewayResponse {
  status?: string;
  failedreason?: string;
  GatewayPageURL?: string;
}

export interface SslCommerzValidationResponse {
  status?: string;
  tran_id?: string;
  val_id?: string;
  amount?: string | number;
  currency?: string;
  card_type?: string;
  card_brand?: string;
  store_amount?: string | number;
}

export interface SslCommerzValidatedTransaction {
  status: 'VALID' | 'VALIDATED';
  transactionId: string;
  validationId: string;
  amount: number;
  currency: string;
  cardType?: string;
  cardBrand?: string;
  storeAmount?: number;
}

export interface SslCommerzPaymentInitiation {
  paymentId: ObjectId;
  transactionId: string;
  checkoutUrl: string;
}

export interface SslCommerzIpnResult {
  processed: boolean;
  status: 'paid' | 'already_processed';
  transactionId: string;
}

export interface SslCommerzTransaction {
  findPaymentByTransactionId(transactionId: string): Promise<Payment | null>;
  markPaymentPaid(
    payment: Payment,
    transaction: SslCommerzValidatedTransaction,
    updatedAt: Date
  ): Promise<boolean>;
}

export interface SslCommerzStore {
  findOrder(orderId: ObjectId, userId: ObjectId): Promise<Order | null>;
  findPayment(paymentId: ObjectId): Promise<Payment | null>;
  findPaymentByTransactionId(transactionId: string): Promise<Payment | null>;
  findOrderForPayment(payment: Payment, userId: ObjectId): Promise<Order | null>;
  assignTransactionId(
    paymentId: ObjectId,
    orderId: ObjectId,
    userId: ObjectId,
    storeId: ObjectId,
    transactionId: string,
    updatedAt: Date
  ): Promise<boolean>;
  markPaymentInitiationFailed(
    paymentId: ObjectId,
    orderId: ObjectId,
    userId: ObjectId,
    storeId: ObjectId,
    transactionId: string,
    updatedAt: Date
  ): Promise<boolean>;
  markPaymentInitiationSucceeded(
    paymentId: ObjectId,
    orderId: ObjectId,
    userId: ObjectId,
    storeId: ObjectId,
    transactionId: string,
    checkoutUrl: string,
    updatedAt: Date
  ): Promise<boolean>;
  withTransaction<T>(work: (transaction: SslCommerzTransaction) => Promise<T>): Promise<T>;
}

type FetchGateway = typeof fetch;

function isPaymentConcurrencyError(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false;
  if ('code' in error && typeof error.code === 'number' && [11000, 112].includes(error.code)) {
    return true;
  }
  return (
    'hasErrorLabel' in error &&
    typeof error.hasErrorLabel === 'function' &&
    error.hasErrorLabel('TransientTransactionError')
  );
}

function getRequiredEnvironmentValue(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value || (value.startsWith('<') && value.endsWith('>'))) {
    throw new ServiceError(`SSLCommerz sandbox configuration is missing ${key}`, 503);
  }
  return value;
}

function getBaseUrl(env: NodeJS.ProcessEnv, key: 'CORS_ORIGIN' | 'BETTER_AUTH_URL'): string {
  const value = getRequiredEnvironmentValue(env, key);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ServiceError(`SSLCommerz callback base ${key} is invalid`, 503);
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (key === 'CORS_ORIGIN' && url.pathname !== '/')
  ) {
    throw new ServiceError(`SSLCommerz callback base ${key} must be a valid origin`, 503);
  }
  if (
    url.pathname !== '/' &&
    url.pathname !== ''
  ) {
    throw new ServiceError(`SSLCommerz callback base ${key} must not contain a path`, 503);
  }
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    (env.NODE_ENV === 'production' && url.protocol !== 'https:')
  ) {
    throw new ServiceError(`SSLCommerz callback base ${key} must use HTTPS in production`, 503);
  }
  return url.origin;
}

function joinCallbackUrl(baseUrl: string, path: string): string {
  return new URL(path, `${baseUrl.replace(/\/+$/, '')}/`).toString();
}

export function readSslCommerzConfig(env: NodeJS.ProcessEnv = process.env): SslCommerzConfig {
  const clientBaseUrl = getBaseUrl(env, 'CORS_ORIGIN');
  const serverBaseUrl = getBaseUrl(env, 'BETTER_AUTH_URL');
  return {
    storeId: getRequiredEnvironmentValue(env, 'SSLCZ_STORE_ID'),
    storePassword: getRequiredEnvironmentValue(env, 'SSLCZ_STORE_PASS'),
    successUrl: joinCallbackUrl(clientBaseUrl, '/api/payment/success'),
    failUrl: joinCallbackUrl(clientBaseUrl, '/api/payment/fail'),
    cancelUrl: joinCallbackUrl(clientBaseUrl, '/api/payment/cancel'),
    ipnUrl: joinCallbackUrl(serverBaseUrl, '/api/payments/ipn'),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readJsonResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    throw new ServiceError('SSLCommerz sandbox request failed', 502);
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw new ServiceError('SSLCommerz sandbox returned an invalid response', 502);
  }
}

async function fetchGateway(
  fetcher: FetchGateway,
  url: string,
  init: RequestInit
): Promise<Response> {
  try {
    return await fetcher(url, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ServiceError('Could not reach SSLCommerz sandbox', 502);
  }
}

function requireCallbackAddress(order: Order, field: string): string {
  const value = order.address[field];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ServiceError('Order delivery details are incomplete for payment', 409);
  }
  return value.trim();
}

function getSandboxCheckoutUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048) {
    throw new ServiceError('SSLCommerz sandbox did not return a valid checkout URL', 502);
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ServiceError('SSLCommerz sandbox did not return a valid checkout URL', 502);
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'sandbox.sslcommerz.com' ||
    (url.port !== '' && url.port !== '443') ||
    url.username !== '' ||
    url.password !== '' ||
    url.hash !== ''
  ) {
    throw new ServiceError('SSLCommerz sandbox did not return a valid checkout URL', 502);
  }
  return url.toString();
}

function normalizeAmount(value: string | number | undefined): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount) && isValidMoney(amount) ? amount : null;
}

function amountsMatch(left: number, right: number): boolean {
  return Math.round(left * 100) === Math.round(right * 100);
}

function normalizeValidatedTransaction(
  response: SslCommerzValidationResponse,
  transactionId: string,
  validationId: string
): SslCommerzValidatedTransaction {
  const amount = normalizeAmount(response.amount);
  const status = response.status?.toUpperCase();
  if (
    !amount ||
    !response.tran_id ||
    response.tran_id !== transactionId ||
    !response.val_id ||
    response.val_id !== validationId ||
    (status !== 'VALID' && status !== 'VALIDATED') ||
    typeof response.currency !== 'string'
  ) {
    throw new ServiceError('SSLCommerz transaction validation failed', 422);
  }

  const storeAmount = normalizeAmount(response.store_amount);
  return {
    status,
    transactionId,
    validationId,
    amount,
    currency: response.currency,
    ...(typeof response.card_type === 'string' ? { cardType: response.card_type } : {}),
    ...(typeof response.card_brand === 'string' ? { cardBrand: response.card_brand } : {}),
    ...(storeAmount !== null ? { storeAmount } : {}),
  };
}

function createTransactionId(): string {
  return `GB${randomBytes(12).toString('hex')}`;
}

function createMongoStore(): SslCommerzStore {
  return {
    async findOrder(orderId, userId) {
      return orders().findOne({ _id: orderId, userId });
    },
    async findPayment(paymentId) {
      return payments().findOne({ _id: paymentId });
    },
    async findPaymentByTransactionId(transactionId) {
      return payments().findOne({ transactionId, provider: 'sslcommerz' });
    },
    async findOrderForPayment(payment, userId) {
      if (!payment._id) return null;
      return orders().findOne({
        _id: payment.orderId,
        paymentId: payment._id,
        userId,
        paymentProvider: 'sslcommerz',
      });
    },
    async assignTransactionId(paymentId, orderId, userId, storeId, transactionId, updatedAt) {
      const client = getMongoClient();
      if (!client) throw new ServiceError('MongoDB client not connected', 503);

      const session = client.startSession();
      try {
        session.startTransaction();
        const orderUpdate = await orders().updateOne(
          {
            _id: orderId,
            userId,
            storeId,
            paymentProvider: 'sslcommerz',
            paymentId,
            paymentStatus: 'pending',
            status: { $in: ['pending', 'confirmed'] },
          },
          { $set: { updatedAt } },
          { session }
        );
        if (orderUpdate.matchedCount !== 1) {
          await session.abortTransaction();
          return false;
        }

        const paymentUpdate = await payments().updateOne(
          {
            _id: paymentId,
            orderId,
            userId,
            storeId,
            provider: 'sslcommerz',
            status: 'pending',
            transactionId: { $exists: false },
            currency: { $in: ['BDT', 'USD'] },
          },
          { $set: { transactionId, currency: 'BDT', updatedAt } },
          { session }
        );
        if (paymentUpdate.modifiedCount !== 1) {
          await session.abortTransaction();
          return false;
        }
        await session.commitTransaction();
        return true;
      } catch (error) {
        if (session.inTransaction()) await session.abortTransaction();
        if (isPaymentConcurrencyError(error)) {
          throw new ServiceError('Payment initiation is already in progress', 409);
        }
        throw error;
      } finally {
        await session.endSession();
      }
    },
    async markPaymentInitiationFailed(
      paymentId,
      orderId,
      userId,
      storeId,
      transactionId,
      updatedAt
    ) {
      const client = getMongoClient();
      if (!client) throw new ServiceError('MongoDB client not connected', 503);

      const session = client.startSession();
      try {
        session.startTransaction();
        const paymentUpdate = await payments().updateOne(
          {
            _id: paymentId,
            orderId,
            userId,
            storeId,
            provider: 'sslcommerz',
            status: 'pending',
            transactionId,
          },
          {
            $set: {
              status: 'failed',
              'gatewayResponse.initiation_status': 'FAILED',
              updatedAt,
            },
          },
          { session }
        );
        const orderUpdate =
          paymentUpdate.matchedCount === 1
            ? await orders().updateOne(
                {
                  _id: orderId,
                  userId,
                  storeId,
                  paymentId,
                  paymentProvider: 'sslcommerz',
                  paymentStatus: 'pending',
                },
                { $set: { paymentStatus: 'failed', updatedAt } },
                { session }
              )
            : null;
        if (orderUpdate?.matchedCount !== 1) {
          throw new ServiceError('Payment changed while initiation was processing', 409);
        }
        await session.commitTransaction();
        return true;
      } catch (error) {
        if (session.inTransaction()) await session.abortTransaction();
        throw error;
      } finally {
        await session.endSession();
      }
    },
    async markPaymentInitiationSucceeded(
      paymentId,
      orderId,
      userId,
      storeId,
      transactionId,
      checkoutUrl,
      updatedAt
    ) {
      const result = await payments().updateOne(
        {
          _id: paymentId,
          orderId,
          userId,
          storeId,
          provider: 'sslcommerz',
          status: 'pending',
          transactionId,
        },
        {
          $set: {
            gatewayResponse: {
              initiation_status: 'SUCCESS',
              GatewayPageURL: checkoutUrl,
            },
            updatedAt,
          },
        }
      );
      return result.modifiedCount === 1;
    },
    async withTransaction<T>(work: (transaction: SslCommerzTransaction) => Promise<T>) {
      const client = getMongoClient();
      if (!client) throw new ServiceError('MongoDB client not connected', 503);

      const session = client.startSession();
      try {
        session.startTransaction();
        const transaction: SslCommerzTransaction = {
          findPaymentByTransactionId: (transactionId) =>
            payments().findOne({ transactionId, provider: 'sslcommerz' }, { session }),
          markPaymentPaid: async (payment, validated, updatedAt) => {
            if (!payment._id) return false;
            const order = await orders().findOne(
              {
                _id: payment.orderId,
                paymentId: payment._id,
                paymentProvider: 'sslcommerz',
                paymentStatus: 'pending',
                status: { $nin: ['cancelled', 'delivered'] },
              },
              { session }
            );
            if (!order) return false;

            const gatewayResponse: Record<string, unknown> = {
              status: validated.status,
              tran_id: validated.transactionId,
              val_id: validated.validationId,
              amount: validated.amount,
              currency: validated.currency,
              ...(validated.cardType ? { card_type: validated.cardType } : {}),
              ...(validated.cardBrand ? { card_brand: validated.cardBrand } : {}),
              ...(validated.storeAmount !== undefined
                ? { store_amount: validated.storeAmount }
                : {}),
            };
            const paymentUpdate = await payments().updateOne(
              {
                _id: payment._id,
                orderId: payment.orderId,
                provider: 'sslcommerz',
                status: 'pending',
                transactionId: validated.transactionId,
                amount: payment.amount,
                currency: payment.currency,
              },
              {
                $set: {
                  status: 'paid',
                  valId: validated.validationId,
                  ...(validated.cardType ? { cardType: validated.cardType } : {}),
                  ...(validated.cardBrand ? { cardBrand: validated.cardBrand } : {}),
                  ...(validated.storeAmount !== undefined
                    ? { storeAmount: validated.storeAmount }
                    : {}),
                  gatewayResponse,
                  updatedAt,
                },
              },
              { session }
            );
            if (paymentUpdate.matchedCount !== 1) return false;

            const orderUpdate = await orders().updateOne(
              {
                _id: payment.orderId,
                paymentId: payment._id,
                paymentProvider: 'sslcommerz',
                paymentStatus: 'pending',
                status: order.status,
              },
              {
                $set: {
                  paymentStatus: 'paid',
                  ...(order.status === 'pending' ? { status: 'confirmed' } : {}),
                  updatedAt,
                },
              },
              { session }
            );
            return orderUpdate.matchedCount === 1;
          },
        };
        const result = await work(transaction);
        await session.commitTransaction();
        return result;
      } catch (error) {
        if (session.inTransaction()) await session.abortTransaction();
        throw error;
      } finally {
        await session.endSession();
      }
    },
  };
}

export function createSslCommerzService(
  dependencies: {
    store?: SslCommerzStore;
    ensureCustomer?: (userId: ObjectId) => Promise<Profile>;
    getConfig?: () => SslCommerzConfig;
    fetch?: FetchGateway;
    now?: () => Date;
    createTransactionId?: () => string;
  } = {}
) {
  const store = dependencies.store ?? createMongoStore();
  const ensureCustomer = dependencies.ensureCustomer ?? getCustomerProfile;
  const getConfig = dependencies.getConfig ?? (() => readSslCommerzConfig());
  const fetcher = dependencies.fetch ?? fetch;
  const now = dependencies.now ?? (() => new Date());
  const makeTransactionId = dependencies.createTransactionId ?? createTransactionId;

  async function validatePayment(
    transactionId: string,
    validationId: string
  ): Promise<SslCommerzValidatedTransaction> {
    if (!transactionId.trim() || !validationId.trim()) {
      throw new ServiceError('SSLCommerz transaction and validation IDs are required', 400);
    }

    const config = getConfig();
    const validationUrl = new URL(SANDBOX_VALIDATION_URL);
    validationUrl.searchParams.set('val_id', validationId);
    validationUrl.searchParams.set('store_id', config.storeId);
    validationUrl.searchParams.set('store_passwd', config.storePassword);
    validationUrl.searchParams.set('v', '1');
    validationUrl.searchParams.set('format', 'json');

    const response = await fetchGateway(fetcher, validationUrl.toString(), { method: 'GET' });
    const body: unknown = await readJsonResponse(response);
    if (!isRecord(body)) {
      throw new ServiceError('SSLCommerz sandbox returned an invalid validation response', 502);
    }
    return normalizeValidatedTransaction(
      body as SslCommerzValidationResponse,
      transactionId,
      validationId
    );
  }

  async function handleIpn(payload: {
    tran_id?: unknown;
    val_id?: unknown;
  }): Promise<SslCommerzIpnResult> {
    if (
      typeof payload?.tran_id !== 'string' ||
      typeof payload.val_id !== 'string' ||
      !payload.tran_id.trim() ||
      !payload.val_id.trim()
    ) {
      throw new ServiceError('SSLCommerz IPN payload is invalid', 400);
    }

    const validated = await validatePayment(payload.tran_id, payload.val_id);
    return store.withTransaction(async (transaction) => {
      const payment = await transaction.findPaymentByTransactionId(validated.transactionId);
      if (!payment) throw new ServiceError('SSLCommerz payment was not found', 404);
      if (payment.status === 'paid') {
        return {
          processed: false,
          status: 'already_processed',
          transactionId: validated.transactionId,
        };
      }
      if (
        payment.status !== 'pending' ||
        !amountsMatch(payment.amount, validated.amount) ||
        payment.currency !== validated.currency
      ) {
        throw new ServiceError('Validated transaction does not match the pending payment', 409);
      }
      if (!(await transaction.markPaymentPaid(payment, validated, now()))) {
        throw new ServiceError('Payment changed while IPN was processing', 409);
      }
      return { processed: true, status: 'paid', transactionId: validated.transactionId };
    });
  }

  return {
    async initiatePayment(
      orderId: ObjectId | string,
      userId: ObjectId
    ): Promise<SslCommerzPaymentInitiation> {
      const customer = await ensureCustomer(userId);
      const id = toObjectId(orderId, 'Order ID');
      const order = await store.findOrder(id, userId);
      if (!order) throw new ServiceError('Order not found', 404);
      if (order.paymentProvider !== 'sslcommerz') {
        throw new ServiceError('Only SSLCommerz orders can be paid through this service', 409);
      }
      if (!['pending', 'confirmed'].includes(order.status) || order.paymentStatus !== 'pending') {
        throw new ServiceError('Order is not eligible for payment', 409);
      }
      if (!isValidMoney(order.total) || order.total <= 0 || !order.paymentId || !order._id) {
        throw new ServiceError('Order payment details are invalid', 409);
      }

      const payment = await store.findPayment(order.paymentId);
      if (
        !payment ||
        payment.orderId.toHexString() !== order._id.toHexString() ||
        !payment.userId.equals(userId) ||
        !payment.storeId.equals(order.storeId) ||
        payment.provider !== 'sslcommerz' ||
        payment.status !== 'pending' ||
        !amountsMatch(payment.amount, order.total) ||
        (payment.currency !== 'BDT' &&
          !(payment.currency === 'USD' && !payment.transactionId))
      ) {
        throw new ServiceError('Pending SSLCommerz payment was not found', 409);
      }
      if (payment.transactionId) {
        const savedCheckoutUrl = payment.gatewayResponse?.GatewayPageURL;
        if (
          payment.gatewayResponse?.initiation_status === 'SUCCESS' &&
          typeof savedCheckoutUrl === 'string'
        ) {
          return {
            paymentId: payment._id!,
            transactionId: payment.transactionId,
            checkoutUrl: getSandboxCheckoutUrl(savedCheckoutUrl),
          };
        }
        throw new ServiceError(
          'Payment initiation was already attempted. Check the existing payment status before retrying.',
          409
        );
      }

      const config = getConfig();
      const transactionId = makeTransactionId();
      if (!transactionId.trim() || transactionId.length > 128) {
        throw new ServiceError('Could not generate a valid payment transaction reference', 500);
      }
      const payload = new URLSearchParams({
        store_id: config.storeId,
        store_passwd: config.storePassword,
        total_amount: payment.amount.toFixed(2),
        currency: 'BDT',
        tran_id: transactionId,
        success_url: config.successUrl,
        fail_url: config.failUrl,
        cancel_url: config.cancelUrl,
        ipn_url: config.ipnUrl,
        shipping_method: 'NO',
        product_name: 'GreenBasket order',
        product_category: 'Grocery',
        product_profile: 'general',
        cus_name: customer.name,
        cus_email: customer.email,
        cus_add1: requireCallbackAddress(order, 'street'),
        cus_city: requireCallbackAddress(order, 'city'),
        cus_country: requireCallbackAddress(order, 'country'),
        cus_phone: requireCallbackAddress(order, 'phone'),
      });

      if (
        !(await store.assignTransactionId(
          payment._id!,
          order._id,
          userId,
          order.storeId,
          transactionId,
          now()
        ))
      ) {
        throw new ServiceError('Payment changed while initiation was processing', 409);
      }

      const response = await fetchGateway(fetcher, SANDBOX_INIT_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: payload,
      });
      const body: unknown = await readJsonResponse(response);
      if (!isRecord(body)) {
        throw new ServiceError('SSLCommerz sandbox returned an invalid initiation response', 502);
      }
      const gatewayResponse = body as SslCommerzGatewayResponse;
      const gatewayStatus = gatewayResponse.status?.toUpperCase();
      if (gatewayStatus === 'FAILED' || gatewayStatus === 'FAIL') {
        await store.markPaymentInitiationFailed(
          payment._id!,
          order._id,
          userId,
          order.storeId,
          transactionId,
          now()
        );
        throw new ServiceError('SSLCommerz sandbox could not initialize the payment', 502);
      }
      if (gatewayStatus !== 'SUCCESS') {
        throw new ServiceError('SSLCommerz sandbox could not initialize the payment', 502);
      }

      const checkoutUrl = getSandboxCheckoutUrl(gatewayResponse.GatewayPageURL);
      if (
        !(await store.markPaymentInitiationSucceeded(
          payment._id!,
          order._id,
          userId,
          order.storeId,
          transactionId,
          checkoutUrl,
          now()
        ))
      ) {
        throw new ServiceError('Payment changed while initiation was processing', 409);
      }

      return { paymentId: payment._id!, transactionId, checkoutUrl };
    },

    validatePayment,

    async verifyPayment(
      transactionId: string,
      validationId: string,
      userId: ObjectId
    ): Promise<SslCommerzIpnResult> {
      if (!transactionId.trim() || !validationId.trim()) {
        throw new ServiceError('SSLCommerz transaction and validation IDs are required', 400);
      }
      const payment = await store.findPaymentByTransactionId(transactionId);
      if (
        !payment ||
        !payment.userId.equals(userId) ||
        payment.provider !== 'sslcommerz' ||
        !(await store.findOrderForPayment(payment, userId))
      ) {
        throw new ServiceError('Payment not found', 404);
      }
      return handleIpn({ tran_id: transactionId, val_id: validationId });
    },

    handleIpn,
  };
}

export const sslCommerzService = createSslCommerzService();
