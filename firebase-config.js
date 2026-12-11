// ============================================
// K.Zone 日韓代購 - Firebase 設定與共用工具
// ============================================

const firebaseConfig = {
  apiKey: "AIzaSyCwxH9eSLbwFRgITQjYoAzuZEKifgSJqIA",
  authDomain: "proxy-tool-6302c.firebaseapp.com",
  projectId: "proxy-tool-6302c",
  storageBucket: "proxy-tool-6302c.firebasestorage.app",
  messagingSenderId: "656458228261",
  appId: "1:656458228261:web:fd782aa43804cf071d95cc",
  measurementId: "G-7J5SZ5XV2X"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();

// ============================================
// Firestore 集合名稱（全部獨立於原本的 proxy 集合，絕不互相影響）
// ============================================
const COL = {
  PRODUCTS: 'kzone_products',
  CATEGORIES: 'kzone_categories',
  TAGS: 'kzone_tags',
  ORDERS: 'kzone_orders',
  SETTINGS: 'kzone_settings',
  IMPORTED_IDS: 'kzone_imported_ids', // 記錄已從舊系統匯入過的商品 id，避免重複匯入
  COUPONS: 'kzone_coupons', // 優惠碼（代碼本身當作 doc id，方便直接用代碼查詢）
  // 結帳失敗紀錄：客人有下單動作但沒能成立訂單時寫在這裡，後台訂單頁最下方會列出來，
  // 才不會像以前那樣「客人下單失敗，店家完全不知道」（曾經因此漏掉一整筆真實訂單）
  FAILED_ORDERS: 'kzone_failed_orders',
  // 預購採購進度：記錄每個「商品+款式」已經採買了幾件。
  // 需求量不存在這裡（那是從未出貨的預購訂單即時算出來的），這裡只存店家手動輸入的已採購數量
  PURCHASES: 'kzone_purchases'
};

// ============================================
// 預設資料（第一次啟用時，如果 Firestore 是空的，會自動寫入這些預設值）
// ============================================
const DEFAULT_CATEGORIES = [
  { id: 'cat_1', name: '樂園', order: 1 },
  { id: 'cat_2', name: '濟州島', order: 2 },
  { id: 'cat_3', name: '快閃店', order: 3 },
  { id: 'cat_4', name: '電影快閃店', order: 4 },
  { id: 'cat_5', name: '網咖', order: 5 }
];

const DEFAULT_TAGS = [
  { id: 'tag_1', name: '菇菇寶貝', order: 1 },
  { id: 'tag_2', name: '皮卡啾', order: 2 },
  { id: 'tag_3', name: '石靈', order: 3 },
  { id: 'tag_4', name: '雪吉拉', order: 4 },
  { id: 'tag_5', name: '綠水靈', order: 5 },
  { id: 'tag_6', name: '人物角色', order: 6 },
  { id: 'tag_7', name: '怪物', order: 7 }
];

const DEFAULT_SETTINGS = {
  siteName: 'K.Zone 日韓代購',
  siteSubtitle: '你的專屬楓谷周邊補給所',
  marqueeText: '🍁 韓國空運直送・品質保證・限量現貨 ・ 滿NT$5,000免運費',
  heroTitle: '楓谷限定\n韓國直送',
  heroSubtitle: '最新周邊空運到台\n數量有限・先搶先贏！',
  heroImage: '', // 空字串 = 使用預設蘑菇插圖
  lineOfficialUrl: 'https://lin.ee/r11kJmF',
  lineOfficialId: '', // LINE 官方帳號的搜尋ID（例如 @aibou），給「按鈕點了沒反應」的客人手動搜尋加入用的備援
  lineCommunityUrl: 'https://line.me/ti/g2/M2vucvJ9fCdggxca09QagYGsOAM2ll58btnz1A',
  lineCommunityTitle: '【K.Zone】楓之谷🍁週邊補給站',
  lineCommunityText: '加入社群獲得第一手預購/到貨/現貨上架消息，群組還有優惠價喔!\n(除此之外平常很安靜不會打擾)',
  firstCartReminderText: '【購買需知】\n1. 預購的商品會幫您加入登記，提供清單確認\n2. 確認後需付訂金50%，會額外告知您金額/轉帳帳號\n3. 海外商品需空運，到貨時間為一到二星期，可以主動詢問官方小編\n4. 到貨後會通知您下單，尾款使用超商貨到付款，可以選擇7-11(運費38)/全家(運費35)寄出',
  watermarkText: 'k.zone.buying',
  adminPassword: '1qaz2wsx'
};

// ============================================
// 密碼雜湊工具（後台密碼不再明文存放）
// ============================================
async function sha256Hex(str) {
  const enc = new TextEncoder().encode(str);
  const buf = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
function looksLikeHash(str) {
  return typeof str === 'string' && /^[0-9a-f]{64}$/i.test(str);
}

// ============================================
// 共用工具函式
// ============================================

// 確保預設資料存在（只在集合是空的時候寫入，不會覆蓋已存在的資料）
// 只有後台需要跑這個。前台每次載入都跑的話，等於每位訪客都白白多花 3 次讀取
//（檢查分類、標籤、設定是否存在），但這些資料早就建好了，永遠不會是空的。
// 大連線時光是這一項就可能吃掉好幾千次額度。
async function ensureDefaultData() {
  try {
    const catSnap = await db.collection(COL.CATEGORIES).limit(1).get();
    if (catSnap.empty) {
      const batch = db.batch();
      DEFAULT_CATEGORIES.forEach(cat => {
        batch.set(db.collection(COL.CATEGORIES).doc(cat.id), cat);
      });
      await batch.commit();
    }

    const tagSnap = await db.collection(COL.TAGS).limit(1).get();
    if (tagSnap.empty) {
      const batch = db.batch();
      DEFAULT_TAGS.forEach(tag => {
        batch.set(db.collection(COL.TAGS).doc(tag.id), tag);
      });
      await batch.commit();
    }

    const settingsDoc = await db.collection(COL.SETTINGS).doc('main').get();
    if (!settingsDoc.exists) {
      const hashedPw = await sha256Hex(DEFAULT_SETTINGS.adminPassword);
      await db.collection(COL.SETTINGS).doc('main').set({ ...DEFAULT_SETTINGS, adminPassword: hashedPw });
    }
  } catch (err) {
    console.error('初始化預設資料失敗:', err);
  }
}

// 讀取網站設定
async function getSettings() {
  try {
    // 網站設定幾乎不會變，但每一頁都要用（站名、LINE 連結、行銷跑馬燈…），
    // 走快取可以省下大量重複讀取
    return await cachedFetch('settings', CACHE_TTL.SETTINGS, async () => {
      const doc = await db.collection(COL.SETTINGS).doc('main').get();
      return doc.exists ? { ...DEFAULT_SETTINGS, ...doc.data() } : DEFAULT_SETTINGS;
    });
  } catch (err) {
    console.error('讀取設定失敗:', err);
    return DEFAULT_SETTINGS;
  }
}

// 格式化金額
function formatPrice(num) {
  return 'NT$' + Number(num || 0).toLocaleString('zh-TW');
}

// 產生唯一 ID
function genId(prefix = 'id') {
  return prefix + '_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
}

// LocalStorage 購物車管理（購物車只需暫存在客人自己裝置上，不需要存進資料庫）
const CART_KEY = 'kzone_cart_v1';
// v2：改成只在「第一次加入預購商品」時才跳提醒，用新 key 避免沿用舊版「第一次加任何商品都算」的紀錄
const FIRST_CART_FLAG = 'kzone_first_preorder_cart_seen_v2';

function getCart() {
  try {
    const raw = localStorage.getItem(CART_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
}

function clearCart() {
  localStorage.removeItem(CART_KEY);
}

// ============================================
// 前台讀取快取
// ============================================
// 為什麼需要：Firestore 免費方案每天只有 5 萬次讀取，而前台每開一次商品列表頁，
// 就會把「全部商品 + 全部分類 + 全部標籤」整組重讀一遍。假設有 100 個商品，
// 一次瀏覽就是 110 次讀取，連線期間客人來回點幾頁就會把額度燒完，
// 額度一爆連結帳都會失敗（Firestore 會直接回傳 Quota exceeded）。
//
// 快取存在 sessionStorage：只在這個分頁的這次瀏覽有效，客人關掉重開就會拿到新資料，
// 也不會污染別人的裝置。庫存顯示可能會有幾分鐘的落差，但這是安全的——
// 真正的庫存把關在結帳時的交易裡（deductStockForOrder 會用當下最新資料再檢查一次），
// 不會因為看到舊庫存就超賣。
const CACHE_TTL = {
  PRODUCTS: 3 * 60 * 1000,   // 商品 3 分鐘：庫存會變，抓短一點
  TAXONOMY: 30 * 60 * 1000,  // 分類/標籤 30 分鐘：幾乎不會變
  SETTINGS: 30 * 60 * 1000,  // 網站設定 30 分鐘
  PRODUCT_DETAIL: 2 * 60 * 1000  // 單一商品詳情頁 2 分鐘：同一頁在這段時間內被重複打開（返回上一頁又點進來、
                                 // 爬蟲重複抓同一頁等等）不用重新讀一次，真正下單前 handleAddToCart 還是會強制重讀最新庫存
};

// 讀單一商品詳情用，跟目錄快照(fetchCatalog)分開存，key 是每個商品各自一組
async function fetchProductDetailCached(id) {
  return cachedFetch(`product_${id}`, CACHE_TTL.PRODUCT_DETAIL, async () => {
    const doc = await db.collection(COL.PRODUCTS).doc(id).get();
    return doc.exists ? { id: doc.id, ...doc.data() } : null;
  });
}

// 同一個 key 正在讀取中的請求，用來避免「同時呼叫三次就真的打三次資料庫」。
// 例如頁面初始化時同時要商品、分類、標籤，這三個都來自同一份目錄快照，
// 沒有這道處理的話快取還沒寫入就被呼叫三次，等於白白多花兩次讀取
const inFlightFetches = {};

async function cachedFetch(cacheKey, ttlMs, fetchFn) {
  const storageKey = `kzone_cache_${cacheKey}`;
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (raw) {
      const cached = JSON.parse(raw);
      if (Date.now() - cached.at < ttlMs) return cached.data;
    }
  } catch (e) {
    // sessionStorage 讀不到或內容壞掉時直接當作沒有快取，不要影響正常流程
  }

  if (inFlightFetches[cacheKey]) return inFlightFetches[cacheKey];

  inFlightFetches[cacheKey] = (async () => {
    try {
      return await fetchFn();
    } finally {
      delete inFlightFetches[cacheKey];
    }
  })();

  const data = await inFlightFetches[cacheKey];

  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ at: Date.now(), data }));
  } catch (e) {
    // 空間不足（例如商品很多、圖片網址很長）時就放棄快取，功能照常運作
  }
  return data;
}

