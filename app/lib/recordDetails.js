// The extra details stored as JSON inside the consignor and item
// "notes" fields. Shared by the admin app and the seller page on the
// storefront, so both read and write exactly the same shape.

// Seller statuses for people who sign up on the store's "Sell with us" page.
// Consignors the store adds itself have no seller status.
export const SELLER_STATUSES = ['pending', 'approved', 'declined', 'blocked'];

// Item statuses used only for items sellers post themselves, before the
// store approves them. Approved items become normal "Available" items.
export const SUBMITTED = 'Submitted';
export const DECLINED = 'Declined';

// What sellers can tick for "What do you sell?" on the sign-up form.
export const SELL_CATEGORIES = ['Clothing', 'Shoes', 'Sports memorabilia', 'Collectibles', 'Accessories', 'Art', 'Music', 'Home & Kitchen', 'Books', 'Sports & Outdoors'];

// The sign-up answers that are not already consignor fields.
export const COVER_FOCUS = ['top', 'center', 'bottom'];
export const BANNER_THEMES = ['brand', 'ocean', 'berry', 'sunset', 'forest', 'night'];

export function cleanSellerApplication(value) {
  const source = value && typeof value === 'object' ? value : {};
  // Checked against the store's own category list when someone applies.
  const categories = Array.isArray(source.categories)
    ? source.categories.map((entry) => String(entry || '').trim().slice(0, 60)).filter(Boolean).slice(0, 50)
    : [];
  return {
    payoutEmail: String(source.payoutEmail || '').trim().slice(0, 200),
    categories: [...new Set(categories)],
    categoryNote: String(source.categoryNote || '').trim().slice(0, 300),
    link: String(source.link || '').trim().slice(0, 300),
    instagram: String(source.instagram || '').trim().slice(0, 300),
    facebook: String(source.facebook || '').trim().slice(0, 300),
    tiktok: String(source.tiktok || '').trim().slice(0, 300),
    youtube: String(source.youtube || '').trim().slice(0, 300),
    website: String(source.website || '').trim().slice(0, 300),
    x: String(source.x || '').trim().slice(0, 300),
    // The banner across the top of their shop page, like a Facebook or
    // YouTube cover: a photo, which part of it shows, and the colour shown
    // when there is no photo.
    coverUrl: /^https:\/\/\S+$/i.test(String(source.coverUrl || '')) ? String(source.coverUrl).slice(0, 500) : '',
    coverFocus: COVER_FOCUS.includes(source.coverFocus) ? source.coverFocus : 'center',
    bannerTheme: BANNER_THEMES.includes(source.bannerTheme) ? source.bannerTheme : 'brand',
    // Their public shop profile: a shop name, a few words about them and a
    // photo, shown on their page in the store.
    shopName: String(source.shopName || '').trim().slice(0, 60),
    // The end of their shop page link, and the ones it used to be (those
    // send people on to the current one).
    shopHandle: /^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(source.shopHandle || '')) ? String(source.shopHandle).slice(0, 50) : '',
    oldShopHandles: (Array.isArray(source.oldShopHandles) ? source.oldShopHandles : [])
      .map((entry) => String(entry || ''))
      .filter((entry) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(entry))
      .slice(0, 10),
    bio: String(source.bio || '').trim().slice(0, 600),
    photoUrl: /^https:\/\/\S+$/i.test(String(source.photoUrl || '')) ? String(source.photoUrl).slice(0, 500) : '',
    otherSites: (Array.isArray(source.otherSites) ? source.otherSites : [])
      .map((entry) => String(entry || '').trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 5),
    // Who buyers are dealing with, and this seller's own shipping and
    // returns policies: written here, or a link to where they keep them.
    sellerType: ['private', 'business'].includes(source.sellerType) ? source.sellerType : '',
    businessName: String(source.businessName || '').trim().slice(0, 120),
    shippingPolicy: String(source.shippingPolicy || '').trim().slice(0, 3000),
    shippingPolicyUrl: String(source.shippingPolicyUrl || '').trim().slice(0, 500),
    // Returns when a buyer changes their mind: yes or no, how many days
    // after delivery, and who pays to send it back.
    returnsAccepted: ['yes', 'no'].includes(source.returnsAccepted) ? source.returnsAccepted : '',
    returnsDays: Math.min(60, Math.max(0, Math.round(Number(source.returnsDays)) || 0)),
    returnsPaidBy: ['buyer', 'seller'].includes(source.returnsPaidBy) ? source.returnsPaidBy : '',
    returnsPolicy: String(source.returnsPolicy || '').trim().slice(0, 3000),
    returnsPolicyUrl: String(source.returnsPolicyUrl || '').trim().slice(0, 500),
    // Days this seller has to ship a sale. 0: the store's usual number.
    shipWithinDays: Math.min(30, Math.max(0, Math.round(Number(source.shipWithinDays)) || 0)),
    agreedAt: String(source.agreedAt || ''),
  };
}

export function shipDaysFor(consignor, program) {
  const application = consignor?.sellerApplication || consignor?.details?.sellerApplication;
  return application?.shipWithinDays || program?.shipWithinDays || 3;
}

const URL_PATTERN = /^https?:\/\/[^\s/]+\.[^\s]+$/i;

