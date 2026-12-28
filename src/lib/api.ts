import { auth } from './firebase';
import type {
  BuyResponse,
  BuffCheckResponse,
  BuffOrderResponse,
  BuffStatusLine,
  BuffStatusResponse,
  ClientPreflightResponse,
  ClientPurchaseResponse,
  Currency,
  DepositResponse,
  DepositStatusResponse,
  ExchangeRate,
  NprRate,
  ProdSellerOrder,
  ResellerLedgerSyncItem,
  ShopProduct,
  SupplierSummary,
  WalletBalance,
} from '../types';

export class ApiError extends Error {
  status: number;
  payload: Record<string, unknown>;
  keyMissing: boolean;

  constructor(message: string, status: number, payload: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
    this.keyMissing = payload.keyConfigured === false;
  }
}

async function request<T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; authRequired?: boolean } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.authRequired !== false) {
    const user = auth.currentUser;
    if (!user) {
      throw new ApiError('Please sign in to access this endpoint.', 401);
    }
    const token = await user.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  }
  const init: RequestInit = {
    method: options.method || 'GET',
    headers,
  };
  if (options.method === 'POST' && options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  const res = await fetch(path, init);
  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    json = {};
  }
  // Note: 202 from /api/shop/buff/order carries a valid batch_id and must be returned to caller!
  if (!res.ok && res.status !== 202) {
    const msg =
      (typeof json.error === 'string' && json.error) ||
      (typeof json.message === 'string' && json.message) ||
      `Request failed with status ${res.status}`;
    throw new ApiError(msg, res.status, json);
  }
  return { ...(json as object), __httpStatus: res.status } as T;
}

export function normalizeProducts(payload: unknown): ShopProduct[] {
  let rawList: unknown[] = [];
  if (Array.isArray(payload)) {
    rawList = payload;
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.products)) rawList = obj.products;
    else if (Array.isArray(obj.data)) rawList = obj.data;
    else if (Array.isArray(obj.items)) rawList = obj.items;
    else if (obj.data && typeof obj.data === 'object' && Array.isArray((obj.data as Record<string, unknown>).products)) {
      rawList = (obj.data as Record<string, unknown>).products as unknown[];
    }
  }
  return rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const idNum = Number(item.id ?? item.product_id ?? 0);
      const priceVndRaw = item.price_vnd ?? item.vnd_price ?? item.price;
      const priceUsdtRaw = item.price_usdt ?? item.usdt_price;
      const stockRaw = item.stock ?? item.available ?? item.in_stock ?? item.quantity ?? item.count;
      return {
        ...item,
        id: Number.isFinite(idNum) && idNum > 0 ? idNum : 0,
        name: String(item.name ?? item.title ?? item.product_name ?? `Product #${idNum || ''}`).trim(),
        description: item.description != null ? String(item.description) : undefined,
        category: item.category != null ? String(item.category) : undefined,
        price_vnd: priceVndRaw != null && Number.isFinite(Number(priceVndRaw)) ? Number(priceVndRaw) : undefined,
        price_usdt:
          priceUsdtRaw != null && priceUsdtRaw !== '' && Number.isFinite(Number(priceUsdtRaw))
            ? Number(priceUsdtRaw)
            : null,
        stock: stockRaw != null && Number.isFinite(Number(stockRaw)) ? Number(stockRaw) : undefined,
        bonus: item.bonus != null && Number.isFinite(Number(item.bonus)) ? Number(item.bonus) : undefined,
      } as ShopProduct;
    });
}

export function normalizeBalance(payload: unknown): WalletBalance {
  const obj = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const nested =
    obj.balance && typeof obj.balance === 'object'
      ? (obj.balance as Record<string, unknown>)
      : obj.wallet && typeof obj.wallet === 'object'
        ? (obj.wallet as Record<string, unknown>)
        : obj.data && typeof obj.data === 'object'
          ? (obj.data as Record<string, unknown>)
          : obj;
  const vnd = Number(nested.balance_vnd ?? nested.vnd ?? obj.balance_vnd ?? obj.vnd ?? 0);
  const usdt = Number(nested.balance_usdt ?? nested.usdt ?? obj.balance_usdt ?? obj.usdt ?? 0);
  return {
    balance_vnd: Number.isFinite(vnd) ? vnd : 0,
    balance_usdt: Number.isFinite(usdt) ? usdt : 0,
    username:
      typeof nested.username === 'string'
        ? nested.username
        : typeof obj.username === 'string'
          ? obj.username
          : undefined,
    raw: payload,
  };
}

