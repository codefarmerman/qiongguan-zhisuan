#!/usr/bin/env node
/**
 * 自动化单元测试与双引擎对账脚本（Node.js Engine vs 官方 verify_tax_calc.py）
 */
'use strict';

const assert = require('assert');
const Engine = require('../src/engine.js');
const KB_DATA = require('../src/data/kb_data.js');

const { toScaled, formatScaled, evaluateScenario, calcImportTaxesAdValorem, searchTariffCatalog, evaluateBatchRows, parseCsvText } = Engine;

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(err);
    process.exit(1);
  }
}

console.log('=== 开始运行海南自贸港 T001 测算引擎全量自动化校验 ===\n');

// 1. 官方配套练习表 P1-P4 严格对账
const byId = Object.fromEntries(KB_DATA.presetScenarios.map((s) => [s.id, s]));

test('官方练习表 P1：牛肉干原案例 (35.6 / 0 / 50) -> 40.45% 达标，免征关税 4.272 万', () => {
  const res = evaluateScenario(byId.P1, KB_DATA);
  assert.strictEqual(res.ratio.qualified, true);
  assert.strictEqual(res.ratio.displayPctStr, '40.45%');
  assert.strictEqual(res.verdict.status, 'PASS');
  assert.strictEqual(formatScaled(res.taxes.dutySaved, 3), '4.272');
});

test('官方练习表 P2：牛肉干临界达标 (35.6 / 0 / 46.28) -> 精确 30.0000% 达标', () => {
  const res = evaluateScenario(byId.P2, KB_DATA);
  assert.strictEqual(res.ratio.qualified, true);
  assert.strictEqual(res.ratio.rawRatioPctStr, '30.0000%');
  assert.strictEqual(formatScaled(res.gaps.priceGap, 4), '0.0000');
  assert.strictEqual(res.verdict.status, 'PASS');
});

test('官方练习表 P3：牛肉干差 0.01 万 (35.6 / 0 / 46.27) -> 29.9719% 不达标，提价缺口恰好 0.0100 万', () => {
  const res = evaluateScenario(byId.P3, KB_DATA);
  assert.strictEqual(res.ratio.qualified, false);
  assert.strictEqual(res.ratio.displayPctStr, '29.97%');
  assert.strictEqual(formatScaled(res.gaps.priceGap, 4), '0.0100');
  assert.strictEqual(res.verdict.status, 'RATIO_FAIL');
});

test('严禁先舍入极限临界测试：29.999% 即使显示 30.00% 也必须严格判不达标', () => {
  const res = evaluateScenario({
    unitMode: 'yuan',
    importItems: [{ name: '测试料件', amount: '100000', dutyRate: '10', vatRate: '13', consRate: '0' }],
    domesticItems: [],
    salesPrice: '129999', // 29.999%，保留2位会显示30.00%，但绝不能误判达标！
    compliance: { isEncouraged: true, isFiledAndErp: true, isSubstantialProcessing: true, isFourMeasures: false, isInfoComplete: true }
  }, KB_DATA);
  assert.strictEqual(res.ratio.qualified, false);
  assert.strictEqual(res.ratio.displayPctStr, '30.00%');
  assert.strictEqual(res.ratio.rawRatioPctStr, '29.9990%');
  assert.strictEqual(formatScaled(res.gaps.priceGap, 2), '1.00');
});

test('官方练习表 P4：加入境内采购 5 万 (35.6 / 5 / 50) -> 23.15% 不达标', () => {
  const res = evaluateScenario(byId.P4, KB_DATA);
  assert.strictEqual(res.ratio.qualified, false);
  assert.strictEqual(res.ratio.displayPctStr, '23.15%');
  assert.strictEqual(formatScaled(res.totals.effectiveDenom, 2), '40.60');
  assert.strictEqual(formatScaled(res.gaps.priceGap, 2), '2.78'); // 40.6 * 1.3 - 50 = 52.78 - 50 = 2.78
});

