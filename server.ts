import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const BOOTSTRAP_ADMIN_EMAIL = 'sabinsachin8@gmail.com';
const DEFAULT_UPSTREAM_BASE = 'https://tunvnmmo.duckdns.org';
const DEFAULT_PRODSELLER_BASE = 'https://prodseller.com';

// Load Firebase projectId & databaseId for ID token verification and Firestore REST reads (zero IAM).
let firebaseProjectId = '';
let firebaseDatabaseId = '(default)';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (typeof parsed.projectId === 'string') {
      firebaseProjectId = parsed.projectId;
    }
    if (typeof parsed.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId.trim()) {
      firebaseDatabaseId = parsed.firestoreDatabaseId.trim();
    }
  }
} catch {
  firebaseProjectId = '';
}

function sanitizeSafeOrigin(rawInput: string, fallback: string): string {
  const raw = rawInput.trim().replace(/\/+$/, '');
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return fallback;
    const host = url.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return fallback;
    }
    return url.origin;
  } catch {
    return fallback;
  }
}

function getUpstreamBase(): string {
  return sanitizeSafeOrigin(process.env.SHOP_BOT_BASE_URL || DEFAULT_UPSTREAM_BASE, DEFAULT_UPSTREAM_BASE);
}

function getProdSellerBase(): string {
  return sanitizeSafeOrigin(process.env.PRODSELLER_BASE_URL || DEFAULT_PRODSELLER_BASE, DEFAULT_PRODSELLER_BASE);
}

function getApiKey(): string {
  return (process.env.SHOP_BOT_API_KEY || '').trim();
}

function getProdSellerApiKey(): string {
  return (process.env.PRODSELLER_API_KEY || '').trim();
}

function getAllowedAdminEmails(): Set<string> {
  const set = new Set<string>([BOOTSTRAP_ADMIN_EMAIL.toLowerCase()]);
  const extra = process.env.ADMIN_EMAILS || '';
  for (const part of extra.split(',')) {
    const clean = part.trim().toLowerCase();
    if (clean) set.add(clean);
  }
  return set;
}

// ---------- Firebase ID Token Verification (Public x509 Certs, Zero IAM) ----------
interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

interface AuthedRequest extends Request {
  user?: VerifiedUser;
}

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getGoogleCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(8000) }
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase public certificates.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const match = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = match ? Number(match[1]) * 1000 : 3600 * 1000;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + Math.max(ttlMs - 60_000, 60_000);
  return cachedCerts;
}

function base64UrlDecode(str: string): Buffer {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedUser> {
  if (!firebaseProjectId) {
    throw new Error('Firebase project configuration missing on server.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid token algorithm or key ID.');
  }
  const certs = await getGoogleCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Token signing key not recognized.');
  }
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const validSig = verifier.verify(cert, base64UrlDecode(sigB64));
  if (!validSig) {
    throw new Error('Invalid token signature.');
  }
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    exp?: number;
    iat?: number;
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== firebaseProjectId) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${firebaseProjectId}`) {
    throw new Error('Token issuer mismatch.');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Token expired.');
  }
  if (!payload.iat || payload.iat > nowSec + 300) {
    throw new Error('Token issued in the future.');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Invalid token subject.');
  }
  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === 'string' ? payload.name : undefined,
  };
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ success: false, error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 8192) {
    res.status(401).json({ success: false, error: 'Invalid authentication token.' });
    return;
  }
  try {
    req.user = await verifyFirebaseIdToken(token);
    next();
  } catch (err) {
    res.status(401).json({
      success: false,
      error: err instanceof Error ? err.message : 'Session expired. Please sign in again.',
    });
  }
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = req.user;
  if (!user || !user.emailVerified || !getAllowedAdminEmails().has(user.email.toLowerCase())) {
    res.status(403).json({
      success: false,
      error: 'Administrator privileges required for this action.',
    });
    return;
  }
  next();
}

// ---------- In-memory rate limiter for /api/shop/buff/order (30 req / 60s) ----------
const buffRateBuckets = new Map<string, number[]>();

function checkBuffRateLimit(uid: string): boolean {
  const now = Date.now();
  const windowMs = 60_000;
  const maxRequests = 30;
  const recent = (buffRateBuckets.get(uid) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxRequests) {
    buffRateBuckets.set(uid, recent);
    return false;
  }
  recent.push(now);
  buffRateBuckets.set(uid, recent);
  return true;
}

// Brief rate cache (15s), fixed USD->NPR rate (1 USD = 178 NPR), public store catalog caches, and productOverrides cache (15s)
const DEFAULT_USD_NPR_RATE = 178;
let rateCache: { data: { success?: boolean; usdt_vnd?: number; description?: string }; expiresAt: number } | null = null;
let storeProductsCache: { raw: unknown[]; rate: number; expiresAt: number } | null = null;
let prodSellerProductsCache: { raw: Record<string, unknown>[]; expiresAt: number } | null = null;

interface ServerProductOverride {
  productId: number;
  enabled: boolean;
  pricingMode: 'default' | 'fixed' | 'percent';
  fixedPriceUsdtCents: number;
  markupPercent: number;
  customName: string;
  customCategory: string;
}

let overridesCache: { map: Map<number, ServerProductOverride>; expiresAt: number } | null = null;

// Server-side idempotency registry & admin-only financial ledger queue
interface ResellerLedgerEntry {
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
  synced: boolean;
}

interface IdempotencyRecord {
  status: 'in_flight' | 'done' | 'failed' | 'needs_check';
  response?: Record<string, unknown>;
  httpStatus?: number;
  createdAt: number;
}

const idempotencyStore = new Map<string, IdempotencyRecord>();
const resellerLedger: ResellerLedgerEntry[] = [];

// Authoritative server-side retail markup config (defaults to original price: $0.00 markup)
const pricingConfig = {
  markupUsd: Number.isFinite(Number(process.env.DEFAULT_MARKUP_USD))
    ? Math.max(0, Number(process.env.DEFAULT_MARKUP_USD))
    : 0,
  markupPercent: Number.isFinite(Number(process.env.DEFAULT_MARKUP_PERCENT))
    ? Math.max(0, Number(process.env.DEFAULT_MARKUP_PERCENT))
    : 0,
};

function parseFsValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return undefined;
  const v = val as Record<string, unknown>;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: unknown[] })?.values || [];
    return arr.map(parseFsValue);
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, unknown> })?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = parseFsValue(fv);
    }
    return out;
  }
  return undefined;
}

function parseFsDoc(doc: { name?: string; fields?: Record<string, unknown> }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (doc.fields) {
    for (const [k, fv] of Object.entries(doc.fields)) {
      out[k] = parseFsValue(fv);
    }
  }
  return out;
}

function fsBaseUrl(): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firebaseDatabaseId)}/documents`;
}

async function fetchFsDocument(docPath: string, bearerToken?: string): Promise<Record<string, unknown> | null> {
  if (!firebaseProjectId) return null;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
  const resp = await fetch(`${fsBaseUrl()}/${docPath}`, {
    headers,
    signal: AbortSignal.timeout(8_000),
  });
  if (resp.status === 404) return null;
  if (!resp.ok) {
    throw new Error(`Firestore read failed (${resp.status}) for ${docPath}`);
  }
  const data = (await resp.json()) as { name?: string; fields?: Record<string, unknown> };
  return parseFsDoc(data);
}

let platformPricingExpiresAt = 0;

async function syncPlatformPricingFromFs(force = false): Promise<void> {
  if (!force && Date.now() < platformPricingExpiresAt) return;
  if (!firebaseProjectId) return;
  try {
    const doc = await fetchFsDocument('platformSettings/config');
    if (doc) {
      const mUsd = Number(doc.markupUsd);
      const mPct = Number(doc.markupPercent);
      if (Number.isFinite(mUsd) && mUsd >= 0 && mUsd <= 10_000) {
        pricingConfig.markupUsd = Number(mUsd.toFixed(2));
      }
      if (Number.isFinite(mPct) && mPct >= 0 && mPct <= 500) {
        pricingConfig.markupPercent = Number(mPct.toFixed(2));
      }
      platformPricingExpiresAt = Date.now() + 15_000;
    }
  } catch {
    // Keep last known in-memory pricing config
  }
}

async function getProductOverrides(force = false): Promise<Map<number, ServerProductOverride>> {
  if (!force && overridesCache && Date.now() < overridesCache.expiresAt) {
    return overridesCache.map;
  }
  const map = new Map<number, ServerProductOverride>();
  if (!firebaseProjectId) return map;
  try {
    // Use structuredQuery (:runQuery) instead of listDocuments GET, which returns 403 on Firestore Enterprise
    const resp = await fetch(`${fsBaseUrl()}:runQuery`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'productOverrides' }],
          limit: 500,
        },
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (resp.ok) {
      const rows = (await resp.json()) as Array<{
        document?: { name?: string; fields?: Record<string, unknown> };
      }>;
      for (const row of rows || []) {
        if (!row.document) continue;
        const parsed = parseFsDoc(row.document);
        const productId = Number(parsed.productId);
        if (!Number.isInteger(productId) || productId <= 0) continue;
        const mode = String(parsed.pricingMode || 'default');
        map.set(productId, {
          productId,
          enabled: parsed.enabled !== false,
          pricingMode: mode === 'fixed' || mode === 'percent' ? mode : 'default',
          fixedPriceUsdtCents: Math.max(0, Math.round(Number(parsed.fixedPriceUsdtCents) || 0)),
          markupPercent: Math.max(0, Number(parsed.markupPercent) || 0),
          customName: typeof parsed.customName === 'string' ? parsed.customName.trim() : '',
          customCategory: typeof parsed.customCategory === 'string' ? parsed.customCategory.trim() : '',
        });
      }
      overridesCache = { map, expiresAt: Date.now() + 15_000 };
    } else {
      console.error(`getProductOverrides failed: HTTP ${resp.status}`);
    }
  } catch (err) {
    console.error('getProductOverrides error:', err instanceof Error ? err.message : err);
    return overridesCache?.map ?? map;
  }
  return map;
}

