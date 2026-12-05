/**
 * 海南自贸港加工增值免关税智能测算引擎（T001 核心确定性内核）
 *
 * 法规依据：
 * - 海关总署公告 2025 年第 158 号（加工增值免关税暂行办法）
 * - 海口海关公告〔2025〕6 号（实施要求、确认编号与累计编号）
 * - 琼府办〔2025〕34 号（海南自产货物认定与扣除）
 * - 财关税〔2025〕12 号 & 13 号（封关税收政策与进口征税商品清单）
 * - 海关总署等六部门公告 2025 年第 83 号（四类措施隔离）
 * - 海关总署令第 272 号 & 第 273 号（计征公式、四舍五入至分与审价规范）
 *
 * 设计红线：
 * 1. 全程使用 BigInt 定点精确计算，杜绝 IEEE 754 浮点误差。
 * 2. 30% 门槛判定采用精确交叉相乘（10 * S >= 13 * D），严禁先四舍五入再比较。
 * 3. 双层结论严格解耦：结论一（比例达标）与结论二（法定合规门槛）独立评估。
 */

(function (globalScope) {
  'use strict';

  const SCALE_DIGITS = 12;
  const SCALE = 10n ** BigInt(SCALE_DIGITS);

  /**
   * 精确解析十进制数字字符串为放大 10^12 倍的 BigInt
   * @param {string|number|bigint} input - 输入数值
   * @returns {bigint} 定点整数值
   */
  const NUMBER_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

  /** 全角数字、小数点、百分号、逗号转半角，去千分位 */
  function normalizeNumText(input) {
    return String(input).trim()
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/．/g, '.').replace(/％/g, '%').replace(/[,，]/g, '');
  }

  function toScaled(input) {
    if (typeof input === 'bigint') return input;
    if (input === null || input === undefined) return 0n;
    const raw = normalizeNumText(input).replace(/%$/, '');
    if (raw === '' || raw === '-' || raw === '+') return 0n;
    if (!NUMBER_RE.test(raw)) {
      return 0n;
    }
    // 处理科学计数法
    let normalized = raw;
    if (/[eE]/.test(raw)) {
      normalized = Number(raw).toFixed(SCALE_DIGITS);
    }
    const neg = normalized.startsWith('-');
    const body = normalized.replace(/^[+-]/, '');
    const parts = body.split('.');
    const intPart = parts[0] || '0';
    let fracPart = parts[1] || '';
    if (fracPart.length > SCALE_DIGITS) {
      // 超出 12 位小数按传统四舍五入截断
      const roundDigit = Number(fracPart[SCALE_DIGITS]);
      fracPart = fracPart.slice(0, SCALE_DIGITS);
      let val = BigInt(intPart) * SCALE + BigInt(fracPart);
      if (roundDigit >= 5) val += 1n;
      return neg ? -val : val;
    }
    fracPart = fracPart.padEnd(SCALE_DIGITS, '0');
    const val = BigInt(intPart) * SCALE + BigInt(fracPart);
    return neg ? -val : val;
  }

  /**
   * BigInt 传统四舍五入除法（ROUND_HALF_UP）
   * @param {bigint} num - 分子
   * @param {bigint} den - 分母（非零）
   * @returns {bigint} 舍入后的商
   */
  function divRoundHalfUp(num, den) {
    if (den === 0n) return 0n;
    const neg = (num < 0n) !== (den < 0n);
    const a = num < 0n ? -num : num;
    const b = den < 0n ? -den : den;
    const q = a / b;
    const r = a % b;
    const res = r * 2n >= b ? q + 1n : q;
    return neg ? -res : res;
  }

  /**
   * BigInt 向上取整除法（用于确保逆算缺口足够跨过 30% 门槛）
   * @param {bigint} num - 非负分子
   * @param {bigint} den - 正分母
   * @returns {bigint} 向上取整后的商
   */
  function divCeilNonNeg(num, den) {
    if (den <= 0n || num <= 0n) return 0n;
    return (num + den - 1n) / den;
  }

  /**
   * 定点乘法（返回放大 10^12 的结果）
   */
  function mulScaled(a, b) {
    return divRoundHalfUp(a * b, SCALE);
  }

  /**
   * 定点除法（返回放大 10^12 的结果）
   */
  function divScaled(a, b) {
    if (b === 0n) return 0n;
    return divRoundHalfUp(a * SCALE, b);
  }

  /**
   * 将放大 10^12 的定点值按 ROUND_HALF_UP 格式化为指定小数位字符串
   * @param {bigint} scaled - 定点值
   * @param {number} dp - 小数位数
   * @returns {string}
   */
  function formatScaled(scaled, dp = 2) {
    const neg = scaled < 0n;
    const absVal = neg ? -scaled : scaled;
    const factor = 10n ** BigInt(SCALE_DIGITS - dp);
    const rounded = dp < SCALE_DIGITS ? divRoundHalfUp(absVal, factor) : absVal * (10n ** BigInt(dp - SCALE_DIGITS));
    const str = rounded.toString().padStart(dp + 1, '0');
    if (dp === 0) return (neg && rounded !== 0n ? '-' : '') + str;
    const intStr = str.slice(0, -dp);
    const fracStr = str.slice(-dp);
    return (neg && rounded !== 0n ? '-' : '') + intStr + '.' + fracStr;
  }

  /**
   * 金额输入是否可用：空值视为未填（可用，按 0），否则必须是非负数字。
   * 用于防止“5万”“abc”这类无法识别的值被静默按 0 计算。
   */
  function isUsableAmount(input) {
    if (input === null || input === undefined || typeof input === 'bigint') return input === null || input === undefined || input >= 0n;
    const raw = normalizeNumText(input);
    if (raw === '') return true;
    return NUMBER_RE.test(raw) && !raw.startsWith('-');
  }

  /** 空值才用默认值；数值 0 保留为 0 */
  function orDefault(v, d) {
    return v === undefined || v === null || v === '' ? d : v;
  }

  /** 按小数位向下（朝负无穷）/向上取整，返回定点值 */
  function floorToDp(scaled, dp) {
    const f = 10n ** BigInt(SCALE_DIGITS - dp);
    const q = scaled >= 0n ? scaled / f : -((-scaled + f - 1n) / f);
    return q * f;
  }
  function ceilToDp(scaled, dp) {
    return -floorToDp(-scaled, dp);
  }

  /**
   * 将放大 10^12 的定点值按指定小数位舍入并返回新的定点值（对应海关 272 号令四舍五入至分）
   */
  function roundScaledTo(scaled, dp = 2) {
    return toScaled(formatScaled(scaled, dp));
  }

  /**
   * 千分位金额美化展示
   */
  function formatMoneyDisplay(scaled, dp = 2) {
    const s = formatScaled(scaled, dp);
    const parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }

  /**
   * 四类措施高风险 HS 前 4 位快速提示表（辅助识别，最终仍以动态业务日官方查询为准）
   */
  const QUOTA_PREFIXES = {
    '1001': '小麦（关税配额管理）',
    '1005': '玉米（关税配额管理）',
    '1006': '大米（关税配额管理）',
    '1701': '食糖（关税配额管理）',
    '5101': '羊毛（关税配额管理）',
    '5105': '毛条（关税配额管理）',
    '5201': '棉花（关税配额管理）',
    '3102': '氮肥/化肥（关税配额管理）',
    '3105': '复合肥/化肥（关税配额管理）'
  };

  /**
   * 在离线 13 号文 2323 项征税商品清单与 2026 样本表中检索 HS 编码或商品名称
   * @param {string} query - 8位/10位HS编码或中文关键词
   * @param {object} kb - 离线知识库对象
   * @returns {object} 检索结果
   */
  function searchTariffCatalog(query, kb) {
    const q = String(query || '').trim();
    if (!q || !kb) return { exactMatch: null, listMatches: [], sampleMatches: [], quotaWarning: null };

    const hs8 = q.replace(/\D/g, '').slice(0, 8);
    const hs4 = hs8.slice(0, 4);
    const quotaWarning = QUOTA_PREFIXES[hs4] || null;

    // 精确匹配 8 位编码（13 号文）
    let exactMatch = null;
    const listMatches = [];
    const list13 = kb.taxableList13 || [];
    for (let i = 0; i < list13.length; i++) {
      const row = list13[i];
      if (hs8.length === 8 && row[1] === hs8) {
        exactMatch = { seq: row[0], hs8: row[1], name: row[2], mfnRate: row[3], inList13: true };
      }
      if (listMatches.length < 30) {
        if ((hs8 && row[1].startsWith(hs8)) || row[2].includes(q)) {
          listMatches.push({ seq: row[0], hs8: row[1], name: row[2], mfnRate: row[3], inList13: true });
        }
      }
    }

    // 匹配 2026 精选 10 位税率表
    const sampleMatches = (kb.tariff2026Samples || []).filter((item) => {
      return (hs8 && item.hs_code_8.startsWith(hs8)) || item.goods_name.includes(q);
    });

    return { exactMatch, listMatches, sampleMatches, quotaWarning, hs8 };
  }

  /**
   * 依据海关总署令第 272 号从价计征进口三税（关税、消费税、增值税）
   * 单位：按传入的统一货币单位（元或万元），四舍五入精确到 2 位小数（若单位为万元，保留 4 位小数即分位精度）
   * @param {object} params
   * @param {bigint} params.customsVal - 计税价格（定点值）
   * @param {bigint} params.dutyRate - 关税税率（小数，如 12% 为 0.12）
   * @param {bigint} params.vatRate - 增值税税率（小数，如 13% 为 0.13）
   * @param {bigint} params.consRate - 消费税税率（小数，如 10% 为 0.10）
   * @param {boolean} params.exemptDuty - 是否免征进口关税
   * @param {number} params.roundDp - 舍入小数位（元=2，万元=6以保证换算成元仍精确至分）
   */
  function calcImportTaxesAdValorem({ customsVal, dutyRate, vatRate, consRate = 0n, exemptDuty = false, roundDp = 2 }) {
    const duty = exemptDuty ? 0n : roundScaledTo(mulScaled(customsVal, dutyRate), roundDp);
    let consTax = 0n;
    if (consRate > 0n && consRate < SCALE) {
      const consBase = divScaled(customsVal + duty, SCALE - consRate);
      consTax = roundScaledTo(mulScaled(consBase, consRate), roundDp);
    }
    const vatBase = customsVal + duty + consTax;
    const vatTax = roundScaledTo(mulScaled(vatBase, vatRate), roundDp);
    return {
      duty,
      consTax,
      vatTax,
      total: duty + consTax + vatTax
    };
  }

  /**
   * 加工增值免关税全维度主测算函数
   * @param {object} input - 完整业务输入对象
   * @param {object} [kb] - 可选离线知识库（用于 HS 编码与四类措施自动校验）
   * @returns {object} 结构化、可溯源的完整测算与诊断结果
   */
  function evaluateScenario(input, kb) {
    const unitMode = input.unitMode === 'yuan' ? 'yuan' : 'wan'; // 'wan' = 万元, 'yuan' = 元
    const unitLabel = unitMode === 'wan' ? '万元' : '元';
    const taxRoundDp = unitMode === 'wan' ? 4 : 2; // 万元下 4 位小数 = 1 元，6 位 = 1 分；展示保留 2~4 位
    const fxRate = toScaled(orDefault(input.fxRate, '1'));
    const effectiveFx = fxRate > 0n ? fxRate : SCALE;
    // 输入校验：无法识别或为负数的金额不得按 0 静默计算，一律列为资料问题
    const inputErrors = [];
    const checkAmount = (v, label) => {
      if (!isUsableAmount(v)) inputErrors.push(`${label}“${String(v).slice(0, 20)}”不是有效的非负数字`);
    };
    if (!isUsableAmount(orDefault(input.fxRate, '1')) || fxRate <= 0n) inputErrors.push('汇率须为大于 0 的数字');

    // 1. 汇总进口料件（含运保费，按汇率折算人民币）
    const importItems = (input.importItems || []).map((item) => {
      checkAmount(item.amount, `进口料件${item.name ? '“' + item.name + '”' : ''}金额`);
      checkAmount(item.dutyRate, '关税税率');
      const origAmt = toScaled(item.amount);
      const rmbAmt = mulScaled(origAmt, effectiveFx);
      const dutyRatePct = toScaled(orDefault(item.dutyRate, '0'));
      const vatRatePct = toScaled(orDefault(item.vatRate, '13'));
      const consRatePct = toScaled(orDefault(item.consRate, '0'));
      const dutyRate = divScaled(dutyRatePct, 100n * SCALE);
      const vatRate = divScaled(vatRatePct, 100n * SCALE);
      const consRate = divScaled(consRatePct, 100n * SCALE);

      const hsInfo = item.hsCode && kb ? searchTariffCatalog(item.hsCode, kb) : null;
      const itemTaxesIfPaid = calcImportTaxesAdValorem({
        customsVal: rmbAmt,
        dutyRate,
        vatRate,
        consRate,
        exemptDuty: false,
        roundDp: unitMode === 'wan' ? 6 : 2
      });

      return {
        ...item,
        origAmt,
        rmbAmt,
        dutyRate,
        vatRate,
        consRate,
        hsInfo,
        taxesIfPaid: itemTaxesIfPaid
      };
    });

    const totalImport = importItems.reduce((acc, it) => acc + it.rmbAmt, 0n);
    const chainOn = Boolean(input.chain && input.chain.enabled);
    // 累计计算时，标记为“上游结转”的料件已计入上游进口料件，本厂自有进口料件不再重复计入
    const ownImport = importItems.reduce((acc, it) => acc + (chainOn && it.fromUpstream ? 0n : it.rmbAmt), 0n);

    // 2. 汇总境内采购料件（自动处理“含国内增值税价 → 不含税到厂价”换算 + 海南自产货物扣除）
    let totalDomesticGross = 0n;
    let totalDomesticExclTax = 0n;
    let totalHainanSelfFromItems = 0n;

    const domesticItems = (input.domesticItems || []).map((item) => {
      checkAmount(item.amount, `境内采购料件${item.name ? '“' + item.name + '”' : ''}金额`);
      const rawAmt = toScaled(item.amount);
      const vatRatePct = toScaled(orDefault(item.vatRate, '13'));
      const vatRate = divScaled(vatRatePct, 100n * SCALE);
      // 158号公告第四条：境内采购料件按不含国内增值税的到厂价计算
      const exclTaxAmt = item.isTaxIncluded ? divScaled(rawAmt, SCALE + vatRate) : rawAmt;
      totalDomesticGross += rawAmt;
      totalDomesticExclTax += exclTaxAmt;
      if (item.isHainanSelfProduced) {
        totalHainanSelfFromItems += exclTaxAmt;
      }
      return {
        ...item,
        rawAmt,
        exclTaxAmt,
        vatRate
      };
    });

    // 若用户输入了独立的海南自产扣除额（优先以明细勾选与独立值取合理口径）
    checkAmount(input.hainanSelfProducedAmount, '海南自产货物金额');
    const explicitHainanSelf = toScaled(orDefault(input.hainanSelfProducedAmount, '0'));
    if (totalHainanSelfFromItems === 0n && explicitHainanSelf > totalDomesticExclTax) {
      inputErrors.push('海南自产货物金额大于境内采购料件合计（海南自产货物应包含在境内采购料件中）');
    }
    const hainanSelfDeduct = totalHainanSelfFromItems > 0n
      ? totalHainanSelfFromItems
      : (explicitHainanSelf > totalDomesticExclTax ? totalDomesticExclTax : explicitHainanSelf);

    const effectiveDomestic = totalDomesticExclTax - hainanSelfDeduct;
    const effectiveDenom = totalImport + effectiveDomestic;
    const denomWithoutHainanDeduct = totalImport + totalDomesticExclTax;

    // 3. 内销价格检查（资料完整性校验，对应官方“椰浆粉案例”）
    checkAmount(input.salesPrice, '内销价格');
    const hasSalesPrice = input.salesPrice !== '' && input.salesPrice !== null && input.salesPrice !== undefined && toScaled(input.salesPrice) > 0n;
    const salesPrice = hasSalesPrice ? toScaled(input.salesPrice) : 0n;
    const complianceInput = input.compliance || {};
    if (chainOn) {
      const ch = input.chain;
      checkAmount(ch.upstreamImport, '上游进口料件金额');
      checkAmount(ch.upstreamDomestic, '上游境内采购料件金额');
      checkAmount(ch.upstreamTransfer, '上游结转价格');
      if (toScaled(ch.upstreamTransfer) <= 0n || toScaled(ch.upstreamImport) + toScaled(ch.upstreamDomestic) <= 0n) {
        inputErrors.push('启用了上下游累计计算，但上游进口料件、境内采购料件或结转价格未填写');
      }
    }
    const isDataIncomplete = inputErrors.length > 0 || !hasSalesPrice || totalImport <= 0n || complianceInput.isInfoComplete === false;

    // 4. 加工增值率精确计算（含“未扣除海南自产”对照值）
    let rawRatio = 0n;
    let rawRatioWithoutHainan = 0n;
    let ratioQualified = false;
    let valueAddedAmount = 0n;
    let minSalesNeeded = 0n;
    let priceGap = 0n;
    let maxMatAllowed = 0n;
    let matReductionNeeded = 0n;
    let pctPointGap = 0n;
    let hainanReplaceNeeded = 0n;
    let canSolveByHainanOnly = false;
    let remainingPriceGapAfterMaxHainan = 0n;

    // 5. 上下游累计计算（158号公告第五条；累计编号见海口海关公告〔2025〕6号）
    let chainResult = null;
    if (chainOn && !isDataIncomplete) {
      const upImp = toScaled(input.chain.upstreamImport || '0');
      const upDom = toScaled(input.chain.upstreamDomestic || '0');
      const upTransfer = toScaled(input.chain.upstreamTransfer || '0');
      const upDenom = upImp + upDom;
      const upRatio = upDenom > 0n ? divScaled(upTransfer - upDenom, upDenom) : 0n;
      const upQualified = upDenom > 0n && 10n * upTransfer >= 13n * upDenom;

      // 本厂单独计算：上游结转价视同本厂料件，加上本厂自有进口料件与有效境内料件
      const downSoloDenom = upTransfer + ownImport + effectiveDomestic;
      const downSoloRatio = downSoloDenom > 0n ? divScaled(salesPrice - downSoloDenom, downSoloDenom) : 0n;
      const downSoloQualified = downSoloDenom > 0n && 10n * salesPrice >= 13n * downSoloDenom;

      // 累计：∑参与累计企业进口料件 + ∑参与累计企业境内采购料件（上游结转价不重复计入）
      const mergedImport = upImp + ownImport;
      const mergedDomestic = upDom + effectiveDomestic;
      const mergedDenom = mergedImport + mergedDomestic;
      const mergedRatio = mergedDenom > 0n ? divScaled(salesPrice - mergedDenom, mergedDenom) : 0n;
      const mergedQualified = mergedDenom > 0n && 10n * salesPrice >= 13n * mergedDenom;

      chainResult = {
        enabled: true,
        upstreamName: input.chain.upstreamName || '上游备案企业（虚构数据）',
        upImp, upDom, upTransfer, upRatio, upQualified,
        downSoloDenom, downSoloRatio, downSoloQualified,
        mergedImport, mergedDomestic, mergedDenom, mergedRatio, mergedQualified
      };
    }

    // 判定所用分母：启用累计时取累计分母，否则取本厂有效分母
    const judgeDenom = chainResult ? chainResult.mergedDenom : effectiveDenom;

    if (!isDataIncomplete && judgeDenom > 0n) {
      valueAddedAmount = salesPrice - judgeDenom;
      rawRatio = divScaled(valueAddedAmount, judgeDenom);
      // 严禁先四舍五入：直接用 10 * salesPrice >= 13 * judgeDenom 精确比较
      ratioQualified = 10n * salesPrice >= 13n * judgeDenom;

      if (denomWithoutHainanDeduct > 0n) {
        rawRatioWithoutHainan = divScaled(salesPrice - (judgeDenom + hainanSelfDeduct), judgeDenom + hainanSelfDeduct);
      }

      // 调整量按展示精度取整（万元 4 位小数 = 1 元，元 2 位小数 = 1 分），且一律朝“能达标”的方向取，
      // 保证用户照着显示的数调整后确实达到 30%
      const gapDp = unitMode === 'wan' ? 4 : 2;
      // 逆算 1：固定料件，所需最低内销价 = judgeDenom * 1.3（向上取整）
      minSalesNeeded = ceilToDp(divCeilNonNeg(judgeDenom * 13n, 10n), gapDp);
      priceGap = ratioQualified ? 0n : (minSalesNeeded > salesPrice ? minSalesNeeded - salesPrice : 0n);

      // 逆算 2：固定内销价，允许的最高料件合计 = salesPrice * 10 / 13（向下取整），需压减额向上取整
      const exactMaxMat = (salesPrice * 10n) / 13n;
      maxMatAllowed = floorToDp(exactMaxMat, gapDp);
      matReductionNeeded = ratioQualified ? 0n : (judgeDenom > exactMaxMat ? ceilToDp(judgeDenom - exactMaxMat, gapDp) : 0n);

      // 未达标时，展示用比例不得因舍入显示为 30%：比例向下取，百分点差距向上取
      const threshold = (3n * SCALE) / 10n;
      if (!ratioQualified && rawRatio >= threshold) rawRatio = threshold - 1n;
      pctPointGap = ratioQualified ? 0n : (threshold - rawRatio) * 100n;

      // 延伸 1（路径 A）：琼府办〔2025〕34号 海南自产料件替代逆算
      // 把普通境内料件中的 X 替换为海南自产货物，分母减少 X、分子增加 X，达标需 X >= matReductionNeeded
      hainanReplaceNeeded = matReductionNeeded;
      canSolveByHainanOnly = !ratioQualified && effectiveDomestic >= hainanReplaceNeeded && hainanReplaceNeeded > 0n;
      if (!ratioQualified && effectiveDomestic < hainanReplaceNeeded) {
        const denomAfterAllHainan = judgeDenom - effectiveDomestic; // 全部普通境内料件换成海南自产后的分母
        const minSalesAfterAllHainan = ceilToDp(divCeilNonNeg(denomAfterAllHainan * 13n, 10n), gapDp);
        remainingPriceGapAfterMaxHainan = minSalesAfterAllHainan > salesPrice ? minSalesAfterAllHainan - salesPrice : 0n;
      }
    }

    // 若启用了累计码且合并达标，有效比例判定以合并结果为准
    const effectiveRatioQualified = ratioQualified;
    const effectiveDisplayRatio = rawRatio;

    // 6. 结论二：法定合规门槛逐项体检（与比例达标严格解耦）
    const autoQuotaHits = importItems
      .filter((it) => it.hsInfo && it.hsInfo.quotaWarning)
      .map((it) => `${it.name || it.hsCode}（${it.hsInfo.quotaWarning}）`);
    // 三态：true=已满足，false=不满足，null/undefined=待确认（默认不替企业假定已满足）
    const tri = (v) => (v === true ? 'pass' : (v === false ? 'fail' : 'pending'));
    const fourMeasuresState = autoQuotaHits.length > 0 || complianceInput.isFourMeasures === true
      ? 'fail'
      : (complianceInput.isFourMeasures === false ? 'pass' : 'pending');
    const hitFourMeasures = fourMeasuresState === 'fail';
    const encouragedState = input.industryCode === 'NON-ENC-00' ? 'fail' : tri(complianceInput.isEncouraged);
    const filedState = tri(complianceInput.isFiledAndErp);
    const substantialState = tri(complianceInput.isSubstantialProcessing);

    const pick = (st, texts) => texts[st];
    const complianceChecks = [
      {
        id: 'data_completeness',
        title: '价格与料件资料完整',
        state: isDataIncomplete ? 'fail' : 'pass',
        detail: isDataIncomplete
          ? (inputErrors.length ? `数据有误：${inputErrors.join('；')}。` : '缺少内销价格或进口料件金额，暂不出具结论（参照官方椰浆粉案例口径）。')
          : '进口料件、境内采购料件和内销价格齐备，可按公式计算。',
        policyId: 'P-158-4'
      },
      {
        id: 'encouraged_industry',
        title: '鼓励类产业企业',
        state: encouragedState,
        detail: pick(encouragedState, {
          pass: '在海南自贸港登记注册、具有独立法人资格，从事鼓励类产业目录规定的生产加工业务。',
          fail: '不属于鼓励类产业目录规定的产业项目，或不是在海南登记注册的独立法人，不适用本政策。',
          pending: '待确认：企业须在海南登记注册、具有独立法人资格，并从事鼓励类产业目录规定的生产加工业务。'
        }),
        policyId: 'P-158-3'
      },
      {
        id: 'filing',
        title: '已备案并建立加工增值专用账册',
        state: filedState,
        detail: pick(filedState, {
          pass: '已在海南省公共信息服务平台完成企业、料件及制成品备案，经海口海关评估并建立专用账册。',
          fail: '尚未完成备案或未经海关评估，暂不能办理加工增值申报；须先向省商务厅指定单位申请。',
          pending: '待确认：首次享受政策须经市县初核、省商务厅审核、海口海关评估后，通过省公共信息服务平台备案。'
        }),
        policyId: 'P-158-7'
      },
      {
        id: 'substantial_processing',
        title: '不属于微小加工',
        state: substantialState,
        detail: pick(substantialState, {
          pass: `已确认发生实质性制造、加工${complianceInput.processingDesc ? '：' + complianceInput.processingDesc : ''}。`,
          fail: '仅经掺混、贴标、换包装、分拆、组合包装、削尖、去壳、简单研磨或简单切割等微小加工的，即使达到 30% 也不免征进口关税。',
          pending: '待确认：微小加工由海南省商务厅会同省内相关单位认定。'
        }),
        policyId: 'P-158-11'
      },
      {
        id: 'four_measures',
        title: '不涉及四类措施',
        state: fourMeasuresState,
        detail: pick(fourMeasuresState, {
          pass: '进口料件及制成品不涉及关税配额、贸易救济、中止关税减让、加征关税措施（申报时仍应以最新公告复核）。',
          fail: `涉及四类措施${autoQuotaHits.length ? '（按编码提示：' + autoQuotaHits.join('；') + '）' : ''}，不免征进口关税，并执行相应措施。`,
          pending: '待确认：须核查料件及制成品是否涉及关税配额、贸易救济、中止关税减让或加征关税措施。'
        }),
        policyId: 'P-158-11'
      }
    ].map((c) => ({ ...c, passed: c.state === 'pass' }));

    const allCompliancePassed = complianceChecks.every((c) => c.state === 'pass');
    const failedChecks = complianceChecks.filter((c) => c.state === 'fail');
    const pendingChecks = complianceChecks.filter((c) => c.state === 'pending');
    const pctStr = (ratio, dp) => (ratioQualified
      ? formatScaled(ratio * 100n, dp)
      : formatScaled(floorToDp(ratio * 100n, dp), dp));
    const gapPointsStr = formatScaled(ceilToDp(pctPointGap, 2), 2);
    const ratioPctStr = pctStr(effectiveDisplayRatio, 2);

    // 综合状态：PASS | PENDING | RATIO_FAIL | COMPLIANCE_FAIL | BOTH_FAIL | INCOMPLETE
    let finalStatus;
    let finalTitle;
    let finalSummary;
    if (isDataIncomplete) {
      finalStatus = 'INCOMPLETE';
      finalTitle = '资料不足，暂不出具结论';
      finalSummary = inputErrors.length
        ? `以下数据需要更正：${inputErrors.join('；')}。资料有误时不作推算。`
        : '缺少内销价格或进口料件金额。资料不全时不作推算，请补全后重新计算。';
    } else if (!effectiveRatioQualified && failedChecks.length) {
      finalStatus = 'BOTH_FAIL';
      finalTitle = '比例未达 30%，且存在不予免税情形';
      finalSummary = `加工增值率 ${ratioPctStr}%，低于 30%；同时${failedChecks.map((f) => f.title).join('、')}一项未满足。`;
    } else if (!effectiveRatioQualified) {
      finalStatus = 'RATIO_FAIL';
      finalTitle = '加工增值率未达 30%，暂不能免征进口关税';
      finalSummary = `精确值 ${pctStr(effectiveDisplayRatio, 4)}%，距 30% 还差 ${gapPointsStr} 个百分点。可参考下方差距测算调整价格或料件结构。`;
    } else if (failedChecks.length) {
      finalStatus = 'COMPLIANCE_FAIL';
      finalTitle = '比例已达 30%，但不能免征进口关税';
      finalSummary = `加工增值率 ${ratioPctStr}% 已达标，但${failedChecks.map((f) => f.title).join('、')}未满足，依据 158 号公告不免征进口关税。`;
    } else if (pendingChecks.length) {
      finalStatus = 'PENDING';
      finalTitle = `比例已达 30%，另有 ${pendingChecks.length} 项条件待确认`;
      finalSummary = `加工增值率 ${ratioPctStr}%，比例条件已满足。能否免征进口关税，还取决于：${pendingChecks.map((f) => f.title).join('、')}。`;
    } else {
      finalStatus = 'PASS';
      finalTitle = '比例达标，其他条件已确认：可申请免征进口关税';
      finalSummary = `加工增值率 ${ratioPctStr}%，所列其他条件均已确认。实际以海关系统生成的内销免征进口关税确认编号为准；进口环节增值税、消费税照章征收。`;
    }

    // 7. 延伸 2：“真省多少钱”二线进口三税全账单对比
    const finishedVatRate = divScaled(toScaled(orDefault(input.finishedVatRate, '13')), 100n * SCALE);
    const finishedConsRate = divScaled(toScaled(orDefault(input.finishedConsRate, '0')), 100n * SCALE);

    // 方案 B（不免关税：按各进口料件原值与税率补缴进口三税，对应财关税12号第二条）
    const planB = importItems.reduce(
      (acc, it) => ({
        duty: acc.duty + it.taxesIfPaid.duty,
        consTax: acc.consTax + it.taxesIfPaid.consTax,
        vatTax: acc.vatTax + it.taxesIfPaid.vatTax,
        total: acc.total + it.taxesIfPaid.total
      }),
      { duty: 0n, consTax: 0n, vatTax: 0n, total: 0n }
    );

    // 方案 A（达标免征进口关税，照章征收进口环节增消税）
    // 制成品口径（对照参考，G-009 待海关书面确认）：以制成品内销价格为基数计征进口环节消费税与增值税（关税=0）
    const planA_FinishedBase = hasSalesPrice
      ? calcImportTaxesAdValorem({
          customsVal: salesPrice,
          dutyRate: 0n,
          vatRate: finishedVatRate,
          consRate: finishedConsRate,
          exemptDuty: true,
          roundDp: unitMode === 'wan' ? 6 : 2
        })
      : { duty: 0n, consTax: 0n, vatTax: 0n, total: 0n };

    // 进口料件口径（默认，依据财关税〔2025〕12 号第二条）：以进口料件原值为基数免关税照章征进口环节增消税
    const planA_MaterialBase = importItems.reduce(
      (acc, it) => {
        const t = calcImportTaxesAdValorem({
          customsVal: it.rmbAmt,
          dutyRate: 0n,
          vatRate: it.vatRate,
          consRate: it.consRate,
          exemptDuty: true,
          roundDp: unitMode === 'wan' ? 6 : 2
        });
        return {
          duty: 0n,
          consTax: acc.consTax + t.consTax,
          vatTax: acc.vatTax + t.vatTax,
          total: acc.total + t.total
        };
      },
      { duty: 0n, consTax: 0n, vatTax: 0n, total: 0n }
    );

    // 直接免征的进口关税额（关税不可抵扣，免征部分直接减少成本）
    const dutySaved = planB.duty;
    // 连带减少的消费税与增值税（在料件基数口径下，因关税归零引起的税上税减少）
    const cascadeTaxSavedMaterialBase = planB.total - planA_MaterialBase.total;

    // 7B. 收益对比：同一批货“海南加工后内销” vs “料件直接进内地加工后销售”（不考虑合运分运）
    const ro = input.routeOptions || {};
    const otherCost = toScaled(orDefault(ro.otherCost, '0'));
    const citMainlandRate = divScaled(toScaled(orDefault(ro.citRateMainland, '25')), 100n * SCALE);
    const citHainanOn = Boolean(ro.citHainanOn);
    const citHainanRate = citHainanOn
      ? divScaled(toScaled(orDefault(ro.citRateHainan, '15')), 100n * SCALE)
      : citMainlandRate;
    const exemptApplies = !isDataIncomplete && finalStatus === 'PASS';
    const exemptIfConfirmed = !isDataIncomplete && (finalStatus === 'PASS' || finalStatus === 'PENDING');
    // 路线一（海南）：达标且条件满足则免征进口关税；否则按进口料件补缴（财关税〔2025〕12号第二条）
    const dutyHainan = exemptIfConfirmed ? 0n : planB.duty;
    // 路线二（内地）：料件以一般贸易进口至内地，按进口料件缴纳关税
    const dutyMainland = planB.duty;
    // 累计计算时按全链条料件比较（上游进口 + 本企业自有进口；上游境内 + 本企业境内）
    const chainScope = Boolean(chainResult);
    const importCost = chainScope ? chainResult.mergedImport : totalImport;
    const domesticCost = chainScope ? chainResult.upDom + totalDomesticExclTax : totalDomesticExclTax;
    const baseCost = importCost + domesticCost + otherCost;
    const pretaxHainan = salesPrice - baseCost - dutyHainan;
    const pretaxMainland = salesPrice - baseCost - dutyMainland;
    const cit = (profit, rate) => (profit > 0n ? roundScaledTo(mulScaled(profit, rate), unitMode === 'wan' ? 6 : 2) : 0n);
    const citHainan = cit(pretaxHainan, citHainanRate);
    const citMainland = cit(pretaxMainland, citMainlandRate);
    const citHainanAtMainlandRate = cit(pretaxHainan, citMainlandRate);
    const afterTaxHainan = pretaxHainan - citHainan;
    const afterTaxMainland = pretaxMainland - citMainland;
    const routeComparison = {
      available: !isDataIncomplete,
      exemptApplies,
      exemptIfConfirmed,
      otherCost,
      chainScope,
      importCost,
      domesticCost,
      citHainanOn,
      citHainanRate,
      citMainlandRate,
      hainan: { duty: dutyHainan, pretax: pretaxHainan, cit: citHainan, afterTax: afterTaxHainan },
      mainland: { duty: dutyMainland, pretax: pretaxMainland, cit: citMainland, afterTax: afterTaxMainland },
      dutySavingPretax: dutyMainland - dutyHainan,
      // 关税节省在扣除所得税影响后的净额（两条路线按同一所得税率计算）
      dutyEffectAfterTax: (pretaxHainan - citHainanAtMainlandRate) - afterTaxMainland,
      // 海南 15% 企业所得税带来的额外收益（选项开启时）
      citRateEffect: citHainanAtMainlandRate - citHainan,
      totalAfterTaxGain: afterTaxHainan - afterTaxMainland,
      importVatMainland: planB.vatTax,
      importConsMainland: planB.consTax
    };

    // 8. 动态生成下一步通关行动清单（延伸 4：衔接 T005 与 159 号 / 6 号 / 4 号公告）
    const actionChecklist = buildActionChecklist({
      finalStatus,
      isAeo: Boolean(complianceInput.isAeo),
      useHainanSelf: hainanSelfDeduct > 0n,
      useChain: Boolean(chainResult && chainResult.mergedQualified),
      hitFourMeasures,
      failedChecks,
      pendingChecks
    });

    return {
      unitMode,
      unitLabel,
      taxRoundDp,
      isDataIncomplete,
      inputErrors,
      totals: {
        totalImport,
        totalDomesticGross,
        totalDomesticExclTax,
        hainanSelfDeduct,
        effectiveDomestic,
        effectiveDenom,
        denomWithoutHainanDeduct,
        salesPrice,
        valueAddedAmount
      },
      importItems,
      domesticItems,
      ratio: {
        rawRatio,
        rawRatioPctStr: pctStr(rawRatio, 4) + '%',
        displayPctStr: pctStr(rawRatio, 2) + '%',
        effectiveDisplayRatio,
        effectiveDisplayPctStr: pctStr(effectiveDisplayRatio, 2) + '%',
        effectiveRawPctStr: pctStr(effectiveDisplayRatio, 4) + '%',
        rawRatioWithoutHainan,
        judgeDenom,
        withoutHainanPctStr: formatScaled(rawRatioWithoutHainan * 100n, 2) + '%',
        qualified: ratioQualified,
        effectiveQualified: effectiveRatioQualified,
        pctPointGap,
        pctPointGapStr: gapPointsStr
      },
      gaps: {
        minSalesNeeded,
        priceGap,
        maxMatAllowed,
        matReductionNeeded,
        hainanReplaceNeeded,
        canSolveByHainanOnly,
        remainingPriceGapAfterMaxHainan
      },
      chainResult,
      compliance: {
        checks: complianceChecks,
        allPassed: allCompliancePassed,
        failedChecks,
        pendingChecks
      },
      routeComparison,
      verdict: {
        status: finalStatus,
        title: finalTitle,
        summary: finalSummary
      },
      taxes: {
        planB_PayOnMaterial: planB,
        planA_FinishedBase,
        planA_MaterialBase,
        dutySaved,
        cascadeTaxSavedMaterialBase
      },
      actionChecklist
    };
  }

  /**
   * 生成场景化通关行动清单
   */
  function buildActionChecklist({ finalStatus, isAeo, useHainanSelf, useChain, hitFourMeasures, failedChecks, pendingChecks }) {
    const steps = [];
    const ready = finalStatus === 'PASS';

    if (finalStatus === 'INCOMPLETE') {
      steps.push({
        step: '1', phase: '补齐计算资料', status: 'blocked', owner: '企业财务 / 关务',
        action: '补齐进口料件的商业发票与运保费单据、境内采购的不含税到厂价凭证、拟内销的成交价格，然后重新计算。',
        policyId: 'P-158-4'
      });
      return steps;
    }

    if (hitFourMeasures) {
      steps.push({
        step: '!', phase: '涉及四类措施：不适用免征进口关税', status: 'blocked', owner: '企业关务 / 海口海关',
        action: '按财关税〔2025〕12号第五条，进入内地时按进口料件补缴进口关税、进口环节增值税和消费税，并执行相应措施。可评估更换料件来源或改为出口。',
        policyId: 'P-12-ALL'
      });
      return steps;
    }

    (failedChecks || []).forEach((fc, idx) => {
      steps.push({ step: `整改${idx + 1}`, phase: fc.title, status: 'blocked', owner: '企业', action: fc.detail, policyId: fc.policyId });
    });
    (pendingChecks || []).forEach((pc, idx) => {
      steps.push({ step: `确认${idx + 1}`, phase: pc.title, status: 'pending', owner: '企业 / 主管部门', action: pc.detail, policyId: pc.policyId });
    });

    if (finalStatus === 'RATIO_FAIL' || finalStatus === 'BOTH_FAIL') {
      steps.push({
        step: '优化', phase: '使加工增值率达到 30%', status: 'pending', owner: '采购 / 生产 / 财务',
        action: '可评估：① 将部分境内料件改为采购经认定的海南自产货物（琼府办〔2025〕34号）；② 符合条件的保税料件与岛内上下游备案企业累计计算（158号公告第五条）；③ 提升真实附加值。内销价格和料件价格须符合海关计税价格规定，不得为达标人为调价。',
        policyId: 'P-HN-34'
      });
    }

    steps.push({
      step: '1', phase: '企业备案与专用账册', status: ready ? 'ready' : 'pending', owner: '省商务厅指定单位 → 海口海关',
      action: '向省商务厅指定单位申请，经市县初核、省级审核、海口海关评估后，通过省公共信息服务平台备案企业、料件、制成品及加工工艺，建立加工增值专用账册。',
      policyId: 'P-158-7'
    });
    if (useHainanSelf) {
      steps.push({
        step: '1A', phase: '核对海南自产货物认定', status: 'ready', owner: '海南供应商 / 省商务厅',
        action: '确认所采购货物已列入经认定的海南自产货物名录，留存认定信息，用于从境内采购料件中扣除。',
        policyId: 'P-HN-34'
      });
    }
    if (useChain) {
      steps.push({
        step: '1B', phase: '上游企业办理累计编号', status: 'ready', owner: '上游备案企业 → 本企业',
        action: '上游备案企业通过“单一窗口”申请内销免征进口关税累计编号，随专用账册结转至本企业累计计算。',
        policyId: 'P-HK-6'
      });
    }
    steps.push({
      step: '2', phase: '出岛前加工增值申报，取得确认编号', status: ready ? 'ready' : 'pending', owner: '企业关务',
      action: '货物进入内地前办理加工增值申报；达到 30% 的，海关系统自动生成内销免征进口关税确认编号。企业对申报数据的真实、准确、完整负责。',
      policyId: 'P-158-7'
    });
    steps.push({
      step: '3', phase: isAeo ? '分批出岛、集中申报' : '经“二线口岸”申报纳税', status: ready ? 'ready' : 'pending', owner: '企业关务 / 报关企业',
      action: isAeo
        ? '符合条件的高级认证企业可先分批办理货物实际出岛，再按规定期限集中办理报关纳税，凭确认编号免征进口关税，照章缴纳进口环节增值税、消费税。'
        : '凭确认编号及合同、发票、装箱单等单证，经“二线口岸”海关监管通道办理进口申报纳税：免征进口关税，照章缴纳进口环节增值税、消费税。',
      policyId: isAeo ? 'P-HK-4' : 'P-159-L2'
    });
    return steps;
  }

  /**
   * 批量测算多票 CSV/对象数组
   */
  function evaluateBatchRows(rows, kb) {
    return (rows || []).map((row, idx) => {
      const parseBool = (v, def = null) => {
        if (typeof v === 'boolean') return v;
        const s = String(v || '').trim().toLowerCase();
        if (['否', 'no', 'false', '0', 'n'].includes(s)) return false;
        if (['是', 'yes', 'true', '1', 'y'].includes(s)) return true;
        return def;
      };
      const domTotal = toScaled(row.domesticMat || '0');
      const hnSelf = toScaled(row.hainanSelf || '0');
      const domItems = [];
      if (!isUsableAmount(row.domesticMat || '')) {
        // 无法识别的金额原样交给引擎，由引擎判为资料有误，不按 0 放行
        domItems.push({ name: '境内料件', amount: String(row.domesticMat), isTaxIncluded: false, vatRate: '13', isHainanSelfProduced: false });
      } else if (domTotal > 0n) {
        if (hnSelf > 0n && hnSelf <= domTotal) {
          if (domTotal - hnSelf > 0n) {
            domItems.push({ name: '普通境内料件', amount: formatScaled(domTotal - hnSelf, 4), isTaxIncluded: false, vatRate: '13', isHainanSelfProduced: false });
          }
          domItems.push({ name: '海南自产料件', amount: formatScaled(hnSelf, 4), isTaxIncluded: false, vatRate: '9', isHainanSelfProduced: true });
        } else {
          domItems.push({ name: '境内料件', amount: row.domesticMat, isTaxIncluded: false, vatRate: '13', isHainanSelfProduced: false });
        }
      }

      const scenario = {
        unitMode: 'wan',
        fxRate: '1',
        importItems: [
          {
            name: row.product || `货品-${idx + 1}`,
            hsCode: String(row.hsCode || ''),
            amount: String(row.importMat || '0'),
            dutyRate: String(row.dutyRate || '0'),
            vatRate: String(row.vatRate || '13'),
            consRate: String(row.consRate || '0')
          }
        ],
        domesticItems: domItems,
        hainanSelfProducedAmount: String(row.hainanSelf || '0'),
        salesPrice: String(row.salesPrice || ''),
        finishedVatRate: String(row.vatRate || '13'),
        finishedConsRate: String(row.consRate || '0'),
        compliance: {
          isEncouraged: parseBool(row.encouraged),
          isIndependentLegal: true,
          isFiledAndErp: parseBool(row.filed),
          isSubstantialProcessing: parseBool(row.substantial),
          isFourMeasures: parseBool(row.fourMeasures),
          isInfoComplete: true
        }
      };

      const res = evaluateScenario(scenario, kb);
      // 识别高危临界票（27% <= ratio < 30%）
      const isNearThreshold = !res.isDataIncomplete && !res.ratio.effectiveQualified && res.ratio.effectiveDisplayRatio >= (27n * SCALE) / 100n;
      return {
        ticketNo: row.ticketNo || `BATCH-${idx + 1}`,
        product: row.product || `未命名商品 ${idx + 1}`,
        hsCode: String(row.hsCode || ''),
        rawRow: row,
        scenario,
        result: res,
        isNearThreshold
      };
    });
  }

  /**
   * 轻量 RFC-4180 CSV 解析器（支持引号转义、UTF-8 BOM、空行过滤）
   */
  function parseCsvText(text) {
    const clean = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          row.push(cell.trim());
          cell = '';
        } else if (ch === '\r' && next === '\n') {
          row.push(cell.trim());
          if (row.some((c) => c !== '')) rows.push(row);
          row = [];
          cell = '';
          i++;
        } else if (ch === '\n' || ch === '\r') {
          row.push(cell.trim());
          if (row.some((c) => c !== '')) rows.push(row);
          row = [];
          cell = '';
        } else {
          cell += ch;
        }
      }
    }
    row.push(cell.trim());
    if (row.some((c) => c !== '')) rows.push(row);
    if (rows.length < 2) return [];

    const headers = rows[0];
    return rows.slice(1).map((cols) => {
      const obj = {};
      headers.forEach((h, i) => {
        obj[h] = cols[i] !== undefined ? cols[i] : '';
      });
      return obj;
    });
  }

  /**
   * 本地离线文本规则解析器（无 AI Key 也能从自然语言/备忘录快速提取关键数字）
   */
  function parseTextLocally(text) {
    const src = String(text || '');
    const pick = (patterns) => {
      for (const re of patterns) {
        const m = src.match(re);
        if (m && m[1]) return m[1];
      }
      return null;
    };
    const importAmt = pick([
      /进口(?:料件|原料|货物|货值|成本)[^\d]{0,12}(\d+(?:\.\d+)?)/,
      /(?:保税|零关税)(?:料件|原料)[^\d]{0,12}(\d+(?:\.\d+)?)/
    ]);
    const domesticAmt = pick([
      /(?:境内|国内|内地)(?:采购|料件|辅料|包材)[^\d]{0,12}(\d+(?:\.\d+)?)/
    ]);
    const hainanSelf = pick([
      /海南自产[^\d]{0,12}(\d+(?:\.\d+)?)/
    ]);
    const salesPrice = pick([
      /(?:内销|出岛|销售|成交)(?:价|价格|货值|总额)[^\d]{0,12}(\d+(?:\.\d+)?)/,
      /卖(?:到内地)?[^\d]{0,8}(\d+(?:\.\d+)?)/
    ]);
    const dutyRate = pick([
      /(?:关税|进口关税)(?:税率|率)?[^\d]{0,8}(\d+(?:\.\d+)?)%/
    ]);
    const hsCode = pick([/\b(\d{8,10})\b/]);
    const isTinyProcess = /仅.*(?:贴标|换包装|分装|简单混合)|贴标换包装/.test(src);
    const isFour = /小麦|玉米|大米|食糖|棉花|羊毛|化肥|反倾销|关税配额|四类措施/.test(src);
    const unitMode = /(?:\d+(?:\.\d+)?)\s*万/.test(src) ? 'wan' : (/元/.test(src) && !/万/.test(src) ? 'yuan' : 'wan');

    return {
      importAmt,
      domesticAmt,
      hainanSelf,
      salesPrice,
      dutyRate,
      hsCode,
      isTinyProcess,
      isFour,
      unitMode
    };
  }

  const Engine = {
    SCALE_DIGITS,
    SCALE,
    toScaled,
    mulScaled,
    divScaled,
    formatScaled,
    formatMoneyDisplay,
    roundScaledTo,
    searchTariffCatalog,
    calcImportTaxesAdValorem,
    evaluateScenario,
    evaluateBatchRows,
    parseCsvText,
    parseTextLocally
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Engine;
  } else {
    globalScope.HainanEngine = Engine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