// 清掉前台快取。後台改完商品/分類後可以呼叫，讓自己的瀏覽器立刻看到新資料
function clearStorefrontCache() {
  try {
    Object.keys(sessionStorage)
      .filter(k => k.startsWith('kzone_cache_'))
      .forEach(k => sessionStorage.removeItem(k));
  } catch (e) {
    // 清不掉也沒關係，快取本來就會自己過期
  }
}

// ---- 商品目錄快照（大連線的關鍵優化）----
// 問題：Firestore 是「每讀一筆文件算一次」，所以前台載入 150 個商品就是 150 次讀取。
// 快取只能省下同一位客人的重複瀏覽，救不了新訪客——大連線時每位新客人都要付這 150 次，
// 300 位新客人就把免費方案一天 5 萬次的額度用掉一半以上，額度一爆連結帳都會失敗。
//
// 解法：把「全部商品 + 分類 + 標籤」預先壓成「一份」文件。
// 前台只要讀這一份就好，等於 150 次變成 1 次（省超過 99%）。
// 這份快照由後台在商品/分類有異動時自動重建，所以內容跟資料庫是一致的。
//
// 安全機制：萬一快照不存在、壞掉或太舊，會自動退回原本的完整讀取，
// 頁面不會因此壞掉（只是那一次比較耗額度）。
const CATALOG_DOC = { collection: 'kzone_catalog', doc: 'main' };
const CATALOG_MAX_AGE = 24 * 60 * 60 * 1000; // 超過一天沒重建就當作可疑，改用完整讀取

