/**
 * 琼关智算 · 智能测算核心（纯逻辑，可在 Node 中测试）
 *
 * 分工原则：大模型只负责“听懂”和“解释”，所有数字由 engine.js 计算。
 *  - parseLocal：本地规则从一段中文描述中识别料件、价格、税率和条件（离线可用）
 *  - normalizeExtraction：校验大模型或本地规则的识别结果，只保留合法字段
 *  - applyExtraction：把识别结果合并进测算单
 *  - nextConditionToAsk：决定下一个需要追问的免税条件
 *  - detectIntent：判断一句话是提供数据、提问还是要求某个操作
 */
(function (root) {
  'use strict';

  const NUM = '(\\d+(?:\\.\\d+)?)';
  const FX_WORD = '(?:美元|美金|欧元|港币|港元|日元|英镑|澳元|加元|新加坡元)';
  const COUNT_WORD = '[罐吨件箱瓶包袋个只台套斤条盒支片头株粒桶卷张]';

  function toHalfWidth(s) {
    return String(s || '')
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/．/g, '.').replace(/％/g, '%')
      // 千分位：800,000 → 800000（只去掉数字之间、后接 3 位数字的逗号）
      .replace(/(\d)[,，](?=\d{3}(?!\d))/g, '$1');
  }

  function cleanNum(v) {
    if (v === null || v === undefined || v === '') return null;
    const s = String(v).replace(/[,，\s]/g, '');
    return /^\d+(\.\d+)?$/.test(s) ? s : null;
  }

  /** 十进制字符串乘以 10^k（字符串运算，不引入浮点误差） */
  function shiftDec(v, k) {
    const [i, f = ''] = String(v).split('.');
    let digits = i + f;
    let point = i.length + k;
    if (point <= 0) { digits = '0'.repeat(1 - point) + digits; point = 1; }
    if (point > digits.length) digits = digits.padEnd(point, '0');
    let r = digits.slice(0, point) + (point < digits.length ? '.' + digits.slice(point) : '');
    r = r.replace(/^0+(?=\d)/, '');
    if (r.includes('.')) r = r.replace(/0+$/, '').replace(/\.$/, '');
    return r || '0';
  }
  /** 两个非负十进制字符串相减，结果不小于 0（精确到 6 位小数） */
  function decSub(a, b) {
    const micro = (v) => BigInt(shiftDec(v, 6).split('.')[0] || '0');
    const d = micro(a) - micro(b);
    return d > 0n ? shiftDec(d.toString(), -6) : '0';
  }
  function convertUnit(v, from, to) {
    if (!from || !to || from === to) return v;
    return from === 'yuan' ? shiftDec(v, -4) : shiftDec(v, 4);
  }

  // “含运保费 2 万元”“其中关税 1 万元”这类金额已包含在前面的金额里，不单独计入
  // 只认“含运保费 2 万”这种紧贴金额的说法；“含增值税的包材 22.6 万”“不含税 20 万”是料件本身
  const INCLUDED_BEFORE = /(?<!不)(?:含|包括|包含|其中)\s*(?:运保费|运费|保险费|保费|运杂费|关税|税费|税款|增值税|消费税)\s*(?:为|是|约|共|计|:)?\s*$/;
  // 同一句里第 2 个及以后的金额若是这些名目，不是料件
  const NON_MATERIAL = /人工|加工费|工资|水电|电费|费用|制造成本|生产成本|价格|售价|利润|租金|房租|折旧|运费|税费|税款/;
  const CORRECTION_TAIL = /(其实是?|实际上?是?|改为|改成|应该是|更正为?|修改为)$/;
  /** 清理识别出的名称：去掉“含增值税的”前缀、“其实是”等尾巴；剩下泛称则返回 null */
  function cleanName(nm) {
    if (!nm) return null;
    const s = nm.replace(/^不?含(?:增值)?税(?:的)?/, '').replace(CORRECTION_TAIL, '');
    return s && !/^(采购|购买|买了?|的)$/.test(s) ? s : null;
  }

  /** 找出一段文字里的人民币金额（万元 / 元）；外币、数量（“2 万罐”）不算 */
  function moneyIn(seg) {
    const out = [];
    const re = new RegExp(`${NUM}\\s*(万元|万|元|w|W)(?!\\s*${FX_WORD}|\\s*${COUNT_WORD})`, 'g');
    let m;
    while ((m = re.exec(seg))) {
      const unit = m[2] === '元' ? 'yuan' : 'wan';
      const included = INCLUDED_BEFORE.test(seg.slice(Math.max(0, m.index - 12), m.index));
      out.push({ value: m[1], unit, index: m.index, end: re.lastIndex, included });
    }
    return out;
  }
  function pctIn(seg) {
    const m = seg.match(new RegExp(`${NUM}\\s*%`)) || seg.match(/百分之(\d+(?:\.\d+)?)/);
    return m ? m[1] : null;
  }

  const KW = {
    sales: /内销|卖到内地|销往内地|卖给内地|卖去内地|运到内地卖|出岛销售|出岛卖|出岛|销售给|卖给|售往|销往|销售价|售价|卖价|卖了|卖出|内地售价|内销价|销售额|销售收入/,
    hainan: /海南自产|岛内自产|海南本地产|海南产的|海南生产的/,
    domPlace: /境内|国内|内地|本地|岛内|当地/,
    domestic: /境内|国内|内地采购|内地买|本地|岛内采购|岛内买|辅料|包材|包装|礼盒|瓶子|采购|买了|购买/,
    imp: /进口|料件|原料|原材料|保税/,
    taxIncl: /(?<!不)含(?:增值)?税|税后价/
  };
  const NEG = '(?:不|没有|没|未|无|并未|并不|尚未|还没有|还没)';
  const FOUR = '(?:四类措施|关税配额|配额|反倾销|反补贴|保障措施|加征关税|贸易救济)';

  /** 一段文字里第 i 个金额之前的名称（用于“A 20 万元和 B 8 万元”） */
  function nameBetween(seg, monies, i) {
    if (i === 0) return null;
    const nm = seg.slice(monies[i - 1].end, monies[i].index)
      .replace(/（[^）]*）|\([^)]*\)/g, '')
      .replace(/^[\s、和及与,，]+|\s+$/g, '')
      .replace(/^(还有|以及|另有|另外)/, '');
    return /^[一-龥A-Za-z]{1,14}$/.test(nm) ? nm : null;
  }
  /** 第 i 个金额前面的文字是否表明它是人工、加工费、价格等非料件金额 */
  function isNonMaterial(seg, monies, i) {
    if (i === 0) return false;
    const between = seg.slice(monies[i - 1].end, monies[i].index).replace(/（[^）]*）|\([^)]*\)/g, '');
    return NON_MATERIAL.test(between);
  }

  /**
   * 本地规则识别：返回与大模型同一结构的结果
   * { importItems:[{name,amount,dutyRate,hsCode}], domesticItems:[{name,amount,isHainanSelfProduced,isTaxIncluded}],
   *   salesPrice, unitMode, productName, processingDesc, flags:{tiny,filed,encouraged,four,aeo}, warnings:[], correction }
   */
  function parseLocal(text) {
    const raw = toHalfWidth(text);
    const res = { importItems: [], domesticItems: [], salesPrice: null, unitMode: null, productName: null, processingDesc: null, flags: {}, warnings: [] };
    const units = [];
    const hsAll = raw.match(/(?<![\d.])\d{8}(?:\d{2})?(?![\d.]|\s*(万|元|%))/g) || [];
    if (new RegExp(`${NUM}\\s*(?:千|百|万|百万|亿)?\\s*${FX_WORD}`).test(raw)) {
      res.warnings.push('检测到外币金额：本工具按人民币计算，请按海关计征汇率换算成人民币后再输入，外币部分未计入。');
    }
    if (/其实|改为|改成|更正|应该是|修改为|纠正|不对/.test(raw)) res.correction = true;

    const segs = raw.split(/[。；;\n]+|，(?=[^，]*?(?:进口|境内|国内|内地|本地|海南|内销|卖|售|出岛|关税|另外|其中|还|编码))/).filter((s) => s && s.trim());
    let lastImport = null;
    let lastDomestic = null;

    segs.forEach((seg0) => {
      const seg = seg0.trim();
      const all = moneyIn(seg);
      const monies = all.filter((m) => !m.included);
      all.forEach((m) => units.push(m.unit));

      if (KW.sales.test(seg) && monies.length) {
        // 取“内销/卖”关键词之后的第一个金额
        const kwIdx = seg.search(KW.sales);
        const after = monies.find((m) => m.index > kwIdx) || monies[monies.length - 1];
        res.salesPrice = { value: after.value, unit: after.unit };
        const before = seg.slice(0, kwIdx);
        const prod = before.match(/(?:做成|加工成|制成|生产成|产成|成品是|产品是)([一-龥A-Za-z0-9]{2,14}?)(?:后|再|，|$)/) || seg.match(/(?:做成|加工成|制成)([一-龥A-Za-z]{2,14})/);
        if (prod) res.productName = prod[1];
        return;
      }
      if (KW.hainan.test(seg) && all.length) {
        const name = (seg.match(/海南自产(?:的)?([一-龥]{2,10})/) || [])[1] || '海南自产货物';
        const m0 = all[0];
        const item = { name: name.replace(/\d.*$/, '') || '海南自产货物', amount: m0.value, unit: m0.unit, isHainanSelfProduced: true, isTaxIncluded: KW.taxIncl.test(seg) };
        // “其中海南自产 X”：从上一笔境内料件中拆出（单位换算后再相减）
        if (/其中/.test(seg) && lastDomestic) (lastDomestic.minus = lastDomestic.minus || []).push(item);
        res.domesticItems.push(item);
        return;
      }
      // 境内采购：提到境内/本地等地点且不是进口，或只出现采购类词语
      const isDom = (KW.domPlace.test(seg) && !/进口|保税/.test(seg)) || (!KW.imp.test(seg) && KW.domestic.test(seg));
      if (isDom && monies.length) {
        const firstName = (seg.match(/(?:采购|买了?|购买)(?:的)?([一-龥A-Za-z]{2,14}?)\s*(?:（|\(|\d|共|合计|花了|$)/) || [])[1]
          || (seg.match(/(?:境内|国内|内地|本地|岛内)(?:采购|买了?|购买)?(?:的)?([一-龥A-Za-z]{2,14}?)\s*(?:（|\(|\d|共|合计|花了)/) || [])[1];
        monies.forEach((m, i) => {
          if (isNonMaterial(seg, monies, i)) return;
          const piece = seg.slice(i === 0 ? 0 : monies[i - 1].end, m.end);
          const item = { name: cleanName(i === 0 ? firstName : nameBetween(seg, monies, i)) || '境内采购料件', amount: m.value, unit: m.unit, isHainanSelfProduced: false, isTaxIncluded: KW.taxIncl.test(monies.length > 1 ? piece : seg) };
          res.domesticItems.push(item);
          lastDomestic = item;
        });
        return;
      }
      if (KW.imp.test(seg) && monies.length) {
        // 一句中多个进口料件，按金额切分，每段内找关税率
        monies.forEach((m, i) => {
          const start = i === 0 ? 0 : monies[i - 1].end;
          const end = i + 1 < monies.length ? monies[i + 1].index : seg.length;
          const piece = seg.slice(start, end);
          const after = seg.slice(m.end, end);
          const duty = (after.match(/关税(?:税率|率)?(?:为|是)?\s*(\d+(?:\.\d+)?)\s*%/) || piece.match(/关税(?:税率|率)?(?:为|是)?\s*(\d+(?:\.\d+)?)\s*%/) || [])[1] || null;
          const own = (seg.slice(start, m.index).match(/(?:进口|保税进口)(?:的)?([一-龥A-Za-z]{1,14}?)(?:原料|料件)?\s*$/) || [])[1];
          if (!own && isNonMaterial(seg, monies, i)) return;
          const nm = cleanName(own || nameBetween(seg, monies, i));
          const item = { name: nm || '进口料件', amount: m.value, unit: m.unit, dutyRate: duty, hsCode: null };
          res.importItems.push(item);
          lastImport = item;
        });
        return;
      }
      // 只说了关税率
      const dutyOnly = seg.match(/关税(?:税率|率)?(?:为|是)?\s*(\d+(?:\.\d+)?)\s*%/);
      if (dutyOnly && lastImport && !lastImport.dutyRate) lastImport.dutyRate = dutyOnly[1];
      if (/没有|无/.test(seg) && /境内|国内|采购/.test(seg)) res.noDomestic = true;
    });

    if (!res.productName) {
      const pm = raw.match(/(?:做成|加工成|制成|生产成|产成)([一-龥A-Za-z]{2,14}?)(?=[，,。；\s]|卖|后|再|内销|销往|$)/);
      if (pm) res.productName = pm[1];
    }
    // 未被分句覆盖的关税率（如“关税12%”单独出现在句首）
    if (res.importItems.length === 1 && !res.importItems[0].dutyRate) {
      const d = raw.match(/关税(?:税率|率)?(?:为|是)?\s*(\d+(?:\.\d+)?)\s*%/);
      if (d) res.importItems[0].dutyRate = d[1];
    }
    if (hsAll.length && res.importItems.length) {
      res.importItems.forEach((it, i) => { if (hsAll[i]) it.hsCode = hsAll[i]; });
    }

    // 单位：出现过“万”就统一为万元，纯“元”时按元；先换算单位，再做“其中”拆分
    const anyWan = units.includes('wan');
    res.unitMode = units.length ? (anyWan ? 'wan' : 'yuan') : null;
    const target = anyWan ? 'wan' : 'yuan';
    const conv = (it) => { it.amount = convertUnit(it.amount, it.unit, target); };
    res.importItems.forEach(conv);
    res.domesticItems.forEach(conv);
    res.domesticItems.forEach((it) => {
      if (it.minus) {
        it.amount = it.minus.reduce((acc, h) => decSub(acc, h.amount), it.amount);
        delete it.minus;
      }
    });
    [...res.importItems, ...res.domesticItems].forEach((it) => { delete it.unit; });
    res.domesticItems = res.domesticItems.filter((it) => Number(it.amount) > 0);
    if (res.salesPrice) res.salesPrice = convertUnit(res.salesPrice.value, res.salesPrice.unit, target);

    // 条件（先识别否定说法，再识别肯定说法）
    const f = res.flags;
    if (/(不属于|不是|并非|不算|非)(微小加工|简单加工)/.test(raw)) {
      f.tiny = false;
    } else if (/(仅|只|就是|只是|主要是)[^，。]{0,6}(贴标|分装|分拆|换包装|改包装|重新包装|组合包装|简单切割|简单研磨|稀释|掺水|混合|去壳)/.test(raw) || /(属于|是)微小加工/.test(raw)) {
      f.tiny = true;
      res.processingDesc = (raw.match(/(仅|只|就是|只是|主要是)[^，。]{0,20}/) || [])[0] || null;
    } else if (/深加工|实质性加工|实质加工|生产线|腌制|烘焙|烘烤|熟化|发酵|萃取|蒸煮|酶解|镶嵌|合成|灌装生产/.test(raw)) {
      f.tiny = false;
    }
    if (f.tiny === false) {
      res.processingDesc = (raw.match(/(深加工|实质性加工|生产线|腌制|烘焙|烘烤|熟化|发酵|萃取|蒸煮|酶解|镶嵌|合成)[^，。]{0,16}/) || [])[0] || res.processingDesc;
    }
    if (/(还没|没有|未|尚未)(备案|办备案)/.test(raw)) f.filed = false;
    else if (/已(经)?备案|备过案|有专用账册|已建账册/.test(raw)) f.filed = true;
    if (/(不属于|不是|并非|非)鼓励类/.test(raw)) f.encouraged = false;
    else if (/纯贸易|贸易公司/.test(raw) && !/(不是|不属于|并非|不做|不搞)[^，。；]{0,4}(纯贸易|贸易公司)/.test(raw)) f.encouraged = false;
    else if (/鼓励类/.test(raw)) f.encouraged = true;
    if (new RegExp(`${NEG}[^，。；]{0,4}${FOUR}`).test(raw)) f.four = false;
    else if (new RegExp(FOUR).test(raw)) f.four = true;
    if (/AEO|高级认证/i.test(raw) && !/(没有|还没|不是|未|非|尚未)[^，。；]{0,4}(AEO|高级认证)/i.test(raw)) f.aeo = true;
    return res;
  }

  /** 校验并规范化识别结果（大模型输出同样经过这里） */
  function normalizeExtraction(x) {
    const out = { importItems: [], domesticItems: [], salesPrice: null, unitMode: null, productName: null, processingDesc: null, flags: {}, warnings: [] };
    if (!x || typeof x !== 'object') return out;
    (Array.isArray(x.importItems) ? x.importItems : []).forEach((it) => {
      const amount = cleanNum(it && it.amount);
      if (!amount) return;
      out.importItems.push({
        name: String((it.name || '进口料件')).slice(0, 40),
        amount,
        dutyRate: cleanNum(it.dutyRate),
        hsCode: /^\d{8}(\d{2})?$/.test(String(it.hsCode || '')) ? String(it.hsCode) : null
      });
    });
    (Array.isArray(x.domesticItems) ? x.domesticItems : []).forEach((it) => {
      const amount = cleanNum(it && it.amount);
      if (!amount) return;
      out.domesticItems.push({
        name: String(it.name || '境内采购料件').slice(0, 40),
        amount,
        isHainanSelfProduced: it.isHainanSelfProduced === true,
        isTaxIncluded: it.isTaxIncluded === true
      });
    });
    out.salesPrice = cleanNum(x.salesPrice);
    out.unitMode = x.unitMode === 'yuan' ? 'yuan' : (x.unitMode === 'wan' ? 'wan' : null);
    out.productName = x.productName ? String(x.productName).slice(0, 30) : null;
    out.processingDesc = x.processingDesc ? String(x.processingDesc).slice(0, 60) : null;
    const fl = x.flags || {};
    ['tiny', 'filed', 'encouraged', 'four', 'aeo'].forEach((k) => {
      if (fl[k] === true || fl[k] === false) out.flags[k] = fl[k];
    });
    if (x.noDomestic) out.noDomestic = true;
    if (x.correction === true) out.correction = true;
    out.warnings = (Array.isArray(x.warnings) ? x.warnings : []).filter((w) => typeof w === 'string').slice(0, 3).map((w) => w.slice(0, 80));
    return out;
  }

  function hasData(ext) {
    return Boolean(ext.importItems.length || ext.domesticItems.length || ext.salesPrice);
  }

  /**
   * 合并识别结果。fresh=true 表示这是一单新货（同时给了进口料件和内销价），替换原有数据。
   */
  function applyExtraction(scenario, ext, fresh) {
    const sc = scenario;
    if (fresh) {
      sc.importItems = [];
      sc.domesticItems = [];
      sc.salesPrice = '';
      sc.productName = '';
      sc.hainanSelfProducedAmount = '0';
      sc.chain = { enabled: false, upstreamImport: '0', upstreamDomestic: '0', upstreamTransfer: '0' };
      sc.compliance = { isEncouraged: null, isFiledAndErp: null, isSubstantialProcessing: null, isFourMeasures: null, isAeo: false };
      sc.industryCode = 'TBD-00';
    }
    // 补充数据（不是新的一单且已有数据）时：金额换算到当前单位，不切换整单单位；
    // 一律追加；说了“其实/改为/更正”才替换：同名项 → 唯一一项 → 整组
    const hasExisting = Boolean((sc.importItems || []).length || (sc.domesticItems || []).length || cleanNum(sc.salesPrice));
    const supplement = !fresh && hasExisting;
    const to = supplement ? sc.unitMode : (ext.unitMode || sc.unitMode);
    const cv = (v) => (supplement && ext.unitMode ? convertUnit(v, ext.unitMode, to) : v);
    if (!supplement && ext.unitMode) sc.unitMode = ext.unitMode;
    const merge = (cur, inc) => {
      if (!supplement) return inc;
      if (!ext.correction) return cur.concat(inc);
      if (inc.length === 1) {
        const i = cur.findIndex((o) => o.name === inc[0].name);
        if (i >= 0) return cur.map((o, k) => (k === i ? inc[0] : o));
        if (cur.length === 1) return inc;
      }
      return inc;
    };
    if (ext.importItems.length) {
      sc.importItems = merge(sc.importItems || [], ext.importItems.map((it) => ({ name: it.name, hsCode: it.hsCode || '', amount: cv(it.amount), dutyRate: it.dutyRate || '', vatRate: '13', consRate: '0' })));
    }
    if (ext.domesticItems.length) {
      sc.domesticItems = merge(sc.domesticItems || [], ext.domesticItems.map((it) => ({ name: it.name, amount: cv(it.amount), isTaxIncluded: it.isTaxIncluded, vatRate: '13', isHainanSelfProduced: it.isHainanSelfProduced })));
    }
    if (ext.salesPrice) {
      sc.salesPrice = cv(ext.salesPrice);
      sc.compliance.isInfoComplete = true;
    }
    if (ext.productName) sc.productName = ext.productName;
    const f = ext.flags || {};
    if (f.tiny === true) sc.compliance.isSubstantialProcessing = false;
    if (f.tiny === false) sc.compliance.isSubstantialProcessing = true;
    if (ext.processingDesc) sc.compliance.processingDesc = ext.processingDesc;
    if (f.filed === true || f.filed === false) sc.compliance.isFiledAndErp = f.filed;
    if (f.encouraged === true || f.encouraged === false) {
      sc.compliance.isEncouraged = f.encouraged;
      sc.industryCode = f.encouraged ? (sc.industryCode === 'TBD-00' || sc.industryCode === 'NON-ENC-00' ? 'HN-AGR-01' : sc.industryCode) : 'NON-ENC-00';
    }
    if (f.four === true || f.four === false) sc.compliance.isFourMeasures = f.four;
    if (f.aeo) sc.compliance.isAeo = true;
    return sc;
  }

  /** 还缺哪项必填数据 */
  function missingSlot(scenario) {
    const imp = (scenario.importItems || []).filter((it) => cleanNum(it.amount));
    if (!imp.length) return 'importAmount';
    if (!cleanNum(scenario.salesPrice)) return 'salesPrice';
    if (imp.some((it) => cleanNum(it.dutyRate) === null && !it.dutyAsked)) return 'dutyRate';
    return null;
  }

  /** 追问顺序：微小加工 → 四类措施 → 鼓励类 → 备案 */
  const CONDITION_ORDER = ['isSubstantialProcessing', 'isFourMeasures', 'isEncouraged', 'isFiledAndErp'];
  function nextConditionToAsk(scenario, result, skipped) {
    const comp = scenario.compliance || {};
    for (const key of CONDITION_ORDER) {
      if ((skipped || []).includes(key)) continue;
      if (comp[key] !== null && comp[key] !== undefined) continue;
      if (key === 'isFourMeasures' && result && result.compliance.checks.find((c) => c.id === 'four_measures' && c.state === 'fail')) continue;
      return key;
    }
    return null;
  }

  /** 意图：data | question | gap | benefit | checklist | report | reset | explain | share | other */
  function detectIntent(text) {
    const t = toHalfWidth(text).trim();
    if (!t) return 'other';
    if (/^(重新开始|重来|换一单|新的一单|清空)/.test(t)) return 'reset';
    const hasMoney = /\d+(?:\.\d+)?\s*(万元|万|元)/.test(t);
    if (hasMoney) return 'data';
    if (/怎么(才能)?达标|差多少|如何达标|怎样达标|还差/.test(t)) return 'gap';
    if (/收益|多赚|省多少|能省|赚多少|划算|值不值/.test(t)) return 'benefit';
    if (/下一步|怎么办理|办理流程|怎么申报|流程/.test(t)) return 'checklist';
    if (/底稿|打印|报告/.test(t)) return 'report';
    if (/大白话|解释一下结论|讲给老板/.test(t)) return 'explain';
    if (/分享|二维码|发给/.test(t)) return 'share';
    if (/[?？]|怎么|如何|什么|为什么|吗|是否|能不能|可不可以|哪些|多少/.test(t)) return 'question';
    if (/^\d+(\.\d+)?$/.test(t)) return 'number';
    return 'question';
  }

  /** 场景 → 分享串（base64url） */
  function encodeScenario(sc) {
    const slim = {
      p: sc.productName || '', c: sc.companyName || '', u: sc.unitMode, i: sc.industryCode,
      m: (sc.importItems || []).map((it) => [it.name, it.hsCode || '', it.amount, it.dutyRate || '', it.vatRate || '13', it.fromUpstream ? 1 : 0]),
      d: (sc.domesticItems || []).map((it) => [it.name, it.amount, it.isTaxIncluded ? 1 : 0, it.vatRate || '13', it.isHainanSelfProduced ? 1 : 0]),
      s: sc.salesPrice || '', v: sc.finishedVatRate || '13', q: sc.finishedConsRate || '0', x: sc.fxRate || '1',
      k: [sc.compliance.isEncouraged, sc.compliance.isFiledAndErp, sc.compliance.isSubstantialProcessing, sc.compliance.isFourMeasures, sc.compliance.isAeo ? 1 : 0],
      h: sc.chain && sc.chain.enabled ? [sc.chain.upstreamImport, sc.chain.upstreamDomestic, sc.chain.upstreamTransfer] : null,
      r: sc.routeOptions ? [sc.routeOptions.otherCost, sc.routeOptions.citHainanOn ? 1 : 0, sc.routeOptions.citRateHainan || '15', sc.routeOptions.citRateMainland || '25'] : null
    };
    const json = JSON.stringify(slim);
    const b64 = typeof btoa === 'function'
      ? btoa(unescape(encodeURIComponent(json)))
      : Buffer.from(json, 'utf-8').toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeScenario(str, blank) {
    const b64 = String(str).replace(/-/g, '+').replace(/_/g, '/');
    const json = typeof atob === 'function'
      ? decodeURIComponent(escape(atob(b64)))
      : Buffer.from(b64, 'base64').toString('utf-8');
    const s = JSON.parse(json);
    const sc = blank;
    sc.productName = s.p || ''; sc.companyName = s.c || ''; sc.unitMode = s.u === 'yuan' ? 'yuan' : 'wan'; sc.industryCode = s.i || 'TBD-00';
    sc.importItems = (s.m || []).map((a) => ({ name: a[0], hsCode: a[1], amount: a[2], dutyRate: a[3], vatRate: a[4], consRate: '0', fromUpstream: a[5] === 1 }));
    sc.domesticItems = (s.d || []).map((a) => ({ name: a[0], amount: a[1], isTaxIncluded: a[2] === 1, vatRate: a[3], isHainanSelfProduced: a[4] === 1 }));
    sc.salesPrice = s.s || ''; sc.finishedVatRate = s.v || '13'; sc.finishedConsRate = s.q || '0'; sc.fxRate = s.x || '1';
    const k = s.k || [];
    sc.compliance = { isEncouraged: k[0], isFiledAndErp: k[1], isSubstantialProcessing: k[2], isFourMeasures: k[3], isAeo: k[4] === 1, isInfoComplete: Boolean(sc.salesPrice) };
    if (s.h) sc.chain = { enabled: true, upstreamImport: s.h[0], upstreamDomestic: s.h[1], upstreamTransfer: s.h[2] };
    if (s.r) sc.routeOptions = Object.assign(sc.routeOptions || {}, { otherCost: s.r[0], citHainanOn: s.r[1] === 1, citRateHainan: s.r[2] || '15', citRateMainland: s.r[3] || '25' });
    return sc;
  }

  /**
   * 条件追问的文字回答：按每道题的问法解析，返回 'pass' | 'fail' | 'pend' | null（看不懂或是在提问）
   * 例：四类措施问“是否涉及”，答“是”= 不满足；鼓励类问“是否属于”，答“是”= 满足
   */
  function parseConditionAnswer(key, text) {
    const t = toHalfWidth(text).trim();
    if (!t || /[?？]|怎么|如何|什么|为什么|哪些/.test(t)) return null;
    if (/不确定|不清楚|不知道|不太清楚|说不准|待确认|不好说|不了解/.test(t)) return 'pend';
    const neg = /^(不|没|否|未|无|还没|尚未|并不|并没)/;
    const pos = /^(是|对|有|已|满足|属于|嗯|好的?|yes|y$)/i;
    if (key === 'isFourMeasures') {
      if (/(不|没有?|未|无|并不)涉及|不涉|^(没有?|无|否|不是|都不)/.test(t)) return 'pass';
      if (/涉及|^(是|有|对)|配额|反倾销|反补贴|加征|贸易救济/.test(t)) return 'fail';
      return null;
    }
    if (key === 'isSubstantialProcessing') {
      if (/(不|并非)(是|属于)?(微小|简单)/.test(t)) return 'pass';
      if (/(分装|贴标|换包装|改包装|分拆|组合包装|简单|微小|去壳|掺混)/.test(t)) return 'fail';
      if (/实质|深加工|改变|加工成|生产|制造|^(是|对)/.test(t)) return 'pass';
      return null;
    }
    if (neg.test(t)) return 'fail';
    if (pos.test(t)) return 'pass';
    if (key === 'isFiledAndErp' && /备案|账册/.test(t)) return /没|未|还/.test(t) ? 'fail' : 'pass';
    return null;
  }

  /** 关税率回答：“35.6万那项12%，4万那项6%” → ['12','6']；“12” → ['12'] */
  function parseRatesAnswer(text) {
    const t = toHalfWidth(text);
    const pcts = [...t.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => m[1]);
    if (pcts.length) return pcts;
    const bare = t.trim().match(/^(?:税率|关税)?\s*(\d+(?:\.\d+)?)\s*(?:个点)?$/);
    return bare ? [bare[1]] : [];
  }

  const api = { parseLocal, normalizeExtraction, hasData, applyExtraction, missingSlot, nextConditionToAsk, detectIntent, encodeScenario, decodeScenario, cleanNum, convertUnit, parseConditionAnswer, parseRatesAnswer, CONDITION_ORDER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.QGAgent = api;
})(typeof window !== 'undefined' ? window : globalThis);
