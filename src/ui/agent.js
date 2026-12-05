/**
 * 智能测算（对话式）：描述 → 识别 → 追问 → 结论 → 达标试算 / 收益 / 办理 / 分享
 * 数字全部来自 engine.js；大模型只负责识别与解释。
 */
(function () {
  'use strict';
  const QG = window.QG;
  const { KB, Engine, AI, esc, clone, $, state, money, signed, pct, STATUS_META, showToast } = QG;
  const A = window.QGAgent;
  const { formatScaled, toScaled, divScaled, SCALE } = Engine;

  const ag = {
    awaiting: null,       // { slot, msgId }
    skipped: [],          // 选择“不确定”的条件
    caseActive: false,    // 当前对话是否已有测算单
    ratioShown: false,
    verdictShown: false,
    undo: null,
    busy: false,
    seq: 0
  };
  state.agent = ag;

  const EXAMPLES = [
    { label: '牛肉干差 0.01 万元', text: '进口阿根廷冻牛肉 35.6 万元，关税 12%，商品编码 02023000，加工成牛肉干卖到内地 46.27 万元，没有境内采购料件。' },
    { label: '胶原蛋白肽差 3 个点', text: '进口鳕鱼皮原料 80 万元，关税 10%，境内采购辅料 20 万元，加工成胶原蛋白肽，内销价 126.8 万元。' },
    { label: '咖啡液含海南自产', text: '进口焙炒咖啡豆 62 万元（关税 15%）、氮气阀 6 万元（关税 7%），境内采购礼盒和玻璃瓶 14 万元，另外采购海南自产椰子糖浆 8 万元，做成冷萃咖啡液卖到内地 116 万元。' },
    { label: '护肤霜只分装贴标', text: '进口护肤霜 50 万元，关税 1%，境内包材 6 万元，在海南只做分装和贴标，内销 79.52 万元。' }
  ];
  const QUESTIONS = [
    '达到 30% 就一定能免关税吗？',
    '海南自产货物怎么扣除？',
    '免了关税，增值税还要交吗？'
  ];

  const COND_Q = {
    isSubstantialProcessing: {
      q: '在海南对料件做了什么加工？', cite: 'P-158-11',
      help: '仅分装、贴标、换包装、分拆、简单切割等属于微小加工，达到 30% 也不免关税。',
      opts: [['pass', '实质性加工，改变了产品'], ['fail', '只是分装、贴标、换包装等'], ['pend', '不确定']]
    },
    isFourMeasures: {
      q: '料件或成品是否涉及关税配额、反倾销等贸易救济，或加征关税？', cite: 'P-158-11',
      help: '涉及这四类措施的，不适用加工增值免关税。',
      opts: [['pass', '不涉及'], ['fail', '涉及'], ['pend', '不确定']]
    },
    isEncouraged: {
      q: '企业是否在海南登记注册，从事鼓励类产业目录内的生产加工？', cite: 'P-158-3',
      help: '这是享受政策的主体条件。',
      opts: [['pass', '是'], ['fail', '不是'], ['pend', '不确定']]
    },
    isFiledAndErp: {
      q: '是否已在海南省公共信息服务平台备案，并建立加工增值专用账册？', cite: 'P-158-7',
      help: '首次享受政策须经市县初核、省商务厅审核、海口海关评估。',
      opts: [['pass', '已备案'], ['fail', '还没有'], ['pend', '不确定']]
    }
  };

  /* ---------------- 消息 ---------------- */
  const SRC = {
    engine: '计算引擎',
    rule: '本地规则识别',
    llm: () => `${AI.modelLabel()} 识别`,
    llmx: () => `${AI.modelLabel()} 解释 · 数字来自计算引擎`,
    law: '条文检索',
    llmq: () => `${AI.modelLabel()} 解答 · 依据本地条文`
  };
  function srcLabel(k) { const v = SRC[k]; return typeof v === 'function' ? v() : (v || ''); }

  function post(role, html, opts) {
    const o = opts || {};
    const id = `m${++ag.seq}`;
    const wrap = document.createElement('div');
    wrap.className = `msg ${role}`;
    wrap.id = id;
    wrap.innerHTML = role === 'user'
      ? `<div class="bubble">${html}</div>`
      : `<div class="bubble ${o.card ? 'card' : ''}">${html}${o.src ? `<div class="msg-src">${esc(srcLabel(o.src))}</div>` : ''}</div>`;
    $('chatLog').appendChild(wrap);
    scrollToEnd();
    return id;
  }
  function scrollToEnd() {
    const log = $('chatLog');
    requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
  }
  function typing(on, text) {
    let t = $('typingMsg');
    if (on && !t) {
      t = document.createElement('div');
      t.className = 'msg bot';
      t.id = 'typingMsg';
      t.innerHTML = `<div class="bubble typing"><span class="dots"><i></i><i></i><i></i></span>${esc(text || '正在处理')}</div>`;
      $('chatLog').appendChild(t);
      scrollToEnd();
    } else if (!on && t) t.remove();
  }
  function disableChoices(msgId, chosen) {
    const el = $(msgId);
    if (!el) return;
    el.querySelectorAll('.qr').forEach((b) => {
      b.disabled = true;
      if (chosen && b.dataset.val === chosen) b.classList.add('chosen');
    });
  }
  function suggestions(items) {
    $('chatSuggest').innerHTML = (items || []).map((it) => `<button class="chip-s" type="button" data-act="${esc(it.act)}" ${it.arg ? `data-arg="${esc(it.arg)}"` : ''}>${esc(it.label)}</button>`).join('');
  }

  /* ---------------- 计算摘要（供大模型使用） ---------------- */
  function calcSummary(res) {
    if (!res || res.isDataIncomplete) return '资料不足，尚未得出结论。';
    const u = res.unitLabel; const sc = state.scenario; const rc = res.routeComparison;
    const lines = [
      `制成品：${sc.productName || '未填'}；内销价格 ${money(res.totals.salesPrice, 2, u)}；料件合计（分母）${money(res.ratio.judgeDenom, 2, u)}`,
      `加工增值率（精确值）${res.ratio.effectiveRawPctStr}，${res.ratio.effectiveQualified ? '达到' : '未达到'} 30%`,
      `综合结论：${res.verdict.title}`,
      `其他条件：${res.compliance.checks.map((c) => `${c.title}=${c.state === 'pass' ? '满足' : c.state === 'fail' ? '不满足' : '待确认'}`).join('；')}`
    ];
    if (!res.ratio.effectiveQualified) lines.push(`达标差距：内销价至少提高 ${money(res.gaps.priceGap, 4, u)}，或料件合计至少降低 ${money(res.gaps.matReductionNeeded, 4, u)}${res.gaps.canSolveByHainanOnly ? `，或将 ${money(res.gaps.hainanReplaceNeeded, 4, u)} 境内料件改为经认定的海南自产货物` : ''}`);
    lines.push(`可免征进口关税（以条件满足为前提）${money(res.taxes.planB_PayOnMaterial.duty, 2, u)}；与料件直接进内地加工相比税后多得 ${signed(rc.totalAfterTaxGain, 2, u)}${rc.citHainanOn ? '（含15%所得税优惠）' : ''}`);
    return lines.join('\n');
  }

  /* ---------------- 卡片 ---------------- */
  function extractCard(ext, src, supplement) {
    const u = ext.unitMode === 'yuan' ? '元' : '万元';
    const rows = [];
    ext.importItems.forEach((it) => rows.push(['进口料件', `${esc(it.name)}`, `${esc(it.amount)} ${u}${it.dutyRate ? `，关税 ${esc(it.dutyRate)}%` : ''}${it.hsCode ? `，编码 ${esc(it.hsCode)}` : ''}`]));
    ext.domesticItems.forEach((it) => rows.push([it.isHainanSelfProduced ? '海南自产货物' : '境内采购料件', esc(it.name), `${esc(it.amount)} ${u}${it.isTaxIncluded ? '（含税，将换算）' : ''}`]));
    if (ext.salesPrice) rows.push(['内销价格', esc(ext.productName || '制成品'), `${esc(ext.salesPrice)} ${u}`]);
    const fl = [];
    if (ext.flags.tiny === true) fl.push('属于微小加工');
    if (ext.flags.tiny === false) fl.push('实质性加工');
    if (ext.flags.filed === true) fl.push('已备案');
    if (ext.flags.filed === false) fl.push('尚未备案');
    if (ext.flags.four === true) fl.push('涉及四类措施');
    if (ext.flags.four === false) fl.push('不涉及四类措施');
    if (ext.flags.encouraged === true) fl.push('鼓励类产业');
    if (ext.flags.encouraged === false) fl.push('不属于鼓励类产业');
    return `
      <div class="card-title">我读到的数据</div>
      <table class="mini-tbl">${rows.map((r) => `<tr><td class="k">${r[0]}</td><td>${r[1]}</td><td class="r">${r[2]}</td></tr>`).join('')}</table>
      ${fl.length ? `<div class="card-note">另外识别到：${esc(fl.join('、'))}</div>` : ''}
      ${(ext.warnings || []).map((w) => `<div class="card-note warn">${esc(w)}</div>`).join('')}
      ${supplement ? '<div class="card-note">已追加到当前测算单；要改某一项可说“××其实是…万元”，或在逐项测算中修改。如果这是新的一单，请说“重新开始”或同时给出进口料件和内销价。</div>' : ''}
      <div class="card-actions"><button class="qr-link" data-act="goto" data-arg="workbench" type="button">有误？在逐项测算中修改</button></div>`;
  }

  function ratioCard(res) {
    const u = res.unitLabel;
    const ok = res.ratio.effectiveQualified;
    const denom = res.ratio.judgeDenom;
    const ruler = QG.views.workbench.rulerSvg(res);
    return `
      <div class="ratio-head">
        <div><div class="card-title">结论一：比例</div><div class="ratio-big ${ok ? 'ok' : 'bad'}">${esc(res.ratio.effectiveDisplayPctStr)}</div></div>
        <span class="tag ${ok ? 'tag-pass' : 'tag-fail'}">${ok ? '达到 30%' : '未达 30%'}</span>
      </div>
      <div class="ruler-mini">${ruler}</div>
      <div class="formula">（${formatScaled(res.totals.salesPrice, 2)} − ${formatScaled(denom, 2)}）÷ ${formatScaled(denom, 2)} = ${esc(res.ratio.effectiveRawPctStr)}</div>
      <div class="card-note">${ok ? '' : `精确值低于 30%，不能四舍五入后算作达标。`}${res.totals.hainanSelfDeduct > 0n ? `已扣除海南自产货物 ${money(res.totals.hainanSelfDeduct, 2, u)}。` : ''} <button class="cite" data-cite="P-158-4" type="button">158号公告 第四条</button></div>`;
  }

  function verdictCard(res) {
    const meta = STATUS_META[res.verdict.status];
    const mark = { pass: '✓', fail: '×', pending: '?' };
    return `
      <div class="verdict-mini s-${res.verdict.status}">
        <div class="stamp stamp-sm ${meta.cls}"><span class="stamp-main">${esc(meta.stamp[0])}</span><span class="stamp-sub">${esc(meta.stamp[1])}</span></div>
        <div><div class="card-title">综合结论</div><div class="vm-title">${esc(res.verdict.title)}</div><div class="vm-sum">${esc(res.verdict.summary)}</div></div>
      </div>
      <div class="checks compact">
        ${res.compliance.checks.filter((c) => c.id !== 'data_completeness').map((c) => `<div class="check ${c.state}"><span class="check-mark ${c.state}">${mark[c.state]}</span><div><div class="check-title">${esc(c.title)} <button class="cite" data-cite="${esc(c.policyId)}" type="button">依据</button></div></div></div>`).join('')}
      </div>`;
  }

  function followups(res) {
    const s = res.verdict.status;
    const items = [];
    if (!res.ratio.effectiveQualified) items.push({ act: 'gap', label: '怎样才能达到 30%？' });
    items.push({ act: 'benefit', label: '能比内地加工多赚多少？' });
    items.push({ act: 'checklist', label: '下一步怎么办理？' });
    items.push({ act: 'explain', label: '用大白话讲给老板听' });
    items.push({ act: 'share', label: '生成二维码，手机上看' });
    if (s !== 'INCOMPLETE') items.push({ act: 'report', label: '生成测算底稿' });
    return items;
  }

  function gapCard(res) {
    const u = res.unitLabel; const g = res.gaps;
    if (res.ratio.effectiveQualified) {
      return `<div class="card-title">已经达到 30%</div><div class="card-note">内销价最低可到 ${money(g.minSalesNeeded, 2, u)}；料件合计最高可到 ${money(g.maxMatAllowed, 2, u)}，超过就会跌破 30%。</div>`;
    }
    const denom = res.ratio.judgeDenom;
    const upPct = formatScaled(divScaled(g.priceGap * 100n, res.totals.salesPrice), 2);
    const dnPct = formatScaled(divScaled(g.matReductionNeeded * 100n, denom), 2);
    const opt = (title, val, note, act, enabled) => `
      <div class="opt">
        <div class="opt-t">${title}</div>
        <div class="opt-v">${val}</div>
        <div class="opt-n">${note}</div>
        ${enabled ? `<button class="qr qr-primary" data-act="apply" data-arg="${act}" type="button">按此试算</button>` : ''}
      </div>`;
    return `
      <div class="card-title">离 30% 还差多少：三种调整方式（任选其一）</div>
      <div class="opts">
        ${opt('只提价', `+${money(g.priceGap, 4, u)}`, `内销价提到 ${money(g.minSalesNeeded, 4, u)}（+${upPct}%）`, 'price', true)}
        ${opt('只降料件', `−${money(g.matReductionNeeded, 4, u)}`, `料件合计降到 ${money(g.maxMatAllowed, 4, u)}（−${dnPct}%）`, 'mat', !res.chainResult)}
        ${opt('改用海南自产', g.canSolveByHainanOnly ? money(g.hainanReplaceNeeded, 4, u) : '不够', g.canSolveByHainanOnly ? '把等额境内料件换成经认定的海南自产货物' : `现有境内料件 ${money(res.totals.effectiveDomestic, 2, u)}，全部替换也不够`, 'hainan', g.canSolveByHainanOnly)}
      </div>
      <div class="card-note">这是数学上的最小调整量。价格必须是真实成交价，海关可依计税价格办法审核，不得为达标人为调价。<button class="cite" data-cite="P-HN-34" type="button">琼府办34号</button></div>`;
  }

  function benefitCard(res) {
    const rc = res.routeComparison; const u = res.unitLabel;
    if (!rc.available) return '<div class="card-note">资料不足，暂时算不了收益。</div>';
    const H = rc.hainan; const M = rc.mainland;
    let head;
    if (!rc.exemptIfConfirmed) {
      head = `<div class="card-note">当前不满足免关税条件，海南加工后进入内地同样按进口料件缴关税，两条路线关税相同。若达标并满足条件，本批可免征进口关税 <strong>${money(res.taxes.planB_PayOnMaterial.duty, 2, u)}</strong>。</div>`;
    } else {
      head = `<div class="gain"><div class="gain-v">${signed(rc.totalAfterTaxGain, 2, u)}</div><div class="gain-k">同一批货在海南加工后卖到内地，比料件直接进内地加工，税后多得${res.verdict.status === 'PENDING' ? '（以待确认条件满足为前提）' : ''}</div></div>`;
    }
    return `
      <div class="card-title">收益对比</div>
      ${head}
      <table class="mini-tbl">
        <tr><th></th><th class="r">海南加工</th><th class="r">内地加工</th></tr>
        <tr><td class="k">进口关税</td><td class="r">${money(H.duty, 2)}</td><td class="r">${money(M.duty, 2)}</td></tr>
        <tr><td class="k">税前利润</td><td class="r">${money(H.pretax, 2)}</td><td class="r">${money(M.pretax, 2)}</td></tr>
        <tr><td class="k">所得税（${pct(rc.citHainanRate, 0)} / ${pct(rc.citMainlandRate, 0)}）</td><td class="r">${money(H.cit, 2)}</td><td class="r">${money(M.cit, 2)}</td></tr>
        <tr class="tot"><td class="k">税后利润</td><td class="r">${money(H.afterTax, 2)}</td><td class="r">${money(M.afterTax, 2)}</td></tr>
      </table>
      <div class="card-note">单位：${u}。加工费用按 ${money(rc.otherCost, 2, u)} 计；进口环节增值税可抵扣，不计入收益。</div>
      <div class="card-actions">
        <button class="qr" data-act="cit" type="button">${rc.citHainanOn ? '不计入海南 15% 所得税' : '计入海南 15% 所得税优惠'}</button>
        <button class="qr" data-act="othercost" type="button">填写加工费用</button>
        <button class="qr-link" data-act="goto" data-arg="benefit" type="button">查看完整对比</button>
      </div>`;
  }

  function checklistCard(res) {
    return `
      <div class="card-title">下一步怎么办</div>
      <div class="steps compact">${res.actionChecklist.slice(0, 5).map((st) => `
        <div class="step ${esc(st.status)}"><div class="step-no">${esc(st.step)}</div><div><div class="step-phase">${esc(st.phase)} <button class="cite" data-cite="${esc(st.policyId)}" type="button">依据</button></div><div class="step-action">${esc(st.action)}</div></div></div>`).join('')}
      </div>
      <div class="card-actions"><button class="qr-link" data-act="goto" data-arg="compliance" type="button">查看完整办理清单</button></div>`;
  }

  function shareUrl() {
    const base = location.href.split('#')[0];
    return `${base}#c=${A.encodeScenario(state.scenario)}`;
  }
  function qrSvg(text) {
    if (typeof window.qrcode !== 'function') return '';
    const q = window.qrcode(0, 'M');
    q.addData(text);
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }
  function shareCard() {
    const url = shareUrl();
    const isFile = location.protocol === 'file:';
    return `
      <div class="card-title">扫码在手机上查看这张测算单</div>
      <div class="share">
        <div class="qr-box">${isFile ? '<div class="card-note">本地文件打开时无法生成可访问的二维码，请使用线上地址。</div>' : qrSvg(url)}</div>
        <div><div class="card-note">二维码中只包含本单的测算数据，不含任何账号或密钥。打开后会自动重算。</div>
        <button class="qr" data-act="copylink" type="button">复制链接</button></div>
      </div>`;
  }

  function offlineAnswer(arts) {
    if (!arts.length) return '本地条文中没有找到直接相关的内容。可以换个说法，例如“微小加工”“海南自产”“累计计算”“备案”“增值税”。';
    return `<div class="card-title">相关规定</div>${arts.slice(0, 2).map((a) => `
      <div class="law"><div class="law-t">${esc(a.title)} <button class="cite" data-cite="${esc(a.id)}" type="button">${esc(a.docNo.replace('海关总署公告2025年第158号', '158号公告'))} ${esc(a.article)}</button></div>
      <div class="law-s">${esc(a.summary.length > 170 ? a.summary.slice(0, 170) + '……' : a.summary)}</div></div>`).join('')}
      <div class="card-note">接入大模型后，可以直接用口语回答你的问题。</div>`;
  }

  function offlineExplain(res) {
    const u = res.unitLabel;
    const parts = [res.verdict.title + '。'];
    if (!res.ratio.effectiveQualified) parts.push(`现在加工增值率是 ${res.ratio.effectiveRawPctStr}，要么内销价至少提高 ${money(res.gaps.priceGap, res.taxRoundDp, u)}，要么料件成本至少降低 ${money(res.gaps.matReductionNeeded, res.taxRoundDp, u)}。`);
    if (res.compliance.pendingChecks.length) parts.push(`还要确认：${res.compliance.pendingChecks.map((c) => c.title).join('、')}。`);
    const rc = res.routeComparison;
    parts.push(`条件都满足的话，这批货能免掉进口关税 ${money(res.taxes.planB_PayOnMaterial.duty, 2, u)}${rc.exemptIfConfirmed ? `，比在内地加工税后多得 ${money(rc.totalAfterTaxGain, 2, u)}` : ''}。最终以海关核定为准。`);
    return parts.join('');
  }

  /* ---------------- 流程 ---------------- */
  function recalc() { QG.recalc(); return state.evalResult; }

  function proceed() {
    const sc = state.scenario;
    const miss = A.missingSlot(sc);
    if (miss === 'importAmount') return askSlot('importAmount', '进口料件（到岸价，含运保费）一共多少钱？', '例如：35.6 万元');
    if (miss === 'salesPrice') return askSlot('salesPrice', '这批货加工后卖到内地的价格是多少？', '例如：46.27 万元');
    if (miss === 'dutyRate') {
      const id = post('bot', `<div class="card-title">进口料件的关税税率是多少？</div><div class="card-note">用于计算能免多少关税，不影响 30% 的判断。不清楚可以直接告诉我 8 位商品编码，我去查征税清单。</div>
        <div class="card-actions"><button class="qr" data-act="dutyskip" type="button">不清楚，先跳过</button></div>`, { card: true });
      ag.awaiting = { slot: 'dutyRate', msgId: id };
      suggestions([]);
      return;
    }
    const res = state.evalResult;
    if (!ag.ratioShown) {
      post('bot', ratioCard(res), { card: true, src: 'engine' });
      ag.ratioShown = true;
    }
    const key = A.nextConditionToAsk(sc, res, ag.skipped);
    if (key && !ag.verdictShown) return askCondition(key);
    showVerdict();
  }

  function askSlot(slot, q, eg) {
    const id = post('bot', `<div class="card-title">${esc(q)}</div><div class="card-note">${esc(eg)}</div>`, { card: true });
    ag.awaiting = { slot, msgId: id };
    suggestions([]);
  }

  function askCondition(key) {
    const c = COND_Q[key];
    const remaining = A.CONDITION_ORDER.filter((k) => state.scenario.compliance[k] === null || state.scenario.compliance[k] === undefined).filter((k) => !ag.skipped.includes(k)).length;
    const id = post('bot', `
      <div class="card-title">${esc(c.q)} <button class="cite" data-cite="${c.cite}" type="button">依据</button></div>
      <div class="card-note">${esc(c.help)}</div>
      <div class="card-actions">${c.opts.map(([v, l]) => `<button class="qr" data-act="cond" data-arg="${key}" data-val="${v}" type="button">${esc(l)}</button>`).join('')}</div>
      ${remaining > 1 ? `<div class="card-actions"><button class="qr-link" data-act="skipconds" type="button">其余条件先不答，直接看结论</button></div>` : ''}`, { card: true });
    ag.awaiting = { slot: 'cond', key, msgId: id };
    suggestions([]);
  }

  function showVerdict() {
    const res = recalc();
    ag.awaiting = null;
    ag.verdictShown = true;
    post('bot', verdictCard(res), { card: true, src: 'engine' });
    if (!res.ratio.effectiveQualified && !res.isDataIncomplete) post('bot', gapCard(res), { card: true, src: 'engine' });
    suggestions(followups(res));
  }

  async function handleData(text, preParsed) {
    let ext = null; let src = 'rule'; let note = '';
    if (preParsed) {
      ext = preParsed;
    } else if (AI.hasApiKey()) {
      typing(true, `${AI.modelLabel()} 正在识别`);
      try {
        ext = A.normalizeExtraction(await AI.llmExtract(text));
        src = 'llm';
        // 大模型漏掉的字段用本地规则补齐
        const loc = A.normalizeExtraction(A.parseLocal(text));
        if (!ext.salesPrice && loc.salesPrice) ext.salesPrice = loc.salesPrice;
        if (!ext.importItems.length && loc.importItems.length) ext.importItems = loc.importItems;
        if (!ext.unitMode) ext.unitMode = loc.unitMode;
      } catch (e) {
        note = `大模型暂时不可用（${e.message}），已改用本地规则识别。`;
        ext = null;
      } finally {
        typing(false);
      }
    }
    if (!ext) ext = A.normalizeExtraction(A.parseLocal(text));

    if (!A.hasData(ext) && !Object.keys(ext.flags).length) {
      post('bot', `<div class="card-note">${note ? esc(note) + '<br/>' : ''}${(ext.warnings || []).map((w) => esc(w) + '<br/>').join('')}没有读到金额。可以这样说：“进口原料 80 万元，关税 10%，境内采购辅料 20 万元，内销价 126.8 万元。”</div>`, { card: true });
      return;
    }
    const fresh = ext.importItems.length > 0 && Boolean(ext.salesPrice);
    const supplement = !fresh && ag.caseActive && A.hasData(ext);
    if (fresh || !ag.caseActive) startCase(fresh);
    A.applyExtraction(state.scenario, ext, fresh);
    if (!fresh) { ag.ratioShown = false; ag.verdictShown = false; }
    if (ext.noDomestic && fresh) state.scenario.domesticItems = [];
    afterChange();
    if (A.hasData(ext)) post('bot', (note ? `<div class="card-note warn">${esc(note)}</div>` : '') + extractCard(ext, src, supplement), { card: true, src });
    proceed();
  }

  function startCase(fresh) {
    if (fresh || !ag.caseActive) {
      if (!ag.caseActive || fresh) {
        state.scenario = QG.ensureDefaults(QG.blankScenario());
        state.scenario.importItems = [];
        state.scenario.companyName = '智能测算（虚构数据）';
      }
    }
    ag.caseActive = true;
    ag.ratioShown = false;
    ag.verdictShown = false;
    ag.skipped = [];
    ag.undo = null;
    state.activeScenarioId = 'CUSTOM';
  }

  function afterChange() {
    state.liveOn = true;
    QG.syncForm();
    recalc();
  }

  function parseNumberAnswer(text) {
    const t = String(text).replace(/[,，\s]/g, '');
    const m = t.match(/(\d+(?:\.\d+)?)(万元|万|元|%)?/);
    if (!m) return null;
    let v = m[1];
    const sc = state.scenario;
    if (m[2] === '元' && sc.unitMode !== 'yuan') v = String(Number(v) / 10000);
    if ((m[2] === '万' || m[2] === '万元') && sc.unitMode === 'yuan') v = String(Number(v) * 10000);
    return v;
  }

  function fillSlot(text) {
    const aw = ag.awaiting;
    const sc = state.scenario;
    if (aw.slot === 'dutyRate') {
      const hs = String(text).match(/\d{8}(\d{2})?/);
      if (hs) {
        const hit = Engine.searchTariffCatalog(hs[0], KB);
        const it = sc.importItems.find((x) => !A.cleanNum(x.dutyRate)) || sc.importItems[0];
        it.hsCode = hs[0];
        if (hit.exactMatch && /^\d+(\.\d+)?$/.test(String(hit.exactMatch.mfnRate))) {
          it.dutyRate = String(hit.exactMatch.mfnRate);
          post('bot', `<div class="card-note">已查到：${esc(hs[0])} 在财关税〔2025〕13号征税清单第 ${esc(hit.exactMatch.seq)} 项，参考税率 ${esc(it.dutyRate)}%，已填入。</div>`, { card: true, src: 'law' });
        } else {
          it.dutyAsked = true;
          post('bot', `<div class="card-note">${esc(hs[0])} 不在一线征税清单内，清单没有给出税率。请直接告诉我关税税率，或先跳过。</div>`, { card: true, src: 'law' });
          if (hit.quotaWarning) sc.compliance.isFourMeasures = true;
          afterChange();
          return;
        }
      } else {
        const rates = A.parseRatesAnswer(text);
        if (!rates.length) { post('bot', '<div class="card-note">请输入税率，例如 12%；有多项料件可以依次说，例如“12%、6%”。</div>', { card: true }); return; }
        const missing = sc.importItems.filter((it) => !A.cleanNum(it.dutyRate));
        missing.forEach((it, i) => { it.dutyRate = rates.length === 1 ? rates[0] : (rates[i] !== undefined ? rates[i] : ''); if (!it.dutyRate) it.dutyAsked = true; });
      }
      disableChoices(aw.msgId);
      ag.awaiting = null;
      afterChange();
      proceed();
      return;
    }
    const v = parseNumberAnswer(text);
    if (v === null) { post('bot', '<div class="card-note">请输入一个金额，例如 46.27 万元。</div>', { card: true }); return; }
    if (aw.slot === 'importAmount') {
      startCase(false);
      sc.importItems = [{ name: '进口料件', hsCode: '', amount: v, dutyRate: '', vatRate: '13', consRate: '0' }];
    } else if (aw.slot === 'salesPrice') {
      sc.salesPrice = v;
      sc.compliance.isInfoComplete = true;
    } else if (aw.slot === 'otherCost') {
      sc.routeOptions.otherCost = v;
      ag.awaiting = null;
      afterChange();
      post('bot', benefitCard(state.evalResult), { card: true, src: 'engine' });
      return;
    }
    ag.awaiting = null;
    afterChange();
    proceed();
  }

  /* ---------------- 操作 ---------------- */
  function snapshot() { if (!ag.undo) ag.undo = clone(state.scenario); }

  function applyPlan(kind) {
    const res = state.evalResult;
    if (!res || res.isDataIncomplete) return;
    snapshot();
    const sc = state.scenario;
    let label = '';
    if (kind === 'price') {
      sc.salesPrice = trim4(res.gaps.minSalesNeeded);
      // 引擎复核兜底：照显示的数调整后必须达标
      const step = toScaled(res.unitMode === 'wan' ? '0.0001' : '0.01');
      for (let i = 0; i < 5 && !Engine.evaluateScenario(sc, KB).ratio.effectiveQualified; i++) sc.salesPrice = trim4(toScaled(sc.salesPrice) + step);
      label = `内销价提到 ${sc.salesPrice} ${res.unitLabel}`;
    } else if (kind === 'mat') {
      const target = res.gaps.maxMatAllowed;
      const denom = res.ratio.judgeDenom;
      const scaleV = (v) => (v * target) / denom;
      sc.importItems.forEach((it) => { it.amount = trim4(scaleV(toScaled(it.amount || '0'))); });
      sc.domesticItems.forEach((it) => {
        if (it.isHainanSelfProduced) return;
        let v = toScaled(it.amount || '0');
        if (it.isTaxIncluded) { v = divScaled(v, SCALE + divScaled(toScaled(it.vatRate || '13'), 100n * SCALE)); it.isTaxIncluded = false; }
        it.amount = trim4(scaleV(v));
      });
      // 截尾误差兜底
      for (let i = 0; i < 5; i++) {
        const r = Engine.evaluateScenario(sc, KB);
        if (r.ratio.effectiveQualified) break;
        const big = sc.importItems.reduce((a, b) => (Number(b.amount) > Number(a.amount) ? b : a), sc.importItems[0]);
        big.amount = trim4(toScaled(big.amount) - toScaled('0.0001'));
      }
      label = `料件合计降到 ${money(target, 4, res.unitLabel)} 以下（按比例压低各项料件）`;
    } else if (kind === 'hainan') {
      QG.actions.applyHainanReplace(res);
      label = `把 ${money(res.gaps.hainanReplaceNeeded, 4, res.unitLabel)} 境内料件改为海南自产货物`;
    }
    afterChange();
    const r2 = state.evalResult;
    post('bot', `<div class="card-title">试算：${esc(label)}</div>${ratioCard(r2)}
      <div class="card-actions"><button class="qr" data-act="undo" type="button">撤销这次试算</button><button class="qr-link" data-act="goto" data-arg="workbench" type="button">在逐项测算中查看</button></div>`, { card: true, src: 'engine' });
    post('bot', verdictCard(r2), { card: true, src: 'engine' });
    suggestions(followups(r2));
  }
  function trim4(v) { return formatScaled(v, 4).replace(/\.?0+$/, ''); }

  async function doExplain() {
    const res = state.evalResult;
    if (!ag.caseActive && !state.liveOn) { post('bot', '<div class="card-note">先描述一批货，我算完再讲给你听。</div>', { card: true }); return; }
    if (!AI.hasApiKey()) { post('bot', `<div class="explain">${esc(offlineExplain(res))}</div>`, { card: true, src: 'engine' }); return; }
    typing(true, `${AI.modelLabel()} 正在组织语言`);
    try {
      const txt = await AI.explainResult(calcSummary(res), KB);
      typing(false);
      post('bot', `<div class="explain">${esc(txt).replace(/\n/g, '<br/>')}</div>`, { card: true, src: 'llmx' });
    } catch (e) {
      typing(false);
      post('bot', `<div class="card-note warn">大模型暂时不可用（${esc(e.message)}），以下为引擎生成的说明。</div><div class="explain">${esc(offlineExplain(res))}</div>`, { card: true, src: 'engine' });
    }
  }

  async function doQuestion(q) {
    const res = state.evalResult;
    if (!AI.hasApiKey()) {
      const arts = AI.searchLocalPolicies(q, KB, 2);
      post('bot', offlineAnswer(arts), { card: true, src: 'law' });
      return;
    }
    typing(true, `${AI.modelLabel()} 正在查条文`);
    try {
      const r = await AI.askPolicyQuestion(q, ag.caseActive || state.liveOn ? calcSummary(res) : '', KB);
      typing(false);
      const cites = r.sources.slice(0, 3).map((a) => `<button class="cite" data-cite="${esc(a.id)}" type="button">${esc(a.docNo.replace('海关总署公告2025年第158号', '158号公告'))} ${esc(a.article)}</button>`).join(' ');
      post('bot', `<div class="explain">${esc(r.answer).replace(/\n/g, '<br/>')}</div>${cites ? `<div class="card-note">参考条文：${cites}</div>` : ''}`, { card: true, src: 'llmq' });
    } catch (e) {
      typing(false);
      post('bot', `<div class="card-note warn">大模型暂时不可用（${esc(e.message)}），以下为本地条文检索结果。</div>${offlineAnswer(AI.searchLocalPolicies(q, KB, 2))}`, { card: true, src: 'law' });
    }
  }

  function needCase() {
    if (state.evalResult && (ag.caseActive || state.liveOn) && !state.evalResult.isDataIncomplete) return false;
    post('bot', '<div class="card-note">先描述一批货：进口料件多少钱、关税多少、境内采购多少、卖到内地多少钱。也可以点下面的例子。</div>', { card: true });
    suggestions(EXAMPLES.map((e, i) => ({ act: 'example', arg: String(i), label: e.label })));
    return true;
  }

  function act(name, arg, val, btn) {
    const res = state.evalResult;
    switch (name) {
      case 'example': return send(EXAMPLES[Number(arg)].text);
      case 'ask': return send(arg);
      case 'cond': {
        const key = arg;
        if (ag.awaiting && ag.awaiting.msgId) disableChoices(ag.awaiting.msgId, val);
        post('user', esc(btn ? btn.textContent : val));
        if (val === 'pend') ag.skipped.push(key);
        else {
          QG.views.workbench.setCondition(key, val);
          if (key === 'isEncouraged') state.scenario.industryCode = val === 'pass' ? (state.scenario.industryCode === 'TBD-00' ? 'HN-AGR-01' : state.scenario.industryCode) : 'NON-ENC-00';
        }
        ag.awaiting = null;
        afterChange();
        return proceed();
      }
      case 'skipconds':
        if (ag.awaiting && ag.awaiting.msgId) disableChoices(ag.awaiting.msgId);
        A.CONDITION_ORDER.forEach((k) => { if (!ag.skipped.includes(k)) ag.skipped.push(k); });
        post('user', '先看结论');
        return showVerdict();
      case 'dutyskip':
        if (ag.awaiting) disableChoices(ag.awaiting.msgId);
        state.scenario.importItems.forEach((it) => { it.dutyAsked = true; });
        ag.awaiting = null;
        post('user', '不清楚，先跳过');
        afterChange();
        return proceed();
      case 'gap': if (needCase()) return; post('bot', gapCard(res), { card: true, src: 'engine' }); return suggestions(followups(res));
      case 'apply': return applyPlan(arg);
      case 'undo':
        if (!ag.undo) return;
        state.scenario = ag.undo; ag.undo = null;
        afterChange();
        post('bot', '<div class="card-note">已撤销试算，恢复到试算前的数据。</div>', { card: true });
        post('bot', ratioCard(state.evalResult), { card: true, src: 'engine' });
        return suggestions(followups(state.evalResult));
      case 'benefit': if (needCase()) return; post('bot', benefitCard(res), { card: true, src: 'engine' }); return suggestions(followups(res));
      case 'cit':
        state.scenario.routeOptions.citHainanOn = !state.scenario.routeOptions.citHainanOn;
        afterChange();
        if (state.scenario.routeOptions.citHainanOn) post('bot', '<div class="card-note">已计入海南鼓励类产业企业 15% 企业所得税。前提是注册在海南并实质性运营，符合主营业务等条件。<button class="cite" data-cite="P-CIT-15" type="button">财税〔2025〕3号</button></div>', { card: true });
        return post('bot', benefitCard(state.evalResult), { card: true, src: 'engine' });
      case 'othercost': return askSlot('otherCost', '这批货的加工费用及其他成本（人工、水电、制造费用等）大约多少？', '两条路线按相同金额计，只影响所得税，不影响关税收益');
      case 'checklist': if (needCase()) return; post('bot', checklistCard(res), { card: true, src: 'engine' }); return suggestions(followups(res));
      case 'explain': return doExplain();
      case 'share': if (needCase()) return; post('bot', shareCard(), { card: true }); return;
      case 'copylink': {
        const url = shareUrl();
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => showToast('链接已复制'), () => showToast('复制失败，请手动复制地址栏'));
        return;
      }
      case 'report': if (needCase()) return; QG.switchView('audit'); showToast('已生成测算底稿，可打印或存为 PDF'); return;
      case 'goto': return QG.switchView(arg);
      default: return null;
    }
  }

  async function send(text) {
    const t = String(text || '').trim();
    if (!t || ag.busy) return;
    ag.busy = true;
    $('chatInput').value = '';
    $('chatInput').style.height = '';
    post('user', esc(t));
    suggestions([]);
    try {
      const intent = A.detectIntent(t);
      if (ag.awaiting && ag.awaiting.slot !== 'cond' && (intent === 'number' || intent === 'data' || /^\d/.test(t))) {
        const ext = A.normalizeExtraction(A.parseLocal(t));
        const labelled = ext.importItems.length > 0 || ext.domesticItems.length > 0 || Boolean(ext.salesPrice);
        if (!labelled) { fillSlot(t); return; }
        disableChoices(ag.awaiting.msgId);
        ag.awaiting = null;
      }
      if (ag.awaiting && ag.awaiting.slot === 'cond' && intent !== 'data') {
        const key = ag.awaiting.key;
        const val = A.parseConditionAnswer(key, t);
        if (val) {
          disableChoices(ag.awaiting.msgId, val);
          if (val === 'pend') ag.skipped.push(key);
          else QG.views.workbench.setCondition(key, val);
          ag.awaiting = null;
          afterChange();
          proceed();
          return;
        }
      }
      switch (intent) {
        case 'data': case 'number': await handleData(t); break;
        case 'reset': reset(); break;
        case 'question': await doQuestion(t); break;
        default: act(intent);
      }
    } finally {
      ag.busy = false;
    }
  }

  function reset() {
    $('chatLog').innerHTML = '';
    Object.assign(ag, { awaiting: null, skipped: [], caseActive: false, ratioShown: false, verdictShown: false, undo: null });
    state.liveOn = false;
    renderLive(state.evalResult);
    greet();
  }

  function greet() {
    post('bot', `
      <div class="greet-t">把这批货的情况用一两句话告诉我</div>
      <div class="card-note">说清进口料件多少钱、关税多少、境内采购多少、卖到内地多少钱、在海南做了什么加工。我会算出加工增值率，判断能不能免进口关税，告诉你离 30% 还差多少、比在内地加工多赚多少。</div>
      <div class="ex-grid">${EXAMPLES.map((e, i) => `
        <button class="ex" data-act="example" data-arg="${i}" type="button">
          <span class="ex-t">${esc(e.label)}</span>
          <span class="ex-d">${esc(e.text.length > 46 ? e.text.slice(0, 46) + '…' : e.text)}</span>
        </button>`).join('')}</div>
      <div class="card-note">数字全部由计算引擎按 158 号公告公式计算，不由大模型生成。示例均为虚构数据或官方练习表数据。</div>`, { card: true });
    suggestions(QUESTIONS.map((q) => ({ act: 'ask', arg: q, label: q })));
    requestAnimationFrame(() => { $('chatLog').scrollTop = 0; });
  }

  /* ---------------- 右侧实时结论 ---------------- */
  // 关税金额的措辞随结论状态变化：只有 PASS 才是“可免征”
  const DUTY_LABEL = {
    PASS: '可免征进口关税',
    PENDING: '条件确认后可免征',
    RATIO_FAIL: '达到 30% 后可免征',
    COMPLIANCE_FAIL: '不予免征，应缴进口关税',
    BOTH_FAIL: '不予免征，应缴进口关税'
  };
  function renderLive(res) {
    const el = $('liveCard');
    const pill = $('liveStrip');
    if (!state.liveOn || !res) {
      el.innerHTML = `
        <div class="live-empty">
          <div class="live-title">本单结论</div>
          <ol class="live-steps"><li>用一句话描述这批货</li><li>回答 2 至 4 个是或否的问题</li><li>得到两层结论、差距和收益</li></ol>
          <p class="card-note">也可以在“逐项测算”中逐项填写。</p>
        </div>`;
      if (pill) pill.innerHTML = '<span class="ls-dot none"></span><span class="ls-main">还没有测算</span><span class="ls-sub">描述一批货即可开始</span>';
      return;
    }
    const meta = STATUS_META[res.verdict.status];
    const u = res.unitLabel;
    const rc = res.routeComparison;
    const sc = state.scenario;
    const row = (k, v, cls) => `<div class="live-row"><span>${k}</span><strong class="${cls || ''}">${v}</strong></div>`;
    el.innerHTML = `
      <div class="sheet-grip" aria-hidden="true"></div>
      <button class="sheet-close icon-btn" data-sheet-close type="button" aria-label="收起">×</button>
      <div class="live-head">
        <div><div class="live-title">本单结论</div><div class="live-sub">${esc(sc.productName || '未命名制成品')}</div></div>
        <div class="stamp stamp-sm ${meta.cls}"><span class="stamp-main">${esc(meta.stamp[0])}</span><span class="stamp-sub">${esc(meta.stamp[1])}</span></div>
      </div>
      <div class="live-ratio">${res.isDataIncomplete ? '—' : esc(res.ratio.effectiveDisplayPctStr)}<small>加工增值率</small></div>
      <div class="ruler-mini">${QG.views.workbench.rulerSvg(res, true)}</div>
      <div class="live-rows">
        ${row('结论一：比例', res.isDataIncomplete ? '资料不足' : (res.ratio.effectiveQualified ? '达到 30%' : '未达 30%'), res.ratio.effectiveQualified ? 'ok' : 'bad')}
        ${row('结论二：其他条件', res.compliance.failedChecks.length ? `${res.compliance.failedChecks.length} 项不满足` : (res.compliance.pendingChecks.length ? `${res.compliance.pendingChecks.length} 项待确认` : '均已满足'), res.compliance.failedChecks.length ? 'bad' : (res.compliance.pendingChecks.length ? 'pend' : 'ok'))}
        ${res.isDataIncomplete ? '' : (res.ratio.effectiveQualified
          ? row('安全边际', `内销价可降 ${money(res.totals.salesPrice - res.gaps.minSalesNeeded > 0n ? res.totals.salesPrice - res.gaps.minSalesNeeded : 0n, 2, u)}`)
          : row('离 30% 还差', `提价 ${money(res.gaps.priceGap, res.taxRoundDp, u)}`, 'bad'))}
        ${res.isDataIncomplete ? '' : row(DUTY_LABEL[res.verdict.status] || '进口关税', money(res.taxes.planB_PayOnMaterial.duty, 2, u), res.verdict.status === 'PASS' ? 'ok' : '')}
        ${res.isDataIncomplete || !rc.exemptIfConfirmed ? '' : row('比内地加工税后多得', signed(rc.totalAfterTaxGain, 2, u), 'ok')}
      </div>
      <div class="live-actions">
        <button class="btn btn-quiet btn-sm" data-goto="workbench" type="button">逐项核对</button>
        <button class="btn btn-quiet btn-sm" data-goto="benefit" type="button">收益对比</button>
        <button class="btn btn-primary btn-sm" data-live-share type="button">扫码带走</button>
      </div>`;
    if (pill) {
      const cls = res.isDataIncomplete ? 'none' : meta.cls.replace('c-', '');
      pill.innerHTML = res.isDataIncomplete
        ? '<span class="ls-dot none"></span><span class="ls-main">资料不足</span><span class="ls-sub">请补充内销价或进口料件</span>'
        : `<span class="ls-dot ${cls}"></span><span class="ls-main">${esc(res.ratio.effectiveDisplayPctStr)}</span><span class="ls-sub">${esc(meta.short)}</span><span class="ls-more">结论</span>`;
      if (ag.lastStripStatus && ag.lastStripStatus !== res.verdict.status) {
        pill.classList.remove('pulse'); void pill.offsetWidth; pill.classList.add('pulse');
      }
      ag.lastStripStatus = res.verdict.status;
    }
  }

  function bind() {
    $('chatForm').addEventListener('submit', (e) => { e.preventDefault(); send($('chatInput').value); });
    $('chatInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send($('chatInput').value); }
    });
    const onAct = (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled) return;
      act(b.dataset.act, b.dataset.arg, b.dataset.val, b);
    };
    $('chatLog').addEventListener('click', onAct);
    $('chatSuggest').addEventListener('click', onAct);
    const openSheet = () => { $('liveCard').classList.add('sheet-open'); $('sheetBackdrop').classList.add('open'); };
    const closeSheet = () => { $('liveCard').classList.remove('sheet-open'); $('sheetBackdrop').classList.remove('open'); };
    $('liveStrip').addEventListener('click', () => { if (state.liveOn) openSheet(); else $('chatInput').focus(); });
    $('sheetBackdrop').addEventListener('click', closeSheet);
    $('liveCard').addEventListener('click', (e) => {
      if (e.target.closest('[data-sheet-close]')) { closeSheet(); return; }
      if (e.target.closest('[data-goto]')) closeSheet();
      if (e.target.closest('[data-live-share]')) { closeSheet(); QG.switchView('agent'); act('share'); }
    });
    // 键盘弹出时收起底部导航
    $('chatInput').addEventListener('focus', () => document.documentElement.classList.add('kb'));
    $('chatInput').addEventListener('blur', () => setTimeout(() => document.documentElement.classList.remove('kb'), 120));
    // 输入框随内容增高
    $('chatInput').addEventListener('input', (e) => { const t = e.target; t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, 140)}px`; });
    $('btnAgentReset').addEventListener('click', reset);
    $('btnLlmSetup').addEventListener('click', () => QG.openLlmDrawer());
  }

  function loadFromHash() {
    const m = location.hash.match(/^#c=([A-Za-z0-9_-]+)/);
    if (!m) return false;
    try {
      const sc = QG.ensureDefaults(A.decodeScenario(m[1], QG.ensureDefaults(QG.blankScenario())));
      const check = Engine.evaluateScenario(sc, KB);
      if (check.inputErrors && check.inputErrors.length) throw new Error(check.inputErrors.join('；'));
      state.scenario = sc;
      state.activeScenarioId = 'CUSTOM';
      ag.caseActive = true; ag.ratioShown = true; ag.verdictShown = true;
      afterChange();
      post('bot', '<div class="card-note">已打开分享的测算单，结果由本机重新计算。</div>', { card: true });
      post('bot', ratioCard(state.evalResult), { card: true, src: 'engine' });
      post('bot', verdictCard(state.evalResult), { card: true, src: 'engine' });
      suggestions(followups(state.evalResult));
      return true;
    } catch (e) {
      post('bot', '<div class="card-note warn">分享链接无法解析，已打开空白测算。</div>', { card: true });
      return false;
    }
  }

  function init() {
    bind();
    if (!loadFromHash()) greet();
    renderLive(state.evalResult);
  }

  QG.views.agent = { init, renderLive, send, act, reset, calcSummary };
})();