export const apiClient = {
  health: () =>
    request<{ ok: boolean; keyConfigured: boolean; upstreamBase: string; timestamp: string }>(
      '/api/health',
      { authRequired: false }
    ),
  info: () =>
    request<Record<string, unknown>>('/api/shop/info', { authRequired: false }),
  rate: () =>
    request<ExchangeRate>('/api/shop/rate', { authRequired: false }),
  nprRate: () =>
    request<NprRate>('/api/shop/npr-rate', { authRequired: false }),
  storeProducts: async () => {
    const data = await request<{ success?: boolean; rate?: number; npr_rate?: number; products?: unknown[] }>(
      '/api/store/products',
      { authRequired: false }
    );
    return {
      rate: Number(data.rate || 0),
      nprRate: Number(data.npr_rate || 0),
      products: normalizeProducts(data),
    };
  },
  products: async () => {
    const data = await request<unknown>('/api/shop/products');
    return normalizeProducts(data);
  },
  adminGetPricing: () =>
    request<{ success: boolean; markupUsd: number; markupPercent: number }>('/api/admin/pricing'),
  adminSetPricing: (markupUsd: number, markupPercent: number) =>
    request<{ success: boolean; markupUsd: number; markupPercent: number }>('/api/admin/pricing', {
      method: 'POST',
      body: { markupUsd, markupPercent },
    }),
  balance: async () => {
    const data = await request<unknown>('/api/shop/balance');
    return normalizeBalance(data);
  },
  createDeposit: (amount: number) =>
    request<DepositResponse>('/api/shop/deposit', {
      method: 'POST',
      body: { amount, currency: 'usdt' },
    }),
  depositStatus: (paymentCode: string) =>
    request<DepositStatusResponse>(
      `/api/shop/deposit/status?code=${encodeURIComponent(paymentCode)}`
    ),
  buy: (productId: number, quantity: number, currency: Currency) =>
    request<BuyResponse>('/api/shop/buy', {
      method: 'POST',
      body: { product_id: productId, quantity, currency },
    }),
  orders: () =>
    request<Record<string, unknown>>('/api/shop/orders'),
  buffCheck: (ordersText: string) =>
    request<BuffCheckResponse>('/api/shop/buff/check', {
      method: 'POST',
      body: { orders_text: ordersText },
    }),
  buffOrder: (ordersText: string, currency: Currency) =>
    request<BuffOrderResponse & { __httpStatus?: number }>('/api/shop/buff/order', {
      method: 'POST',
      body: { orders_text: ordersText, currency },
    }),
  buffStatus: (batchId: string) =>
    request<BuffStatusResponse>(
      `/api/shop/buff/status?batch_id=${encodeURIComponent(batchId)}`
    ),
  buffOrders: (limit = 100) =>
    request<{ success: boolean; orders: BuffStatusLine[] }>(
      `/api/shop/buff/orders?limit=${limit}`
    ),
  clientPreflight: (productId: number, quantity: number) =>
    request<ClientPreflightResponse>('/api/client/purchase/preflight', {
      method: 'POST',
      body: { product_id: productId, quantity },
    }),
  clientPurchase: (payload: {
    orderId: string;
    product_id: number;
    quantity: number;
    idempotencyKey: string;
    email?: string;
    emails?: string[];
  }) =>
    request<ClientPurchaseResponse>('/api/client/purchase', {
      method: 'POST',
      body: payload,
    }),
  clientSyncOrder: (orderId: string) =>
    request<{
      success: boolean;
      status: 'done' | 'processing' | 'failed';
      items: string[];
      activationInstructions?: string[];
    }>(`/api/client/orders/${encodeURIComponent(orderId)}/sync`),
  adminGetSuppliers: () =>
    request<{
      success: boolean;
      suppliers: SupplierSummary[];
      totalBalanceUsdt: number;
      checkedAt: string;
    }>('/api/admin/suppliers'),
  adminTestProdSeller: () =>
    request<{
      success: boolean;
      latencyMs: number;
      keyConfigured: boolean;
      ok: boolean;
      balanceUsdt?: number;
      membership?: string;
      username?: string;
      productCount?: number;
      error?: string;
      checkedAt: string;
    }>('/api/admin/suppliers/prodseller/test', { method: 'POST' }),
  adminGetProdSellerOrders: (params: { page?: number; limit?: number; status?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.status) qs.set('status', params.status);
    return request<{
      orders?: ProdSellerOrder[];
      pagination?: { page: number; limit: number; total: number; pages: number };
    }>(`/api/admin/suppliers/prodseller/orders?${qs.toString()}`);
  },
  adminGetProdSellerOrder: (orderId: string) =>
    request<ProdSellerOrder>(`/api/admin/suppliers/prodseller/orders/${encodeURIComponent(orderId)}`),
  adminProdSellerBuy: (payload: {
    productId: string;
    quantity: number;
    email?: string;
    emails?: string[];
    idempotencyKey?: string;
  }) =>
    request<ProdSellerOrder & { error?: string }>('/api/admin/suppliers/prodseller/buy', {
      method: 'POST',
      body: payload,
    }),
  adminGetResellerLedger: () =>
    request<{ success: boolean; entries: ResellerLedgerSyncItem[]; totalEntries: number }>(
      '/api/admin/reseller-ledger'
    ),
  adminAckResellerLedger: (orderIds: string[]) =>
    request<{ success: boolean }>('/api/admin/reseller-ledger/ack', {
      method: 'POST',
      body: { orderIds },
    }),
  adminInvalidateOverrides: () =>
    request<{ success: boolean }>('/api/admin/product-overrides/invalidate', {
      method: 'POST',
    }),
  adminTestConnection: () =>
    request<{
      success: boolean;
      latencyMs: number;
      upstreamBase: string;
      keyConfigured: boolean;
      publicOk: boolean;
      info: Record<string, unknown>;
      rate: ExchangeRate;
      auth: {
        ok: boolean;
        status: number;
        balance?: unknown;
        productCount?: number;
        error?: string;
      };
      checkedAt: string;
    }>('/api/admin/test-connection', { method: 'POST' }),
};

export function formatCents(cents: number): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  const sign = safe < 0 ? '-' : '';
  return `${sign}$${(Math.abs(safe) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatVnd(value: number): string {
  return `${Math.round(Number.isFinite(value) ? value : 0).toLocaleString('en-US')} ₫`;
}

export function formatNpr(value: number, decimals?: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const d = decimals !== undefined ? decimals : safe > 0 && safe < 1000 ? 2 : 0;
  return `Rs. ${safe.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })}`;
}

export function formatUsd(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `$${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatUsdt(value: number, decimals = 4): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: decimals,
  })} USDT`;
}

export function formatMoney(value: number, currency: Currency): string {
  return currency === 'vnd' ? formatVnd(value) : formatUsdt(value);
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
  return cleaned || `ref_${Date.now()}`;
}
