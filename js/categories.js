/**
 * Category lookups and presentation.
 * Category records are configuration; nothing here mutates state.
 */

import { indexById } from './utils.js';
import { hasIcon } from './ui.js';

/** CSS custom property for a category's colour slot. */
export function categoryColor(category) {
  const slot = category && Number.isInteger(category.color) ? category.color : 8;
  return `var(--cat-${Math.min(Math.max(slot, 1), 8)})`;
}

export function categoryIconName(category) {
  const name = category && category.icon ? category.icon : 'dots';
  return hasIcon(name) ? name : 'dots';
}

export function buildCategoryIndex(state) {
  return indexById(state.categories);
}

/**
 * Resolves a category id, always returning something renderable.
 * A missing id should not happen after normalisation, but views must never
 * crash on one.
 */
export function getCategory(state, categoryId) {
  const found = state.categories.find((category) => category.id === categoryId);
  return found || { id: categoryId || 'unknown', name: 'Uncategorised', kind: 'expense', color: 8, icon: 'dots' };
}

export function categoryName(state, categoryId) {
  return getCategory(state, categoryId).name;
}

/** @param {'income'|'expense'} [kind] */
export function categoriesOfKind(state, kind) {
  const list = kind ? state.categories.filter((category) => category.kind === kind) : [...state.categories];
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

export function categoryOptions(state, kind) {
  return categoriesOfKind(state, kind).map((category) => ({ value: category.id, label: category.name }));
}

/** True when the category has any transaction, budget or recurring item. */
export function categoryInUse(state, categoryId) {
  return state.transactions.some((tx) => tx.categoryId === categoryId)
    || state.budgets.some((budget) => budget.categoryId === categoryId)
    || state.recurringItems.some((item) => item.categoryId === categoryId);
}