// Turns what a seller typed into a link: a full link, a bare web address,
// or (for Instagram and Facebook) a username. Returns '' if it isn't one.
// What a seller still has to fill in before buyers can buy from them. Each
// policy can be written out or be a link to where they already have it.
export const MIN_POLICY = 20;
export function missingSellerPolicies(value) {
  const application = cleanSellerApplication(value);
  const missing = [];
  if (!application.sellerType) missing.push('whether you sell as a private person or a business');
  if (application.sellerType === 'business' && !application.businessName) missing.push('your business name');
  if (application.shippingPolicy.length < MIN_POLICY && !toProfileLink('', application.shippingPolicyUrl)) {
    missing.push('your shipping policy (write it, or add a link to it)');
  }
  if (!application.returnsAccepted) missing.push('whether you take returns');
  if (application.returnsAccepted === 'yes') {
    if (!application.returnsDays) missing.push('how many days buyers have to return an item');
    if (!application.returnsPaidBy) missing.push('who pays for return shipping');
  }
  return missing;
}

// The seller's returns in one plain sentence, shown on their items.
export function returnsSummary(value) {
  const application = cleanSellerApplication(value);
  if (application.returnsAccepted === 'no') return "This seller doesn't take returns if you change your mind.";
  if (application.returnsAccepted !== 'yes' || !application.returnsDays) return '';
  const payer = { buyer: ' You pay for return shipping.', seller: ' The seller pays for return shipping.' }[application.returnsPaidBy] || '';
  return `This seller takes returns within ${application.returnsDays} days of delivery.${payer}`;
}

