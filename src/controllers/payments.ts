import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess, sendError } from '../lib/response.js';
import { payments } from '../db/collections.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { retryPayment } from '../services/paymentService.js';
import { sslCommerzService } from '../services/sslcommerz.service.js';

function customerProfileId(req: Request): ObjectId {
  const profile = (req as AuthenticatedRequest).profile;
  if (!profile?._id) {
    throw new Error('Authenticated customer profile is missing');
  }
  return profile._id;
}

function callbackValue(req: Request, key: string): string | undefined {
  const body = req.body as Record<string, unknown> | undefined;
  const bodyValue = body?.[key];
  if (typeof bodyValue === 'string') return bodyValue;
  const queryValue = req.query[key];
  return typeof queryValue === 'string' ? queryValue : undefined;
}

export function createPaymentsController(
  services: {
    retryPayment?: typeof retryPayment;
    initiatePayment?: typeof sslCommerzService.initiatePayment;
    verifyPayment?: typeof sslCommerzService.verifyPayment;
    handleIpn?: typeof sslCommerzService.handleIpn;
  } = {}
) {
  const retryOrderPayment = services.retryPayment ?? retryPayment;
  const initiateSslCommerzPayment =
    services.initiatePayment ?? sslCommerzService.initiatePayment;
  const verifySslCommerzPayment = services.verifyPayment ?? sslCommerzService.verifyPayment;
  const handleSslCommerzIpn = services.handleIpn ?? sslCommerzService.handleIpn;

  return {
    list: async (_req: Request, res: Response) => {
      const items = await payments().find({}).toArray();
      return sendSuccess(res, items, 'Payments retrieved');
    },

    getById: async (req: Request, res: Response) => {
      const { id } = req.params;
      if (!ObjectId.isValid(id)) {
        return sendError(res, 'Invalid payment ID format', 400);
      }
      const item = await payments().findOne({ _id: new ObjectId(id) });
      if (!item) {
        return sendError(res, 'Payment not found', 404);
      }
      return sendSuccess(res, item, 'Payment retrieved');
    },

    create: async (_req: Request, res: Response) => {
      return sendError(res, 'Not implemented', 501);
    },

    update: async (_req: Request, res: Response) => {
      return sendError(res, 'Not implemented', 501);
    },

    delete: async (_req: Request, res: Response) => {
      return sendError(res, 'Not implemented', 501);
    },

    retry: async (req: Request, res: Response) => {
      const attempt = await retryOrderPayment(req.params.id, customerProfileId(req));
      return sendSuccess(res, attempt, 'Payment retry created', 201);
    },

    initiate: async (req: Request, res: Response) => {
      const { orderId } = req.body as { orderId: string };
      const result = await initiateSslCommerzPayment(orderId, customerProfileId(req));
      return sendSuccess(res, result, 'Sandbox payment initiated', 201);
    },

    verify: async (req: Request, res: Response) => {
      const { transactionId, validationId } = req.body as {
        transactionId: string;
        validationId: string;
      };
      const result = await verifySslCommerzPayment(
        transactionId.trim(),
        validationId.trim(),
        customerProfileId(req)
      );
      return sendSuccess(res, result, 'Payment verified');
    },

    success: async (req: Request, res: Response) => {
      const result = await handleSslCommerzIpn({
        tran_id: callbackValue(req, 'tran_id'),
        val_id: callbackValue(req, 'val_id'),
      });
      return sendSuccess(res, result, 'Sandbox payment callback processed');
    },

    ipn: async (req: Request, res: Response) => {
      const result = await handleSslCommerzIpn({
        tran_id: callbackValue(req, 'tran_id'),
        val_id: callbackValue(req, 'val_id'),
      });
      return sendSuccess(res, result, 'Sandbox IPN processed');
    },

    failure: async (_req: Request, res: Response) =>
      sendSuccess(
        res,
        { received: true, paymentStatus: 'unchanged' },
        'Failure callback received; payment status requires server verification',
        202
      ),

    cancellation: async (_req: Request, res: Response) =>
      sendSuccess(
        res,
        { received: true, paymentStatus: 'unchanged' },
        'Cancellation callback received; payment status requires server verification',
        202
      ),
  };
}

export const paymentsController = createPaymentsController();