async function getLiveRateNumber(): Promise<number> {
  if (rateCache && Date.now() < rateCache.expiresAt && Number(rateCache.data.usdt_vnd) > 0) {
    return Number(rateCache.data.usdt_vnd);
  }
  try {
    const result = await callUpstream('/api/rate', { requireKey: false, timeoutMs: 8_000 });
    if (result.status >= 200 && result.status < 300) {
      const d = result.data as { success?: boolean; usdt_vnd?: number; description?: string };
      rateCache = { data: d, expiresAt: Date.now() + 15_000 };
      if (Number(d.usdt_vnd) > 0) return Number(d.usdt_vnd);
    }
  } catch {
    // fallback to last known or default
  }
  return Number(rateCache?.data?.usdt_vnd) || 25973;
}

async function getLiveNprRate(): Promise<{ usd_npr: number; updated_at: string }> {
  return {
    usd_npr: DEFAULT_USD_NPR_RATE,
    updated_at: new Date().toISOString(),
  };
}

function extractRawProductList(payload: unknown): Record<string, unknown>[] {
  let list: unknown[] = [];
  if (Array.isArray(payload)) {
    list = payload;
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.products)) list = obj.products;
    else if (Array.isArray(obj.data)) list = obj.data;
    else if (Array.isArray(obj.items)) list = obj.items;
    else if (
      obj.data &&
      typeof obj.data === 'object' &&
      Array.isArray((obj.data as Record<string, unknown>).products)
    ) {
      list = (obj.data as Record<string, unknown>).products as unknown[];
    }
  }
  return list.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
}

function applyRetailPricing(
  item: Record<string, unknown>,
  liveRate: number,
  includeWholesale: boolean,
  override?: ServerProductOverride
): Record<string, unknown> {
  const idNum = Number(item.id ?? item.product_id ?? 0);
  const rawVnd = item.price_vnd ?? item.vnd_price ?? item.price;
  const rawUsdt = item.price_usdt ?? item.usdt_price;
  const stockRaw = item.stock ?? item.available ?? item.in_stock ?? item.quantity ?? item.count;

  const costVnd = rawVnd != null && Number.isFinite(Number(rawVnd)) ? Number(rawVnd) : null;
  const costUsdt =
    rawUsdt != null && rawUsdt !== '' && Number.isFinite(Number(rawUsdt))
      ? Number(rawUsdt)
      : costVnd != null && liveRate > 0
        ? costVnd / liveRate
        : null;

  const enabled = override ? override.enabled : true;
  const pricingMode = override?.pricingMode || 'default';

  let retailUsdt: number | null = null;
  let retailVnd: number | null = null;

  if (pricingMode === 'fixed' && override && override.fixedPriceUsdtCents > 0) {
    retailUsdt = Number((override.fixedPriceUsdtCents / 100).toFixed(2));
    retailVnd = Math.round(retailUsdt * liveRate);
  } else if (pricingMode === 'percent' && override) {
    const mult = 1 + override.markupPercent / 100;
    retailUsdt = costUsdt != null ? Number((costUsdt * mult).toFixed(2)) : null;
    retailVnd =
      costVnd != null
        ? Math.round(costVnd * mult)
        : retailUsdt != null
          ? Math.round(retailUsdt * liveRate)
          : null;
  } else {
    const mult = 1 + pricingConfig.markupPercent / 100;
    const markupVnd = Math.round(pricingConfig.markupUsd * liveRate);
    const hasMarkup = pricingConfig.markupPercent > 0 || pricingConfig.markupUsd > 0;
    retailUsdt =
      costUsdt != null
        ? hasMarkup
          ? Number((costUsdt * mult + pricingConfig.markupUsd).toFixed(2))
          : Number(costUsdt.toFixed(4))
        : null;
    retailVnd =
      costVnd != null
        ? hasMarkup
          ? Math.round(costVnd * mult + markupVnd)
          : Math.round(costVnd)
        : retailUsdt != null
          ? Math.round(retailUsdt * liveRate)
          : null;
  }

  // Integer-cent selling price (ceil to ensure fractional cents never undercharge)
  const sellingPriceCents =
    retailUsdt != null && retailUsdt > 0 ? Math.max(1, Math.round(retailUsdt * 100)) : 0;

  const baseName = String(item.name ?? item.title ?? item.product_name ?? `Product #${idNum || ''}`).trim();
  const baseCategory = item.category != null ? String(item.category) : undefined;

  const base: Record<string, unknown> = {
    id: Number.isFinite(idNum) && idNum > 0 ? idNum : 0,
    name: override?.customName || baseName,
    description: item.description != null ? String(item.description) : undefined,
    category: override?.customCategory || baseCategory,
    price_vnd: retailVnd ?? undefined,
    price_usdt: retailUsdt,
    selling_price_cents: sellingPriceCents,
    stock: stockRaw != null && Number.isFinite(Number(stockRaw)) ? Number(stockRaw) : undefined,
    bonus: item.bonus != null && Number.isFinite(Number(item.bonus)) ? Number(item.bonus) : undefined,
    image: typeof item.image === 'string' ? item.image : undefined,
    enabled,
  };

  if (includeWholesale) {
    base.supplier = 'shopbot';
    base.supplier_label = 'Shop Bot';
    base.external_id = String(base.id);
    base.original_name = baseName;
    base.original_category = baseCategory;
    base.cost_vnd = costVnd ?? undefined;
    base.cost_usdt = costUsdt != null ? Number(costUsdt.toFixed(4)) : null;
    base.cost_cents = costUsdt != null ? Math.round(costUsdt * 100) : 0;
    base.profit_usdt =
      retailUsdt != null && costUsdt != null ? Number((retailUsdt - costUsdt).toFixed(2)) : undefined;
    base.profit_cents =
      retailUsdt != null && costUsdt != null ? sellingPriceCents - Math.round(costUsdt * 100) : undefined;
    base.profit_vnd =
      retailVnd != null && costVnd != null ? Math.round(retailVnd - costVnd) : undefined;
    base.pricing_mode = pricingMode;
    base.markup_applied_usd = pricingConfig.markupUsd;
    base.override_markup_percent = override?.markupPercent ?? 0;
    base.override_fixed_cents = override?.fixedPriceUsdtCents ?? 0;
  }

  return base;
}

// ---------- ProdSeller API v1 Helpers ----------
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PRODSELLER_ID_MIN = 10_000_000;
const PRODSELLER_ID_SPAN = 89_000_000;

function prodSellerNumericId(externalId: string): number {
  const hash = crypto.createHash('sha256').update(`prodseller:${externalId}`).digest();
  return PRODSELLER_ID_MIN + (hash.readUInt32BE(0) % PRODSELLER_ID_SPAN);
}

function isProdSellerNumericId(productId: number): boolean {
  return Number.isInteger(productId) && productId >= PRODSELLER_ID_MIN && productId < PRODSELLER_ID_MIN + PRODSELLER_ID_SPAN;
}

function extractDeliveredKeys(data: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (Array.isArray(data.deliveredKeys)) {
    for (const k of data.deliveredKeys) {
      if (k != null && String(k).trim()) out.push(String(k));
    }
  }
  if (out.length === 0 && typeof data.deliveredKey === 'string' && data.deliveredKey.trim()) {
    out.push(data.deliveredKey);
  }
  return out.slice(0, 100);
}

function extractActivationInstructions(data: Record<string, unknown>): string[] {
  if (Array.isArray(data.activationInstructions)) {
    return data.activationInstructions.map((s) => String(s).trim()).filter(Boolean).slice(0, 20);
  }
  if (typeof data.activationInstructions === 'string' && data.activationInstructions.trim()) {
    return [data.activationInstructions.trim()];
  }
  return [];
}

