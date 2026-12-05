/**
 * 主控：重算、视图切换、事件绑定、政策助手、初始化
 */
(function () {
  'use strict';
  const QG = window.QG;
  const { KB, Engine, AI, esc, clone, $, state, showToast, blankScenario, ensureDefaults } = QG;
  const W = () => QG.views.workbench;
  const B = () => QG.views.benefit;
  const R = () => QG.views.reference;
  const BA = () => QG.views.batchAudit;

  /* ---------------- 重算 ---------------- */
  let pending = null;
  function recalc() {
    const res = Engine.evaluateScenario(state.scenario, KB);
    state.evalResult = res;
    W().renderWorkbench(res);
    B().renderBenefit(res);
    R().renderChecklist(res);
    BA().renderAudit(res);
    if (QG.views.agent) QG.views.agent.renderLive(res);
  }
  function recalcSoon() {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(recalc);
  }
  function markCustom() {
    if (state.activeScenarioId !== 'CUSTOM') {
      state.activeScenarioId = 'CUSTOM';
      W().renderCases();
    }
  }

  /* ---------------- 表单同步 ---------------- */
  function syncForm() {
    const sc = state.scenario;
    $('inpCompanyName').value = sc.companyName || '';
    $('inpProductName').value = sc.productName || '';
    $('selIndustry').value = sc.industryCode || 'TBD-00';
    $('selUnitMode').value = sc.unitMode || 'wan';
    $('inpFxRate').value = sc.fxRate || '1';
    $('inpFinishedVat').value = sc.finishedVatRate || '13';
    $('inpSalesPrice').value = sc.salesPrice !== undefined ? sc.salesPrice : '';
    $('inpFinishedCons').value = sc.finishedConsRate || '0';
    $('lblSalesUnit').textContent = sc.unitMode === 'yuan' ? '元' : '万元';
    const ro = sc.routeOptions;
    $('inpOtherCost').value = ro.otherCost;
    $('inpCitMainland').value = ro.citRateMainland;
    $('inpCitHainan').value = ro.citRateHainan;
    $('chkCitHainan').checked = Boolean(ro.citHainanOn);
    W().renderImportRows();
    W().renderDomesticRows();
    W().renderConditions();
    W().renderChainStatic();
    W().renderCases();
  }

  function loadScenario(id, silent) {
    const found = KB.presetScenarios.find((s) => s.id === id) || KB.presetScenarios[0];
    state.activeScenarioId = found.id;
    state.scenario = ensureDefaults(clone(found));
    state.simDeltaPct = 0;
    state.simMatDeltaPct = 0;
    state.lastStatus = null;
    if (!silent) state.liveOn = true;
    syncForm();
    recalc();
  }

  function loadCustom(sc, toastMsg) {
    state.liveOn = true;
    state.activeScenarioId = 'CUSTOM';
    state.scenario = ensureDefaults(sc);
    state.simDeltaPct = 0;
    state.simMatDeltaPct = 0;
    syncForm();
    recalc();
    switchView('workbench');
    if (toastMsg) showToast(toastMsg);
  }

  /* ---------------- 视图 ---------------- */
  function switchView(name) {
    state.activeView = name;
    document.documentElement.dataset.view = name;
    document.querySelectorAll('.tab').forEach((t) => {
      const on = t.dataset.view === name;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', String(on));
    });
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
    if (name === 'batch') BA().renderBatch();
    window.scrollTo({ top: 0 });
  }

  /** 从普通境内料件中按顺序拆出等额金额，标记为经认定的海南自产货物 */
  function applyHainanReplace(res) {
    const need = res.gaps.hainanReplaceNeeded + Engine.toScaled('0.0001');
    const sc = state.scenario;
    let left = need;
    const out = [];
    sc.domesticItems.forEach((it) => {
      if (it.isHainanSelfProduced || left <= 0n) { out.push(it); return; }
      const amt = Engine.toScaled(it.amount || '0');
      const excl = it.isTaxIncluded ? Engine.divScaled(amt, Engine.SCALE + Engine.divScaled(Engine.toScaled(it.vatRate || '13'), 100n * Engine.SCALE)) : amt;
      const take = excl < left ? excl : left;
      left -= take;
      const rest = excl - take;
      if (rest > 0n) out.push({ ...it, amount: Engine.formatScaled(rest, 4), isTaxIncluded: false });
      out.push({ name: `${it.name || '境内料件'}（改为海南自产货物）`, amount: Engine.formatScaled(take, 4), isTaxIncluded: false, vatRate: it.vatRate, isHainanSelfProduced: true });
    });
    sc.domesticItems = out;
  }

  /* ---------------- 下载 ---------------- */
  function download(filename, content) {
    const blob = new Blob(['﻿' + content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }
  const csvCell = (v) => `"${String(v).replace(/"/g, '""')}"`;

  /* ---------------- 大模型设置 ---------------- */
  function refreshAiStatus() {
    const cfg = AI.loadConfig();
    const on = AI.hasApiKey();
    $('aiBaseUrl').value = cfg.baseUrl;
    $('aiModel').value = cfg.model;
    $('aiApiKey').value = cfg.apiKey;
    ['aiStatusDot', 'llmDot'].forEach((id) => { const d = $(id); if (d) d.classList.toggle('ai-on', on); });
    $('aiStatusLabel').textContent = on ? `已接入 ${AI.modelLabel()}` : '离线模式';
    $('llmLabel').textContent = on ? `已接入 ${AI.modelLabel()}` : '接入大模型';
    const pill = $('cfgModePill');
    pill.className = `tag ${on ? 'tag-pass' : 'tag-neutral'}`;
    pill.textContent = on ? `已接入 ${AI.modelLabel()}` : '离线';
  }
  function openDrawer() {
    $('drawerBackdrop').classList.add('open');
    $('aiDrawer').classList.add('open');
    $('aiDrawer').setAttribute('aria-hidden', 'false');
    $('aiApiKey').focus();
  }
  function closeDrawer() {
    $('drawerBackdrop').classList.remove('open');
    $('aiDrawer').classList.remove('open');
    $('aiDrawer').setAttribute('aria-hidden', 'true');
  }

  /* ---------------- 事件 ---------------- */
  function bind() {
    document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => switchView(t.dataset.view)));

    $('scenarioChips').addEventListener('click', (e) => {
      const b = e.target.closest('.case-btn');
      if (b) loadScenario(b.dataset.scenarioId);
    });
    $('btnBlankCase').addEventListener('click', () => loadCustom(blankScenario(), '已新建空白测算，其他条件默认为“待确认”'));

    // 全局：条文、跳转、带入编码
    document.body.addEventListener('click', (e) => {
      const cite = e.target.closest('[data-cite]');
      if (cite) { e.preventDefault(); R().openCitation(cite.dataset.cite); return; }
      const go = e.target.closest('[data-goto]');
      if (go) { switchView(go.dataset.goto); return; }
      const hsBtn = e.target.closest('.btn-apply-hs');
      if (hsBtn) {
        const items = state.scenario.importItems;
        if (!items.length) items.push({ name: '', hsCode: '', amount: '', dutyRate: '0', vatRate: '13', consRate: '0' });
        Object.assign(items[0], { hsCode: hsBtn.dataset.hs, name: hsBtn.dataset.name, dutyRate: hsBtn.dataset.duty || '0', vatRate: hsBtn.dataset.vat || '13', consRate: hsBtn.dataset.cons || '0' });
        markCustom();
        W().renderImportRows();
        recalc();
        switchView('workbench');
        showToast(`已带入第 1 条进口料件：${hsBtn.dataset.name}`);
      }
    });

    // 基本字段
    const bindInput = (id, setter) => $(id).addEventListener('input', (e) => { setter(e.target.value); markCustom(); recalcSoon(); });
    bindInput('inpCompanyName', (v) => { state.scenario.companyName = v; });
    bindInput('inpProductName', (v) => { state.scenario.productName = v; });
    bindInput('inpFxRate', (v) => { state.scenario.fxRate = v; });
    bindInput('inpFinishedVat', (v) => { state.scenario.finishedVatRate = v; });
    bindInput('inpSalesPrice', (v) => { state.scenario.salesPrice = v; state.scenario.compliance.isInfoComplete = v !== ''; });
    bindInput('inpFinishedCons', (v) => { state.scenario.finishedConsRate = v; });

    $('selIndustry').addEventListener('change', (e) => {
      const v = e.target.value;
      state.scenario.industryCode = v;
      state.scenario.compliance.isEncouraged = v === 'NON-ENC-00' ? false : (v === 'TBD-00' ? null : true);
      markCustom();
      W().renderConditions();
      recalc();
    });
    $('selUnitMode').addEventListener('change', (e) => {
      state.scenario.unitMode = e.target.value;
      $('lblSalesUnit').textContent = e.target.value === 'yuan' ? '元' : '万元';
      W().renderImportRows(); W().renderDomesticRows(); W().renderChainStatic();
      recalc();
    });

    // 其他条件（三态）
    $('conditionRows').addEventListener('click', (e) => {
      const b = e.target.closest('[data-cond]');
      if (!b) return;
      W().setCondition(b.dataset.cond, b.dataset.val);
      markCustom();
      W().renderConditions();
      recalc();
    });
    $('conditionRows').addEventListener('change', (e) => {
      if (e.target.id === 'chkAeo') { state.scenario.compliance.isAeo = e.target.checked; markCustom(); recalc(); }
    });

    // 进口料件
    $('btnAddImport').addEventListener('click', () => {
      state.scenario.importItems.push({ name: '', hsCode: '', amount: '', dutyRate: '', vatRate: '13', consRate: '0' });
      markCustom(); W().renderImportRows(); recalc();
      const last = document.querySelector('#importItemsList .row-card:last-child .imp-field');
      if (last) last.focus();
    });
    $('importItemsList').addEventListener('input', (e) => {
      const el = e.target.closest('.imp-field');
      if (!el) return;
      const i = Number(el.dataset.idx); const key = el.dataset.key;
      const it = state.scenario.importItems[i];
      it[key] = el.value;
      if (key === 'hsCode') {
        const digits = el.value.replace(/\D/g, '');
        if (digits.length >= 8) {
          const hit = Engine.searchTariffCatalog(el.value, KB);
          if (hit.exactMatch && /^\d+(\.\d+)?$/.test(String(hit.exactMatch.mfnRate)) && !it.dutyRate) {
            it.dutyRate = String(hit.exactMatch.mfnRate);
            const dutyInput = el.closest('.row-card').querySelector('[data-key="dutyRate"]');
            if (dutyInput) dutyInput.value = it.dutyRate;
          }
        }
        const note = document.querySelector(`.js-hs-note[data-idx="${i}"]`);
        if (note) note.innerHTML = W().hsNote(it);
      }
      markCustom(); recalcSoon();
    });
    $('importItemsList').addEventListener('change', (e) => {
      const el = e.target.closest('.imp-chk');
      if (!el) return;
      state.scenario.importItems[Number(el.dataset.idx)].fromUpstream = el.checked;
      markCustom(); recalc();
    });
    $('importItemsList').addEventListener('click', (e) => {
      const b = e.target.closest('.btn-del-imp');
      if (!b) return;
      state.scenario.importItems.splice(Number(b.dataset.idx), 1);
      markCustom(); W().renderImportRows(); recalc();
    });

    // 境内料件
    $('btnAddDomestic').addEventListener('click', () => {
      state.scenario.domesticItems.push({ name: '', amount: '', isTaxIncluded: false, vatRate: '13', isHainanSelfProduced: false });
      markCustom(); W().renderDomesticRows(); recalc();
      const last = document.querySelector('#domesticItemsList .row-card:last-child .dom-field');
      if (last) last.focus();
    });
    const onDom = (e) => {
      const el = e.target;
      const i = Number(el.dataset.idx); const key = el.dataset.key;
      if (Number.isNaN(i) || !key) return;
      const it = state.scenario.domesticItems[i];
      if (el.classList.contains('dom-chk')) {
        it[key] = el.checked;
        el.closest('.row-card').classList.toggle('hainan', el.checked);
      } else if (key === 'isTaxIncluded') {
        it[key] = el.value === 'true';
      } else if (el.classList.contains('dom-field')) {
        it[key] = el.value;
      } else return;
      W().refreshDomesticExcl();
      markCustom(); recalcSoon();
    };
    $('domesticItemsList').addEventListener('input', onDom);
    $('domesticItemsList').addEventListener('change', onDom);
    $('domesticItemsList').addEventListener('click', (e) => {
      const b = e.target.closest('.btn-del-dom');
      if (!b) return;
      state.scenario.domesticItems.splice(Number(b.dataset.idx), 1);
      markCustom(); W().renderDomesticRows(); recalc();
    });

    // 试算滑块（只重绘试算区）
    $('sensitivitySimulator').addEventListener('input', (e) => {
      if (e.target.id === 'rngSimSales') state.simDeltaPct = Number(e.target.value);
      else if (e.target.id === 'rngSimMat') state.simMatDeltaPct = Number(e.target.value);
      else return;
      W().updateSim(state.evalResult);
    });
    $('sensitivitySimulator').addEventListener('click', (e) => {
      if (e.target.id === 'btnResetSim') { state.simDeltaPct = 0; state.simMatDeltaPct = 0; W().updateSim(state.evalResult); }
    });

    // 达标路径
    $('hainanSelfOptimizerBody').addEventListener('click', (e) => {
      if (e.target.id !== 'btnApplyHainanOptimize') return;
      applyHainanReplace(state.evalResult);
      markCustom(); W().renderDomesticRows(); recalc();
      showToast('已按海南自产替代方案试算');
    });
    $('chainAccumulatorBody').addEventListener('change', (e) => {
      if (e.target.id !== 'chkChainEnable') return;
      state.scenario.chain.enabled = e.target.checked;
      $('chainInputs').hidden = !e.target.checked;
      markCustom(); W().renderImportRows(); recalc();
    });
    $('chainAccumulatorBody').addEventListener('input', (e) => {
      const map = { inpChainImp: 'upstreamImport', inpChainDom: 'upstreamDomestic', inpChainTrans: 'upstreamTransfer' };
      const k = map[e.target.id];
      if (!k) return;
      state.scenario.chain[k] = e.target.value;
      markCustom(); recalcSoon();
    });

    // 收益对比假设
    const ro = () => state.scenario.routeOptions;
    $('inpOtherCost').addEventListener('input', (e) => { ro().otherCost = e.target.value || '0'; recalcSoon(); });
    $('inpCitMainland').addEventListener('input', (e) => { ro().citRateMainland = e.target.value || '0'; recalcSoon(); });
    $('inpCitHainan').addEventListener('input', (e) => { ro().citRateHainan = e.target.value || '0'; recalcSoon(); });
    $('chkCitHainan').addEventListener('change', (e) => { ro().citHainanOn = e.target.checked; recalc(); });
    document.querySelectorAll('[data-taxbase]').forEach((b) => b.addEventListener('click', () => {
      state.taxBaseView = b.dataset.taxbase;
      document.querySelectorAll('[data-taxbase]').forEach((x) => {
        const on = x === b; x.classList.toggle('active', on); x.setAttribute('aria-checked', String(on));
      });
      B().renderBenefit(state.evalResult);
    }));

    // 清单查询与条文筛选
    $('inpHsSearch').addEventListener('input', (e) => R().renderHsSearch(e.target.value));
    $('btnClearHsSearch').addEventListener('click', () => { $('inpHsSearch').value = ''; R().renderHsSearch(''); });
    $('inpPolicyFilter').addEventListener('input', (e) => R().renderPolicyLibrary(e.target.value));

    // 批量
    document.querySelectorAll('.batch-filter').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll('.batch-filter').forEach((x) => x.classList.toggle('active', x === b));
      state.batchFilter = b.dataset.filter;
      BA().renderBatch();
    }));
    $('batchTableContainer').addEventListener('click', (e) => {
      const b = e.target.closest('.btn-load-batch-row');
      if (!b) return;
      const hit = BA().evaluatedBatch().find((x) => x.ticketNo === b.dataset.ticket);
      if (!hit) return;
      const c = hit.scenario.compliance;
      loadCustom({
        ...clone(hit.scenario),
        companyName: `批量货票 ${hit.ticketNo}（虚构数据）`,
        productName: hit.product,
        industryCode: c.isEncouraged === false ? 'NON-ENC-00' : (c.isEncouraged === true ? 'HN-AGR-01' : 'TBD-00')
      }, `已载入货票 ${hit.ticketNo}`);
    });
    const tplHeaders = ['ticketNo', 'product', 'hsCode', 'importMat', 'domesticMat', 'hainanSelf', 'salesPrice', 'dutyRate', 'vatRate', 'consRate', 'encouraged', 'filed', 'substantial', 'fourMeasures'];
    $('btnDownloadBatchTpl').addEventListener('click', () => {
      const lines = [tplHeaders.join(',')].concat(KB.batchSampleRows.map((r) => tplHeaders.map((h) => csvCell(r[h] === undefined ? '' : r[h])).join(',')));
      download('加工增值批量测算模板（虚构数据）.csv', lines.join('\n'));
      showToast('已下载模板。条件列填“是”“否”，留空按待确认处理');
    });
    $('btnExportBatchResult').addEventListener('click', () => {
      const ev = BA().evaluatedBatch();
      const head = ['货票号', '制成品', '商品编码', '进口料件(万元)', '境内料件(万元)', '内销价格(万元)', '精确增值率', '比例达标', '结论', '提价缺口(万元)', '可免进口关税(万元)'];
      const lines = [head.join(',')].concat(ev.map((x) => {
        const r = x.result;
        return [x.ticketNo, x.product, x.hsCode, Engine.formatScaled(r.totals.totalImport, 2), Engine.formatScaled(r.totals.effectiveDomestic, 2), Engine.formatScaled(r.totals.salesPrice, 2),
          r.ratio.rawRatioPctStr, r.ratio.qualified ? '是' : '否', r.verdict.title, Engine.formatScaled(r.gaps.priceGap, 4), r.verdict.status === 'PASS' ? Engine.formatScaled(r.taxes.dutySaved, 2) : '0.00'].map(csvCell).join(',');
      }));
      download('加工增值批量测算结果.csv', lines.join('\n'));
      showToast('已导出测算结果');
    });
    $('inpBatchCsvFile').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        const rows = Engine.parseCsvText(reader.result);
        if (!rows.length) { showToast('没有读到数据，请按模板格式填写'); return; }
        state.batchRows = rows;
        BA().renderBatch();
        showToast(`已导入 ${rows.length} 票货物`);
      };
      reader.readAsText(f, 'utf-8');
      e.target.value = '';
    });

    // 打印
    $('btnQuickPrint').addEventListener('click', () => { switchView('audit'); setTimeout(() => window.print(), 150); });
    $('btnPrintAudit').addEventListener('click', () => window.print());

    // 弹窗、抽屉
    $('btnCloseModal').addEventListener('click', () => R().closeCitation());
    $('modalBackdrop').addEventListener('click', () => R().closeCitation());
    $('btnOpenAI').addEventListener('click', openDrawer);
    $('btnCloseAI').addEventListener('click', closeDrawer);
    $('drawerBackdrop').addEventListener('click', closeDrawer);
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if ($('citationModal').classList.contains('open')) R().closeCitation();
      else if ($('aiDrawer').classList.contains('open')) closeDrawer();
    });

    $('btnSaveAiCfg').addEventListener('click', async () => {
      AI.saveConfig({ baseUrl: $('aiBaseUrl').value.trim() || 'https://api.deepseek.com', model: $('aiModel').value.trim() || 'deepseek-chat', apiKey: $('aiApiKey').value.trim() });
      refreshAiStatus();
      const out = $('aiTestResult');
      if (!AI.hasApiKey()) { out.textContent = '未填写密钥，继续使用离线模式。'; return; }
      out.textContent = '正在测试连接…';
      try {
        const r = await AI.testConnection();
        out.textContent = `连接成功，用时 ${(r.ms / 1000).toFixed(1)} 秒。`;
        showToast(`已接入 ${AI.modelLabel()}`);
      } catch (err) {
        out.textContent = `连接失败：${err.message}。仍可离线使用。`;
      }
    });
    $('btnClearAiKey').addEventListener('click', () => {
      AI.saveConfig({ ...AI.loadConfig(), apiKey: '' });
      refreshAiStatus();
      $('aiTestResult').textContent = '已清除密钥。';
      showToast('已清除密钥，切换为离线模式');
    });
  }

  function init() {
    $('selIndustry').innerHTML = KB.encouragedIndustries.map((i) => `<option value="${esc(i.code)}">${esc(i.name)}</option>`).join('');
    bind();
    refreshAiStatus();
    R().renderHsSearch('');
    R().renderPolicyLibrary('');
    R().renderGaps();
    loadScenario('P1', true);
    QG.views.agent.init();
  }

  Object.assign(QG, { recalc, syncForm, switchView, openLlmDrawer: openDrawer, actions: { applyHainanReplace } });
  document.addEventListener('DOMContentLoaded', init);
})();
