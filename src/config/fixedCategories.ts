export interface FixedSubcategory {
  id: string;
  slug: string;
  name: string;
}

export interface FixedCategory {
  id: string;
  slug: string;
  name: string;
  subcategories: FixedSubcategory[];
}

function subcategories(categorySlug: string, names: string[]): FixedSubcategory[] {
  return names.map((name) => {
    const slug = name
      .toLowerCase()
      .replace(/&/g, 'and')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return { id: `${categorySlug}-${slug}`, slug, name };
  });
}

function category(name: string, subcategoryNames: string[]): FixedCategory {
  const slug = name
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return {
    id: slug,
    slug,
    name,
    subcategories: subcategories(slug, subcategoryNames),
  };
}

export const FIXED_CATEGORIES: readonly FixedCategory[] = [
  category('Fruits', ['Fresh Fruits', 'Seasonal Fruits', 'Exotic Fruits', 'Dry Fruits']),
  category('Vegetables', ['Fresh Vegetables', 'Leafy Vegetables', 'Root Vegetables', 'Organic Vegetables']),
  category('Fish & Seafood', ['Fresh Fish', 'Frozen Fish', 'Prawns & Shrimp', 'Crab', 'Seafood']),
  category('Meat & Poultry', ['Beef', 'Mutton', 'Chicken', 'Duck', 'Eggs', 'Processed Meat']),
  category('Dairy & Milk', ['Milk', 'Yogurt', 'Cheese', 'Butter', 'Cream']),
  category('Rice & Grains', ['Miniket Rice', 'Nazirshail Rice', 'Basmati Rice', 'Brown Rice', 'Wheat', 'Oats']),
  category('Pulses & Lentils', ['Masoor Dal', 'Moong Dal', 'Chana Dal', 'Chickpeas', 'Beans']),
  category('Oil & Ghee', ['Soybean Oil', 'Mustard Oil', 'Sunflower Oil', 'Olive Oil', 'Ghee']),
  category('Spices & Masala', ['Turmeric', 'Chili Powder', 'Coriander', 'Cumin', 'Whole Spices', 'Mixed Masala']),
  category('Snacks & Instant Food', ['Chips', 'Biscuits', 'Noodles', 'Pasta', 'Instant Soup', 'Popcorn']),
  category('Bakery & Breakfast', ['Bread', 'Cakes', 'Cookies', 'Toast', 'Cereals', 'Jam', 'Honey']),
  category('Beverages', ['Juice', 'Soft Drinks', 'Water', 'Tea', 'Coffee', 'Energy Drinks']),
  category('Frozen & Ready-to-Cook', ['Frozen Vegetables', 'Frozen Snacks', 'Nuggets', 'Sausages', 'Paratha', 'Ready Meals']),
  category('Sweets & Desserts', ['Chocolate', 'Candy', 'Traditional Sweets', 'Ice Cream', 'Pudding']),
  category('Baby Food & Care', ['Baby Food', 'Cereal', 'Formula', 'Baby Snacks', 'Baby Care Essentials']),
  category('Personal Care', ['Soap', 'Shampoo', 'Toothpaste', 'Skincare', 'Hair Care', 'Hygiene Products']),
  category('Household & Cleaning', ['Detergent', 'Dishwashing', 'Floor Cleaner', 'Tissue', 'Cleaning Tools', 'Air Freshener']),
  category('Organic & Health Foods', ['Organic Food', 'Dates', 'Nuts', 'Seeds', 'Healthy Snacks', 'Natural Products']),
];

export function findFixedCategory(slug: string): FixedCategory | undefined {
  return FIXED_CATEGORIES.find((item) => item.slug === slug || item.id === slug);
}

export function validateFixedCategoryPair(categorySlug: string, subcategorySlug: string):
  { valid: true } | { valid: false; message: string } {
  const category = findFixedCategory(categorySlug);
  if (!category) return { valid: false, message: 'Unknown fixed category' };
  const subcategory = category.subcategories.find(
    (item) => item.slug === subcategorySlug || item.id === subcategorySlug
  );
  if (!subcategory) {
    return { valid: false, message: 'Subcategory does not belong to the selected category' };
  }
  return { valid: true };
}