test('158 号公告第四条：境内含 13% 增值税采购 113 万元自动换算不含税到厂价 100 万元', () => {
  const res = evaluateScenario({
    unitMode: 'wan',
    importItems: [{ name: '进口料件', amount: '100', dutyRate: '10', vatRate: '13', consRate: '0' }],
    domesticItems: [{ name: '境内含税料件', amount: '113', isTaxIncluded: true, vatRate: '13', isHainanSelfProduced: false }],
    salesPrice: '260', // (260 - 200) / 200 = 30.00%
    compliance: { isEncouraged: true, isFiledAndErp: true, isSubstantialProcessing: true, isFourMeasures: false, isInfoComplete: true }
  }, KB_DATA);
  assert.strictEqual(formatScaled(res.totals.totalDomesticExclTax, 2), '100.00');
  assert.strictEqual(res.ratio.qualified, true);
  assert.strictEqual(res.ratio.rawRatioPctStr, '30.0000%');
});

test('琼府办〔2025〕34 号：D1 海南自产货物 8 万扣除后增值率从 28.89% 跃升至 41.46%', () => {
  const res = evaluateScenario(byId.D1, KB_DATA);
  assert.strictEqual(res.ratio.withoutHainanPctStr, '28.89%');
  assert.strictEqual(res.ratio.displayPctStr, '41.46%');
  assert.strictEqual(res.verdict.status, 'PASS');
});

test('琼府办〔2025〕34 号：D2 可仅通过替换海南自产料件合法达标', () => {
  const res = evaluateScenario(byId.D2, KB_DATA);
  assert.strictEqual(res.ratio.qualified, false);
  assert.strictEqual(res.gaps.canSolveByHainanOnly, true);
  // 126.8 / 1.3 = 97.53846... -> 需替换约 2.4616 万（<= 境内 20 万）
  const replaceVal = Number(formatScaled(res.gaps.hainanReplaceNeeded, 4));
  assert(replaceVal > 2.46 && replaceVal < 2.47);
});

test('海口海关 6 号公告：D3 上下游联合保税加工“累计码”合并达标 35.00%', () => {
  const res = evaluateScenario(byId.D3, KB_DATA);
  assert.strictEqual(res.chainResult.upQualified, false);
  assert.strictEqual(res.chainResult.downSoloQualified, false);
  assert.strictEqual(res.chainResult.mergedQualified, true);
  assert.strictEqual(res.ratio.effectiveDisplayPctStr, '35.00%');
});

test('双层解耦：D4 比例 42% 但仅贴标换包装 -> COMPLIANCE_FAIL 拦截', () => {
  const res = evaluateScenario(byId.D4, KB_DATA);
  assert.strictEqual(res.ratio.qualified, true);
  assert.strictEqual(res.compliance.allPassed, false);
  assert.strictEqual(res.verdict.status, 'COMPLIANCE_FAIL');
});

test('四类措施自动识别与拦截：D5 小麦 10019900 比例 36% 但触发关税配额拦截', () => {
  const res = evaluateScenario(byId.D5, KB_DATA);
  assert.strictEqual(res.ratio.qualified, true);
  assert.strictEqual(res.compliance.allPassed, false);
  assert.strictEqual(res.verdict.status, 'COMPLIANCE_FAIL');
  assert(res.importItems[0].hsInfo.quotaWarning.includes('小麦'));
});

test('资料完整性拦截：D6 椰浆粉缺少内销价 -> INCOMPLETE 拒绝盲算', () => {
  const res = evaluateScenario(byId.D6, KB_DATA);
  assert.strictEqual(res.isDataIncomplete, true);
  assert.strictEqual(res.verdict.status, 'INCOMPLETE');
});

