/**
 * MeroHisab — Comprehensive Overall Monthly Budget & Recurring Budget Tests
 * Verifies Scenarios A-G, exact integer paisa precision, warning thresholds,
 * recurring rule history preservation, overrides, pause/resume, migration
 * idempotency, validation, and backup/restore backward compatibility.
 */

import {
  getState,
  dispatch,
  setBudget,
  deleteBudget,
  setRecurringBudget,
  updateRecurringBudget,
  togglePauseRecurringBudget,
  deleteRecurringBudget,
  shiftMonthPeriod,
  migrateV2toV3,
  computeStateFingerprint,
  restoreBackup
} from "../js/core/state.js";
import { OVERALL_BUDGET_CATEGORY } from "../js/core/constants.js";
import { Validator } from "../js/core/validator.js";
import { getBudgetAnalysis, evaluateBudgetStatus, resolveEffectiveBudgetsForPeriod } from "../js/services/budgets.js";
import { toPaisaBigInt } from "../js/utils/money.js";
import { generateBackupJsonString } from "../js/utils/file-io.js";
import { generateFinancialInsights } from "../js/services/insights.js";
import { __configureMockIdb, __disableMockIdb } from "../js/utils/indexed-db.js";

let passed = 0;
let failed = 0;

function assert(condition, label, detail = "") {
  if (condition) {
    console.log(`  ✓ ${label}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${label}${detail ? " — " + detail : ""}`);
    failed++;
  }
}