async function callProdSeller(
  endpointPath: string,
  options: {
    method?: 'GET' | 'POST';
    body?: unknown;
    idempotencyKey?: string;
    timeoutMs?: number;
  } = {}
): Promise<{ status: number; data: unknown }> {
  const apiKey = getProdSellerApiKey();
  if (!apiKey) {
    return {
      status: 503,
      data: {
        success: false,
        keyConfigured: false,
        error: 'PRODSELLER_API_KEY is not configured yet. Add it in Settings → Secrets to connect ProdSeller.',
      },
    };
  }
  const url = `${getProdSellerBase()}${endpointPath}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-API-Key': apiKey,
  };
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey.slice(0, 100);
  }
  const fetchInit: RequestInit = {
    method: options.method || 'GET',
    headers,
    signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
  };
  if (options.method === 'POST' && options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchInit.body = JSON.stringify(options.body);
  }
  const resp = await fetch(url, fetchInit);
  const text = await resp.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { success: resp.ok, raw: text.slice(0, 1000) };
  }
  return { status: resp.status, data: parsed };
}

async function fetchProdSellerRawProducts(force = false): Promise<Record<string, unknown>[]> {
  if (!getProdSellerApiKey()) return [];
  if (!force && prodSellerProductsCache && Date.now() < prodSellerProductsCache.expiresAt) {
    return prodSellerProductsCache.raw;
  }
  try {
    const res = await callProdSeller('/v1/products', { timeoutMs: 12_000 });
    if (res.status >= 200 && res.status < 300) {
      const list = extractRawProductList(res.data);
      prodSellerProductsCache = { raw: list, expiresAt: Date.now() + 30_000 };
      return list;
    }
  } catch {
    // return stale cache if available
  }
  return prodSellerProductsCache?.raw ?? [];
}

function applyProdSellerRetailPricing(
  item: Record<string, unknown>,
  liveRate: number,
  includeWholesale: boolean,
  override?: ServerProductOverride
): Record<string, unknown> {
  const externalId = String(item.id ?? item._id ?? '').trim();
  const numericId = externalId ? prodSellerNumericId(externalId) : 0;
  const costUsdt =
    item.price != null && Number.isFinite(Number(item.price)) ? Number(item.price) : null;
  const costVnd = costUsdt != null && liveRate > 0 ? Math.round(costUsdt * liveRate) : null;
  const publicPriceUsdt =
    item.publicPrice != null && Number.isFinite(Number(item.publicPrice))
      ? Number(item.publicPrice)
      : undefined;

  const enabled = override ? override.enabled : true;
  const pricingMode = override?.pricingMode || 'default';

  let retailUsdt: number | null = null;
  let retailVnd: number | null = null;

  if (pricingMode === 'fixed' && override && override.fixedPriceUsdtCents > 0) {
    retailUsdt = Number((override.fixedPriceUsdtCents / 100).toFixed(2));
    retailVnd = Math.round(retailUsdt * liveRate);
  } else if (pricingMode === 'percent' && override) {
    const mult = 1 + override.markupPercent / 100;
    retailUsdt = costUsdt != null ? Number((costUsdt * mult).toFixed(2)) : null;
    retailVnd = retailUsdt != null ? Math.round(retailUsdt * liveRate) : null;
  } else {
    const mult = 1 + pricingConfig.markupPercent / 100;
    const hasMarkup = pricingConfig.markupPercent > 0 || pricingConfig.markupUsd > 0;
    retailUsdt =
      costUsdt != null
        ? hasMarkup
          ? Number((costUsdt * mult + pricingConfig.markupUsd).toFixed(2))
          : Number(costUsdt.toFixed(4))
        : null;
    retailVnd = retailUsdt != null ? Math.round(retailUsdt * liveRate) : null;
  }

  const sellingPriceCents =
    retailUsdt != null && retailUsdt > 0 ? Math.max(1, Math.round(retailUsdt * 100)) : 0;

  const baseName = String(item.name ?? `Item ${externalId.slice(0, 6)}`).trim();
  const deliveryObj = (item.delivery && typeof item.delivery === 'object' ? item.delivery : {}) as Record<string, unknown>;
  const deliveryType = typeof deliveryObj.type === 'string' ? deliveryObj.type : 'instant';
  const baseCategory =
    typeof item.category === 'string' && item.category.trim()
      ? item.category.trim()
      : 'Subscriptions';

  const stockRaw = item.stock;
  const stockNum =
    stockRaw != null && Number.isFinite(Number(stockRaw))
      ? Number(stockRaw)
      : item.inStock === false
        ? 0
        : undefined;

  const imageUrl =
    typeof item.imageUrl === 'string' && /^https?:\/\//i.test(item.imageUrl)
      ? item.imageUrl
      : undefined;

  const base: Record<string, unknown> = {
    id: numericId,
    name: override?.customName || baseName,
    description: item.description != null ? String(item.description) : undefined,
    category: override?.customCategory || baseCategory,
    price_vnd: retailVnd ?? undefined,
    price_usdt: retailUsdt,
    selling_price_cents: sellingPriceCents,
    stock: stockNum,
    image: imageUrl,
    requires_email_activation: item.requiresEmailActivation === true,
    delivery_type: deliveryType,
    enabled,
  };

  if (includeWholesale) {
    base.supplier = 'prodseller';
    base.supplier_label = 'ProdSeller';
    base.external_id = externalId;
    base.public_price_usdt = publicPriceUsdt;
    base.sold_count = item.sold != null && Number.isFinite(Number(item.sold)) ? Number(item.sold) : undefined;
    base.original_name = baseName;
    base.original_category = baseCategory;
    base.cost_vnd = costVnd ?? undefined;
    base.cost_usdt = costUsdt != null ? Number(costUsdt.toFixed(4)) : null;
    base.cost_cents = costUsdt != null ? Math.round(costUsdt * 100) : 0;
    base.profit_usdt =
      retailUsdt != null && costUsdt != null ? Number((retailUsdt - costUsdt).toFixed(2)) : undefined;
    base.profit_cents =
      retailUsdt != null && costUsdt != null ? sellingPriceCents - Math.round(costUsdt * 100) : undefined;
    base.profit_vnd =
      retailVnd != null && costVnd != null ? Math.round(retailVnd - costVnd) : undefined;
    base.pricing_mode = pricingMode;
    base.markup_applied_usd = pricingConfig.markupUsd;
    base.override_markup_percent = override?.markupPercent ?? 0;
    base.override_fixed_cents = override?.fixedPriceUsdtCents ?? 0;
  }

  return base;
}

function isVerifiedAdminUser(user?: VerifiedUser): boolean {
  return Boolean(user && user.emailVerified && getAllowedAdminEmails().has(user.email.toLowerCase()));
}

// Upstream helper
async function callUpstream(
  endpointPath: string,
  options: {
    method?: 'GET' | 'POST';
    body?: unknown;
    requireKey?: boolean;
    timeoutMs?: number;
  } = {}
): Promise<{ status: number; data: unknown }> {
  const apiKey = getApiKey();
  if (options.requireKey && !apiKey) {
    return {
      status: 503,
      data: {
        success: false,
        keyConfigured: false,
        error:
          'SHOP_BOT_API_KEY is not configured on the server yet. Add it in Settings → Secrets to enable live Shop Bot transactions.',
      },
    };
  }
  const baseUrl = getUpstreamBase();
  const url = `${baseUrl}${endpointPath}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.requireKey && apiKey) {
    headers['X-API-Key'] = apiKey;
  }
  const fetchInit: RequestInit = {
    method: options.method || 'GET',
    headers,
    signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
  };
  if (options.method === 'POST' && options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchInit.body = JSON.stringify(options.body);
  }
  const resp = await fetch(url, fetchInit);
  const text = await resp.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { success: resp.ok, raw: text.slice(0, 1000) };
  }
  return { status: resp.status, data: parsed };
}

function validateOrdersText(text: unknown): { ok: true; clean: string; lineCount: number } | { ok: false; error: string } {
  if (typeof text !== 'string') {
    return { ok: false, error: 'orders_text must be a string.' };
  }
  const clean = text.trim();
  if (!clean) {
    return { ok: false, error: 'Enter at least one INVITE_CODE QUANTITY line.' };
  }
  if (clean.length > 10_000) {
    return { ok: false, error: 'orders_text exceeds the allowed length.' };
  }
  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) {
    return { ok: false, error: 'Enter at least one INVITE_CODE QUANTITY line.' };
  }
  if (lines.length > 50) {
    return { ok: false, error: 'Maximum 50 lines per batch.' };
  }
  for (let i = 0; i < lines.length; i++) {
    const parts = lines[i].split(/\s+/);
    if (parts.length !== 2) {
      return {
        ok: false,
        error: `Line ${i + 1} must be formatted as "INVITE_CODE QUANTITY" (e.g. ABBADJ 20).`,
      };
    }
    const [code, qtyStr] = parts;
    if (!/^[A-Za-z0-9_\-]{2,32}$/.test(code)) {
      return {
        ok: false,
        error: `Line ${i + 1} contains an invalid invite code.`,
      };
    }
    const qty = Number(qtyStr);
    if (!Number.isInteger(qty) || qty < 1 || qty > 30) {
      return {
        ok: false,
        error: `Line ${i + 1} quantity must be an integer between 1 and 30 (billions of tokens).`,
      };
    }
  }
  return { ok: true, clean: lines.join('\n'), lineCount: lines.length };
}

const CODE_REGEX = /^[A-Za-z0-9_\-]{3,80}$/;

