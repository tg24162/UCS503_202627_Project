import type { CategoryId, SubcategoryId } from '../../constants/categories';

/**
 * Keyword rules for offline, rule-based categorisation. Keywords are matched on
 * whole words of the normalised text (lowercase, punctuation removed), so "tab"
 * matches "Dolo 650 Tab" but not "table". Longer, more specific keywords win.
 */

export interface Rule {
  categoryId: CategoryId;
  subcategoryId: SubcategoryId | null;
  keywords: string[];
}

/** Rules applied to ITEM names. */
export const ITEM_RULES: Rule[] = [
  {
    categoryId: 'groceries', subcategoryId: 'gr_fruits',
    keywords: ['apple', 'apples', 'banana', 'bananas', 'kela', 'mango', 'mangoes', 'aam', 'orange', 'oranges',
      'grapes', 'papaya', 'pomegranate', 'anar', 'guava', 'amrood', 'watermelon', 'muskmelon', 'pineapple', 'kiwi',
      'chikoo', 'sapota', 'pear', 'litchi', 'lychee', 'strawberry', 'strawberries', 'fruit', 'fruits', 'mosambi',
      'sweet lime', 'tender coconut', 'dragon fruit', 'avocado', 'plum', 'peach', 'cherry', 'cherries', 'jamun',
      'custard apple', 'sitaphal', 'blueberry', 'dates', 'khajur'],
  },
  {
    categoryId: 'groceries', subcategoryId: 'gr_vegetables',
    keywords: ['potato', 'potatoes', 'aloo', 'onion', 'onions', 'pyaz', 'pyaaz', 'tomato', 'tomatoes', 'tamatar',
      'carrot', 'carrots', 'gajar', 'cabbage', 'patta gobi', 'cauliflower', 'gobi', 'phool gobi', 'brinjal', 'baingan',
      'eggplant', 'capsicum', 'shimla mirch', 'spinach', 'palak', 'methi', 'fenugreek', 'beans', 'french beans', 'peas',
      'matar', 'okra', 'bhindi', 'lady finger', 'ladies finger', 'cucumber', 'kheera', 'ginger', 'adrak', 'garlic',
      'lahsun', 'coriander', 'dhaniya', 'dhania', 'green chilli', 'chilli', 'mirchi', 'lemon', 'nimbu', 'beetroot',
      'radish', 'mooli', 'bottle gourd', 'lauki', 'bitter gourd', 'karela', 'pumpkin', 'kaddu', 'mushroom', 'mushrooms',
      'broccoli', 'sweet corn', 'corn', 'drumstick', 'zucchini', 'lettuce', 'spring onion', 'curry leaves', 'pudina',
      'mint', 'vegetable', 'vegetables', 'veg', 'veggies', 'sabzi', 'sabji', 'arbi', 'tinda', 'turai', 'parwal',
      'sweet potato', 'shakarkandi', 'yam', 'jimikand', 'raw banana', 'beans sprouts'],
  },
  {
    categoryId: 'groceries', subcategoryId: 'gr_medicines',
    keywords: ['paracetamol', 'dolo', 'crocin', 'calpol', 'combiflam', 'saridon', 'disprin', 'tab', 'tabs', 'tablet',
      'tablets', 'cap', 'caps', 'capsule', 'capsules', 'syrup', 'syp', 'susp', 'suspension', 'ointment', 'oint', 'gel',
      'drops', 'inj', 'injection', 'medicine', 'medicines', 'strip', 'cetirizine', 'cetrizine', 'levocetirizine',
      'azithromycin', 'azithral', 'amoxicillin', 'augmentin', 'pantoprazole', 'pan 40', 'omeprazole', 'rantac',
      'digene', 'eno', 'ors', 'electral', 'vicks', 'betadine', 'bandage', 'band aid', 'cotton roll', 'thermometer',
      'multivitamin', 'vitamin', 'becosules', 'zincovit', 'shelcal', 'limcee', 'metformin', 'insulin', 'cough',
      'antacid', 'antiseptic', 'sanitizer', 'mask', 'nasal spray', 'otrivin', 'moov', 'volini', 'iodex', 'zandu',
      'pudin hara', 'hajmola', 'ibuprofen', 'montelukast', 'allegra', 'avil', 'ondansetron', 'norflox', 'ciprofloxacin',
      'mg', 'ml syrup'],
  },
  {
    categoryId: 'groceries', subcategoryId: 'gr_extra',
    keywords: ['milk', 'doodh', 'curd', 'dahi', 'yogurt', 'yoghurt', 'paneer', 'butter', 'ghee', 'cheese', 'cream',
      'bread', 'pav', 'bun', 'egg', 'eggs', 'rice', 'basmati', 'atta', 'wheat', 'flour', 'maida', 'besan', 'sooji',
      'suji', 'rava', 'poha', 'dal', 'daal', 'toor', 'arhar', 'moong', 'masoor', 'urad', 'chana', 'rajma', 'lobia',
      'sugar', 'jaggery', 'gud', 'salt', 'oil', 'sunflower oil', 'mustard oil', 'groundnut oil', 'refined', 'tea',
      'chai patti', 'coffee powder', 'biscuit', 'biscuits', 'cookies', 'namkeen', 'chips', 'maggi', 'noodles', 'pasta',
      'vermicelli', 'masala', 'spices', 'jeera', 'cumin', 'haldi', 'turmeric', 'mirch powder', 'garam masala', 'oats',
      'cornflakes', 'muesli', 'jam', 'ketchup', 'sauce', 'pickle', 'achar', 'honey', 'peanut butter', 'dry fruits',
      'almonds', 'badam', 'cashew', 'kaju', 'raisins', 'kishmish', 'walnut', 'soap', 'shampoo', 'conditioner',
      'detergent', 'washing powder', 'surf excel', 'ariel', 'tide', 'rin', 'vim', 'dishwash', 'toothpaste',
      'toothbrush', 'colgate', 'pepsodent', 'tissue', 'tissues', 'napkin', 'diapers', 'sanitary', 'whisper', 'harpic',
      'lizol', 'phenyl', 'dettol', 'handwash', 'garbage bag', 'aluminium foil', 'amul', 'mother dairy', 'nandini',
      'britannia', 'parle', 'haldiram', 'aashirvaad', 'fortune', 'tata salt', 'tata tea', 'red label', 'bru',
      'nescafe', 'kissan', 'everest', 'mdh', 'catch', 'saffola', 'patanjali', 'cold drink', 'soft drink',
      'mineral water', 'water bottle', 'juice', 'frooti', 'maaza', 'chocolate', 'dairy milk', 'kurkure', 'lays',
      'ice cream tub', 'frozen', 'soya chunks', 'vinegar', 'baking soda', 'grocery', 'groceries', 'kirana'],
  },
  {
    categoryId: 'food', subcategoryId: null,
    keywords: ['restaurant', 'meal', 'meals', 'thali', 'biryani', 'pizza', 'burger', 'sandwich', 'wrap', 'roll',
      'rolls', 'momos', 'momo', 'dosa', 'masala dosa', 'idli', 'vada', 'uttapam', 'paratha', 'parantha', 'naan', 'roti',
      'tandoori', 'tikka', 'kebab', 'kabab', 'butter chicken', 'paneer tikka', 'paneer butter masala', 'dal makhani',
      'chole', 'chole bhature', 'pav bhaji', 'vada pav', 'samosa', 'kachori', 'pakora', 'chaat', 'pani puri', 'golgappa',
      'bhel', 'fried rice', 'hakka noodles', 'manchurian', 'chowmein', 'shawarma', 'fries', 'french fries', 'nuggets',
      'pasta arrabiata', 'garlic bread', 'lassi', 'milkshake', 'shake', 'cold coffee', 'cappuccino', 'latte', 'espresso',
      'americano', 'mocha', 'frappe', 'mojito', 'mocktail', 'sundae', 'brownie', 'pastry', 'cake', 'dessert',
      'gulab jamun', 'rasgulla', 'kulfi', 'ice cream', 'combo', 'veg meal', 'non veg', 'chicken', 'mutton', 'fish curry',
      'egg curry', 'soup', 'starter', 'starters', 'main course', 'buffet', 'swiggy', 'zomato', 'dine in', 'takeaway',
      'parcel', 'tiffin', 'canteen', 'mess', 'snacks', 'breakfast', 'lunch', 'dinner', 'beverage', 'beverages', 'tea cup'],
  },
  {
    categoryId: 'clothing', subcategoryId: null,
    keywords: ['shirt', 'shirts', 't shirt', 'tshirt', 'tee', 'polo', 'jeans', 'denim', 'trouser', 'trousers', 'pant',
      'pants', 'chinos', 'kurta', 'kurti', 'saree', 'sari', 'lehenga', 'salwar', 'churidar', 'dupatta', 'dress', 'top',
      'tops', 'skirt', 'jacket', 'blazer', 'coat', 'sweater', 'sweatshirt', 'hoodie', 'cardigan', 'shorts', 'track pant',
      'trackpant', 'joggers', 'leggings', 'socks', 'innerwear', 'vest', 'brief', 'briefs', 'boxer', 'bra', 'nightwear',
      'pyjama', 'nightsuit', 'shoes', 'shoe', 'sneakers', 'sandal', 'sandals', 'slipper', 'slippers', 'chappal',
      'flip flop', 'footwear', 'heels', 'boots', 'scarf', 'stole', 'muffler', 'cap', 'belt', 'apparel', 'garment',
      'garments', 'clothing', 'clothes', 'ethnic wear', 'sherwani', 'blouse', 'frock', 'romper', 'uniform'],
  },
  {
    categoryId: 'transport', subcategoryId: null,
    keywords: ['petrol', 'diesel', 'fuel', 'cng', 'lpg auto', 'xp95', 'xtra premium', 'speed petrol', 'power petrol',
      'uber', 'ola', 'rapido', 'cab', 'taxi', 'auto rickshaw', 'auto fare', 'rickshaw', 'metro', 'metro card', 'bus',
      'bus ticket', 'bus pass', 'toll', 'parking', 'fastag', 'train', 'railway', 'irctc', 'flight', 'airfare',
      'boarding', 'ferry', 'bike taxi', 'ride', 'trip fare', 'fare', 'puncture', 'tyre', 'car wash', 'servicing',
      'engine oil'],
  },
  {
    categoryId: 'household_bills', subcategoryId: 'hb_electricity',
    keywords: ['electricity', 'electricity bill', 'power bill', 'kwh', 'units consumed', 'energy charges', 'bescom',
      'msedcl', 'mahavitaran', 'tata power', 'adani electricity', 'bses', 'tneb', 'tangedco', 'kseb', 'uppcl',
      'torrent power', 'cesc', 'wbsedcl', 'pspcl', 'tsspdcl', 'apspdcl', 'dhbvn', 'jvvnl'],
  },
  {
    categoryId: 'household_bills', subcategoryId: 'hb_water',
    keywords: ['water bill', 'water charges', 'water tax', 'jal board', 'bwssb', 'water supply', 'water tanker', 'tanker',
      'water can', '20 litre water', 'bisleri can'],
  },
  {
    categoryId: 'household_bills', subcategoryId: 'hb_wifi',
    keywords: ['wifi', 'wi fi', 'broadband', 'internet', 'fiber', 'fibre', 'fibernet', 'jiofiber', 'jio fiber',
      'airtel xstream', 'xstream fiber', 'act fibernet', 'hathway', 'excitel', 'tikona', 'bsnl ftth', 'ftth', 'router',
      'data plan', 'internet bill'],
  },
  {
    categoryId: 'household_bills', subcategoryId: 'hb_maintenance',
    keywords: ['maintenance', 'society maintenance', 'society charges', 'association', 'rwa', 'apartment charges',
      'plumber', 'electrician', 'carpenter', 'repair', 'repairs', 'pest control', 'painting'],
  },
  {
    categoryId: 'household_bills', subcategoryId: 'hb_gas',
    keywords: ['gas cylinder', 'lpg', 'lpg cylinder', 'cylinder refill', 'indane', 'hp gas', 'bharat gas', 'piped gas',
      'png', 'mahanagar gas', 'igl', 'gas bill', 'adani gas', 'gail gas'],
  },
  {
    categoryId: 'household_bills', subcategoryId: 'hb_maids',
    keywords: ['maid', 'maids', 'house help', 'househelp', 'domestic help', 'cook salary', 'cook', 'nanny',
      'babysitter', 'cleaning service', 'housekeeping', 'driver salary', 'watchman'],
  },
  {
    categoryId: 'household_bills', subcategoryId: 'hb_extra',
    keywords: ['rent', 'house rent', 'property tax', 'dth', 'dth recharge', 'tata play', 'cable tv', 'mobile recharge',
      'postpaid bill', 'phone bill', 'landline'],
  },
];

