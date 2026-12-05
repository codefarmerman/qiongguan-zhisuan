/**
 * 琼关智算 · 前端公共层：状态、格式化、通用工具
 * 所有数字均由 engine.js（BigInt 定点）计算，界面只负责展示。
 */
(function () {
  'use strict';

  const KB = window.KB_DATA;
  const Engine = window.HainanEngine;
  const AI = window.HainanAI;

  function esc(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const $ = (id) => document.getElementById(id);

  const state = {
    activeView: 'agent',
    liveOn: false,
    activeScenarioId: 'P1',
    scenario: null,
    evalResult: null,
    batchRows: clone(KB.batchSampleRows),
    batchFilter: 'ALL',
    taxBaseView: 'material', // 默认按进口料件（见条文卡 P-TAXBASE）
    simDeltaPct: 0,
    simMatDeltaPct: 0,
    lastStatus: null
  };

  const policyMap = Object.fromEntries((KB.policyArticles || []).map((p) => [p.id, p]));

  /** 金额：千分位 + 单位 */
  function money(v, dp = 2, unit) {
    return `${Engine.formatMoneyDisplay(v, dp)}${unit ? ' ' + unit : ''}`;
  }
  /** 带正负号的金额 */
  function signed(v, dp = 2, unit) {
    const s = Engine.formatMoneyDisplay(v < 0n ? -v : v, dp);
    const zero = /^0(\.0+)?$/.test(s);
    return `${zero ? '' : (v < 0n ? '−' : '+')}${s}${unit ? ' ' + unit : ''}`;
  }
  /** 比例（scaled，0.3 = 30%）→ 百分比字符串 */
  function pct(ratio, dp = 2) {
    return Engine.formatScaled(ratio * 100n, dp) + '%';
  }
  function unitOf(sc) {
    return (sc || state.scenario || {}).unitMode === 'yuan' ? '元' : '万元';
  }

  const STATUS_META = {
    PASS: { stamp: ['可免征', '进口关税'], cls: 'c-pass', tag: 'tag-pass', short: '可免征进口关税' },
    PENDING: { stamp: ['已达标', '条件待确认'], cls: 'c-pend', tag: 'tag-pend', short: '比例达标，条件待确认' },
    RATIO_FAIL: { stamp: ['未达标', '不足30%'], cls: 'c-fail', tag: 'tag-fail', short: '比例未达 30%' },
    COMPLIANCE_FAIL: { stamp: ['不予', '免征关税'], cls: 'c-fail', tag: 'tag-fail', short: '存在不予免税情形' },
    BOTH_FAIL: { stamp: ['不予', '免征关税'], cls: 'c-fail', tag: 'tag-fail', short: '比例未达且有不予免税情形' },
    INCOMPLETE: { stamp: ['资料', '不足'], cls: 'c-none', tag: 'tag-neutral', short: '资料不足' }
  };

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  /** 空白测算：条件全部“待确认” */
  function blankScenario() {
    return {
      id: 'CUSTOM',
      companyName: '',
      productName: '',
      industryCode: 'TBD-00',
      unitMode: 'wan',
      fxRate: '1',
      importItems: [{ name: '', hsCode: '', amount: '', dutyRate: '', vatRate: '13', consRate: '0' }],
      domesticItems: [],
      hainanSelfProducedAmount: '0',
      salesPrice: '',
      finishedVatRate: '13',
      finishedConsRate: '0',
      compliance: { isEncouraged: null, isFiledAndErp: null, isSubstantialProcessing: null, isFourMeasures: null, isAeo: false },
      chain: { enabled: false, upstreamImport: '0', upstreamDomestic: '0', upstreamTransfer: '0' },
      routeOptions: { otherCost: '0', citHainanOn: false, citRateHainan: '15', citRateMainland: '25' }
    };
  }

  function ensureDefaults(sc) {
    sc.compliance = sc.compliance || {};
    sc.chain = sc.chain || { enabled: false, upstreamImport: '0', upstreamDomestic: '0', upstreamTransfer: '0' };
    sc.routeOptions = Object.assign({ otherCost: '0', citHainanOn: false, citRateHainan: '15', citRateMainland: '25' }, sc.routeOptions || {});
    sc.importItems = sc.importItems || [];
    sc.domesticItems = sc.domesticItems || [];
    return sc;
  }

  // 手机布局：窄屏自动启用；手机演示版通过 QG_FORCE_MOBILE 强制启用
  const mq = window.matchMedia ? window.matchMedia('(max-width: 640px)') : null;
  function applyMode() {
    const narrow = Boolean(mq && mq.matches);
    const root = document.documentElement;
    root.classList.toggle('m', Boolean(window.QG_FORCE_MOBILE) || narrow);
    // 手机演示版在宽屏上画出手机外框
    root.classList.toggle('framed', Boolean(window.QG_FORCE_MOBILE) && !narrow);
  }
  document.documentElement.dataset.view = 'agent';
  applyMode();
  if (mq && mq.addEventListener) mq.addEventListener('change', applyMode);

  window.QG = { KB, Engine, AI, esc, clone, $, state, policyMap, money, signed, pct, unitOf, STATUS_META, showToast, blankScenario, ensureDefaults, views: {} };
})();