test('进口三税公式与 verify_tax_calc.py 逐分对账：葡萄酒 (10万, 14%, 10%, 13%)', () => {
  // verify_tax_calc.py: duty=14000.00, cons=12666.67, vat=16466.67, total=43133.34
  const wine = calcImportTaxesAdValorem({
    customsVal: toScaled('100000.00'),
    dutyRate: toScaled('0.14'),
    vatRate: toScaled('0.13'),
    consRate: toScaled('0.10'),
    exemptDuty: false,
    roundDp: 2
  });
  assert.strictEqual(formatScaled(wine.duty, 2), '14000.00');
  assert.strictEqual(formatScaled(wine.consTax, 2), '12666.67');
  assert.strictEqual(formatScaled(wine.vatTax, 2), '16466.67');
  assert.strictEqual(formatScaled(wine.total, 2), '43133.34');
});

test('进口三税公式与 verify_tax_calc.py 逐分对账：高档化妆品 (10万, 6.5%, 15%, 13%)', () => {
  // duty=6500.00, cons_base=106500/0.85=125294.117647, cons=18794.12, vat_base=125294.12, vat=16288.24, total=41582.36
  const cos = calcImportTaxesAdValorem({
    customsVal: toScaled('100000.00'),
    dutyRate: toScaled('0.065'),
    vatRate: toScaled('0.13'),
    consRate: toScaled('0.15'),
    exemptDuty: false,
    roundDp: 2
  });
  assert.strictEqual(formatScaled(cos.duty, 2), '6500.00');
  assert.strictEqual(formatScaled(cos.consTax, 2), '18794.12');
  assert.strictEqual(formatScaled(cos.vatTax, 2), '16288.24');
  assert.strictEqual(formatScaled(cos.total, 2), '41582.36');
});

test('2323 项 13 号文离线秒查校验：02023000 命中清单，09011100 不在清单', () => {
  const beef = searchTariffCatalog('0202300000', KB_DATA);
  assert(beef.exactMatch && beef.exactMatch.seq === '10');
  const coffee = searchTariffCatalog('0901110000', KB_DATA);
  assert.strictEqual(coffee.exactMatch, null);
  assert.strictEqual(coffee.sampleMatches.length, 1);
});

test('8 票批量测算与 CSV 解析校验', () => {
  const results = evaluateBatchRows(KB_DATA.batchSampleRows, KB_DATA);
  assert.strictEqual(results.length, 8);
  assert.strictEqual(results[0].result.verdict.status, 'PASS');
  assert.strictEqual(results[2].result.verdict.status, 'RATIO_FAIL');
  assert.strictEqual(results[2].isNearThreshold, true);
  assert.strictEqual(results[6].result.verdict.status, 'COMPLIANCE_FAIL');
  assert.strictEqual(results[7].result.verdict.status, 'COMPLIANCE_FAIL');

  const parsed = parseCsvText('a,b\n"1,2",hello\n3,world');
  assert.strictEqual(parsed.length, 2);
  assert.strictEqual(parsed[0].a, '1,2');
});


// ===== v1.2 新增：条件三态、收益对比、累计计算、计税基础 =====
const clone = (o) => JSON.parse(JSON.stringify(o));

test('条件三态：未确认的条件不得默认为已满足（比例达标 → PENDING）', () => {
  const sc = clone(byId.P1);
  sc.compliance = { isInfoComplete: true };
  sc.industryCode = 'TBD-00';
  const r = evaluateScenario(sc, KB_DATA);
  assert.strictEqual(r.ratio.qualified, true);
  assert.strictEqual(r.verdict.status, 'PENDING');
  assert.strictEqual(r.compliance.pendingChecks.length, 4);
  assert.strictEqual(r.compliance.failedChecks.length, 0);
});

test('条件三态：有不满足项时优先于待确认项（COMPLIANCE_FAIL）', () => {
  const sc = clone(byId.P1);
  sc.compliance = { isSubstantialProcessing: false };
  const r = evaluateScenario(sc, KB_DATA);
  assert.strictEqual(r.verdict.status, 'COMPLIANCE_FAIL');
});

