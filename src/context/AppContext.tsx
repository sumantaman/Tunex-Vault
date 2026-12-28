import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { apiClient, ApiError, formatCents, sanitizeId } from '../lib/api';
import type {
  ActivityLog,
  AdminOrderMetric,
  AdminProductCost,
  ClientPurchaseResponse,
  ClientWallet,
  Currency,
  DepositRecord,
  DisplayCurrency,
  ExchangeRate,
  OrderRecord,
  PlatformConfig,
  ProductOverride,
  ShopProduct,
  SupplierSummary,
  SupportTicket,
  UserProfile,
  WalletBalance,
  WalletTransaction,
  WalletTxType,
} from '../types';

export interface ToastItem {
  id: string;
  tone: 'success' | 'error' | 'warning' | 'info';
  title: string;
  detail?: string;
}

interface AppContextValue {
  // Auth
  user: User | null;
  authReady: boolean;
  profile: UserProfile | null;
  isAdmin: boolean;
  signIn: () => Promise<void>;
  logOut: () => Promise<void>;

  // Theme & Currency
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  currency: Currency;
  setCurrency: (c: Currency) => void;
  displayCurrency: DisplayCurrency;
  setDisplayCurrency: (c: DisplayCurrency) => void;

  // Platform config (live Firestore)
  config: PlatformConfig;
  keyConfigured: boolean | null;
  rate: ExchangeRate | null;
  nprRate: number;
  nprRateUpdatedAt: string | null;
  refreshHealth: () => Promise<void>;
  refreshRate: () => Promise<void>;
  refreshNprRate: () => Promise<void>;

  // Supplier API live data (balance is admin-only!)
  balance: WalletBalance | null;
  balanceLoading: boolean;
  balanceError: ApiError | null;
  refreshBalance: () => Promise<void>;
  products: ShopProduct[];
  productsLoading: boolean;
  productsError: ApiError | null;
  refreshProducts: () => Promise<void>;

  // Real-time Client Wallet & Ledger
  myWallet: ClientWallet | null;
  myWalletTransactions: WalletTransaction[];
  myOrders: OrderRecord[];
  myDeposits: DepositRecord[];
  myTickets: SupportTicket[];
  productOverrides: Map<number, ProductOverride>;

  // Client Actions
  purchaseWithWallet: (args: {
    product: ShopProduct;
    quantity: number;
    idempotencyKey: string;
    email?: string;
    emails?: string[];
  }) => Promise<{ orderId: string; result: ClientPurchaseResponse }>;
  createSupportTicket: (args: {
    subject: string;
    category: SupportTicket['category'];
    orderRef: string;
    message: string;
  }) => Promise<string | null>;
  closeSupportTicket: (ticketId: string) => Promise<void>;

  // Helpers to record real-time docs
  recordOrder: (data: Omit<OrderRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<string | null>;
  updateOrderStatus: (orderId: string, status: OrderRecord['status'], extra?: { items?: string[]; note?: string }) => Promise<void>;
  recordDeposit: (data: Omit<DepositRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<string | null>;
  updateDepositStatus: (depositId: string, status: DepositRecord['status']) => Promise<void>;
  logActivity: (action: string, summary: string, category: ActivityLog['category']) => Promise<void>;

  // Admin real-time collections & actions
  allUsers: UserProfile[];
  allWallets: ClientWallet[];
  allWalletTransactions: WalletTransaction[];
  allOrders: OrderRecord[];
  allDeposits: DepositRecord[];
  allTickets: SupportTicket[];
  adminOrderMetrics: AdminOrderMetric[];
  adminProductCosts: Map<number, AdminProductCost>;
  activityLogs: ActivityLog[];
  adminAdjustWallet: (args: {
    targetUid: string;
    type: Extract<WalletTxType, 'admin_credit' | 'admin_debit' | 'refund' | 'adjustment'>;
    amountCents: number;
    note: string;
    orderId?: string;
  }) => Promise<{ beforeCents: number; afterCents: number }>;
  adminRefundOrder: (order: OrderRecord, reason?: string) => Promise<void>;
  adminReplyTicket: (ticketId: string, status: SupportTicket['status'], adminReply: string) => Promise<void>;
  syncResellerLedger: () => Promise<number>;
  adminSuppliers: SupplierSummary[];
  adminSuppliersLoading: boolean;
  adminTotalSupplierBalanceUsdt: number;
  refreshSuppliers: () => Promise<void>;

  // Toast notifications
  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const DEFAULT_CONFIG: PlatformConfig = {
  storeName: 'Tunex Vault',
  announcement: '',
  announcementActive: false,
  maintenanceMode: false,
  defaultCurrency: 'usdt',
  cachedUsdtVndRate: 25973,
  markupUsd: 0,
  markupPercent: 0,
  supportContact: '',
  updatedAt: null,
  updatedBy: '',
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [adminDocExists, setAdminDocExists] = useState(false);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('tunex-theme');
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [currency, setCurrency] = useState<Currency>('usdt');
  const [displayCurrency, setDisplayCurrencyState] = useState<DisplayCurrency>(() => {
    try {
      const saved = localStorage.getItem('tunex-display-currency');
      if (saved === 'usdt' || saved === 'npr') return saved;
    } catch {
      // ignore storage errors
    }
    return 'npr';
  });
  const setDisplayCurrency = useCallback((c: DisplayCurrency) => {
    setDisplayCurrencyState(c);
    try {
      localStorage.setItem('tunex-display-currency', c);
    } catch {
      // ignore storage errors
    }
  }, []);
  const [config, setConfig] = useState<PlatformConfig>(DEFAULT_CONFIG);
  const [keyConfigured, setKeyConfigured] = useState<boolean | null>(null);
  const [rate, setRate] = useState<ExchangeRate | null>(null);
  const [nprRate, setNprRate] = useState<number>(178);
  const [nprRateUpdatedAt, setNprRateUpdatedAt] = useState<string | null>(null);

  const [balance, setBalance] = useState<WalletBalance | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [balanceError, setBalanceError] = useState<ApiError | null>(null);

  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsError, setProductsError] = useState<ApiError | null>(null);

  const [myWallet, setMyWallet] = useState<ClientWallet | null>(null);
  const [myWalletTransactions, setMyWalletTransactions] = useState<WalletTransaction[]>([]);
  const [myOrders, setMyOrders] = useState<OrderRecord[]>([]);
  const [myDeposits, setMyDeposits] = useState<DepositRecord[]>([]);
  const [myTickets, setMyTickets] = useState<SupportTicket[]>([]);
  const [productOverrides, setProductOverrides] = useState<Map<number, ProductOverride>>(new Map());

  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allWallets, setAllWallets] = useState<ClientWallet[]>([]);
  const [allWalletTransactions, setAllWalletTransactions] = useState<WalletTransaction[]>([]);
  const [allOrders, setAllOrders] = useState<OrderRecord[]>([]);
  const [allDeposits, setAllDeposits] = useState<DepositRecord[]>([]);
  const [allTickets, setAllTickets] = useState<SupportTicket[]>([]);
  const [adminOrderMetrics, setAdminOrderMetrics] = useState<AdminOrderMetric[]>([]);
  const [adminProductCosts, setAdminProductCosts] = useState<Map<number, AdminProductCost>>(new Map());
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [adminSuppliers, setAdminSuppliers] = useState<SupplierSummary[]>([]);
  const [adminSuppliersLoading, setAdminSuppliersLoading] = useState(false);
  const [adminTotalSupplierBalanceUsdt, setAdminTotalSupplierBalanceUsdt] = useState(0);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const initializedCurrencyRef = useRef(false);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-4), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Sync Tailwind v4 `.dark` class
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('tunex-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const isBootstrapAdmin = Boolean(
    user?.email &&
      user.emailVerified &&
      user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()
  );