async function runTests() {
  console.log("================================================================================");
  console.log("MeroHisab: Overall Monthly Budget & Recurring Budget Test Suite");
  console.log("================================================================================");

  __configureMockIdb({ initialData: null });

  // Start from a clean personal ledger with enough balance for expense tests
  let res = await dispatch("INITIALIZE_PERSONAL_LEDGER", {
    initialBalance: 100000,
    initialBalanceDate: "2026-01-01",
    accountName: "Cash Wallet"
  });
  assert(res.success, "Setup: Clean personal ledger initialized");

  // Add a second account for transfer exclusion tests
  res = await dispatch("ADD_ACCOUNT", {
    id: "acc_bank",
    name: "Nabil Bank",
    type: "bank",
    openingBalance: 50000,
    openingBalanceDate: "2026-01-01",
    overdraftEnabled: false,
    archived: false
  });
  assert(res.success, "Setup: Second bank account added");

  // ----------------------------------------------------------------------------
  // SCENARIO A: Overall recurring budget applies to future months
  // ----------------------------------------------------------------------------
  console.log("\n[1] Scenario A: Overall Recurring Budget...");
  res = await setRecurringBudget({
    scope: "overall",
    category: OVERALL_BUDGET_CATEGORY,
    amount: 15000,
    startPeriod: "2026-01"
  });
  assert(res.success, "Create recurring overall budget of NPR 15,000 starting 2026-01");
  const overallRuleId = res.recurringBudget.id;

  const janAnalysis = getBudgetAnalysis(getState(), "2026-01");
  const febAnalysis = getBudgetAnalysis(getState(), "2026-02");
  const marAnalysis = getBudgetAnalysis(getState(), "2026-03");
  const preAnalysis = getBudgetAnalysis(getState(), "2025-12");

  assert(janAnalysis.overallBudget?.amount === 15000 && janAnalysis.overallBudget?.isRecurring === true, "2026-01 resolves recurring NPR 15,000");
  assert(febAnalysis.overallBudget?.amount === 15000 && febAnalysis.overallBudget?.spent === 0, "2026-02 automatically resolves NPR 15,000 with independent 0 spending");
  assert(marAnalysis.overallBudget?.amount === 15000, "2026-03 automatically resolves NPR 15,000");
  assert(preAnalysis.overallBudget === null, "2025-12 (before startPeriod) has no overall budget");

  // Reject duplicate/overlapping recurring overall rule
  const dupRule = await setRecurringBudget({
    scope: "overall",
    category: OVERALL_BUDGET_CATEGORY,
    amount: 20000,
    startPeriod: "2026-02"
  });
  assert(dupRule.success === false, "Duplicate/overlapping overall recurring rule rejected");

  // ----------------------------------------------------------------------------
  // SCENARIO B: Expenses across multiple categories without category budgets
  // ----------------------------------------------------------------------------
  console.log("\n[2] Scenario B: Multi-Category Expenses (No Category Budgets)...");
  const expenses = [
    { category: "food_dining", amount: 3000, description: "Food" },
    { category: "travel", amount: 2000, description: "Travel" },
    { category: "family", amount: 2500, description: "Family" },
    { category: "entertainment", amount: 1000, description: "Entertainment" },
    { category: "utilities", amount: 1500, description: "Installment/Utility" },
    { category: "other_expenses", amount: 1000, description: "Other" }
  ];
  for (const e of expenses) {
    const r = await dispatch("ADD_TRANSACTION", {
      type: "expense",
      accountId: "acc_default_cash",
      amount: e.amount,
      category: e.category,
      description: e.description,
      dateAD: "2026-01-10",
      paymentMethod: "cash"
    });
    assert(r.success, `Added expense ${e.description}: NPR ${e.amount}`);
  }

  // Add income (must be EXCLUDED from overall budget spending)
  res = await dispatch("ADD_TRANSACTION", {
    type: "income",
    accountId: "acc_default_cash",
    amount: 50000,
    category: "salary",
    description: "Salary",
    dateAD: "2026-01-05",
    paymentMethod: "bank_transfer"
  });
  assert(res.success, "Added income (must be excluded from overall budget)");

  // Add internal transfer (must be EXCLUDED from overall budget spending)
  res = await dispatch("ADD_TRANSFER", {
    fromAccountId: "acc_default_cash",
    toAccountId: "acc_bank",
    amount: 5000,
    dateAD: "2026-01-12",
    description: "Savings Transfer",
    paymentMethod: "bank_transfer"
  });
  assert(res.success, "Added internal transfer (must be excluded from overall budget)");

  // Add an unprocessed recurring rule (must NOT affect spending!)
  res = await dispatch("ADD_RECURRING_RULE", {
    title: "Future Rent",
    type: "expense",
    accountId: "acc_default_cash",
    amount: 12000,
    category: "housing_rent",
    paymentMethod: "bank_transfer",
    schedule: { frequency: "monthly", interval: 1, startDate: "2026-01-15" }
  });
  assert(res.success, "Added unprocessed recurring expense rule (must NOT affect spending)");

  const bAnalysis = getBudgetAnalysis(getState(), "2026-01");
  assert(bAnalysis.overallBudget.spent === 11000, `Scenario B: Spent is exact NPR 11,000 (got ${bAnalysis.overallBudget.spent})`);
  assert(bAnalysis.overallBudget.amount === 15000, "Scenario B: Limit is NPR 15,000");
  assert(bAnalysis.overallBudget.remaining === 4000, `Scenario B: Remaining is NPR 4,000 (got ${bAnalysis.overallBudget.remaining})`);
  assert(bAnalysis.overallBudget.usagePercentage === 73.33, `Scenario B: Usage is 73.33% (got ${bAnalysis.overallBudget.usagePercentage})`);
  assert(bAnalysis.overallBudget.warningLevel === "on_track" && bAnalysis.overallBudget.status === "safe", "Scenario B: 73.33% is On track (safe)");
  assert(bAnalysis.budgets.length === 0, "Scenario B: Works with zero category budgets");

  // Verify February spending stays independent (0)
  const febCheck = getBudgetAnalysis(getState(), "2026-02");
  assert(febCheck.overallBudget.spent === 0 && febCheck.overallBudget.remaining === 15000, "February spending resets independently of January");

  // ----------------------------------------------------------------------------
  // SCENARIO C: Category budgets alongside overall budget (no double-limit sum)
  // ----------------------------------------------------------------------------
  console.log("\n[3] Scenario C: Category Budgets Alongside Overall Budget...");
  res = await setBudget({ period: "2026-01", category: "food_dining", amount: 4000 });
  assert(res.success, "Created Food category budget NPR 4,000");
  res = await setBudget({ period: "2026-01", category: "travel", amount: 2000 });
  assert(res.success, "Created Travel category budget NPR 2,000");

  const cAnalysis = getBudgetAnalysis(getState(), "2026-01");
  assert(cAnalysis.overallBudget.amount === 15000, "Overall budget limit remains NPR 15,000 (not 15,000 + 4,000 + 2,000)");
  assert(cAnalysis.overallBudget.spent === 11000, "Overall spent remains NPR 11,000");
  const foodB = cAnalysis.budgets.find(b => b.category === "food_dining");
  const travelB = cAnalysis.budgets.find(b => b.category === "travel");
  assert(foodB && foodB.spent === 3000 && foodB.remaining === 1000, "Food budget independently counts NPR 3,000 spent, NPR 1,000 remaining");
  assert(travelB && travelB.spent === 2000 && travelB.remaining === 0 && travelB.warningLevel === "limit_reached", "Travel budget at 100% is limit_reached");
  assert(cAnalysis.totalBudgeted === 6000, "Category totalBudgeted excludes overall budget (exact NPR 6,000)");

  // ----------------------------------------------------------------------------
  // SCENARIO D: Warning Thresholds (6-tier exact checks)
  // ----------------------------------------------------------------------------
  console.log("\n[4] Scenario D: Warning Thresholds...");
  const tGood = evaluateBudgetStatus(toPaisaBigInt(10000), toPaisaBigInt(4000));
  assert(tGood.warningLevel === "good" && tGood.status === "safe", "40% -> Good (safe)");

  const tOnTrack = evaluateBudgetStatus(toPaisaBigInt(10000), toPaisaBigInt(5000));
  assert(tOnTrack.warningLevel === "on_track" && tOnTrack.status === "safe", "50% -> On track (safe)");

  const tCaution = evaluateBudgetStatus(toPaisaBigInt(15000), toPaisaBigInt(11250));
  assert(tCaution.warningLevel === "caution" && tCaution.status === "warning" && tCaution.statusMessage.includes("75%"), "75% -> Caution with 75% message");

  const tWarning = evaluateBudgetStatus(toPaisaBigInt(15000), toPaisaBigInt(13500));
  assert(tWarning.warningLevel === "warning" && tWarning.status === "warning" && tWarning.statusMessage.includes("1,500"), "90% -> Warning with remaining amount");

  const tLimit = evaluateBudgetStatus(toPaisaBigInt(15000), toPaisaBigInt(15000));
  assert(tLimit.warningLevel === "limit_reached" && tLimit.status === "exceeded", "100% -> Limit reached (exceeded CSS)");

  const tOver = evaluateBudgetStatus(toPaisaBigInt(15000), toPaisaBigInt(15500));
  assert(tOver.warningLevel === "exceeded" && tOver.status === "exceeded" && tOver.statusMessage.includes("500"), ">100% -> Exceeded with exact overspend NPR 500");

  // Insights should surface overall budget warning
  const janInsights = generateFinancialInsights(getState(), "2026-01");
  assert(Array.isArray(janInsights) && janInsights.length > 0, "Insights generated cleanly with overall budget");

  // Exact paisa precision check (1.00 - 0.80 === 0.20)
  const paisaState = {
    accounts: [{ id: "acc_p", openingBalance: 100, openingBalanceDate: "2026-01-01" }],
    transactions: [{ type: "expense", accountId: "acc_p", amount: 0.8, category: "food_dining", dateAD: "2026-01-02" }],
    budgets: [{ id: "bg_p", period: "2026-01", scope: "overall", category: "overall", amount: 1.0 }],
    recurringBudgets: []
  };
  const paisaRes = getBudgetAnalysis(paisaState, "2026-01");
  assert(paisaRes.overallBudget.remaining === 0.2, `Exact paisa precision: 1.00 - 0.80 === 0.20 (got ${paisaRes.overallBudget.remaining})`);

  // ----------------------------------------------------------------------------
  // SCENARIO E: Recurring amount change preserves previous months
  // ----------------------------------------------------------------------------
  console.log("\n[5] Scenario E: Recurring Amount Change Preserves History...");
  res = await updateRecurringBudget({
    id: overallRuleId,
    amount: 18000,
    effectivePeriod: "2026-04"
  });
  assert(res.success, "Updated recurring overall budget to NPR 18,000 effective 2026-04");
  const aprRuleId = res.recurringBudget.id;

  assert(getBudgetAnalysis(getState(), "2026-01").overallBudget.amount === 15000, "2026-01 retains NPR 15,000");
  assert(getBudgetAnalysis(getState(), "2026-02").overallBudget.amount === 15000, "2026-02 retains NPR 15,000");
  assert(getBudgetAnalysis(getState(), "2026-03").overallBudget.amount === 15000, "2026-03 retains NPR 15,000");
  assert(getBudgetAnalysis(getState(), "2026-04").overallBudget.amount === 18000, "2026-04 uses NPR 18,000");
  assert(getBudgetAnalysis(getState(), "2026-05").overallBudget.amount === 18000, "2026-05 uses NPR 18,000");

  // ----------------------------------------------------------------------------
  // SCENARIO F: Month-specific override does not alter recurring rule
  // ----------------------------------------------------------------------------
  console.log("\n[6] Scenario F: Month-Specific Override...");
  res = await setBudget({
    period: "2026-02",
    scope: "overall",
    category: OVERALL_BUDGET_CATEGORY,
    amount: 18000,
    isOverride: true
  });
  assert(res.success, "Set February override to NPR 18,000");
  assert(getBudgetAnalysis(getState(), "2026-02").overallBudget.amount === 18000 && getBudgetAnalysis(getState(), "2026-02").overallBudget.isOverride === true, "2026-02 resolves override NPR 18,000");
  assert(getBudgetAnalysis(getState(), "2026-03").overallBudget.amount === 15000 && getBudgetAnalysis(getState(), "2026-03").overallBudget.isOverride === false, "2026-03 automatically returns to NPR 15,000");

  // ----------------------------------------------------------------------------
  // PAUSE & RESUME RECURRING BUDGET
  // ----------------------------------------------------------------------------
  console.log("\n[7] Pause & Resume Recurring Budget...");
  res = await togglePauseRecurringBudget({ id: aprRuleId, paused: true, effectivePeriod: "2026-06" });
  assert(res.success, "Paused recurring budget effective 2026-06");
  assert(getBudgetAnalysis(getState(), "2026-05").overallBudget.amount === 18000, "2026-05 (before pause) remains active");
  assert(getBudgetAnalysis(getState(), "2026-06").overallBudget === null, "2026-06 (at pause) is inactive");
  assert(getBudgetAnalysis(getState(), "2026-07").overallBudget === null, "2026-07 (after pause) is inactive");

  res = await togglePauseRecurringBudget({ id: aprRuleId, paused: false, effectivePeriod: "2026-08" });
  assert(res.success, "Resumed recurring budget effective 2026-08");
  assert(getBudgetAnalysis(getState(), "2026-07").overallBudget === null, "2026-07 paused gap stays empty");
  assert(getBudgetAnalysis(getState(), "2026-08").overallBudget.amount === 18000, "2026-08 resumed with NPR 18,000");

  // Recurring category budget test
  res = await setRecurringBudget({
    scope: "category",
    category: "groceries",
    amount: 8000,
    startPeriod: "2026-02"
  });
  assert(res.success, "Created recurring category budget (groceries NPR 8,000)");
  const febGroc = getBudgetAnalysis(getState(), "2026-02").budgets.find(b => b.category === "groceries");
  const marGroc = getBudgetAnalysis(getState(), "2026-03").budgets.find(b => b.category === "groceries");
  assert(febGroc?.amount === 8000 && marGroc?.amount === 8000, "Recurring category budget applies to future months");

  // Deleting overall budget does not delete transactions
  const txCountBefore = getState().transactions.length;
  res = await deleteRecurringBudget(res.recurringBudget.id);
  assert(res.success && getState().transactions.length === txCountBefore, "Deleting recurring budget does not delete transactions");

  // ----------------------------------------------------------------------------
  // SCENARIO G: Backup, Restore, Legacy Compatibility & Migration Idempotency
  // ----------------------------------------------------------------------------
  console.log("\n[8] Scenario G: Backup, Restore & Backward Compatibility...");
  const exportedJson = generateBackupJsonString(getState());
  const parsedExport = JSON.parse(exportedJson);
  assert(Array.isArray(parsedExport.recurringBudgets) && parsedExport.recurringBudgets.length >= 2, "New JSON backup includes recurringBudgets");
  assert(Validator.validateBackupJson(parsedExport).isValid, "New JSON backup passes strict validation");

  // Legacy backup WITHOUT recurringBudgets field must still validate and restore safely!
  const legacyBackup = JSON.parse(exportedJson);
  delete legacyBackup.recurringBudgets;
  assert(Validator.validateBackupJson(legacyBackup).isValid, "Legacy backup without recurringBudgets passes validation");

  const migrated1 = migrateV2toV3(legacyBackup);
  const migrated2 = migrateV2toV3(migrated1);
  assert(Array.isArray(migrated1.recurringBudgets) && migrated1.recurringBudgets.length === 0, "Migration initializes missing recurringBudgets to []");
  assert(computeStateFingerprint(migrated1) === computeStateFingerprint(migrated2), "Migration is idempotent (identical fingerprint on repeat run)");

  // Invalid recurring budget in backup must be rejected without touching state
  const badBackup = JSON.parse(exportedJson);
  badBackup.recurringBudgets.push({
    id: "rb_bad_overlap",
    scope: "overall",
    category: "overall",
    amount: 9999,
    frequency: "monthly",
    startPeriod: "2026-01",
    endPeriod: null,
    paused: false
  });
  assert(Validator.validateBackupJson(badBackup).isValid === false, "Backup with overlapping recurring budget rule is rejected");
  const preRestoreFp = computeStateFingerprint(getState());
  const failedRestore = await restoreBackup(badBackup);
  assert(failedRestore.success === false && computeStateFingerprint(getState()) === preRestoreFp, "Failed restore leaves previous valid state 100% intact");

  // Valid round-trip restore
  const restoreOk = await restoreBackup(parsedExport);
  assert(restoreOk.success, "Round-trip backup restore with recurringBudgets succeeds");
  assert(getBudgetAnalysis(getState(), "2026-04").overallBudget.amount === 18000, "Restored recurring budget resolves NPR 18,000 for 2026-04");
  assert(getBudgetAnalysis(getState(), "2026-02").overallBudget.amount === 18000, "Restored override resolves NPR 18,000 for 2026-02");

  // Month shift helper edge case (year boundary)
  assert(shiftMonthPeriod("2026-01", -1) === "2025-12", "shiftMonthPeriod crosses year boundary backward (2026-01 -> 2025-12)");
  assert(shiftMonthPeriod("2026-12", 1) === "2027-01", "shiftMonthPeriod crosses year boundary forward (2026-12 -> 2027-01)");

  __disableMockIdb();

  console.log("\n================================================================================");
  console.log(`RESULT: ${passed} passed, ${failed} failed`);
  console.log("================================================================================");
  if (failed > 0) process.exit(1);
}

runTests().catch(err => {
  console.error("Fatal test error:", err);
  process.exit(1);
});