// 快照裡只放「列表頁真正用得到」的欄位。
// 商品詳情頁本來就會單獨讀那一筆完整資料，所以推薦文、完整圖片陣列這些不用塞進來，
// 免得整份文件超過 Firestore 單一文件 1MB 的上限
function toCatalogProduct(p) {
  return {
    id: p.id,
    name: p.name || '',
    price: p.price ?? 0,
    salePrice: p.salePrice ?? null,
    previewOnly: !!p.previewOnly,
    images: (p.images && p.images.length > 0) ? [p.images[0]] : [], // 列表只會顯示封面
    video: p.video || null,
    styles: (p.styles || []).map(s => ({
      name: s.name, stock: s.stock ?? null, price: s.price ?? null, salePrice: s.salePrice ?? null, stockType: s.stockType || null
    })),
    stock: p.stock ?? null,
    stockType: p.stockType || 'instock',
    deliveryMethod: p.deliveryMethod || 'cvs',
    categoryIds: getProductCategoryIds(p),
    tagIds: p.tagIds || [],
    featured: !!p.featured,
    sortOrder: p.sortOrder ?? 9999,
    sortOrderByCategory: p.sortOrderByCategory || {},
    createdAt: p.createdAt || null, // 「最新上架」排序要用
    archived: false
  };
}