  const isAdmin = Boolean(user && (isBootstrapAdmin || adminDocExists || profile?.role === 'admin'));

  // Auth listener + automatic profile, PII split, & $0.00 wallet provisioning
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      if (!fbUser) {
        setProfile(null);
        setAdminDocExists(false);
        setBalance(null);
        setMyWallet(null);
        setMyWalletTransactions([]);
        setMyOrders([]);
        setMyDeposits([]);
        setMyTickets([]);
        setAllUsers([]);
        setAllWallets([]);
        setAllWalletTransactions([]);
        setAllOrders([]);
        setAllDeposits([]);
        setAllTickets([]);
        setAdminOrderMetrics([]);
        setAdminProductCosts(new Map());
        setActivityLogs([]);
        setAuthReady(true);
        return;
      }

      const bootstrap =
        Boolean(fbUser.email) &&
        fbUser.emailVerified &&
        fbUser.email!.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

      try {
        const userRef = doc(db, 'users', fbUser.uid);
        const snap = await getDoc(userRef);
        const safeName = (fbUser.displayName || fbUser.email?.split('@')[0] || 'User').slice(0, 120);
        const safePhoto = (fbUser.photoURL || '').slice(0, 500);

        if (!snap.exists()) {
          await setDoc(userRef, {
            uid: fbUser.uid,
            displayName: safeName,
            photoURL: safePhoto,
            role: bootstrap ? 'admin' : 'user',
            suspended: false,
            totalOrders: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(userRef, {
            displayName: safeName,
            photoURL: safePhoto,
            updatedAt: serverTimestamp(),
          });
        }

        // Split PII collection
        if (fbUser.email) {
          const privRef = doc(db, 'users', fbUser.uid, 'private', 'info');
          const privSnap = await getDoc(privRef);
          if (!privSnap.exists()) {
            await setDoc(privRef, {
              uid: fbUser.uid,
              email: fbUser.email.slice(0, 200),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            await updateDoc(privRef, {
              email: fbUser.email.slice(0, 200),
              updatedAt: serverTimestamp(),
            });
          }
        }

        // Initialize Client Wallet at $0.00 (rules block clients from initializing above 0)
        const walletRef = doc(db, 'clientWallets', fbUser.uid);
        const walletSnap = await getDoc(walletRef);
        if (!walletSnap.exists()) {
          await setDoc(walletRef, {
            uid: fbUser.uid,
            balanceCents: 0,
            totalCreditedCents: 0,
            totalSpentCents: 0,
            totalRefundedCents: 0,
            currency: 'usdt',
            updatedAt: serverTimestamp(),
            updatedBy: fbUser.uid,
          });
        }

        // Ensure bootstrapped admin has /admins/{uid} entry for RBAC lookup rules
        if (bootstrap) {
          const adminRef = doc(db, 'admins', fbUser.uid);
          const adminSnap = await getDoc(adminRef);
          if (!adminSnap.exists()) {
            await setDoc(adminRef, {
              uid: fbUser.uid,
              grantedBy: fbUser.uid,
              createdAt: serverTimestamp(),
            });
          }
          setAdminDocExists(true);
        } else {
          const adminRef = doc(db, 'admins', fbUser.uid);
          const adminSnap = await getDoc(adminRef);
          setAdminDocExists(adminSnap.exists());
        }
      } catch (err) {
        console.error('Profile / wallet sync failed:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // Public platform config real-time listener
  useEffect(() => {
    const configRef = doc(db, 'platformSettings', 'config');
    const unsub = onSnapshot(
      configRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as PlatformConfig;
          setConfig({ ...DEFAULT_CONFIG, ...data });
          if (!initializedCurrencyRef.current && (data.defaultCurrency === 'vnd' || data.defaultCurrency === 'usdt')) {
            setCurrency(data.defaultCurrency);
            initializedCurrencyRef.current = true;
          }
        }
      },
      (err) => {
        console.error('Platform config listener error:', err);
      }
    );
    return unsub;
  }, []);

  // Public product overrides real-time listener (contains no supplier cost)
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'productOverrides'),
      (snap) => {
        const map = new Map<number, ProductOverride>();
        for (const d of snap.docs) {
          const data = d.data() as ProductOverride;
          if (Number.isInteger(data.productId) && data.productId > 0) {
            map.set(data.productId, { id: d.id, ...data });
          }
        }
        setProductOverrides(map);
      },
      (err) => {
        console.error('Product overrides listener error:', err);
      }
    );
    return unsub;
  }, []);

