/**
 * MeroHisab — Budget Management Service (Integer Paisa Engine)
 * Calculates independent Overall Monthly Budget and Category Budgets utilization,
 * resolves recurring budget rules and month-specific overrides,
 * and computes warning thresholds with exact integer Paisa precision.
 */

import { BUDGET_THRESHOLDS, EXPENSE_CATEGORIES, OVERALL_BUDGET_CATEGORY } from "../core/constants.js";
import { getCategoryLabel, getCategoryIcon, getCategoryColor, isTransactionActiveForAccount } from "./transactions.js";
import { toPaisaBigInt, fromPaisaBigInt } from "../utils/money.js";
import { formatNepaliNumber } from "../utils/formatters.js";

/**
 * Determine whether a recurring budget rule applies to a given "YYYY-MM" period.
 * Historical periods before `pausedFromPeriod` remain active even if the rule is later paused.
 */
export function isRecurringBudgetActiveForPeriod(rule, period) {
  if (!rule || !period) return false;
  if (rule.startPeriod && period < rule.startPeriod) return false;
  if (rule.endPeriod && period > rule.endPeriod) return false;
  if (rule.paused === true) {
    if (!rule.pausedFromPeriod) return false;
    if (period >= rule.pausedFromPeriod) return false;
  }
  return true;
}

/**
 * Format exact rupee amount for status messages without circular state imports.
 */
function formatMsgCurrency(amount, state) {
  const fmt = state?.settings?.currencyFormat || state?.settings?.currencyDisplay || "symbol";
  const prefix = fmt === "code" ? "NPR" : "रु";
  return `${prefix} ${formatNepaliNumber(Math.abs(amount), Number.isInteger(Number(amount)) ? 0 : 2)}`;
}

/**
 * Evaluate budget utilization thresholds and human-readable warning message.
 * Preserves legacy `status` ("safe" | "warning" | "exceeded") for backward compatibility
 * with existing tests and CSS classes, while providing 6-tier `warningLevel` & `statusMessage`.
 */
export function evaluateBudgetStatus(budgetPaisa, spentPaisa, state = null) {
  const remainingPaisa = budgetPaisa - spentPaisa;
  const remaining = fromPaisaBigInt(remainingPaisa);
  const usagePercentage = budgetPaisa > 0n ? Number((spentPaisa * 10000n) / budgetPaisa) / 100 : 0;

  let status = "safe";
  let statusLabel = "Safe";
  let warningLevel = "good";
  let warningLabel = "Good";
  let statusMessage = "You're doing well.";

  if (budgetPaisa <= 0n) {
    if (spentPaisa > 0n) {
      status = "exceeded";
      statusLabel = "Exceeded";
      warningLevel = "exceeded";
      warningLabel = "Exceeded";
      statusMessage = `You've exceeded your budget by ${formatMsgCurrency(Math.abs(remaining), state)}.`;
    }
    return { status, statusLabel, warningLevel, warningLabel, statusMessage, usagePercentage: 0 };
  }

  if (spentPaisa > budgetPaisa) {
    status = "exceeded";
    statusLabel = "Exceeded";
    warningLevel = "exceeded";
    warningLabel = "Exceeded";
    statusMessage = `You've exceeded your budget by ${formatMsgCurrency(Math.abs(remaining), state)}.`;
  } else if (spentPaisa === budgetPaisa) {
    status = "exceeded";
    statusLabel = "Exceeded";
    warningLevel = "limit_reached";
    warningLabel = "Limit reached";
    statusMessage = "You've reached your monthly spending limit.";
  } else if (usagePercentage >= 90) {
    status = "warning";
    statusLabel = "Approaching Limit";
    warningLevel = "warning";
    warningLabel = "Warning";
    statusMessage = `Warning: Only ${formatMsgCurrency(remaining, state)} remains in your monthly budget.`;
  } else if (usagePercentage >= 75) {
    status = "warning";
    statusLabel = "Approaching Limit";
    warningLevel = "caution";
    warningLabel = "Caution";
    const pctDisplay = Number.isInteger(usagePercentage) ? String(usagePercentage) : usagePercentage.toFixed(1).replace(/\.0$/, "");
    statusMessage = `You've used ${pctDisplay}% of your monthly budget. ${formatMsgCurrency(remaining, state)} remaining.`;
  } else if (usagePercentage >= 50) {
    status = "safe";
    statusLabel = "Safe";
    warningLevel = "on_track";
    warningLabel = "On track";
    statusMessage = "Keep your spending under control.";
  }

  return { status, statusLabel, warningLevel, warningLabel, statusMessage, usagePercentage };
}

