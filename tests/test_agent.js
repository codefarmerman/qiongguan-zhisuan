/**
 * 智能测算核心测试：本地识别、意图判断、分享串往返、与计算引擎联动
 */
const assert = require('assert');
const A = require('../src/agent_core.js');
const E = require('../src/engine.js');
const KB = require('../src/data/kb_data.js');

let passed = 0;
let failed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.error(`  ✗ ${name}\n    ${e.message}`); }
};
process.on('exit', () => { if (failed) { console.error(`\n${failed} 项未通过。`); process.exitCode = 1; } });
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

// ===== v2.2 独立审核修复：识别不得“认错了却不报错” =====
const P = (t) => A.normalizeExtraction(A.parseLocal(t));
const sum = (items) => items.reduce((a, b) => a + Number(b.amount), 0);

test('“销售给内地 / 出岛销售”识别为内销价', () => {
  assert.strictEqual(P('进口原料50万元，关税5%，销售给内地70万元').salesPrice, '70');
  assert.strictEqual(P('进口原料50万元，关税5%，出岛销售70万元').salesPrice, '70');
});

test('否定说法不被识别成肯定：四类措施、贸易公司、微小加工、AEO', () => {
  assert.strictEqual(P('进口原料50万元，不涉及关税配额，卖到内地70万元').flags.four, false);
  assert.strictEqual(P('进口原料50万元，没有反倾销，卖到内地70万元').flags.four, false);
  assert.strictEqual(P('进口原料50万元，未加征关税，卖到内地70万元').flags.four, false);
  assert.strictEqual(P('进口原料50万元，涉及反倾销，卖到内地70万元').flags.four, true);
  assert.notStrictEqual(P('我们不是贸易公司，进口原料50万元，卖到内地70万元').flags.encouraged, false);
  assert.notStrictEqual(P('进口原料50万元，不属于微小加工，卖到内地70万元').flags.tiny, true);
  assert.notStrictEqual(P('进口原料50万元，还没有AEO认证，卖到内地70万元').flags.aeo, true);
});

test('“不含税”不被当成含税', () => {
  const e = P('进口原料80万元，境内采购辅料（不含税）20万元，内销价130万元');
  assert.strictEqual(e.domesticItems[0].isTaxIncluded, false);
  assert.strictEqual(P('进口原料80万元，境内采购辅料含税22.6万元，内销价130万元').domesticItems[0].isTaxIncluded, true);
});

test('外币金额不按人民币计算并给出提示；“2万罐”不当成金额', () => {
  const e = P('进口原料15万美元，卖到内地200万元');
  assert.strictEqual(e.importItems.length, 0);
  assert(e.warnings.some((w) => /外币/.test(w)));
  const e2 = P('进口奶粉2万罐，货值35万元，关税15%，卖到内地50万元');
  assert.deepStrictEqual(e2.importItems.map((i) => i.amount), ['35']);
});

test('“含运保费 X 万元”不重复计入进口料件', () => {
  const e = P('进口牛肉35.6万元（含运保费2万元），关税12%，卖到内地50万元');
  assert.deepStrictEqual(e.importItems.map((i) => i.amount), ['35.6']);
});

test('千分位金额正确识别', () => {
  const { res } = run('进口原料800,000元，关税10%，卖到内地1,200,000元');
  assert.strictEqual(res.ratio.rawRatioPctStr, '50.0000%');
});

test('一句里多项境内料件都计入；“本地买了包装”“境内料件”按境内采购识别', () => {
  assert.strictEqual(sum(P('进口原料80万元，境内采购辅料20万元和包材8万元，内销价140万元').domesticItems), 28);
  const e = P('进口原料80万元，关税10%，在本地买了包装20万元，内销价140万元');
  assert.strictEqual(sum(e.domesticItems), 20);
  assert.strictEqual(sum(e.importItems), 80);
  const e2 = P('进口原料80万元，关税10%，境内料件20万元，内销价140万元');
  assert.strictEqual(sum(e2.importItems), 80);
  assert.strictEqual(sum(e2.domesticItems), 20);
});

test('万元单里“其中海南自产 30000 元”先换算单位再拆分', () => {
  const e = P('进口鱼皮原料80万元，关税10%，境内采购辅料20万元，其中海南自产30000元，内销价126.8万元。');
  assert.deepStrictEqual(e.domesticItems.map((d) => [d.amount, d.isHainanSelfProduced]), [['17', false], ['3', true]]);
});

test('补充数据：单位不随新句子切换，新境内料件追加而不是替换', () => {
  const { sc } = run('进口鱼皮原料80万元，关税10%，境内采购辅料20万元，内销价126.8万元。');
  A.applyExtraction(sc, P('另外还有境内采购包材5000元'), false);
  assert.strictEqual(sc.unitMode, 'wan');
  assert.strictEqual(sum(sc.domesticItems), 20.5);
  const r = E.evaluateScenario(sc, KB);
  assert.strictEqual(r.ratio.qualified, false);
});