/**
 * Rules applied to MERCHANT names. `strong` merchants (restaurants, fuel stations,
 * clothing stores, utilities) determine the category of every item on their bills;
 * otherwise items are categorised individually with the merchant only as a fallback.
 */
export interface MerchantRule extends Rule {
  strong: boolean;
}

export const MERCHANT_RULES: MerchantRule[] = [
  {
    categoryId: 'food', subcategoryId: null, strong: true,
    keywords: ['restaurant', 'restro', 'resto', 'cafe', 'café', 'dhaba', 'bistro', 'eatery', 'kitchen', 'bhojanalaya',
      'canteen', 'food court', 'foods', 'sweets', 'mithai', 'bakery', 'bakers', 'caterers', 'hotel', 'biryani',
      'pizza', 'dominos', 'domino', 'pizza hut', 'mcdonald', 'mcdonalds', 'kfc', 'burger king', 'subway', 'starbucks',
      'cafe coffee day', 'ccd', 'chaayos', 'haldirams', 'bikanervala', 'barbeque nation', 'wow momo', 'faasos',
      'behrouz', 'swiggy', 'zomato', 'eatfit', 'theobroma', 'baskin robbins', 'naturals ice cream', 'dosa', 'idli',
      'udupi', 'saravana bhavan', 'a2b', 'adyar ananda bhavan', 'mtr', 'juice centre', 'chai', 'tea stall', 'lounge',
      'bar', 'brewery', 'pub', 'diner', 'grill', 'tandoor', 'punjabi', 'sagar ratna', 'haldiram'],
  },
  {
    categoryId: 'transport', subcategoryId: null, strong: true,
    keywords: ['petrol pump', 'petroleum', 'fuel station', 'filling station', 'fuels', 'indian oil', 'iocl',
      'hindustan petroleum', 'hpcl', 'bharat petroleum', 'bpcl', 'shell', 'nayara', 'essar oil', 'jio bp', 'reliance bp',
      'service station', 'uber', 'ola', 'rapido', 'metro rail', 'dmrc', 'bmrcl', 'irctc', 'redbus', 'indigo',
      'air india', 'akasa', 'spicejet', 'vistara', 'fastag', 'parking'],
  },
  {
    categoryId: 'clothing', subcategoryId: null, strong: true,
    keywords: ['zudio', 'max fashion', 'pantaloons', 'westside', 'lifestyle', 'shoppers stop', 'h&m', 'h m', 'zara',
      'uniqlo', 'reliance trends', 'trends', 'myntra', 'ajio', 'bata', 'metro shoes', 'mochi', 'puma', 'nike', 'adidas',
      'reebok', 'skechers', 'levis', 'levi s', 'allen solly', 'peter england', 'van heusen', 'louis philippe',
      'raymond', 'fabindia', 'biba', 'w for woman', 'aurelia', 'manyavar', 'mufti', 'spykar', 'jack jones',
      'only', 'vero moda', 'us polo', 'decathlon', 'garments', 'textiles', 'tailors', 'fashion', 'boutique',
      'apparels', 'footwear', 'shoe'],
  },
  {
    categoryId: 'groceries', subcategoryId: 'gr_medicines', strong: false,
    keywords: ['pharmacy', 'pharma', 'medical', 'medicals', 'chemist', 'chemists', 'druggist', 'apollo pharmacy',
      'medplus', 'netmeds', '1mg', 'pharmeasy', 'wellness forever', 'frank ross', 'guardian pharmacy', 'drug house',
      'medicos', 'clinic', 'hospital', 'diagnostics'],
  },
  {
    categoryId: 'groceries', subcategoryId: 'gr_extra', strong: false,
    keywords: ['dmart', 'd mart', 'avenue supermarts', 'reliance fresh', 'reliance smart', 'smart bazaar', 'jiomart',
      'big bazaar', 'more supermarket', 'more retail', 'spencer', 'spencers', 'star bazaar', 'nature s basket',
      'natures basket', 'easyday', 'easy day', 'vishal mega mart', 'ratnadeep', 'heritage fresh', 'nilgiris',
      'bigbasket', 'big basket', 'blinkit', 'zepto', 'instamart', 'supermarket', 'super market', 'hypermarket',
      'mart', 'general store', 'general stores', 'kirana', 'provision', 'provisions', 'departmental store',
      'department store', 'grocers', 'grocery', 'dairy', 'milk booth', 'stores', 'store'],
  },
  {
    categoryId: 'groceries', subcategoryId: 'gr_fruits', strong: false,
    keywords: ['fruit', 'fruits', 'fruit shop', 'fruit mart'],
  },
  {
    categoryId: 'groceries', subcategoryId: 'gr_vegetables', strong: false,
    keywords: ['vegetable', 'vegetables', 'sabzi', 'subzi', 'veggies', 'fresh farm', 'mandi'],
  },
  {
    categoryId: 'household_bills', subcategoryId: 'hb_electricity', strong: true,
    keywords: ['electricity', 'power distribution', 'bescom', 'msedcl', 'mahavitaran', 'tata power', 'adani electricity',
      'bses', 'tneb', 'tangedco', 'kseb', 'uppcl', 'torrent power', 'cesc'],
  },
  {
    categoryId: 'household_bills', subcategoryId: 'hb_wifi', strong: true,
    keywords: ['jiofiber', 'jio fiber', 'airtel xstream', 'act fibernet', 'hathway', 'excitel', 'broadband', 'tikona'],
  },
  {
    categoryId: 'household_bills', subcategoryId: 'hb_gas', strong: true,
    keywords: ['indane', 'hp gas', 'bharat gas', 'mahanagar gas', 'indraprastha gas', 'gas agency', 'gas service'],
  },
  {
    categoryId: 'household_bills', subcategoryId: 'hb_water', strong: true,
    keywords: ['jal board', 'bwssb', 'water supply', 'water works'],
  },
];