export function toProfileLink(kind, value) {
  let entry = String(value || '').trim();
  if (!entry) return '';
  // A bare username becomes a profile link. TikTok and YouTube profiles
  // keep the @ in the address.
  const hosts = { instagram: 'instagram.com/', facebook: 'facebook.com/', tiktok: 'tiktok.com/@', youtube: 'youtube.com/@', x: 'x.com/' };
  if (hosts[kind] && /^@?[A-Za-z0-9._-]+$/.test(entry) && !entry.includes(hosts[kind].split('/')[0]) && !/\.(com|ca|net|org)$/i.test(entry)) {
    entry = `https://${hosts[kind]}${entry.replace(/^@/, '')}`;
  }
  if (!/^https?:\/\//i.test(entry)) entry = `https://${entry}`;
  return URL_PATTERN.test(entry) ? entry : '';
}

// What a seller is asked about an item depends on what kind of thing it
// is, the way resale sites do it (Grailed, Poshmark, Depop, eBay).
// Each store category is one of these kinds.
export const ITEM_KINDS = [
  { id: 'clothing', label: 'Clothing' },
  { id: 'shoes', label: 'Shoes' },
  { id: 'memorabilia', label: 'Sports memorabilia' },
  { id: 'cards', label: 'Trading cards' },
  { id: 'art', label: 'Art' },
  { id: 'collectibles', label: 'Collectibles' },
  { id: 'accessories', label: 'Accessories' },
  { id: 'books', label: 'Books' },
  { id: 'music', label: 'Music' },
  { id: 'outdoors', label: 'Sports & Outdoors' },
  { id: 'home', label: 'Home & Kitchen' },
  { id: 'other', label: 'Other' },
];
const KIND_IDS = ITEM_KINDS.map((entry) => entry.id);

export function guessKind(name) {
  const text = String(name || '').toLowerCase();
  if (/\bbooks?\b/.test(text)) return 'books';
  if (/shoe|sneaker|boot|cleat|skate/.test(text)) return 'shoes';
  if (/card/.test(text)) return 'cards';
  if (/\bart\b|artwork|painting|print|poster|sculpture|drawing|pottery|ceramic/.test(text)) return 'art';
  if (/outdoor|camping|cycling|fitness/.test(text)) return 'outdoors';
  if (/collectible|toy/.test(text)) return 'collectibles';
  if (/accessor|jewel|watch|bag/.test(text)) return 'accessories';
  if (/book/.test(text)) return 'books';
  if (/music|instrument|guitar|piano|keyboard|drum|synth/.test(text)) return 'music';
  if (/kitchen|home|cookware|appliance|furniture|decor/.test(text)) return 'home';
  if (/memorabilia|autograph|signed|game.?used/.test(text)) return 'memorabilia';
  if (/cloth|apparel|jersey|shirt|hoodie|jacket|pants|dress|wear/.test(text)) return 'clothing';
  return 'other';
}

// Which of the store's categories ([{ name, kind }]) something belongs in,
// from the first hint (a category, a product type) that fits one. '' if none.
export function storeCategoryFor(categories = [], hints = []) {
  for (const hint of hints) {
    const text = String(hint || '').trim();
    if (!text) continue;
    const same = categories.find((entry) => entry.name.toLowerCase() === text.toLowerCase());
    if (same) return same.name;
    const kind = guessKind(text);
    const alike = kind !== 'other' && categories.find((entry) => entry.kind === kind);
    if (alike) return alike.name;
  }
  // "Shorts" or "Hats" name a type rather than a category.
  for (const hint of hints) {
    const holds = categories.find((entry) => itemTypeFor(entry.kind, [hint]));
    if (holds) return holds.name;
  }
  return '';
}

export function kindOf(kind) {
  return KIND_IDS.includes(kind) ? kind : 'other';
}

export const COLOURS = ['Black', 'White', 'Grey', 'Blue', 'Navy', 'Red', 'Green', 'Yellow', 'Orange', 'Purple', 'Pink', 'Brown', 'Beige', 'Gold', 'Silver', 'Multicolour'];
const YES_NO = ['Yes', 'No'];
const DEPARTMENTS = ['Men', 'Women', 'Unisex', 'Kids'];
export const AGE_GROUPS = ['Baby (0-2)', 'Little kids (3-6)', 'Kids (7-9)', 'Pre-teens (10-12)', 'Teens (13-17)', 'Adults (18+)', 'All ages'];
export const ITEM_TYPES = {
  clothing: ['T-shirts and tops', 'Hoodies and sweatshirts', 'Jerseys', 'Jackets and coats', 'Shirts', 'Pants and jeans', 'Shorts', 'Dresses and skirts', 'Activewear', 'Sleepwear', 'Swimwear', 'Other clothing'],
  shoes: ['Sneakers', 'Boots', 'Sandals and slides', 'Dress shoes', 'Cleats', 'Skates', 'Slippers', 'Other shoes'],
  memorabilia: ['Jerseys', 'Photos and prints', 'Balls and pucks', 'Sticks and bats', 'Helmets', 'Equipment', 'Tickets and programs', 'Other memorabilia'],
  cards: ['Single card', 'Lot or set', 'Sealed box or pack'],
  art: ['Paintings', 'Prints and posters', 'Photography', 'Drawings', 'Sculpture', 'Pottery and ceramics', 'Textile art', 'Frames and wall decor'],
  collectibles: ['Toys and figures', 'Single card', 'Lot or set', 'Sealed box or pack', 'Games', 'Vintage', 'Other collectibles'],
  accessories: ['Hats', 'Bags and backpacks', 'Jewellery', 'Watches', 'Sunglasses', 'Belts', 'Scarves and gloves', 'Other accessories'],
  books: ['First editions', 'Fiction', 'Non-fiction', 'Comics and graphic novels', 'Kids books', 'Cookbooks', 'Other books'],
  outdoors: ['Camping and hiking', 'Cycling', 'Fitness', 'Golf', 'Water sports', 'Winter sports', 'Team sports gear', 'Other sports and outdoors'],
  music: ['Guitars and basses', 'Keyboards and pianos', 'Drums and percussion', 'Amps and effects', 'Wind and brass', 'Strings', 'DJ and recording gear', 'Records and vinyl', 'Other music'],
  home: ['Cookware', 'Small appliances', 'Coffee and espresso', 'Dinnerware and glassware', 'Lighting', 'Home decor', 'Furniture', 'Bedding and linens', 'Other home'],
  other: ['Hats', 'Bags and backpacks', 'Jewellery', 'Watches', 'Sunglasses', 'Belts', 'Scarves and gloves', 'Toys and figures', 'Games', 'Single card', 'Lot or set', 'Sealed box or pack', 'Vintage', 'Home', 'Home decor', 'Kitchen', 'Music', 'Books', 'Kids gear', 'Outdoor', 'Other'],
};

// Which of these the store menu lists under a kind of category.
export const WITH_AGE = ['clothing', 'shoes', 'collectibles', 'accessories'];
export const WITH_FOR = ['clothing', 'shoes', 'accessories'];

// The choices for Type, Age and For that put something in the right part of
// the store menu. An empty list means it isn't asked for that kind.
export function storeDetailOptions(kind) {
  return {
    itemType: kind && kind !== 'other' ? ITEM_TYPES[kind] || [] : [],
    ageGroup: WITH_AGE.includes(kind) ? AGE_GROUPS : [],
    department: WITH_FOR.includes(kind) ? DEPARTMENTS : [],
  };
}

// Everyday words that don't appear in the name of the type they belong to.
const TYPE_WORDS = {
  tee: 'tshirt', sweater: 'sweatshirt', pullover: 'sweatshirt', parka: 'jacket', blazer: 'jacket', windbreaker: 'jacket',
  trouser: 'pant', chino: 'pant', legging: 'activewear', pyjama: 'sleepwear', pajama: 'sleepwear', swimsuit: 'swimwear', bikini: 'swimwear', blouse: 'top',
  runner: 'sneaker', running: 'sneaker', trainer: 'sneaker', flipflop: 'slide', loafer: 'dress', heel: 'dress',
  puck: 'puck', stick: 'stick', bat: 'bat', ball: 'ball', toque: 'hat', scarf: 'scarve', cap: 'hat', beanie: 'hat', purse: 'bag', handbag: 'bag', wallet: 'bag',
  ring: 'jewellery', necklace: 'jewellery', bracelet: 'jewellery', earring: 'jewellery', jewelry: 'jewellery',
  cookbook: 'cookbook', novel: 'fiction', manga: 'comic', figurine: 'figure', doll: 'toy', vase: 'pottery', photo: 'photo', lamp: 'lighting', sofa: 'furniture', chair: 'furniture', table: 'furniture',
};
const NOT_TYPE_WORDS = ['and', 'the', 'for', 'other', 'with', 'set', 'lot', 'box', 'pack', 'home', 'water', 'team', 'gear', 'small', 'book', 'shoe'];
const wordsOf = (value) => String(value || '')
  .toLowerCase()
  .replace(/t-shirt/g, 'tshirt').replace(/non-fiction/g, 'nonfiction').replace(/flip-flop/g, 'flipflop')
  .split(/[^a-z]+/)
  .map((word) => (/(ss|us)$/.test(word) ? word : word.replace(/(sh|ch|ss|x)es$|s$/, '$1')))
  .filter((word) => word.length > 2 && !NOT_TYPE_WORDS.includes(word));

// The type a product most likely is, from its type or its name. The last
// word that fits wins: a "sweater dress" is a dress. '' if none fits.
export function itemTypeFor(kind, hints = []) {
  const options = storeDetailOptions(kind).itemType
    .filter((option) => !option.startsWith('Other '))
    .map((option) => ({ option, words: wordsOf(option) }));
  for (const hint of hints) {
    const same = options.find(({ option }) => option.toLowerCase() === String(hint || '').trim().toLowerCase());
    if (same) return same.option;
    for (const word of wordsOf(hint).reverse()) {
      const match = options.find(({ words }) => words.includes(word)) || options.find(({ words }) => words.includes(TYPE_WORDS[word]));
      if (match) return match.option;
    }
  }
  return '';
}

export const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// A product's type in words. Products without one carry their category's
// name in Shopify, which isn't a type.
export function typeName(type, category = '') {
  const text = String(type || '');
  return !text.trim() || sameText(text, category) ? '' : text;
}

// The type to fill in for a product. hints: what the photo check called it,
// then its name. A type the store already uses wins, then one that fits the
// category, then the photo check's own word.
export function productTypeFor(kind, hints = [], storeTypes = []) {
  const [called] = hints;
  const own = called && storeTypes.find((type) => sameText(type, called));
  return own || itemTypeFor(kind, hints) || String(called || '').trim();
}

// Who a product is for, only when its name says so.
export function departmentFor(hints = []) {
  const text = hints.join(' ').toLowerCase();
  if (/\bunisex\b/.test(text)) return 'Unisex';
  const women = /\b(women|womens|ladies)\b/.test(text.replace(/['’]s\b/g, ''));
  const men = /\b(men|mens)\b/.test(text.replace(/['’]s\b/g, ''));
  if (women && men) return 'Unisex';
  if (women) return 'Women';
  if (men) return 'Men';
  return /\b(kids?|boys?|girls?|youth|toddlers?|baby)\b/.test(text) ? 'Kids' : '';
}

const AUTHENTICATORS = ['PSA/DNA', 'JSA', 'Beckett (BAS)', 'Fanatics', 'Upper Deck Authenticated', 'Steiner Sports', 'Other', 'Not authenticated'];
const GRADERS = ['PSA', 'BGS (Beckett)', 'SGC', 'CGC', 'Other'];
const SIGNED = { key: 'signed', is: ['Yes'] };
const CERTIFIED = { key: 'authenticator', not: ['', 'Not authenticated'] };
const GRADED = { key: 'graded', is: ['Yes'] };

// type: text, textarea, select, yesno, colours, money, measure.
// required: always asked for (when shown). when: only shown when another
// answer matches. group 'measurements': at least one is needed.
export const ITEM_SPECIFICS = {
  common: [
    { key: 'ageGroup', label: 'Age', type: 'select', options: AGE_GROUPS, required: true, hint: 'Who is this for?' },
    { key: 'colours', label: 'Colour', type: 'colours', options: COLOURS, required: true, hint: 'Up to 2.' },
    { key: 'flaws', label: 'Flaws', type: 'textarea', required: 'unlessNew', max: 1000, hint: 'Every flaw: stains, marks, holes, pilling, fading, scuffs, missing parts. Write "None" if there are none.' },
    { key: 'retailPrice', label: 'Original retail price', type: 'money', hint: 'Optional.' },
    { key: 'features', label: 'Features and specs', type: 'textarea', max: 1000, hint: 'Optional. One per line: model, fit, what is included, anything special about it.' },
  ],
  clothing: [
    { key: 'itemType', label: 'Type', type: 'select', options: ITEM_TYPES.clothing, required: true },
    { key: 'department', label: 'For', type: 'select', options: DEPARTMENTS, required: true },
    { key: 'material', label: 'Material', type: 'text', max: 80, hint: 'From the tag. Optional.' },
    { key: 'chest', label: 'Chest, pit to pit', type: 'measure', group: 'measurements' },
    { key: 'bodyLength', label: 'Length, collar to hem', type: 'measure', group: 'measurements' },
    { key: 'sleeve', label: 'Sleeve', type: 'measure', group: 'measurements' },
    { key: 'waist', label: 'Waist', type: 'measure', group: 'measurements' },
    { key: 'inseam', label: 'Inseam', type: 'measure', group: 'measurements' },
  ],
  shoes: [
    { key: 'itemType', label: 'Type', type: 'select', options: ITEM_TYPES.shoes, required: true },
    { key: 'department', label: 'For', type: 'select', options: DEPARTMENTS, required: true },
    { key: 'sizeSystem', label: 'Size system', type: 'select', options: ['US', 'UK', 'EU', 'CA'], required: true },
    { key: 'originalBox', label: 'Original box included', type: 'yesno', options: YES_NO, required: true },
    { key: 'material', label: 'Material', type: 'text', max: 80, hint: 'Optional.' },
  ],
  memorabilia: [
    { key: 'itemType', label: 'Type', type: 'select', options: ITEM_TYPES.memorabilia, required: true },
    { key: 'sport', label: 'Sport', type: 'text', max: 60, required: true },
    { key: 'player', label: 'Player', type: 'text', max: 80, group: 'who' },
    { key: 'team', label: 'Team', type: 'text', max: 80, group: 'who' },
    { key: 'year', label: 'Year or season', type: 'text', max: 20, hint: 'Optional.' },
    { key: 'signed', label: 'Signed', type: 'yesno', options: YES_NO, required: true },
    { key: 'authenticator', label: 'Authenticated by', type: 'select', options: AUTHENTICATORS, required: true, when: SIGNED },
    { key: 'certNumber', label: 'Certificate or sticker number', type: 'text', max: 60, required: true, when: CERTIFIED, hint: 'Also add a photo of the certificate or sticker.' },
    { key: 'gameUsed', label: 'Game-used or game-worn', type: 'yesno', options: YES_NO, required: true },
  ],
  cards: [
    { key: 'itemType', label: 'Type', type: 'select', options: ITEM_TYPES.cards, required: true },
    { key: 'sport', label: 'Sport or game', type: 'text', max: 60, required: true },
    { key: 'player', label: 'Player or character', type: 'text', max: 80, required: true },
    { key: 'year', label: 'Year', type: 'text', max: 20, required: true },
    { key: 'setName', label: 'Set', type: 'text', max: 100, required: true, hint: 'For example the brand and series printed on the card.' },
    { key: 'cardNumber', label: 'Card number', type: 'text', max: 30, hint: 'Optional.' },
    { key: 'graded', label: 'Graded', type: 'yesno', options: YES_NO, required: true },
    { key: 'grader', label: 'Graded by', type: 'select', options: GRADERS, required: true, when: GRADED },
    { key: 'grade', label: 'Grade', type: 'text', max: 10, required: true, when: GRADED },
    { key: 'certNumber', label: 'Certificate number', type: 'text', max: 60, required: true, when: GRADED },
    { key: 'signed', label: 'Signed', type: 'yesno', options: YES_NO, required: true },
  ],
  art: [
    { key: 'itemType', label: 'Type', type: 'select', options: ITEM_TYPES.art, required: true },
    { key: 'artist', label: 'Artist', type: 'text', max: 80, hint: 'Optional. Leave blank if unknown.' },
    { key: 'medium', label: 'Medium', type: 'text', max: 80, hint: 'Optional.' },
    { key: 'width', label: 'Width', type: 'measure', group: 'measurements' },
    { key: 'height', label: 'Height', type: 'measure', group: 'measurements' },
    { key: 'depth', label: 'Depth', type: 'measure', group: 'measurements' },
    { key: 'framed', label: 'Framed', type: 'yesno', options: YES_NO, required: true },
    { key: 'signed', label: 'Signed', type: 'yesno', options: YES_NO, required: true },
  ],
  collectibles: [
    { key: 'itemType', label: 'Type', type: 'select', options: ITEM_TYPES.collectibles, required: true },
  ],
  accessories: [
    { key: 'itemType', label: 'Type', type: 'select', options: ITEM_TYPES.accessories, required: true },
  ],
  books: [
    { key: 'itemType', label: 'Type', type: 'select', options: ITEM_TYPES.books, required: true },
    { key: 'author', label: 'Author', type: 'text', max: 80, hint: 'Optional.' },
  ],
  outdoors: [
    { key: 'itemType', label: 'Type', type: 'select', options: ITEM_TYPES.outdoors, required: true },
  ],
  music: [
    { key: 'itemType', label: 'Type', type: 'select', options: ITEM_TYPES.music, required: true },
  ],
  home: [
    { key: 'itemType', label: 'Type', type: 'select', options: ITEM_TYPES.home, required: true },
  ],
  other: [
    { key: 'itemType', label: 'Type', type: 'select', options: ITEM_TYPES.other, required: true },
  ],
};

// Shopify's own category for each kind, searched by name. The match must
// be exact: a loose first hit can be absurd ("Sports memorabilia" once
// came back as "Sports Bras").
export const KIND_SHOPIFY_CATEGORY = {
  clothing: 'Clothing',
  shoes: 'Shoes',
  memorabilia: 'Sports Collectibles',
  cards: 'Collectible Trading Cards',
  art: 'Artwork',
  collectibles: '',
  accessories: '',
  books: 'Books',
  outdoors: '',
  music: 'Musical Instruments',
  home: '',
  other: '',
};

// Search terms to try, best first: the store's category name, then the
// Shopify category for its kind.
export function shopifyCategorySearches(category, kind) {
  return [category, KIND_SHOPIFY_CATEGORY[kindOf(kind)]]
    .map((term) => String(term || '').trim())
    .filter((term, index, list) => term && list.findIndex((other) => other.toLowerCase() === term.toLowerCase()) === index);
}

// The result whose own name (the last part of the path) is the term, or
// nothing.
export function exactShopifyCategory(results, term) {
  const wanted = String(term || '').trim().toLowerCase();
  return (results || []).find((entry) => {
    if (!entry || entry.isArchived) return false;
    const path = String(entry.fullName || entry.name || '');
    return path.split('>').pop().trim().toLowerCase() === wanted;
  }) || null;
}

// Kinds where the size box is asked for.
export const SIZED_KINDS = ['clothing', 'shoes'];
export const PHOTO_HINTS = {
  clothing: 'Front, back, the tag or label, and close-ups of any flaws. The first photo is the main one.',
  shoes: 'Both sides, top, soles, the size tag inside, the box, and any flaws. The first photo is the main one.',
  memorabilia: 'The whole item, the signature up close, the certificate or sticker, and any flaws. The first photo is the main one.',
  cards: 'Front and back. Graded: show the label. The first photo is the main one.',
  art: 'The whole piece straight on, the signature, the back, any labels, and any flaws. The first photo is the main one.',
  collectibles: 'The whole item, any box or packaging, labels or markings, and any flaws. The first photo is the main one.',
  accessories: 'The whole item, the brand label or stamp, any serial number, and any flaws. The first photo is the main one.',
  books: 'The cover, the spine, the title page, and any flaws. The first photo is the main one.',
  outdoors: 'The whole item from a few angles, the brand and size label, and any wear or damage. The first photo is the main one.',
  music: 'The whole instrument front and back, the brand or serial label, the case, and any flaws. The first photo is the main one.',
  home: 'The whole item from a few angles, the brand or model label, and any flaws. The first photo is the main one.',
  other: 'The whole item from a few angles, any labels or markings, and any flaws. The first photo is the main one.',
};
export const MIN_PHOTOS = 3;

export function specificFieldsFor(kind) {
  // Type first: it's the first thing a buyer filters by.
  const own = ITEM_SPECIFICS[kindOf(kind)] || [];
  // Art isn't made for an age group.
  const common = ['art', 'music', 'home', 'books'].includes(kindOf(kind)) ? ITEM_SPECIFICS.common.filter((field) => field.key !== 'ageGroup') : ITEM_SPECIFICS.common;
  return [...own.filter((field) => field.key === 'itemType'), ...common, ...own.filter((field) => field.key !== 'itemType')];
}

function shown(field, values) {
  if (!field.when) return true;
  const value = values[field.when.key] ?? '';
  if (field.when.is) return field.when.is.includes(value);
  return !field.when.not.includes(value);
}

const NEW_CONDITIONS = ['New with tags', 'New without tags'];

// Checks and tidies a seller's answers. read(key) returns what was sent
// (an array for colours). Returns { specifics, problem }.
export function cleanSpecifics(kind, read, condition) {
  const fields = specificFieldsFor(kind);
  const values = { kind: kindOf(kind) };
  for (const field of fields) {
    if (field.type === 'colours') {
      const raw = read(field.key);
      const list = (Array.isArray(raw) ? raw : String(raw || '').split(','))
        .map((entry) => String(entry).trim())
        .filter((entry) => field.options.includes(entry));
      values[field.key] = [...new Set(list)].slice(0, 2);
      continue;
    }
    let value = String(read(field.key) ?? '').replace(/\s+$/g, '').trim();
    if (field.type === 'money' || field.type === 'measure') {
      const number = Number(value);
      value = value && Number.isFinite(number) && number > 0 ? Math.round(number * 10) / 10 : '';
    } else if (field.options) {
      value = field.options.includes(value) ? value : '';
    } else {
      value = value.slice(0, field.max || 200);
    }
    values[field.key] = value;
  }
  // Every missing answer at once, so a seller on a phone fixes them in one
  // go instead of one error at a time.
  const missing = [];
  for (const field of fields) {
    if (!shown(field, values)) {
      values[field.key] = field.type === 'colours' ? [] : '';
      continue;
    }
    const empty = field.type === 'colours' ? values[field.key].length === 0 : values[field.key] === '';
    const required = field.required === 'unlessNew' ? !NEW_CONDITIONS.includes(condition) : field.required === true;
    if (required && empty) missing.push(field.label);
  }
  if (fields.some((field) => field.group === 'measurements')
    && !fields.some((field) => field.group === 'measurements' && values[field.key] !== '')) {
    missing.push(kindOf(kind) === 'art' ? 'at least one size (width, height or depth)' : 'at least one measurement, measured flat');
  }
  if (fields.some((field) => field.group === 'who')
    && !fields.some((field) => field.group === 'who' && values[field.key] !== '')) {
    missing.push('the player or the team');
  }
  if (missing.length) {
    return { specifics: values, missing, problem: `Still needed: ${missing.join(', ')}.` };
  }
  return { specifics: values, missing: [], problem: '' };
}

// The answers as lines for the product description.
export function specificsLines(specifics, money = (value) => `$${value}`) {
  if (!specifics || typeof specifics !== 'object') return [];
  const unit = specifics.measureUnit === 'in' ? 'in' : 'cm';
  return specificFieldsFor(specifics.kind)
    .filter((field) => field.key !== 'flaws')
    .map((field) => {
      const value = specifics[field.key];
      if (value === '' || value == null || (Array.isArray(value) && !value.length)) return '';
      if (field.type === 'colours') return `${field.label}: ${value.join(', ')}`;
      if (field.type === 'measure') return `${field.label}: ${value} ${unit}`;
      if (field.type === 'money') return `${field.label}: ${money(value)}`;
      return `${field.label}: ${value}`;
    })
    .filter(Boolean);
}

// The package a seller-shipped item goes out in. Stored in cm and grams;
// shipping prices and labels are worked out from it.
export const PARCEL_TYPES = [
  { id: 'envelope', label: 'Padded envelope', lengthCm: 30, widthCm: 23, heightCm: 3 },
  { id: 'small', label: 'Small box', lengthCm: 25, widthCm: 20, heightCm: 10 },
  { id: 'medium', label: 'Medium box', lengthCm: 40, widthCm: 30, heightCm: 20 },
  { id: 'large', label: 'Large box', lengthCm: 60, widthCm: 40, heightCm: 40 },
  { id: 'custom', label: 'My own size' },
];
export const PARCEL_LIMITS = { maxSideCm: 200, minWeightG: 10, maxWeightG: 30000 };

// Shopify's weight units, and how to turn grams into each one.
export const WEIGHT_UNITS = {
  KILOGRAMS: { label: 'kg', grams: 1000, digits: 3 },
  GRAMS: { label: 'g', grams: 1, digits: 0 },
  POUNDS: { label: 'lb', grams: 453.59237, digits: 2 },
  OUNCES: { label: 'oz', grams: 28.349523125, digits: 1 },
};

export function weightUnitOf(unit) {
  return WEIGHT_UNITS[unit] ? unit : 'KILOGRAMS';
}

export function gramsToUnit(grams, unit) {
  const { grams: perUnit, digits } = WEIGHT_UNITS[weightUnitOf(unit)];
  const value = Number(grams) / perUnit;
  // Round up so shipping is never priced under the real weight.
  return Math.ceil(value * 10 ** digits - 1e-9) / 10 ** digits;
}

export function unitToGrams(value, unit) {
  return Number(value) * WEIGHT_UNITS[weightUnitOf(unit)].grams;
}

export function cleanParcel(value) {
  const source = value && typeof value === 'object' ? value : {};
  const number = (entry, digits) => {
    const parsed = Number(entry);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 10 ** digits) / 10 ** digits : 0;
  };
  return {
    type: PARCEL_TYPES.some((entry) => entry.id === source.type) ? source.type : '',
    lengthCm: number(source.lengthCm, 1),
    widthCm: number(source.widthCm, 1),
    heightCm: number(source.heightCm, 1),
    weightG: number(source.weightG, 0),
  };
}

// Why a parcel can't be shipped, or '' when it's fine.
export function parcelProblem(parcel) {
  const value = cleanParcel(parcel);
  if (!value.lengthCm || !value.widthCm || !value.heightCm) return 'Enter the package length, width and height.';
  if (Math.max(value.lengthCm, value.widthCm, value.heightCm) > PARCEL_LIMITS.maxSideCm) {
    return 'The package is too big to ship (longest side over 200 cm).';
  }
  if (!value.weightG) return 'Enter the package weight.';
  if (value.weightG < PARCEL_LIMITS.minWeightG) return 'The weight looks too low. Weigh it packed, in the box.';
  if (value.weightG > PARCEL_LIMITS.maxWeightG) return 'The package is too heavy to ship (over 30 kg).';
  return '';
}

export function isSellerSubmission(item) {
  return item?.status === SUBMITTED || item?.status === DECLINED;
}

export function parseConsignorDetails(rawValue) {
  const fallback = {
    notes: rawValue || '',
    address: '',
    city: '',
    province: '',
    postalCode: '',
    country: '',
    locationId: '',
    unsoldPreference: 'Please return',
    importKey: '',
    customerId: '',
    sellerStatus: '',
    sellerAppliedAt: '',
    // An in-store consignor's own login (see consignor-portal.server.js).
    portalCustomerId: '',
    portalInvite: null,
    // The consignment terms they agreed to when signing up online.
    agreement: null,
    sellerApplication: cleanSellerApplication(null),
  };
  if (!rawValue) return fallback;
  try {
    const parsed = JSON.parse(rawValue);
    if (parsed?.schema !== 'consignor-details-v1') return fallback;
    return {
      ...fallback,
      ...parsed,
      notes: parsed.notes || '',
      sellerApplication: cleanSellerApplication(parsed.sellerApplication),
    };
  } catch {
    return fallback;
  }
}

export function consignorDetails(value) {
  return JSON.stringify({
    schema: 'consignor-details-v1',
    notes: value.notes || '',
    address: value.address || '',
    city: value.city || '',
    province: value.province || '',
    postalCode: value.postalCode || '',
    country: value.country || '',
    locationId: value.locationId || '',
    unsoldPreference: value.unsoldPreference || 'Please return',
    importKey: value.importKey || '',
    customerId: value.customerId || '',
    sellerStatus: SELLER_STATUSES.includes(value.sellerStatus) ? value.sellerStatus : '',
    sellerAppliedAt: value.sellerAppliedAt || '',
    portalCustomerId: value.portalCustomerId || '',
    portalInvite: value.portalInvite?.hash ? value.portalInvite : null,
    agreement: value.agreement?.at ? value.agreement : null,
    sellerApplication: cleanSellerApplication(value.sellerApplication),
  });
}

export function parseItemDetails(rawValue) {
  const fallback = {
    notes: rawValue || '',
    tags: [],
    vendor: '',
    brand: '',
    productDescription: '',
    shopifyTitle: '',
    shopifyPrice: null,
    shopifyCategoryId: '',
    shopifyCategoryName: '',
    seoTitle: '',
    seoDescription: '',
    publishOnline: false,
    payoutId: '',
    payoutDate: '',
    payoutMethod: '',
    payoutReference: '',
    payoutNote: '',
    payoutAmount: 0,
    payoutTotal: 0,
    payoutAdjustment: 0,
    saleSource: '',
    locationId: '',
    importKey: '',
    source: '',
    submittedAt: '',
    declineReason: '',
    sellerPhotoIds: [],
    shipsFrom: '',
    parcel: cleanParcel(null),
    specifics: null,
    shipment: null,
    // Set by the store on the pay list: { hold, deliveredAt }.
    payoutCheck: null,
    acceptOffers: false,
    quantity: 1,
    unitsSold: 1,
    soldFrom: '',
    stockTaken: [],
  };
  if (!rawValue) return fallback;
  try {
    const parsed = JSON.parse(rawValue);
    if (parsed?.schema !== 'consignment-product-details-v1') return fallback;
    return {
      ...fallback,
      ...parsed,
      tags: Array.isArray(parsed.tags) ? parsed.tags : [],
      sellerPhotoIds: Array.isArray(parsed.sellerPhotoIds) ? parsed.sellerPhotoIds : [],
      parcel: cleanParcel(parsed.parcel),
      specifics: parsed.specifics && typeof parsed.specifics === 'object' ? parsed.specifics : null,
      notes: parsed.notes || '',
      quantity: cleanQuantity(parsed.quantity),
      unitsSold: cleanQuantity(parsed.unitsSold),
      stockTaken: Array.isArray(parsed.stockTaken) ? parsed.stockTaken : [],
    };
  } catch {
    return fallback;
  }
}

// How many of an item a seller has. One unless they said more.
export const MAX_QUANTITY = 99;
export function cleanQuantity(value) {
  const number = Math.floor(Number(value));
  return Number.isFinite(number) && number >= 1 ? Math.min(number, MAX_QUANTITY) : 1;
}

export function itemDetails(value) {
  return JSON.stringify({
    schema: 'consignment-product-details-v1',
    notes: value.notes || '',
    tags: Array.isArray(value.tags)
      ? value.tags
      : String(value.tags || '').split(',').map((tag) => tag.trim()).filter(Boolean),
    vendor: value.vendor || '',
    brand: value.brand || '',
    productDescription: value.productDescription || '',
    shopifyTitle: value.shopifyTitle || '',
    shopifyPrice: value.shopifyPrice === '' || value.shopifyPrice == null ? null : Number(value.shopifyPrice),
    shopifyCategoryId: value.shopifyCategoryId || '',
    shopifyCategoryName: value.shopifyCategoryName || '',
    sku: value.sku ?? value.itemNumber ?? '',
    weight: value.weight ?? '',
    weightUnit: value.weightUnit || 'KILOGRAMS',
    shopifyHandle: value.shopifyHandle || value.shopifyProductHandle || '',
    seoTitle: value.seoTitle || '',
    seoDescription: value.seoDescription || '',
    publishOnline: value.publishOnline === true,
    payoutId: value.payoutId || '',
    payoutDate: value.payoutDate || '',
    payoutMethod: value.payoutMethod || '',
    payoutReference: value.payoutReference || '',
    payoutNote: value.payoutNote || '',
    payoutAmount: Number(value.payoutAmount || 0),
    payoutTotal: Number(value.payoutTotal || 0),
    payoutAdjustment: Number(value.payoutAdjustment || 0),
    saleSource: value.saleSource || '',
    locationId: value.locationId || '',
    importKey: value.importKey || '',
    source: value.source || '',
    submittedAt: value.submittedAt || '',
    declineReason: value.declineReason || '',
    sellerPhotoIds: Array.isArray(value.sellerPhotoIds) ? value.sellerPhotoIds.filter(Boolean) : [],
    shipsFrom: value.shipsFrom || '',
    parcel: cleanParcel(value.parcel),
    specifics: value.specifics && typeof value.specifics === 'object' ? value.specifics : null,
    shipment: value.shipment && typeof value.shipment === 'object' ? value.shipment : null,
    payoutCheck: value.payoutCheck?.hold || value.payoutCheck?.deliveredAt
      ? { hold: value.payoutCheck.hold === true, deliveredAt: String(value.payoutCheck.deliveredAt || '').slice(0, 10) }
      : null,
    acceptOffers: value.acceptOffers === true,
    quantity: cleanQuantity(value.quantity),
    // On a sale record split off a listing with more than one: how many
    // that order bought, and the listing it came from.
    unitsSold: cleanQuantity(value.unitsSold),
    soldFrom: value.soldFrom || '',
    // Stock taken out of Shopify when it was marked sold by hand, so the
    // sale can be undone: [{ locationId, quantity }].
    stockTaken: Array.isArray(value.stockTaken) ? value.stockTaken : [],
  });
}
