/**
 * 办理清单与政策依据：行动清单、征税清单查询、条文库、待确认口径、条文弹窗
 */
(function () {
  'use strict';
  const { KB, Engine, esc, $, policyMap } = window.QG;

  function renderChecklist(res) {
    $('actionChecklistBody').innerHTML = `
      <div class="steps">
        ${res.actionChecklist.map((st) => `
          <div class="step ${esc(st.status)}">
            <div class="step-no">${esc(st.step)}</div>
            <div>
              <div class="step-head">
                <span class="step-phase">${esc(st.phase)}</span>
                <span class="step-owner">${esc(st.owner)} <button class="cite" data-cite="${esc(st.policyId)}" type="button">依据</button></span>
              </div>
              <div class="step-action">${esc(st.action)}</div>
            </div>
          </div>`).join('')}
      </div>
      <p class="note">二线口岸：${esc(KB.secondLinePorts.map((p) => p.name).join('、'))}。单一窗口热线 95198，海关热线 12360。</p>`;
  }

  function applyButton(hs, name, duty, vat, cons) {
    return `<button class="btn btn-quiet btn-sm btn-apply-hs" data-hs="${esc(hs)}" data-name="${esc(name)}" data-duty="${esc(duty)}" data-vat="${esc(vat)}" data-cons="${esc(cons)}" type="button">带入测算</button>`;
  }

  function renderHsSearch(query) {
    const box = $('hsSearchResults');
    const q = String(query || '').trim();
    if (!q) {
      box.innerHTML = `
        <p class="panel-desc">示例商品（2026 年税则样本）：</p>
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>编码</th><th>商品</th><th class="r">关税 / 增值税 / 消费税</th><th>一线</th><th></th></tr></thead>
          <tbody>${KB.tariff2026Samples.slice(0, 7).map((it) => `
            <tr><td>${esc(it.hs_code_10)}</td><td>${esc(it.goods_name)}</td>
            <td class="r">${esc(it.mfn_rate)} / ${esc(it.vat_rate)} / ${esc(it.consumption_tax_rate)}</td>
            <td>${it.taxable_list_13_status.includes('不在') ? '<span class="tag tag-pass">清单外</span>' : '<span class="tag tag-pend">清单内</span>'}</td>
            <td>${applyButton(it.hs_code_10, it.goods_name, it.mfn_rate.replace('%', ''), it.vat_rate.replace('%', ''), it.consumption_tax_rate.replace('%', ''))}</td></tr>`).join('')}
          </tbody></table></div>`;
      return;
    }
    const f = Engine.searchTariffCatalog(q, KB);
    const parts = [];
    if (f.quotaWarning) parts.push(`<p class="note fail">编码提示涉及四类措施：${esc(f.quotaWarning)}。此类货物不适用加工增值免关税。</p>`);
    if (f.exactMatch) parts.push(`<p class="note pend">${esc(f.exactMatch.hs8)} 在征税清单第 ${esc(f.exactMatch.seq)} 项（${esc(f.exactMatch.name)}，参考税率 ${esc(f.exactMatch.mfnRate)}%）：一线进口照章征税。</p>`);
    else if (f.hs8 && f.hs8.length === 8) parts.push(`<p class="note pass">${esc(f.hs8)} 不在征税清单内：享惠主体一线进口可享“零关税”。申报时仍应复核贸易救济措施。</p>`);
    if (f.listMatches.length) {
      parts.push(`<div class="table-wrap" style="max-height:300px;overflow-y:auto"><table class="tbl">
        <thead><tr><th>序号</th><th>8 位编码</th><th>商品</th><th class="r">税率 %</th><th></th></tr></thead>
        <tbody>${f.listMatches.map((r) => `<tr><td>${esc(r.seq)}</td><td>${esc(r.hs8)}</td><td>${esc(r.name)}</td><td class="r">${esc(r.mfnRate)}</td>
          <td>${applyButton(r.hs8, r.name, String(r.mfnRate).replace(/[^\d.]/g, '') || '0', '13', '0')}</td></tr>`).join('')}</tbody></table></div>`);
    } else if (!f.sampleMatches.length && !(f.hs8 && f.hs8.length === 8)) {
      parts.push(`<p class="note">征税清单中没有找到“${esc(q)}”。如输入的是 8 位编码，可能属于清单外商品。</p>`);
    }
    box.innerHTML = parts.join('');
  }

  function renderPolicyLibrary(filter) {
    const q = String(filter || '').trim().toLowerCase();
    const list = KB.policyArticles.filter((a) => !q || `${a.docNo} ${a.article} ${a.title} ${a.tag} ${a.summary} ${(a.keywords || []).join(' ')}`.toLowerCase().includes(q));
    $('policyLibraryGrid').innerHTML = list.length ? list.map((a) => `
      <article class="policy-card">
        <div class="doc">${esc(a.docNo)} · ${esc(a.article)}</div>
        <div class="ttl">${esc(a.title)}</div>
        <div class="sum">${esc(a.summary)}</div>
        <div class="meta"><span>施行 ${esc(a.effectiveDate)}</span><span>${esc(a.confidence)}</span></div>
      </article>`).join('') : '<p class="note">没有匹配的条文。</p>';
  }

  // 面向使用者的口径说明（据资料包缺口台账 08_缺口冲突与复核清单.csv 整理，仅列与本题相关的事项）
  const GAP_VIEW = {
    'G-009': ['达标后进口环节增值税、消费税以进口料件还是制成品内销价格为计税基础', '默认按进口料件，并提供制成品口径对照；该税对一般纳税人可抵扣，不影响关税收益结论', '海口海关关税部门 / 12360'],
    'G-001': ['署税函〔2025〕81号未公开，加工增值不足 30% 的“零关税”货物及制成品补税细节无法核对', '按财关税〔2025〕12号第二条“按进口料件补缴”计算', '海口海关 / 12360'],
    'G-004': ['公告未规定增值率的舍入规则', '按官方练习表 P3 指引，以未舍入精确值与 30% 比较，显示保留两位小数', '海口海关 / 12360'],
    'G-005': ['“零关税”货物二线补税是否计缓税利息', '未计入缓税利息', '海口海关 / 12360'],
    'G-008': ['多批料件混用、分批内销时的成本分摊方法', '未建模；按单批测算，混用情形需另行明确分摊假设', '海口海关加工贸易及保税监管部门']
  };
  function renderGaps() {
    const gaps = KB.knownGaps.filter((g) => GAP_VIEW[g['缺口编号']]);
    $('knownGapsTableBody').innerHTML = `
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>编号</th><th>尚未确认的事项</th><th>本工具的处理</th><th>核实渠道</th></tr></thead>
        <tbody>${Object.keys(GAP_VIEW).filter((id) => gaps.some((g) => g['缺口编号'] === id)).map((id) => {
          const [what, how, who] = GAP_VIEW[id];
          return `<tr><td><strong>${esc(id)}</strong></td><td>${esc(what)}</td><td>${esc(how)}</td><td class="muted">${esc(who)}</td></tr>`;
        }).join('')}</tbody></table></div>`;
    return;
    $('knownGapsTableBody').innerHTML = `
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>编号</th><th>事项</th><th>影响</th><th>处理方式 / 核实渠道</th><th>状态</th></tr></thead>
        <tbody>${KB.knownGaps.map((g) => `
          <tr><td><strong>${esc(g['缺口编号'])}</strong></td>
          <td style="min-width:260px">${esc(g['涉及事项与无法确认的具体事实'])}</td>
          <td>${esc(g['影响的模块与规则'])}</td>
          <td style="min-width:240px">${esc(g['要问的问题或人工补救步骤'])}</td>
          <td><span class="tag ${g['状态'].includes('解决') ? 'tag-pass' : 'tag-pend'}">${esc(g['状态'])}</span></td></tr>`).join('')}
        </tbody></table></div>`;
  }

  let lastFocus = null;
  function openCitation(id) {
    const a = policyMap[id];
    if (!a) return;
    lastFocus = document.activeElement;
    $('citeModalTitle').textContent = `${a.docNo} ${a.article}`;
    $('citeModalSub').textContent = `施行日期 ${a.effectiveDate} ｜ ${a.confidence}`;
    $('citeModalBody').innerHTML = `<h4>${esc(a.title)}</h4><div class="quote">${esc(a.summary)}</div><p class="field-help">资料编号 ${esc(a.sourceId)}。条文为要点归纳，以官方原文为准。</p>`;
    $('modalBackdrop').classList.add('open');
    const m = $('citationModal');
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
    $('btnCloseModal').focus();
  }
  function closeCitation() {
    $('modalBackdrop').classList.remove('open');
    $('citationModal').classList.remove('open');
    $('citationModal').setAttribute('aria-hidden', 'true');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  window.QG.views.reference = { renderChecklist, renderHsSearch, renderPolicyLibrary, renderGaps, openCitation, closeCitation };
})();
