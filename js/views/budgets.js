/**
 * MeroHisab — Complete Monthly Budget Management View
 * Features Period Selectors (YYYY-MM), Independent Overall Monthly Budget,
 * Recurring Budget rules & Month-Specific Overrides, Category Allocation Cards,
 * and Progress Meters with 6-tier warning thresholds.
 */

import { formatCurrency, formatPercentage } from "../utils/formatters.js";
import { EXPENSE_CATEGORIES, OVERALL_BUDGET_CATEGORY } from "../core/constants.js";
import { getBudgetAnalysis } from "../services/budgets.js";
import {
  setBudget,
  deleteBudget,
  setRecurringBudget,
  updateRecurringBudget,
  togglePauseRecurringBudget,
  deleteRecurringBudget
} from "../core/state.js";
import { openModal } from "../components/modal.js";
import { showConfirmDialog } from "../components/confirm-dialog.js";
import { showToast } from "../components/toast.js";

// Active selected budget month
let selectedPeriod = "2026-10";

export function renderBudgets(container, state) {
  // If state has transactions and selectedPeriod has no transactions, budgets, or recurring rules, try latest month
  const allMonths = Array.from(
    new Set([
      ...(state.budgets || []).map(b => b.period),
      ...(state.recurringBudgets || []).map(r => r.startPeriod),
      ...(state.transactions || []).map(t => t.dateAD.slice(0, 7))
    ])
  ).sort();

  if (allMonths.length > 0 && !allMonths.includes(selectedPeriod)) {
    selectedPeriod = allMonths[allMonths.length - 1];
  }

  const analysis = getBudgetAnalysis(state, selectedPeriod);
  const overall = analysis.overallBudget;

  // Check if there is a paused recurring overall rule so user can resume it
  const pausedOverallRule = (state.recurringBudgets || []).find(
    r => r.scope === "overall" && r.paused === true && (!r.endPeriod || r.endPeriod >= selectedPeriod)
  );

  container.innerHTML = `
    <!-- Budgets Header & Controls -->
    <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--space-4); margin-bottom: var(--space-6);">
      <div>
        <h2 style="font-size: var(--font-size-xl); font-weight: var(--font-weight-bold); color: var(--text-primary); margin-bottom: 2px;">
          Monthly Budget Planning
        </h2>
        <span style="font-size: var(--font-size-xs); color: var(--text-muted);">
          Set an independent overall monthly limit and optional category limits.
        </span>
      </div>

      <div style="display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap;">
        <!-- Period Selector -->
        <div style="display: flex; align-items: center; gap: var(--space-2);">
          <label for="budget-period-select" style="font-size: var(--font-size-xs); color: var(--text-secondary); font-weight: var(--font-weight-medium);">Month:</label>
          <input
            type="month"
            id="budget-period-select"
            class="form-input"
            style="padding: 6px 10px; font-size: var(--font-size-sm); width: auto;"
            value="${selectedPeriod}"
          />
        </div>

        <button id="btn-add-budget" class="btn btn-primary">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <line x1="12" y1="5" x2="12" y2="19"></line>
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
          <span>Create Budget</span>
        </button>
      </div>
    </div>

    <!-- 1. Overall Monthly Spending Budget Card -->
    <div class="content-card" style="margin-bottom: var(--space-6); border-left: 4px solid ${overall ? (overall.status === "exceeded" ? "var(--color-expense)" : overall.status === "warning" ? "var(--color-warning, #f59e0b)" : "var(--color-primary)") : "var(--border-subtle)"};">
      <div class="content-card-header">
        <div class="card-title">
          <span>🎯</span>
          <span>Overall Monthly Budget (${selectedPeriod})</span>
          ${overall?.isRecurring ? `<span class="badge badge-method" style="margin-left: 4px;">Recurring Monthly</span>` : ""}
          ${overall?.isOverride ? `<span class="badge badge-warning" style="margin-left: 4px;">Month Override</span>` : ""}
        </div>
        <div style="display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap;">
          ${
            overall
              ? `
                <button id="btn-edit-overall-budget" class="btn btn-secondary" style="padding: 4px 10px; font-size: var(--font-size-xs);">Edit</button>
                ${
                  overall.isRecurring && overall.recurringRuleId
                    ? `<button id="btn-pause-overall-budget" class="btn btn-secondary" style="padding: 4px 10px; font-size: var(--font-size-xs);">Pause</button>`
                    : ""
                }
                <button id="btn-delete-overall-budget" class="btn btn-secondary" style="padding: 4px 10px; font-size: var(--font-size-xs); color: var(--color-expense);">Delete</button>
              `
              : `
                ${
                  pausedOverallRule
                    ? `<button id="btn-resume-overall-budget" class="btn btn-secondary" style="padding: 4px 10px; font-size: var(--font-size-xs);">Resume Recurring</button>`
                    : ""
                }
                <button id="btn-set-overall-budget" class="btn btn-primary" style="padding: 4px 12px; font-size: var(--font-size-xs);">+ Set Overall Budget</button>
              `
          }
        </div>
      </div>
      <div class="content-card-body" style="padding: var(--space-5) var(--space-6);">
        ${
          overall
            ? `
              <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: var(--space-5); align-items: center;">
                <div>
                  <div style="font-size: var(--font-size-xs); font-weight: var(--font-weight-semibold); color: var(--text-secondary); text-transform: uppercase;">
                    Monthly Limit
                  </div>
                  <div style="font-size: var(--font-size-2xl); font-weight: var(--font-weight-bold); color: var(--text-primary); margin-top: 2px;">
                    ${formatCurrency(overall.amount)}
                  </div>
                </div>

                <div>
                  <div style="font-size: var(--font-size-xs); font-weight: var(--font-weight-semibold); color: var(--text-secondary); text-transform: uppercase;">
                    Total Spent (All Expenses)
                  </div>
                  <div style="font-size: var(--font-size-2xl); font-weight: var(--font-weight-bold); color: ${overall.status === "exceeded" ? "var(--color-expense)" : "var(--text-primary)"}; margin-top: 2px;">
                    ${formatCurrency(overall.spent)}
                  </div>
                </div>

                <div>
                  <div style="font-size: var(--font-size-xs); font-weight: var(--font-weight-semibold); color: var(--text-secondary); text-transform: uppercase;">
                    ${overall.remaining >= 0 ? "Remaining" : "Over Budget By"}
                  </div>
                  <div style="font-size: var(--font-size-2xl); font-weight: var(--font-weight-bold); color: ${overall.remaining >= 0 ? "var(--color-primary)" : "var(--color-expense)"}; margin-top: 2px;">
                    ${formatCurrency(Math.abs(overall.remaining))}
                  </div>
                </div>

                <div>
                  <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; gap: var(--space-2);">
                    <span style="font-size: var(--font-size-xs); color: var(--text-secondary);">${formatPercentage(overall.usagePercentage, 2)} used</span>
                    <span class="badge badge-${overall.status}">${overall.warningLabel}</span>
                  </div>
                  <div class="progress-bar-track">
                    <div class="progress-bar-fill ${overall.status}" style="width: ${Math.min(100, Math.round(overall.usagePercentage))}%;"></div>
                  </div>
                  <div style="font-size: var(--font-size-xs); color: ${overall.status === "exceeded" ? "var(--color-expense)" : overall.status === "warning" ? "var(--color-warning, #f59e0b)" : "var(--text-muted)"}; margin-top: 6px;">
                    ${escapeHtml(overall.statusMessage)}
                  </div>
                </div>
              </div>
            `
            : `
              <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--space-3);">
                <div>
                  <div style="font-size: var(--font-size-sm); color: var(--text-secondary);">
                    No overall monthly budget set for ${selectedPeriod}.
                  </div>
                  <div style="font-size: var(--font-size-xs); color: var(--text-muted); margin-top: 2px;">
                    Total expenses recorded this month: <strong>${formatCurrency(analysis.totalExpensesInPeriod)}</strong>
                    ${pausedOverallRule ? ` • Recurring rule (${formatCurrency(pausedOverallRule.amount)}) is paused from ${pausedOverallRule.pausedFromPeriod}.` : ""}
                  </div>
                </div>
              </div>
            `
        }
      </div>
    </div>

    <!-- 2. Category Budgets Summary Card (Existing functionality preserved) -->
    <div class="content-card" style="margin-bottom: var(--space-6);">
      <div class="content-card-body" style="padding: var(--space-5) var(--space-6);">
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--space-6); align-items: center;">
          <div>
            <div style="font-size: var(--font-size-xs); font-weight: var(--font-weight-semibold); color: var(--text-secondary); text-transform: uppercase;">
              Total Category Budgets
            </div>
            <div style="font-size: var(--font-size-2xl); font-weight: var(--font-weight-bold); color: var(--text-primary); margin-top: 2px;">
              ${formatCurrency(analysis.totalBudgeted)}
            </div>
          </div>

          <div>
            <div style="font-size: var(--font-size-xs); font-weight: var(--font-weight-semibold); color: var(--text-secondary); text-transform: uppercase;">
              Total Spent in Budgeted
            </div>
            <div style="font-size: var(--font-size-2xl); font-weight: var(--font-weight-bold); color: ${analysis.overallUsagePct >= 100 ? "var(--color-expense)" : "var(--text-primary)"}; margin-top: 2px;">
              ${formatCurrency(analysis.totalSpentInBudgeted)}
            </div>
          </div>

          <div>
            <div style="font-size: var(--font-size-xs); font-weight: var(--font-weight-semibold); color: var(--text-secondary); text-transform: uppercase;">
              Remaining Unspent
            </div>
            <div style="font-size: var(--font-size-2xl); font-weight: var(--font-weight-bold); color: ${analysis.totalRemaining >= 0 ? "var(--color-primary)" : "var(--color-expense)"}; margin-top: 2px;">
              ${analysis.totalRemaining >= 0 ? "" : "-"}${formatCurrency(Math.abs(analysis.totalRemaining))}
            </div>
          </div>

          <div>
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;">
              <span style="font-size: var(--font-size-xs); color: var(--text-secondary);">Category Utilization</span>
              <span class="badge badge-${analysis.overallStatus}">${analysis.overallStatusLabel} (${formatPercentage(analysis.overallUsagePct)})</span>
            </div>
            <div class="progress-bar-track">
              <div class="progress-bar-fill ${analysis.overallStatus}" style="width: ${Math.min(100, Math.round(analysis.overallUsagePct))}%;"></div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Category Budgets Grid -->
    <div style="margin-bottom: var(--space-4); display: flex; align-items: center; justify-content: space-between;">
      <h3 style="font-size: var(--font-size-base); font-weight: var(--font-weight-bold); color: var(--text-primary);">
        Category Limits for ${selectedPeriod}
      </h3>
      <span style="font-size: var(--font-size-xs); color: var(--text-muted);">
        ${analysis.budgets.length} Category Budgets Configured
      </span>
    </div>

    ${
      analysis.budgets.length === 0
        ? `
      <div class="content-card">
        <div class="content-card-body">
          <div class="placeholder-box" style="padding: var(--space-10) var(--space-6);">
            <div style="font-size: 2.5rem; margin-bottom: var(--space-2);">🎯</div>
            <div class="placeholder-title" style="font-size: var(--font-size-base);">No Category Budgets Configured for ${selectedPeriod}</div>
            <div class="placeholder-desc">
              Create category budgets to establish spending guardrails for specific categories this month.
            </div>
            <button id="btn-empty-add-budget" class="btn btn-primary" style="margin-top: var(--space-4);">
              + Set First Category Budget for ${selectedPeriod}
            </button>
          </div>
        </div>
      </div>
    `
        : `
      <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: var(--space-5);">
        ${analysis.budgets
          .map(
            b => `
          <div class="content-card" style="border-top: 3px solid ${b.categoryColor};">
            <div class="content-card-body" style="padding: var(--space-5);">
              <!-- Card Header -->
              <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: var(--space-4); gap: var(--space-2);">
                <div style="display: flex; align-items: center; gap: var(--space-3); min-width: 0;">
                  <div class="tx-category-icon" style="background-color: ${b.categoryColor}18; border-color: ${b.categoryColor}40;">
                    ${b.categoryIcon}
                  </div>
                  <div style="min-width: 0;">
                    <div style="font-weight: var(--font-weight-semibold); color: var(--text-primary);">
                      ${escapeHtml(b.categoryLabel)}
                    </div>
                    <div style="font-size: var(--font-size-xs); color: var(--text-muted); display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                      <span>Limit: ${formatCurrency(b.amount)}</span>
                      ${b.isRecurring ? `<span class="badge badge-method" style="font-size: 0.65rem;">Recurring</span>` : ""}
                      ${b.isOverride ? `<span class="badge badge-warning" style="font-size: 0.65rem;">Override</span>` : ""}
                    </div>
                  </div>
                </div>

                <span class="badge badge-${b.status}">${b.warningLabel}</span>
              </div>

              <!-- Meter Bar -->
              <div style="margin-bottom: var(--space-3);">
                <div style="display: flex; justify-content: space-between; font-size: var(--font-size-xs); margin-bottom: 6px;">
                  <span style="color: var(--text-secondary);">Spent: <strong>${formatCurrency(b.spent)}</strong></span>
                  <span style="font-weight: var(--font-weight-bold); color: var(--text-primary);">${formatPercentage(b.usagePercentage)}</span>
                </div>
                <div class="progress-bar-track">
                  <div class="progress-bar-fill ${b.status}" style="width: ${Math.min(100, Math.round(b.usagePercentage))}%;"></div>
                </div>
              </div>

              <!-- Remaining / Overspent Note & Actions -->
              <div style="display: flex; align-items: center; justify-content: space-between; padding-top: var(--space-3); border-top: 1px solid var(--border-subtle); font-size: var(--font-size-xs);">
                <div>
                  ${
                    b.remaining >= 0
                      ? `<span style="color: var(--text-muted);">Remaining: <strong style="color: var(--color-primary);">${formatCurrency(b.remaining)}</strong></span>`
                      : `<span style="color: var(--color-expense); font-weight: var(--font-weight-semibold);">Over by ${formatCurrency(Math.abs(b.remaining))}</span>`
                  }
                </div>

                <div style="display: flex; gap: var(--space-1);">
                  <button class="btn-icon btn-edit-budget" data-id="${b.id}" data-category="${b.category}" title="Edit Budget" style="width: 28px; height: 28px; font-size: 0.75rem;">
                    ✏️
                  </button>
                  ${
                    b.isRecurring && b.recurringRuleId
                      ? `<button class="btn-icon btn-pause-budget" data-rule-id="${b.recurringRuleId}" title="Pause Recurring Budget" style="width: 28px; height: 28px; font-size: 0.75rem;">⏸️</button>`
                      : ""
                  }
                  <button class="btn-icon btn-delete-budget" data-id="${b.id}" data-category="${b.category}" data-source="${b.source || "one_time"}" data-rule-id="${b.recurringRuleId || ""}" title="Delete Budget" style="width: 28px; height: 28px; font-size: 0.75rem; color: var(--color-expense);">
                    🗑️
                  </button>
                </div>
              </div>
            </div>
          </div>
        `
          )
          .join("")}
      </div>
    `
    }
  `;

  // Bind Events
  const periodSelect = container.querySelector("#budget-period-select");
  if (periodSelect) {
    periodSelect.addEventListener("change", e => {
      if (e.target.value) {
        selectedPeriod = e.target.value;
        renderBudgets(container, state);
      }
    });
  }

  const addBtn = container.querySelector("#btn-add-budget");
  if (addBtn) {
    addBtn.addEventListener("click", () => openBudgetModal(null, selectedPeriod));
  }

  const emptyAddBtn = container.querySelector("#btn-empty-add-budget");
  if (emptyAddBtn) {
    emptyAddBtn.addEventListener("click", () => openBudgetModal({ scope: "category", period: selectedPeriod }, selectedPeriod));
  }

  const setOverallBtn = container.querySelector("#btn-set-overall-budget");
  if (setOverallBtn) {
    setOverallBtn.addEventListener("click", () => openBudgetModal({ scope: "overall", category: OVERALL_BUDGET_CATEGORY, period: selectedPeriod }, selectedPeriod));
  }

  const editOverallBtn = container.querySelector("#btn-edit-overall-budget");
  if (editOverallBtn && overall) {
    editOverallBtn.addEventListener("click", () => openBudgetModal(overall, selectedPeriod));
  }

  const pauseOverallBtn = container.querySelector("#btn-pause-overall-budget");
  if (pauseOverallBtn && overall?.recurringRuleId) {
    pauseOverallBtn.addEventListener("click", async () => {
      const confirmed = await showConfirmDialog({
        title: "Pause Recurring Overall Budget",
        message: `Pause the recurring Overall Monthly Budget starting from ${selectedPeriod}? Previous months' budgets will remain unchanged.`,
        confirmLabel: "Pause Budget",
        isDestructive: false
      });
      if (confirmed) {
        const res = await togglePauseRecurringBudget({ id: overall.recurringRuleId, paused: true, effectivePeriod: selectedPeriod });
        if (res && res.success) {
          showToast(`Overall recurring budget paused from ${selectedPeriod}.`, "info");
        } else {
          showToast(res?.error || "Failed to pause recurring budget.", "error");
        }
      }
    });
  }

  const resumeOverallBtn = container.querySelector("#btn-resume-overall-budget");
  if (resumeOverallBtn && pausedOverallRule) {
    resumeOverallBtn.addEventListener("click", async () => {
      const res = await togglePauseRecurringBudget({ id: pausedOverallRule.id, paused: false, effectivePeriod: selectedPeriod });
      if (res && res.success) {
        showToast(`Overall recurring budget resumed from ${selectedPeriod}.`, "success");
      } else {
        showToast(res?.error || "Failed to resume recurring budget.", "error");
      }
    });
  }

  const deleteOverallBtn = container.querySelector("#btn-delete-overall-budget");
  if (deleteOverallBtn && overall) {
    deleteOverallBtn.addEventListener("click", async () => {
      const isPureRecurring = overall.source === "recurring" && overall.recurringRuleId;
      const confirmed = await showConfirmDialog({
        title: "Delete Overall Budget",
        message: isPureRecurring
          ? `Delete this recurring Overall Monthly Budget rule? Recorded transactions will not be deleted.`
          : `Delete the Overall Monthly Budget for ${selectedPeriod}? Recorded transactions will not be deleted.`,
        confirmLabel: "Delete Budget",
        isDestructive: true
      });
      if (confirmed) {
        const res = isPureRecurring
          ? await deleteRecurringBudget(overall.recurringRuleId)
          : await deleteBudget(overall.id);
        if (res && res.success) {
          showToast("Overall budget deleted successfully.", "info");
        } else {
          showToast(res?.error || "Failed to delete budget.", "error");
        }
      }
    });
  }

  container.querySelectorAll(".btn-edit-budget").forEach(btn => {
    btn.addEventListener("click", () => {
      const cat = btn.getAttribute("data-category");
      const budget = analysis.budgets.find(b => b.category === cat);
      if (budget) openBudgetModal(budget, selectedPeriod);
    });
  });

  container.querySelectorAll(".btn-pause-budget").forEach(btn => {
    btn.addEventListener("click", async () => {
      const ruleId = btn.getAttribute("data-rule-id");
      if (!ruleId) return;
      const confirmed = await showConfirmDialog({
        title: "Pause Recurring Budget",
        message: `Pause this recurring budget starting from ${selectedPeriod}? Previous months will remain unchanged.`,
        confirmLabel: "Pause Budget",
        isDestructive: false
      });
      if (confirmed) {
        const res = await togglePauseRecurringBudget({ id: ruleId, paused: true, effectivePeriod: selectedPeriod });
        if (res && res.success) {
          showToast("Recurring budget paused.", "info");
        } else {
          showToast(res?.error || "Failed to pause recurring budget.", "error");
        }
      }
    });
  });

  container.querySelectorAll(".btn-delete-budget").forEach(btn => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-id");
      const cat = btn.getAttribute("data-category");
      const source = btn.getAttribute("data-source");
      const ruleId = btn.getAttribute("data-rule-id");
      const isPureRecurring = source === "recurring" && ruleId;

      const confirmed = await showConfirmDialog({
        title: "Delete Budget",
        message: isPureRecurring
          ? `Are you sure you want to delete the recurring ${cat} budget rule? Tracked transactions will not be deleted.`
          : `Are you sure you want to delete the ${cat} budget for ${selectedPeriod}? Tracked transactions will not be deleted.`,
        confirmLabel: "Delete Budget",
        isDestructive: true
      });

      if (confirmed) {
        const res = isPureRecurring
          ? await deleteRecurringBudget(ruleId)
          : await deleteBudget(id);
        if (res && res.success) {
          showToast("Budget deleted successfully.", "info");
        } else {
          showToast(res?.error || "Failed to delete budget.", "error");
        }
      }
    });
  });
}

