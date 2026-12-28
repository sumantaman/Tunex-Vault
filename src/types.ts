import { Timestamp } from 'firebase/firestore';

export type Currency = 'vnd' | 'usdt';
export type DisplayCurrency = 'usdt' | 'npr';

export type NavSection =
  | 'overview'
  | 'catalog'
  | 'wallet'
  | 'orders'
  | 'support'
  | 'buff'
  | 'supplier'
  | 'docs'
  | 'admin';

export type OrderStatus =
  | 'pending'
  | 'processing'
  | 'done'
  | 'failed'
  | 'needs_check'
  | 'needs_check_alerted'
  | 'cancelled'
  | 'refunded';

export type PricingMode = 'default' | 'fixed' | 'percent';

export interface ShopProduct {
  id: number;
  name: string;
  original_name?: string;
  description?: string;
  category?: string;
  original_category?: string;
  price_vnd?: number;
  price_usdt?: number | null;
  price_npr?: number | null;
  selling_price_cents?: number;
  cost_vnd?: number;
  cost_usdt?: number | null;
  cost_cents?: number;
  profit_usdt?: number;
  profit_cents?: number;
  profit_vnd?: number;
  pricing_mode?: PricingMode;
  override_markup_percent?: number;
  override_fixed_cents?: number;
  markup_applied_usd?: number;
  enabled?: boolean;
  stock?: number;
  bonus?: number;
  min_quantity?: number;
  max_quantity?: number;
  image?: string;
  requires_email_activation?: boolean;
  delivery_type?: string;
  supplier?: 'shopbot' | 'prodseller';
  supplier_label?: string;
  external_id?: string;
  public_price_usdt?: number;
  sold_count?: number;
  [key: string]: unknown;
}

export interface ClientPreflightResponse {
  success: boolean;
  productId: number;
  name: string;
  quantity: number;
  bonus: number;
  stock: number | null;
  unitSellingCents: number;
  totalSellingCents: number;
  unitPriceUsdt: number;
  totalPriceUsdt: number;
  totalPriceVnd: number;
  requiresEmailActivation?: boolean;
  error?: string;
}

export interface ClientPurchaseResponse {
  success: boolean;
  status: 'done' | 'failed' | 'needs_check' | 'processing';
  order?: {
    order_group: string;
    product: string;
    quantity: number;
    bonus: number;
    total_items: number;
    total_price: number;
    currency: string;
  };
  items?: string[];
  activationInstructions?: string[];
  supplierOrderId?: string;
  refundQueued?: boolean;
  error?: string;
  __httpStatus?: number;
}

export interface SupplierSummary {
  id: 'shopbot' | 'prodseller';
  name: string;
  baseUrl: string;
  envKey: string;
  configured: boolean;
  ok: boolean;
  balanceUsdt: number;
  balanceVnd?: number;
  membership?: string;
  username?: string;
  productCount: number;
  error?: string;
}

export interface ProdSellerOrder {
  orderId: string;
  status: 'pending' | 'paid' | 'delivered' | 'failed' | string;
  product?: { id?: string; name?: string };
  quantity?: number;
  amount?: number;
  deliveredKey?: string;
  deliveredKeys?: string[];
  activationInstructions?: string[];
  createdAt?: string;
}

export interface WalletBalance {
  balance_vnd: number;
  balance_usdt: number;
  username?: string;
  raw?: unknown;
}

export interface ExchangeRate {
  success: boolean;
  usdt_vnd: number;
  description: string;
}

export interface NprRate {
  success: boolean;
  usd_npr: number;
  description: string;
  updated_at?: string;
}

export interface DepositResponse {
  success: boolean;
  deposit: {
    id: number;
    payment_code: string;
    status: string;
    amount_usdt: number;
    amount_vnd_equivalent: number;
    expires_in_minutes: number;
    wallet_transfer: {
      address: string;
      network: string;
      exact_amount: number;
      instruction: string;
    };
  };
  status_endpoint?: string;
  note?: string;
}

export interface DepositStatusResponse {
  success: boolean;
  deposit: {
    id: number;
    currency: string;
    amount: number;
    payment_code: string;
    status: string;
    balance_vnd: number;
    balance_usdt: number;
  };
  paid: boolean;
  message: string;
}

export interface BuyResponse {
  success: boolean;
  order: {
    order_group: string;
    product: string;
    quantity: number;
    bonus: number;
    total_items: number;
    total_price: number;
    currency: string;
  };
  items: string[];
  new_balance: number;
}

export interface BuffCheckResponse {
  success: boolean;
  gross_cost_vnd: number;
  sell_price_vnd: number;
  sell_price_usdt: number;
  orders_breakdown: Array<{
    line_no: number;
    invite_code: string;
    quantity_b: number;
    valid: boolean;
    error?: string;
  }>;
  fundable: boolean;
}

