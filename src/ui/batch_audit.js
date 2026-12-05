/**
 * 批量测算与核验底稿
 */
(function () {
  'use strict';
  const { KB, Engine, esc, $, state, money, signed, STATUS_META } = window.QG;
  const { evaluateScenario, evaluateBatchRows, formatScaled } = Engine;

  function evaluatedBatch() {
    return evaluateBatchRows(state.batchRows, KB);
  }

  function renderBatch() {
    const ev = evaluatedBatch();
    const pass = ev.filter((x) => x.result.verdict.status === 'PASS');
    const near = ev.filter((x) => x.isNearThreshold);
    const blocked = ev.filter((x) => ['COMPLIANCE_FAIL', 'BOTH_FAIL'].includes(x.result.verdict.status));
    const saved = pass.reduce((a, x) => a + x.result.taxes.dutySaved, 0n);
    const potential = near.reduce((a, x) => a + x.result.taxes.planB_PayOnMaterial.duty, 0n);
    $('batchKpiBar').innerHTML = `
      <div class="kpi"><div class="k">货票数</div><div class="v">${ev.length} 票</div><div class="s">可免关税 ${pass.length} 票</div></div>
      <div class="kpi"><div class="k">可免征进口关税合计</div><div class="v" style="color:var(--sea)">${money(saved, 2)} 万元</div><div class="s">仅统计条件均已确认的货票</div></div>
      <div class="kpi"><div class="k">临界货票（27%–30%）</div><div class="v" style="color:var(--pend)">${near.length} 票</div><div class="s">达标后可免关税 ${money(potential, 2)} 万元</div></div>
      <div class="kpi"><div class="k">存在不予免税情形</div><div class="v" style="color:var(--fail)">${blocked.length} 票</div><div class="s">微小加工或四类措施等</div></div>`;

    const rows = ev.filter((x) => {
      const s = x.result.verdict.status;
      if (state.batchFilter === 'PASS') return s === 'PASS';
      if (state.batchFilter === 'NEAR') return x.isNearThreshold;
      if (state.batchFilter === 'FAIL') return s !== 'PASS';
      return true;
    });
    $('batchTableContainer').innerHTML = `
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>货票号</th><th>制成品</th><th class="r">进口 / 境内 / 内销（万元）</th><th class="r">增值率</th><th>结论</th><th class="r">差额或可免关税（万元）</th><th class="no-print"></th></tr></thead>
        <tbody>${rows.map((x) => {
          const r = x.result; const s = r.verdict.status; const meta = STATUS_META[s];
          const label = x.isNearThreshold ? '临界未达标' : meta.short;
          const right = s === 'INCOMPLETE' ? `<span class="muted">${esc(r.inputErrors && r.inputErrors.length ? '数据有误' : '资料不全')}</span>`
            : s === 'PASS' ? `<span class="pos">可免 ${formatScaled(r.taxes.dutySaved, 2)}</span>`
            : (!r.ratio.qualified ? `差 ${formatScaled(r.gaps.priceGap, 4)}（提价）` : (s === 'PENDING' ? `待确认后可免 ${formatScaled(r.taxes.dutySaved, 2)}` : '不适用'));
          return `<tr>
            <td><strong>${esc(x.ticketNo)}</strong></td>
            <td>${esc(x.product)}<div class="muted">编码 ${esc(x.hsCode)}</div></td>
            <td class="r">${formatScaled(r.totals.totalImport, 2)} / ${formatScaled(r.totals.effectiveDomestic, 2)} / ${formatScaled(r.totals.salesPrice, 2)}</td>
            <td class="r"><strong>${esc(r.ratio.displayPctStr)}</strong><div class="muted">${esc(r.ratio.rawRatioPctStr)}</div></td>
            <td><span class="tag ${x.isNearThreshold ? 'tag-pend' : meta.tag}">${esc(label)}</span></td>
            <td class="r">${right}</td>
            <td class="no-print"><button class="btn btn-quiet btn-sm btn-load-batch-row" data-ticket="${esc(x.ticketNo)}" type="button">载入</button></td>
          </tr>`;
        }).join('')}</tbody></table></div>`;
  }

  function renderAudit(res) {
    const rows = ['P1', 'P2', 'P3', 'P4'].map((id) => {
      const sc = KB.presetScenarios.find((s) => s.id === id);
      return { sc, r: evaluateScenario(sc, KB) };
    });
    const expect = { P1: '40.4494%', P2: '30.0000%', P3: '29.9719%', P4: '23.1527%' };
    $('officialVerificationMatrix').innerHTML = `
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>编号</th><th class="r">料件 / 内销（万元）</th><th class="r">精确增值率</th><th>判定</th><th class="r">提价缺口</th><th>与练习表一致</th></tr></thead>
        <tbody>${rows.map(({ sc, r }) => `<tr>
          <td><strong>${esc(sc.id)}</strong></td>
          <td class="r">${formatScaled(r.totals.effectiveDenom, 2)} / ${formatScaled(r.totals.salesPrice, 2)}</td>
          <td class="r">${esc(r.ratio.rawRatioPctStr)}</td>
          <td><span class="tag ${r.ratio.qualified ? 'tag-pass' : 'tag-fail'}">${r.ratio.qualified ? '达标' : '不达标'}</span></td>
          <td class="r">${formatScaled(r.gaps.priceGap, 4)}</td>
          <td>${r.ratio.rawRatioPctStr === expect[sc.id] ? '<span class="tag tag-pass">一致</span>' : '<span class="tag tag-fail">不一致</span>'}</td>
        </tr>`).join('')}</tbody></table></div>
      <p class="note">P2 恰为 30.0000%，判达标；P3 为 29.9719%，判不达标，提价缺口正好 0.01 万元。</p>`;

    $('officialStatsPanel').innerHTML = `
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>截至</th><th>口径</th><th class="r">数值</th><th>来源</th></tr></thead>
        <tbody>${KB.officialStats.map((s) => `<tr><td>${esc(s['统计截止'])}</td><td>${esc(s['口径'])}</td><td class="r"><strong>${esc(s['数值'])}</strong></td><td class="muted">${esc(s['来源'])}</td></tr>`).join('')}</tbody>
      </table></div>`;

    renderReport(res);
  }

  function renderReport(res) {
    const sc = state.scenario;
    const u = res.unitLabel;
    const rc = res.routeComparison;
    const meta = STATUS_META[res.verdict.status];
    const now = new Date().toLocaleString('zh-CN', { hour12: false });
    const stateText = { pass: '满足', fail: '不满足', pending: '待确认' };
    $('auditReportContent').innerHTML = `
      <div class="report">
        <div class="report-head">
          <div>
            <div class="report-title">海南自贸港加工增值免关税测算底稿</div>
            <div class="report-meta">琼关智算（T001 · 登岛海霸王）｜ 生成时间 ${esc(now)}</div>
          </div>
          <span class="tag ${meta.tag}">${esc(meta.short)}</span>
        </div>
        <div class="grid-2">
          <p><strong>企业：</strong>${esc(sc.companyName || '未填写')}</p>
          <p><strong>制成品：</strong>${esc(sc.productName || '未填写')}</p>
        </div>
        <div class="report-sec">一、加工增值率</div>
        <div class="ledger">
          <div class="ledger-row"><span>内销价格</span><strong>${money(res.totals.salesPrice, 2, u)}</strong></div>
          <div class="ledger-row"><span>进口料件</span><strong>${money(res.chainResult ? res.chainResult.mergedImport : res.totals.totalImport, 2, u)}</strong></div>
          <div class="ledger-row"><span>境内采购料件（不含税，已扣除海南自产 ${money(res.totals.hainanSelfDeduct, 2, u)}）</span><strong>${money(res.ratio.judgeDenom - (res.chainResult ? res.chainResult.mergedImport : res.totals.totalImport), 2, u)}</strong></div>
          <div class="ledger-row total"><span>加工增值率（精确值）</span><strong>${res.isDataIncomplete ? '资料不足' : `${esc(res.ratio.effectiveRawPctStr)}，${res.ratio.effectiveQualified ? '达到' : '未达到'} 30%`}</strong></div>
        </div>
        ${!res.isDataIncomplete && !res.ratio.effectiveQualified ? `<p class="note">差距：内销价至少提高 ${money(res.gaps.priceGap, 4, u)}，或料件合计至少降低 ${money(res.gaps.matReductionNeeded, 4, u)}。</p>` : ''}
        <div class="report-sec">二、其他免税条件</div>
        <div class="table-wrap"><table class="tbl"><tbody>
          ${res.compliance.checks.map((c) => `<tr><td style="width:200px">${esc(c.title)}</td><td style="width:80px">${stateText[c.state]}</td><td class="muted">${esc(c.detail)}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="report-sec">三、结论与收益</div>
        <p><strong>${esc(res.verdict.title)}。</strong>${esc(res.verdict.summary)}</p>
        ${rc.available ? `<div class="ledger" style="margin-top:8px">
          <div class="ledger-row"><span>可免征进口关税（税前）</span><strong>${money(rc.dutySavingPretax, 2, u)}</strong></div>
          <div class="ledger-row"><span>其中扣所得税后</span><strong>${money(rc.dutyEffectAfterTax, 2, u)}</strong></div>
          ${rc.citHainanOn ? `<div class="ledger-row"><span>海南 15% 企业所得税带来的收益</span><strong>${money(rc.citRateEffect, 2, u)}</strong></div>` : ''}
          <div class="ledger-row total"><span>与料件直接进内地加工相比，税后多得</span><strong>${signed(rc.totalAfterTaxGain, 2, u)}</strong></div>
        </div>` : ''}
        <div class="report-foot">
          依据：海关总署公告 2025 年第 158 号；财关税〔2025〕12 号、13 号；海口海关公告〔2025〕6 号；琼府办〔2025〕34 号；海关总署令第 272 号、第 273 号；财税〔2020〕31 号、财税〔2025〕3 号。<br/>
          说明：演示数据为虚构或取自官方练习表；进口环节增值税、消费税计税基础等事项待海关书面确认（见缺口 G-009、G-001）。本底稿仅供测算练习，不构成报关、审价或税务意见，以海关核定为准。
        </div>
      </div>`;
  }

  window.QG.views.batchAudit = { renderBatch, renderAudit, evaluatedBatch };
})();