/**
 * Open Modal to Create or Edit an Overall or Category Budget (with optional monthly recurrence).
 * @param {object} [existingBudget=null]
 * @param {string} [defaultPeriod="2026-10"]
 */
export function openBudgetModal(existingBudget = null, defaultPeriod = "2026-10") {
  const isEditing = Boolean(existingBudget && existingBudget.id);
  const period = existingBudget?.period || defaultPeriod;
  const initialScope = existingBudget?.scope === "overall" || existingBudget?.category === OVERALL_BUDGET_CATEGORY
    ? "overall"
    : "category";
  const initialCategory = existingBudget && initialScope === "category" ? existingBudget.category : (EXPENSE_CATEGORIES[0]?.id || "");
  const initialAmount = existingBudget?.amount ?? "";
  const isRecurring = Boolean(existingBudget?.isRecurring && existingBudget?.recurringRuleId);

  const formHtml = `
    <form id="budget-form" onsubmit="return false;">
      <div class="form-group">
        <label class="form-label">Budget Type *</label>
        <select id="budget-modal-scope" class="form-select" ${isEditing ? "disabled" : ""}>
          <option value="overall" ${initialScope === "overall" ? "selected" : ""}>Overall Monthly Budget (All Expenses)</option>
          <option value="category" ${initialScope === "category" ? "selected" : ""}>Category Budget</option>
        </select>
        ${isEditing ? "<span class='input-help'>Budget type cannot be changed while editing.</span>" : ""}
      </div>

      <div class="form-group">
        <label class="form-label">${isRecurring ? "Effective Month *" : "Budget Period (Month) *"}</label>
        <input
          type="month"
          id="budget-modal-period"
          class="form-input"
          value="${period}"
          ${isEditing && !isRecurring ? "readonly style='background-color: var(--bg-card-subtle);'" : ""}
          required
        />
      </div>

      <div class="form-group" id="budget-modal-category-group" style="${initialScope === "overall" ? "display: none;" : ""}">
        <label class="form-label">Expense Category *</label>
        <select id="budget-modal-category" class="form-select" ${isEditing ? "disabled" : ""}>
          ${EXPENSE_CATEGORIES.map(
            c => `<option value="${c.id}" ${initialCategory === c.id ? "selected" : ""}>${c.label} (${c.nepaliLabel})</option>`
          ).join("")}
        </select>
        ${isEditing ? "<span class='input-help'>Category cannot be changed while editing.</span>" : ""}
      </div>

      <div class="form-group">
        <label class="form-label">Monthly Spending Limit (NPR / रुपैयाँ) *</label>
        <input
          type="number"
          id="budget-modal-amount"
          class="form-input"
          placeholder="e.g. 15000"
          min="0.01"
          step="any"
          value="${initialAmount}"
          required
        />
        <span class="input-help">Thresholds: &lt;50% Good, 50–74% On track, 75–89% Caution, 90–99% Warning, 100%+ Limit reached / Exceeded.</span>
      </div>

      ${
        isEditing && isRecurring
          ? `
            <div class="form-group">
              <label class="form-label">Apply Change To</label>
              <select id="budget-modal-edit-mode" class="form-select">
                <option value="month_only">Only ${period} (override this month only)</option>
                <option value="future">From ${period} onward (update recurring rule)</option>
              </select>
              <span class="input-help">Previous months will always keep their original limits.</span>
            </div>
          `
          : `
            <div class="form-group">
              <label style="display: flex; align-items: center; gap: var(--space-2); cursor: pointer; font-size: var(--font-size-sm); color: var(--text-primary);">
                <input type="checkbox" id="budget-modal-recurring" ${isRecurring ? "checked" : ""} />
                <span>Repeat this budget every month</span>
              </label>
              <span class="input-help">Automatically applies to future months starting from the selected period.</span>
            </div>
          `
      }

      <div id="budget-modal-error" class="form-error" style="display: none;"></div>
    </form>
  `;

  openModal({
    title: isEditing
      ? (initialScope === "overall" ? "Edit Overall Monthly Budget" : "Edit Budget Limit")
      : "Create Budget",
    contentHtml: formHtml,
    saveLabel: isEditing ? "Save Budget" : "Create Budget",
    onOpen: modalBody => {
      const scopeSelect = modalBody.querySelector("#budget-modal-scope");
      const catGroup = modalBody.querySelector("#budget-modal-category-group");
      if (scopeSelect && catGroup) {
        scopeSelect.addEventListener("change", () => {
          catGroup.style.display = scopeSelect.value === "overall" ? "none" : "";
        });
      }
    },
    onSave: async modalBody => {
      const scope = modalBody.querySelector("#budget-modal-scope").value;
      const budgetPeriod = modalBody.querySelector("#budget-modal-period").value;
      const category = scope === "overall"
        ? OVERALL_BUDGET_CATEGORY
        : modalBody.querySelector("#budget-modal-category").value;
      const amount = Number(modalBody.querySelector("#budget-modal-amount").value);
      const errorDiv = modalBody.querySelector("#budget-modal-error");
      const editModeEl = modalBody.querySelector("#budget-modal-edit-mode");
      const recurringEl = modalBody.querySelector("#budget-modal-recurring");

      let result;
      if (isEditing && isRecurring && editModeEl) {
        if (editModeEl.value === "future") {
          result = await updateRecurringBudget({
            id: existingBudget.recurringRuleId,
            amount,
            effectivePeriod: budgetPeriod
          });
        } else {
          result = await setBudget({
            period: budgetPeriod,
            scope,
            category,
            amount,
            isOverride: true
          });
        }
      } else if (!isEditing && recurringEl && recurringEl.checked) {
        result = await setRecurringBudget({
          scope,
          category,
          amount,
          startPeriod: budgetPeriod
        });
      } else if (isEditing && existingBudget.source === "recurring" && !isRecurring) {
        result = await setBudget({
          period: budgetPeriod,
          scope,
          category,
          amount,
          isOverride: true
        });
      } else {
        result = await setBudget({
          id: isEditing && existingBudget.source !== "recurring" ? existingBudget.id : undefined,
          period: budgetPeriod,
          scope,
          category,
          amount,
          ...(isEditing && existingBudget.isOverride ? { isOverride: true } : {})
        });
      }

      if (!result || !result.success) {
        errorDiv.textContent = (result?.errors || [result?.error || "Failed to save budget."]).join(" ");
        errorDiv.style.display = "block";
        return false;
      }

      showToast(isEditing ? "Budget updated successfully!" : "Budget created successfully!", "success");
      return true;
    }
  });
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