  // User-scoped real-time listeners
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) return;
    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) setProfile(snap.data() as UserProfile);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
    );
    const unsubWallet = onSnapshot(
      doc(db, 'clientWallets', uid),
      (snap) => {
        if (snap.exists()) setMyWallet(snap.data() as ClientWallet);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `clientWallets/${uid}`)
    );
    const unsubWalletTx = onSnapshot(
      query(
        collection(db, 'walletTransactions'),
        where('ownerId', '==', uid),
        orderBy('createdAt', 'desc'),
        limit(100)
      ),
      (snap) => setMyWalletTransactions(snap.docs.map((d) => ({ id: d.id, ...(d.data() as WalletTransaction) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'walletTransactions')
    );
    const unsubOrders = onSnapshot(
      query(
        collection(db, 'orders'),
        where('ownerId', '==', uid),
        orderBy('createdAt', 'desc'),
        limit(100)
      ),
      (snap) => setMyOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as OrderRecord) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'orders')
    );
    const unsubTickets = onSnapshot(
      query(
        collection(db, 'supportTickets'),
        where('ownerId', '==', uid),
        orderBy('createdAt', 'desc'),
        limit(50)
      ),
      (snap) => setMyTickets(snap.docs.map((d) => ({ id: d.id, ...(d.data() as SupportTicket) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'supportTickets')
    );
    return () => {
      unsubProfile();
      unsubWallet();
      unsubWalletTx();
      unsubOrders();
      unsubTickets();
    };
  }, [authReady, uid]);

  // Admin real-time listeners
  useEffect(() => {
    if (!authReady || !uid || !isAdmin) return;
    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), orderBy('createdAt', 'desc'), limit(200)),
      (snap) => setAllUsers(snap.docs.map((d) => d.data() as UserProfile)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'users')
    );
    const unsubWallets = onSnapshot(
      query(collection(db, 'clientWallets'), limit(200)),
      (snap) => setAllWallets(snap.docs.map((d) => d.data() as ClientWallet)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'clientWallets')
    );
    const unsubAllTx = onSnapshot(
      query(collection(db, 'walletTransactions'), orderBy('createdAt', 'desc'), limit(200)),
      (snap) => setAllWalletTransactions(snap.docs.map((d) => ({ id: d.id, ...(d.data() as WalletTransaction) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'walletTransactions')
    );
    const unsubOrders = onSnapshot(
      query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(200)),
      (snap) => setAllOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as OrderRecord) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'orders')
    );
    const unsubDeposits = onSnapshot(
      query(collection(db, 'deposits'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as DepositRecord) }));
        setAllDeposits(list);
        setMyDeposits(list.filter((x) => x.ownerId === uid));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'deposits')
    );
    const unsubTickets = onSnapshot(
      query(collection(db, 'supportTickets'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => setAllTickets(snap.docs.map((d) => ({ id: d.id, ...(d.data() as SupportTicket) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'supportTickets')
    );
    const unsubMetrics = onSnapshot(
      query(collection(db, 'adminOrderMetrics'), orderBy('createdAt', 'desc'), limit(200)),
      (snap) => setAdminOrderMetrics(snap.docs.map((d) => ({ id: d.id, ...(d.data() as AdminOrderMetric) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'adminOrderMetrics')
    );
    const unsubCosts = onSnapshot(
      collection(db, 'adminProductCosts'),
      (snap) => {
        const map = new Map<number, AdminProductCost>();
        for (const d of snap.docs) {
          const data = d.data() as AdminProductCost;
          if (Number.isInteger(data.productId) && data.productId > 0) {
            map.set(data.productId, { id: d.id, ...data });
          }
        }
        setAdminProductCosts(map);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'adminProductCosts')
    );
    const unsubLogs = onSnapshot(
      query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(150)),
      (snap) => setActivityLogs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as ActivityLog) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'activityLogs')
    );
    return () => {
      unsubUsers();
      unsubWallets();
      unsubAllTx();
      unsubOrders();
      unsubDeposits();
      unsubTickets();
      unsubMetrics();
      unsubCosts();
      unsubLogs();
    };
  }, [authReady, uid, isAdmin]);

  // Health & public exchange rate
  const refreshHealth = useCallback(async () => {
    try {
      const h = await apiClient.health();
      setKeyConfigured(h.keyConfigured);
    } catch {
      setKeyConfigured(false);
    }
  }, []);

  const refreshRate = useCallback(async () => {
    try {
      const r = await apiClient.rate();
      if (r && Number.isFinite(Number(r.usdt_vnd))) {
        setRate({
          success: Boolean(r.success),
          usdt_vnd: Number(r.usdt_vnd),
          description: r.description || `1 USDT = ${Number(r.usdt_vnd).toLocaleString('en-US')} VND`,
        });
      }
    } catch {
      // keep existing rate on transient failure
    }
  }, []);

  const refreshNprRate = useCallback(async () => {
    try {
      const r = await apiClient.nprRate();
      if (r && Number.isFinite(Number(r.usd_npr)) && Number(r.usd_npr) > 0) {
        setNprRate(Number(r.usd_npr));
        if (r.updated_at) setNprRateUpdatedAt(r.updated_at);
      }
    } catch {
      // keep existing NPR rate on transient failure
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
    void refreshRate();
    void refreshNprRate();
    const timer = window.setInterval(() => {
      void refreshRate();
    }, 60_000);
    const nprTimer = window.setInterval(() => {
      void refreshNprRate();
    }, 60 * 60 * 1000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(nprTimer);
    };
  }, [refreshHealth, refreshRate, refreshNprRate]);

  const refreshSuppliers = useCallback(async () => {
    if (!auth.currentUser || !isAdmin) return;
    setAdminSuppliersLoading(true);
    try {
      const res = await apiClient.adminGetSuppliers();
      if (Array.isArray(res.suppliers)) {
        setAdminSuppliers(res.suppliers);
        setAdminTotalSupplierBalanceUsdt(Number(res.totalBalanceUsdt || 0));
      }
    } catch {
      // keep existing supplier state on transient failure
    } finally {
      setAdminSuppliersLoading(false);
    }
  }, [isAdmin]);

  // Supplier balance fetch (ADMIN ONLY — clients never call this!)
  const refreshBalance = useCallback(async () => {
    if (!auth.currentUser || !isAdmin) return;
    setBalanceLoading(true);
    setBalanceError(null);
    try {
      const data = await apiClient.balance();
      setBalance(data);
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError('Failed to fetch supplier balance.', 500);
      setBalanceError(apiErr);
      if (apiErr.keyMissing) setKeyConfigured(false);
    } finally {
      setBalanceLoading(false);
    }
  }, [isAdmin]);

  const refreshProducts = useCallback(async () => {
    setProductsLoading(true);
    setProductsError(null);
    try {
      if (auth.currentUser) {
        const list = await apiClient.products();
        setProducts(list);
      } else {
        const res = await apiClient.storeProducts();
        setProducts(res.products);
        if (res.nprRate > 0) setNprRate(res.nprRate);
      }
      setKeyConfigured(true);
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError('Failed to fetch products.', 500);
      setProductsError(apiErr);
      if (apiErr.keyMissing) setKeyConfigured(false);
    } finally {
      setProductsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    void refreshProducts();
    if (uid && isAdmin) {
      void refreshBalance();
      void refreshSuppliers();
    }
  }, [authReady, uid, isAdmin, refreshBalance, refreshProducts, refreshSuppliers]);

  // Real-time price sync: re-fetch retail prices automatically whenever admin updates overrides or global markup
  const pricingSignature = useMemo(() => {
    const overridesPart = Array.from(productOverrides.values())
      .sort((a, b) => a.productId - b.productId)
      .map(
        (o) =>
          `${o.productId}:${o.enabled ? 1 : 0}:${o.pricingMode}:${o.fixedPriceUsdtCents}:${o.markupPercent}:${o.customName}:${o.customCategory}`
      )
      .join('|');
    return `${config.markupUsd}:${config.markupPercent}#${overridesPart}`;
  }, [config.markupUsd, config.markupPercent, productOverrides]);

  const prevPricingSigRef = useRef<string | null>(null);
  useEffect(() => {
    if (!authReady) return;
    if (prevPricingSigRef.current === null) {
      prevPricingSigRef.current = pricingSignature;
      return;
    }
    if (prevPricingSigRef.current !== pricingSignature) {
      prevPricingSigRef.current = pricingSignature;
      void refreshProducts();
    }
  }, [authReady, pricingSignature, refreshProducts]);

  // Pull server-side reseller ledger entries (actual supplier cost / profit / failed refunds) into Firestore /adminOrderMetrics
  const syncResellerLedger = useCallback(async (): Promise<number> => {
    if (!auth.currentUser || !isAdmin) return 0;
    try {
      const res = await apiClient.adminGetResellerLedger();
      if (!res.entries.length) return 0;
      const syncedIds: string[] = [];
      for (const entry of res.entries) {
        const safeId = sanitizeId(entry.orderId);
        await setDoc(doc(db, 'adminOrderMetrics', safeId), {
          orderId: safeId,
          ownerId: entry.ownerId,
          productId: entry.productId,
          productTitle: entry.productTitle.slice(0, 200),
          quantity: entry.quantity,
          sellingPriceCents: entry.sellingPriceCents,
          supplierCostCents: entry.supplierCostCents,
          profitCents: entry.profitCents,
          refundedCents: 0,
          supplierOrderId: (entry.supplierOrderId || '').slice(0, 128),
          refundStatus: entry.refundStatus,
          status: entry.status,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        syncedIds.push(entry.orderId);
      }
      if (syncedIds.length > 0) {
        await apiClient.adminAckResellerLedger(syncedIds);
      }
      return syncedIds.length;
    } catch {
      return 0;
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!authReady || !uid || !isAdmin) return;
    void syncResellerLedger();
    const timer = window.setInterval(() => {
      void syncResellerLedger();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [authReady, uid, isAdmin, syncResellerLedger]);

  const signIn = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      pushToast({ tone: 'success', title: 'Signed in successfully' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to complete sign in.';
      if (!message.includes('popup-closed-by-user')) {
        pushToast({ tone: 'error', title: 'Sign in failed', detail: message });
      }
    }
  }, [pushToast]);

  const logOut = useCallback(async () => {
    await signOut(auth);
    pushToast({ tone: 'info', title: 'Signed out' });
  }, [pushToast]);

  const logActivity = useCallback(
    async (action: string, summary: string, category: ActivityLog['category']) => {
      const currentUid = auth.currentUser?.uid;
      if (!currentUid) return;
      try {
        await addDoc(collection(db, 'activityLogs'), {
          actorId: currentUid,
          action: action.slice(0, 80),
          summary: summary.slice(0, 300),
          category,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking audit log write
      }
    },
    []
  );

  // ---------- Automated Client Wallet Purchase Workflow ----------
  const purchaseWithWallet = useCallback(
    async ({
      product,
      quantity,
      idempotencyKey,
      email,
      emails,
    }: {
      product: ShopProduct;
      quantity: number;
      idempotencyKey: string;
      email?: string;
      emails?: string[];
    }): Promise<{ orderId: string; result: ClientPurchaseResponse }> => {
      const currentUid = auth.currentUser?.uid;
      if (!currentUid) throw new Error('Please sign in to make a purchase.');

      // 1. Server pre-flight: checks stock, enabled status, authoritative retail price & supplier capacity BEFORE touching wallet
      const preflight = await apiClient.clientPreflight(product.id, quantity);
      if (!preflight.success || preflight.totalSellingCents <= 0) {
        throw new Error(preflight.error || 'Product is currently unavailable.');
      }

      const costCents = Math.round(preflight.totalSellingCents);
      const safeKey = sanitizeId(idempotencyKey);
      const orderRef = doc(collection(db, 'orders'));
      const txRef = doc(collection(db, 'walletTransactions'));
      const walletRef = doc(db, 'clientWallets', currentUid);
      const userRef = doc(db, 'users', currentUid);

      // 2. Atomic Firestore transaction: verify balance >= costCents, deduct wallet, write immutable ledger entry & pending order
      await runTransaction(db, async (tx) => {
        const wSnap = await tx.get(walletRef);
        const currentBal = wSnap.exists() ? Number(wSnap.data().balanceCents || 0) : 0;
        const totalCredited = wSnap.exists() ? Number(wSnap.data().totalCreditedCents || 0) : 0;
        const totalSpent = wSnap.exists() ? Number(wSnap.data().totalSpentCents || 0) : 0;
        const totalRefunded = wSnap.exists() ? Number(wSnap.data().totalRefundedCents || 0) : 0;

        if (!wSnap.exists() || currentBal < costCents) {
          throw new Error(
            `Insufficient wallet balance. Available: ${formatCents(currentBal)}, Required: ${formatCents(costCents)}. Ask your administrator to top up your wallet.`
          );
        }

        const nextBal = currentBal - costCents;
        tx.update(walletRef, {
          balanceCents: nextBal,
          totalCreditedCents: totalCredited,
          totalSpentCents: totalSpent + costCents,
          totalRefundedCents: totalRefunded,
          currency: 'usdt',
          updatedAt: serverTimestamp(),
          updatedBy: currentUid,
        });

        tx.set(txRef, {
          ownerId: currentUid,
          actorId: currentUid,
          type: 'product_purchase',
          amountCents: costCents,
          balanceBeforeCents: currentBal,
          balanceAfterCents: nextBal,
          orderId: orderRef.id,
          note: `Purchase: ${preflight.name} × ${quantity}`.slice(0, 300),
          createdAt: serverTimestamp(),
        });

        tx.set(orderRef, {
          ownerId: currentUid,
          kind: 'product',
          referenceId: safeKey,
          title: preflight.name.slice(0, 200),
          quantity,
          bonus: preflight.bonus || 0,
          totalItems: quantity + (preflight.bonus || 0),
          totalPrice: Number((costCents / 100).toFixed(2)),
          currency: 'usdt',
          status: 'pending',
          items: [],
          note: 'Fulfilling automatically with supplier…',
          sellingPriceCents: costCents,
          idempotencyKey: safeKey,
          supplierOrderId: '',
          paymentSource: 'wallet',
          refunded: false,
          refundedCents: 0,
          productId: product.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.update(userRef, {
          totalOrders: increment(1),
          updatedAt: serverTimestamp(),
        });
      });

      const activationNote =
        emails && emails.length > 0
          ? `Activation emails: ${emails.join(', ')}`
          : email
            ? `Activation email: ${email}`
            : 'Fulfilling automatically with supplier…';

      // 3. Call server fulfillment route (idempotent, verifies paid amount vs server retail price, places supplier order)
      let result: ClientPurchaseResponse;
      try {
        result = await apiClient.clientPurchase({
          orderId: orderRef.id,
          product_id: product.id,
          quantity,
          idempotencyKey: safeKey,
          email: email || undefined,
          emails: emails && emails.length > 0 ? emails : undefined,
        });
      } catch (err) {
        const apiErr = err instanceof ApiError ? err : null;
        const status =
          apiErr?.payload?.status === 'needs_check'
            ? 'needs_check'
            : apiErr?.payload?.status === 'failed'
              ? 'failed'
              : 'needs_check';
        const message = err instanceof Error ? err.message : 'Order fulfillment encountered an issue.';
        await updateDoc(orderRef, {
          status,
          note: message.slice(0, 500),
          updatedAt: serverTimestamp(),
        });
        await logActivity(
          status === 'failed' ? 'client.order.failed' : 'client.order.needs_check',
          `${preflight.name} × ${quantity} (${formatCents(costCents)}): ${message}`,
          'order'
        );
        return {
          orderId: orderRef.id,
          result: {
            success: false,
            status,
            refundQueued: status === 'failed',
            error: message,
          },
        };
      }

      // 4. Persist final delivery state to Firestore order
      if (result.success && result.status === 'done') {
        const items = (result.items || []).slice(0, 100).map((s) => String(s).slice(0, 500));
        const instr = result.activationInstructions?.length
          ? ` · ${result.activationInstructions.join(' | ')}`
          : '';
        await updateDoc(orderRef, {
          status: 'done',
          items,
          supplierOrderId: (result.supplierOrderId || result.order?.order_group || '').slice(0, 128),
          note: `Delivered automatically.${instr}`.slice(0, 500),
          updatedAt: serverTimestamp(),
        });
        await logActivity(
          'client.order.done',
          `Delivered ${preflight.name} × ${quantity} (${formatCents(costCents)})`,
          'order'
        );
      } else if (result.success && result.status === 'processing') {
        const instr = result.activationInstructions?.length
          ? ` · ${result.activationInstructions.join(' | ')}`
          : '';
        await updateDoc(orderRef, {
          status: 'processing',
          supplierOrderId: (result.supplierOrderId || result.order?.order_group || '').slice(0, 128),
          note: `Awaiting email activation (${activationNote})${instr}`.slice(0, 500),
          updatedAt: serverTimestamp(),
        });
        await logActivity(
          'client.order.processing',
          `Queued activation order ${preflight.name} × ${quantity} (${formatCents(costCents)})`,
          'order'
        );
      } else {
        await updateDoc(orderRef, {
          status: result.status === 'needs_check' ? 'needs_check' : 'failed',
          note: (result.error || 'Awaiting verification.').slice(0, 500),
          updatedAt: serverTimestamp(),
        });
      }

      if (isAdmin) {
        void syncResellerLedger();
        void refreshBalance();
        void refreshSuppliers();
      }
      return { orderId: orderRef.id, result };
    },
    [isAdmin, logActivity, refreshBalance, refreshSuppliers, syncResellerLedger]
  );

  // ---------- Admin Atomic Wallet Credit / Debit / Refund / Adjustment ----------
  const adminAdjustWallet = useCallback(
    async ({
      targetUid,
      type,
      amountCents,
      note,
      orderId = '',
    }: {
      targetUid: string;
      type: Extract<WalletTxType, 'admin_credit' | 'admin_debit' | 'refund' | 'adjustment'>;
      amountCents: number;
      note: string;
      orderId?: string;
    }): Promise<{ beforeCents: number; afterCents: number }> => {
      const actorUid = auth.currentUser?.uid;
      if (!actorUid || !isAdmin) throw new Error('Administrator access required.');
      const cents = Math.round(amountCents);
      if (!Number.isInteger(cents) || cents <= 0 || cents > 100_000_000) {
        throw new Error('Amount must be between $0.01 and $1,000,000.00.');
      }

      const walletRef = doc(db, 'clientWallets', targetUid);
      const txRef = doc(collection(db, 'walletTransactions'));
      const isCredit = type === 'admin_credit' || type === 'refund';

      const outcome = await runTransaction(db, async (tx) => {
        const snap = await tx.get(walletRef);
        const beforeCents = snap.exists() ? Number(snap.data().balanceCents || 0) : 0;
        const credited = snap.exists() ? Number(snap.data().totalCreditedCents || 0) : 0;
        const spent = snap.exists() ? Number(snap.data().totalSpentCents || 0) : 0;
        const refunded = snap.exists() ? Number(snap.data().totalRefundedCents || 0) : 0;

        const afterCents = isCredit ? beforeCents + cents : beforeCents - cents;
        if (afterCents < 0) {
          throw new Error(
            `Cannot deduct ${formatCents(cents)}. Client balance is only ${formatCents(beforeCents)}.`
          );
        }

        const nextWallet = {
          uid: targetUid,
          balanceCents: afterCents,
          totalCreditedCents: type === 'admin_credit' ? credited + cents : credited,
          totalSpentCents: spent,
          totalRefundedCents: type === 'refund' ? refunded + cents : refunded,
          currency: 'usdt',
          updatedAt: serverTimestamp(),
          updatedBy: actorUid,
        };
        if (snap.exists()) tx.update(walletRef, nextWallet);
        else tx.set(walletRef, nextWallet);

        tx.set(txRef, {
          ownerId: targetUid,
          actorId: actorUid,
          type,
          amountCents: cents,
          balanceBeforeCents: beforeCents,
          balanceAfterCents: afterCents,
          orderId: orderId.slice(0, 128),
          note: (note || `${type.replace('_', ' ')}`).slice(0, 300),
          createdAt: serverTimestamp(),
        });

        return { beforeCents, afterCents };
      });

      await logActivity(
        `wallet.${type}`,
        `${isCredit ? 'Credited' : 'Debited'} ${formatCents(cents)} on ${targetUid.slice(0, 8)} (${formatCents(outcome.beforeCents)} → ${formatCents(outcome.afterCents)})${note ? ` · ${note}` : ''}`,
        'wallet'
      );
      return outcome;
    },
    [isAdmin, logActivity]
  );

  // ---------- Admin 1-Click Order Refund ----------
  const adminRefundOrder = useCallback(
    async (order: OrderRecord, reason = 'Order refunded by administrator') => {
      const actorUid = auth.currentUser?.uid;
      if (!actorUid || !isAdmin || !order.id) throw new Error('Administrator access required.');
      if (order.refunded) throw new Error('This order has already been refunded.');
      const refundCents = Math.round(
        order.sellingPriceCents ?? (order.currency === 'usdt' ? order.totalPrice * 100 : 0)
      );
      if (refundCents <= 0) throw new Error('No refundable USD wallet amount found on this order.');

      const walletRef = doc(db, 'clientWallets', order.ownerId);
      const txRef = doc(collection(db, 'walletTransactions'));
      const orderRef = doc(db, 'orders', order.id);
      const metricRef = doc(db, 'adminOrderMetrics', sanitizeId(order.id));

      await runTransaction(db, async (tx) => {
        const wSnap = await tx.get(walletRef);
        const oSnap = await tx.get(orderRef);
        const mSnap = await tx.get(metricRef);
        if (!oSnap.exists()) throw new Error('Order record not found.');
        if (oSnap.data().refunded === true) throw new Error('Order already refunded.');

        const beforeCents = wSnap.exists() ? Number(wSnap.data().balanceCents || 0) : 0;
        const afterCents = beforeCents + refundCents;
        const walletPayload = {
          uid: order.ownerId,
          balanceCents: afterCents,
          totalCreditedCents: wSnap.exists() ? Number(wSnap.data().totalCreditedCents || 0) : 0,
          totalSpentCents: wSnap.exists() ? Number(wSnap.data().totalSpentCents || 0) : 0,
          totalRefundedCents: (wSnap.exists() ? Number(wSnap.data().totalRefundedCents || 0) : 0) + refundCents,
          currency: 'usdt',
          updatedAt: serverTimestamp(),
          updatedBy: actorUid,
        };
        if (wSnap.exists()) tx.update(walletRef, walletPayload);
        else tx.set(walletRef, walletPayload);

        tx.set(txRef, {
          ownerId: order.ownerId,
          actorId: actorUid,
          type: 'refund',
          amountCents: refundCents,
          balanceBeforeCents: beforeCents,
          balanceAfterCents: afterCents,
          orderId: order.id!,
          note: `Refund for ${order.title}: ${reason}`.slice(0, 300),
          createdAt: serverTimestamp(),
        });

        tx.update(orderRef, {
          status: 'refunded',
          refunded: true,
          refundedCents: refundCents,
          note: reason.slice(0, 500),
          updatedAt: serverTimestamp(),
        });

        if (mSnap.exists()) {
          tx.update(metricRef, {
            refundStatus: 'refunded',
            refundedCents: refundCents,
            profitCents: -Number(mSnap.data().supplierCostCents || 0),
            status: 'refunded',
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(metricRef, {
            orderId: sanitizeId(order.id!),
            ownerId: order.ownerId,
            productId: Number(order.productId || 0),
            productTitle: order.title.slice(0, 200),
            quantity: order.quantity,
            sellingPriceCents: refundCents,
            supplierCostCents: 0,
            profitCents: 0,
            refundedCents: refundCents,
            supplierOrderId: (order.supplierOrderId || '').slice(0, 128),
            refundStatus: 'refunded',
            status: 'refunded',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });

      await logActivity(
        'order.refunded',
        `Refunded ${formatCents(refundCents)} to ${order.ownerId.slice(0, 8)} for ${order.title}`,
        'wallet'
      );
    },
    [isAdmin, logActivity]
  );

  // ---------- Support Tickets ----------
  const createSupportTicket = useCallback(
    async ({
      subject,
      category,
      orderRef,
      message,
    }: {
      subject: string;
      category: SupportTicket['category'];
      orderRef: string;
      message: string;
    }) => {
      const currentUid = auth.currentUser?.uid;
      if (!currentUid) return null;
      try {
        const ref = await addDoc(collection(db, 'supportTickets'), {
          ownerId: currentUid,
          subject: subject.trim().slice(0, 140),
          category,
          orderRef: orderRef.trim().slice(0, 128),
          message: message.trim().slice(0, 1500),
          status: 'open',
          adminReply: '',
          repliedBy: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logActivity('support.created', `New ticket: ${subject.trim().slice(0, 80)}`, 'support');
        return ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'supportTickets');
      }
    },
    [logActivity]
  );

  const closeSupportTicket = useCallback(async (ticketId: string) => {
    try {
      await updateDoc(doc(db, 'supportTickets', ticketId), {
        status: 'closed',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `supportTickets/${ticketId}`);
    }
  }, []);

  const adminReplyTicket = useCallback(
    async (ticketId: string, status: SupportTicket['status'], adminReply: string) => {
      const actorUid = auth.currentUser?.uid;
      if (!actorUid || !isAdmin) return;
      try {
        await updateDoc(doc(db, 'supportTickets', ticketId), {
          status,
          adminReply: adminReply.trim().slice(0, 1500),
          repliedBy: actorUid,
          updatedAt: serverTimestamp(),
        });
        await logActivity('support.replied', `Updated ticket ${ticketId.slice(0, 8)} → ${status}`, 'support');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `supportTickets/${ticketId}`);
      }
    },
    [isAdmin, logActivity]
  );

  const recordOrder = useCallback(
    async (data: Omit<OrderRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      const currentUid = auth.currentUser?.uid;
      if (!currentUid) return null;
      const payload = {
        ownerId: currentUid,
        kind: data.kind,
        referenceId: sanitizeId(data.referenceId),
        title: data.title.slice(0, 200),
        quantity: Number.isFinite(data.quantity) ? data.quantity : 1,
        bonus: Number.isFinite(data.bonus) ? data.bonus : 0,
        totalItems: Number.isFinite(data.totalItems) ? data.totalItems : 1,
        totalPrice: Number.isFinite(data.totalPrice) ? data.totalPrice : 0,
        currency: data.currency,
        status: data.status,
        items: (data.items || []).slice(0, 100).map((s) => String(s).slice(0, 500)),
        note: (data.note || '').slice(0, 500),
        paymentSource: data.paymentSource || 'supplier_direct',
        refunded: false,
        refundedCents: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        const ref = await addDoc(collection(db, 'orders'), payload);
        await updateDoc(doc(db, 'users', currentUid), {
          totalOrders: increment(1),
          updatedAt: serverTimestamp(),
        });
        return ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'orders');
      }
    },
    []
  );

  const updateOrderStatus = useCallback(
    async (orderId: string, status: OrderRecord['status'], extra?: { items?: string[]; note?: string }) => {
      const path = `orders/${orderId}`;
      try {
        const patch: Record<string, unknown> = {
          status,
          updatedAt: serverTimestamp(),
        };
        if (extra?.items) {
          patch.items = extra.items.slice(0, 100).map((s) => String(s).slice(0, 500));
        }
        if (extra?.note !== undefined) {
          patch.note = extra.note.slice(0, 500);
        }
        await updateDoc(doc(db, 'orders', orderId), patch);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    []
  );

  const recordDeposit = useCallback(
    async (data: Omit<DepositRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      const currentUid = auth.currentUser?.uid;
      if (!currentUid) return null;
      const payload = {
        ownerId: currentUid,
        paymentCode: sanitizeId(data.paymentCode),
        amountUsdt: Number.isFinite(data.amountUsdt) ? data.amountUsdt : 0,
        exactAmountUsdt: Number.isFinite(data.exactAmountUsdt) ? data.exactAmountUsdt : 0,
        amountVndEquivalent: Number.isFinite(data.amountVndEquivalent) ? data.amountVndEquivalent : 0,
        walletAddress: (data.walletAddress || '').slice(0, 200),
        network: (data.network || 'BEP20').slice(0, 40),
        expiresInMinutes: Number.isFinite(data.expiresInMinutes) ? data.expiresInMinutes : 10,
        status: data.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        const ref = await addDoc(collection(db, 'deposits'), payload);
        return ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'deposits');
      }
    },
    []
  );

  const updateDepositStatus = useCallback(async (depositId: string, status: DepositRecord['status']) => {
    const path = `deposits/${depositId}`;
    try {
      await updateDoc(doc(db, 'deposits', depositId), {
        status,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      authReady,
      profile,
      isAdmin,
      signIn,
      logOut,
      theme,
      toggleTheme,
      currency,
      setCurrency,
      displayCurrency,
      setDisplayCurrency,
      config,
      keyConfigured,
      rate,
      nprRate,
      nprRateUpdatedAt,
      refreshHealth,
      refreshRate,
      refreshNprRate,
      balance,
      balanceLoading,
      balanceError,
      refreshBalance,
      products,
      productsLoading,
      productsError,
      refreshProducts,
      myWallet,
      myWalletTransactions,
      myOrders,
      myDeposits,
      myTickets,
      productOverrides,
      purchaseWithWallet,
      createSupportTicket,
      closeSupportTicket,
      recordOrder,
      updateOrderStatus,
      recordDeposit,
      updateDepositStatus,
      logActivity,
      allUsers,
      allWallets,
      allWalletTransactions,
      allOrders,
      allDeposits,
      allTickets,
      adminOrderMetrics,
      adminProductCosts,
      activityLogs,
      adminAdjustWallet,
      adminRefundOrder,
      adminReplyTicket,
      syncResellerLedger,
      adminSuppliers,
      adminSuppliersLoading,
      adminTotalSupplierBalanceUsdt,
      refreshSuppliers,
      toasts,
      pushToast,
      dismissToast,
    }),
    [
      user,
      authReady,
      profile,
      isAdmin,
      signIn,
      logOut,
      theme,
      toggleTheme,
      currency,
      displayCurrency,
      setDisplayCurrency,
      config,
      keyConfigured,
      rate,
      nprRate,
      nprRateUpdatedAt,
      refreshHealth,
      refreshRate,
      refreshNprRate,
      balance,
      balanceLoading,
      balanceError,
      refreshBalance,
      products,
      productsLoading,
      productsError,
      refreshProducts,
      myWallet,
      myWalletTransactions,
      myOrders,
      myDeposits,
      myTickets,
      productOverrides,
      purchaseWithWallet,
      createSupportTicket,
      closeSupportTicket,
      recordOrder,
      updateOrderStatus,
      recordDeposit,
      updateDepositStatus,
      logActivity,
      allUsers,
      allWallets,
      allWalletTransactions,
      allOrders,
      allDeposits,
      allTickets,
      adminOrderMetrics,
      adminProductCosts,
      activityLogs,
      adminAdjustWallet,
      adminRefundOrder,
      adminReplyTicket,
      syncResellerLedger,
      adminSuppliers,
      adminSuppliersLoading,
      adminTotalSupplierBalanceUsdt,
      refreshSuppliers,
      toasts,
      pushToast,
      dismissToast,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider.');
  }
  return ctx;
}
