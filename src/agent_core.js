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

  function toHalfWidth(s) {
    return String(s || '')
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/．/g, '.').replace(/％/g, '%').replace(/，/g, '，');
  }

  function cleanNum(v) {
    if (v === null || v === undefined || v === '') return null;
    const s = String(v).replace(/[,，\s]/g, '');
    return /^\d+(\.\d+)?$/.test(s) ? s : null;
  }

  /** 找出一段文字里的金额（万元 / 元） */
  function moneyIn(seg) {
    const out = [];
    const re = new RegExp(`${NUM}\\s*(万元|万|元|w|W)`, 'g');
    let m;
    while ((m = re.exec(seg))) {
      const unit = m[2] === '元' ? 'yuan' : 'wan';
      out.push({ value: m[1], unit, index: m.index, end: re.lastIndex });
    }
    return out;
  }
  function pctIn(seg) {
    const m = seg.match(new RegExp(`${NUM}\\s*%`)) || seg.match(/百分之(\d+(?:\.\d+)?)/);
    return m ? m[1] : null;
  }

  const KW = {
    sales: /内销|卖到内地|销往内地|卖给内地|卖去内地|运到内地卖|出岛销售|销售价|售价|卖价|卖了|卖出|内地售价|内销价/,
    hainan: /海南自产|岛内自产|海南本地产|海南产的|海南生产的/,
    domestic: /境内|国内|内地采购|内地买|本地采购|岛内采购|辅料|包材|包装材料|礼盒|瓶子|采购/,
    imp: /进口|料件|原料|原材料|保税/,
    taxIncl: /含税/
  };

  /**
   * 本地规则识别：返回与大模型同一结构的结果
   * { importItems:[{name,amount,dutyRate,hsCode}], domesticItems:[{name,amount,isHainanSelfProduced,isTaxIncluded}],
   *   salesPrice, unitMode, productName, processingDesc, flags:{tiny,filed,encouraged,four,aeo} }
   */
  function parseLocal(text) {
    const raw = toHalfWidth(text);
    const res = { importItems: [], domesticItems: [], salesPrice: null, unitMode: null, productName: null, processingDesc: null, flags: {} };
    const units = [];
    const hsAll = raw.match(/(?<![\d.])\d{8}(?:\d{2})?(?![\d.]|\s*(万|元|%))/g) || [];

    const segs = raw.split(/[。；;\n]+|，(?=[^，]*?(?:进口|境内|国内|内地|海南|内销|卖|售|关税|另外|其中|还|编码))/).filter((s) => s && s.trim());
    let lastImport = null;
    let lastDomestic = null;

    segs.forEach((seg0) => {
      const seg = seg0.trim();
      const monies = moneyIn(seg);
      monies.forEach((m) => units.push(m.unit));

      if (KW.sales.test(seg) && monies.length) {
        // 取“内销/卖”关键词之后的第一个金额
        const kwIdx = seg.search(KW.sales);
        const after = monies.find((m) => m.index > kwIdx) || monies[monies.length - 1];
        res.salesPrice = { value: after.value, unit: after.unit };
        const before = seg.slice(0, kwIdx);
        const prod = before.match(/(?:做成|加工成|制成|生产成|产成|成品是|产品是)([\u4e00-\u9fa5A-Za-z0-9]{2,14}?)(?:后|再|，|$)/) || seg.match(/(?:做成|加工成|制成)([\u4e00-\u9fa5A-Za-z]{2,14})/);
        if (prod) res.productName = prod[1];
        return;
      }
      if (KW.hainan.test(seg) && monies.length) {
        const name = (seg.match(/海南自产(?:的)?([\u4e00-\u9fa5]{2,10})/) || [])[1] || '海南自产货物';
        const item = { name: name.replace(/\d.*$/, '') || '海南自产货物', amount: monies[0].value, unit: monies[0].unit, isHainanSelfProduced: true, isTaxIncluded: KW.taxIncl.test(seg) };
        // “其中海南自产 X 万”：从上一笔境内料件中拆出
        if (/其中/.test(seg) && lastDomestic) lastDomestic.minus = (lastDomestic.minus || 0) + Number(item.amount);
        res.domesticItems.push(item);
        return;
      }
      const isImp = KW.imp.test(seg) && !/(境内|国内|内地)采购/.test(seg);
      if (isImp && monies.length) {
        // 一句中多个进口料件，按金额切分，每段内找关税率
        monies.forEach((m, i) => {
          const start = i === 0 ? 0 : monies[i - 1].end;
          const end = i + 1 < monies.length ? monies[i + 1].index : seg.length;
          const piece = seg.slice(start, end);
          const after = seg.slice(m.end, end);
          const duty = (after.match(/关税(?:税率|率)?(?:为|是)?\s*(\d+(?:\.\d+)?)\s*%/) || piece.match(/关税(?:税率|率)?(?:为|是)?\s*(\d+(?:\.\d+)?)\s*%/) || [])[1] || null;
          let nm = (seg.slice(start, m.index).match(/(?:进口|保税进口)(?:的)?([\u4e00-\u9fa5A-Za-z]{1,14}?)(?:原料|料件)?\s*$/) || [])[1];
          if (!nm && i > 0) {
            nm = seg.slice(start, m.index).replace(/（[^）]*）|\([^)]*\)/g, '').replace(/^[\s、和及与,，]+|\s+$/g, '').replace(/^(还有|以及|另有)/, '');
            if (!/^[\u4e00-\u9fa5A-Za-z]{1,14}$/.test(nm)) nm = null;
          }
          const item = { name: nm ? nm : '进口料件', amount: m.value, unit: m.unit, dutyRate: duty, hsCode: null };
          res.importItems.push(item);
          lastImport = item;
        });
        return;
      }
      if (KW.domestic.test(seg) && monies.length) {
        const nm = (seg.match(/(?:采购|买了?|购买)(?:的)?([\u4e00-\u9fa5A-Za-z]{2,14}?)\s*(?:\d|共|合计|花了|$)/) || [])[1]
          || (seg.match(/(?:境内|国内|内地|本地|岛内)(?:采购|买了?|购买)?(?:的)?([\u4e00-\u9fa5A-Za-z]{2,14}?)\s*(?:\d|共|合计|花了)/) || [])[1];
        const item = { name: nm || '境内采购料件', amount: monies[0].value, unit: monies[0].unit, isHainanSelfProduced: false, isTaxIncluded: KW.taxIncl.test(seg) };
        res.domesticItems.push(item);
        lastDomestic = item;
        return;
      }
      // 只说了关税率
      const dutyOnly = seg.match(/关税(?:税率|率)?(?:为|是)?\s*(\d+(?:\.\d+)?)\s*%/);
      if (dutyOnly && lastImport && !lastImport.dutyRate) lastImport.dutyRate = dutyOnly[1];
      if (/没有|无/.test(seg) && /境内|国内|采购/.test(seg)) res.noDomestic = true;
    });

    if (!res.productName) {
      const pm = raw.match(/(?:做成|加工成|制成|生产成|产成)([\u4e00-\u9fa5A-Za-z]{2,14}?)(?=[，,。；\s]|卖|后|再|内销|销往|$)/);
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
    // “其中”拆分
    res.domesticItems.forEach((it) => {
      if (it.minus) {
        it.amount = String(Math.max(0, Number(it.amount) - it.minus));
        delete it.minus;
      }
    });
    res.domesticItems = res.domesticItems.filter((it) => Number(it.amount) > 0);

    // 单位：出现过“万”就统一为万元，纯“元”时按元
    const anyWan = units.includes('wan');
    res.unitMode = units.length ? (anyWan ? 'wan' : 'yuan') : null;
    const conv = (v, u) => (anyWan && u === 'yuan' ? String(Number(v) / 10000) : v);
    res.importItems.forEach((it) => { it.amount = conv(it.amount, it.unit); delete it.unit; });
    res.domesticItems.forEach((it) => { it.amount = conv(it.amount, it.unit); delete it.unit; });
    if (res.salesPrice) res.salesPrice = conv(res.salesPrice.value, res.salesPrice.unit);

    // 条件
    const f = res.flags;
    if (/(仅|只|就是|只是|主要是)[^，。]{0,6}(贴标|分装|分拆|换包装|改包装|重新包装|组合包装|简单切割|简单研磨|稀释|掺水|混合|去壳)/.test(raw)) {
      f.tiny = true;
      res.processingDesc = (raw.match(/(仅|只|就是|只是|主要是)[^，。]{0,20}/) || [])[0] || null;
    } else if (/深加工|实质性加工|实质加工|生产线|腌制|烘焙|烘烤|熟化|发酵|萃取|蒸煮|酶解|镶嵌|合成|灌装生产/.test(raw)) {
      f.tiny = false;
      res.processingDesc = (raw.match(/(深加工|实质性加工|生产线|腌制|烘焙|烘烤|熟化|发酵|萃取|蒸煮|酶解|镶嵌|合成)[^，。]{0,16}/) || [])[0] || null;
    }
    if (/(还没|没有|未|尚未)(备案|办备案)/.test(raw)) f.filed = false;
    else if (/已(经)?备案|备过案|有专用账册|已建账册/.test(raw)) f.filed = true;
    if (/不(属于|是)鼓励类|纯贸易|贸易公司/.test(raw)) f.encouraged = false;
    else if (/鼓励类/.test(raw)) f.encouraged = true;
    if (/不涉及(四类措施|配额|反倾销)/.test(raw)) f.four = false;
    else if (/配额|反倾销|反补贴|保障措施|加征关税|贸易救济/.test(raw)) f.four = true;
    if (/AEO|高级认证/i.test(raw)) f.aeo = true;
    return res;
  }

  /** 校验并规范化识别结果（大模型输出同样经过这里） */
  function normalizeExtraction(x) {
    const out = { importItems: [], domesticItems: [], salesPrice: null, unitMode: null, productName: null, processingDesc: null, flags: {} };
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
    if (ext.unitMode) sc.unitMode = ext.unitMode;
    if (ext.importItems.length) {
      sc.importItems = ext.importItems.map((it) => ({ name: it.name, hsCode: it.hsCode || '', amount: it.amount, dutyRate: it.dutyRate || '', vatRate: '13', consRate: '0' }));
    }
    if (ext.domesticItems.length) {
      sc.domesticItems = ext.domesticItems.map((it) => ({ name: it.name, amount: it.amount, isTaxIncluded: it.isTaxIncluded, vatRate: '13', isHainanSelfProduced: it.isHainanSelfProduced }));
    }
    if (ext.salesPrice) {
      sc.salesPrice = ext.salesPrice;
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
      s: sc.salesPrice || '', v: sc.finishedVatRate || '13',
      k: [sc.compliance.isEncouraged, sc.compliance.isFiledAndErp, sc.compliance.isSubstantialProcessing, sc.compliance.isFourMeasures, sc.compliance.isAeo ? 1 : 0],
      h: sc.chain && sc.chain.enabled ? [sc.chain.upstreamImport, sc.chain.upstreamDomestic, sc.chain.upstreamTransfer] : null,
      r: sc.routeOptions ? [sc.routeOptions.otherCost, sc.routeOptions.citHainanOn ? 1 : 0] : null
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
    sc.salesPrice = s.s || ''; sc.finishedVatRate = s.v || '13';
    const k = s.k || [];
    sc.compliance = { isEncouraged: k[0], isFiledAndErp: k[1], isSubstantialProcessing: k[2], isFourMeasures: k[3], isAeo: k[4] === 1, isInfoComplete: Boolean(sc.salesPrice) };
    if (s.h) sc.chain = { enabled: true, upstreamImport: s.h[0], upstreamDomestic: s.h[1], upstreamTransfer: s.h[2] };
    if (s.r) sc.routeOptions = Object.assign(sc.routeOptions || {}, { otherCost: s.r[0], citHainanOn: s.r[1] === 1 });
    return sc;
  }

  const api = { parseLocal, normalizeExtraction, hasData, applyExtraction, missingSlot, nextConditionToAsk, detectIntent, encodeScenario, decodeScenario, cleanNum, CONDITION_ORDER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.QGAgent = api;
})(typeof window !== 'undefined' ? window : globalThis);
