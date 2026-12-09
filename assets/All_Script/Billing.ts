import { native, sys } from 'cc';

/**
 * In-App Purchase facade (Cocos side).
 *
 * All product data and owned-purchase state are loaded & cached on the
 * Android side at app launch. Cocos never triggers a realtime store fetch:
 *   - Reads (isReady/getProducts/getProduct/isPurchased) are SYNC reflection
 *     calls that return Android's in-memory cache. Safe because they only read
 *     a cache (no network/disk on the bridge call).
 *   - purchase() is ASYNC (Promise) — the only flow that can't return inline.
 *
 * Pair with build-templates/.../com/cocos/game/BillingBridge.java.
 *
 * Usage:
 *   Billing.init();                       // once at startup
 *   if (Billing.isReady()) { ... }
 *   const list = Billing.getProducts();
 *   const owned = Billing.isPurchased('remove_ads');
 *   const res = await Billing.purchase('coins_100');  // res.success -> grant value
 */

/** JNI class path of the native bridge. Must match BillingBridge's package (com.inapp). */
const JAVA_CLASS = 'com/inapp/BillingBridge';
/** Native -> JS purchase-result push event (must match the Java side). */
const EV_ON_PURCHASE = 'billing.onPurchase';

/** Minimal product data surfaced to the game. */
export interface ProductInfo {
    id: string;
    title: string;
    /** Localized formatted price, e.g. "$0.99". */
    price: string;
    /** Price in micro-units (990000 = 0.99). */
    priceMicros: number;
    /** ISO 4217 currency code, e.g. "USD". */
    currency: string;
}

/** Result of a purchase attempt. */
export interface PurchaseResult {
    productId: string;
    success: boolean;
    /** Google BillingResponseCode (0 = OK). Local sentinels: -1 unavailable, -2 in-progress. */
    code: number;
    /** Purchase token (for receipts / server verification). Empty on failure. */
    token: string;
    orderId: string;
}

class BillingImpl {
    private _available: boolean;
    private _started = false;
    private _pending = new Map<string, { resolve: (r: PurchaseResult) => void; reject: (r: PurchaseResult) => void }>();
    private _listener: ((r: PurchaseResult) => void) | null = null;

    constructor() {
        this._available =
            sys.isNative &&
            sys.platform === sys.Platform.ANDROID &&
            !!(native as any)?.reflection;
    }

    /** True only on a native Android build with the JSB bridge present. */
    get available(): boolean {
        return this._available;
    }

    /**
     * Register the JS-side purchase-result listener. The native bridge itself
     * is bootstrapped from AppActivity.onCreate (BillingBridge.init(this)), so
     * connection + product/owned caching already happen at app launch. Call
     * this once early (e.g. in a startup component). No-op off-device.
     */
    init(): void {
        if (!this._available || this._started) return;
        this._started = true;
        // Async purchase results (and future unsolicited updates) arrive here.
        native.jsbBridgeWrapper.addNativeEventListener(EV_ON_PURCHASE, (arg: string) => this._onPurchase(arg));
    }

    /** True once Android has finished loading/caching products. Sync read. */
    isReady(): boolean {
        if (!this._available) return false;
        try {
            return native.reflection.callStaticMethod(JAVA_CLASS, 'isReady', '()Z');
        } catch (e) {
            console.error('[Billing] isReady failed:', e);
            return false;
        }
    }

    /**
     * Cached products for the requested ids only. Sync read from the Android
     * cache (Android returns just the matching subset). Unknown/not-yet-loaded
     * ids are simply omitted from the result.
     */
    getProducts(ids: string[]): ProductInfo[] {
        if (!this._available || !ids || ids.length === 0) return [];
        try {
            const json = native.reflection.callStaticMethod(
                JAVA_CLASS, 'getProducts', '(Ljava/lang/String;)Ljava/lang/String;', ids.join(','));
            return json ? (JSON.parse(json) as ProductInfo[]) : [];
        } catch (e) {
            console.error('[Billing] getProducts failed:', e);
            return [];
        }
    }

    /** Every cached product. Sync read from the Android cache. */
    getAllProducts(): ProductInfo[] {
        if (!this._available) return [];
        try {
            const json = native.reflection.callStaticMethod(JAVA_CLASS, 'getAllProducts', '()Ljava/lang/String;');
            return json ? (JSON.parse(json) as ProductInfo[]) : [];
        } catch (e) {
            console.error('[Billing] getAllProducts failed:', e);
            return [];
        }
    }

    /** A single cached product, or null if not found. Sync read. */
    getProduct(id: string): ProductInfo | null {
        if (!this._available) return null;
        try {
            const json = native.reflection.callStaticMethod(
                JAVA_CLASS, 'getProduct', '(Ljava/lang/String;)Ljava/lang/String;', id);
            return json ? (JSON.parse(json) as ProductInfo) : null;
        } catch (e) {
            console.error('[Billing] getProduct failed:', e);
            return null;
        }
    }

    /** Whether a non-consumable is already owned. Sync read from the Android cache. */
    isPurchased(id: string): boolean {
        if (!this._available) return false;
        try {
            return native.reflection.callStaticMethod(JAVA_CLASS, 'isPurchased', '(Ljava/lang/String;)Z', id);
        } catch (e) {
            console.error('[Billing] isPurchased failed:', e);
            return false;
        }
    }

    /**
     * Launch the purchase flow for one product. Async.
     * Resolves with the result on success; rejects with the result on
     * cancel/failure. Consumables are consumed on the Android side
     * automatically; just read `result.productId` and grant the value.
     */
    purchase(productId: string): Promise<PurchaseResult> {
        if (!this._available) {
            return Promise.reject(this._fail(productId, -1));
        }
        if (this._pending.has(productId)) {
            return Promise.reject(this._fail(productId, -2));
        }
        return new Promise<PurchaseResult>((resolve, reject) => {
            this._pending.set(productId, { resolve, reject });
            try {
                native.reflection.callStaticMethod(
                    JAVA_CLASS, 'purchaseProduct', '(Ljava/lang/String;)V', productId);
            } catch (e) {
                console.error('[Billing] purchase failed to launch:', e);
                this._pending.delete(productId);
                reject(this._fail(productId, -1));
            }
        });
    }

    /**
     * Optional global listener for purchase updates — fires for every result,
     * including unsolicited ones (e.g. a pending purchase completing later).
     * Reserved for future purchase-flow handling.
     */
    setPurchaseListener(cb: ((r: PurchaseResult) => void) | null): void {
        this._listener = cb;
    }

    private _onPurchase(arg: string): void {
        let r: PurchaseResult;
        try {
            r = JSON.parse(arg) as PurchaseResult;
        } catch (e) {
            console.error('[Billing] bad purchase payload:', arg, e);
            return;
        }
        this._listener?.(r);
        const pending = this._pending.get(r.productId);
        if (pending) {
            this._pending.delete(r.productId);
            r.success ? pending.resolve(r) : pending.reject(r);
        }
    }

    private _fail(productId: string, code: number): PurchaseResult {
        return { productId, success: false, code, token: '', orderId: '' };
    }
}

/** Singleton billing facade. */
export const Billing = new BillingImpl();
