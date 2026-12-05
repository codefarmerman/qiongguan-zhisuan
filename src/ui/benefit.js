/**
 * 收益对比页：同一批货“在海南加工后内销” vs “料件直接进内地加工后销售”
 */
(function () {
  'use strict';
  const { esc, $, state, money, signed, pct } = window.QG;

  function renderBenefit(res) {
    const el = $('benefitBody');
    const u = res.unitLabel;
    document.querySelectorAll('.js-unit').forEach((n) => { n.textContent = u; });
    const rc = res.routeComparison;
    if (!rc.available) {
      el.innerHTML = '<div class="panel"><p class="note">资料不足，无法比较。请先在“测算与结论”中填写内销价格和进口料件。</p></div>';
      return;
    }
    const planA = state.taxBaseView === 'finished' ? res.taxes.planA_FinishedBase : res.taxes.planA_MaterialBase;
    const H = rc.hainan; const M = rc.mainland;
    const cell = (v) => `<td class="r">${money(v, 2)}</td>`;
    const diff = (h, m, invert) => {
      const d = invert ? m - h : h - m;
      return `<td class="r ${d > 0n ? 'pos' : (d < 0n ? 'neg' : '')}">${signed(d, 2)}</td>`;
    };
    const rate = (r) => pct(r, 0);
    const status = res.verdict.status;
    let premise = '';
    if (status === 'PENDING') premise = `<p class="note pend">以下按“其他条件满足、可免征进口关税”计算；目前仍有 ${res.compliance.pendingChecks.length} 项条件待确认：${esc(res.compliance.pendingChecks.map((c) => c.title).join('、'))}。</p>`;
    if (!rc.exemptIfConfirmed) premise = `<p class="note fail">当前${esc(window.QG.STATUS_META[status].short)}，海南路线进入内地时同样按进口料件缴纳关税（财关税〔2025〕12号第二条），两条路线关税相同。<button class="cite" data-cite="P-12-ALL" type="button">第二条</button></p>`;

    const headline = rc.exemptIfConfirmed
      ? `<div class="big">${signed(rc.totalAfterTaxGain, 2)}<small>${u}</small></div>
         <div class="cap">本批货在海南加工后卖到内地，比料件直接进内地加工后销售，税后利润多出的金额。${rc.citHainanOn ? '' : '未计入海南 15% 企业所得税优惠。'}</div>`
      : `<div class="big">${money(res.taxes.planB_PayOnMaterial.duty, 2)}<small>${u}</small></div>
         <div class="cap">达到 30% 并满足其他条件后，本批可免征的进口关税（税前）。当前尚不能享受，下表按现状计算，两条路线关税相同。</div>`;
    el.innerHTML = `
      <div class="panel">
        <div class="headline-gain">${headline}</div>
        ${premise}
        <div class="split" ${rc.exemptIfConfirmed ? '' : 'hidden'}>
          <div class="split-item"><div class="k">免征进口关税带来的收益（税前 ${money(rc.dutySavingPretax, 2, u)}，扣所得税后）</div><div class="v">${money(rc.dutyEffectAfterTax, 2, u)}</div></div>
          <div class="split-item"><div class="k">海南 ${esc(state.scenario.routeOptions.citRateHainan || '15')}% 企业所得税带来的收益</div><div class="v">${rc.citHainanOn ? money(rc.citRateEffect, 2, u) : '未计入'}</div></div>
        </div>
        <div class="table-wrap">
          <table class="tbl compare-tbl">
            <thead><tr><th>项目（${u}）</th><th class="r route">海南加工后内销</th><th class="r route">料件直接进内地加工</th><th class="r">海南多得</th></tr></thead>
            <tbody>
              <tr><td>内销收入</td>${cell(res.totals.salesPrice)}${cell(res.totals.salesPrice)}<td class="r muted">—</td></tr>
              <tr><td>进口料件（到岸价）${rc.chainScope ? '<div class="muted">累计计算：含上游企业</div>' : ''}</td>${cell(rc.importCost)}${cell(rc.importCost)}<td class="r muted">—</td></tr>
              <tr><td>境内采购料件（不含税）${rc.chainScope ? '<div class="muted">累计计算：含上游企业</div>' : ''}</td>${cell(rc.domesticCost)}${cell(rc.domesticCost)}<td class="r muted">—</td></tr>
              <tr><td>加工费用及其他成本</td>${cell(rc.otherCost)}${cell(rc.otherCost)}<td class="r muted">—</td></tr>
              <tr><td>进口关税<div class="muted">${rc.exemptIfConfirmed ? '海南：达标免征；内地：按料件征收' : '两条路线均按进口料件征收'}</div></td>${cell(H.duty)}${cell(M.duty)}${diff(H.duty, M.duty, true)}</tr>
              <tr><td>税前利润</td>${cell(H.pretax)}${cell(M.pretax)}${diff(H.pretax, M.pretax)}</tr>
              <tr><td>企业所得税<div class="muted">海南 ${rate(rc.citHainanRate)}，内地 ${rate(rc.citMainlandRate)}；亏损不计税</div></td>${cell(H.cit)}${cell(M.cit)}${diff(H.cit, M.cit, true)}</tr>
              <tr class="total"><td>税后利润</td>${cell(H.afterTax)}${cell(M.afterTax)}${diff(H.afterTax, M.afterTax)}</tr>
            </tbody>
          </table>
        </div>
        <h4 class="panel-title" style="font-size:15px;margin:16px 0 6px">不计入收益的进口环节税（一般纳税人可抵扣）</h4>
        <div class="table-wrap">
          <table class="tbl">
            <thead><tr><th>税种（${u}）</th><th class="r">海南加工后内销</th><th class="r">料件直接进内地加工</th><th>说明</th></tr></thead>
            <tbody>
              <tr><td>进口环节增值税</td>${cell(planA.vatTax)}${cell(rc.importVatMainland)}<td class="muted">海南路线按${state.taxBaseView === 'finished' ? '制成品内销价格' : '进口料件价格'}计算（口径待海关确认）。凭海关缴款书抵扣，影响现金流，不影响利润。</td></tr>
              <tr><td>进口环节消费税</td>${cell(planA.consTax)}${cell(rc.importConsMainland)}<td class="muted">非应税消费品为 0；应税消费品能否抵扣按消费税规定判断。</td></tr>
            </tbody>
          </table>
        </div>
        <ul class="assumptions">
          <li>两条路线的料件、加工费用、售价相同，只比较税负；不考虑运输、合运分运和资金成本。</li>
          <li>内地路线按料件以一般贸易进口并缴纳关税计算。若内地企业以加工贸易保税进口，制成品内销时同样需补缴料件关税，并可能加征缓税利息。</li>
          <li>海南 15% 企业所得税以注册在海南、实质性运营并符合鼓励类主营业务等条件为前提（财税〔2020〕31号、财税〔2025〕3号）。</li>
          <li>关税按海关总署令第 272 号从价计征，金额四舍五入至分。</li>
        </ul>
      </div>`;
  }

  window.QG.views.benefit = { renderBenefit };
})();