export interface BuffOrderResponse {
  success: boolean;
  batch_id: string;
  sell_price_vnd: number;
  sell_price_usdt: number;
  currency: Currency;
  orders: Array<{
    invite_code: string;
    quantity_b: number;
    sell_price_vnd: number;
    order_code: string;
  }>;
  status_endpoint: string;
  error?: string;
}

export interface BuffStatusLine {
  invite_code: string;
  quantity_b: number;
  sell_price_vnd: number;
  sell_price_usdt: number;
  currency: Currency;
  status: 'pending' | 'done' | 'failed' | 'needs_check' | 'needs_check_alerted';
  order_code: string;
  created_at?: string;
  completed_at?: string | null;
  batch_id?: string;
}

export interface BuffStatusResponse {
  success: boolean;
  batch_id: string;
  orders: BuffStatusLine[];
  is_done: boolean;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL: string;
  role: 'user' | 'admin';
  suspended: boolean;
  totalOrders: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface UserPrivate {
  uid: string;
  email: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PlatformConfig {
  storeName: string;
  announcement: string;
  announcementActive: boolean;
  maintenanceMode: boolean;
  defaultCurrency: Currency;
  cachedUsdtVndRate: number;
  markupUsd: number;
  markupPercent: number;
  supportContact: string;
  updatedAt: Timestamp | null;
  updatedBy: string;
}

export interface ClientWallet {
  uid: string;
  balanceCents: number;
  totalCreditedCents: number;
  totalSpentCents: number;
  totalRefundedCents: number;
  currency: 'usdt';
  updatedAt: Timestamp | null;
  updatedBy: string;
}

export type WalletTxType =
  | 'admin_credit'
  | 'admin_debit'
  | 'client_deposit'
  | 'product_purchase'
  | 'refund'
  | 'adjustment';

export interface WalletTransaction {
  id?: string;
  ownerId: string;
  actorId: string;
  type: WalletTxType;
  amountCents: number;
  balanceBeforeCents: number;
  balanceAfterCents: number;
  orderId: string;
  note: string;
  createdAt: Timestamp | null;
}

export interface ProductOverride {
  id?: string;
  productId: number;
  enabled: boolean;
  pricingMode: PricingMode;
  fixedPriceUsdtCents: number;
  markupPercent: number;
  customName: string;
  customCategory: string;
  updatedAt: Timestamp | null;
  updatedBy: string;
}

export interface AdminProductCost {
  id?: string;
  productId: number;
  lastCostCents: number;
  lastCostVnd: number;
  discontinued: boolean;
  updatedAt: Timestamp | null;
  updatedBy: string;
}

export interface OrderRecord {
  id?: string;
  ownerId: string;
  kind: 'product' | 'buff';
  referenceId: string;
  title: string;
  quantity: number;
  bonus: number;
  totalItems: number;
  totalPrice: number;
  currency: Currency;
  status: OrderStatus;
  items: string[];
  note: string;
  sellingPriceCents?: number;
  idempotencyKey?: string;
  supplierOrderId?: string;
  paymentSource?: 'wallet' | 'supplier_direct';
  refunded?: boolean;
  refundedCents?: number;
  productId?: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AdminOrderMetric {
  id?: string;
  orderId: string;
  ownerId: string;
  productId: number;
  productTitle: string;
  quantity: number;
  sellingPriceCents: number;
  supplierCostCents: number;
  profitCents: number;
  refundedCents: number;
  supplierOrderId: string;
  refundStatus: 'none' | 'owed' | 'refunded';
  status: OrderStatus;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface DepositRecord {
  id?: string;
  ownerId: string;
  paymentCode: string;
  amountUsdt: number;
  exactAmountUsdt: number;
  amountVndEquivalent: number;
  walletAddress: string;
  network: string;
  expiresInMinutes: number;
  status: 'pending' | 'confirmed' | 'expired' | 'failed';
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface SupportTicket {
  id?: string;
  ownerId: string;
  subject: string;
  category: 'order' | 'wallet' | 'product' | 'technical' | 'other';
  orderRef: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  adminReply: string;
  repliedBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ActivityLog {
  id?: string;
  actorId: string;
  action: string;
  summary: string;
  category: 'order' | 'deposit' | 'buff' | 'admin' | 'system' | 'wallet' | 'support';
  createdAt: Timestamp | null;
}

export interface ResellerLedgerSyncItem {
  orderId: string;
  ownerId: string;
  idempotencyKey: string;
  productId: number;
  productTitle: string;
  quantity: number;
  sellingPriceCents: number;
  supplierCostCents: number;
  profitCents: number;
  supplierOrderId: string;
  status: 'done' | 'failed' | 'needs_check';
  refundStatus: 'none' | 'owed';
  errorMessage?: string;
  createdAt: string;
}