async function createApp(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  // Enforce the upstream 64KB body cap
  app.use(express.json({ limit: '64kb' }));

  // ---------- Public API Endpoints ----------
  app.get('/api/health', (_req, res) => {
    const shopbotConfigured = Boolean(getApiKey());
    const prodsellerConfigured = Boolean(getProdSellerApiKey());
    res.json({
      ok: true,
      keyConfigured: shopbotConfigured || prodsellerConfigured,
      suppliers: {
        shopbot: shopbotConfigured,
        prodseller: prodsellerConfigured,
      },
      upstreamBase: getUpstreamBase(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/shop/info', async (_req, res) => {
    try {
      const result = await callUpstream('/api', { requireKey: false, timeoutMs: 10_000 });
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'Unable to reach Shop Bot API right now.' });
    }
  });

  app.get('/api/shop/rate', async (_req, res) => {
    try {
      if (rateCache && Date.now() < rateCache.expiresAt) {
        res.json(rateCache.data);
        return;
      }
      const result = await callUpstream('/api/rate', { requireKey: false, timeoutMs: 10_000 });
      if (result.status >= 200 && result.status < 300) {
        rateCache = {
          data: result.data as { success?: boolean; usdt_vnd?: number; description?: string },
          expiresAt: Date.now() + 15_000,
        };
      }
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'Failed to fetch live USDT/VND exchange rate.' });
    }
  });

  app.get('/api/shop/npr-rate', async (_req, res) => {
    const { usd_npr, updated_at } = await getLiveNprRate();
    res.json({
      success: true,
      usd_npr,
      description: `1 USD = Rs. ${usd_npr.toFixed(2)}`,
      updated_at,
    });
  });

  // Public storefront catalog (merges Shop Bot + ProdSeller, applies retail markup & overrides, strips wholesale costs & supplier identity)
  app.get('/api/store/products', async (_req, res) => {
    try {
      const hasShopbot = Boolean(getApiKey());
      const hasProdSeller = Boolean(getProdSellerApiKey());
      if (!hasShopbot && !hasProdSeller) {
        res.status(503).json({
          success: false,
          keyConfigured: false,
          products: [],
          error: 'Store inventory is awaiting supplier API configuration in Settings → Secrets.',
        });
        return;
      }
      const [liveRate, nprInfo, overrides, psRaw] = await Promise.all([
        getLiveRateNumber(),
        getLiveNprRate(),
        getProductOverrides(),
        hasProdSeller ? fetchProdSellerRawProducts() : Promise.resolve([]),
        syncPlatformPricingFromFs(),
      ]);
      let sbRaw: Record<string, unknown>[] = [];
      if (hasShopbot) {
        if (storeProductsCache && Date.now() < storeProductsCache.expiresAt) {
          sbRaw = storeProductsCache.raw as Record<string, unknown>[];
        } else {
          try {
            const result = await callUpstream('/api/products', { requireKey: true });
            if (result.status >= 200 && result.status < 300) {
              sbRaw = extractRawProductList(result.data);
              storeProductsCache = { raw: sbRaw, rate: liveRate, expiresAt: Date.now() + 20_000 };
            }
          } catch {
            sbRaw = (storeProductsCache?.raw as Record<string, unknown>[]) || [];
          }
        }
      }
      const sbProducts = sbRaw.map((item) => {
        const idNum = Number(item.id ?? item.product_id ?? 0);
        const priced = applyRetailPricing(item, liveRate, false, overrides.get(idNum));
        if (priced.price_usdt != null && Number.isFinite(Number(priced.price_usdt))) {
          priced.price_npr = Number((Number(priced.price_usdt) * nprInfo.usd_npr).toFixed(2));
        }
        return priced;
      });
      const psProducts = psRaw.map((item) => {
        const extId = String(item.id ?? item._id ?? '').trim();
        const numId = extId ? prodSellerNumericId(extId) : 0;
        const priced = applyProdSellerRetailPricing(item, liveRate, false, overrides.get(numId));
        if (priced.price_usdt != null && Number.isFinite(Number(priced.price_usdt))) {
          priced.price_npr = Number((Number(priced.price_usdt) * nprInfo.usd_npr).toFixed(2));
        }
        return priced;
      });
      const retailProducts = [...sbProducts, ...psProducts].filter((p) => p.enabled !== false && Number(p.id) > 0);
      res.json({
        success: true,
        rate: liveRate,
        npr_rate: nprInfo.usd_npr,
        products: retailProducts,
      });
    } catch {
      res.status(502).json({ success: false, error: 'Failed to load storefront products.' });
    }
  });

  // ---------- Authenticated Catalog & Client Purchase Routes ----------
  app.get('/api/shop/products', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const includeWholesale = isVerifiedAdminUser(req.user);
      const hasShopbot = Boolean(getApiKey());
      const hasProdSeller = Boolean(getProdSellerApiKey());
      const [liveRate, nprInfo, overrides, sbRes, psRaw] = await Promise.all([
        getLiveRateNumber(),
        getLiveNprRate(),
        getProductOverrides(includeWholesale),
        hasShopbot ? callUpstream('/api/products', { requireKey: true }).catch(() => null) : Promise.resolve(null),
        hasProdSeller ? fetchProdSellerRawProducts(includeWholesale) : Promise.resolve([]),
        syncPlatformPricingFromFs(includeWholesale),
      ]);
      const sbRaw =
        sbRes && sbRes.status >= 200 && sbRes.status < 300
          ? extractRawProductList(sbRes.data)
          : ((storeProductsCache?.raw as Record<string, unknown>[]) || []);
      if (sbRes && sbRes.status >= 200 && sbRes.status < 300) {
        storeProductsCache = { raw: sbRaw, rate: liveRate, expiresAt: Date.now() + 20_000 };
      }
      const sbPriced = sbRaw.map((item) => {
        const idNum = Number(item.id ?? item.product_id ?? 0);
        const p = applyRetailPricing(item, liveRate, includeWholesale, overrides.get(idNum));
        if (p.price_usdt != null && Number.isFinite(Number(p.price_usdt))) {
          p.price_npr = Number((Number(p.price_usdt) * nprInfo.usd_npr).toFixed(2));
        }
        return p;
      });
      const psPriced = psRaw.map((item) => {
        const extId = String(item.id ?? item._id ?? '').trim();
        const numId = extId ? prodSellerNumericId(extId) : 0;
        const p = applyProdSellerRetailPricing(item, liveRate, includeWholesale, overrides.get(numId));
        if (p.price_usdt != null && Number.isFinite(Number(p.price_usdt))) {
          p.price_npr = Number((Number(p.price_usdt) * nprInfo.usd_npr).toFixed(2));
        }
        return p;
      });
      const priced = [...sbPriced, ...psPriced].filter(
        (p) => Number(p.id) > 0 && (includeWholesale || p.enabled !== false)
      );
      res.json({
        success: true,
        rate: liveRate,
        npr_rate: nprInfo.usd_npr,
        markupUsd: includeWholesale ? pricingConfig.markupUsd : undefined,
        markupPercent: includeWholesale ? pricingConfig.markupPercent : undefined,
        products: priced,
      });
    } catch {
      res.status(502).json({ success: false, error: 'Failed to load products from upstream API.' });
    }
  });

  // Step 1: Client pre-flight check (routes automatically to Shop Bot or ProdSeller, validates stock, email activation & supplier capacity BEFORE touching client wallet)
  app.post('/api/client/purchase/preflight', requireAuth, async (req: AuthedRequest, res) => {
    const productId = Number(req.body?.product_id);
    const quantity = Number(req.body?.quantity);
    if (!Number.isInteger(productId) || productId <= 0) {
      res.status(400).json({ success: false, error: 'Valid product_id is required.' });
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      res.status(400).json({ success: false, error: 'Quantity must be an integer between 1 and 50.' });
      return;
    }
    const bearer = (req.headers.authorization || '').slice(7).trim();
    try {
      const userDoc = await fetchFsDocument(`users/${encodeURIComponent(req.user!.uid)}`, bearer);
      if (userDoc?.suspended === true) {
        res.status(403).json({ success: false, error: 'Your account is currently suspended from purchasing.' });
        return;
      }

      if (isProdSellerNumericId(productId)) {
        const [liveRate, overrides, psRaw, balRes] = await Promise.all([
          getLiveRateNumber(),
          getProductOverrides(true),
          fetchProdSellerRawProducts(true),
          callProdSeller('/v1/balance'),
          syncPlatformPricingFromFs(true),
        ]);
        const rawItem = psRaw.find(
          (x) => prodSellerNumericId(String(x.id ?? x._id ?? '').trim()) === productId
        );
        if (!rawItem) {
          res.status(404).json({ success: false, error: 'Product is no longer available.' });
          return;
        }
        const priced = applyProdSellerRetailPricing(rawItem, liveRate, true, overrides.get(productId));
        if (priced.enabled === false) {
          res.status(400).json({ success: false, error: 'This product is currently disabled.' });
          return;
        }
        if (rawItem.inStock === false) {
          res.status(400).json({ success: false, error: 'This product is currently out of stock.' });
          return;
        }
        const stock = priced.stock != null ? Number(priced.stock) : null;
        if (stock !== null && stock < quantity) {
          res.status(400).json({ success: false, error: `Only ${stock} unit(s) remaining in stock.` });
          return;
        }
        const unitSellingCents = Number(priced.selling_price_cents || 0);
        if (unitSellingCents <= 0) {
          res.status(400).json({ success: false, error: 'Product pricing is not configured.' });
          return;
        }
        const totalSellingCents = unitSellingCents * quantity;
        const totalCostUsdt = Number(priced.cost_usdt || 0) * quantity;

        if (balRes.status >= 200 && balRes.status < 300 && balRes.data && typeof balRes.data === 'object') {
          const supplierBalUsdt = Number((balRes.data as Record<string, unknown>).balance ?? 0);
          if (totalCostUsdt > 0 && Number.isFinite(supplierBalUsdt) && supplierBalUsdt + 0.001 < totalCostUsdt) {
            res.status(409).json({
              success: false,
              error: 'Store fulfillment capacity is temporarily low. Please contact support or try again shortly.',
            });
            return;
          }
        }

        res.json({
          success: true,
          productId,
          name: String(priced.name),
          quantity,
          bonus: 0,
          stock,
          requiresEmailActivation: priced.requires_email_activation === true,
          unitSellingCents,
          totalSellingCents,
          unitPriceUsdt: Number((unitSellingCents / 100).toFixed(2)),
          totalPriceUsdt: Number((totalSellingCents / 100).toFixed(2)),
          totalPriceVnd: Math.round((totalSellingCents / 100) * liveRate),
        });
        return;
      }

      const [liveRate, overrides, prodRes, balRes] = await Promise.all([
        getLiveRateNumber(),
        getProductOverrides(true),
        callUpstream('/api/products', { requireKey: true }),
        callUpstream('/api/balance', { requireKey: true }),
        syncPlatformPricingFromFs(true),
      ]);
      if (prodRes.status < 200 || prodRes.status >= 300) {
        res.status(502).json({ success: false, error: 'Supplier inventory is temporarily unavailable.' });
        return;
      }
      const rawList = extractRawProductList(prodRes.data);
      const rawItem = rawList.find((x) => Number(x.id ?? x.product_id ?? 0) === productId);
      if (!rawItem) {
        res.status(404).json({ success: false, error: 'Product is no longer available from the supplier.' });
        return;
      }
      const override = overrides.get(productId);
      const priced = applyRetailPricing(rawItem, liveRate, true, override);
      if (priced.enabled === false) {
        res.status(400).json({ success: false, error: 'This product is currently disabled.' });
        return;
      }
      const stock = priced.stock != null ? Number(priced.stock) : null;
      if (stock !== null && stock < quantity) {
        res.status(400).json({ success: false, error: `Only ${stock} unit(s) remaining in stock.` });
        return;
      }
      const unitSellingCents = Number(priced.selling_price_cents || 0);
      if (unitSellingCents <= 0) {
        res.status(400).json({ success: false, error: 'Product pricing is not configured.' });
        return;
      }
      const totalSellingCents = unitSellingCents * quantity;
      const unitCostUsdt = Number(priced.cost_usdt || 0);
      const totalCostUsdt = unitCostUsdt * quantity;

      // Verify admin supplier wallet can fulfill without exposing exact supplier balance to client
      if (balRes.status >= 200 && balRes.status < 300 && balRes.data && typeof balRes.data === 'object') {
        const b = balRes.data as Record<string, unknown>;
        const supplierBalUsdt = Number(b.balance_usdt ?? (b.data as Record<string, unknown>)?.balance_usdt ?? 0);
        if (totalCostUsdt > 0 && Number.isFinite(supplierBalUsdt) && supplierBalUsdt + 0.001 < totalCostUsdt) {
          res.status(409).json({
            success: false,
            error: 'Store fulfillment capacity is temporarily low. Please contact support or try again shortly.',
          });
          return;
        }
      }

      res.json({
        success: true,
        productId,
        name: String(priced.name),
        quantity,
        bonus: Number(priced.bonus || 0),
        stock,
        requiresEmailActivation: false,
        unitSellingCents,
        totalSellingCents,
        unitPriceUsdt: Number((unitSellingCents / 100).toFixed(2)),
        totalPriceUsdt: Number((totalSellingCents / 100).toFixed(2)),
        totalPriceVnd: Math.round((totalSellingCents / 100) * liveRate),
      });
    } catch {
      res.status(502).json({ success: false, error: 'Failed to validate product availability.' });
    }
  });

  // Step 2: Automated idempotent fulfillment after atomic client wallet deduction (supports Shop Bot + ProdSeller)
  app.post('/api/client/purchase', requireAuth, async (req: AuthedRequest, res) => {
    const orderId = String(req.body?.orderId || '').trim();
    const productId = Number(req.body?.product_id);
    const quantity = Number(req.body?.quantity);
    const idempotencyKey = String(req.body?.idempotencyKey || '').trim();
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const rawEmails = Array.isArray(req.body?.emails)
      ? req.body.emails.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];

    if (!CODE_REGEX.test(orderId) || !CODE_REGEX.test(idempotencyKey)) {
      res.status(400).json({ success: false, error: 'Valid orderId and idempotencyKey are required.' });
      return;
    }
    if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      res.status(400).json({ success: false, error: 'Valid product_id and quantity (1–50) are required.' });
      return;
    }

    // Strict idempotency guard: prevent double-click / duplicate supplier orders
    const existing = idempotencyStore.get(idempotencyKey);
    if (existing) {
      if (existing.status === 'in_flight') {
        res.status(409).json({
          success: false,
          status: 'processing',
          error: 'Order is already being fulfilled. Please wait a moment.',
        });
        return;
      }
      res.status(existing.httpStatus ?? 200).json(existing.response);
      return;
    }

    const bearer = (req.headers.authorization || '').slice(7).trim();
    try {
      const [orderDoc, userDoc] = await Promise.all([
        fetchFsDocument(`orders/${encodeURIComponent(orderId)}`, bearer),
        fetchFsDocument(`users/${encodeURIComponent(req.user!.uid)}`, bearer),
      ]);
      if (userDoc?.suspended === true) {
        res.status(403).json({ success: false, error: 'Account is suspended from purchasing.' });
        return;
      }
      if (!orderDoc || orderDoc.ownerId !== req.user!.uid) {
        res.status(403).json({ success: false, error: 'Matching order record not found for your account.' });
        return;
      }
      if (orderDoc.status !== 'pending') {
        res.status(409).json({ success: false, error: `Order is already in status: ${String(orderDoc.status)}.` });
        return;
      }
      if (orderDoc.idempotencyKey !== idempotencyKey) {
        res.status(400).json({ success: false, error: 'Idempotency key does not match order record.' });
        return;
      }
      if (Number(orderDoc.quantity) !== quantity || Number(orderDoc.productId) !== productId) {
        res.status(400).json({ success: false, error: 'Order parameters do not match recorded wallet deduction.' });
        return;
      }

      // ---------- ProdSeller Fulfillment Branch ----------
      if (isProdSellerNumericId(productId)) {
        const [liveRate, overrides, psRaw] = await Promise.all([
          getLiveRateNumber(),
          getProductOverrides(true),
          fetchProdSellerRawProducts(true),
          syncPlatformPricingFromFs(true),
        ]);
        const rawItem = psRaw.find(
          (x) => prodSellerNumericId(String(x.id ?? x._id ?? '').trim()) === productId
        );
        if (!rawItem) {
          res.status(404).json({ success: false, status: 'failed', refundQueued: true, error: 'Product discontinued.' });
          return;
        }
        const externalId = String(rawItem.id ?? rawItem._id ?? '').trim();
        const priced = applyProdSellerRetailPricing(rawItem, liveRate, true, overrides.get(productId));
        const expectedTotalCents = Number(priced.selling_price_cents || 0) * quantity;
        const paidCents = Math.round(Number(orderDoc.sellingPriceCents || 0));
        if (paidCents <= 0 || paidCents + 1 < expectedTotalCents) {
          res.status(403).json({
            success: false,
            error: 'Recorded wallet deduction is below the current retail price. No order was placed.',
          });
          return;
        }

        const psBody: Record<string, unknown> = { productId: externalId, quantity };
        if (rawItem.requiresEmailActivation === true) {
          if (quantity === 1) {
            if (!EMAIL_REGEX.test(rawEmail)) {
              res.status(400).json({
                success: false,
                status: 'failed',
                refundQueued: true,
                error: 'A valid activation email address is required for this product.',
              });
              return;
            }
            psBody.email = rawEmail;
          } else {
            if (rawEmails.length !== quantity || rawEmails.some((e: string) => !EMAIL_REGEX.test(e))) {
              res.status(400).json({
                success: false,
                status: 'failed',
                refundQueued: true,
                error: `Please provide ${quantity} valid activation email addresses (one per unit).`,
              });
              return;
            }
            psBody.emails = rawEmails;
          }
        }

        const estimatedCostCents = Math.round(Number(priced.cost_usdt || 0) * quantity * 100);
        idempotencyStore.set(idempotencyKey, { status: 'in_flight', createdAt: Date.now() });

        let psRes: { status: number; data: unknown };
        try {
          psRes = await callProdSeller('/v1/orders', {
            method: 'POST',
            body: psBody,
            idempotencyKey,
            timeoutMs: 30_000,
          });
        } catch {
          const timeoutPayload = {
            success: false,
            status: 'needs_check',
            error: 'Order fulfillment timed out. Do not repurchase; support will verify delivery before issuing any refund.',
          };
          idempotencyStore.set(idempotencyKey, { status: 'needs_check', response: timeoutPayload, httpStatus: 202, createdAt: Date.now() });
          resellerLedger.push({
            orderId,
            ownerId: req.user!.uid,
            idempotencyKey,
            productId,
            productTitle: String(priced.name),
            quantity,
            sellingPriceCents: paidCents,
            supplierCostCents: estimatedCostCents,
            profitCents: paidCents - estimatedCostCents,
            supplierOrderId: '',
            status: 'needs_check',
            refundStatus: 'none',
            errorMessage: 'ProdSeller API request timed out',
            createdAt: new Date().toISOString(),
            synced: false,
          });
          res.status(202).json(timeoutPayload);
          return;
        }

        const psData = (psRes.data || {}) as Record<string, unknown>;
        if (psRes.status < 200 || psRes.status >= 300 || psData.error) {
          const errMsg = String(psData.error || psData.message || `Order could not be completed (HTTP ${psRes.status})`);
          const failPayload = {
            success: false,
            status: 'failed',
            refundQueued: true,
            error: `${errMsg} — Your order has been flagged for a full wallet refund.`,
          };
          idempotencyStore.set(idempotencyKey, { status: 'failed', response: failPayload, httpStatus: 400, createdAt: Date.now() });
          resellerLedger.push({
            orderId,
            ownerId: req.user!.uid,
            idempotencyKey,
            productId,
            productTitle: String(priced.name),
            quantity,
            sellingPriceCents: paidCents,
            supplierCostCents: 0,
            profitCents: 0,
            supplierOrderId: '',
            status: 'failed',
            refundStatus: 'owed',
            errorMessage: errMsg.slice(0, 200),
            createdAt: new Date().toISOString(),
            synced: false,
          });
          res.status(400).json(failPayload);
          return;
        }

        const supplierOrderId = String(psData.orderId || idempotencyKey);
        const actualCostCents = Number.isFinite(Number(psData.amount))
          ? Math.round(Number(psData.amount) * 100)
          : estimatedCostCents;
        const deliveredItems = extractDeliveredKeys(psData);
        const activationInstructions = extractActivationInstructions(psData);
        const isDelivered = String(psData.status || '').toLowerCase() === 'delivered' || deliveredItems.length > 0;
        const profitCents = paidCents - actualCostCents;

        resellerLedger.push({
          orderId,
          ownerId: req.user!.uid,
          idempotencyKey,
          productId,
          productTitle: String(priced.name),
          quantity,
          sellingPriceCents: paidCents,
          supplierCostCents: actualCostCents,
          profitCents,
          supplierOrderId,
          status: isDelivered ? 'done' : 'needs_check',
          refundStatus: 'none',
          createdAt: new Date().toISOString(),
          synced: false,
        });

        const replyPayload = {
          success: true,
          status: isDelivered ? 'done' : 'processing',
          order: {
            order_group: supplierOrderId,
            product: String(priced.name),
            quantity: Number(psData.quantity ?? quantity),
            bonus: 0,
            total_items: isDelivered ? deliveredItems.length || quantity : quantity,
            total_price: Number((paidCents / 100).toFixed(2)),
            currency: 'usdt',
          },
          items: deliveredItems,
          activationInstructions,
          supplierOrderId,
        };
        idempotencyStore.set(idempotencyKey, {
          status: isDelivered ? 'done' : 'needs_check',
          response: replyPayload,
          httpStatus: 200,
          createdAt: Date.now(),
        });
        res.json(replyPayload);
        return;
      }

      // ---------- Shop Bot Fulfillment Branch ----------
      // Re-verify selling price against live server authority (prevents client-side price tampering)
      const [liveRate, overrides, prodRes, balBeforeRes] = await Promise.all([
        getLiveRateNumber(),
        getProductOverrides(true),
        callUpstream('/api/products', { requireKey: true }),
        callUpstream('/api/balance', { requireKey: true }),
        syncPlatformPricingFromFs(true),
      ]);
      if (prodRes.status < 200 || prodRes.status >= 300) {
        res.status(502).json({ success: false, status: 'failed', refundQueued: true, error: 'Supplier inventory unavailable.' });
        return;
      }
      const rawItem = extractRawProductList(prodRes.data).find((x) => Number(x.id ?? x.product_id ?? 0) === productId);
      if (!rawItem) {
        res.status(404).json({ success: false, status: 'failed', refundQueued: true, error: 'Product discontinued on supplier.' });
        return;
      }
      const priced = applyRetailPricing(rawItem, liveRate, true, overrides.get(productId));
      const expectedTotalCents = Number(priced.selling_price_cents || 0) * quantity;
      const paidCents = Math.round(Number(orderDoc.sellingPriceCents || 0));
      if (paidCents <= 0 || paidCents + 1 < expectedTotalCents) {
        res.status(403).json({
          success: false,
          error: 'Recorded wallet deduction is below the current retail price. No supplier order was placed.',
        });
        return;
      }

      const estimatedCostCents = Math.round(Number(priced.cost_usdt || 0) * quantity * 100);
      const balBeforeUsdt =
        balBeforeRes.status >= 200 && balBeforeRes.status < 300 && balBeforeRes.data && typeof balBeforeRes.data === 'object'
          ? Number((balBeforeRes.data as Record<string, unknown>).balance_usdt ?? 0)
          : null;

      // Mark in-flight BEFORE calling upstream supplier
      idempotencyStore.set(idempotencyKey, { status: 'in_flight', createdAt: Date.now() });

      let upstreamRes: { status: number; data: unknown };
      try {
        upstreamRes = await callUpstream('/api/buy', {
          method: 'POST',
          body: { product_id: productId, quantity, currency: 'usdt' },
          requireKey: true,
          timeoutMs: 30_000,
        });
      } catch {
        // Timeout protection: DO NOT blindly refund or retry! Flag needs_check for Admin reconciliation.
        const timeoutPayload = {
          success: false,
          status: 'needs_check',
          error: 'Supplier request timed out. Do not repurchase; support will verify delivery before issuing any refund.',
        };
        idempotencyStore.set(idempotencyKey, { status: 'needs_check', response: timeoutPayload, httpStatus: 202, createdAt: Date.now() });
        resellerLedger.push({
          orderId,
          ownerId: req.user!.uid,
          idempotencyKey,
          productId,
          productTitle: String(priced.name),
          quantity,
          sellingPriceCents: paidCents,
          supplierCostCents: estimatedCostCents,
          profitCents: paidCents - estimatedCostCents,
          supplierOrderId: '',
          status: 'needs_check',
          refundStatus: 'none',
          errorMessage: 'Supplier API request timed out',
          createdAt: new Date().toISOString(),
          synced: false,
        });
        res.status(202).json(timeoutPayload);
        return;
      }

      const upData = (upstreamRes.data || {}) as Record<string, unknown>;
      const upOrder = (upData.order || {}) as Record<string, unknown>;

      if (upstreamRes.status < 200 || upstreamRes.status >= 300 || upData.success === false) {
        const errMsg = String(upData.error || upData.message || `Supplier returned HTTP ${upstreamRes.status}`);
        const failPayload = {
          success: false,
          status: 'failed',
          refundQueued: true,
          error: `${errMsg} — Your order has been flagged for a full wallet refund.`,
        };
        idempotencyStore.set(idempotencyKey, { status: 'failed', response: failPayload, httpStatus: 400, createdAt: Date.now() });
        resellerLedger.push({
          orderId,
          ownerId: req.user!.uid,
          idempotencyKey,
          productId,
          productTitle: String(priced.name),
          quantity,
          sellingPriceCents: paidCents,
          supplierCostCents: 0,
          profitCents: 0,
          supplierOrderId: '',
          status: 'failed',
          refundStatus: 'owed',
          errorMessage: errMsg.slice(0, 200),
          createdAt: new Date().toISOString(),
          synced: false,
        });
        res.status(400).json(failPayload);
        return;
      }

      // Compute actual supplier cost from upstream balance delta when available
      let actualCostCents = estimatedCostCents;
      if (balBeforeUsdt !== null && Number.isFinite(Number(upData.new_balance))) {
        const delta = balBeforeUsdt - Number(upData.new_balance);
        if (delta > 0 && delta < 100_000) {
          actualCostCents = Math.round(delta * 100);
        }
      } else if (Number.isFinite(Number(upOrder.total_price)) && String(upOrder.currency || 'usdt').toLowerCase() === 'usdt') {
        actualCostCents = Math.round(Number(upOrder.total_price) * 100);
      }

      const supplierOrderId = String(upOrder.order_group || upOrder.id || idempotencyKey);
      const deliveredItems = Array.isArray(upData.items)
        ? upData.items.slice(0, 100).map((s) => String(s))
        : [];
      const profitCents = paidCents - actualCostCents;

      resellerLedger.push({
        orderId,
        ownerId: req.user!.uid,
        idempotencyKey,
        productId,
        productTitle: String(priced.name),
        quantity,
        sellingPriceCents: paidCents,
        supplierCostCents: actualCostCents,
        profitCents,
        supplierOrderId,
        status: 'done',
        refundStatus: 'none',
        createdAt: new Date().toISOString(),
        synced: false,
      });

      // Strictly strip supplier cost & profit before replying to client!
      const successPayload = {
        success: true,
        status: 'done',
        order: {
          order_group: supplierOrderId,
          product: String(priced.name),
          quantity: Number(upOrder.quantity ?? quantity),
          bonus: Number(upOrder.bonus ?? priced.bonus ?? 0),
          total_items: Number(upOrder.total_items ?? deliveredItems.length ?? quantity),
          total_price: Number((paidCents / 100).toFixed(2)),
          currency: 'usdt',
        },
        items: deliveredItems,
        supplierOrderId,
      };
      idempotencyStore.set(idempotencyKey, { status: 'done', response: successPayload, httpStatus: 200, createdAt: Date.now() });
      res.json(successPayload);
    } catch {
      res.status(502).json({
        success: false,
        status: 'needs_check',
        error: 'Unable to verify order state right now. Please check Orders shortly.',
      });
    }
  });

  // Client-safe status poll for pending/processing email-activation orders (never exposes supplier identity or wholesale cost)
  app.get('/api/client/orders/:orderId/sync', requireAuth, async (req: AuthedRequest, res) => {
    const orderId = String(req.params.orderId || '').trim();
    if (!CODE_REGEX.test(orderId)) {
      res.status(400).json({ success: false, error: 'Invalid order ID.' });
      return;
    }
    const bearer = (req.headers.authorization || '').slice(7).trim();
    try {
      const orderDoc = await fetchFsDocument(`orders/${encodeURIComponent(orderId)}`, bearer);
      if (!orderDoc || (orderDoc.ownerId !== req.user!.uid && !isVerifiedAdminUser(req.user))) {
        res.status(403).json({ success: false, error: 'Order not found for your account.' });
        return;
      }
      const supplierOrderId = String(orderDoc.supplierOrderId || '').trim();
      const prodId = Number(orderDoc.productId || 0);
      if (!supplierOrderId || !isProdSellerNumericId(prodId)) {
        res.json({ success: true, status: String(orderDoc.status || 'processing'), items: [] });
        return;
      }
      const psRes = await callProdSeller(`/v1/orders/${encodeURIComponent(supplierOrderId)}`);
      if (psRes.status < 200 || psRes.status >= 300) {
        res.status(502).json({ success: false, error: 'Unable to check delivery status right now.' });
        return;
      }
      const data = (psRes.data || {}) as Record<string, unknown>;
      const rawStatus = String(data.status || '').toLowerCase();
      const items = extractDeliveredKeys(data);
      const activationInstructions = extractActivationInstructions(data);
      const mappedStatus =
        rawStatus === 'delivered' || items.length > 0
          ? 'done'
          : rawStatus === 'failed'
            ? 'failed'
            : 'processing';
      res.json({
        success: true,
        status: mappedStatus,
        items,
        activationInstructions,
      });
    } catch {
      res.status(502).json({ success: false, error: 'Failed to check delivery status.' });
    }
  });

  // ---------- Admin-Only Direct Supplier API Routes ----------
  app.get('/api/shop/balance', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const result = await callUpstream('/api/balance', { requireKey: true });
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'Failed to load supplier balance.' });
    }
  });

  app.post('/api/shop/deposit', requireAuth, requireAdmin, async (req, res) => {
    const amount = Number(req.body?.amount);
    const currency = String(req.body?.currency || 'usdt').toLowerCase();
    if (currency !== 'usdt') {
      res.status(400).json({ success: false, error: 'Supplier deposits only support USDT (BEP20).' });
      return;
    }
    if (!Number.isFinite(amount) || amount < 1 || amount > 100_000) {
      res.status(400).json({ success: false, error: 'Minimum deposit is 1 USDT (maximum 100,000 USDT).' });
      return;
    }
    try {
      const result = await callUpstream('/api/deposit', {
        method: 'POST',
        body: { amount: Number(amount.toFixed(4)), currency: 'usdt' },
        requireKey: true,
      });
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'Failed to create deposit request.' });
    }
  });

  app.get('/api/shop/deposit/status', requireAuth, requireAdmin, async (req, res) => {
    const code = String(req.query.code || '').trim();
    if (!CODE_REGEX.test(code)) {
      res.status(400).json({ success: false, error: 'Valid payment code is required.' });
      return;
    }
    try {
      const result = await callUpstream(`/api/deposit/status?code=${encodeURIComponent(code)}`, {
        requireKey: true,
      });
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'Failed to check deposit status.' });
    }
  });

  app.post('/api/shop/buy', requireAuth, requireAdmin, async (req, res) => {
    const productId = Number(req.body?.product_id);
    const quantity = Number(req.body?.quantity);
    const currency = String(req.body?.currency || '').toLowerCase();
    if (!Number.isInteger(productId) || productId <= 0) {
      res.status(400).json({ success: false, error: 'Valid product_id is required.' });
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
      res.status(400).json({ success: false, error: 'Quantity must be an integer between 1 and 100.' });
      return;
    }
    if (currency !== 'vnd' && currency !== 'usdt') {
      res.status(400).json({ success: false, error: 'Currency must be vnd or usdt.' });
      return;
    }
    try {
      const result = await callUpstream('/api/buy', {
        method: 'POST',
        body: { product_id: productId, quantity, currency },
        requireKey: true,
        timeoutMs: 30_000,
      });
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'Purchase request timed out or failed.' });
    }
  });

  app.get('/api/shop/orders', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const result = await callUpstream('/api/orders', { requireKey: true });
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'Failed to load supplier order history.' });
    }
  });

  app.post('/api/shop/buff/check', requireAuth, requireAdmin, async (req, res) => {
    const validation = validateOrdersText(req.body?.orders_text);
    if (!validation.ok) {
      res.status(400).json({ success: false, error: validation.error });
      return;
    }
    try {
      const result = await callUpstream('/api/buff/check', {
        method: 'POST',
        body: { orders_text: validation.clean },
        requireKey: true,
      });
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'Failed to price Buff Token order.' });
    }
  });

  app.post('/api/shop/buff/order', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const uid = req.user!.uid;
    if (!checkBuffRateLimit(uid)) {
      res.status(429).json({
        success: false,
        error: 'Rate limit exceeded: maximum 30 Buff Token orders per 60 seconds.',
      });
      return;
    }
    const validation = validateOrdersText(req.body?.orders_text);
    if (!validation.ok) {
      res.status(400).json({ success: false, error: validation.error });
      return;
    }
    const currency = String(req.body?.currency || '').toLowerCase();
    if (currency !== 'vnd' && currency !== 'usdt') {
      res.status(400).json({ success: false, error: 'Currency must be vnd or usdt.' });
      return;
    }
    try {
      const result = await callUpstream('/api/buff/order', {
        method: 'POST',
        body: { orders_text: validation.clean, currency },
        requireKey: true,
        timeoutMs: 45_000,
      });
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'Buff Token order request failed to reach upstream.' });
    }
  });

  app.get('/api/shop/buff/status', requireAuth, requireAdmin, async (req, res) => {
    const batchId = String(req.query.batch_id || '').trim();
    if (!CODE_REGEX.test(batchId)) {
      res.status(400).json({ success: false, error: 'Valid batch_id is required.' });
      return;
    }
    try {
      const result = await callUpstream(`/api/buff/status?batch_id=${encodeURIComponent(batchId)}`, {
        requireKey: true,
      });
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'Failed to check Buff Token batch status.' });
    }
  });

  app.get('/api/shop/buff/orders', requireAuth, requireAdmin, async (req, res) => {
    const rawLimit = Number(req.query.limit ?? 100);
    const limit = Number.isInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), 500) : 100;
    try {
      const result = await callUpstream(`/api/buff/orders?limit=${limit}`, {
        requireKey: true,
      });
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'Failed to load Buff Token order history.' });
    }
  });

  // Admin reseller ledger sync (pulls actual wholesale cost, profit, and failed/timeout queue into Firestore /adminOrderMetrics)
  app.get('/api/admin/reseller-ledger', requireAuth, requireAdmin, (_req, res) => {
    res.json({
      success: true,
      entries: resellerLedger.filter((e) => !e.synced),
      totalEntries: resellerLedger.length,
    });
  });

  app.post('/api/admin/reseller-ledger/ack', requireAuth, requireAdmin, (req, res) => {
    const ids = Array.isArray(req.body?.orderIds) ? new Set(req.body.orderIds.map(String)) : new Set<string>();
    for (const entry of resellerLedger) {
      if (ids.has(entry.orderId)) {
        entry.synced = true;
      }
    }
    res.json({ success: true });
  });

  app.post('/api/admin/product-overrides/invalidate', requireAuth, requireAdmin, (_req, res) => {
    overridesCache = null;
    storeProductsCache = null;
    prodSellerProductsCache = null;
    res.json({ success: true });
  });

  // ---------- Admin Multi-Supplier Management Routes ----------
  app.get('/api/admin/suppliers', requireAuth, requireAdmin, async (_req, res) => {
    const sbConfigured = Boolean(getApiKey());
    const psConfigured = Boolean(getProdSellerApiKey());

    const shopbotSummary: Record<string, unknown> = {
      id: 'shopbot',
      name: 'Shop Bot',
      baseUrl: getUpstreamBase(),
      envKey: 'SHOP_BOT_API_KEY',
      configured: sbConfigured,
      ok: false,
      balanceUsdt: 0,
      balanceVnd: 0,
      productCount: 0,
    };

    const prodsellerSummary: Record<string, unknown> = {
      id: 'prodseller',
      name: 'ProdSeller',
      baseUrl: getProdSellerBase(),
      envKey: 'PRODSELLER_API_KEY',
      configured: psConfigured,
      ok: false,
      balanceUsdt: 0,
      membership: '',
      username: '',
      productCount: 0,
    };

    const tasks: Promise<void>[] = [];

    if (sbConfigured) {
      tasks.push(
        (async () => {
          try {
            const [balRes, prodRes] = await Promise.all([
              callUpstream('/api/balance', { requireKey: true, timeoutMs: 8_000 }),
              callUpstream('/api/products', { requireKey: true, timeoutMs: 8_000 }),
            ]);
            if (balRes.status >= 200 && balRes.status < 300 && balRes.data && typeof balRes.data === 'object') {
              const b = balRes.data as Record<string, unknown>;
              const nested = (b.balance && typeof b.balance === 'object' ? b.balance : b.data && typeof b.data === 'object' ? b.data : b) as Record<string, unknown>;
              shopbotSummary.ok = true;
              shopbotSummary.balanceUsdt = Number(nested.balance_usdt ?? b.balance_usdt ?? 0) || 0;
              shopbotSummary.balanceVnd = Number(nested.balance_vnd ?? b.balance_vnd ?? 0) || 0;
            } else {
              shopbotSummary.error = String((balRes.data as Record<string, unknown>)?.error || `HTTP ${balRes.status}`);
            }
            if (prodRes.status >= 200 && prodRes.status < 300) {
              shopbotSummary.productCount = extractRawProductList(prodRes.data).length;
            }
          } catch {
            shopbotSummary.error = 'Unable to reach Shop Bot API.';
          }
        })()
      );
    }

    if (psConfigured) {
      tasks.push(
        (async () => {
          try {
            const [balRes, prodList] = await Promise.all([
              callProdSeller('/v1/balance', { timeoutMs: 8_000 }),
              fetchProdSellerRawProducts(true),
            ]);
            if (balRes.status >= 200 && balRes.status < 300 && balRes.data && typeof balRes.data === 'object') {
              const b = balRes.data as Record<string, unknown>;
              prodsellerSummary.ok = true;
              prodsellerSummary.balanceUsdt = Number(b.balance ?? 0) || 0;
              prodsellerSummary.membership = typeof b.membership === 'string' ? b.membership : '';
              prodsellerSummary.username = typeof b.username === 'string' ? b.username : '';
            } else {
              prodsellerSummary.error = String((balRes.data as Record<string, unknown>)?.error || `HTTP ${balRes.status}`);
            }
            prodsellerSummary.productCount = prodList.length;
          } catch {
            prodsellerSummary.error = 'Unable to reach ProdSeller API.';
          }
        })()
      );
    }

    await Promise.all(tasks);
    res.json({
      success: true,
      suppliers: [shopbotSummary, prodsellerSummary],
      totalBalanceUsdt: Number(
        (Number(shopbotSummary.balanceUsdt || 0) + Number(prodsellerSummary.balanceUsdt || 0)).toFixed(4)
      ),
      checkedAt: new Date().toISOString(),
    });
  });

  app.post('/api/admin/suppliers/prodseller/test', requireAuth, requireAdmin, async (_req, res) => {
    const start = Date.now();
    const keyConfigured = Boolean(getProdSellerApiKey());
    if (!keyConfigured) {
      res.json({
        success: true,
        latencyMs: Date.now() - start,
        keyConfigured: false,
        ok: false,
        error: 'PRODSELLER_API_KEY is not configured in Settings → Secrets.',
        checkedAt: new Date().toISOString(),
      });
      return;
    }
    try {
      const [balRes, prodRes] = await Promise.all([
        callProdSeller('/v1/balance', { timeoutMs: 10_000 }),
        callProdSeller('/v1/products', { timeoutMs: 10_000 }),
      ]);
      const b = (balRes.data || {}) as Record<string, unknown>;
      const list = prodRes.status >= 200 && prodRes.status < 300 ? extractRawProductList(prodRes.data) : [];
      const ok = balRes.status >= 200 && balRes.status < 300 && !b.error;
      res.json({
        success: true,
        latencyMs: Date.now() - start,
        keyConfigured: true,
        ok,
        balanceUsdt: ok ? Number(b.balance ?? 0) : undefined,
        membership: ok ? String(b.membership || '') : undefined,
        username: ok ? String(b.username || '') : undefined,
        productCount: list.length,
        error: ok ? undefined : String(b.error || `HTTP ${balRes.status}`),
        checkedAt: new Date().toISOString(),
      });
    } catch {
      res.status(502).json({
        success: false,
        latencyMs: Date.now() - start,
        error: 'Failed to reach ProdSeller API.',
      });
    }
  });

  app.get('/api/admin/suppliers/prodseller/orders', requireAuth, requireAdmin, async (req, res) => {
    const page = Math.max(1, Math.min(100, Number(req.query.page) || 1));
    const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 50));
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (['pending', 'paid', 'delivered', 'failed'].includes(status)) {
      params.set('status', status);
    }
    try {
      const result = await callProdSeller(`/v1/orders?${params.toString()}`);
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'Failed to fetch ProdSeller order history.' });
    }
  });

  app.get('/api/admin/suppliers/prodseller/orders/:id', requireAuth, requireAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!CODE_REGEX.test(id)) {
      res.status(400).json({ success: false, error: 'Invalid ProdSeller order ID.' });
      return;
    }
    try {
      const result = await callProdSeller(`/v1/orders/${encodeURIComponent(id)}`);
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'Failed to fetch ProdSeller order status.' });
    }
  });

  app.post('/api/admin/suppliers/prodseller/buy', requireAuth, requireAdmin, async (req, res) => {
    const externalId = String(req.body?.productId || '').trim();
    const quantity = Number(req.body?.quantity || 1);
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const emails = Array.isArray(req.body?.emails)
      ? req.body.emails.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' && CODE_REGEX.test(req.body.idempotencyKey.trim())
        ? req.body.idempotencyKey.trim()
        : `adm_ps_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    if (!CODE_REGEX.test(externalId)) {
      res.status(400).json({ success: false, error: 'Valid ProdSeller productId is required.' });
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      res.status(400).json({ success: false, error: 'Quantity must be between 1 and 50.' });
      return;
    }
    const body: Record<string, unknown> = { productId: externalId, quantity };
    if (emails.length > 0) {
      body.emails = emails;
    } else if (email) {
      if (!EMAIL_REGEX.test(email)) {
        res.status(400).json({ success: false, error: 'Activation email format is invalid.' });
        return;
      }
      body.email = email;
    }
    try {
      const result = await callProdSeller('/v1/orders', {
        method: 'POST',
        body,
        idempotencyKey,
        timeoutMs: 30_000,
      });
      res.status(result.status).json(result.data);
    } catch {
      res.status(502).json({ success: false, error: 'ProdSeller order request timed out or failed.' });
    }
  });

  // ---------- Admin Diagnostic Endpoint ----------
  app.post('/api/admin/test-connection', requireAuth, requireAdmin, async (_req, res) => {
    const start = Date.now();
    const keyConfigured = Boolean(getApiKey());
    try {
      const [infoRes, rateRes] = await Promise.all([
        callUpstream('/api', { requireKey: false, timeoutMs: 8000 }),
        callUpstream('/api/rate', { requireKey: false, timeoutMs: 8000 }),
      ]);
      let authStatus: { ok: boolean; status: number; balance?: unknown; productCount?: number; error?: string } = {
        ok: false,
        status: 503,
        error: 'SHOP_BOT_API_KEY is not configured in Settings → Secrets.',
      };
      if (keyConfigured) {
        const [balRes, prodRes] = await Promise.all([
          callUpstream('/api/balance', { requireKey: true, timeoutMs: 8000 }),
          callUpstream('/api/products', { requireKey: true, timeoutMs: 8000 }),
        ]);
        const prodPayload = prodRes.data as { products?: unknown[]; data?: unknown[] } | unknown[];
        const list = Array.isArray(prodPayload)
          ? prodPayload
          : Array.isArray((prodPayload as { products?: unknown[] })?.products)
            ? (prodPayload as { products: unknown[] }).products
            : Array.isArray((prodPayload as { data?: unknown[] })?.data)
              ? (prodPayload as { data: unknown[] }).data
              : [];
        const balOk = balRes.status >= 200 && balRes.status < 300;
        authStatus = {
          ok: balOk,
          status: balRes.status,
          balance: balOk ? balRes.data : undefined,
          productCount: prodRes.status >= 200 && prodRes.status < 300 ? list.length : undefined,
          error: balOk ? undefined : ((balRes.data as { error?: string })?.error || `HTTP ${balRes.status}`),
        };
      }
      res.json({
        success: true,
        latencyMs: Date.now() - start,
        upstreamBase: getUpstreamBase(),
        keyConfigured,
        publicOk: infoRes.status >= 200 && infoRes.status < 300,
        info: infoRes.data,
        rate: rateRes.data,
        auth: authStatus,
        checkedAt: new Date().toISOString(),
      });
    } catch {
      res.status(502).json({
        success: false,
        latencyMs: Date.now() - start,
        error: 'Failed to reach upstream API during connection test.',
      });
    }
  });

  // ---------- Admin Pricing & Markup Route ----------
  app.get('/api/admin/pricing', requireAuth, requireAdmin, async (_req, res) => {
    await syncPlatformPricingFromFs(true);
    res.json({
      success: true,
      markupUsd: pricingConfig.markupUsd,
      markupPercent: pricingConfig.markupPercent,
    });
  });

  app.post('/api/admin/pricing', requireAuth, requireAdmin, (req, res) => {
    const markupUsd = Number(req.body?.markupUsd);
    const markupPercent = Number(req.body?.markupPercent);
    if (!Number.isFinite(markupUsd) || markupUsd < 0 || markupUsd > 10_000) {
      res.status(400).json({ success: false, error: 'markupUsd must be between 0 and 10,000.' });
      return;
    }
    if (!Number.isFinite(markupPercent) || markupPercent < 0 || markupPercent > 500) {
      res.status(400).json({ success: false, error: 'markupPercent must be between 0 and 500.' });
      return;
    }
    pricingConfig.markupUsd = Number(markupUsd.toFixed(2));
    pricingConfig.markupPercent = Number(markupPercent.toFixed(2));
    platformPricingExpiresAt = Date.now() + 15_000;
    overridesCache = null;
    storeProductsCache = null; // bust cache so shoppers immediately see new retail prices
    res.json({
      success: true,
      markupUsd: pricingConfig.markupUsd,
      markupPercent: pricingConfig.markupPercent,
    });
  });

  // Catch-all for unknown /api routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ success: false, error: 'API endpoint not found.' });
  });

  // Body-size error handler
  app.use((err: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (err?.status === 413) {
      res.status(413).json({ success: false, error: 'Request body exceeds 64KB limit.' });
      return;
    }
    next(err);
  });

  // ---------- Vite Middleware (Dev) or Static Dist (Prod) ----------
  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(distDir, 'index.html'));
  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tunex Vault server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
