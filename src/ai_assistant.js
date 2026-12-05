/**
 * 大模型接入层（DeepSeek / OpenAI 兼容接口）
 *
 * 原则：
 * 1. 未接入时完全离线可用：本地规则识别 + 本地条文检索。
 * 2. 接入后，大模型只做三件事：把描述识别成结构化数据、结合条文回答问题、把引擎结果讲成大白话。
 *    所有数字由 engine.js 计算；提示词中明确禁止模型自行计算或改写数字。
 * 3. 密钥只保存在本机浏览器（localStorage），不进入代码仓库。
 */
(function (globalScope) {
  'use strict';

  const STORAGE_KEY = 'qgzs_llm_cfg_v2';
  const DEFAULT_CONFIG = { baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: '' };
  const TIMEOUT_MS = 25000;

  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? { ...DEFAULT_CONFIG, ...JSON.parse(raw) } : { ...DEFAULT_CONFIG };
    } catch (e) {
      return { ...DEFAULT_CONFIG };
    }
  }
  function saveConfig(cfg) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_CONFIG, ...cfg })); } catch (e) { /* 隐私模式下可能不可用 */ }
  }
  function hasApiKey() {
    const k = (loadConfig().apiKey || '').trim();
    return k.length > 10;
  }
  function modelLabel() {
    const m = loadConfig().model || 'deepseek-chat';
    return /deepseek/i.test(m) ? 'DeepSeek' : m;
  }

  /** 本地条文检索（关键词 + 双字匹配打分） */
  function searchLocalPolicies(question, kb, limit) {
    const q = String(question || '').trim().toLowerCase();
    const articles = (kb && kb.policyArticles) || [];
    if (!q) return articles.slice(0, limit || 3);
    const scored = articles.map((art) => {
      let score = 0;
      const hay = `${art.docNo} ${art.article} ${art.title} ${art.tag} ${art.summary} ${(art.keywords || []).join(' ')}`.toLowerCase();
      (art.keywords || []).forEach((kw) => { if (q.includes(String(kw).toLowerCase())) score += 6; });
      for (let i = 0; i < q.length - 1; i++) {
        const bi = q.slice(i, i + 2);
        if (/[一-龥]{2}/.test(bi) && hay.includes(bi)) score += 1;
      }
      if (/P-MEDIA/.test(art.id)) score -= 2;
      return { art, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored.filter((s) => s.score > 2).slice(0, limit || 3).map((s) => s.art);
  }

  async function callLLM(messages, opts) {
    const cfg = loadConfig();
    const apiKey = (cfg.apiKey || '').trim();
    if (!apiKey) throw new Error('未接入大模型');
    const base = (cfg.baseUrl || DEFAULT_CONFIG.baseUrl).replace(/\/+$/, '');
    const url = /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`;
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
    try {
      const body = { model: cfg.model || DEFAULT_CONFIG.model, temperature: 0.1, messages };
      if (opts && opts.json) body.response_format = { type: 'json_object' };
      if (opts && opts.maxTokens) body.max_tokens = opts.maxTokens;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!resp.ok) {
        const t = await resp.text();
        if (resp.status === 401) throw new Error('密钥无效或已失效（401）');
        if (resp.status === 402) throw new Error('账户余额不足（402）');
        throw new Error(`接口返回 ${resp.status}：${t.slice(0, 120)}`);
      }
      const data = await resp.json();
      return (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('大模型响应超时');
      if (e instanceof TypeError) throw new Error('当前页面无法访问外部接口（claude.ai 预览页禁止外连，或网络不通），请在线上地址使用');
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  const EXTRACT_SYSTEM = `你是海南自贸港加工增值免关税测算工具的数据识别模块。只做信息抽取，不做任何计算、不判断是否达标。
从用户描述中抽取一批货物的数据，输出 JSON，结构如下（没有的字段填 null 或空数组，不要编造）：
{"importItems":[{"name":"料件名称","amount":"金额数字","dutyRate":"关税税率数字(不带%)或null","hsCode":"8或10位商品编码或null"}],
 "domesticItems":[{"name":"名称","amount":"金额数字","isHainanSelfProduced":true/false,"isTaxIncluded":true/false}],
 "salesPrice":"制成品卖到内地的内销价格数字或null",
 "unitMode":"wan 或 yuan（金额以万元为单位填 wan，以元为单位填 yuan）",
 "productName":"制成品名称或null","processingDesc":"加工方式描述或null",
 "flags":{"tiny":"仅贴标、分装、换包装、分拆、简单切割等微小加工为true；明确为实质性加工为false；未提及为null",
          "filed":"已备案为true，未备案为false，未提及为null","encouraged":"明确属于鼓励类产业为true，明确不属于为false，未提及null",
          "four":"涉及关税配额、反倾销等贸易救济或加征关税为true，明确不涉及为false，未提及null","aeo":"高级认证企业为true，否则null"}}
规则：金额统一换算到同一单位；“其中海南自产X万元”要从境内采购中拆出，单列一项 isHainanSelfProduced=true；只输出 JSON。`;

  /** 大模型识别；失败时抛出错误，由调用方回落到本地规则 */
  async function llmExtract(text) {
    const content = await callLLM([
      { role: 'system', content: EXTRACT_SYSTEM },
      { role: 'user', content: String(text).slice(0, 2000) }
    ], { json: true, maxTokens: 800 });
    const jsonText = content.replace(/^```(?:json)?|```$/g, '').trim();
    return JSON.parse(jsonText);
  }

  const QA_SYSTEM = `你是海南自贸港加工增值免关税政策助手，面向企业老板和财务。要求：
1. 只依据提供的“条文要点”回答；条文没有覆盖的，直接说“现有条文未明确，建议向海口海关（12360）确认”。
2. 不得自行计算或推算任何金额、比例；如需引用数字，只能原样引用“当前测算结果”里的数字。
3. 回答用简体中文，不超过 220 字，先给结论再给理由，口语但准确，标点用全角中文标点。
4. 每个关键结论后用【文号 条号】标注出处，例如【158号公告 第十一条】。
5. 不构成报关或税务意见，结尾不必重复此声明。`;

  function contextBlock(arts, calcSummary) {
    const law = arts.map((a, i) => `${i + 1}. ${a.docNo} ${a.article}《${a.title}》：${a.summary}`).join('\n');
    return `【条文要点】\n${law || '（无匹配条文）'}\n\n【当前测算结果（由计算引擎得出）】\n${calcSummary || '（尚未测算）'}`;
  }

  async function askPolicyQuestion(question, calcSummary, kb) {
    const arts = searchLocalPolicies(question, kb, 4);
    if (!hasApiKey()) return { mode: 'offline', answer: null, sources: arts };
    const answer = await callLLM([
      { role: 'system', content: QA_SYSTEM },
      { role: 'user', content: `${contextBlock(arts, calcSummary)}\n\n【问题】${question}` }
    ], { maxTokens: 500 });
    return { mode: 'ai', answer: answer.trim(), sources: arts };
  }

  const EXPLAIN_SYSTEM = `你是一名熟悉海南自贸港政策的财税顾问。请把计算引擎给出的测算结果，用老板听得懂的话讲清楚。
要求：不超过 180 字；先说“能不能免关税”，再说“还差什么、怎么做”，最后说“能多得多少”；
只能原样引用给定数字，不得自行计算或推算新数字；不得承诺一定免税，实际以海关核定为准；用全角中文标点。`;

  async function explainResult(calcSummary, kb) {
    const arts = searchLocalPolicies('加工增值 30% 免征 进口关税 微小加工 备案', kb, 3);
    const answer = await callLLM([
      { role: 'system', content: EXPLAIN_SYSTEM },
      { role: 'user', content: contextBlock(arts, calcSummary) }
    ], { maxTokens: 400 });
    return answer.trim();
  }

  async function testConnection() {
    const t0 = Date.now();
    const out = await callLLM([{ role: 'user', content: '只回复两个字：已通' }], { maxTokens: 10 });
    return { ok: true, ms: Date.now() - t0, reply: out.slice(0, 20) };
  }

  const api = { loadConfig, saveConfig, hasApiKey, modelLabel, searchLocalPolicies, llmExtract, askPolicyQuestion, explainResult, testConnection };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalScope.HainanAI = api;
})(typeof window !== 'undefined' ? window : globalThis);