/**
 * Resolve effective budgets for a given period with strict priority:
 * 1. Month-specific override (`state.budgets` with `isOverride === true`)
 * 2. One-time monthly budget (`state.budgets`)
 * 3. Applicable active recurring budget rule (`state.recurringBudgets`)
 * 4. None
 */
export function resolveEffectiveBudgetsForPeriod(state, period) {
  const periodRecords = (state?.budgets || []).filter(b => b && b.period === period);
  const recurringRules = Array.isArray(state?.recurringBudgets) ? state.recurringBudgets : [];

  const resolvedMap = new Map();

  // Step 3 (lowest priority): Applicable recurring budget rules
  const matchingRecurring = recurringRules
    .filter(r => isRecurringBudgetActiveForPeriod(r, period))
    .sort((a, b) => (a.startPeriod || "").localeCompare(b.startPeriod || ""));

  for (const r of matchingRecurring) {
    const key = r.scope === "overall" ? OVERALL_BUDGET_CATEGORY : r.category;
    resolvedMap.set(key, {
      id: `rb_eff_${r.id}_${period}`,
      recurringRuleId: r.id,
      period,
      scope: r.scope === "overall" ? "overall" : "category",
      category: key,
      amount: r.amount,
      source: "recurring",
      isRecurring: true,
      isOverride: false,
      startPeriod: r.startPeriod,
      endPeriod: r.endPeriod || null,
      paused: Boolean(r.paused),
      pausedFromPeriod: r.pausedFromPeriod || null,
      createdAt: r.createdAt || null,
      updatedAt: r.updatedAt || null
    });
  }

  // Step 2 & 1 (higher priority): One-time monthly budgets & explicit overrides
  for (const b of periodRecords) {
    const isOverall = b.scope === "overall" || b.category === OVERALL_BUDGET_CATEGORY;
    const key = isOverall ? OVERALL_BUDGET_CATEGORY : b.category;
    const matchingRule = matchingRecurring.find(r => (r.scope === "overall" ? OVERALL_BUDGET_CATEGORY : r.category) === key);
    const isOverride = Boolean(b.isOverride) || Boolean(matchingRule);

    resolvedMap.set(key, {
      ...b,
      scope: isOverall ? "overall" : "category",
      category: key,
      source: isOverride ? "override" : "one_time",
      isRecurring: Boolean(matchingRule),
      isOverride,
      recurringRuleId: matchingRule ? matchingRule.id : null
    });
  }

  const overallRecord = resolvedMap.get(OVERALL_BUDGET_CATEGORY) || null;
  const categoryRecords = [];
  for (const [key, val] of resolvedMap.entries()) {
    if (key !== OVERALL_BUDGET_CATEGORY) {
      categoryRecords.push(val);
    }
  }

  return { overallRecord, categoryRecords };
}

/**
 * Calculate budget utilization and status for a given period in a single transaction pass.
 * @param {object} state - Application state
 * @param {string} period - "YYYY-MM"
 * @returns {object}
 */