test('“含增值税的包材 22.6 万”保留并标为含税，不被当成已包含金额吞掉', () => {
  const e = P('进口原料100万元，境内采购含增值税的包材22.6万，内销150万');
  assert.strictEqual(sum(e.domesticItems), 22.6);
  assert.strictEqual(e.domesticItems[0].isTaxIncluded, true);
  const e2 = P('进口原料100万元，境内采购不含增值税的包材20万，内销150万');
  assert.strictEqual(sum(e2.domesticItems), 20);
  assert.strictEqual(e2.domesticItems[0].isTaxIncluded, false);
});

test('同一句里的人工、加工费、价格等非料件金额不计入料件', () => {
  assert.strictEqual(sum(P('进口原料100万元，境内采购包材20万元，人工成本5万元，内销150万元').domesticItems), 20);
  assert.strictEqual(sum(P('进口原料100万元，境内采购包材20万元，加工费10万元，内销150万元').domesticItems), 20);
  assert.strictEqual(sum(P('进口原料100万元，国内采购20万元，价格是150万元').domesticItems), 20);
  assert.strictEqual(sum(P('进口原料100万元，人工成本5万元，内销150万元').importItems), 100);
});

test('补充数据：泛称料件追加不替换；“其实是”更正同一项，名称不带“其实是”', () => {
  const { sc } = run('进口原料80万元，关税10%，境内采购20万元，内销价126.8万元。');
  A.applyExtraction(sc, P('境内采购5万元'), false);
  assert.strictEqual(sum(sc.domesticItems), 25);
  A.applyExtraction(sc, P('另进口原料5万元'), false);
  assert.strictEqual(sum(sc.importItems), 85);
  const { sc: sc2 } = run('进口原料80万元，关税10%，境内采购辅料20万元，内销价126.8万元。');
  const ext = P('进口原料其实是90万元');
  assert.strictEqual(ext.importItems[0].name, '原料');
  A.applyExtraction(sc2, ext, false);
  assert.deepStrictEqual(sc2.importItems.map((i) => i.amount), ['90']);
});

test('分享串保留汇率、成品消费税率、所得税率', () => {
  const sc = JSON.parse(JSON.stringify(KB.presetScenarios.find((s) => s.id === 'P3')));
  sc.fxRate = '7.1'; sc.finishedConsRate = '10';
  sc.routeOptions = { otherCost: '2', citHainanOn: true, citRateHainan: '15', citRateMainland: '20' };
  const back = A.decodeScenario(A.encodeScenario(sc), blank());
  assert.strictEqual(back.fxRate, '7.1');
  assert.strictEqual(back.finishedConsRate, '10');
  assert.strictEqual(back.routeOptions.citRateMainland, '20');
  assert.strictEqual(E.evaluateScenario(back, KB).verdict.status, E.evaluateScenario(sc, KB).verdict.status);
});

test('条件问题的文字回答按每道题的问法解析', () => {
  const c = A.parseConditionAnswer;
  assert.strictEqual(c('isFourMeasures', '是'), 'fail');
  assert.strictEqual(c('isFourMeasures', '涉及'), 'fail');
  assert.strictEqual(c('isFourMeasures', '没有涉及'), 'pass');
  assert.strictEqual(c('isFourMeasures', '没有'), 'pass');
  assert.strictEqual(c('isFourMeasures', '不涉及'), 'pass');
  assert.strictEqual(c('isEncouraged', '是的'), 'pass');
  assert.strictEqual(c('isEncouraged', '不是'), 'fail');
  assert.strictEqual(c('isSubstantialProcessing', '只是贴标'), 'fail');
  assert.strictEqual(c('isSubstantialProcessing', '实质性加工'), 'pass');
  assert.strictEqual(c('isFiledAndErp', '还没有'), 'fail');
  assert.strictEqual(c('isFiledAndErp', '已经备案了'), 'pass');
  assert.strictEqual(c('isFiledAndErp', '不确定'), 'pend');
  assert.strictEqual(c('isFiledAndErp', '这个怎么备案？'), null);
});

test('追问关税率时，多个税率按顺序分配', () => {
  assert.deepStrictEqual(A.parseRatesAnswer('35.6万那项12%，4万那项6%'), ['12', '6']);
  assert.deepStrictEqual(A.parseRatesAnswer('12'), ['12']);
  assert.deepStrictEqual(A.parseRatesAnswer('不知道'), []);
});

console.log(`\n全部 ${passed} 项断言通过。`);