// 後台在商品/分類/標籤/排序有異動後呼叫，重建這份快照
async function rebuildCatalog() {
  const [prodSnap, catSnap, tagSnap] = await Promise.all([
    db.collection(COL.PRODUCTS).where('archived', '==', false).get(),
    db.collection(COL.CATEGORIES).orderBy('order').get(),
    db.collection(COL.TAGS).orderBy('order').get()
  ]);

  const payload = {
    products: prodSnap.docs.map(d => toCatalogProduct({ id: d.id, ...d.data() })),
    categories: catSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    tags: tagSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    generatedAt: firebase.firestore.FieldValue.serverTimestamp()
  };

  await db.collection(CATALOG_DOC.collection).doc(CATALOG_DOC.doc).set(payload);
  clearStorefrontCache();
  return payload.products.length;
}

// 前台讀取目錄：優先用快照（1 次讀取），不能用時才退回完整讀取
async function fetchCatalog() {
  return cachedFetch('catalog', CACHE_TTL.PRODUCTS, async () => {
    try {
      const doc = await db.collection(CATALOG_DOC.collection).doc(CATALOG_DOC.doc).get();
      if (doc.exists) {
        const data = doc.data();
        const generated = data.generatedAt?.toDate ? data.generatedAt.toDate().getTime() : 0;
        const fresh = generated && (Date.now() - generated < CATALOG_MAX_AGE);
        if (fresh && Array.isArray(data.products) && data.products.length > 0) {
          return { products: data.products, categories: data.categories || [], tags: data.tags || [] };
        }
      }
    } catch (e) {
      console.warn('讀取商品目錄快照失敗，改用完整讀取:', e);
    }

    // 退路：快照不存在／太舊／壞掉時，照原本的方式一筆一筆讀
    const [prodSnap, catSnap, tagSnap] = await Promise.all([
      db.collection(COL.PRODUCTS).where('archived', '==', false).get(),
      db.collection(COL.CATEGORIES).orderBy('order').get(),
      db.collection(COL.TAGS).orderBy('order').get()
    ]);
    return {
      products: prodSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      categories: catSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      tags: tagSnap.docs.map(d => ({ id: d.id, ...d.data() }))
    };
  });
}

// 前台共用的讀取函式：全部從同一份目錄快照取，不會重複讀取
async function fetchProductsCached() {
  return (await fetchCatalog()).products;
}

async function fetchCategoriesCached() {
  return (await fetchCatalog()).categories;
}

async function fetchTagsCached() {
  return (await fetchCatalog()).tags;
}

// 取得商品的所有來源分類ID（相容新格式 categoryIds 陣列與舊格式 categoryId 字串）
// 把各種形狀的「時間欄位」統一換算成毫秒數，取不到就回傳 null。
//
// ⚠ 這個函式是為了修一個很難發現的問題：
// 前台為了省 Firestore 讀取額度，會把商品目錄快取在瀏覽器的 sessionStorage 裡，
// 而存進去是用 JSON 格式。Firestore 的時間欄位（Timestamp）經過 JSON 轉換之後，
// 會變成單純的 { seconds, nanoseconds } 物件，.toDate() 這個方法就不見了。
// 結果就是：第一次開網頁正常，之後走快取時「最新上架」會變成空的、NEW 緞帶也消失，
// 因為判斷新品的程式碼找不到 .toDate() 就當作「沒有上架時間」。
// 所以這裡四種形狀都要能接受：Timestamp、JSON 還原後的物件、Date、以及時間字串/數字。
function getTimeMs(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().getTime();      // Firestore Timestamp
  if (typeof value.seconds === 'number') return value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1e6); // 走過 JSON 的 Timestamp
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const t = new Date(value).getTime();
    return isNaN(t) ? null : t;
  }
  return null;
}

