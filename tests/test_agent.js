/**
 * 智能测算核心测试：本地识别、意图判断、分享串往返、与计算引擎联动
 */
const assert = require('assert');
const A = require('../src/agent_core.js');
const E = require('../src/engine.js');
const KB = require('../src/data/kb_data.js');

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`  ✓ ${name}`); };
const blank = () => ({
  id: 'CUSTOM', companyName: '', productName: '', industryCode: 'TBD-00', unitMode: 'wan', fxRate: '1',
  importItems: [], domesticItems: [], hainanSelfProducedAmount: '0', salesPrice: '', finishedVatRate: '13', finishedConsRate: '0',
  compliance: { isEncouraged: null, isFiledAndErp: null, isSubstantialProcessing: null, isFourMeasures: null, isAeo: false },
  chain: { enabled: false, upstreamImport: '0', upstreamDomestic: '0', upstreamTransfer: '0' },
  routeOptions: { otherCost: '0', citHainanOn: false, citRateHainan: '15', citRateMainland: '25' }
});
const run = (text) => {
  const ext = A.normalizeExtraction(A.parseLocal(text));
  const sc = A.applyExtraction(blank(), ext, true);
  return { ext, sc, res: E.evaluateScenario(sc, KB) };
};

console.log('智能测算核心测试');

test('P3 描述 → 29.9719%，不达标，提价缺口 0.01 万元', () => {
  const { ext, res } = run('进口阿根廷冻牛肉 35.6 万元，关税 12%，商品编码 02023000，加工成牛肉干卖到内地 46.27 万元，没有境内采购料件。');
  assert.strictEqual(ext.importItems[0].hsCode, '02023000');
  assert.strictEqual(ext.productName, '牛肉干');
  assert.strictEqual(res.ratio.rawRatioPctStr, '29.9719%');
  assert.strictEqual(res.ratio.qualified, false);
  assert.strictEqual(E.formatScaled(res.gaps.priceGap, 4), '0.0100');
});

test('多项进口料件各自识别关税率；海南自产单列并扣除 → D1 41.46%', () => {
  const { ext, res } = run('进口焙炒咖啡豆 62 万元（关税 15%）、氮气阀 6 万元（关税 7%），境内采购礼盒和玻璃瓶 14 万元，另外采购海南自产椰子糖浆 8 万元，做成冷萃咖啡液卖到内地 116 万元。');
  assert.deepStrictEqual(ext.importItems.map((i) => [i.name, i.amount, i.dutyRate]), [['焙炒咖啡豆', '62', '15'], ['氮气阀', '6', '7']]);
  assert.strictEqual(ext.domesticItems.find((d) => d.isHainanSelfProduced).amount, '8');
  assert.strictEqual(res.ratio.displayPctStr, '41.46%');
});

test('“其中海南自产 3 万元”从境内采购中拆出，不重复计算', () => {
  const { ext } = run('进口鱼皮原料80万元，关税10%，境内采购辅料20万元，其中海南自产3万元，内销价126.8万元。');
  assert.deepStrictEqual(ext.domesticItems.map((d) => [d.amount, d.isHainanSelfProduced]), [['17', false], ['3', true]]);
});

test('“只做分装和贴标” → 微小加工；“已备案” → 已备案', () => {
  const { res } = run('进口护肤霜 50 万元，关税 1%，境内包材 6 万元，在海南只做分装和贴标，内销 79.52 万元，已备案。');
  assert.strictEqual(res.ratio.qualified, true);
  assert.strictEqual(res.verdict.status, 'COMPLIANCE_FAIL');
  assert.strictEqual(res.compliance.checks.find((c) => c.id === 'filing').state, 'pass');
});

test('金额以元为单位时按元计算', () => {
  const { ext, res } = run('进口原料800000元，关税10%，卖到内地1200000元');
  assert.strictEqual(ext.unitMode, 'yuan');
  assert.strictEqual(res.ratio.rawRatioPctStr, '50.0000%');
});

test('意图判断', () => {
  assert.strictEqual(A.detectIntent('达到30%就一定免税吗？'), 'question');
  assert.strictEqual(A.detectIntent('怎么才能达标'), 'gap');
  assert.strictEqual(A.detectIntent('能多赚多少'), 'benefit');
  assert.strictEqual(A.detectIntent('46.27万'), 'data');
  assert.strictEqual(A.detectIntent('重新开始'), 'reset');
});

test('缺少内销价时追问内销价；缺关税率时追问关税率', () => {
  const sc = A.applyExtraction(blank(), A.normalizeExtraction(A.parseLocal('进口原料80万元，境内采购辅料20万元')), false);
  assert.strictEqual(A.missingSlot(sc), 'salesPrice');
  sc.salesPrice = '126.8';
  assert.strictEqual(A.missingSlot(sc), 'dutyRate');
});

test('追问顺序：微小加工 → 四类措施 → 鼓励类 → 备案；已识别的条件不再追问', () => {
  const { sc, res } = run('进口护肤霜 50 万元，关税 1%，在海南只做分装和贴标，内销 79.52 万元，已备案。');
  assert.strictEqual(A.nextConditionToAsk(sc, res, []), 'isFourMeasures');
});

test('大模型返回的非法字段被过滤（金额非数字、编码位数不对）', () => {
  const ext = A.normalizeExtraction({ importItems: [{ name: 'x', amount: '约三十万', dutyRate: '12' }, { name: 'y', amount: '30', hsCode: '123' }], salesPrice: '五十万', flags: { tiny: 'yes' } });
  assert.strictEqual(ext.importItems.length, 1);
  assert.strictEqual(ext.importItems[0].hsCode, null);
  assert.strictEqual(ext.salesPrice, null);
  assert.strictEqual(ext.flags.tiny, undefined);
});

test('分享串往返后重算结果一致', () => {
  const sc = JSON.parse(JSON.stringify(KB.presetScenarios.find((s) => s.id === 'D1')));
  sc.routeOptions = { otherCost: '12', citHainanOn: true, citRateHainan: '15', citRateMainland: '25' };
  const back = A.decodeScenario(A.encodeScenario(sc), blank());
  const r1 = E.evaluateScenario(sc, KB); const r2 = E.evaluateScenario(back, KB);
  assert.strictEqual(r2.ratio.rawRatioPctStr, r1.ratio.rawRatioPctStr);
  assert.strictEqual(r2.verdict.status, r1.verdict.status);
  assert.strictEqual(E.formatScaled(r2.routeComparison.totalAfterTaxGain, 4), E.formatScaled(r1.routeComparison.totalAfterTaxGain, 4));
});

console.log(`\n全部 ${passed} 项断言通过。`);