export function getBudgetAnalysis(state, period) {
  const { overallRecord, categoryRecords } = resolveEffectiveBudgetsForPeriod(state, period);

  // Single pass over active expense transactions in exact integer Paisa
  const spentByCategoryPaisa = {};
  let totalExpensesPaisa = 0n;
  for (const t of state?.transactions || []) {
    if (t && t.type === "expense" && t.dateAD && t.dateAD.startsWith(period) && isTransactionActiveForAccount(state, t)) {
      const amtPaisa = toPaisaBigInt(t.amount);
      totalExpensesPaisa += amtPaisa;
      spentByCategoryPaisa[t.category] = (spentByCategoryPaisa[t.category] || 0n) + amtPaisa;
    }
  }

  // Analyze independent Overall Monthly Budget (never sums category budget limits!)
  let overallBudget = null;
  if (overallRecord) {
    const budgetPaisa = toPaisaBigInt(overallRecord.amount);
    const spentPaisa = totalExpensesPaisa;
    const remainingPaisa = budgetPaisa - spentPaisa;
    const evalRes = evaluateBudgetStatus(budgetPaisa, spentPaisa, state);

    overallBudget = {
      ...overallRecord,
      categoryLabel: "Overall Monthly Budget",
      categoryIcon: "🎯",
      categoryColor: "var(--color-primary)",
      spent: fromPaisaBigInt(spentPaisa),
      remaining: fromPaisaBigInt(remainingPaisa),
      ...evalRes
    };
  }

  // Calculate stats for each category budget in exact integer Paisa
  const analyzedBudgets = categoryRecords.map(b => {
    const budgetPaisa = toPaisaBigInt(b.amount);
    const spentPaisa = spentByCategoryPaisa[b.category] || 0n;
    const remainingPaisa = budgetPaisa - spentPaisa;
    const evalRes = evaluateBudgetStatus(budgetPaisa, spentPaisa, state);

    return {
      ...b,
      categoryLabel: getCategoryLabel(b.category, "expense"),
      categoryIcon: getCategoryIcon(b.category),
      categoryColor: getCategoryColor(b.category),
      spent: fromPaisaBigInt(spentPaisa),
      remaining: fromPaisaBigInt(remainingPaisa),
      ...evalRes
    };
  });

  // Calculate category-budget aggregate summary in exact integer Paisa (preserved for backward compatibility)
  const totalBudgetedPaisa = categoryRecords.reduce((sum, b) => sum + toPaisaBigInt(b.amount), 0n);
  const totalSpentInBudgetedPaisa = analyzedBudgets.reduce((sum, b) => sum + toPaisaBigInt(b.spent), 0n);
  const totalRemainingPaisa = totalBudgetedPaisa - totalSpentInBudgetedPaisa;

  const totalBudgeted = fromPaisaBigInt(totalBudgetedPaisa);
  const totalSpentInBudgeted = fromPaisaBigInt(totalSpentInBudgetedPaisa);
  const totalRemaining = fromPaisaBigInt(totalRemainingPaisa);
  const overallUsagePct = totalBudgetedPaisa > 0n ? Number((totalSpentInBudgetedPaisa * 10000n) / totalBudgetedPaisa) / 100 : 0;

  let overallStatus = "safe";
  let overallStatusLabel = "Safe";
  if (overallUsagePct >= BUDGET_THRESHOLDS.EXCEEDED_MIN) {
    overallStatus = "exceeded";
    overallStatusLabel = "Over Budget";
  } else if (overallUsagePct >= 75) {
    overallStatus = "warning";
    overallStatusLabel = "Warning";
  }

  // List categories that do NOT yet have a budget in this period
  const budgetedCategoryIds = categoryRecords.map(b => b.category);
  const availableCategories = EXPENSE_CATEGORIES.filter(c => !budgetedCategoryIds.includes(c.id));

  return {
    period,
    overallBudget,
    budgets: analyzedBudgets,
    totalBudgeted,
    totalSpentInBudgeted,
    totalRemaining,
    overallUsagePct,
    overallStatus,
    overallStatusLabel,
    totalExpensesInPeriod: fromPaisaBigInt(totalExpensesPaisa),
    availableCategories,
    recurringBudgets: Array.isArray(state?.recurringBudgets) ? state.recurringBudgets : []
  };
}
