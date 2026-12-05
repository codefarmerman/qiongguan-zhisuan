/**
 * 测算与结论页：案例选择、申报单录入、两层结论、差距测算、达标路径
 */
(function () {
  'use strict';
  const { KB, Engine, esc, $, state, money, signed, pct, unitOf, STATUS_META } = window.QG;
  const { toScaled, formatScaled, searchTariffCatalog } = Engine;

  /* ---------------- 案例选择 ---------------- */
  const CASE_GROUPS = [
    { label: '官方练习表', ids: ['P1', 'P2', 'P3', 'P4'] },
    { label: '虚构企业演示', ids: ['D1', 'D2', 'D3', 'D4', 'D5'] },
    { label: '公开报道', ids: ['D6'] }
  ];

  function renderCases() {
    const byId = Object.fromEntries(KB.presetScenarios.map((s) => [s.id, s]));
    $('scenarioChips').innerHTML = CASE_GROUPS.map((g) => `
      <div class="case-group" role="group" aria-label="${esc(g.label)}">
        <span class="case-group-label">${esc(g.label)}</span>
        ${g.ids.filter((id) => byId[id]).map((id) => {
          const sc = byId[id];
          const title = sc.name.replace(/^[PD]\d\s*/, '');
          return `<button class="case-btn ${id === state.activeScenarioId ? 'active' : ''}" data-scenario-id="${esc(id)}" type="button" title="${esc(sc.note)}"><b>${esc(id)}</b>${esc(title)}</button>`;
        }).join('')}
      </div>`).join('');
    const cur = byId[state.activeScenarioId];
    $('scenarioNoteBadge').innerHTML = cur
      ? `<span class="tag tag-neutral">${esc(cur.dataLabel)}</span><span>${esc(cur.note)}</span>`
      : `<span class="tag tag-neutral">自定义</span><span>当前为手工录入或调整后的数据。</span>`;
  }

  /* ---------------- 进口料件 ---------------- */
  function hsNote(it) {
    const hs = String(it.hsCode || '').replace(/\D/g, '');
    if (hs.length < 8) return '<span class="hs-note">输入 8 位或 10 位商品编码可自动核对征税清单</span>';
    const info = searchTariffCatalog(it.hsCode, KB);
    if (info.quotaWarning) return `<span class="hs-note quota">编码提示涉及四类措施：${esc(info.quotaWarning)}</span>`;
    if (info.exactMatch) return `<span class="hs-note in-list">在财关税〔2025〕13号征税清单第 ${esc(info.exactMatch.seq)} 项，参考税率 ${esc(info.exactMatch.mfnRate)}%</span>`;
    return '<span class="hs-note out-list">不在征税清单内（享惠主体一线进口可享“零关税”）</span>';
  }

  function renderImportRows() {
    const u = unitOf();
    const items = state.scenario.importItems;
    const chainOn = state.scenario.chain && state.scenario.chain.enabled;
    $('importItemsList').innerHTML = items.map((it, i) => `
      <div class="row-card" data-idx="${i}">
        <div class="row-top">
          <input class="input imp-field" data-idx="${i}" data-key="name" type="text" value="${esc(it.name)}" placeholder="料件名称" aria-label="进口料件名称" />
          ${items.length > 1 ? `<button class="row-del btn-del-imp" data-idx="${i}" type="button" aria-label="删除此料件">×</button>` : ''}
        </div>
        <div class="row-metrics">
          <label class="field"><span class="field-label">商品编码</span><input class="input imp-field" data-idx="${i}" data-key="hsCode" type="text" inputmode="numeric" value="${esc(it.hsCode || '')}" placeholder="02023000" /></label>
          <label class="field"><span class="field-label">到岸价（${u}）</span><input class="input num imp-field" data-idx="${i}" data-key="amount" type="number" step="0.01" min="0" value="${esc(it.amount)}" /></label>
          <label class="field"><span class="field-label">关税率 %</span><input class="input num imp-field" data-idx="${i}" data-key="dutyRate" type="number" step="0.5" min="0" value="${esc(it.dutyRate)}" /></label>
          <label class="field"><span class="field-label">增值税率 %</span><input class="input num imp-field" data-idx="${i}" data-key="vatRate" type="number" step="1" min="0" value="${esc(it.vatRate || '13')}" /></label>
          <label class="field"><span class="field-label">消费税率 %</span><input class="input num imp-field" data-idx="${i}" data-key="consRate" type="number" step="0.5" min="0" value="${esc(it.consRate || '0')}" /></label>
        </div>
        <div class="row-foot">
          <span class="js-hs-note" data-idx="${i}">${hsNote(it)}</span>
          ${chainOn ? `<label><input type="checkbox" class="imp-chk" data-idx="${i}" data-key="fromUpstream" ${it.fromUpstream ? 'checked' : ''} />由上游企业进口、经累计结转</label>` : ''}
        </div>
      </div>`).join('');
  }

  /* ---------------- 境内料件 ---------------- */
  function exclTaxOf(it) {
    const raw = toScaled(it.amount || '0');
    if (!it.isTaxIncluded) return raw;
    const vr = Engine.divScaled(toScaled(it.vatRate || '13'), 100n * Engine.SCALE);
    return Engine.divScaled(raw, Engine.SCALE + vr);
  }

  function renderDomesticRows() {
    const u = unitOf();
    const items = state.scenario.domesticItems;
    $('domesticEmptyHint').hidden = items.length > 0;
    $('domesticItemsList').innerHTML = items.map((it, i) => {
      const hn = Boolean(it.isHainanSelfProduced);
      return `
      <div class="row-card ${hn ? 'hainan' : ''}" data-idx="${i}">
        <div class="row-top">
          <input class="input dom-field" data-idx="${i}" data-key="name" type="text" value="${esc(it.name)}" placeholder="料件或包材名称" aria-label="境内料件名称" />
          <button class="row-del btn-del-dom" data-idx="${i}" type="button" aria-label="删除此料件">×</button>
        </div>
        <div class="row-metrics-dom">
          <label class="field"><span class="field-label">采购金额（${u}）</span><input class="input num dom-field" data-idx="${i}" data-key="amount" type="number" step="0.01" min="0" value="${esc(it.amount)}" /></label>
          <label class="field"><span class="field-label">增值税率</span>
            <select class="input dom-field" data-idx="${i}" data-key="vatRate">
              ${['13', '9', '6', '3', '0'].map((r) => `<option value="${r}" ${String(it.vatRate) === r ? 'selected' : ''}>${r}%</option>`).join('')}
            </select></label>
          <label class="field"><span class="field-label">金额口径</span>
            <select class="input dom-field" data-idx="${i}" data-key="isTaxIncluded">
              <option value="false" ${!it.isTaxIncluded ? 'selected' : ''}>不含税到厂价</option>
              <option value="true" ${it.isTaxIncluded ? 'selected' : ''}>含税价，自动换算</option>
            </select></label>
        </div>
        <div class="row-foot">
          <label><input type="checkbox" class="dom-chk" data-idx="${i}" data-key="isHainanSelfProduced" ${hn ? 'checked' : ''} />经认定的海南自产货物（可扣除）</label>
          <span class="js-dom-excl" data-idx="${i}">计入 ${money(exclTaxOf(it), 2, u)}</span>
        </div>
      </div>`;
    }).join('');
  }

  function refreshDomesticExcl() {
    const u = unitOf();
    document.querySelectorAll('.js-dom-excl').forEach((el) => {
      const it = state.scenario.domesticItems[Number(el.dataset.idx)];
      if (it) el.textContent = `计入 ${money(exclTaxOf(it), 2, u)}`;
    });
  }

  /* ---------------- 其他条件（三态） ---------------- */
  const CONDS = [
    { key: 'isEncouraged', name: '鼓励类产业企业', cite: 'P-158-3', help: '在海南登记注册、具有独立法人资格，从事鼓励类产业目录规定的生产加工业务。' },
    { key: 'isFiledAndErp', name: '已备案并建立专用账册', cite: 'P-158-7', help: '经省商务厅审核、海口海关评估，在省公共信息服务平台完成备案。' },
    { key: 'isSubstantialProcessing', name: '不属于微小加工', cite: 'P-158-11', help: '仅掺混、贴标、换包装、分拆、组合包装、简单切割等，属于微小加工。' },
    { key: 'isFourMeasures', name: '不涉及四类措施', cite: 'P-158-11', invert: true, help: '关税配额、贸易救济、中止关税减让、加征关税措施。' }
  ];
  function triOf(c, def) {
    const v = state.scenario.compliance[c.key];
    if (v === null || v === undefined) return 'pend';
    const ok = def.invert ? v === false : v === true;
    return ok ? 'pass' : 'fail';
  }
  function renderConditions() {
    const comp = state.scenario.compliance;
    $('conditionRows').innerHTML = CONDS.map((c) => {
      const t = triOf(c, c);
      const btn = (val, label, cls) => `<button type="button" class="${cls}" data-cond="${c.key}" data-val="${val}" aria-pressed="${t === val}">${label}</button>`;
      return `
        <div class="cond-row">
          <div class="cond-name">${esc(c.name)} <button class="cite" data-cite="${c.cite}" type="button">依据</button></div>
          <div class="tri" role="group" aria-label="${esc(c.name)}">${btn('pass', '满足', 't-pass')}${btn('pend', '待确认', 't-pend')}${btn('fail', '不满足', 't-fail')}</div>
          <div class="cond-help">${esc(c.help)}</div>
        </div>`;
    }).join('') + `
      <div class="cond-row">
        <label class="check-line"><input id="chkAeo" type="checkbox" ${comp.isAeo ? 'checked' : ''} /><span>高级认证企业（AEO）</span></label>
        <span></span>
        <div class="cond-help">只影响通关方式（可分批出岛、集中申报），不影响是否免税。</div>
      </div>`;
  }
  function setCondition(key, val) {
    const def = CONDS.find((c) => c.key === key);
    let v = null;
    if (val === 'pass') v = def.invert ? false : true;
    if (val === 'fail') v = def.invert ? true : false;
    state.scenario.compliance[key] = v;
  }

  /* ---------------- 刻度尺 ---------------- */
  function rulerSvg(res, compact) {
    const W = compact ? 360 : 640; const H = compact ? 60 : 74; const L = 8; const R = W - 8; const Y = compact ? 26 : 30;
    const MAX = 60;
    const x = (p) => L + (Math.max(0, Math.min(MAX, p)) / MAX) * (R - L);
    const meta = STATUS_META[res.verdict.status];
    const color = res.isDataIncomplete ? '#9AABB7' : (res.ratio.effectiveQualified ? '#1E7A4C' : '#B42318');
    const ticks = [];
    for (let p = 0; p <= MAX; p += (compact ? 10 : 5)) {
      const big = compact ? p % 30 === 0 : p % 10 === 0;
      ticks.push(`<line x1="${x(p)}" y1="${Y + 9}" x2="${x(p)}" y2="${Y + (big ? 17 : 13)}" stroke="#9AABB7" stroke-width="1"/>`);
      if (big) ticks.push(`<text x="${x(p)}" y="${Y + 31}" text-anchor="${p === 0 ? 'start' : (p === MAX ? 'end' : 'middle')}" font-size="${compact ? 12 : 11}" fill="#6B7F8E">${p}%</text>`);
    }
    let fill = '';
    let marker = '';
    let gap = '';
    if (!res.isDataIncomplete) {
      const v = Number(formatScaled(res.ratio.effectiveDisplayRatio * 100n, 4));
      fill = `<rect x="${L}" y="${Y - 6}" width="${Math.max(0, x(v) - L)}" height="12" rx="2" fill="${color}" opacity="0.88"/>`;
      marker = `<path d="M ${x(v)} ${Y - 9} l -6 -9 h 12 z" fill="${color}"/>`;
      if (v > MAX) marker += `<text x="${R}" y="${Y - 12}" text-anchor="end" font-size="11" fill="${color}">超过 ${MAX}%</text>`;
      if (!res.ratio.effectiveQualified && v < 30) {
        const a = x(Math.max(v, 0)); const b = x(30);
        gap = `<rect x="${a}" y="${Y - 6}" width="${b - a}" height="12" fill="url(#hatch)"/>`;
      }
    }
    return `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="加工增值率刻度，门槛 30%">
        <defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#B42318" stroke-width="2" opacity="0.35"/></pattern></defs>
        <rect x="${L}" y="${Y - 6}" width="${R - L}" height="12" rx="2" fill="#E7EDEC"/>
        ${gap}${fill}
        ${ticks.join('')}
        <line x1="${x(30)}" y1="${Y - 16}" x2="${x(30)}" y2="${Y + 17}" stroke="#0F7C7A" stroke-width="2.5"/>
        <text x="${x(30)}" y="${Y - 20}" text-anchor="middle" font-size="12" font-weight="700" fill="#0F7C7A">${compact ? '' : '30% 门槛'}</text>
        ${marker}
      </svg>`;
  }

  /* ---------------- 结论横幅 ---------------- */
  function renderVerdict(res) {
    const meta = STATUS_META[res.verdict.status];
    const u = res.unitLabel;
    const el = $('verdictHero');
    el.className = `verdict s-${res.verdict.status}`;
    const animate = state.lastStatus !== null && state.lastStatus !== res.verdict.status;
    state.lastStatus = res.verdict.status;
    const chainOn = Boolean(res.chainResult);
    el.innerHTML = `
      <div class="verdict-top">
        <div>
          <h2 class="verdict-title">${esc(res.verdict.title)}</h2>
          <p class="verdict-summary">${esc(res.verdict.summary)}</p>
        </div>
        <div class="stamp ${meta.cls} ${animate ? 'animate' : ''}" aria-hidden="true">
          <span class="stamp-main">${esc(meta.stamp[0])}</span>
          <span class="stamp-sub">${esc(meta.stamp[1])}</span>
        </div>
      </div>
      <div class="ruler">
        <div class="ruler-head">
          <div class="ruler-value">${res.isDataIncomplete ? '—' : esc(res.ratio.effectiveDisplayPctStr)}<small>加工增值率${chainOn ? '（累计计算）' : ''}</small></div>
          <div class="ruler-exact">${res.isDataIncomplete ? '资料不足，未计算' : `未舍入精确值 ${esc(res.ratio.effectiveRawPctStr)}<br/>判定用精确值，不先四舍五入`}</div>
        </div>
        ${rulerSvg(res)}
      </div>`;
  }

  /* ---------------- 两层结论 ---------------- */
  function renderConclusions(res) {
    const u = res.unitLabel;
    const cr = res.chainResult;
    const ratioTag = res.isDataIncomplete ? '<span class="tag tag-neutral">资料不足</span>'
      : (res.ratio.effectiveQualified ? '<span class="tag tag-pass">达到 30%</span>' : '<span class="tag tag-fail">未达 30%</span>');
    const imp = cr ? cr.mergedImport : res.totals.totalImport;
    const denom = res.ratio.judgeDenom;
    $('conclusionRatioCard').innerHTML = `
      <div class="concl-head">
        <div><div class="concl-kicker">结论一</div><div class="concl-q">比例是否达到 30%</div></div>
        ${ratioTag}
      </div>
      <div class="ledger">
        <div class="ledger-row"><span>内销价格</span><strong>${res.isDataIncomplete && !res.totals.salesPrice ? '未填写' : money(res.totals.salesPrice, 2, u)}</strong></div>
        <div class="ledger-row"><span>进口料件${cr ? '（含上游）' : ''}</span><strong>${money(imp, 2, u)}</strong></div>
        <div class="ledger-row"><span>境内采购料件（不含税）${cr ? '（含上游）' : ''}</span><strong>${money(cr ? cr.mergedDomestic + res.totals.hainanSelfDeduct : res.totals.totalDomesticExclTax, 2, u)}</strong></div>
        ${res.totals.hainanSelfDeduct > 0n ? `<div class="ledger-row sub"><span>减：海南自产货物</span><strong>−${money(res.totals.hainanSelfDeduct, 2, u)}</strong></div>` : ''}
        <div class="ledger-row total"><span>料件合计（分母）</span><strong>${money(denom, 2, u)}</strong></div>
      </div>
      ${res.isDataIncomplete ? '' : `<div class="formula">（${formatScaled(res.totals.salesPrice, 2)} − ${formatScaled(denom, 2)}）÷ ${formatScaled(denom, 2)} = ${esc(res.ratio.effectiveRawPctStr)}</div>`}
      <div class="concl-foot"><span>158 号公告第四条公式</span><button class="cite" data-cite="${cr ? 'P-158-5' : 'P-158-4'}" type="button">查看条文</button></div>`;

    const c = res.compliance;
    const nPass = c.checks.filter((x) => x.state === 'pass').length;
    const compTag = c.failedChecks.length ? `<span class="tag tag-fail">${c.failedChecks.length} 项不满足</span>`
      : (c.pendingChecks.length ? `<span class="tag tag-pend">${c.pendingChecks.length} 项待确认</span>` : `<span class="tag tag-pass">${nPass}/${c.checks.length} 已满足</span>`);
    const mark = { pass: '✓', fail: '×', pending: '?' };
    $('conclusionComplianceCard').innerHTML = `
      <div class="concl-head">
        <div><div class="concl-kicker">结论二</div><div class="concl-q">其他免税条件是否满足</div></div>
        ${compTag}
      </div>
      <div class="checks">
        ${c.checks.map((x) => `
          <div class="check ${x.state}">
            <span class="check-mark ${x.state}" aria-label="${x.state === 'pass' ? '满足' : x.state === 'fail' ? '不满足' : '待确认'}">${mark[x.state]}</span>
            <div><div class="check-title">${esc(x.title)} <button class="cite" data-cite="${esc(x.policyId)}" type="button">依据</button></div>
            <div class="check-detail">${esc(x.detail)}</div></div>
          </div>`).join('')}
      </div>
      <div class="concl-foot"><span>比例达标不等于一定免税</span></div>`;
  }

  /* ---------------- 差距测算 ---------------- */
  function renderGap(res) {
    const u = res.unitLabel;
    if (res.isDataIncomplete) {
      $('costStructureViz').innerHTML = '';
      $('gapAnalysisBox').innerHTML = '<p class="note">请先在左侧填写内销价格和进口料件金额。</p>';
      $('sensitivitySimulator').innerHTML = '';
      return;
    }
    const n = (v) => Number(formatScaled(v, 4));
    const denom = res.ratio.judgeDenom;
    const imp = res.chainResult ? n(res.chainResult.mergedImport) : n(res.totals.totalImport);
    const dom = Math.max(0, n(denom) - imp);
    const hn = n(res.totals.hainanSelfDeduct);
    const sales = n(res.totals.salesPrice);
    const add = Math.max(0, sales - imp - dom - hn);
    const total = Math.max(sales, imp + dom + hn, 0.0001);
    const seg = (v, color, label) => {
      const w = (v / total) * 100;
      return w > 0 ? `<div class="stack-seg" style="width:${w.toFixed(2)}%;background:${color}" title="${label}">${w > 11 ? `${label} ${w.toFixed(0)}%` : ''}</div>` : '';
    };
    $('costStructureViz').innerHTML = `
      <div class="stack">
        <div class="stack-caption"><span>内销价格 ${money(res.totals.salesPrice, 2, u)} 的构成</span></div>
        <div class="stack-bar" role="img" aria-label="内销价格构成">
          ${seg(imp, '#12304A', '进口料件')}${seg(dom, '#5A7F99', '境内料件')}${seg(hn, '#1E7A4C', '海南自产')}${seg(add, '#0F7C7A', '增值')}
        </div>
        <div class="stack-legend">
          <span><i class="swatch" style="background:#12304A"></i>进口料件 ${money(toScaled(imp.toFixed(4)), 2)}</span>
          <span><i class="swatch" style="background:#5A7F99"></i>计入分母的境内料件 ${money(toScaled(dom.toFixed(4)), 2)}</span>
          ${hn > 0 ? `<span><i class="swatch" style="background:#1E7A4C"></i>海南自产（计入增值）${money(res.totals.hainanSelfDeduct, 2)}</span>` : ''}
          <span><i class="swatch" style="background:#0F7C7A"></i>其余增值 ${money(toScaled(add.toFixed(4)), 2)}</span>
        </div>
      </div>`;

    const g = res.gaps;
    if (res.ratio.effectiveQualified) {
      const margin = res.totals.salesPrice - g.minSalesNeeded;
      $('gapAnalysisBox').innerHTML = `
        <div class="gap-grid">
          <div class="gap-box"><div class="gap-label">达标所需最低内销价</div><div class="gap-val">${money(g.minSalesNeeded, 2)}<small>${u}</small></div><div class="gap-sub">当前高出 ${money(margin > 0n ? margin : 0n, 2, u)}</div></div>
          <div class="gap-box"><div class="gap-label">料件合计最高可到</div><div class="gap-val">${money(g.maxMatAllowed, 2)}<small>${u}</small></div><div class="gap-sub">料件涨价超过此数将不达标</div></div>
          <div class="gap-box em"><div class="gap-label">本批可免征进口关税</div><div class="gap-val" style="color:var(--sea)">${money(res.taxes.dutySaved, 2)}<small>${u}</small></div><div class="gap-sub">${res.verdict.status === 'PASS' ? '条件已确认' : '以其他条件满足为前提'}</div></div>
        </div>
        ${res.totals.hainanSelfDeduct > 0n ? `<p class="note pass">扣除海南自产货物 ${money(res.totals.hainanSelfDeduct, 2, u)} 后，增值率由 ${esc(res.ratio.withoutHainanPctStr)} 升至 ${esc(res.ratio.displayPctStr)}。</p>` : ''}`;
    } else {
      const upPct = res.totals.salesPrice > 0n ? formatScaled(Engine.divScaled(g.priceGap * 100n, res.totals.salesPrice), 2) : '0.00';
      const downPct = denom > 0n ? formatScaled(Engine.divScaled(g.matReductionNeeded * 100n, denom), 2) : '0.00';
      $('gapAnalysisBox').innerHTML = `
        <div class="gap-grid">
          <div class="gap-box em"><div class="gap-label">只提价：内销价至少提高</div><div class="gap-val">${money(g.priceGap, 4)}<small>${u}</small></div><div class="gap-sub">提到 ${money(g.minSalesNeeded, 4, u)}（+${upPct}%）</div></div>
          <div class="gap-box em"><div class="gap-label">只降料件：料件合计至少降低</div><div class="gap-val">${money(g.matReductionNeeded, 4)}<small>${u}</small></div><div class="gap-sub">降到 ${money(g.maxMatAllowed, 4, u)} 以下（−${downPct}%）</div></div>
          <div class="gap-box"><div class="gap-label">改用海南自产货物</div><div class="gap-val">${g.canSolveByHainanOnly ? money(g.hainanReplaceNeeded, 4) + '<small>' + u + '</small>' : '不足以单独达标'}</div><div class="gap-sub">${g.canSolveByHainanOnly ? '把等额境内料件换成经认定的海南自产货物' : `现有境内料件 ${money(res.totals.effectiveDomestic, 2, u)}，全部替换后仍需提价 ${money(g.remainingPriceGapAfterMaxHainan, 2, u)}`}</div></div>
        </div>
        <p class="note pend">以上是数学上的最小调整量。内销价格和料件价格须是真实成交价格，海关可依计税价格办法审核，不得为达标人为调价。</p>`;
    }
    renderSim(res);
  }

  function simValues(res) {
    const denom = res.ratio.judgeDenom;
    const simSales = res.totals.salesPrice * BigInt(1000 + state.simDeltaPct * 10) / 1000n;
    const simDenom = denom * BigInt(1000 + state.simMatDeltaPct * 10) / 1000n;
    const ok = simDenom > 0n && 10n * simSales >= 13n * simDenom;
    const r = simDenom > 0n ? Engine.divScaled(simSales - simDenom, simDenom) : 0n;
    return { simSales, simDenom, ok, r };
  }
  const fmtPct = (v) => `${v > 0 ? '+' : ''}${v}%`;

  function renderSim(res) {
    const el = $('sensitivitySimulator');
    if (!res || res.isDataIncomplete) { el.innerHTML = ''; return; }
    el.innerHTML = `
      <div class="sim">
        <div class="sim-head">
          <span>试算：同时调整价格和料件（不改动左侧数据）</span>
          <span><span id="simTag" class="tag"></span> <button id="btnResetSim" class="link-btn" type="button">复位</button></span>
        </div>
        <div class="slider-row"><span id="simSalesLbl"></span><input id="rngSimSales" type="range" min="-20" max="30" step="1" value="${state.simDeltaPct}" aria-label="内销价格调整幅度" /><span id="simSalesVal" class="val"></span></div>
        <div class="slider-row"><span id="simMatLbl"></span><input id="rngSimMat" type="range" min="-25" max="20" step="1" value="${state.simMatDeltaPct}" aria-label="料件合计调整幅度" /><span id="simMatVal" class="val"></span></div>
      </div>`;
    updateSim(res);
  }

  function updateSim(res) {
    if (!res || res.isDataIncomplete || !$('simTag')) return;
    const u = res.unitLabel;
    const v = simValues(res);
    const tag = $('simTag');
    tag.className = `tag ${v.ok ? 'tag-pass' : 'tag-fail'}`;
    tag.textContent = `试算增值率 ${pct(v.r)}，${v.ok ? '达标' : '未达标'}`;
    $('simSalesLbl').textContent = `内销价格 ${fmtPct(state.simDeltaPct)}`;
    $('simMatLbl').textContent = `料件合计 ${fmtPct(state.simMatDeltaPct)}`;
    $('simSalesVal').textContent = money(v.simSales, 2, u);
    $('simMatVal').textContent = money(v.simDenom, 2, u);
    $('rngSimSales').value = state.simDeltaPct;
    $('rngSimMat').value = state.simMatDeltaPct;
  }

  /* ---------------- 达标路径 ---------------- */
  function renderHainanPath(res) {
    const u = res.unitLabel;
    const el = $('hainanSelfOptimizerBody');
    let body;
    if (res.isDataIncomplete) {
      body = '<p class="path-desc">填写完整后显示。</p>';
    } else if (res.ratio.effectiveQualified) {
      body = res.totals.hainanSelfDeduct > 0n
        ? `<p class="path-desc">已扣除海南自产货物 ${money(res.totals.hainanSelfDeduct, 2, u)}，增值率提高 ${formatScaled((res.ratio.rawRatio - res.ratio.rawRatioWithoutHainan) * 100n, 2)} 个百分点。</p>`
        : '<p class="path-desc">当前已达标。原料涨价导致比例承压时，可考虑采购经认定的海南自产货物。</p>';
    } else if (res.gaps.canSolveByHainanOnly) {
      body = `<p class="path-desc">把境内料件中的 ${money(res.gaps.hainanReplaceNeeded, 4, u)} 改为采购经认定的海南自产货物，不调价即可达到 30%。</p>
        <button id="btnApplyHainanOptimize" class="btn btn-quiet btn-sm" type="button">按此方案试算</button>`;
    } else {
      body = `<p class="path-desc">现有境内料件 ${money(res.totals.effectiveDomestic, 2, u)} 不足以单独补足缺口；全部替换后内销价仍需提高 ${money(res.gaps.remainingPriceGapAfterMaxHainan, 2, u)}。</p>`;
    }
    el.innerHTML = `<div class="path-block"><div class="path-title">海南自产货物扣除 <button class="cite" data-cite="P-HN-34" type="button">琼府办34号</button></div>${body}</div>`;
  }

  function renderChainStatic() {
    const ch = state.scenario.chain;
    const u = unitOf();
    $('chainAccumulatorBody').innerHTML = `
      <div class="path-block">
        <div class="path-title">上下游累计计算 <button class="cite" data-cite="P-158-5" type="button">第五条</button></div>
        <p class="path-desc">适用于海关特殊监管区域、保税监管场所内企业及加工贸易企业保税进口的货物，在岛内经上下游不同备案企业加工的情形。</p>
        <label class="check-line"><input id="chkChainEnable" type="checkbox" ${ch.enabled ? 'checked' : ''} /><span>与上游备案企业累计计算</span></label>
        <div class="grid-3" style="margin-top:8px" ${ch.enabled ? '' : 'hidden'} id="chainInputs">
          <label class="field"><span class="field-label">上游进口料件（${u}）</span><input id="inpChainImp" class="input num" type="number" step="0.01" value="${esc(ch.upstreamImport || '0')}" /></label>
          <label class="field"><span class="field-label">上游境内料件（${u}）</span><input id="inpChainDom" class="input num" type="number" step="0.01" value="${esc(ch.upstreamDomestic || '0')}" /></label>
          <label class="field"><span class="field-label">上游结转给本企业价格</span><input id="inpChainTrans" class="input num" type="number" step="0.01" value="${esc(ch.upstreamTransfer || '0')}" /></label>
        </div>
        <div id="chainResultBox"></div>
      </div>`;
  }

  function renderChainResult(res) {
    const box = $('chainResultBox');
    if (!box) return;
    const cr = res.chainResult;
    if (!cr) {
      box.innerHTML = state.scenario.chain.enabled ? '' : '<p class="path-desc">可载入案例 D3 查看：两家企业单独计算均不足 30%，累计后达到 35%。</p>';
      return;
    }
    const st = (k, v, ok, note) => `<div class="chain-stage ${ok ? 'ok' : ''}"><div class="k">${k}</div><div class="v">${pct(v)}</div><div class="k">${note}</div></div>`;
    box.innerHTML = `
      <div class="chain-stages">
        ${st('上游企业单独', cr.upRatio, cr.upQualified, cr.upQualified ? '单独已达标' : '单独不足 30%')}
        ${st('本企业单独', cr.downSoloRatio, cr.downSoloQualified, cr.downSoloQualified ? '单独已达标' : '单独不足 30%')}
        ${st('累计计算', cr.mergedRatio, cr.mergedQualified, cr.mergedQualified ? '累计达到 30%' : '累计仍不足')}
      </div>
      <p class="note">累计分母 = 上游进口料件 + 上游境内料件 + 本企业自有料件，上游结转价不重复计入。由上游进口的料件请在“进口料件”中勾选“由上游企业进口”。</p>`;
  }

  function renderTeaser(res) {
    const el = $('benefitTeaser');
    const rc = res.routeComparison;
    const u = res.unitLabel;
    if (!rc.available) { el.innerHTML = '<p class="path-desc">填写完整后，可在“收益对比”中查看与内地加工相比的收益。</p>'; return; }
    const prem = res.verdict.status === 'PENDING' ? '（以待确认条件满足为前提）' : '';
    if (!rc.exemptIfConfirmed) {
      const potential = res.taxes.planB_PayOnMaterial.duty;
      const why = res.ratio.effectiveQualified ? '存在不予免税情形，海南加工与内地加工的关税负担相同。' : '未达 30% 时，海南加工后进入内地同样按进口料件缴纳关税，暂无关税收益。';
      el.innerHTML = `
        <div class="teaser">
          <div>
            <div class="teaser-k">${why}</div>
            <div class="teaser-k" style="margin-top:4px">若达到 30% 且满足其他条件，本批可免征进口关税</div>
            <div class="teaser-v">${money(potential, 2, u)}</div>
          </div>
          <button class="btn btn-quiet" data-goto="benefit" type="button">查看收益对比</button>
        </div>`;
      return;
    }
    el.innerHTML = `
      <div class="teaser">
        <div>
          <div class="teaser-k">与料件直接进内地加工相比，本批税后约多得${prem}</div>
          <div class="teaser-v">${signed(rc.totalAfterTaxGain, 2, u)}</div>
          <div class="teaser-k">其中关税收益（税前）${money(rc.dutySavingPretax, 2, u)}${rc.citHainanOn ? `；含 15% 所得税优惠 ${money(rc.citRateEffect, 2, u)}` : ''}</div>
        </div>
        <button class="btn btn-primary" data-goto="benefit" type="button">查看收益对比</button>
      </div>`;
  }

  function renderWorkbench(res) {
    renderVerdict(res);
    renderConclusions(res);
    renderGap(res);
    renderHainanPath(res);
    renderChainResult(res);
    renderTeaser(res);
  }

  window.QG.views.workbench = {
    renderCases, renderImportRows, renderDomesticRows, refreshDomesticExcl, renderConditions, setCondition,
    renderChainStatic, renderChainResult, renderSim, updateSim, renderWorkbench, hsNote, rulerSvg
  };
})();