function getProductCategoryIds(product) {
  if (product.categoryIds && Array.isArray(product.categoryIds)) {
    return product.categoryIds;
  }
  if (product.categoryId) return [product.categoryId];
  return [];
}

// ---- 分類的主從關係：沒有 parentId 的是主分類，有 parentId 的是掛在它底下的子分類 ----
// 只做兩層（主分類 → 子分類），不做更深的階層：階層一深，客人要點很多次才找得到東西，
// 後台整理起來也很容易亂掉。兩層對代購網站來說已經很夠用了

function isMainCategory(cat) {
  return !cat.parentId;
}

function getMainCategories(categories) {
  return (categories || []).filter(isMainCategory);
}

function getSubCategories(categories, parentId) {
  return (categories || []).filter(c => c.parentId === parentId);
}

// 點主分類時，底下所有子分類的商品也要一起列出來，
// 所以要把「這個分類本身 + 它的子分類」的 ID 全部收集起來
function getCategoryWithChildIds(categories, catId) {
  const ids = [catId];
  (categories || []).forEach(c => {
    if (c.parentId === catId) ids.push(c.id);
  });
  return ids;
}

// 這個商品算不算在某個分類底下（點主分類會連子分類的商品一起算進來）
function productInCategory(product, catId, categories) {
  const wanted = new Set(getCategoryWithChildIds(categories, catId));
  return getProductCategoryIds(product).some(id => wanted.has(id));
}

// 選到某個分類時，分類列下方那排子分類要顯示誰的孩子：
// 選主分類就顯示它自己的孩子；選子分類則顯示「兄弟姊妹」（也就是它爸爸的孩子），
// 這樣客人點進子分類之後還能直接切換到同層的其他子分類，不用先退回上一層
function getSubCategoryBarParentId(categories, catFilter) {
  const current = (categories || []).find(c => c.id === catFilter);
  if (!current) return null; // 全部／最新上架／現貨這種虛擬分類沒有子分類
  return current.parentId || current.id;
}

// 運費規則：滿5000免運，其他一律38元
// 宅配訂單（商品太大/太重需要宅配的）運費固定80元，不適用滿額免運規則
function calcShippingFee(orderTotal, hasHomeDelivery) {
  if (hasHomeDelivery) return 80;
  return orderTotal >= 5000 ? 0 : 38;
}

// ============================================
// 優惠碼
// ============================================

// 查詢並驗證優惠碼是否可用（代碼統一轉大寫比對，避免客人大小寫輸入不一致查不到）
// 回傳 { valid: true, coupon } 或 { valid: false, reason }
async function lookupCoupon(codeInput) {
  const code = (codeInput || '').trim().toUpperCase();
  if (!code) return { valid: false, reason: '請輸入優惠碼' };

  let doc;
  try {
    doc = await db.collection(COL.COUPONS).doc(code).get();
  } catch (e) {
    return { valid: false, reason: '查詢優惠碼失敗，請稍後再試' };
  }

  if (!doc.exists) return { valid: false, reason: '查無此優惠碼' };
  const coupon = { code: doc.id, ...doc.data() };

  if (coupon.active === false) return { valid: false, reason: '此優惠碼已停用' };

  const now = Date.now();
  if (coupon.startAt && now < coupon.startAt) return { valid: false, reason: '此優惠碼尚未開始，請稍後再試' };
  if (coupon.endAt && now > coupon.endAt) return { valid: false, reason: '此優惠碼已過期' };

  return { valid: true, coupon };
}

// 依優惠碼計算折扣金額：只折商品小計（subtotal），不折運費。
// 折扣金額不會超過小計本身（避免百分比算出來的數字或設定錯誤讓小計變負數）
function calcCouponDiscount(coupon, subtotal) {
  if (!coupon) return 0;
  let discount = 0;
  if (coupon.discountType === 'percent') {
    discount = Math.round(subtotal * (coupon.discountValue / 100));
  } else {
    discount = coupon.discountValue;
  }
  return Math.max(0, Math.min(discount, subtotal));
}