test('收益对比 P1：免征关税 4.272 万，按 25% 所得税税后 3.204 万', () => {
  const r = evaluateScenario(byId.P1, KB_DATA);
  const rc = r.routeComparison;
  assert.strictEqual(formatScaled(rc.dutySavingPretax, 4), '4.2720');
  assert.strictEqual(formatScaled(rc.totalAfterTaxGain, 4), '3.2040');
  assert.strictEqual(formatScaled(rc.citRateEffect, 4), '0.0000');
});

test('收益对比 P1 + 其他成本 6 万 + 海南 15% 所得税：合计 4.044 万 = 3.204 + 0.84', () => {
  const sc = clone(byId.P1);
  sc.routeOptions = { otherCost: '6', citHainanOn: true, citRateHainan: '15', citRateMainland: '25' };
  const rc = evaluateScenario(sc, KB_DATA).routeComparison;
  assert.strictEqual(formatScaled(rc.hainan.pretax, 4), '8.4000');
  assert.strictEqual(formatScaled(rc.mainland.pretax, 4), '4.1280');
  assert.strictEqual(formatScaled(rc.dutyEffectAfterTax, 4), '3.2040');
  assert.strictEqual(formatScaled(rc.citRateEffect, 4), '0.8400');
  assert.strictEqual(formatScaled(rc.totalAfterTaxGain, 4), '4.0440');
});

test('收益对比：未达 30% 时海南路线同样按进口料件缴纳关税，关税收益为 0', () => {
  const rc = evaluateScenario(byId.P3, KB_DATA).routeComparison;
  assert.strictEqual(formatScaled(rc.dutySavingPretax, 4), '0.0000');
  assert.strictEqual(formatScaled(rc.totalAfterTaxGain, 4), '0.0000');
});

test('累计计算（158号第五条）：上游结转价不重复计入，D3 分母 = 100 + 5 + 20 = 125', () => {
  const r = evaluateScenario(byId.D3, KB_DATA);
  assert.strictEqual(formatScaled(r.chainResult.mergedDenom, 2), '125.00');
  assert.strictEqual(formatScaled(r.chainResult.downSoloDenom, 2), '143.00');
  assert.strictEqual(r.ratio.effectiveRawPctStr, '35.0000%');
  assert.strictEqual(r.gaps.priceGap, 0n);
});

test('计税基础默认口径：P1 按进口料件计征进口环节增值税 35.6 × 9% = 3.204 万', () => {
  const r = evaluateScenario(byId.P1, KB_DATA);
  assert.strictEqual(formatScaled(r.taxes.planA_MaterialBase.vatTax, 4), '3.2040');
  assert.strictEqual(r.taxes.planA_MaterialBase.duty, 0n);
});

test('批量 CSV 缺少条件列时按“待确认”处理，不默认放行', () => {
  const rows = [{ ticketNo: 'X', product: 'x', importMat: '10', domesticMat: '0', salesPrice: '20', dutyRate: '10' }];
  const res = evaluateBatchRows(rows, KB_DATA)[0].result;
  assert.strictEqual(res.verdict.status, 'PENDING');
});

test('批量 CSV 缺少 filed（已备案）列时，备案条件为“待确认”，不默认满足', () => {
  const rows = [{ ticketNo: 'Y', product: 'y', importMat: '10', domesticMat: '0', salesPrice: '20', dutyRate: '10', encouraged: '是', substantial: '是', fourMeasures: '否' }];
  const res = evaluateBatchRows(rows, KB_DATA)[0].result;
  const filing = res.compliance.checks.find((c) => c.id === 'filing');
  assert.strictEqual(filing.state, 'pending');
  assert.strictEqual(res.verdict.status, 'PENDING');
});

console.log(`\n全部 ${passed} 项断言通过。`);
