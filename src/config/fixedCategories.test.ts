import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FIXED_CATEGORIES,
  findFixedCategory,
  validateFixedCategoryPair,
} from './fixedCategories.js';

test('fixed category catalog contains all 18 main categories', () => {
  assert.equal(FIXED_CATEGORIES.length, 18);
  assert.deepEqual(
    FIXED_CATEGORIES.map((category) => category.name),
    [
      'Fruits',
      'Vegetables',
      'Fish & Seafood',
      'Meat & Poultry',
      'Dairy & Milk',
      'Rice & Grains',
      'Pulses & Lentils',
      'Oil & Ghee',
      'Spices & Masala',
      'Snacks & Instant Food',
      'Bakery & Breakfast',
      'Beverages',
      'Frozen & Ready-to-Cook',
      'Sweets & Desserts',
      'Baby Food & Care',
      'Personal Care',
      'Household & Cleaning',
      'Organic & Health Foods',
    ]
  );
});

test('fixed category subcategories are resolvable and parent-checked', () => {
  const fruits = findFixedCategory('fruits');
  assert.ok(fruits);
  assert.ok(fruits.subcategories.some((item) => item.slug === 'fresh-fruits'));
  assert.equal(validateFixedCategoryPair('fruits', 'fresh-fruits').valid, true);
  assert.equal(validateFixedCategoryPair('fruits', 'milk').valid, false);
  assert.equal(validateFixedCategoryPair('unknown', 'milk').valid, false);
});