// 結帳前驗證購物車內所有商品的庫存是否仍然足夠
// 回傳 null 表示全部通過，回傳陣列表示有問題的商品說明
async function validateCartStock(cartItems) {
  const productIds = [...new Set(cartItems.map(i => i.productId))];
  const problems = [];

  for (const pid of productIds) {
    let freshData = null;
    try {
      const doc = await db.collection(COL.PRODUCTS).doc(pid).get();
      if (doc.exists) freshData = { id: doc.id, ...doc.data() };
    } catch (e) { continue; } // 讀取失敗不阻擋

    if (!freshData) continue;
    freshData.styles = normalizeStyles(freshData.styles);

    // 同一個款式可能在購物車裡佔了不只一行，要先把數量加總再比對庫存。
    // 逐行比對會漏掉超賣：剩2件、兩行各買2件時每行看起來都合法，卻總共要買4件。
    // 這裡的加總方式必須跟 deductStockForOrder 一致，否則會出現「預檢查放行、真正扣庫存時才失敗」
    const itemsForProduct = cartItems.filter(i => i.productId === pid);
    const mergedByStyle = {};
    for (const item of itemsForProduct) {
      const key = item.style || '';
      if (!mergedByStyle[key]) {
        mergedByStyle[key] = { name: item.name, style: item.style, qty: 0 };
      }
      mergedByStyle[key].qty += item.qty;
    }

    for (const item of Object.values(mergedByStyle)) {
      if (isStyleSoldOut(freshData, item.style)) {
        problems.push(`「${item.name}${item.style ? '（'+item.style+'）' : ''}」已售完`);
      } else {
        const available = getAvailableStock(freshData, item.style);
        if (available !== null && item.qty > available) {
          problems.push(`「${item.name}${item.style ? '（'+item.style+'）' : ''}」庫存剩 ${available} 件，但您訂購了 ${item.qty} 件`);
        }
      }
    }
  }
  return problems.length > 0 ? problems : null;
}

// 購物車裡存的是「加入當下」的價格。特價結束（或調價）後，客人瀏覽器裡的舊價格不會自動更新，
// 結帳就會用到過期價格。這裡用資料庫最新商品資料重算每一行的價格，回傳有變動的項目。
// 讀取失敗或商品已不存在時，該行維持原樣（不阻擋結帳）。
async function refreshCartPrices() {
  const cart = getCart();
  if (cart.length === 0) return [];
  const productIds = [...new Set(cart.map(i => i.productId))];
  const fresh = {};
  for (const pid of productIds) {
    try {
      const doc = await db.collection(COL.PRODUCTS).doc(pid).get();
      if (doc.exists) fresh[pid] = { id: doc.id, ...doc.data() };
    } catch (e) { /* 讀取失敗就沿用購物車內的價格 */ }
  }
  const changes = [];
  for (const item of cart) {
    const p = fresh[item.productId];
    if (!p) continue;
    const newPrice = getEffectivePrice(p, item.style || null).price;
    if (typeof newPrice === 'number' && !isNaN(newPrice) && newPrice !== Number(item.price)) {
      changes.push({ name: item.name, style: item.style, oldPrice: item.price, newPrice });
      item.price = newPrice;
    }
  }
  if (changes.length > 0) saveCart(cart);
  return changes;
}

function addToCart(item) {
  const cart = getCart();
  const existing = cart.find(c => c.productId === item.productId && c.style === item.style);
  if (existing) {
    existing.qty += item.qty;
  } else {
    cart.push(item);
  }
  saveCart(cart);
  return cart;
}

function removeFromCart(index) {
  const cart = getCart();
  cart.splice(index, 1);
  saveCart(cart);
  return cart;
}

function updateCartQty(index, qty) {
  const cart = getCart();
  if (cart[index]) {
    cart[index].qty = Math.max(1, qty);
  }
  saveCart(cart);
  return cart;
}

function getCartCount() {
  return getCart().reduce((sum, item) => sum + item.qty, 0);
}

function getCartTotal() {
  return getCart().reduce((sum, item) => sum + (item.price * item.qty), 0);
}

// 這個提醒只在客人「第一次把預購商品加入購物車」時跳出（現貨不會觸發），
// 所以旗標語意上是「有沒有看過預購提醒」，跟是否加過現貨無關
function hasSeenFirstCartReminder() {
  return localStorage.getItem(FIRST_CART_FLAG) === '1';
}

function markFirstCartReminderSeen() {
  localStorage.setItem(FIRST_CART_FLAG, '1');
}
