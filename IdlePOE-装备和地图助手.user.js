// ==UserScript==
// @name         IdlePOE 装备检查助手
// @namespace    idlepoe-equipment-checker
// @version      2.20.3
// @description  批量检查装备（可选展开装备详情卡片，并同步展开游戏内装备背包/储藏装备详情）、统计地图库存并按游戏内置选项自动洗图整个地图背包，Boss补队支持地图首领/自选影响/红蓝王邀请（可丢弃不可邮寄的前置邀请）/排图前自动洗背包图/先祖秘藏日志/碎片竞技场/自动贤主与达标筛选，邮寄异界地图并包含征服者地图且自动清理已领取邮件，邮寄前可选自动洗图。
// @match        https://poe.faith.wang/*
// @grant        none
// @run-at       document-idle
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  const HOST_ID = 'idlepoe-atlas-workshop';
  const STORE = 'idlepoe.equipment-atlas.v2';
  const SCRIPT_VERSION = '2.20.3';
  const LEGACY_STORE = 'idlepoe_equip_checker_cfg';
  const POLL_MS = 30_000;
  const MAVEN_POLL_MS = 15_000;
  const MAVEN_MAX_BACKOFF_MS = 60_000;
  const MAVEN_SKIP_MS = 5 * 60_000;
  const MAVEN_UBER_KIND = 'uber_maven_pinnacle';
  // 本季使用专属门票且 ID 与普通异界区域同样以 _map 结尾的区域。
  const FIXED_AREAS = new Set([
    'abomination_map', 'citadel_map', 'fortress_map', 'sanctuary_map', 'vaal_temple_map', 'ziggurat_map',
    'shaper_guardian_chimera_map', 'shaper_guardian_hydra_map', 'shaper_guardian_minotaur_map', 'shaper_guardian_phoenix_map',
  ]);
  const INFLUENCES = new Set(['none', 'searing_exarch', 'eater_of_worlds', 'maven']);
  if (window.top !== window.self || document.getElementById(HOST_ID)) return;

  const MAIL_STORE_LEGACY = 'atm_ancient_map_mail_v1';
  const MAIL_LAST_SENT_KEY = MAIL_STORE_LEGACY + '_lastSentAt';
  const MAIL_TIER_MAX = 17;
  const MAIL_BRAIN_KEYWORD_DEFAULT = '脑层';
  const MAIL_MEMORY_INFLUENCE_MAGIC = '19665';
  const MAP_ROLL_QUANTITY_MAGIC = 7644;
  const MAP_ROLL_PACK_MAGIC = 5004;
  const MAP_ROLL_RARITY_MAGIC = 7645;
  const MAP_ELDER_GUARDIAN_MAGIC = 19658;
  const MAP_CONQUEROR_MAGIC = 19659;
  const MAP_MEMORY_TRACE_MAGIC = 19669;
  const MAIL_CATEGORY_DEFS = Object.freeze([
    { id: 'brain', label: '脑层', kindLabel: '脑层地图', titleBase: '脑层地图转移', hint: '地图名称/信息包含脑层关键词' },
    { id: 'nightmare', label: '梦魇图', kindLabel: '梦魇图', titleBase: '异界地图转移', hint: 'mapKind 为 nightmare' },
    { id: 'shaperGuardian', label: '塑界守卫', kindLabel: '塑界守卫', titleBase: '异界地图转移', hint: 'mapKind 为 shaper_guardian' },
    { id: 'conqueror', label: '征服者地图', kindLabel: '征服者地图', titleBase: '异界地图转移', hint: '固定词缀 19659：区域内有征服者要塞（巴兰/维利塔妮娅/阿尔赫兹敏/狄洛克斯）' },
    { id: 'memoryInfluence', label: '回忆影响', kindLabel: '回忆影响', titleBase: '异界地图转移', hint: '固定词缀 19665：受始源者的回忆影响' },
    { id: 'memoryTrace', label: '回忆丝缕', kindLabel: '回忆丝缕', titleBase: '异界地图转移', hint: 'mapKind 为 memory_trace' },
    { id: 'vaalTemple', label: '瓦尔密殿', kindLabel: '瓦尔密殿', titleBase: '异界地图转移', hint: '区域为瓦尔密殿（vaal_temple_map）' },
    { id: 'blight', label: '菌潮', kindLabel: '菌潮', titleBase: '异界地图转移', hint: 'mapKind 为 blighted / blight_ravaged' },
    { id: 'unique', label: '传奇地图', kindLabel: '传奇地图', titleBase: '异界地图转移', hint: 'uniqueMapId 存在或稀有度为传奇（4）' },
    { id: 'other', label: '其他地图', kindLabel: '其他地图', titleBase: '异界地图转移', hint: '未被已选具体种类命中的地图' },
  ]);
  const MAIL_CATEGORY_BY_ID = Object.freeze(Object.fromEntries(MAIL_CATEGORY_DEFS.map((item) => [item.id, item])));
  const MAIL_CATEGORY_PRIORITY = Object.freeze(['brain', 'nightmare', 'shaperGuardian', 'conqueror', 'memoryInfluence', 'memoryTrace', 'vaalTemple', 'blight', 'unique']);
  // 以下洗图选项与数值均与游戏内置「批量自动洗图」保持一致。
  const MAIL_ROLL_AVOID_DEFS = Object.freeze([
    { value: 7679, label: '怪物反射物理伤害' },
    { value: 7680, label: '怪物反射元素伤害' },
    { value: 7657, label: '玩家无法回复生命/魔力/护盾' },
    { value: 7669, label: '怪物无法被偷取' },
    { value: 7684, label: '生命与护盾回复率降低' },
    { value: 7692, label: '非诅咒光环效果降低' },
    { value: 5014, label: '玩家最大抗性降低' },
    { value: 7659, label: '怪物免疫诅咒' },
    { value: 7690, label: '技能冷却回复率降低' },
    { value: 7683, label: '怪物承受暴击伤害降低' },
    { value: 7682, label: '怪物避免元素异常' },
    { value: 7703, label: '怪物避免中毒/流血/穿刺' },
  ]);
  const MAIL_ROLL_CHISEL_DEFS = Object.freeze([
    { value: 470, name: '征用之贤主钉', label: '物品稀有度', bonus: 25 },
    { value: 471, name: '激增之贤主钉', label: '怪物群大小', bonus: 10 },
    { value: 472, name: '神恩之贤主钉', label: '命运卡掉落总增', bonus: 50 },
    { value: 473, name: '丝线之贤主钉', label: '丝线掉落总增', bonus: 50 },
    { value: 474, name: '贪婪之贤主钉', label: '通货掉落总增', bonus: 50 },
  ]);
  const MAIL_ROLL_AVOID_VALUES = new Set(MAIL_ROLL_AVOID_DEFS.map((item) => item.value));
  const MAIL_ROLL_CHISEL_VALUES = new Set(MAIL_ROLL_CHISEL_DEFS.map((item) => item.value));
  const MAIL_ROLL_DEFAULTS = Object.freeze({
    enabled: false,
    avoidMagicTypes: [7679, 7680],
    minQuantity: null, minPackSize: null,
    rerollMethod: 'chaos', maxRerollsPerMap: 20, applyChisel: null,
    upgradeNormalWithAlchemy: true, applyVaalAfter: false,
  });
  const MAIL_DEFAULTS = Object.freeze({
    receiverName: '',
    tiers: Array.from({ length: 16 }, (_, i) => i + 1),
    intervalMin: 30, perMail: 50, skipCorrupted: false,
    batchDelayMs: 3000, reqDelayMs: 250,
    selectedCategories: ['brain', 'conqueror', 'other'], groupMode: 'split', categoryVersion: 2,
    brainKeyword: MAIL_BRAIN_KEYWORD_DEFAULT, groupDelayMs: 3000,
    autoRoll: MAIL_ROLL_DEFAULTS,
  });

  const defaults = {
    names: [], bag: true, storage: false, match: 'exact', equipDetail: false, boss: '', tier: 0,
    target: 2, arenaLimit: 1, afterBoss: false, bossMailRoll: true, bossBagRoll: true,
    bossInfluence: 'auto', bossRollFilter: 'all', bossExcludeMapTypes: [],
    bossAutoEldritchBoss: false, bossEldritchOnly84: true, bossEldritchDiscardPrereq: false,
    mapDestroyBelow: 14, mapDestroyKeepUnique: true,
    maven: { witness: true, invite: true, uber: false },
    mail: MAIL_DEFAULTS,
  };

  function load(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }

  function splitNames(value) {
    const parts = Array.isArray(value) ? value : String(value ?? '').split(/[,，\n]+/);
    return [...new Set(parts.filter(part => typeof part === 'string').map(part => part.trim()).filter(Boolean))];
  }

  function int(value, fallback, min, max) {
    const n = Number(value);
    return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
  }

  function normalizeMailTiers(value) {
    const list = Array.isArray(value) ? value : [];
    return [...new Set(list.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= MAIL_TIER_MAX))]
      .sort((a, b) => a - b);
  }

  function mailTiersFromRange(minValue, maxValue) {
    const clamp = (v, fallback) => { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : fallback; };
    const min = Math.min(Math.max(clamp(minValue, 1), 1), MAIL_TIER_MAX);
    const max = Math.min(Math.max(clamp(maxValue, 16), min), MAIL_TIER_MAX);
    const out = [];
    for (let tier = min; tier <= max; tier += 1) out.push(tier);
    return out;
  }

  function normalizeMailCategories(value) {
    const list = Array.isArray(value) ? value : [];
    return [...new Set(list.filter((id) => typeof id === 'string' && Object.hasOwn(MAIL_CATEGORY_BY_ID, id)))];
  }

  function normalizeMailAutoRoll(value = {}) {
    const v = value && typeof value === 'object' ? value : {};
    const optionalInt = (raw, min, max) => {
      if (raw === null || raw === undefined || raw === '') return null;
      const n = Number(raw);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : null;
    };
    const maxRerolls = Number(v.maxRerollsPerMap);
    const chisel = v.applyChisel === null || v.applyChisel === undefined || v.applyChisel === ''
      ? null : Number(v.applyChisel);
    return {
      enabled: v.enabled === true,
      avoidMagicTypes: Array.isArray(v.avoidMagicTypes)
        ? [...new Set(v.avoidMagicTypes.map(Number).filter((n) => MAIL_ROLL_AVOID_VALUES.has(n)))]
        : [...MAIL_ROLL_DEFAULTS.avoidMagicTypes],
      minQuantity: optionalInt(v.minQuantity, 0, 250),
      minPackSize: optionalInt(v.minPackSize, 0, 120),
      rerollMethod: v.rerollMethod === 'scour_alch' ? 'scour_alch' : 'chaos',
      maxRerollsPerMap: Number.isInteger(maxRerolls) ? Math.min(50, Math.max(1, maxRerolls))
        : MAIL_ROLL_DEFAULTS.maxRerollsPerMap,
      applyChisel: MAIL_ROLL_CHISEL_VALUES.has(chisel) ? chisel : null,
      upgradeNormalWithAlchemy: v.upgradeNormalWithAlchemy !== false,
      applyVaalAfter: v.applyVaalAfter === true,
    };
  }

  function mailPreferences(value = {}) {
    const v = value && typeof value === 'object' ? value : {};
    const tiers = Array.isArray(v.tiers) ? normalizeMailTiers(v.tiers) : mailTiersFromRange(v.minTier, v.maxTier);
    let selectedCategories;
    let groupMode;
    if (Array.isArray(v.selectedCategories)) {
      selectedCategories = normalizeMailCategories(v.selectedCategories);
      groupMode = v.groupMode === 'merge' ? 'merge' : 'split';
    } else {
      const legacyMode = ['split', 'all', 'brainOnly', 'tierOnly'].includes(v.classifyMode) ? v.classifyMode : 'split';
      selectedCategories = legacyMode === 'brainOnly' ? ['brain']
        : legacyMode === 'tierOnly' ? ['other'] : ['brain', 'other'];
      groupMode = legacyMode === 'all' ? 'merge' : 'split';
    }
    if (Array.isArray(v.selectedCategories) && v.categoryVersion !== 2 && !selectedCategories.includes('conqueror')) {
      selectedCategories = normalizeMailCategories([...selectedCategories, 'conqueror']);
    }
    const clamp = (n, fallback, min) => {
      const x = Number(n);
      return Number.isFinite(x) ? Math.max(min, Math.trunc(x)) : fallback;
    };
    return {
      receiverName: typeof v.receiverName === 'string' ? v.receiverName.trim() : '',
      tiers,
      intervalMin: clamp(v.intervalMin, MAIL_DEFAULTS.intervalMin, 1),
      perMail: clamp(v.perMail, MAIL_DEFAULTS.perMail, 0),
      skipCorrupted: v.skipCorrupted === true,
      batchDelayMs: clamp(v.batchDelayMs, MAIL_DEFAULTS.batchDelayMs, 0),
      reqDelayMs: clamp(v.reqDelayMs, MAIL_DEFAULTS.reqDelayMs, 0),
      selectedCategories,
      groupMode,
      brainKeyword: typeof v.brainKeyword === 'string' && v.brainKeyword.trim()
        ? v.brainKeyword.trim() : MAIL_BRAIN_KEYWORD_DEFAULT,
      groupDelayMs: clamp(v.groupDelayMs, MAIL_DEFAULTS.groupDelayMs, 0),
      categoryVersion: 2,
      autoRoll: normalizeMailAutoRoll(v.autoRoll),
    };
  }

  function preferences(value = {}) {
    const maven = value.maven && typeof value.maven === 'object' ? value.maven : {};
    const mailSource = value.mail && typeof value.mail === 'object' ? value.mail : (load(MAIL_STORE_LEGACY) || {});
    return {
      names: splitNames(value.names), bag: value.bag !== false, storage: value.storage === true,
      match: ['exact', 'base', 'keyword'].includes(value.match) ? value.match : 'exact',
      equipDetail: value.equipDetail === true,
      boss: typeof value.boss === 'string' ? value.boss : '', tier: int(value.tier, 0, 0, 16),
      target: int(value.target, 2, 1, 20), arenaLimit: int(value.arenaLimit, 1, 1, 20),
      afterBoss: value.afterBoss === true, bossMailRoll: value.bossMailRoll !== false, bossBagRoll: value.bossBagRoll !== false,
      bossInfluence: ['auto', 'none', 'searing_exarch', 'eater_of_worlds', 'maven'].includes(value.bossInfluence) ? value.bossInfluence : 'auto',
      bossRollFilter: ['all', 'qualified', 'unqualified'].includes(value.bossRollFilter) ? value.bossRollFilter : 'all',
      bossExcludeMapTypes: Array.isArray(value.bossExcludeMapTypes)
        ? [...new Set(value.bossExcludeMapTypes.filter((id) => ['faction', 'guardian', 'conqueror'].includes(id)))] : [],
      bossAutoEldritchBoss: value.bossAutoEldritchBoss === true,
      bossEldritchOnly84: value.bossEldritchOnly84 !== false,
      bossEldritchDiscardPrereq: value.bossEldritchDiscardPrereq === true,
      mapDestroyBelow: int(value.mapDestroyBelow, 14, 1, 17), mapDestroyKeepUnique: value.mapDestroyKeepUnique !== false,
      maven: { witness: maven.witness !== false, invite: maven.invite !== false, uber: maven.uber === true },
      mail: mailPreferences(mailSource),
    };
  }

  const legacy = load(LEGACY_STORE);
  let settings = preferences(load(STORE) ?? {
    names: legacy?.equipList, bag: legacy?.scanBag, storage: legacy?.scanStorage,
  });

  const host = document.createElement('div');
  host.id = HOST_ID;
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host { --ink:var(--neo-ink,#211e19); --panel:var(--neo-panel,#fffaf0);
        --paper:var(--neo-paper,#f5f0e5); --red:var(--neo-red,#d92132); --gold:#ffd479;
        font-family:inherit; font-size:13px; font-weight:700;
        line-height:1.45; color:var(--ink); }
      *, *::before, *::after { box-sizing:border-box; }
      [hidden] { display:none !important; }
      button { color:var(--ink); background:var(--panel); border:2px solid var(--ink); border-radius:0;
        box-shadow:2px 2px 0 var(--ink); padding:4px 9px; font:inherit; cursor:pointer; }
      button:enabled:hover, button[aria-pressed=true] { background:var(--gold); }
      button:active:not(:disabled) { translate:2px 2px; box-shadow:none; }
      button:disabled { opacity:.5; cursor:default; }
      .primary { color:#fff; background:var(--red); }
      .primary:enabled:hover { color:var(--ink); }
      #launcher { position:fixed; left:16px; bottom:20px; z-index:1099; padding:6px 12px;
        touch-action:none; user-select:none; cursor:grab; }
      #launcher[data-running=true] { background:var(--gold); }
      #panel { position:fixed; inset:auto auto 60px 16px; z-index:1100; width:min(440px,calc(100vw - 32px));
        max-height:calc(100dvh - 78px); overflow:auto; overscroll-behavior:contain; background:var(--panel);
        border:2px solid var(--ink); box-shadow:5px 5px 0 var(--ink); color:var(--ink); }
      header { position:sticky; top:0; display:flex; justify-content:space-between; align-items:center; z-index:1;
        padding:8px 11px; border-bottom:2px solid var(--ink); background:var(--gold); cursor:move; touch-action:none; user-select:none; }
      header strong { font-size:16px; }
      header button { font-size:17px; line-height:1; padding:3px 6px; }
      nav, .section, details { padding:8px 11px; }
      nav, .actions, .check { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
      nav { border-bottom:1px solid var(--ink); }
      .section { display:grid; gap:8px; }
      .field { display:grid; grid-template-columns:6em minmax(0,1fr); align-items:center; gap:8px; }
      input:not([type=checkbox]), select, textarea { width:100%; min-width:0; padding:4px 6px;
        color:var(--ink); background:var(--panel); border:1px solid var(--ink); border-radius:0; font:inherit; }
      input[type=checkbox] { accent-color:var(--red); margin:0; }
      textarea { resize:vertical; }
      .hint, small { font-weight:500; }
      p { margin:0; }
      .status { background:var(--paper); border-block:1px solid var(--ink); padding:7px 11px; overflow-wrap:anywhere; }
      .status[data-error=true] { color:#a91b2c; }
      .list { display:flex; flex-wrap:wrap; gap:6px; }
      .tag { display:inline-flex; align-items:center; gap:4px; padding:2px 5px; border:1px solid var(--ink);
        background:var(--paper); overflow-wrap:anywhere; max-width:100%; }
      .tag button { border:0; padding:0 3px; box-shadow:none; }
      .results { max-height:200px; overflow:auto; }
      .results:empty, .list:empty, p.hint:empty { display:none; }
      .hint[data-error=true], .result[data-error=true] { color:#a91b2c; }
      .result { display:flex; justify-content:space-between; align-items:center; gap:8px;
        padding:5px 0; border-top:1px dashed var(--ink); overflow-wrap:anywhere; }
      .result > :first-child { min-width:0; }
      .result button { flex:none; }
      summary { cursor:pointer; }
      details .actions { margin-top:8px; }
      details textarea { margin-top:8px; }
      :focus-visible { outline:2px solid var(--red); outline-offset:2px; }
      .logView { max-height:260px; overflow:auto; margin:0; padding:7px 9px; background:var(--paper);
        border:1px solid var(--ink); font:500 11px/1.5 ui-monospace,Consolas,monospace; white-space:pre-wrap;
        overflow-wrap:anywhere; user-select:text; }
      .checks { display:flex; flex-wrap:wrap; gap:4px 8px; }
      .checks label { display:inline-flex; align-items:center; gap:4px; font-weight:500; cursor:pointer; }
      .checks label[title] { border-bottom:1px dotted var(--ink); }
      .field-row { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
      #equipmentResults.equipExpanded { max-height:min(480px, 55dvh); }
      .equipGroupTitle { margin:6px 0 2px; padding-bottom:2px; font-size:12px; font-weight:700;
        border-bottom:1px dashed var(--ink); }
      .equipCard { display:grid; gap:3px; margin:4px 0; padding:6px 8px; background:var(--paper);
        border:1px solid var(--ink); border-left:4px solid #8a8175; box-shadow:2px 2px 0 rgba(33,30,25,.25); }
      .equipCard.equipR2 { border-left-color:#2d5bd1; }
      .equipCard.equipR3 { border-left-color:#b8860b; }
      .equipCard.equipR4 { border-left-color:#c25400; }
      .equipCardHead { display:flex; justify-content:space-between; gap:6px; align-items:baseline; flex-wrap:wrap; }
      .equipCardName { font-size:13px; overflow-wrap:anywhere; }
      .equipR2 .equipCardName { color:#244bb5; }
      .equipR3 .equipCardName { color:#8a6500; }
      .equipR4 .equipCardName { color:#b64a00; }
      .equipBadge { font-size:11px; font-weight:500; color:var(--ink); background:var(--panel);
        border:1px solid var(--ink); padding:0 4px; white-space:nowrap; }
      .equipMeta { font-size:11.5px; font-weight:500; color:#4a443a; overflow-wrap:anywhere; }
      .equipAffixes { display:grid; gap:1px; margin-top:2px; padding-top:3px; border-top:1px dashed var(--ink); }
      .equipAffix { display:grid; grid-template-columns:2.7em minmax(0,1fr); gap:4px; font-size:11.5px;
        font-weight:500; line-height:1.4; }
      .equipAffixLabel { white-space:nowrap; color:#6b6355; font-weight:700; }
      .equipAffixText { min-width:0; overflow-wrap:anywhere; white-space:pre-line; color:#234a8f; }
      .equipAffix.equipFractured .equipAffixText { color:#7a4a00; }
      .equipAffix.equipCrafted .equipAffixText { color:#1c6b45; }
      .equipAffix.equipCorruptedAffix .equipAffixText { color:#a91b2c; }
      #mapRollDetails { padding:0; }
      #mapRollDetails > summary { padding:4px 0; }
      .rollFields { display:grid; gap:8px; padding-top:4px; }
      .rollFields .field { grid-template-columns:9.5em minmax(0,1fr); }
      @media(max-width:480px) {
        #panel { left:10px; bottom:58px; width:calc(100vw - 20px); max-height:calc(100dvh - 70px); }
        nav { gap:6px; }
      }
    </style>
    <button id="launcher" aria-controls="panel" aria-expanded="false" title="点击打开，拖动移动">装备地图助手</button>
    <section id="panel" aria-label="装备地图助手" hidden>
      <header><strong>装备地图助手 <small id="scriptVersion">v${SCRIPT_VERSION}</small></strong><button id="close" type="button" aria-label="关闭面板">×</button></header>
      <nav aria-label="工具">
        <button type="button" data-view="equipment" aria-pressed="true">装备检查</button>
        <button type="button" data-view="maps" aria-pressed="false">地图统计</button>
        <button type="button" data-view="boss" aria-pressed="false">Boss 补队</button>
        <button type="button" data-view="mail" aria-pressed="false">邮寄地图</button>
        <button type="button" data-view="logs" aria-pressed="false">运行日志</button>
      </nav>
      <section id="equipment" class="section" aria-label="装备检查">
        <form id="add" class="field"><button type="submit">添加</button>
          <input id="name" aria-label="装备名" placeholder="装备名，支持逗号分隔" autocomplete="off"></form>
        <div id="names" class="list"></div>
        <label class="field">匹配方式<select id="match">
          <option value="exact">装备全名</option><option value="base">装备基底</option>
          <option value="keyword">游戏关键词结果（含词缀）</option>
        </select></label>
        <div class="actions">
          <label class="check"><input id="bag" type="checkbox">背包</label>
          <label class="check"><input id="storage" type="checkbox">储藏</label>
          <label class="check" title="在检查结果下方展开装备详情卡片"><input id="equipDetail" type="checkbox">显示装备详情</label>
          <button id="scan" class="primary">检查</button><button id="copy">复制清单</button>
        </div>
        <p class="hint">开启「显示装备详情」后，检查结果会列出每件匹配装备的详情，并在游戏的「装备背包」「储藏装备」页展开装备详情卡片；关闭时恢复游戏原版显示（只看名字，悬停预览）。</p>
        <div id="equipmentResults" class="results" aria-label="装备扫描结果"></div>
      </section>
      <section id="maps" class="section" aria-label="地图统计" hidden>
        <div class="actions"><button id="mapScan" class="primary">刷新统计</button></div>
        <p id="mapSummary" class="hint"></p>
        <div id="mapResults" class="results" aria-label="地图库存"></div>
        <details id="mapRollDetails" open>
          <summary>自动洗图（选项同游戏内置「批量自动洗图」）</summary>
          <div id="mailRollFields" class="rollFields">
            <p class="hint">自动读取整个异界地图背包并逐批洗炼，每批最多 50 张；自动跳过已腐化、传奇与竞技场地图，梦魇图仅使用混沌石。</p>
            <div class="hint">规避危险词缀（可多选）</div>
            <div id="mailRollAvoid" class="checks" aria-label="规避危险词缀"></div>
            <label class="field">最低物品数量 %<input id="mailRollMinQuantity" type="number" min="0" max="250" step="1" placeholder="不限"></label>
            <label class="field">最低怪物群大小 %<input id="mailRollMinPackSize" type="number" min="0" max="120" step="1" placeholder="不限"></label>
            <label class="field">重铸方式<select id="mailRollMethod"><option value="chaos">混沌石</option><option value="scour_alch">重铸石 + 点金石</option></select></label>
            <label class="field">单图最大洗炼次数<input id="mailRollMax" type="number" min="1" max="50" step="1"></label>
            <label class="field">洗前打钉（可选）<select id="mailRollChisel"></select></label>
            <div class="actions">
              <label class="check"><input id="mailRollUpgradeNormal" type="checkbox">自动点金普通/魔法图</label>
              <label class="check"><input id="mailRollVaal" type="checkbox">达标后自动瓦尔腐化</label>
            </div>
            <div class="actions">
              <button id="mapRollStart" type="button" class="primary">洗图全部背包</button>
              <button id="mapRollStop" type="button" disabled>停止</button>
            </div>
            <p id="mapRollState" class="hint" aria-live="polite"></p>
            <div id="mapRollLog" class="results" aria-label="洗图记录"></div>
          </div>
        </details>
        <p class="hint">丢弃前会先把低于所选阶级的地图按“3 张同阶 → 1 张高一阶白图”自动升阶，直到无法继续升阶，再确认丢弃剩余地图。</p>
        <div class="field-row">
          <label class="field" title="低于该阶级的地图会先尝试自动升阶">丢弃低于<select id="mapDestroyBelow" aria-label="丢弃低于该阶级的地图"></select></label>
          <label class="check"><input id="mapDestroyKeepUnique" type="checkbox">保留传奇地图</label>
        </div>
        <div class="actions"><button id="mapDestroy">一键丢弃低阶地图</button></div>
        <p id="mapDestroyState" class="hint" aria-live="polite"></p>
      </section>
      <section id="boss" class="section" aria-label="Boss 补队" hidden>
        <div class="actions"><button id="refreshBosses">读取本季目标</button></div>
        <label class="field">补队目标<select id="bossChoice" disabled><option value="">请先读取目标</option></select></label>
        <p id="bossHint" class="hint"></p>
        <label id="targetField" class="field">排队目标<input id="target" type="number" min="1" max="20" required></label>
        <label id="tierField" class="field">地图门票<select id="tier"><option value="0">任意阶级，优先低阶</option></select></label>
        <label id="bossInfluenceField" class="field">自选影响<select id="bossInfluence">
          <option value="auto">跟随地图装置</option>
          <option value="none">不选择影响</option>
          <option value="searing_exarch">红王影响</option>
          <option value="eater_of_worlds">蓝王影响</option>
          <option value="maven">贤主见证</option>
        </select></label>
        <label id="bossRollFilterField" class="field">是否已达标<select id="bossRollFilter">
          <option value="all">全部</option>
          <option value="qualified">是（已达标）</option>
          <option value="unqualified">否（未达标）</option>
        </select></label>
        <div id="bossExcludeField" class="checks" aria-label="排除地图类型">
          <span class="hint">排除地图类型（可多选）：</span>
          <label class="check"><input id="bossExcludeFaction" type="checkbox">派系地图</label>
          <label class="check"><input id="bossExcludeGuardian" type="checkbox">守卫地图</label>
          <label class="check"><input id="bossExcludeConqueror" type="checkbox">征服者地图</label>
        </div>
        <label id="exitField" class="check"><input id="afterBoss" type="checkbox">打完首领离开</label>
        <label id="bossMailRollField" class="check" title="领取邮箱门票后，先按「地图统计」中的洗图选项自动洗图，再入队"><input id="bossMailRoll" type="checkbox">邮箱补图后自动洗图</label>
        <label id="bossBagRollField" class="check" title="排队前先按「地图统计」自动洗图选项洗炼背包里未达标的候选门票；仅在「是否已达标 = 是」时生效"><input id="bossBagRoll" type="checkbox">排图前自动洗背包图</label>
        <label id="arenaField" class="field" hidden>本次开图上限<input id="arenaLimit" type="number" min="1" max="20" required></label>
        <div id="bossEldritchFields">
          <label class="check"><input id="bossAutoEldritchBoss" type="checkbox">自动排队红蓝王首领邀请（不勾选也会排所选影响的普通图）</label>
          <label class="check"><input id="bossEldritchOnly84" type="checkbox">只开 84 级邀请</label>
          <label class="check" title="勾选后自动销毁背包中的绑定前置邀请，避免占满地图背包"><input id="bossEldritchDiscardPrereq" type="checkbox">丢弃前置邀请</label>
        </div>
        <div id="bossMavenFields" hidden>
          <p class="hint">自动领取贤主邀请、补充见证门票并排队，战斗交给游戏自带的刷图队列。只往队尾追加，不改动已有排队顺序。</p>
          <label class="check"><input id="mavenWitness" type="checkbox">自动补见证图</label>
          <label class="check"><input id="mavenInvite" type="checkbox">自动领取并跑邀请</label>
          <label class="check"><input id="mavenUber" type="checkbox">碎片够时排终极贤主</label>
          <p class="hint">自动贤主只会选择异界区域列表里的 T14+ 非传奇地图；没有未见证区域门票时，会用多余门票通过“区域覆盖”指定未见证异界区域补见证；地图不够时会自动从邮箱领取含可用地图的未领取邮件。塑界守卫、梦魇钥匙等特殊地图不会计入异界 10 图见证。</p>
          <p id="mavenState" class="hint" aria-live="polite"></p>
          <div id="mavenLog" class="results" aria-label="自动贤主记录"></div>
        </div>
        <div class="actions"><button id="preview" disabled>预览</button>
          <button id="start" class="primary" disabled>开始补队</button><button id="stop" disabled>停止</button></div>
        <p id="refillState" class="hint" aria-live="polite"></p>
      </section>
      <section id="mail" class="section" aria-label="邮寄地图" hidden>
        <p class="hint">定时把异界地图背包中符合条件的地图寄给自己（当前角色），每次运行时会先检查邮箱并删除已领取的邮件；自动贤主运行期间会自动暂停邮寄定时，停止后恢复。勾选「邮寄前自动洗图」后，会先按游戏内置「批量自动洗图」的选项处理本次要寄出的地图。发送记录会写入「运行日志」。</p>
        <div id="mailConfigFields">
          <label class="field">收件人角色<input id="mailReceiver" type="text" placeholder="留空=自动读取当前角色名" autocomplete="off"></label>
          <div class="hint">邮寄 T 阶（可多选）</div>
          <div id="mailTiers" class="checks" aria-label="邮寄 T 阶"></div>
          <div class="actions"><button id="mailTierAll" type="button">全选</button><button id="mailTierClear" type="button">清空</button></div>
          <div class="hint">邮寄种类（可多选）</div>
          <div id="mailCategories" class="checks" aria-label="邮寄种类"></div>
          <div class="field-row">
            <label class="field">间隔(分钟)<input id="mailInterval" type="number" min="1" step="1"></label>
            <label class="field">每封上限<input id="mailPerMail" type="number" min="0" step="1" title="0 表示不限制"></label>
          </div>
          <label class="field">分组方式<select id="mailGroupMode"><option value="split">按种类分开寄</option><option value="merge">合并寄出</option></select></label>
          <label class="check"><input id="mailSkipCorrupted" type="checkbox">跳过腐化地图</label>
          <label class="field">脑层关键词<input id="mailBrainKeyword" type="text" placeholder="脑层" autocomplete="off"></label>
          <label class="check"><input id="mailRollEnabled" type="checkbox">邮寄前自动洗图</label>
          <p class="hint">洗图选项已移至「地图统计」中设置。</p>
        </div>
        <div class="actions">
          <button id="mailStart" class="primary">开启定时</button>
          <button id="mailStop" disabled>关闭定时</button>
          <button id="mailSend">立即发送</button>
          <button id="mailPreview">仅预览</button>
          <button id="mailDetect">读取当前角色</button>
        </div>
        <p id="mailState" class="hint" aria-live="polite"></p>
        <div id="mailLog" class="results" aria-label="邮寄记录"></div>
        <details>
          <summary>邮寄说明</summary>
          <div class="hint">
            <div>1. 收件人留空自动读取当前角色名；点「读取当前角色」可立即验证。</div>
            <div>2. 只寄未入队且 T 级在勾选范围内的地图；可按种类分开寄或合并寄出。</div>
            <div>3. 种类优先级：脑层→梦魇图→塑界守卫→征服者地图→回忆影响→回忆丝缕→瓦尔密殿→菌潮→传奇地图；「其他」为兜底。</div>
            <div>4. 定时依赖游戏页面常开，刷新页面会重置定时器；邮寄记录同时写入「运行日志」。</div>
            <div>5. 勾选「邮寄前自动洗图」后，每轮会先对本次符合邮寄条件的地图调用游戏内置「批量自动洗图」，再重新扫描并寄出；洗图选项在「地图统计」中设置，洗图请求失败时本轮不寄出。</div>
          </div>
        </details>
      </section>
      <section id="logs" class="section" aria-label="运行日志" hidden>
        <div class="actions"><button id="logCopy" class="primary">复制日志</button>
          <button id="logDownload">导出日志</button><button id="logClear">清空日志</button></div>
        <p class="hint">日志保存在本机浏览器，最多保留最近 500 条，反馈问题时请点「复制日志」或「导出日志」发给开发者。日志不会记录登录令牌。</p>
        <pre id="logView" class="logView" aria-label="最近运行日志" tabindex="0"></pre>
      </section>
      <p id="status" class="status" role="status">就绪</p>
      <details>
        <summary>助手配置备份</summary>
        <textarea id="backup" aria-label="助手配置 JSON" rows="4" placeholder="导出或粘贴本助手配置"></textarea>
        <div class="actions"><button id="export">导出</button><button id="import">导入</button></div>
      </details>
    </section>`;

  const $ = id => root.getElementById(id);
  let run = null;
  let mavenRun = null;
  let catalog = new Map();
  let catalogCharacter = '';
  let loadingTargets = false;
  let previewing = false;
  let mavenPreviewing = false;
  let mailTimer = null;
  let mailPending = null;
  let mailRun = null;
  let mapRollRun = null;
  let mailPausedForMaven = false;
  let mailBossLock = Promise.resolve();
  function withMailBossLock(task) {
    const next = mailBossLock.then(task, task);
    mailBossLock = next.catch(() => {});
    return next;
  }
  let mailSentMaps = 0;
  let mailSentMails = 0;
  let mailLastResult = '';
  let mailNextAllowedAt = 0;
  let mailLastSentAt = (() => {
    try { return Number(localStorage.getItem(MAIL_LAST_SENT_KEY) || 0) || 0; } catch { return 0; }
  })();
  const mailTierChecks = [];
  const mailCategoryChecks = [];
  const mailRollAvoidChecks = [];

  const LOG_STORE = STORE + '.logs';
  const LOG_LIMIT = 500;
  const logEntries = (() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LOG_STORE) || '[]');
      return Array.isArray(saved)
        ? saved.filter(entry => entry && Number.isFinite(entry.t) && typeof entry.msg === 'string').slice(-LOG_LIMIT)
        : [];
    } catch { return []; }
  })();
  let logRenderQueued = false;

  function logTime(t) {
    const d = new Date(t);
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`;
  }

  function logLine(entry) {
    const level = String(entry.lvl || 'info').toUpperCase().padEnd(5);
    return `[${logTime(entry.t)}] [${level}] [${entry.tag || '-'}] ${entry.msg}${entry.data ? ' ' + entry.data : ''}`;
  }

  function renderLogs() {
    const view = $('logView');
    if (!view) return;
    view.textContent = logEntries.length ? logEntries.slice(-120).map(logLine).join('\n') : '暂无日志。';
    view.scrollTop = view.scrollHeight;
  }

  function queueRenderLogs() {
    if (logRenderQueued) return;
    logRenderQueued = true;
    setTimeout(() => { logRenderQueued = false; renderLogs(); }, 80);
  }

  function log(level, tag, message, data) {
    const entry = { t: Date.now(), lvl: level, tag, msg: String(message) };
    if (data !== undefined) {
      let text;
      try { text = typeof data === 'string' ? data : JSON.stringify(data); } catch { text = String(data); }
      entry.data = text.length > 2000 ? text.slice(0, 2000) + '…' : text;
    }
    logEntries.push(entry);
    if (logEntries.length > LOG_LIMIT) logEntries.splice(0, logEntries.length - LOG_LIMIT);
    try { localStorage.setItem(LOG_STORE, JSON.stringify(logEntries)); } catch { /* 存储不可用时仍保留本页日志 */ }
    const method = level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'log';
    try { console[method]('[IdlePOE助手] ' + logLine(entry)); } catch { /* 忽略控制台不可用 */ }
    queueRenderLogs();
  }

  function logError(tag, message, error) {
    const detail = error?.message ? `${message}：${error.message}` : message;
    const stack = typeof error?.stack === 'string'
      ? error.stack.split('\n').slice(0, 8).join('\n') : '';
    log('error', tag, detail, stack ? '\n' + stack : undefined);
  }

  function logExportText() {
    const header = [
      'IdlePOE 装备检查助手 运行日志',
      '导出时间: ' + logTime(Date.now()),
      '脚本版本: ' + SCRIPT_VERSION,
      '页面: ' + (location.origin + location.pathname),
      '浏览器: ' + navigator.userAgent,
      '角色ID: ' + (character() || '(未读取)'),
      '当前设置: ' + JSON.stringify({ maven: settings.maven, mail: settings.mail, target: settings.target, tier: settings.tier, arenaLimit: settings.arenaLimit, afterBoss: settings.afterBoss, boss: settings.boss }),
      '日志条数: ' + logEntries.length,
      '----------------------------------------',
    ];
    return [...header, ...logEntries.map(logLine)].join('\n') + '\n';
  }

  function status(message, error = false) {
    $('status').textContent = message;
    $('status').dataset.error = String(error);
    if (error) log('error', '提示', message);
  }

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(settings)); }
    catch { status('配置仅在本页生效，无法写入浏览器存储。', true); }
  }

  function character() {
    return localStorage.getItem('character_id') || localStorage.getItem('characterId') || '';
  }

  function requireCharacter(id = character()) {
    if (!id) throw new Error('请先登录并进入角色。');
    if (character() !== id) throw new Error('角色已切换。');
    return id;
  }

  async function api(id, route, { params, body, signal, method, timeoutMs = 20_000 } = {}) {
    requireCharacter(id);
    const token = localStorage.getItem('token') || localStorage.getItem('authToken') || localStorage.getItem('access_token');
    if (!token) throw new Error('登录已失效，请重新进入角色。');
    const query = params ? `?${new URLSearchParams(params)}` : '';
    const timeout = AbortSignal.timeout(timeoutMs);
    const headers = { Authorization: `Bearer ${token}`, CharacterId: id };
    const options = { headers, signal: signal ? AbortSignal.any([signal, timeout]) : timeout, cache: 'no-store' };
    if (body) {
      options.method = 'POST';
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    if (method) options.method = method;
    let response;
    try {
      response = await fetch(`/api${route}${query}`, options);
    } catch (error) {
      if (!signal?.aborted) logError('API', `${options.method || 'GET'} ${route} 网络异常`, error);
      throw error;
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.success !== true) {
      const error = new Error(data?.message || '游戏请求失败（HTTP ' + response.status + '）');
      error.status = response.status;
      log(response.status === 401 || response.status === 403 ? 'warn' : 'error', 'API',
        `${options.method || 'GET'} ${route} 返回 HTTP ${response.status}：${error.message}`);
      throw error;
    }
    return data.data;
  }

  function pageData(data, field) {
    if (!Array.isArray(data?.[field]) || !Number.isInteger(data.total) || data.total < 0) {
      throw new Error('库存接口返回了无法识别的数据。');
    }
    return data;
  }

  async function readPages(fetchPage, field) {
    const found = new Map();
    let offset = 0;
    for (let page = 1; ; page++) {
      const result = pageData(await fetchPage(page), field);
      const items = result[field];
      for (const item of items) {
        if (!item?.id) throw new Error('库存条目缺少 ID。');
        found.set(String(item.id), item);
      }
      offset += items.length;
      if (offset >= result.total) return [...found.values()];
      if (!items.length || page >= 500) throw new Error('库存分页未读完，请刷新重试。');
    }
  }

  function row(container, title, text, copyValue) {
    const line = document.createElement('div');
    line.className = 'result';
    const label = document.createElement('span');
    label.textContent = `${title} · ${text}`;
    line.append(label);
    if (copyValue) {
      const button = document.createElement('button');
      button.textContent = '复制';
      button.addEventListener('click', () => void copyText(copyValue));
      line.append(button);
    }
    container.append(line);
  }

  function renderNames() {
    $('names').replaceChildren(...settings.names.map(name => {
      const chip = document.createElement('span');
      chip.className = 'tag';
      const remove = document.createElement('button');
      remove.textContent = '×';
      remove.setAttribute('aria-label', `移除${name}`);
      remove.addEventListener('click', () => {
        settings.names = settings.names.filter(value => value !== name);
        clearEquipmentResults();
        save();
        renderNames();
      });
      chip.append(name, remove);
      return chip;
    }));
  }

  async function copyText(value) {
    try {
      if (!value) throw new Error('清单为空。');
      await navigator.clipboard.writeText(value);
      status('已复制。');
    } catch (error) { status(error.message, true); }
  }

  let lastEquipmentScan = null;
  let equipmentFormatter = null;
  let equipmentFormatterPromise = null;
  const equipmentFormatterLoaded = new Set();
  const EQUIP_INFLUENCE_NAMES = Object.freeze({
    Shaper: '塑界者', Elder: '裂界者', Crusader: '圣战者', Redeemer: '救赎者',
    Hunter: '狩猎者', Warlord: '督军', SearingExarch: '焚界者', EaterOfWorlds: '灭界者',
  });

  function equipPlainText(value) {
    try {
      const doc = new DOMParser().parseFromString(String(value ?? ''), 'text/html');
      doc.querySelectorAll('br').forEach((node) => node.replaceWith('\n'));
      const blocks = 'div,p,li,tr';
      for (const node of [...doc.body.querySelectorAll(blocks)].reverse()) {
        if (!node.textContent.trim()) { node.remove(); continue; }
        if (!node.querySelector(blocks) && !node.querySelector('br')) node.append('\n');
      }
      return (doc.body.textContent || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    }
    catch { return String(value ?? '').replace(/<[^>]*>/g, ''); }
  }

  function isEquipmentMagicFormatter(value) {
    return value && typeof value === 'object'
      && [25, 87, 438].every((key) => typeof value[key] === 'function')
      && Object.keys(value).filter((key) => /^\d+$/.test(key) && typeof value[key] === 'function').length > 200;
  }

  async function loadEquipmentFormatter() {
    if (equipmentFormatter) return equipmentFormatter;
    if (equipmentFormatterPromise) return equipmentFormatterPromise;
    equipmentFormatterPromise = (async () => {
      const resources = performance.getEntriesByType('resource').map((r) => r.name);
      const elements = [...document.querySelectorAll('script[src], link[rel="modulepreload"][href]')]
        .map((e) => e.src || e.href);
      const urls = [...new Set([...elements, ...resources])].filter((value) => {
        try {
          const url = new URL(value, location.href);
          return url.origin === location.origin && /\/(?:game-core|battle|shared)[^/]*\.js$/i.test(url.pathname);
        } catch { return false; }
      });
      for (const url of urls.slice(0, 64)) {
        if (equipmentFormatterLoaded.has(url)) continue;
        try {
          const mod = await import(url);
          const found = Object.values(mod).find(isEquipmentMagicFormatter);
          if (found) { equipmentFormatter = found; break; }
        } catch { /* 忽略单个模块加载失败 */ }
        equipmentFormatterLoaded.add(url);
      }
      return equipmentFormatter;
    })().finally(() => { equipmentFormatterPromise = null; });
    return equipmentFormatterPromise;
  }

  let equipFormatterRetryTimer = null;
  let equipFormatterRetryCount = 0;
  function refreshEquipDetailFormatter() {
    if (!settings.equipDetail || equipmentFormatter || equipFormatterRetryTimer) return;
    const retry = () => {
      if (!settings.equipDetail || equipmentFormatter || equipFormatterRetryCount >= 4) return;
      const delay = [1000, 3000, 10000, 10000][equipFormatterRetryCount++] || 10000;
      equipFormatterRetryTimer = setTimeout(() => {
        equipFormatterRetryTimer = null;
        refreshEquipDetailFormatter();
      }, delay);
    };
    void loadEquipmentFormatter().then((formatter) => {
      if (!formatter) { retry(); return; }
      if (!settings.equipDetail) return;
      for (const view of Object.values(equipDetailViews)) if (view.host) renderEquipPaneView(view);
      if (lastEquipmentScan) renderEquipmentResults();
      const backpackPane = document.getElementById(BACKPACK_PANE_ID);
      if (backpackPane) {
        for (const card of backpackPane.querySelectorAll('.backpack > .idlepoe-bp-item')) delete card.dataset.idlepoeBpSig;
        enhanceBackpackCards();
      }
    }).catch(retry);
  }

  function equipInfluenceName(value) {
    return EQUIP_INFLUENCE_NAMES[value] || String(value ?? '');
  }

  function equipRawAffixes(item) {
    return [
      ...Object.entries({ fixed: item.fixedMagics, corrupted: item.corruptedMagics, enchant: item.enchantmentMagics })
        .filter(([, magics]) => magics)
        .map(([source, magics]) => ({ source, magics })),
      ...(Array.isArray(item.affixes) ? item.affixes : []).map((a) => ({
        ...a, source: a.type === 1 ? 'prefix' : a.type === 2 ? 'suffix' : 'fixed',
      })),
    ];
  }

  function equipDisplayAffixes(item) {
    const seen = new Set();
    const entries = [{ source: 'fixed', magics: item.flask?.utilityEffects }, ...equipRawAffixes(item)];
    return entries.map((a) => ({
      ...a,
      source: Number(item.rarity) === 4 && a.type != null && Number(a.type) === 0 ? 'explicit' : a.source,
      magics: Object.fromEntries(Object.entries(a.magics || {}).filter(([key, values]) => {
        const signature = key + ':' + JSON.stringify(values);
        if (seen.has(signature)) return false;
        seen.add(signature);
        return true;
      })),
    })).filter((a) => Object.keys(a.magics).length);
  }

  function equipAffixLabel(a) {
    if (a.isCrafted && a.source === 'prefix') return 'PR';
    if (a.isCrafted && a.source === 'suffix') return 'SR';
    const source = { fixed: '基底', corrupted: '腐化', enchant: '附魔', explicit: '外延' }[a.source];
    if (source) return source;
    if (a.tier == null || a.tier === '' || !Number.isFinite(Number(a.tier))) {
      return { prefix: 'P', suffix: 'S' }[a.source] || '';
    }
    return ({ prefix: 'P', suffix: 'S' }[a.source] || 'T') + a.tier;
  }

  function equipPassiveLine(values, item, magic = 7502) {
    const ids = Array.isArray(values) ? values : [values];
    const native = (Array.isArray(item?.affixes) ? item.affixes : [])
      .find((a) => a.name && a.name !== '附魔' && JSON.stringify(a.magics?.[magic]) === JSON.stringify(ids));
    if (native) return [...new Set(String(native.name).split('\n').filter(Boolean))].join(' · ');
    if (Number(magic) === 7503) return '菌潮塔涂油配方 ' + ids[0];
    return [...new Set(ids.filter(Boolean))].map((id) => '配置【' + id + '】').join(' · ');
  }

  function equipMagicLine(key, values, item) {
    if (['7502', '7503'].includes(String(key))) return equipPassiveLine(values, item, key);
    try {
      if (typeof equipmentFormatter?.[key] === 'function') {
        const text = equipPlainText(equipmentFormatter[key](values)).trim();
        if (text) return text;
      }
    } catch { /* 使用回退文本 */ }
    return `属性 #${key}：${Array.isArray(values) ? values.join(' / ') : values}`;
  }

  function equipSocketText(item) {
    const color = (socket) => {
      const raw = socket && typeof socket === 'object' ? socket.type ?? socket.color ?? socket.socketType : socket;
      const key = String(raw ?? '').trim().toLowerCase();
      return ({ '1': 'R', red: 'R', r: 'R', '红': 'R', '红色': 'R', '2': 'G', green: 'G', g: 'G', '绿': 'G', '绿色': 'G',
        '3': 'B', blue: 'B', b: 'B', '蓝': 'B', '蓝色': 'B', '0': 'W', '4': 'W', white: 'W', gray: 'W', grey: 'W',
        w: 'W', '白': 'W', '白色': 'W' })[key] || '?';
    };
    const groups = item.socketConfiguration?.groups || item.sockets || [];
    return groups.filter((g) => Array.isArray(g) && g.length)
      .map((g) => g.map((socket) => ({ R: '红', G: '绿', B: '蓝', W: '白' })[color(socket)] || '?').join('='))
      .join(' ');
  }

  function equipDamageRanges(item) {
    return { physicalDamage: item.physicalDamage, fireDamage: item.damages?.[2] ?? item.fireDamage,
      coldDamage: item.damages?.[3] ?? item.coldDamage, lightningDamage: item.damages?.[4] ?? item.lightningDamage,
      chaosDamage: item.damages?.[5] ?? item.chaosDamage };
  }

  function equipDps(item) {
    const speed = Number(item.attackSpeed);
    if (item.attackSpeed == null || !Number.isFinite(speed) || speed <= 0) return null;
    const ranges = equipDamageRanges(item);
    const mean = (key) => {
      const r = ranges[key];
      return r?.min != null && r?.max != null && Number.isFinite(Number(r.min)) && Number.isFinite(Number(r.max))
        ? (Number(r.min) + Number(r.max)) / 2 : 0;
    };
    return {
      physical: mean('physicalDamage') * speed,
      elemental: ['fireDamage', 'coldDamage', 'lightningDamage'].reduce((sum, key) => sum + mean(key), 0) * speed,
      chaos: mean('chaosDamage') * speed,
    };
  }

  function equipRequirementText(item) {
    const requirements = item.requirements || {};
    const parts = [['level', '等级'], ['strength', '力量'], ['dexterity', '敏捷'], ['intelligence', '智慧']]
      .filter(([key]) => Number(requirements[key]) > 0)
      .map(([key, label]) => `${label} ${requirements[key]}`);
    return parts.length ? '需求 ' + parts.join(' · ') : '';
  }

  function equipBaseLines(item) {
    const rows = [];
    const seconds = (value) => Number(Number(value).toFixed(2));
    const flask = item.flask;
    if (flask) {
      if (flask.chargesPerUse != null && flask.chargesMax != null) rows.push(`单次使用/充能上限 ${flask.chargesPerUse}/${flask.chargesMax}`);
      if (flask.durationSeconds != null) rows.push(`持续 ${seconds(flask.durationSeconds)} 秒`);
      if (flask.lifeRecovery) rows.push(`回复生命 ${flask.lifeRecovery}`);
      if (flask.manaRecovery) rows.push(`回复魔力 ${flask.manaRecovery}`);
    }
    if (item.tincture) {
      const noManaBurn = equipRawAffixes(item).some((a) => Object.hasOwn(a.magics || {}, '6312'));
      if (noManaBurn) rows.push('不会随时间施加魔力燃烧');
      else if (item.tincture.manaBurnIntervalSeconds != null) rows.push(`魔力燃烧间隔 ${seconds(item.tincture.manaBurnIntervalSeconds)} 秒`);
      if (item.tincture.cooldownSeconds != null) rows.push(`冷却 ${seconds(item.tincture.cooldownSeconds)} 秒`);
    }
    const ranges = equipDamageRanges(item);
    for (const [key, label] of [['physicalDamage', '物理伤害'], ['fireDamage', '火焰伤害'], ['coldDamage', '冰霜伤害'], ['lightningDamage', '闪电伤害'], ['chaosDamage', '混沌伤害']]) {
      if (ranges[key]?.min != null && ranges[key]?.max != null) rows.push(`${label} ${ranges[key].min}～${ranges[key].max}`);
    }
    for (const [key, label] of [['attackSpeed', '攻速'], ['criticalStrikeChance', '暴击率'], ['armour', '护甲'], ['evasion', '闪避'], ['energyShield', '能量护盾']]) {
      if (item[key] != null) rows.push(label + ' ' + item[key] + (key === 'criticalStrikeChance' ? '%' : ''));
    }
    const damage = equipDps(item);
    if (damage) for (const [key, label] of [['physical', '物理'], ['elemental', '元素'], ['chaos', '混沌']]) {
      const value = Number(damage[key].toFixed(2));
      if (value > 0) rows.push(`${label} DPS ${value}`);
    }
    return rows;
  }

  function equipmentCardElement(item) {
    const card = document.createElement('article');
    card.className = `equipCard equipR${Number(item.rarity) || 0}`;
    const head = document.createElement('div');
    head.className = 'equipCardHead';
    const name = document.createElement('strong');
    name.className = 'equipCardName';
    name.textContent = String(item.name || item.baseName || item.id || '未命名装备');
    head.append(name);
    const badges = [];
    if (item.corrupted) badges.push('已腐化');
    if (item.isCopy) badges.push('镜像');
    if (item.previewActive) badges.push('辛格拉的发辫');
    if (badges.length) {
      const badge = document.createElement('span');
      badge.className = 'equipBadge';
      badge.textContent = badges.join(' · ');
      head.append(badge);
    }
    card.append(head);

    const identity = [];
    if (item.baseName && item.baseName !== item.name) identity.push(item.baseName);
    if (item.itemLevel != null) identity.push(`物等 ${item.itemLevel}`);
    if (item.quality) identity.push(`品质 ${item.quality}%`);
    const influences = Array.isArray(item.influences) ? item.influences.map(equipInfluenceName).filter(Boolean) : [];
    if (influences.length) identity.push(influences.join(' · '));
    const sockets = equipSocketText(item);
    if (sockets) identity.push(`孔位 ${sockets}`);
    if (identity.length) {
      const meta = document.createElement('div');
      meta.className = 'equipMeta';
      meta.textContent = identity.join(' · ');
      card.append(meta);
    }

    const base = equipBaseLines(item);
    if (base.length) {
      const meta = document.createElement('div');
      meta.className = 'equipMeta';
      meta.textContent = base.join(' · ');
      card.append(meta);
    }
    const requirement = equipRequirementText(item);
    if (requirement) {
      const meta = document.createElement('div');
      meta.className = 'equipMeta';
      meta.textContent = requirement;
      card.append(meta);
    }

    const affixBox = document.createElement('div');
    affixBox.className = 'equipAffixes';
    for (const affix of equipDisplayAffixes(item)) {
      const label = equipAffixLabel(affix);
      const entries = Object.entries(affix.magics || {});
      entries.forEach(([key, values], index) => {
        const line = document.createElement('div');
        line.className = 'equipAffix';
        if (affix.isLocked) line.classList.add('equipFractured');
        if (affix.isCrafted) line.classList.add('equipCrafted');
        if (affix.source === 'corrupted') line.classList.add('equipCorruptedAffix');
        const labelEl = document.createElement('span');
        labelEl.className = 'equipAffixLabel';
        labelEl.textContent = index > 0 && ['prefix', 'suffix'].includes(affix.source) ? '' : label;
        const textEl = document.createElement('span');
        textEl.className = 'equipAffixText';
        textEl.textContent = equipMagicLine(key, values, item);
        line.append(labelEl, textEl);
        affixBox.append(line);
      });
    }
    if (affixBox.children.length) card.append(affixBox);
    return card;
  }

  function renderEquipmentResults() {
    const results = $('equipmentResults');
    const data = lastEquipmentScan;
    if (!data) { results.replaceChildren(); results.classList.remove('equipExpanded'); return; }
    const showDetails = settings.equipDetail === true;
    results.classList.toggle('equipExpanded', showDetails);
    const frag = document.createDocumentFragment();
    for (const entry of data.entries) {
      const counts = [];
      if (data.bag) counts.push(`背包 ${entry.bag.length} 件`);
      if (data.storage) counts.push(`储藏 ${entry.storage.length} 件`);
      row(frag, entry.name, counts.join(' / '), entry.name);
      if (!showDetails) continue;
      for (const [items, label] of [[entry.bag, '背包'], [entry.storage, '储藏']]) {
        if (!items.length) continue;
        const title = document.createElement('div');
        title.className = 'equipGroupTitle';
        title.textContent = `${entry.name} · ${label}（${items.length} 件）`;
        frag.append(title);
        for (const item of items) frag.append(equipmentCardElement(item));
      }
    }
    results.replaceChildren(frag);
  }

  function clearEquipmentResults() {
    lastEquipmentScan = null;
    $('equipmentResults').replaceChildren();
    $('equipmentResults').classList.remove('equipExpanded');
  }

  const EQUIP_DETAIL_PAGE_SIZE = 30;
  const EQUIP_DETAIL_TARGETS = Object.freeze([
    { key: 'storage', paneId: 'rc-tabs-1-panel-storage', hostId: 'idlepoe-storage-details', storage: true, label: '储藏装备' },
  ]);
  const equipDetailViews = Object.fromEntries(EQUIP_DETAIL_TARGETS.map((target) => [target.key, {
    ...target, host: null, shadow: null, head: null, body: null,
    page: 1, total: 0, pages: 1, items: [], loading: false, error: '', requestId: 0,
    wasActive: false, lastPluginStyleClick: 0,
  }]));
  let equipDetailPaneSyncStarted = false;
  const BACKPACK_PANE_ID = 'rc-tabs-1-panel-backpack';
  const BACKPACK_THEME_VARS = Object.freeze([
    '--sm-bg', '--sm-card', '--sm-fg', '--sm-muted', '--sm-accent', '--sm-border',
    '--sm-hover', '--sm-active', '--sm-magic', '--sm-rare', '--sm-unique', '--sm-tags',
  ]);
  const BACKPACK_THEME_FALLBACK = Object.freeze({
    '--sm-bg': '#fff', '--sm-card': '#faf9f6', '--sm-fg': '#35332e', '--sm-muted': '#7b7467',
    '--sm-accent': '#8a6b35', '--sm-border': '#dfd8ca', '--sm-hover': '#f4efe5', '--sm-active': '#eee3cd',
    '--sm-magic': '#535ba5', '--sm-rare': '#827000', '--sm-unique': '#a35221', '--sm-tags': '#876936',
  });
  let backpackEnhanceObserver = null;
  let backpackObservedPane = null;
  let backpackEnhanceTimer = null;

  function ensureEquipDetailPageStyle() {
    let style = document.getElementById('idlepoe-equip-detail-page-style');
    if (!style) {
      style = document.createElement('style');
      style.id = 'idlepoe-equip-detail-page-style';
      (document.head || document.documentElement).append(style);
    }
    style.textContent = [
      'html[data-idlepoe-equip-detail="off"] #fpoe-stash-manager { display:none !important; }',
      'html[data-idlepoe-equip-detail="off"] .ant-tabs-tabpane.sm-replaced > :not(#fpoe-stash-manager) { display:block !important; }',
      '.ant-tabs-tabpane.idlepoe-equip-replaced > :not(#idlepoe-storage-details) { display:none !important; }',
      '#idlepoe-storage-details { display:block; padding:10px 12px; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .backpack { display:grid !important; grid-template-columns:repeat(auto-fill,minmax(230px,1fr)) !important; gap:10px !important; align-items:stretch; margin-top:10px; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .backpack > .idlepoe-bp-item { display:flex !important; flex-direction:column !important; gap:5px !important; min-width:0; min-height:150px; padding:10px !important; background:var(--sm-card, #faf9f6) !important; color:var(--sm-fg, #35332e) !important; border:1px solid var(--sm-border, #dfd8ca) !important; border-top:2px solid var(--sm-muted, #7b7467) !important; border-radius:5px !important; box-shadow:none !important; text-align:left; cursor:default !important; font:14px/1.5 system-ui,sans-serif !important; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .backpack > .idlepoe-bp-item[data-rarity="2"] { border-top-color:var(--sm-magic, #535ba5) !important; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .backpack > .idlepoe-bp-item[data-rarity="3"] { border-top-color:var(--sm-rare, #827000) !important; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .backpack > .idlepoe-bp-item[data-rarity="4"] { border-top-color:var(--sm-unique, #a35221) !important; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item > .popover-container { display:block !important; position:relative; margin:0 !important; padding:0 !important; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item > .popover-container > div, #rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item > .popover-container > div > .equipment-container { display:block !important; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .equip-name { display:flex !important; align-items:center; gap:.3em; min-width:0; margin:0; white-space:normal; font:inherit; color:inherit; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .equip-name > .equip-name-text { order:1; flex:1; min-width:0; overflow-wrap:anywhere; font-weight:600; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .equip-name.r-magic .equip-name-text { color:var(--sm-magic, #535ba5); }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .equip-name.r-rare .equip-name-text { color:var(--sm-rare, #827000); }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .equip-name.r-unique .equip-name-text { color:var(--sm-unique, #a35221); }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .equip-name > :not(.equip-name-text):not(.equipment-influences):not(.equipment-passive-bindings) { display:none !important; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .equip-name > .equipment-influences { display:contents; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .equip-name > .equipment-influences > .influence-icon { order:2; flex:0 0 1.25em; width:1.25em; height:1.25em; max-width:1.25em; object-fit:contain; margin:0; vertical-align:middle; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .equip-name > .equipment-influences > .influence-icon:first-child, #rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .equip-name > .equipment-influences > .influence-icon:nth-child(2):nth-last-child(n+2), #rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .equip-name > .equipment-influences > .influence-icon:nth-child(3):nth-last-child(n+3) { order:0; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .equip-name > .equipment-passive-bindings { display:inline-flex; align-items:center; gap:.15em; order:3; flex:none; font-size:.8em; line-height:1.25; padding:.1em .25em; border:1px solid var(--sm-accent, #8a6b35); border-radius:3px; color:var(--sm-accent, #8a6b35); background:var(--sm-active, #eee3cd); }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .equip-name > .equipment-passive-bindings svg { width:1em; height:1em; }',
      '#rc-tabs-1-panel-backpack.idlepoe-bp-on .idlepoe-bp-item .action-bar { display:none !important; }',
      '.idlepoe-bp-detail { display:flex; flex:1; flex-direction:column; gap:5px; min-width:0; font-size:14px; line-height:1.5; text-align:left; }',
      '.idlepoe-bp-meta { font-size:12px; color:var(--sm-muted, #7b7467); overflow-wrap:anywhere; }',
      '.idlepoe-bp-tags { display:flex; flex-wrap:wrap; gap:4px 10px; font-size:12px; color:var(--sm-tags, #876936); }',
      '.idlepoe-bp-tags:empty { display:none; }',
      '.idlepoe-bp-affixes { display:flex; flex-direction:column; gap:1px; flex:1; min-width:0; font-size:12px; color:var(--sm-magic, #535ba5); }',
      '.idlepoe-bp-affix-line { display:grid; grid-template-columns:2.5em minmax(0,1fr); column-gap:.4em; align-items:baseline; }',
      '.idlepoe-bp-affix-line.bp-section-start { border-top:1px solid var(--sm-border, #dfd8ca); margin-top:0; padding-top:0; }',
      '.idlepoe-bp-affix-label { white-space:nowrap; }',
      '.idlepoe-bp-affix-text { min-width:0; overflow-wrap:anywhere; white-space:pre-line; }',
      '.idlepoe-bp-affix-line.bp-fractured .idlepoe-bp-affix-text { color:#a29162; }',
      '.idlepoe-bp-affix-line.bp-crafted .idlepoe-bp-affix-text { color:#00a8b5; }',
      '.idlepoe-bp-affix-line.bp-corrupted .idlepoe-bp-affix-text { color:#8a6900; }',
      '.idlepoe-bp-corrupted { color:#c00; }',
      '.idlepoe-bp-copied { color:#187000; }',
      '.idlepoe-bp-hinekora { color:#8b329e; }',
      '.idlepoe-bp-actions { display:flex; flex-wrap:wrap; gap:4px; align-items:center; margin-top:auto; padding-top:4px; font-size:12px; color:var(--sm-muted, #7b7467); }',
      '.idlepoe-bp-action { cursor:pointer; border:1px solid var(--sm-border, #dfd8ca); border-radius:4px; background:transparent; color:var(--sm-accent, #8a6b35); padding:2px 6px; font:inherit; line-height:18px; }',
      '.idlepoe-bp-action:hover { background:var(--sm-hover, #f4efe5); border-color:var(--sm-accent, #8a6b35); }',
      '.idlepoe-bp-action:disabled { opacity:.4; cursor:default; }',
    ].join('\n');
    return style;
  }

  function equipPaneShadowCss() {
    const base = root.querySelector('style')?.textContent || '';
    return base + `
      :host { display:block; font-family:inherit; }
      .epWrap { display:grid; gap:8px; }
      .epHead { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px;
        padding:6px 9px; background:var(--gold); border:2px solid var(--ink); box-shadow:2px 2px 0 var(--ink); }
      .epHead strong { font-size:15px; }
      .epTools { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
      .epMeta { font-weight:500; font-size:12px; }
      .epBody { display:grid; gap:4px; max-height:min(78dvh, 900px); overflow:auto; padding:2px; }
      .epMessage { padding:10px; font-weight:500; }
      .epMessage[data-error=true] { color:#a91b2c; }
    `;
  }

  function equipPaneButton(label, onClick, disabled) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.disabled = Boolean(disabled);
    button.addEventListener('click', onClick);
    return button;
  }

  function ensureEquipPaneHost(view, pane) {
    if (view.host?.isConnected && view.host.parentElement === pane) return view.host;
    view.host?.remove();
    const host = document.createElement('section');
    host.id = view.hostId;
    host.setAttribute('aria-label', view.label + '详情');
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = equipPaneShadowCss();
    const wrap = document.createElement('div');
    wrap.className = 'epWrap';
    const head = document.createElement('div');
    head.className = 'epHead';
    const body = document.createElement('div');
    body.className = 'epBody';
    wrap.append(head, body);
    shadow.append(style, wrap);
    view.host = host;
    view.shadow = shadow;
    view.head = head;
    view.body = body;
    pane.prepend(host);
    return host;
  }

  function renderEquipPaneView(view) {
    if (!view.host || !view.head || !view.body) return;
    const title = document.createElement('strong');
    title.textContent = `${view.label}详情（共 ${view.total || 0} 件）`;
    const tools = document.createElement('div');
    tools.className = 'epTools';
    const meta = document.createElement('span');
    meta.className = 'epMeta';
    meta.textContent = `${view.page} / ${view.pages} 页`;
    const prev = equipPaneButton('上一页', () => {
      if (!view.loading && view.page > 1) void loadEquipPanePage(view, view.page - 1);
    }, view.loading || view.page <= 1);
    const next = equipPaneButton('下一页', () => {
      if (!view.loading && view.page < view.pages) void loadEquipPanePage(view, view.page + 1);
    }, view.loading || view.page >= view.pages);
    const refresh = equipPaneButton('刷新', () => {
      if (!view.loading) void loadEquipPanePage(view, view.page);
    }, view.loading);
    tools.append(prev, meta, next, refresh);
    view.head.replaceChildren(title, tools);
    view.body.replaceChildren();
    if (view.loading && !view.items.length) {
      const message = document.createElement('div');
      message.className = 'epMessage';
      message.textContent = '正在读取…';
      view.body.append(message);
      return;
    }
    if (view.error) {
      const message = document.createElement('div');
      message.className = 'epMessage';
      message.dataset.error = 'true';
      message.textContent = '读取失败：' + view.error;
      view.body.append(message, equipPaneButton('重试', () => {
        if (!view.loading) void loadEquipPanePage(view, view.page);
      }, false));
      return;
    }
    if (!view.items.length) {
      const message = document.createElement('div');
      message.className = 'epMessage';
      message.textContent = '没有装备。';
      view.body.append(message);
      return;
    }
    const frag = document.createDocumentFragment();
    for (const item of view.items) frag.append(equipmentCardElement(item));
    view.body.append(frag);
  }

  async function loadEquipPanePage(view, page) {
    const id = character();
    if (!id) {
      view.error = '请先登录并进入角色。';
      renderEquipPaneView(view);
      return;
    }
    const requestId = ++view.requestId;
    view.page = Math.max(1, Math.trunc(Number(page)) || 1);
    view.loading = true;
    view.error = '';
    renderEquipPaneView(view);
    try {
      const data = await api(id, `/character/backpack/${view.page}`, {
        params: { storage: view.storage, pageSize: EQUIP_DETAIL_PAGE_SIZE },
      });
      if (requestId !== view.requestId) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      const total = Number(data?.total) || 0;
      view.total = total;
      view.pages = Math.max(1, Math.ceil(total / EQUIP_DETAIL_PAGE_SIZE));
      view.items = items;
      view.loading = false;
      if (view.page > view.pages) {
        void loadEquipPanePage(view, view.pages);
        return;
      }
      renderEquipPaneView(view);
    } catch (error) {
      if (requestId !== view.requestId) return;
      view.loading = false;
      view.error = error?.message || String(error);
      renderEquipPaneView(view);
    }
  }

  function unmountEquipPaneView(view) {
    view.requestId += 1;
    view.host?.remove();
    view.host = null;
    view.shadow = null;
    view.head = null;
    view.body = null;
    view.items = [];
    view.total = 0;
    view.pages = 1;
    view.loading = false;
    view.error = '';
    view.wasActive = false;
  }

  function equipBackpackThemeApply(pane) {
    const source = document.getElementById('fpoe-stash-manager');
    const computed = source ? getComputedStyle(source) : null;
    for (const name of BACKPACK_THEME_VARS) {
      const value = computed?.getPropertyValue(name)?.trim();
      pane.style.setProperty(name, value || BACKPACK_THEME_FALLBACK[name]);
    }
  }

  function equipBackpackThemeClear(pane) {
    for (const name of BACKPACK_THEME_VARS) pane.style.removeProperty(name);
  }

  function equipHashText(value) {
    let hash = 5381;
    for (let i = 0; i < value.length; i += 1) hash = ((hash * 33) ^ value.charCodeAt(i)) >>> 0;
    return hash.toString(36);
  }

  function collectBackpackEquipment(bp) {
    const found = new Map();
    const seen = new Set();
    const walk = (vnode) => {
      if (!vnode || typeof vnode !== 'object' || seen.has(vnode)) return;
      seen.add(vnode);
      if (Array.isArray(vnode)) {
        for (const child of vnode) walk(child);
        return;
      }
      const equipment = vnode.component?.props?.equipment;
      if (equipment?.id && vnode.el?.nodeType === 1 && bp.contains(vnode.el)) {
        let card = vnode.el.closest?.('.equipment-container');
        while (card && card.parentElement !== bp) card = card.parentElement;
        if (card && card.parentElement === bp) found.set(card, equipment);
      }
      walk(vnode.component?.subTree);
      walk(vnode.suspense?.activeBranch);
      walk(vnode.children);
    };
    const root = document.querySelector('#app');
    walk(root?._vnode || root?.__vue_app__?._instance?.vnode || null);
    return found;
  }

  function appendBackpackMeta(parent, text) {
    if (!text) return;
    const line = document.createElement('div');
    line.className = 'idlepoe-bp-meta';
    line.textContent = text;
    parent.append(line);
  }

  function buildBackpackDetailElement(item, actionBar) {
    const detail = document.createElement('div');
    detail.className = 'idlepoe-bp-detail';

    const identity = [];
    if (item.baseName) identity.push(item.baseName);
    if (item.itemLevel != null) identity.push('物等 ' + item.itemLevel);
    if (item.quality) identity.push('品质 ' + item.quality + '%');
    appendBackpackMeta(detail, identity.join(' · '));

    const tags = document.createElement('div');
    tags.className = 'idlepoe-bp-tags';
    const influences = Array.isArray(item.influences) ? item.influences.map(equipInfluenceName).filter(Boolean) : [];
    if (influences.length) {
      const span = document.createElement('span');
      span.textContent = influences.join(' · ');
      tags.append(span);
    }
    const sockets = equipSocketText(item);
    if (sockets) {
      const span = document.createElement('span');
      span.textContent = '孔位 ' + sockets;
      tags.append(span);
    }
    if (item.corrupted) {
      const span = document.createElement('span');
      span.className = 'idlepoe-bp-corrupted';
      span.textContent = '已腐化';
      tags.append(span);
    }
    if (item.isCopy) {
      const span = document.createElement('span');
      span.className = 'idlepoe-bp-copied';
      span.textContent = '镜像';
      tags.append(span);
    }
    if (item.previewActive) {
      const span = document.createElement('span');
      span.className = 'idlepoe-bp-hinekora';
      span.textContent = '辛格拉的发辫';
      tags.append(span);
    }
    if (tags.children.length) detail.append(tags);

    appendBackpackMeta(detail, equipBaseLines(item).join(' · '));
    appendBackpackMeta(detail, equipRequirementText(item));

    const affixes = equipDisplayAffixes(item);
    if (affixes.length) {
      const box = document.createElement('div');
      box.className = 'idlepoe-bp-affixes';
      let lastGroup = null;
      for (const affix of affixes) {
        const label = equipAffixLabel(affix);
        const group = ['prefix', 'suffix', 'explicit'].includes(affix.source) ? 'explicit' : affix.source;
        const entries = Object.entries(affix.magics || {});
        entries.forEach(([key, values], index) => {
          const line = document.createElement('div');
          line.className = 'idlepoe-bp-affix-line';
          if (lastGroup !== null && lastGroup !== group) line.classList.add('bp-section-start');
          if (affix.isLocked) line.classList.add('bp-fractured');
          if (affix.isCrafted) line.classList.add('bp-crafted');
          if (affix.source === 'corrupted') line.classList.add('bp-corrupted');
          const labelEl = document.createElement('span');
          labelEl.className = 'idlepoe-bp-affix-label';
          labelEl.textContent = index > 0 && ['prefix', 'suffix'].includes(affix.source) ? '' : label;
          const textEl = document.createElement('span');
          textEl.className = 'idlepoe-bp-affix-text';
          textEl.textContent = equipMagicLine(key, values, item);
          line.append(labelEl, textEl);
          box.append(line);
          lastGroup = group;
        });
      }
      if (box.children.length) detail.append(box);
    }

    if (actionBar) {
      const actions = document.createElement('div');
      actions.className = 'idlepoe-bp-actions';
      const buttons = [...actionBar.querySelectorAll('button, a-button')];
      buttons.forEach((nativeButton, index) => {
        const label = nativeButton.textContent.trim().replace(/\s+/g, ' ');
        if (!label) return;
        const disabled = nativeButton.disabled === true || nativeButton.getAttribute('disabled') !== null
          || nativeButton.getAttribute('aria-disabled') === 'true' || nativeButton.classList.contains('ant-btn-loading');
        const proxy = document.createElement('button');
        proxy.type = 'button';
        proxy.className = 'idlepoe-bp-action';
        proxy.textContent = label;
        proxy.disabled = disabled;
        proxy.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          const card = detail.closest('.idlepoe-bp-item');
          const bar = card?.querySelector('.action-bar');
          if (!bar) return;
          const currentButtons = [...bar.querySelectorAll('button, a-button')];
          const current = currentButtons.find((button) => button.textContent.trim().replace(/\s+/g, ' ') === label)
            || currentButtons[index];
          if (current && current.disabled !== true && current.getAttribute('aria-disabled') !== 'true'
            && !current.classList.contains('ant-btn-loading')) current.click();
        });
        actions.append(proxy);
      });
      if (actions.children.length) detail.append(actions);
    }
    return detail;
  }

  function enhanceBackpackCards() {
    if (settings.equipDetail !== true) return;
    const pane = document.getElementById(BACKPACK_PANE_ID);
    if (!pane) return;
    const bp = pane.querySelector('.backpack');
    if (!bp) return;
    const equipmentByCard = collectBackpackEquipment(bp);
    for (const card of [...bp.children]) {
      if (!card.classList?.contains('equipment-container')) continue;
      const equipment = equipmentByCard.get(card);
      if (!equipment) continue;
      const actionBar = card.querySelector('.action-bar');
      const actionState = actionBar
        ? [...actionBar.querySelectorAll('button, a-button')].map((button) => {
          const label = button.textContent.trim().replace(/\s+/g, ' ');
          const disabled = button.disabled === true || button.getAttribute('disabled') !== null
            || button.getAttribute('aria-disabled') === 'true' || button.classList.contains('ant-btn-loading');
          return label + ':' + (disabled ? '1' : '0');
        }).join('|')
        : '';
      const signature = equipHashText(JSON.stringify(equipment) + '|' + actionState);
      const existing = card.querySelector(':scope > .idlepoe-bp-detail');
      if (card.classList.contains('idlepoe-bp-item') && card.dataset.idlepoeBpSig === signature && existing) continue;
      card.classList.add('idlepoe-bp-item');
      card.dataset.idlepoeBpSig = signature;
      card.dataset.rarity = String(Number(equipment.rarity) || 0);
      const detail = buildBackpackDetailElement(equipment, actionBar);
      if (existing) existing.replaceWith(detail);
      else card.append(detail);
    }
  }

  function cleanupBackpackEnhancement(pane) {
    if (backpackEnhanceTimer) {
      clearTimeout(backpackEnhanceTimer);
      backpackEnhanceTimer = null;
    }
    if (backpackEnhanceObserver) {
      backpackEnhanceObserver.disconnect();
      backpackEnhanceObserver = null;
      backpackObservedPane = null;
    }
    const target = pane || document.getElementById(BACKPACK_PANE_ID);
    if (!target) return;
    target.classList.remove('idlepoe-bp-on');
    equipBackpackThemeClear(target);
    for (const card of target.querySelectorAll('.backpack > .equipment-container, .backpack > .idlepoe-bp-item')) {
      card.classList.remove('idlepoe-bp-item');
      delete card.dataset.idlepoeBpSig;
      delete card.dataset.rarity;
      card.querySelector(':scope > .idlepoe-bp-detail')?.remove();
    }
  }

  function scheduleBackpackEnhance(delay = 80) {
    if (backpackEnhanceTimer) return;
    backpackEnhanceTimer = setTimeout(() => {
      backpackEnhanceTimer = null;
      enhanceBackpackCards();
    }, delay);
  }

  function ensureBackpackObserver(pane) {
    if (backpackEnhanceObserver) backpackEnhanceObserver.disconnect();
    backpackObservedPane = pane;
    backpackEnhanceObserver = new MutationObserver((mutations) => {
      if (settings.equipDetail !== true) return;
      const relevant = mutations.some((mutation) => {
        const target = mutation.target?.nodeType === 1 ? mutation.target : mutation.target?.parentElement;
        if (target?.closest?.('.backpack')) return true;
        return [...mutation.addedNodes].some((node) => node.nodeType === 1
          && (node.matches?.('.backpack') || node.querySelector?.('.backpack')));
      });
      if (relevant) scheduleBackpackEnhance();
    });
    backpackEnhanceObserver.observe(pane, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'disabled', 'aria-disabled'],
    });
  }

  function syncBackpackEquipDetail() {
    const oldHost = document.getElementById('idlepoe-backpack-details');
    if (oldHost) oldHost.remove();
    const pane = document.getElementById(BACKPACK_PANE_ID);
    const on = settings.equipDetail === true;
    if (!on) {
      if (pane && (pane.classList.contains('idlepoe-bp-on') || pane.querySelector('.idlepoe-bp-detail'))) {
        cleanupBackpackEnhancement(pane);
      } else if (backpackEnhanceObserver) {
        backpackEnhanceObserver.disconnect();
        backpackEnhanceObserver = null;
        backpackObservedPane = null;
        if (backpackEnhanceTimer) {
          clearTimeout(backpackEnhanceTimer);
          backpackEnhanceTimer = null;
        }
      }
      return;
    }
    if (!pane) {
      if (backpackEnhanceObserver) {
        backpackEnhanceObserver.disconnect();
        backpackEnhanceObserver = null;
        backpackObservedPane = null;
        if (backpackEnhanceTimer) {
          clearTimeout(backpackEnhanceTimer);
          backpackEnhanceTimer = null;
        }
      }
      return;
    }
    pane.classList.remove('idlepoe-equip-replaced');
    pane.classList.add('idlepoe-bp-on');
    equipBackpackThemeApply(pane);
    if (!backpackEnhanceObserver || backpackObservedPane !== pane) {
      ensureBackpackObserver(pane);
      scheduleBackpackEnhance(0);
    }
  }

  function syncEquipDetailPanes() {
    ensureEquipDetailPageStyle();
    const on = settings.equipDetail === true;
    document.documentElement.dataset.idlepoeEquipDetail = on ? 'on' : 'off';
    syncBackpackEquipDetail();
    for (const view of Object.values(equipDetailViews)) {
      const pane = document.getElementById(view.paneId);
      if (!pane) {
        if (view.host) unmountEquipPaneView(view);
        continue;
      }
      if (!on) {
        if (view.key === 'storage' && pane.classList.contains('sm-replaced')) pane.classList.remove('sm-replaced');
        pane.classList.remove('idlepoe-equip-replaced');
        if (view.host) unmountEquipPaneView(view);
        continue;
      }
      if (view.key === 'storage') {
        const plugin = pane.querySelector(':scope > #fpoe-stash-manager');
        if (plugin) {
          pane.classList.remove('idlepoe-equip-replaced');
          if (view.host) unmountEquipPaneView(view);
          const grid = plugin.querySelector('.sm-grid');
          const needsCards = plugin.classList.contains('sm-native')
            || (grid && !grid.classList.contains('sm-view-cards'))
            || (!grid && !plugin.classList.contains('sm-native'));
          if (needsCards && Date.now() - view.lastPluginStyleClick > 1500) {
            const cardsButton = plugin.querySelector('button[data-style="cards"]');
            if (cardsButton) {
              view.lastPluginStyleClick = Date.now();
              cardsButton.click();
            }
          }
          if (!plugin.classList.contains('sm-native') && !pane.classList.contains('sm-replaced')) {
            pane.classList.add('sm-replaced');
          }
          continue;
        }
      }
      const active = pane.classList.contains('ant-tabs-tabpane-active');
      ensureEquipPaneHost(view, pane);
      pane.classList.add('idlepoe-equip-replaced');
      if (active && !view.wasActive) {
        view.wasActive = true;
        void loadEquipPanePage(view, view.page);
      } else if (!active) {
        view.wasActive = false;
      }
    }
  }

  function startEquipDetailPaneSync() {
    if (equipDetailPaneSyncStarted) return;
    equipDetailPaneSyncStarted = true;
    ensureEquipDetailPageStyle();
    syncEquipDetailPanes();
    refreshEquipDetailFormatter();
    setInterval(syncEquipDetailPanes, 1000);
    document.addEventListener('click', () => setTimeout(syncEquipDetailPanes, 80), true);
  }

  async function scanEquipment() {
    const { names, bag, storage, match } = settings;
    const wantDetail = settings.equipDetail === true;
    if (!names.length || (!bag && !storage)) throw new Error('请添加装备名并勾选扫描范围。');
    const id = requireCharacter();
    const formatterPromise = wantDetail ? loadEquipmentFormatter().catch(() => null) : Promise.resolve(null);
    const collect = async (keyword, stored) => {
      const items = await readPages(page => api(id, `/character/backpack/${page}`, {
        params: { keyword, storage: stored },
      }), 'items');
      if (match === 'keyword') return items;
      return items.filter(item => (match === 'base' ? item.baseName : item.name) === keyword);
    };
    const entries = [];
    for (const name of names) {
      const entry = { name, bag: [], storage: [] };
      if (bag) entry.bag = await collect(name, false);
      if (storage) entry.storage = await collect(name, true);
      entries.push(entry);
    }
    requireCharacter(id);
    if (settings.names !== names || settings.match !== match || settings.bag !== bag
      || settings.storage !== storage || settings.equipDetail !== wantDetail) {
      throw new Error('检查条件已更改，请重新检查。');
    }
    if (wantDetail) await formatterPromise;
    lastEquipmentScan = { entries, bag, storage };
    renderEquipmentResults();
    status(`已检查 ${names.length} 个名称${wantDetail ? '，已展开装备详情' : ''}。`);
  }

  async function session(id, signal) {
    const data = await api(id, '/atlas/session', { signal });
    if (!Array.isArray(data?.queue) || !Object.hasOwn(data, 'active')) throw new Error('无法识别当前地图队列。');
    return data;
  }

  const queueLimit = state => int(state.queueMax, 20, 1, 1000);

  function readMapBag(id, signal) {
    return readPages(page => api(id, '/atlas/backpack', {
      params: { page, pageSize: 100, excludeQueued: true }, signal,
    }), 'maps');
  }

  async function mapStats() {
    const id = requireCharacter();
    const maps = await readMapBag(id);
    const state = await session(id);
    requireCharacter(id);
    const queued = new Set(state.queue.map(entry => String(entry.map?.id ?? entry.id)));
    const activeId = state.active?.map?.id;
    const stock = maps.filter(map => !queued.has(String(map.id)) && String(map.id) !== String(activeId));
    const counts = new Map();
    for (const map of stock) {
      const tier = Number(map.tier) || 0;
      counts.set(tier, (counts.get(tier) ?? 0) + 1);
    }
    const results = document.createDocumentFragment();
    for (const [tier, count] of [...counts].sort(([a], [b]) => b - a)) {
      row(results, tier ? `T${tier}` : '无阶级', `${count} 张`);
    }
    $('mapResults').replaceChildren(results);
    $('mapSummary').textContent = `未入队 ${stock.length} 张 · 已入队 ${state.queue.length}/${queueLimit(state)}${state.active ? ' · 进行中 1 场' : ''}`;
    status('地图统计已刷新。');
  }

  function chooseUpgradeForThreshold(tiers, targetTier) {
    if (!Number.isInteger(targetTier) || targetTier < 2 || targetTier > 16) return null;
    const counts = new Map();
    for (const item of Array.isArray(tiers) ? tiers : []) {
      const tier = Number(item?.tier);
      const count = Number(item?.autoSelectableCount);
      if (Number.isInteger(tier) && tier >= 1 && tier < targetTier && Number.isFinite(count) && count > 0) {
        counts.set(tier, count);
      }
    }
    let startTier = 0;
    for (let tier = 1; tier < targetTier; tier += 1) {
      if ((counts.get(tier) || 0) >= 3) { startTier = tier; break; }
    }
    if (!startTier) return null;
    let quantity = 0;
    for (let tier = startTier; tier < targetTier; tier += 1) {
      quantity = Math.floor((quantity + (counts.get(tier) || 0)) / 3);
    }
    if (quantity < 1) return null;
    return { startTier, targetTier, quantity };
  }

  async function upgradeMapsBeforeDiscard(id, targetTier) {
    let rounds = 0;
    let produced = 0;
    let consumed = 0;
    for (let round = 0; round < 50; round += 1) {
      const materials = await api(id, '/shop/recipes/materials');
      requireCharacter(id);
      const plan = chooseUpgradeForThreshold(materials?.regularMapTiers, targetTier);
      if (!plan) break;
      const result = await api(id, '/shop/recipes/map-upgrade/batch', {
        body: { tier: plan.startTier, targetTier: plan.targetTier, quantity: plan.quantity },
      });
      requireCharacter(id);
      const roundQuantity = Number(result?.quantity) || 0;
      const roundConsumed = Number(result?.consumedCount) || 0;
      rounds += 1;
      produced += roundQuantity;
      consumed += roundConsumed;
      log('info', '地图', '丢弃前自动升阶', {
        round: rounds, startTier: plan.startTier, targetTier: plan.targetTier,
        requested: plan.quantity, produced: roundQuantity, consumed: roundConsumed,
      });
      if (roundQuantity <= 0) break;
    }
    return { rounds, produced, consumed };
  }

  async function destroyLowTierMaps() {
    const threshold = int($('mapDestroyBelow').value, 14, 1, 17);
    const keepUnique = $('mapDestroyKeepUnique').checked;
    const id = requireCharacter();
    const targetTier = Math.min(threshold, 16);
    const collectTargets = async () => {
      const [maps, state] = await Promise.all([readMapBag(id), session(id)]);
      requireCharacter(id);
      const queuedIds = new Set((state.queue ?? []).map((entry) => String(entry.map?.id ?? entry.id)));
      if (state.active?.map?.id) queuedIds.add(String(state.active.map.id));
      return maps.filter((map) => {
        const tier = Number(map?.tier);
        if (!Number.isFinite(tier) || tier < 1 || tier >= threshold) return false;
        if (queuedIds.has(String(map.id))) return false;
        if (keepUnique && (map?.uniqueMapId || Number(map?.rarity) === 4)) return false;
        return true;
      });
    };
    const countTiers = (targets) => {
      const tierCounts = new Map();
      for (const map of targets) {
        const tier = Number(map.tier);
        tierCounts.set(tier, (tierCounts.get(tier) ?? 0) + 1);
      }
      return tierCounts;
    };
    const formatTiers = (tierCounts) => [...tierCounts].sort((a, b) => b[0] - a[0])
      .map(([tier, count]) => `T${tier}×${count}`).join('、');
    const initialTargets = await collectTargets();
    if (!initialTargets.length) {
      $('mapDestroyState').textContent = `没有可丢弃的低于 T${threshold} 阶地图${keepUnique ? '（已排除传奇地图）' : ''}。`;
      status('没有可丢弃的地图。');
      return;
    }
    const initialTierCounts = countTiers(initialTargets);
    const initialSummary = formatTiers(initialTierCounts);
    const label = `低于 T${threshold} 阶${keepUnique ? '（已排除传奇地图）' : ''}`;
    const upgradeNote = targetTier >= 2
      ? `确认后将先把低于 T${threshold} 阶的地图自动升阶，再丢弃剩余低于 T${threshold} 阶的地图。\n`
      : '';
    if (!window.confirm(`${upgradeNote}当前待处理${label}的地图，共 ${initialTargets.length} 张（${initialSummary}）。\n此操作不可撤销；已入队/进行中的地图不会被丢弃。`)) {
      $('mapDestroyState').textContent = '已取消丢弃。';
      status('已取消丢弃。');
      return;
    }
    let upgrade = { rounds: 0, produced: 0, consumed: 0 };
    if (targetTier >= 2) {
      $('mapDestroyState').textContent = `正在将低于 T${threshold} 阶的地图自动升阶…`;
      status(`正在将低于 T${threshold} 阶的地图自动升阶…`);
      upgrade = await upgradeMapsBeforeDiscard(id, targetTier);
      if (upgrade.produced > 0) {
        $('mapDestroyState').textContent = `已自动升阶：消耗 ${upgrade.consumed} 张，获得 ${upgrade.produced} 张 T${targetTier} 地图。`;
      }
    }
    const targets = await collectTargets();
    if (!targets.length) {
      const upgradeText = upgrade.produced > 0 ? `已升阶获得 ${upgrade.produced} 张 T${targetTier} 地图；` : '';
      $('mapDestroyState').textContent = `${upgradeText}没有剩余可丢弃的低于 T${threshold} 阶地图${keepUnique ? '（已排除传奇地图）' : ''}。`;
      status('没有剩余可丢弃的地图。');
      if (upgrade.produced > 0) await mapStats();
      return;
    }
    const tierCounts = countTiers(targets);
    $('mapDestroyState').textContent = `正在丢弃 ${targets.length} 张地图…`;
    status(`正在丢弃 ${targets.length} 张地图…`);
    const result = await api(id, '/atlas/destroyBatch', { body: { mapIds: targets.map((map) => String(map.id)) } });
    requireCharacter(id);
    log('info', '地图', '批量丢弃低阶地图', {
      belowTier: threshold, keepUnique, count: targets.length,
      tiers: Object.fromEntries(tierCounts), upgrade, result,
    });
    $('mapDestroyState').textContent = `已丢弃 ${targets.length} 张低于 T${threshold} 阶的地图。`;
    status('低阶地图已丢弃。');
    await mapStats();
  }

  function mapTargets(passives, pantheon) {
    if (!Array.isArray(passives?.objectives)) throw new Error('无法读取异界区域列表。');
    const names = new Map();
    for (const god of pantheon?.catalog?.gods ?? []) {
      for (const upgrade of god.upgrades ?? []) {
        if (upgrade.mapId && upgrade.bossName) names.set(upgrade.mapId, upgrade.bossName);
      }
    }
    return passives.objectives.filter(area => area.reachable !== false && area.requirement !== 'nightmare'
      && typeof area.name === 'string' && /^[a-z][a-z0-9_]*_map$/.test(area.baseMapId)
      && !FIXED_AREAS.has(area.baseMapId)).map(area => {
      const bossName = names.get(area.baseMapId);
      return { kind: 'map', id: area.baseMapId, name: bossName ? `${bossName} · ${area.name}` : area.name,
        group: bossName ? '地图首领' : '按区域选择', tier: area.tier };
    });
  }

  function arenaTargets(state) {
    return (state.fragmentArenas ?? []).filter(arena => typeof arena.mapKind === 'string' && arena.boss
      && Array.isArray(arena.fragments) && arena.fragments.length && arena.fragments.every(fragment => fragment.id
        && Number.isInteger(fragment.count ?? 1) && (fragment.count ?? 1) > 0)).map(arena => ({
      kind: 'arena', id: arena.mapKind, name: arena.boss, group: '碎片竞技场', fragments: arena.fragments,
    }));
  }

  function selectedBoss() { return catalog.get($('bossChoice').value); }

  function influenceLabel(value) {
    return ({ none: '无影响', searing_exarch: '红王影响', eater_of_worlds: '蓝王影响', maven: '贤主见证' })[value] || value || '无影响';
  }

  function effectiveBossInfluence() {
    if (settings.bossInfluence && settings.bossInfluence !== 'auto') return settings.bossInfluence;
    const current = localStorage.getItem(`atlas-influence.${catalogCharacter}`);
    return INFLUENCES.has(current) ? current : 'none';
  }

  function updateBossControls() {
    const boss = selectedBoss();
    const kind = boss?.kind || '';
    const isArena = kind === 'arena';
    const isExpedition = kind === 'expedition';
    const isMaven = kind === 'maven';
    const isInfluence = kind === 'influence';
    const mapMode = kind === 'map' || isInfluence;
    const busy = Boolean(run || mavenRun);
    const locked = busy || previewing || mavenPreviewing;
    $('bossChoice').disabled = locked || loadingTargets || !catalog.size;
    $('refreshBosses').disabled = locked || loadingTargets;
    for (const id of ['target', 'tier', 'afterBoss', 'arenaLimit', 'bossMailRoll', 'bossBagRoll', 'bossInfluence', 'bossRollFilter', 'bossExcludeFaction', 'bossExcludeGuardian', 'bossExcludeConqueror', 'bossAutoEldritchBoss', 'bossEldritchOnly84', 'bossEldritchDiscardPrereq', 'mavenWitness', 'mavenInvite', 'mavenUber']) $(id).disabled = locked;
    const mavenEnabled = Boolean(settings.maven.witness || settings.maven.invite || settings.maven.uber);
    $('preview').disabled = $('start').disabled = locked || loadingTargets || !boss || (isMaven && !mavenEnabled);
    const activeRun = mavenRun || run;
    $('stop').disabled = !activeRun || activeRun.controller.signal.aborted;
    $('preview').textContent = isMaven ? '刷新进度' : '预览';
    $('start').textContent = isMaven ? '开始自动贤主' : '开始补队';
    $('targetField').hidden = isMaven;
    $('tierField').hidden = isArena || isExpedition || isMaven;
    $('exitField').hidden = isArena || isExpedition || isMaven;
    $('bossMailRollField').hidden = isArena || isExpedition || isMaven;
    $('bossBagRollField').hidden = isArena || isExpedition || isMaven;
    $('arenaField').hidden = !isArena;
    $('bossInfluenceField').hidden = !mapMode;
    $('bossRollFilterField').hidden = !mapMode;
    $('bossExcludeField').hidden = !mapMode;
    const influence = effectiveBossInfluence();
    $('bossEldritchFields').hidden = !(mapMode && (influence === 'searing_exarch' || influence === 'eater_of_worlds'));
    $('bossMavenFields').hidden = !isMaven;
    $('mavenState').hidden = !isMaven;
    $('mavenLog').hidden = !isMaven;
    $('refillState').hidden = isMaven;
    $('launcher').dataset.running = String(busy);
    $('launcher').textContent = run ? 'Boss 补队中' : mavenRun ? '自动贤主中' : '装备地图助手';
    $('bossHint').textContent = isMaven
      ? '自动领取贤主邀请、补充见证门票并排队，战斗交给游戏自带的刷图队列。只往队尾追加，不改动已有排队顺序。'
      : isArena ? `每场消耗 ${boss.fragments.map(fragment => `${fragment.name || fragment.id} ×${fragment.count ?? 1}`).join('、')}。空闲时可能立即开场。`
      : isExpedition ? `自动排队背包中含有首领站点的先祖秘藏日志，沿用当前先祖秘藏策略（会确保开启「日志首领优先」）。日志不足时会自动领取含可用日志的未领取邮件。空闲时可能立即开场。`
      : isInfluence ? `按所选影响排队普通门票（${influenceLabel(influence)}）；勾选「自动排队红蓝王」时，红/蓝王影响下也会自动领取并排队对应的 84 级首领邀请。`
      : boss ? `逐张指定区域，沿用地图装置配置。${boss.tier ? `区域基础阶级 T${boss.tier}。` : ''}背包门票不足时会自动领取含可用地图的未领取邮件；勾选「邮箱补图后自动洗图」时，领取后先按「地图统计」的洗图选项洗炼再入队。空闲时可能立即开图。` : '';
    updateMailControls();
  }

  function updateMavenControls() {
    updateBossControls();
  }

  function renderBossChoices() {
    const select = $('bossChoice');
    select.replaceChildren(new Option(catalog.size ? '选择首领或区域' : '请先读取目标', ''));
    const groups = new Map();
    for (const boss of catalog.values()) {
      if (!groups.has(boss.group)) {
        const group = document.createElement('optgroup');
        group.label = boss.group;
        groups.set(boss.group, group);
      }
      groups.get(boss.group).append(new Option(boss.name, `${boss.kind}:${boss.id}`));
    }
    for (const group of ['地图首领', '按区域选择', '先祖秘藏', '碎片竞技场', '自动模式']) {
      if (groups.has(group)) select.append(groups.get(group));
    }
    select.value = catalog.has(settings.boss) ? settings.boss : '';
    updateBossControls();
  }

  async function refreshBosses() {
    const id = requireCharacter();
    loadingTargets = true;
    catalog = new Map();
    renderBossChoices();
    try {
      const current = await session(id);
      const results = await Promise.allSettled([api(id, '/atlas/passives'), api(id, '/pantheon')]);
      requireCharacter(id);
      const [passives, pantheon] = results;
      const arenas = arenaTargets(current);
      const maps = passives.status === 'fulfilled' ? mapTargets(passives.value, pantheon.value) : [];
      const expeditionBoss = { kind: 'expedition', id: 'expedition_logbook_boss', name: '先祖秘藏（日志首领）', group: '先祖秘藏', tier: 0 };
      const autoTargets = [
        { kind: 'maven', id: 'auto', name: '自动贤主', group: '自动模式', tier: 0 },
        { kind: 'influence', id: 'self', name: '自选影响', group: '自动模式', tier: 0 },
      ];
      catalog = new Map([...maps, expeditionBoss, ...arenas, ...autoTargets].map(boss => [`${boss.kind}:${boss.id}`, boss]));
      catalogCharacter = id;
      const unavailable = passives.status === 'rejected' ? '，区域列表读取失败'
        : pantheon.status === 'rejected' ? '，万神殿首领名读取失败，仍可按区域选择' : '';
      status(`已读取 ${maps.length} 个区域、先祖秘藏、自动模式和 ${arenas.length} 个碎片竞技场${unavailable}。`, Boolean(unavailable));
    } finally {
      loadingTargets = false;
      renderBossChoices();
    }
  }

  function snapshotOptions() {
    const boss = selectedBoss();
    if (!boss || catalogCharacter !== requireCharacter()) throw new Error('请为当前角色重新读取并选择目标。');
    if (!$('target').reportValidity() || (boss.kind === 'arena' && !$('arenaLimit').reportValidity())) {
      throw new Error('队列目标和开图上限需要是 1–20 的整数。');
    }
    const currentInfluence = localStorage.getItem(`atlas-influence.${catalogCharacter}`);
    const influence = settings.bossInfluence === 'auto'
      ? (INFLUENCES.has(currentInfluence) ? currentInfluence : 'none')
      : settings.bossInfluence;
    return { boss, tier: Number($('tier').value), target: Number($('target').value), arenaLimit: Number($('arenaLimit').value),
      afterBoss: $('afterBoss').checked, influence, bagRoll: settings.bossBagRoll !== false,
      rollFilter: settings.bossRollFilter, excludeMapTypes: [...settings.bossExcludeMapTypes],
      autoEldritchBoss: settings.bossAutoEldritchBoss, eldritchOnly84: settings.bossEldritchOnly84 !== false,
      eldritchSkipPrereq: true, eldritchDiscardPrereq: settings.bossEldritchDiscardPrereq === true };
  }

  function targetCount(state, boss, influence = 'none') {
    if (boss.kind === 'expedition') {
      return state.queue.filter(entry => String(entry?.map?.mapKind ?? entry?.mapKind ?? '') === 'expedition_logbook').length;
    }
    if (boss.kind === 'influence') {
      return state.queue.filter(entry => !entry.specialArena && entry.areaOverride?.mode !== 'area'
        && String(entry?.map?.mapKind ?? entry?.mapKind ?? 'regular') === 'regular'
        && (entry.influence ?? entry.map?.influence ?? 'none') === (influence || 'none')).length;
    }
    return state.queue.filter(entry => boss.kind === 'arena'
      ? entry.specialArena?.kind === 'fragment_arena' && entry.specialArena.mapKind === boss.id
      : !entry.specialArena && entry.areaOverride?.mode === 'area' && entry.areaOverride.baseMapId === boss.id
          && (entry.influence ?? entry.map?.influence ?? 'none') === (influence || 'none')).length;
  }

  function ticketPassesBossFilters(map) {
    if (mapExcludedByBossFilter(map)) return false;
    if (settings.bossRollFilter === 'all') return true;
    const qualified = isMapRollQualified(map, settings.mail.autoRoll);
    if (settings.bossRollFilter === 'qualified' && !qualified) return false;
    if (settings.bossRollFilter === 'unqualified' && qualified) return false;
    return true;
  }

  function baseTicketCandidates(maps, state, tier) {
    const occupied = new Set(state.queue.map(entry => String(entry.map?.id ?? entry.id)));
    if (state.active?.map?.id) occupied.add(String(state.active.map.id));
    // 普通阶级门票才能应用区域覆盖。固定区域和特殊竞技场各有自己的入口。
    return maps.filter(map => !occupied.has(String(map.id)) && (map.mapKind ?? 'regular') === 'regular'
      && !map.uniqueMapId && Number(map.rarity) !== 4 && Number(map.tier) >= 1 && Number(map.tier) <= 16
      && !FIXED_AREAS.has(map.baseMap?.id)
      && (!tier || Number(map.tier) === tier));
  }

  function ticketCandidates(maps, state, tier) {
    return baseTicketCandidates(maps, state, tier)
      .filter(ticketPassesBossFilters)
      .sort((a, b) => a.tier - b.tier);
  }

  function logbookBossSites(map) {
    return (Array.isArray(map?.logbookSites) ? map.logbookSites : []).filter(site => site?.hasBoss === true);
  }

  function expeditionCandidates(maps, state) {
    const occupied = new Set(state.queue.map(entry => String(entry.map?.id ?? entry.id)));
    if (state.active?.map?.id) occupied.add(String(state.active.map.id));
    return (Array.isArray(maps) ? maps : []).filter(map => map && !occupied.has(String(map.id))
      && map.mapKind === 'expedition_logbook' && logbookBossSites(map).length > 0)
      .sort((a, b) => (Number(a.itemLevel) || Number(a.tier) || 0) - (Number(b.itemLevel) || Number(b.tier) || 0));
  }

  async function ensureExpeditionBossStrategy(id, signal) {
    try {
      const data = await api(id, '/expedition', { signal });
      const strategy = data?.strategy;
      if (!strategy || strategy.logbookPreferBoss === true) return;
      await api(id, '/expedition/strategy', {
        signal,
        body: {
          strategy: {
            avoidedRemnantMods: Array.isArray(strategy.avoidedRemnantMods) ? strategy.avoidedRemnantMods : [],
            remnantRewardPriorities: Array.isArray(strategy.remnantRewardPriorities) ? strategy.remnantRewardPriorities : [],
            excavationFocus: strategy.excavationFocus ?? 'balanced',
            logbookPreferBoss: true,
            logbookFactionPriorities: Array.isArray(strategy.logbookFactionPriorities) ? strategy.logbookFactionPriorities : [],
            detonationMode: strategy.detonationMode ?? 'auto',
          },
        },
      });
      requireCharacter(id);
      log('info', '补队', '已开启先祖秘藏「日志首领优先」策略', {});
    } catch (error) {
      if (signal?.aborted) throw error;
      log('warn', '补队', '检查先祖秘藏策略失败：' + (error?.message || error));
    }
  }

  function fragmentStock(state, wallet, boss) {
    const stacks = wallet?.harvestStacks;
    if (!stacks || typeof stacks !== 'object' || Array.isArray(stacks)) throw new Error('无法读取首领碎片库存。');
    const reservations = new Map();
    const arenas = new Map(arenaTargets(state).map(arena => [arena.id, arena]));
    for (const entry of state.queue) {
      if (entry.specialArena?.kind !== 'fragment_arena') continue;
      const arena = arenas.get(entry.specialArena.mapKind);
      if (!arena) throw new Error('队列含有未知竞技场，无法核算预留碎片。');
      for (const fragment of arena.fragments) {
        reservations.set(String(fragment.id), (reservations.get(String(fragment.id)) ?? 0) + (fragment.count ?? 1));
      }
    }
    return boss.fragments.map(fragment => {
      const needed = fragment.count ?? 1;
      const free = Math.max(0, (Number(stacks[fragment.id]) || 0) - (reservations.get(String(fragment.id)) ?? 0));
      return { name: fragment.name || fragment.id, needed, free };
    });
  }

  async function preview() {
    if (run || mavenRun || previewing || mavenPreviewing) return;
    const opts = snapshotOptions();
    const id = requireCharacter();
    previewing = true;
    updateBossControls();
    $('refillState').textContent = '';
    try {
      const state = await session(id);
      const count = targetCount(state, opts.boss, opts.influence);
      const summary = `目标已排队 ${count}/${opts.target} · 总队列 ${state.queue.length}/${queueLimit(state)}`;
      let available;
      if (opts.boss.kind === 'map' || opts.boss.kind === 'influence') {
        const maps = await readMapBag(id);
        const tickets = ticketCandidates(maps, state, opts.tier);
        const filterText = settings.bossRollFilter === 'all' && !settings.bossExcludeMapTypes.length ? ''
          : `（筛选：${settings.bossRollFilter === 'qualified' ? '已达标' : settings.bossRollFilter === 'unqualified' ? '未达标' : '全部'}${settings.bossExcludeMapTypes.length ? '，排除 ' + settings.bossExcludeMapTypes.map(id => ({ faction: '派系', guardian: '守卫', conqueror: '征服者' })[id] || id).join('/') : ''}）`;
        available = opts.boss.kind === 'influence'
          ? `自选影响 ${influenceLabel(opts.influence)} · 可用门票 ${tickets.length} 张${filterText}${tickets.length ? '' : '（开跑后会自动从邮箱查找可用地图）'}`
          : `可用门票 ${tickets.length} 张${filterText}${tickets.length ? '' : '（开跑后会自动从邮箱查找可用地图）'}`;
        if (opts.autoEldritchBoss && (opts.influence === 'searing_exarch' || opts.influence === 'eater_of_worlds')) {
          const invites = eldritchInvitationCandidates(maps, state, opts.influence, opts.eldritchOnly84, true);
          available += ` · 可用${opts.influence === 'searing_exarch' ? '红王' : '蓝王'}邀请 ${invites.length} 张`;
        }
        if (opts.eldritchDiscardPrereq && (opts.influence === 'searing_exarch' || opts.influence === 'eater_of_worlds')) {
          const prereqs = maps.filter(eldritchBoundInvitation);
          if (prereqs.length) available += ` · 将丢弃前置邀请 ${prereqs.length} 张`;
        }
        if (opts.bagRoll && settings.bossRollFilter === 'qualified' && !tickets.length) {
          const pending = baseTicketCandidates(maps, state, opts.tier)
            .filter(map => !mapExcludedByBossFilter(map) && mailAutoRollEligible(map)
              && !isMapRollQualified(map, settings.mail.autoRoll));
          if (pending.length) available += ` · 排图前将自动洗图 ${pending.length} 张`;
        }
      } else if (opts.boss.kind === 'expedition') {
        const logs = expeditionCandidates(await readMapBag(id), state);
        available = `可用先祖秘藏首领日志 ${logs.length} 张${logs.length ? '' : '（开跑后会自动从邮箱查找可用日志）'}`;
      } else {
        const stock = fragmentStock(state, await api(id, '/character/currency'), opts.boss);
        available = `可用 ${stock.map(item => `${item.name} ${item.free}/${item.needed}`).join('、')}`;
      }
      requireCharacter(id);
      $('refillState').textContent = `${summary} · ${available}。`;
      status('已读取队列与库存。');
    } finally {
      previewing = false;
    }
  }

  async function publishUpdates(currency) {
    try {
      const asset = performance.getEntriesByType('resource').find(entry => {
        const url = new URL(entry.name);
        return url.origin === location.origin && /^\/assets\/vendor-[\w-]+\.js$/.test(url.pathname);
      });
      if (!asset) return;
      const vendor = await import(asset.name);
      const bus = vendor.i?.();
      bus?.publish?.('atlasMapChanged');
      if (currency) bus?.publish?.('currencyChanged');
    } catch { /* 队列由服务端保存，游戏界面仍可自行刷新。 */ }
  }

  const arenaRequestKey = (id, boss) => `${STORE}.pending.${id}.${boss.id}`;

  async function enqueueArena(id, boss, witness = false, signal) {
    const key = arenaRequestKey(id, boss);
    const requestId = localStorage.getItem(key)
      || Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, '0')).join('');
    // 重试复用官方客户端的请求标识，避免网络超时时重复购买同一场挑战。
    localStorage.setItem(key, requestId);
    try {
      await api(id, '/atlas/fragment-arena', { body: { mapKind: boss.id, requestId, witness: witness === true }, signal });
      localStorage.removeItem(key);
    } catch (error) {
      const status = Number(error?.status);
      const serverRejected = Number.isFinite(status) && status !== 408 && status !== 429 && (status === 200 || status < 500);
      // 网络超时/中断保留 requestId 以便幂等重试；服务端明确拒绝则清理，避免旧请求永久阻塞。
      if (serverRejected) localStorage.removeItem(key);
      throw error;
    }
  }

  async function enqueueTicket(id, mapId, body, signal) {
    const updated = await api(id, '/atlas/queue', { body, signal });
    const entry = updated?.queue?.find(map => String(map.map?.id ?? map.id) === String(mapId))
      ?? (String(updated?.active?.map?.id) === String(mapId) ? updated.active : null);
    if (!entry) throw new Error('游戏返回的队列未确认这张门票，请检查该门票和队列配置。');
    const actual = entry.influence ?? entry.map?.influence;
    if (['maven', 'searing_exarch', 'eater_of_worlds'].includes(body.influence) && actual !== body.influence) {
      throw new Error(`门票 ${mapId} 请求${influenceLabel(body.influence)}，队列返回${actual == null ? '未标明影响' : influenceLabel(actual)}`);
    }
    if (body.areaOverride?.mode === 'area') {
      const targetBase = String(body.areaOverride.baseMapId);
      if (String(entry?.areaOverride?.baseMapId ?? '') !== targetBase
        && String(entry?.map?.baseMap?.id ?? '') !== targetBase) {
        throw new Error('游戏返回的队列未确认指定区域，请检查该门票和队列配置。');
      }
    }
    return entry;
  }

  async function discardEldritchPrereqInvites(current, signal) {
    const { id, options } = current;
    if (!options?.eldritchDiscardPrereq) return 0;
    let maps = await readMapBag(id, signal);
    requireCharacter(id);
    const prereqs = maps.filter(eldritchBoundInvitation);
    if (!prereqs.length) return 0;
    for (const chunk of mailChunk(prereqs, 50)) {
      await api(id, '/atlas/destroyBatch', { signal, body: { mapIds: chunk.map(map => String(map.id)) } });
    }
    requireCharacter(id);
    log('info', '补队', '已丢弃前置邀请', { count: prereqs.length, mapIds: prereqs.map(map => String(map.id)) });
    $('refillState').textContent = `已丢弃前置邀请 ${prereqs.length} 张。`;
    return prereqs.length;
  }

  async function refillEldritchBoss(current, state, signal) {
    const { id, options } = current;
    const influence = options.influence;
    if (influence !== 'searing_exarch' && influence !== 'eater_of_worlds') return 0;
    const only84 = options.eldritchOnly84 !== false;
    const skipPrereq = true;
    const bossLabel = influence === 'searing_exarch' ? '红王' : '蓝王';
    let maps = await readMapBag(id, signal);
    requireCharacter(id);
    if (!options.autoEldritchBoss) return 0;
    let invites = eldritchInvitationCandidates(maps, state, influence, only84, skipPrereq);
    if (!invites.length && Date.now() >= (current.invitationMailBlockedUntil || 0)) {
      const claimed = await bossClaimMail(current, {
        boss: { kind: 'invitation', id: influence, name: bossLabel + '邀请' },
        tier: options.tier,
        blockField: 'invitationMailBlockedUntil',
        scanField: 'invitationMailScanOffset',
        errorField: 'invitationMailError',
        matcher: (mailMaps) => mailMaps.filter(map => eldritchInvitationKind(map) === influence
          && eldritchInvitationEligible(map, only84, skipPrereq)),
      });
      if (claimed) {
        await pause(300, signal);
        signal.throwIfAborted();
        maps = await readMapBag(id, signal);
        requireCharacter(id);
        invites = eldritchInvitationCandidates(maps, state, influence, only84, skipPrereq);
      }
    }
    if (!invites.length) return 0;
    let added = 0;
    for (const invite of invites) {
      if (signal?.aborted) throw new DOMException('已停止', 'AbortError');
      const fresh = await session(id, signal);
      if (fresh.queuePaused || fresh.queue.length >= queueLimit(fresh)) break;
      const occupied = new Set(fresh.queue.map(entry => String(entry.map?.id ?? entry.id)));
      if (fresh.active?.map?.id) occupied.add(String(fresh.active.map.id));
      if (occupied.has(String(invite.id))) continue;
      await enqueueTicket(id, invite.id, { mapId: invite.id, influence: 'none' }, signal);
      added += 1;
      log('info', '补队', `已入队${bossLabel}邀请`, {
        mapId: invite.id, name: invite.displayName || invite.baseMap?.name || invite.baseMap?.id,
        itemLevel: invite.itemLevel ?? invite.baseMap?.level, influence, only84, skipPrereq,
      });
      void publishUpdates(false);
    }
    if (added) $('refillState').textContent = `${bossLabel}邀请 · 已排队 ${added} 张。`;
    return added;
  }

  async function refill(current) {
    const { boss, tier, target, arenaLimit, afterBoss, influence, bagRoll, rollFilter } = current.options;
    const { id, controller: { signal } } = current;
    const used = new Set();
    let tickets;
    for (let i = 0; i <= target; i++) {
      signal.throwIfAborted();
      let state = await session(id, signal);
      if ((boss.kind === 'map' || boss.kind === 'influence')
        && (influence === 'searing_exarch' || influence === 'eater_of_worlds')) {
        // 前置清理不依赖贤主队列是否结束，先做，避免等待期间邀请继续堆积。
        if (current.options.eldritchDiscardPrereq) {
          await discardEldritchPrereqInvites(current, signal);
        }
        const old = mavenQueued(state);
        if (old.witness || old.invites || old.pinnacles || old.uber) {
          const note = `等待已有贤主任务结束（含当前战斗）：见证 ${old.witness}，邀请/首领 ${old.invites + old.pinnacles + old.uber}。${state.queuePaused ? "请先恢复游戏队列。" : ""}随后自动补${influenceLabel(influence)}图。`;
          if (current.mavenWait !== note) log("info", "补队", note);
          current.mavenWait = note;
          return note;
        }
        current.mavenWait = null;
        const inviteAdded = current.options.autoEldritchBoss
          ? await refillEldritchBoss(current, state, signal) : 0;
        if (inviteAdded > 0) {
          current.added += inviteAdded;
          state = await session(id, signal);
        }
      }
      const queued = targetCount(state, boss, influence);
      if (queued >= target) return `目标已排队 ${queued}/${target}，等待下一轮。`;
      if (state.queuePaused) return '游戏队列已暂停，恢复后会继续检查。';
      if (state.queue.length >= queueLimit(state)) return '游戏队列已满，等待空位。';
      if (boss.kind === 'map' || boss.kind === 'influence') {
        tickets ??= await readMapBag(id, signal);
        let ticket = ticketCandidates(tickets, state, tier).find(map => !used.has(String(map.id)));
        if (!ticket && bagRoll && rollFilter === 'qualified') {
          current.rolledMapIds ??= new Set();
          const pending = baseTicketCandidates(tickets, state, tier)
            .filter(map => !mapExcludedByBossFilter(map) && mailAutoRollEligible(map)
              && !isMapRollQualified(map, settings.mail.autoRoll)
              && !current.rolledMapIds.has(String(map.id)));
          if (pending.length) {
            for (const map of pending) current.rolledMapIds.add(String(map.id));
            $('refillState').textContent = `排图前自动洗图：检测到 ${pending.length} 张未达标候选门票，正在自动洗图……`;
            try {
              await rollBossBagMaps(id, pending, signal);
              await pause(200, signal);
              signal.throwIfAborted();
              tickets = await readMapBag(id, signal);
              requireCharacter(id);
              ticket = ticketCandidates(tickets, state, tier).find(map => !used.has(String(map.id)));
            } catch (error) {
              if (signal?.aborted) throw error;
              logError('补队', '排图前自动洗图失败，继续使用原门票', error);
            }
          }
        }
        if (!ticket && Date.now() >= (current.mailClaimBlockedUntil || 0)) {
          const claimed = await bossClaimMail(current, { boss, tier });
          if (claimed) {
            await pause(300, signal);
            signal.throwIfAborted();
            if (settings.bossMailRoll && Array.isArray(claimed.maps) && claimed.maps.length) {
              try {
                await rollBossMailMaps(id, claimed.maps, signal);
                await pause(200, signal);
                signal.throwIfAborted();
              } catch (error) {
                if (signal?.aborted) throw error;
                logError('补队', '邮箱门票自动洗图失败，继续使用原门票', error);
              }
            }
            tickets = await readMapBag(id, signal);
            requireCharacter(id);
            ticket = ticketCandidates(tickets, state, tier).find(map => !used.has(String(map.id)));
          }
        }
        if (!ticket) {
          const mailError = current.mailClaimError;
          current.mailClaimError = '';
          if (mailError) return `邮箱补充门票失败：${mailError}，稍后重试。`;
          return null;
        }
        const body = { mapId: ticket.id, influence };
        if (boss.kind === 'map') body.areaOverride = { mode: 'area', baseMapId: boss.id };
        if (afterBoss) body.strategyOverride = { mode: 'custom', strategy: { ...state.strategy, exitMode: 'after_boss' } };
        signal.throwIfAborted();
        const confirmed = await enqueueTicket(id, ticket.id, body, signal);
        used.add(String(ticket.id));
        log('info', '补队', '已入队地图', {
          boss: boss.name, bossId: boss.id, mapId: ticket.id, baseMapId: ticket.baseMap?.id,
          tier: ticket.tier, influence, afterBoss, mode: boss.kind,
          confirmedInfluence: confirmed.influence ?? confirmed.map?.influence ?? 'none',
          areaOverride: confirmed.areaOverride?.baseMapId ?? null,
        });
        void publishUpdates(false);
      } else if (boss.kind === 'expedition') {
        if (!current.expeditionStrategyReady) {
          await ensureExpeditionBossStrategy(id, signal);
          current.expeditionStrategyReady = true;
        }
        tickets ??= await readMapBag(id, signal);
        let ticket = expeditionCandidates(tickets, state).find(map => !used.has(String(map.id)));
        if (!ticket && Date.now() >= (current.mailClaimBlockedUntil || 0)) {
          const claimed = await bossClaimMail(current, { boss, tier });
          if (claimed) {
            await pause(300, signal);
            signal.throwIfAborted();
            tickets = await readMapBag(id, signal);
            requireCharacter(id);
            ticket = expeditionCandidates(tickets, state).find(map => !used.has(String(map.id)));
          }
        }
        if (!ticket) {
          const mailError = current.mailClaimError;
          current.mailClaimError = '';
          if (mailError) return `邮箱补充门票失败：${mailError}，稍后重试。`;
          return null;
        }
        signal.throwIfAborted();
        await enqueueTicket(id, ticket.id, { mapId: ticket.id, influence: 'none' }, signal);
        used.add(String(ticket.id));
        log('info', '补队', '已入队先祖秘藏日志', {
          boss: boss.name, bossId: boss.id, mapId: ticket.id,
          itemLevel: ticket.itemLevel, bossSites: logbookBossSites(ticket).length,
        });
        void publishUpdates(false);
      } else {
        if (current.arenaCount >= arenaLimit) return null;
        const arena = arenaTargets(state).find(item => item.id === boss.id);
        if (!arena) throw new Error('该竞技场已从当前赛季列表移除。');
        const pending = localStorage.getItem(arenaRequestKey(id, boss));
        const stock = fragmentStock(state, await api(id, '/character/currency', { signal }), arena);
        if (!pending && stock.some(item => item.free < item.needed)) return null;
        signal.throwIfAborted();
        await enqueueArena(id, arena, false, signal);
        current.arenaCount++;
        log('info', '补队', '已入队竞技场', { boss: boss.name, bossId: boss.id, bossKind: arena.mapKind });
        void publishUpdates(true);
      }
      current.added++;
      $('refillState').textContent = `${boss.name}${boss.kind === 'influence' ? `（${influenceLabel(influence)}）` : ''} · 已提交 ${current.added} 次。`;
      if (boss.kind === 'arena' && current.arenaCount >= arenaLimit) return null;
    }
    return '本轮补队完成，等待下一轮。';
  }

  function pause(ms, signal) {
    return new Promise(resolve => {
      if (!signal) { setTimeout(resolve, Math.max(0, Number(ms) || 0)); return; }
      if (signal.aborted) return resolve();
      const timer = setTimeout(done, ms);
      signal.addEventListener('abort', done, { once: true });
      function done() {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        resolve();
      }
    });
  }

  function isFatalMavenError(error) {
    return error?.status === 401 || error?.status === 403
      || /请先登录|角色已切换|登录已失效|角色不存在|重新进入角色/.test(error?.message ?? '');
  }

  function validMavenInfluence(data) {
    const target = data?.targets?.maven;
    return Boolean(target && Number.isInteger(target.current) && Number.isInteger(target.required)
      && Number.isInteger(target.minimumTier) && typeof data.reclaimable === 'boolean'
      && Array.isArray(data.progress?.maven?.witnessed));
  }

  async function mavenInfluence(id, signal) {
    const data = await api(id, '/atlas/influence', { signal });
    if (!validMavenInfluence(data)) throw new Error('无法识别贤主进度。');
    return data;
  }

  // 自动贤主决策核心：只读输入，不访问页面或网络。
  function mavenQueued(state) {
    const entries = [...(state?.queue ?? [])];
    if (state?.active) entries.push(state.active);
    const result = { witness: 0, invites: 0, pinnacles: 0, uber: 0 };
    for (const entry of entries) {
      if (entry?.influence === 'maven' || entry?.map?.influence === 'maven') result.witness++;
      const kind = entry?.specialArena?.kind === 'fragment_arena'
        ? entry.specialArena.mapKind : (entry?.map?.mapKind ?? entry?.mapKind);
      if (kind === 'maven_invitation') result.invites++;
      else if (kind === 'maven_pinnacle') result.pinnacles++;
      else if (kind === MAVEN_UBER_KIND) result.uber++;
    }
    return result;
  }

  function mavenWitnessBases(state) {
    const entries = [...(state?.queue ?? [])];
    if (state?.active) entries.push(state.active);
    const bases = new Set();
    for (const entry of entries) {
      if (entry?.influence !== 'maven' && entry?.map?.influence !== 'maven') continue;
      const baseId = entry?.areaOverride?.mode === 'area'
        ? entry.areaOverride.baseMapId
        : (entry?.map?.baseMap?.id ?? entry?.baseMap?.id);
      if (baseId) bases.add(String(baseId));
    }
    return bases;
  }

  function mavenOccupiedIds(state) {
    const ids = new Set();
    const entries = [...(state?.queue ?? [])];
    if (state?.active) entries.push(state.active);
    for (const entry of entries) {
      const id = entry?.map?.id ?? (entry?.id && !entry?.specialArena ? entry.id : null);
      if (id) ids.add(String(id));
    }
    return ids;
  }

  // 与游戏前端「使用地图」的贤主影响白名单一致（已验证 Ei(e)）：
  // regular / nightmare / shaper_guardian / memory_trace，且排除传奇与非普通地图。
  const MAVEN_WITNESS_KINDS = new Set(['regular', 'nightmare', 'shaper_guardian', 'memory_trace']);

  function isMavenInfluenceMap(map) {
    if (!map || map.uniqueMapId || Number(map.rarity) === 4) return false;
    const kind = map.mapKind ?? 'regular';
    return MAVEN_WITNESS_KINDS.has(kind);
  }

  function mavenWitnessEligible(map, minimumTier, witnessedBases = new Set(), atlasAreas = null) {
    const baseId = String(map?.baseMap?.id ?? '');
    if (atlasAreas instanceof Set && !atlasAreas.has(baseId)) return false;
    return isMavenInfluenceMap(map)
      && Number(map?.tier) >= Math.max(1, minimumTier ?? 1) && Number(map?.tier) <= 16
      && !witnessedBases.has(baseId);
  }

  function mavenOverrideTicketEligible(map, minimumTier) {
    return isMavenInfluenceMap(map)
      && !FIXED_AREAS.has(String(map?.baseMap?.id ?? ''))
      && Number(map?.tier) >= Math.max(1, minimumTier ?? 1) && Number(map?.tier) <= 16;
  }

  function mavenOverrideTargets(atlasObjectives, witnessedBases, pendingBases, minimumTier) {
    if (!Array.isArray(atlasObjectives)) return [];
    return atlasObjectives.filter((area) => {
      const baseId = String(area?.baseMapId ?? '');
      const tier = Number(area?.tier);
      return baseId && /^[a-z][a-z0-9_]*_map$/.test(baseId) && !FIXED_AREAS.has(baseId)
        && area?.reachable !== false && area?.requirement !== 'nightmare'
        && Number.isInteger(tier) && tier >= minimumTier && tier <= 16
        && !witnessedBases.has(baseId) && !pendingBases.has(baseId);
    }).sort((a, b) => Number(a.tier) - Number(b.tier) || String(a.baseMapId).localeCompare(String(b.baseMapId)));
  }

  function planMavenAction({ session: state, influence, maps = [], options, uberReady = false,
    skipped = new Map(), now = Date.now(), claimBlocked = false, atlasAreas = null, atlasObjectives = [] }) {
    const target = influence?.targets?.maven;
    if (!target) throw new Error('没有可读取的贤主目标。');
    if (!options || !(options.witness || options.invite || options.uber)) {
      return { type: 'wait', reason: '请至少开启一项自动贤主功能。' };
    }
    if (options.invite && influence.reclaimable === true && !claimBlocked) return { type: 'claim' };
    if (options.invite && influence.reclaimable === true && claimBlocked) {
      return { type: 'wait', reason: '领取结果尚未确认，稍后重查。' };
    }
    if (state?.queuePaused) return { type: 'wait', reason: '游戏队列已暂停，请在游戏中恢复队列。' };
    if ((state?.queue?.length ?? 0) >= queueLimit(state)) return { type: 'wait', reason: '刷图队列已满，等待空位。' };
    const counts = mavenQueued(state);
    const occupied = mavenOccupiedIds(state);
    const usable = map => map?.id && !occupied.has(String(map.id)) && !(skipped.get(String(map.id)) > now);
    const witnessedBases = new Set((influence?.progress?.maven?.witnessed ?? []).map(value => String(value)));
    const queuedWitnessBases = mavenWitnessBases(state);
    const pendingWitnessBases = new Set([...queuedWitnessBases].filter(id => !witnessedBases.has(id)
      && !(atlasAreas instanceof Set && !atlasAreas.has(id))));
    if (options.invite) {
      const tickets = maps.filter(map => (map?.mapKind === 'maven_invitation' || map?.mapKind === 'maven_pinnacle') && usable(map))
        .sort((a, b) => (a.mapKind === 'maven_pinnacle' ? 0 : 1) - (b.mapKind === 'maven_pinnacle' ? 0 : 1)
          || String(a.displayName ?? a.name ?? a.id).localeCompare(String(b.displayName ?? b.name ?? b.id)));
      if (tickets.length) return { type: 'queue', category: 'invite', map: tickets[0] };
    }
    const remaining = Math.max(0, target.required - target.current - pendingWitnessBases.size);
    const eligible = maps.filter(map => mavenWitnessEligible(map, target.minimumTier, new Set(), atlasAreas));
    const witnessedCandidates = eligible.filter(map => witnessedBases.has(String(map?.baseMap?.id ?? '')));
    const unwitnessedCandidates = eligible.filter(map => !witnessedBases.has(String(map?.baseMap?.id ?? '')));
    const freshCandidates = unwitnessedCandidates.filter(map => !queuedWitnessBases.has(String(map?.baseMap?.id ?? '')));
    const sortMap = (a, b) => Number(a.tier) - Number(b.tier) || String(a.id).localeCompare(String(b.id));
    const overrideTargets = options.witness && remaining > 0
      ? mavenOverrideTargets(atlasObjectives, witnessedBases, pendingWitnessBases, target.minimumTier)
      : [];
    let collectMail = false;
    if (options.witness && remaining > 0) {
      const fresh = freshCandidates.filter(usable).sort(sortMap);
      if (fresh.length) return { type: 'queue', category: 'witness', map: fresh[0], remaining };
      if (overrideTargets.length) {
        const extraTickets = maps
          .filter(map => usable(map) && mavenOverrideTicketEligible(map, target.minimumTier))
          .sort((a, b) => {
            const aw = witnessedBases.has(String(a?.baseMap?.id ?? '')) ? 0 : 1;
            const bw = witnessedBases.has(String(b?.baseMap?.id ?? '')) ? 0 : 1;
            return aw - bw || sortMap(a, b);
          });
        if (extraTickets.length) {
          const area = overrideTargets[0];
          return {
            type: 'queue', category: 'override', map: extraTickets[0],
            areaOverride: String(area.baseMapId), targetTier: Number(area.tier),
            areaName: area.name || area.baseMapId, remaining,
          };
        }
      }
      collectMail = true;
    }
    if (options.uber && uberReady && counts.uber === 0 && !(skipped.get(MAVEN_UBER_KIND) > now)) return { type: 'uber' };
    const notes = [];
    if (influence.reclaimable && !options.invite) notes.push('贤主邀请已可领取，但「自动领取并跑邀请」已关闭');
    if (options.invite) notes.push('没有可入队的贤主之邀');
    if (options.witness) {
      if (remaining > 0) {
        if (pendingWitnessBases.size > 0) {
          notes.push('已排 ' + pendingWitnessBases.size + ' 张未见证图，等待完成');
        } else if (freshCandidates.length > 0) {
          notes.push('有 ' + freshCandidates.length + ' 张未见证异界区域 T' + target.minimumTier + '+ 地图，但都暂时不可用（已入队或稍后重试）');
        } else if (overrideTargets.length > 0) {
          notes.push('有 ' + overrideTargets.length + ' 个未见证异界区域可指定，但背包没有可用于区域覆盖的 T' + target.minimumTier + '+ 非传奇门票');
        } else {
          const tierQualified = maps.filter(map => Number(map?.tier) >= target.minimumTier && Number(map?.tier) <= 16).length;
          let detail = '背包 T' + target.minimumTier + '+ 共 ' + tierQualified + ' 张';
          if (tierQualified > 0) {
            detail += '（异界区域符合条件 ' + eligible.length + ' 张：已见证区域 ' + witnessedCandidates.length
              + ' 张、未见证 ' + unwitnessedCandidates.length + ' 张）';
          }
          notes.push('缺少未见证的异界区域 T' + target.minimumTier + '+ 可用地图；' + detail + '；请先获取其他未见证异界区域的地图（塑界守卫/梦魇钥匙等特殊地图不计入）');
        }
      } else if (target.current >= target.required) {
        notes.push('见证已达标，等待可领取邀请');
      } else {
        notes.push('等待 ' + pendingWitnessBases.size + ' 张已排见证图完成');
      }
    }
    if (options.uber) {
      notes.push(skipped.get(MAVEN_UBER_KIND) > now ? '终极贤主入队失败，稍后重试'
        : uberReady || counts.uber > 0 ? '终极贤主已排队' : '现实碎片不足 4 枚');
    }
    return { type: 'wait', collectMail, reason: [...new Set(notes)].join('；') || '等待可执行的条件。' };
  }

  // 自动贤主决策核心结束。

  function mavenSummary(state, influence) {
    const target = influence.targets.maven;
    const counts = mavenQueued(state);
    const witnessed = new Set((influence?.progress?.maven?.witnessed ?? []).map(value => String(value)));
    const pending = [...mavenWitnessBases(state)].filter(id => !witnessed.has(id)).length;
    return '见证 ' + target.current + '/' + target.required + '（T' + target.minimumTier + '+）· 队列见证 '
      + pending + ' · 已排邀请 ' + (counts.invites + counts.pinnacles) + ' · 终极贤主 ' + counts.uber;
  }

  function setMavenText(message, error = false) {
    $('mavenState').textContent = message;
    $('mavenState').dataset.error = String(error);
  }

  function mavenSetState(current, message, error = false) {
    if (mavenRun !== current) return;
    setMavenText(current.summary + (message ? ' · ' + message : ''), error);
  }

  function mavenLog(current, message, error = false) {
    if (mavenRun !== current) return;
    log(error ? 'error' : 'info', '贤主', message);
    const line = document.createElement('div');
    line.className = 'result';
    line.dataset.error = String(error);
    line.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false }) + ' · ' + message;
    $('mavenLog').prepend(line);
    while ($('mavenLog').children.length > 30) $('mavenLog').lastElementChild.remove();
  }

  function mavenMapLabel(map) {
    return map.displayName || map.name || map.baseMap?.name || String(map.id);
  }

  async function reclaimMavenInvitation(current) {
    let response;
    let failure;
    try {
      response = await api(current.id, '/atlas/influence/reclaim', { body: {}, signal: current.signal });
    } catch (error) {
      if (current.signal.aborted || isFatalMavenError(error)) throw error;
      failure = error;
    }
    requireCharacter(current.id);
    let after = validMavenInfluence(response) ? response : null;
    if (!after) {
      try {
        after = await mavenInfluence(current.id, current.signal);
      } catch (error) {
        if (failure) throw failure;
        throw error;
      }
    }
    if (!after.reclaimable) {
      current.claimBlockedUntil = Date.now() + 5_000;
      current.actions++;
      mavenLog(current, failure ? '领取请求异常返回，但已确认邀请领取成功。' : '已领取贤主邀请。');
      void publishUpdates(true);
      return true;
    }
    if (failure) throw failure;
    current.claimBlockedUntil = Date.now() + 30_000;
    mavenLog(current, '领取后游戏仍显示可领取，30 秒后重查。', true);
    return false;
  }

  async function mavenTick(current) {
    const { id, options, signal } = current;
    const now = Date.now();
    for (const [key, until] of current.skipped) if (until <= now) current.skipped.delete(key);
    const [state, influence, passives] = await Promise.all([
      session(id, signal), mavenInfluence(id, signal),
      options.witness ? api(id, '/atlas/passives', { signal }) : Promise.resolve(null),
    ]);
    requireCharacter(id);
    const atlasObjectives = options.witness && Array.isArray(passives?.objectives) ? passives.objectives : [];
    const atlasAreas = options.witness
      ? new Set(atlasObjectives.map(area => String(area?.baseMapId ?? '')).filter(Boolean))
      : null;
    current.summary = mavenSummary(state, influence);
    if (options.invite && influence.reclaimable && now >= current.claimBlockedUntil) {
      const claimed = await reclaimMavenInvitation(current);
      if (claimed) return true;
      current.lastWait = '领取结果尚未确认，稍后重查。';
      mavenSetState(current, current.lastWait, true);
      return false;
    }
    if (state.queuePaused) {
      current.lastWait = '游戏队列已暂停，请在游戏中恢复队列。';
      mavenSetState(current, current.lastWait);
      return false;
    }
    if ((state.queue?.length ?? 0) >= queueLimit(state)) {
      current.lastWait = '刷图队列已满，等待空位。';
      mavenSetState(current, current.lastWait);
      return false;
    }
    let maps = [];
    if (options.invite || options.witness) {
      maps = await readMapBag(id, signal);
      requireCharacter(id);
    }
    let uberReady = false;
    if (options.uber && mavenQueued(state).uber === 0) {
      const arena = arenaTargets(state).find(item => item.id === MAVEN_UBER_KIND);
      if (arena) {
        const wallet = await api(id, '/character/currency', { signal });
        requireCharacter(id);
        uberReady = fragmentStock(state, wallet, arena).every(item => item.free >= item.needed);
      }
    }
    const plan = planMavenAction({ session: state, influence, maps, options, uberReady,
      skipped: current.skipped, now, claimBlocked: now < current.claimBlockedUntil, atlasAreas, atlasObjectives });
    const queuedCounts = mavenQueued(state);
    const witnessed = influence?.progress?.maven?.witnessed ?? [];
    const witnessedSet = new Set(witnessed.map(String));
    const pendingBases = [...mavenWitnessBases(state)].filter(id => !witnessedSet.has(id));
    const minTier = influence.targets?.maven?.minimumTier ?? 1;
    const bagT14 = maps.filter(map => Number(map?.tier) >= minTier && Number(map?.tier) <= 16
      && (!atlasAreas || atlasAreas.has(String(map?.baseMap?.id ?? ''))));
    log('debug', '贤主', '本轮决策', {
      target: influence.targets?.maven,
      witnessed: [...witnessedSet],
      queueWitness: queuedCounts.witness,
      pendingWitnessBases: pendingBases,
      bagT14Count: bagT14.length,
      bagT14Bases: [...new Set(bagT14.map(map => String(map?.baseMap?.id ?? '?')))].sort(),
      queue: state.queue?.length ?? 0,
      queueMax: queueLimit(state),
      plan: plan.type === 'queue' ? {
        type: plan.type, category: plan.category, map: mavenMapLabel(plan.map), mapId: plan.map.id,
        baseMapId: plan.map.baseMap?.id, tier: plan.map.tier, remaining: plan.remaining,
        ...(plan.category === 'override' ? { areaOverride: plan.areaOverride, targetTier: plan.targetTier } : {}),
      } : plan,
    });
    if (plan.type === 'claim') return false;
    if (plan.type === 'wait') {
      if (plan.collectMail && now >= (current.mailClaimBlockedUntil || 0)) {
        const claimed = await mavenClaimMail(current, {
          atlasAreas, atlasObjectives, witnessed: witnessedSet, minimumTier: minTier,
        });
        if (claimed) {
          current.lastWait = '已从邮箱补充地图，等待下一轮排队。';
          mavenSetState(current, current.lastWait);
          return false;
        }
      }
      current.lastWait = plan.reason;
      mavenSetState(current, plan.reason);
      return false;
    }
    if (plan.type === 'queue') {
      const body = (plan.category === 'witness' || plan.category === 'override')
        ? { mapId: plan.map.id, influence: 'maven',
          ...(plan.category === 'override' ? { areaOverride: { mode: 'area', baseMapId: plan.areaOverride } } : {}),
          strategyOverride: { mode: 'custom', strategy: { ...state.strategy, exitMode: 'after_boss' } } }
        : { mapId: plan.map.id, influence: 'none' };
      try {
        await enqueueTicket(id, plan.map.id, body, signal);
      } catch (error) {
        if (signal.aborted || isFatalMavenError(error)) throw error;
        logError('贤主', '入队请求异常', error);
        let after = null;
        try { after = await session(id, signal); } catch (readError) {
          if (isFatalMavenError(readError)) throw readError;
          throw error;
        }
        if (mavenOccupiedIds(after).has(String(plan.map.id))) {
          current.actions++;
          mavenLog(current, '入队响应异常，但已确认'
            + (plan.category === 'invite' ? '贤主门票' : '见证图')
            + '在队列中：' + mavenMapLabel(plan.map));
          void publishUpdates(plan.category === 'invite');
          return true;
        }
        current.skipped.set(String(plan.map.id), Date.now() + MAVEN_SKIP_MS);
        current.lastWait = '门票入队被拒绝：' + error.message;
        mavenLog(current, '入队失败：' + mavenMapLabel(plan.map) + ' · ' + error.message, true);
        mavenSetState(current, current.lastWait, true);
        return true;
      }
      current.actions++;
      const label = mavenMapLabel(plan.map);
      log('info', '贤主', '入队成功', {
        category: plan.category, map: label, mapId: plan.map.id,
        baseMapId: plan.map.baseMap?.id, areaOverride: plan.areaOverride, targetTier: plan.targetTier,
        tier: plan.map.tier, remaining: plan.remaining,
      });
      const note = plan.category === 'invite' ? '已排贤主门票：' + label
        : plan.category === 'override'
          ? `已用区域覆盖排见证图：${label} → ${plan.areaName || plan.areaOverride}（T${plan.targetTier}）`
          : '已排见证图：' + label + '（T' + plan.map.tier + '）';
      current.lastWait = note;
      mavenSetState(current, note);
      mavenLog(current, note);
      void publishUpdates(plan.category === 'invite');
      return true;
    }
    if (plan.type === 'uber') {
      const arena = arenaTargets(state).find(item => item.id === MAVEN_UBER_KIND);
      if (!arena) return false;
      try {
        await enqueueArena(id, arena, false, signal);
      } catch (error) {
        if (signal.aborted || isFatalMavenError(error)) throw error;
        logError('贤主', '终极贤主入队请求异常', error);
        let after = null;
        try { after = await session(id, signal); } catch (readError) {
          if (isFatalMavenError(readError)) throw readError;
          throw error;
        }
        if (mavenQueued(after).uber > 0) {
          current.actions++;
          mavenLog(current, '终极贤主入队响应异常，但已确认在队列中。');
          void publishUpdates(true);
          return true;
        }
        current.skipped.set(MAVEN_UBER_KIND, Date.now() + MAVEN_SKIP_MS);
        current.lastWait = '终极贤主入队被拒绝：' + error.message;
        mavenLog(current, current.lastWait, true);
        mavenSetState(current, current.lastWait, true);
        return true;
      }
      current.actions++;
      current.lastWait = '已排终极贤主。';
      mavenSetState(current, current.lastWait);
      mavenLog(current, current.lastWait);
      void publishUpdates(true);
      return true;
    }
    return false;
  }

  async function runMaven(current) {
    let failures = 0;
    while (!current.signal.aborted) {
      let acted = false;
      let delay = MAVEN_POLL_MS;
      try {
        acted = await mavenTick(current);
        failures = 0;
        current.lastFailure = '';
      } catch (error) {
        if (current.signal.aborted) break;
        if (isFatalMavenError(error)) throw error;
        failures++;
        delay = Math.min(MAVEN_MAX_BACKOFF_MS, MAVEN_POLL_MS * (2 ** Math.min(failures - 1, 2)));
        const message = error?.message || String(error);
        if (message !== current.lastFailure) {
          current.lastFailure = message;
          logError('贤主', '本轮失败', error);
          mavenLog(current, '本轮失败：' + message, true);
        }
        current.lastWait = '暂时出错，' + Math.round(delay / 1000) + ' 秒后重试：' + message;
        mavenSetState(current, current.lastWait, true);
      }
      await pause(acted ? 150 : delay, current.signal);
    }
    mavenSetState(current, '已停止。本次成功操作 ' + current.actions + ' 次。');
  }

  async function startMaven() {
    if (run || mavenRun || previewing || mavenPreviewing) return;
    const options = { ...settings.maven };
    if (!options.witness && !options.invite && !options.uber) throw new Error('请至少开启一项自动贤主功能。');
    const id = requireCharacter();
    log('info', '贤主', '开始自动贤主', { character: id, options });
    const controller = new AbortController();
    const current = {
      id, options, controller, signal: controller.signal, skipped: new Map(), claimBlockedUntil: 0,
      actions: 0, summary: '见证 --/-- · 队列见证 0 · 已排邀请 0 · 终极贤主 0',
      lastWait: '', lastFailure: '',
    };
    mavenRun = current;
    if (mailTimer) {
      clearInterval(mailTimer);
      mailTimer = null;
      mailRun?.controller.abort();
      mailPausedForMaven = true;
      mailLog('自动贤主启动，已自动暂停邮寄定时。', 'warn');
      updateMailControls();
      mailRefreshStats();
    }
    $('mavenLog').replaceChildren();
    setMavenText('正在读取贤主进度…');
    updateBossControls();
    try {
      status('正在自动跑贤主…');
      const execute = () => runMaven(current);
      if (navigator.locks) {
        await navigator.locks.request(STORE + '.run.' + id, { ifAvailable: true }, async lock => {
          if (!lock) throw new Error('另一个页面已在为这个角色运行自动任务。');
          await execute();
        });
      } else {
        await execute();
      }
    } catch (error) {
      if (!current.signal.aborted) {
        logError('贤主', '自动贤主异常停止', error);
        mavenLog(current, '已停止：' + error.message, true);
        mavenSetState(current, '已停止：' + error.message, true);
        status('自动贤主已停止：' + error.message, true);
      }
    } finally {
      if (mavenRun === current) mavenRun = null;
      if (mailPausedForMaven) {
        mailPausedForMaven = false;
        mailLog('自动贤主已结束，恢复之前暂停的邮寄定时。', 'info');
        mailArmTimer();
      }
      updateBossControls();
      if ($('status').dataset.error !== 'true') {
        status(current.signal.aborted ? '自动贤主已停止。'
          : current.lastFailure ? '自动贤主已暂停。' : '自动贤主已结束。');
      }
      log('info', '贤主', '自动贤主结束', { actions: current.actions, aborted: current.signal.aborted, lastFailure: current.lastFailure });
    }
  }

  async function previewMaven() {
    if (run || mavenRun || previewing || mavenPreviewing) return;
    const options = { ...settings.maven };
    mavenPreviewing = true;
    updateBossControls();
    try {
      const id = requireCharacter();
      const [state, influence, passives] = await Promise.all([
        session(id), mavenInfluence(id),
        options.witness ? api(id, '/atlas/passives') : Promise.resolve(null),
      ]);
      requireCharacter(id);
      const atlasObjectives = options.witness && Array.isArray(passives?.objectives) ? passives.objectives : [];
      const atlasAreas = options.witness
        ? new Set(atlasObjectives.map(area => String(area?.baseMapId ?? '')).filter(Boolean))
        : null;
      const maps = options.invite || options.witness ? await readMapBag(id) : [];
      requireCharacter(id);
      let uberReady = false;
      if (options.uber && mavenQueued(state).uber === 0) {
        const arena = arenaTargets(state).find(item => item.id === MAVEN_UBER_KIND);
        if (arena) {
          const wallet = await api(id, '/character/currency');
          requireCharacter(id);
          uberReady = fragmentStock(state, wallet, arena).every(item => item.free >= item.needed);
        }
      }
      const plan = planMavenAction({ session: state, influence, maps, options, uberReady,
        skipped: new Map(), now: Date.now(), claimBlocked: false, atlasAreas, atlasObjectives });
      let next;
      if (plan.type === 'claim') next = '下一步：领取贤主邀请';
      else if (plan.type === 'queue') {
        next = plan.category === 'invite' ? '下一步：入队 ' + mavenMapLabel(plan.map)
          : plan.category === 'override'
            ? `下一步：用 ${mavenMapLabel(plan.map)} 区域覆盖到 ${plan.areaName || plan.areaOverride}（T${plan.targetTier}）`
            : '下一步：入队见证图 ' + mavenMapLabel(plan.map) + '（T' + plan.map.tier + '）';
      } else if (plan.type === 'uber') next = '下一步：排队终极贤主';
      else next = plan.reason;
      const previewMinTier = influence.targets?.maven?.minimumTier ?? 1;
      const previewT14 = maps.filter(map => Number(map?.tier) >= previewMinTier && Number(map?.tier) <= 16
        && (!atlasAreas || atlasAreas.has(String(map?.baseMap?.id ?? ''))));
      log('info', '贤主', '刷新进度', {
        summary: mavenSummary(state, influence), next,
        witnessed: influence.progress?.maven?.witnessed ?? [],
        queueWitness: mavenQueued(state).witness,
        bagT14Count: previewT14.length,
        bagT14Bases: [...new Set(previewT14.map(map => String(map?.baseMap?.id ?? '?')))].sort(),
        plan: plan.type === 'queue' ? { category: plan.category, mapId: plan.map.id, baseMapId: plan.map.baseMap?.id, tier: plan.map.tier, remaining: plan.remaining, ...(plan.category === 'override' ? { areaOverride: plan.areaOverride, targetTier: plan.targetTier } : {}) } : plan,
      });
      setMavenText(mavenSummary(state, influence) + ' · ' + next);
      status('已读取贤主进度。');
    } catch (error) {
      logError('贤主', '刷新进度失败', error);
      setMavenText(error.message, true);
      status(error.message, true);
    } finally {
      mavenPreviewing = false;
      updateBossControls();
    }
  }

  async function start() {
    if (run || mavenRun || previewing || mavenPreviewing) return;
    const options = snapshotOptions();
    const controller = new AbortController();
    const current = { id: requireCharacter(), options, controller, signal: controller.signal, added: 0, arenaCount: 0 };
    const { signal } = current.controller;
    run = current;
    log('info', '补队', '开始补队', { character: current.id, options });
    updateBossControls();
    const execute = async () => {
      while (!signal.aborted) {
        const note = await withMailBossLock(() => refill(current));
        if (signal.aborted) break;
        if (note === null) {
          const limit = options.boss.kind === 'arena' && current.arenaCount >= options.arenaLimit;
          const reason = limit ? `已达到本次 ${options.arenaLimit} 场上限。`
            : options.boss.kind === 'arena' ? '可用碎片不足，已暂停。'
            : options.boss.kind === 'expedition' ? '可用的先祖秘藏首领日志不足，已暂停。' : '符合条件的地图门票不足，已暂停。';
          $('refillState').textContent = `${reason}本次已确认 ${current.added} 次。`;
          return;
        }
        $('refillState').textContent = note;
        await pause(POLL_MS, signal);
      }
      $('refillState').textContent = `已停止。本次已提交 ${current.added} 次。`;
    };
    try {
      const eldritch = ['map', 'influence'].includes(options.boss.kind) && ['searing_exarch', 'eater_of_worlds'].includes(options.influence);
      status(`正在补队：${options.boss.name}` + (eldritch ? ` · ${influenceLabel(options.influence)} · 首领邀请${options.autoEldritchBoss ? '开启' : '关闭'}` : ''));
      if (navigator.locks) {
        await navigator.locks.request(`${STORE}.run.${current.id}`, { ifAvailable: true }, async lock => {
          if (!lock) throw new Error('另一个页面已在为此角色补队。');
          await execute();
        });
      } else {
        await execute();
      }
    } catch (error) {
      $('refillState').textContent = signal.aborted ? `已停止。本次已确认 ${current.added} 次。` : '补队已暂停。';
      if (!signal.aborted) {
        logError('补队', '补队异常暂停', error);
        status(`${error.message}。请先预览当前队列后再继续。`, true);
      }
    } finally {
      if ($('status').dataset.error !== 'true') status('补队已结束。');
      log('info', '补队', '补队结束', { added: current.added, aborted: signal.aborted });
      run = null;
      updateBossControls();
    }
  }

  // ------------------------------------------------------------------
  // 邮寄异界地图（由独立邮寄插件合并）
  // ------------------------------------------------------------------
  function mailLog(message, level = 'info', data) {
    log(level, '邮寄', message, data);
    const box = $('mailLog');
    if (!box) return;
    const line = document.createElement('div');
    line.className = 'result';
    line.dataset.error = String(level === 'error');
    line.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false }) + ' · ' + message;
    box.prepend(line);
    while (box.children.length > 30) box.lastElementChild.remove();
  }

  function mailRefreshStats() {
    const el = $('mailState');
    if (!el) return;
    const minutes = Math.max(1, Number(settings.mail.intervalMin) || 30);
    const next = mailTimer && mailLastSentAt ? new Date(mailLastSentAt + minutes * 60_000) : null;
    el.textContent = `累计发出 ${mailSentMaps} 张 / ${mailSentMails} 封；上次发送 ${mailLastSentAt ? logTime(mailLastSentAt) : '—'}`
      + (next ? `；预计下次 ${logTime(next.getTime())}` : '') + `；状态 ${mailLastResult || '空闲'}`;
  }

  function mailSaveLastSentAt(ts) {
    try { localStorage.setItem(MAIL_LAST_SENT_KEY, String(ts)); } catch { /* noop */ }
  }

  async function mailWaitSlot(signal) {
    const wait = mailNextAllowedAt - Date.now();
    if (wait > 0) await pause(wait, signal);
    if (signal?.aborted) throw new DOMException('已停止', 'AbortError');
    mailNextAllowedAt = Date.now() + Math.max(0, Number(settings.mail.reqDelayMs) || 0);
  }

  async function mailApi(id, route, { params, body, signal, method, timeoutMs } = {}) {
    await mailWaitSlot(signal);
    return api(id, route, { params, body, signal, method, timeoutMs });
  }

  function mailReadMapBag(id, signal) {
    return readPages((page) => mailApi(id, '/atlas/backpack', {
      params: { page, pageSize: 100, excludeQueued: true }, signal,
    }), 'maps');
  }

  const MAP_CONQUEROR_NAMES = Object.freeze(['', '巴兰', '维利塔妮娅', '阿尔赫兹敏', '狄洛克斯']);

  function mapMagicValues(map) {
    const out = new Map();
    const add = (source) => {
      if (!source || typeof source !== 'object' || Array.isArray(source)) return;
      for (const [key, values] of Object.entries(source)) {
        const id = Number(key);
        if (!Number.isFinite(id)) continue;
        const list = (Array.isArray(values) ? values : [values]).map(Number).filter(Number.isFinite);
        out.set(id, [...(out.get(id) || []), ...list]);
      }
    };
    add(map?.magics);
    add(map?.fixedMagics);
    add(map?.fixed_magics);
    add(map?.corruptedMagics);
    add(map?.corrupted_magics);
    return out;
  }

  function mapMagicTypes(map) {
    const set = new Set(mapMagicValues(map).keys());
    if (Array.isArray(map?.magicTypes)) {
      for (const value of map.magicTypes) {
        const id = Number(value);
        if (Number.isFinite(id)) set.add(id);
      }
    }
    return set;
  }

  function mapHasMagic(map, magicId) {
    return mapMagicTypes(map).has(Number(magicId));
  }

  function mapStatSum(map, magicId) {
    const sumList = (source) => {
      if (!source || typeof source !== 'object') return 0;
      const values = source[String(magicId)] ?? source[magicId];
      if (!Array.isArray(values)) return typeof values === 'number' ? Number(values) || 0 : 0;
      return values.reduce((sum, value) => sum + (Number(value) || 0), 0);
    };
    const asList = (value) => (Array.isArray(value) ? value : []);
    const affixes = [...asList(map?.prefixes), ...asList(map?.suffixes)]
      .filter((affix) => affix && affix.magics && Object.keys(affix.magics).length > 0);
    const enchantments = asList(map?.enchantments);
    const enchantSum = enchantments.reduce((sum, affix) => sum + sumList(affix?.magics), 0);
    if (affixes.length > 0) {
      return enchantSum + affixes.reduce((sum, affix) => sum + sumList(affix.magics), 0)
        + sumList(map?.fixedMagics ?? map?.fixed_magics)
        + sumList(map?.corruptedMagics ?? map?.corrupted_magics);
    }
    return enchantSum + sumList({
      ...(map?.fixedMagics || map?.fixed_magics || {}),
      ...(map?.magics || {}),
      ...(map?.corruptedMagics || map?.corrupted_magics || {}),
    });
  }

  function mapRollStats(map) {
    let atlasDrops = mapStatSum(map, MAP_ROLL_QUANTITY_MAGIC);
    let itemRarity = mapStatSum(map, MAP_ROLL_RARITY_MAGIC);
    let packSize = mapStatSum(map, MAP_ROLL_PACK_MAGIC);
    const quality = Math.max(0, Number(map?.quality) || 0);
    if (quality > 0) {
      if (map?.qualityType === 'proliferation') packSize += quality * 10 / 20;
      else if (map?.qualityType === 'procurement') itemRarity += quality * 25 / 20;
      else atlasDrops += quality / 2;
    }
    return { atlasDrops, itemRarity, packSize };
  }

  function isMapRollEligible(map) {
    return Boolean(map) && !map.corrupted && Number(map.rarity) !== 4
      && !String(map.mapKind || '').includes('arena') && !map.uniqueMapId && map.unique !== true;
  }

  function isMapRollQualified(map, options = settings.mail.autoRoll) {
    if (!map || map.uniqueMapId || map.unique === true || Number(map.rarity) === 4
      || String(map.mapKind || '').includes('arena')) return false;
    const corrupted = map.corrupted === true;
    const rarity = Number(map.rarity) || 0;
    // 腐化图不能再洗炼；但它可能是「达标后自动瓦尔腐化」得到的成品，按现有词缀/门槛判定是否达标。
    if (!corrupted && rarity < 3 && options.upgradeNormalWithAlchemy !== false) return false;
    const magicSet = mapMagicTypes(map);
    for (const id of options.avoidMagicTypes || []) if (magicSet.has(Number(id))) return false;
    const stats = mapRollStats(map);
    if (options.minQuantity != null && stats.atlasDrops < Number(options.minQuantity)) return false;
    if (options.minPackSize != null && stats.packSize < Number(options.minPackSize)) return false;
    return true;
  }

  function isGuardianMap(map) {
    return map?.mapKind === 'shaper_guardian' || mapHasMagic(map, MAP_ELDER_GUARDIAN_MAGIC);
  }

  function isConquerorMap(map) {
    return map?.mapKind === 'conqueror' || mapHasMagic(map, MAP_CONQUEROR_MAGIC);
  }

  function isFactionMap(map) {
    return map?.mapKind === 'memory_trace' || mapHasMagic(map, 19665) || mapHasMagic(map, MAP_MEMORY_TRACE_MAGIC);
  }

  function mapConquerorName(map) {
    const values = mapMagicValues(map).get(MAP_CONQUEROR_MAGIC) || [];
    return MAP_CONQUEROR_NAMES[Number(values[0])] || '';
  }

  function mapExcludedByBossFilter(map) {
    const list = settings.bossExcludeMapTypes || [];
    return (list.includes('faction') && isFactionMap(map))
      || (list.includes('guardian') && isGuardianMap(map))
      || (list.includes('conqueror') && isConquerorMap(map));
  }

  function eldritchInvitationKind(map) {
    if (map?.mapKind !== 'eldritch_invitation') return '';
    const ids = [map?.baseMap?.id, map?.searchContent].filter(Boolean).join(' ').toLowerCase();
    if (/cleansingfire|questcleansingfire|polaric/i.test(ids)) return 'searing_exarch';
    if (/tangled|questtangled|screaming/i.test(ids)) return 'eater_of_worlds';
    const text = [map?.baseMap?.id, map?.baseMap?.name, map?.displayName, map?.name, map?.searchContent]
      .filter(Boolean).join(' ').toLowerCase();
    if (/polaric|searing|exarch|极星|炽焰|焚界/.test(text)) return 'searing_exarch';
    if (/tangled|screaming|eater|devouring|咆哮|吞噬|灭界/.test(text)) return 'eater_of_worlds';
    return '';
  }

  function eldritchInvitationEligible(map, only84, skipPrereq) {
    if (map?.mapKind !== 'eldritch_invitation') return false;
    if (skipPrereq && map?.isBoundInvitation === true) return false;
    if (only84) {
      const level = Math.max(Number(map?.baseMap?.level) || 0, Number(map?.itemLevel ?? map?.item_level) || 0);
      if (level < 84) return false;
    }
    return Boolean(eldritchInvitationKind(map));
  }

  function eldritchBoundInvitation(map) {
    const id = String(map?.baseMap?.id || '');
    const text = [map?.displayName, map?.name, map?.baseMap?.name, map?.searchContent, id]
      .filter(Boolean).join(' ');
    const level = Math.max(Number(map?.baseMap?.level) || 0, Number(map?.itemLevel ?? map?.item_level) || 0);
    const looksInvitation = map?.mapKind === 'eldritch_invitation' || /invitation|邀请/.test(text);
    const questLike = map?.isBoundInvitation === true || id.startsWith('bound_invitation:')
      || /questcleansingfire|questtangled|\bquest\b/i.test(id)
      || /极星的邀请|前置邀请/.test(text)
      || (level > 0 && level < 84);
    return Boolean(looksInvitation && questLike);
  }

  function eldritchInvitationCandidates(maps, state, influence, only84, skipPrereq) {
    const occupied = new Set(state.queue.map(entry => String(entry.map?.id ?? entry.id)));
    if (state.active?.map?.id) occupied.add(String(state.active.map.id));
    return (Array.isArray(maps) ? maps : []).filter(map => map && !occupied.has(String(map.id))
      && eldritchInvitationKind(map) === influence
      && eldritchInvitationEligible(map, only84, skipPrereq));
  }

  function mailIsBrain(map, keyword) {
    const kw = String(keyword || MAIL_BRAIN_KEYWORD_DEFAULT).trim().toLowerCase();
    if (!kw) return false;
    return [map?.displayName, map?.rareName, map?.baseMap?.name, map?.searchContent]
      .some((text) => typeof text === 'string' && text.toLowerCase().includes(kw));
  }

  async function mailScanMaps(id, signal) {
    const raw = await mailReadMapBag(id, signal);
    requireCharacter(id);
    const keyword = settings.mail.brainKeyword || MAIL_BRAIN_KEYWORD_DEFAULT;
    const skipCorrupt = Boolean(settings.mail.skipCorrupted);
    const out = [];
    for (const map of raw) {
      const mapId = String(map?.id || '');
      if (!mapId) continue;
      const corrupted = Boolean(map?.corrupted);
      if (skipCorrupt && corrupted) continue;
      const tierRaw = Number(map?.tier);
      const fixed = map?.fixedMagics ?? map?.fixed_magics;
      out.push({
        id: mapId,
        tier: Number.isFinite(tierRaw) ? tierRaw : 0,
        name: String(map?.displayName || map?.rareName || map?.baseMap?.name || mapId),
        corrupted,
        rarity: Number(map?.rarity) || 0,
        brain: mailIsBrain(map, keyword),
        mapKind: String(map?.mapKind || 'regular'),
        memoryInfluenced: mapMagicTypes(map).has(Number(MAIL_MEMORY_INFLUENCE_MAGIC)),
        conqueror: mapMagicTypes(map).has(MAP_CONQUEROR_MAGIC) || map?.mapKind === 'conqueror',
        conquerorName: mapConquerorName(map),
        baseMapId: String(map?.baseMap?.id || ''),
        unique: Boolean(map?.uniqueMapId) || Number(map?.rarity) === 4,
      });
    }
    return out;
  }

  function mailMatchesCategory(map, categoryId) {
    switch (categoryId) {
      case 'brain': return map.brain === true;
      case 'nightmare': return map.mapKind === 'nightmare';
      case 'shaperGuardian': return map.mapKind === 'shaper_guardian';
      case 'conqueror': return map.conqueror === true;
      case 'memoryInfluence': return map.memoryInfluenced === true;
      case 'memoryTrace': return map.mapKind === 'memory_trace';
      case 'vaalTemple': return map.baseMapId === 'vaal_temple_map' || map.mapKind === 'vaal_temple';
      case 'blight': return map.mapKind === 'blighted' || map.mapKind === 'blight_ravaged';
      case 'unique': return map.unique === true;
      default: return false;
    }
  }

  function mailGroupMaps(maps) {
    const mail = settings.mail;
    const tierSet = new Set(mail.tiers);
    const eligible = maps.filter((m) => tierSet.has(m.tier));
    const selectedSpecific = MAIL_CATEGORY_PRIORITY.filter((id) => mail.selectedCategories.includes(id));
    const selectedOther = mail.selectedCategories.includes('other');
    const makeGroup = (id, list) => {
      const def = MAIL_CATEGORY_BY_ID[id];
      return { key: id, label: def.label, kindLabel: def.kindLabel, titleBase: def.titleBase, maps: list };
    };
    if (mail.groupMode === 'merge') {
      const merged = eligible.filter((m) => selectedSpecific.some((id) => mailMatchesCategory(m, id)) || selectedOther);
      if (!merged.length) return [];
      return [{ key: 'merge', label: '合并寄出', kindLabel: '合并寄出', titleBase: '异界地图转移', maps: merged }];
    }
    const groups = [];
    const assigned = new Set();
    for (const id of selectedSpecific) {
      const list = eligible.filter((m) => !assigned.has(m.id) && mailMatchesCategory(m, id));
      for (const m of list) assigned.add(m.id);
      if (list.length) groups.push(makeGroup(id, list));
    }
    if (selectedOther) {
      const rest = eligible.filter((m) => !assigned.has(m.id));
      if (rest.length) groups.push(makeGroup('other', rest));
    }
    return groups;
  }

  function mailGroupSummary(maps) {
    const tierCount = maps.reduce((acc, m) => { acc[m.tier] = (acc[m.tier] || 0) + 1; return acc; }, {});
    return Object.entries(tierCount).sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([tier, count]) => `T${tier}×${count}`).join('、');
  }

  function mailMakeTitle(group, mapCount, batchIndex, batchTotal) {
    const suffix = batchTotal > 1 ? `（第${batchIndex}/${batchTotal}封）` : '';
    return `${group.titleBase} 【${group.kindLabel}】${mapCount}张${suffix}`;
  }

  function mailMakeContent(group, mapCount) {
    return `【${group.kindLabel}】地图转移，本次共 ${mapCount} 张，请查收。`;
  }

  function mailChunk(arr, size) {
    if (!size || size <= 0) return [arr];
    const out = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
  }

  function mailHasToken() {
    return Boolean(localStorage.getItem('token') || localStorage.getItem('authToken') || localStorage.getItem('access_token'));
  }

  async function mailFetchCurrentName(id, signal) {
    const data = await mailApi(id, '/character', { signal });
    requireCharacter(id);
    return String(data?.name || '').trim();
  }

  async function mailResolveReceiver(id, signal) {
    const configured = String(settings.mail.receiverName || '').trim();
    if (configured) return configured;
    return mailFetchCurrentName(id, signal);
  }

  async function mailSendOne(id, receiverName, mapIds, subject, content, signal) {
    const safeTitle = String(subject ?? '').trim() || '异界地图转移';
    const safeContent = String(content ?? '').trim() || '异界地图转移，请查收。';
    await mailApi(id, '/mail/send', {
      signal,
      body: {
        receiverName, title: safeTitle, content: safeContent,
        currencies: {}, materials: {}, equipmentIds: [], skillStoneIds: [],
        atlasMapIds: mapIds, beastOrbIds: [],
      },
    });
    requireCharacter(id);
  }

  async function mailListAll(id, signal) {
    const found = new Map();
    let total = 0;
    for (let page = 1; page <= 200; page += 1) {
      const data = await mailApi(id, '/mail/list', { params: { page, pageSize: 100 }, signal });
      const list = Array.isArray(data?.items) ? data.items : [];
      total = Math.max(total, Number(data?.total) || 0);
      const before = found.size;
      for (const mail of list) if (mail?.id) found.set(String(mail.id), mail);
      if (!list.length || found.size === before || (total > 0 && found.size >= total)) break;
    }
    requireCharacter(id);
    return { total, items: [...found.values()] };
  }

  async function mailCleanupClaimed(id, signal) {
    const { total, items } = await mailListAll(id, signal);
    const claimed = items.filter((mail) => Number(mail?.mailStatus) === 2);
    if (!claimed.length) {
      mailLog(`邮箱检查：共 ${items.length} 封邮件，没有已领取邮件需要删除。`, 'debug', { total, listed: items.length, claimed: 0 });
      return { total, listed: items.length, claimed: 0, deleted: 0 };
    }
    mailLog(`邮箱检查：发现 ${claimed.length} 封已领取邮件，开始删除……`, 'info', { total, listed: items.length, claimed: claimed.length });
    let deleted = 0;
    for (const mail of claimed) {
      if (signal?.aborted) throw new DOMException('已停止', 'AbortError');
      try {
        await mailApi(id, `/mail/${encodeURIComponent(String(mail.id))}`, { method: 'DELETE', signal });
        deleted += 1;
      } catch (error) {
        if (signal?.aborted) throw error;
        mailLog(`删除已领取邮件失败：${mail.title || mail.id} — ${error?.message || error}`, 'warn', { mailId: mail.id });
      }
    }
    mailLog(`邮箱清理完成：删除 ${deleted}/${claimed.length} 封已领取邮件。`, 'info', { total, listed: items.length, claimed: claimed.length, deleted });
    requireCharacter(id);
    return { total, listed: items.length, claimed: claimed.length, deleted };
  }

  function mailReadRollNumber(id, min, max) {
    const input = $(id);
    const raw = String(input.value ?? '').trim();
    if (!raw) { input.value = ''; return null; }
    const n = Math.trunc(Number(raw));
    const value = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
    input.value = value == null ? '' : String(value);
    return value;
  }

  function mailAutoRollOptions() {
    const roll = settings.mail.autoRoll;
    return {
      avoidMagicTypes: [...roll.avoidMagicTypes],
      ...(roll.minQuantity == null ? {} : { minQuantity: roll.minQuantity }),
      ...(roll.minPackSize == null ? {} : { minPackSize: roll.minPackSize }),
      upgradeNormalWithAlchemy: roll.upgradeNormalWithAlchemy,
      rerollMethod: roll.rerollMethod,
      maxRerollsPerMap: roll.maxRerollsPerMap,
      ...(roll.applyChisel == null ? {} : { applyChisel: roll.applyChisel }),
      applyVaalAfter: roll.applyVaalAfter,
    };
  }

  function mailAutoRollEligible(map) {
    return isMapRollEligible(map);
  }

  function mailAutoRollSummary() {
    const roll = settings.mail.autoRoll;
    const avoid = MAIL_ROLL_AVOID_DEFS.filter((item) => roll.avoidMagicTypes.includes(item.value))
      .map((item) => item.label).join('、') || '无';
    const chisel = roll.applyChisel == null ? '不使用贤主钉'
      : (MAIL_ROLL_CHISEL_DEFS.find((item) => item.value === roll.applyChisel)?.name || String(roll.applyChisel));
    return `规避危险词缀：${avoid}；最低物品数量：${roll.minQuantity == null ? '不限' : `${roll.minQuantity}%`}`
      + `；最低怪物群大小：${roll.minPackSize == null ? '不限' : `${roll.minPackSize}%`}`
      + `；重铸方式：${roll.rerollMethod === 'scour_alch' ? '重铸石 + 点金石' : '混沌石'}`
      + `；单图最大洗炼次数：${roll.maxRerollsPerMap}；洗前打钉：${chisel}`
      + `；自动点金普通/魔法图：${roll.upgradeNormalWithAlchemy ? '是' : '否'}`
      + `；达标后自动瓦尔腐化：${roll.applyVaalAfter ? '是' : '否'}`;
  }

  function mailAutoRollConsumedText(totalConsumed) {
    return Object.entries(totalConsumed || {})
      .map(([id, amount]) => `通货 #${id} ×${amount}`).join('、');
  }

  async function mailAutoRollMaps(id, maps, signal) {
    const eligible = maps.filter(mailAutoRollEligible);
    if (!eligible.length) {
      mailLog('洗图：没有可洗炼的地图（自动跳过已腐化、传奇与竞技场地图）。', 'info');
      return { eligible: 0, matched: 0, unmatched: 0, skipped: 0, notProcessed: 0, totalConsumed: {} };
    }
    const batches = mailChunk(eligible, 50);
    const options = mailAutoRollOptions();
    mailLog(`洗图：开始对 ${eligible.length} 张地图调用游戏内置批量自动洗图（${batches.length} 批）。${mailAutoRollSummary()}`, 'info', {
      options, mapIds: eligible.map((m) => m.id),
    });
    const totals = { eligible: eligible.length, matched: 0, unmatched: 0, skipped: 0, notProcessed: 0, totalConsumed: {} };
    for (let i = 0; i < batches.length; i += 1) {
      if (signal?.aborted) throw new DOMException('已停止', 'AbortError');
      const batch = batches[i];
      const data = await mailApi(id, '/atlas/autoRollBatch', {
        signal,
        timeoutMs: 180_000,
        body: { mapIds: batch.map((m) => m.id), ...options },
      });
      requireCharacter(id);
      const matched = Number(data?.matched) || 0;
      const unmatched = Number(data?.unmatched) || 0;
      const skipped = Number(data?.skipped) || 0;
      const notProcessed = Number(data?.notProcessed) || 0;
      totals.matched += matched; totals.unmatched += unmatched;
      totals.skipped += skipped; totals.notProcessed += notProcessed;
      for (const [key, amount] of Object.entries(data?.totalConsumed || {})) {
        totals.totalConsumed[key] = (Number(totals.totalConsumed[key]) || 0) + (Number(amount) || 0);
      }
      const consumed = mailAutoRollConsumedText(data?.totalConsumed);
      mailLog(`洗图第 ${i + 1}/${batches.length} 批：达标 ${matched} 张，未达标 ${unmatched} 张，跳过 ${skipped} 张，未处理 ${notProcessed} 张`
        + `${data?.stoppedReason ? `（${data.stoppedReason}）` : ''}${consumed ? `；消耗：${consumed}` : ''}。`, 'info', {
        batch: i + 1, totalBatches: batches.length, matched, unmatched, skipped, notProcessed,
        stoppedReason: data?.stoppedReason, totalConsumed: data?.totalConsumed,
      });
      if (data?.stoppedReason) { totals.stoppedReason = String(data.stoppedReason); break; }
    }
    const consumed = mailAutoRollConsumedText(totals.totalConsumed);
    mailLog(`洗图完成：共处理 ${eligible.length} 张，达标 ${totals.matched} 张，未达标 ${totals.unmatched} 张，跳过 ${totals.skipped} 张，未处理 ${totals.notProcessed} 张${consumed ? `；总消耗：${consumed}` : ''}${totals.stoppedReason ? `；提前停止：${totals.stoppedReason}` : ''}。`, 'info', totals);
    return totals;
  }

  function mapRollLog(message, level = 'info', data) {
    log(level, '洗图', message, data);
    const box = $('mapRollLog');
    if (!box) return;
    const line = document.createElement('div');
    line.className = 'result';
    line.dataset.error = String(level === 'error');
    line.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false }) + ' · ' + message;
    box.prepend(line);
    while (box.children.length > 50) box.lastElementChild.remove();
  }

  function updateMapRollControls() {
    if (!$('mapRollStart')) return;
    const running = Boolean(mapRollRun);
    $('mapRollStart').disabled = running;
    $('mapRollStop').disabled = !running;
  }

  async function runMapAutoRoll() {
    if (mapRollRun) return;
    if (run) { mapRollLog('Boss 补队运行中，请先停止补队再洗图。', 'warn'); return; }
    if (mailRun) { mapRollLog('邮寄任务进行中，请稍后再开始洗图。', 'warn'); return; }
    if (mavenRun) { mapRollLog('自动贤主运行中，请先停止自动贤主再洗图。', 'warn'); return; }
    if (!mailHasToken()) { mapRollLog('未找到登录 token，请先在游戏里登录。', 'error'); return; }
    let id;
    try { id = requireCharacter(); } catch (error) { mapRollLog(error.message, 'error'); return; }
    const controller = new AbortController();
    const current = { id, controller, signal: controller.signal };
    mapRollRun = current;
    updateMapRollControls();
    const options = mailAutoRollOptions();
    const state = $('mapRollState');
    try {
      await withMailBossLock(async () => {
      mapRollLog(`扫描异界地图背包……（${mailAutoRollSummary()}）`, 'info', { options });
      state.textContent = '正在读取背包地图……';
      const raw = await readMapBag(id, controller.signal);
      requireCharacter(id);
      const eligible = raw.filter(mailAutoRollEligible);
      if (!eligible.length) {
        mapRollLog('没有可洗炼的地图（自动跳过已腐化、传奇与竞技场地图）。', 'info');
        state.textContent = '没有可洗炼的地图。';
        return;
      }
      const batches = mailChunk(eligible, 50);
      mapRollLog(`共读取 ${raw.length} 张背包地图，可洗炼 ${eligible.length} 张，分 ${batches.length} 批自动处理。`, 'info', {
        total: raw.length, eligible: eligible.length, batches: batches.length,
      });
      let processed = 0, matched = 0, unmatched = 0, skipped = 0, notProcessed = 0;
      const consumedTotal = {};
      let stoppedReason = '';
      for (let i = 0; i < batches.length; i += 1) {
        if (controller.signal.aborted) throw new DOMException('已停止', 'AbortError');
        const batch = batches[i];
        state.textContent = `正在洗图：第 ${i + 1}/${batches.length} 批（已处理 ${processed}/${eligible.length} 张）`;
        const data = await api(id, '/atlas/autoRollBatch', {
          signal: controller.signal,
          timeoutMs: 180_000,
          body: { mapIds: batch.map((map) => map.id), ...options },
        });
        requireCharacter(id);
        const bMatched = Number(data?.matched) || 0;
        const bUnmatched = Number(data?.unmatched) || 0;
        const bSkipped = Number(data?.skipped) || 0;
        const bNotProcessed = Number(data?.notProcessed) || 0;
        matched += bMatched;
        unmatched += bUnmatched;
        skipped += bSkipped;
        notProcessed += bNotProcessed;
        processed += Math.max(0, batch.length - bNotProcessed);
        for (const [key, amount] of Object.entries(data?.totalConsumed || {})) {
          consumedTotal[key] = (Number(consumedTotal[key]) || 0) + (Number(amount) || 0);
        }
        const consumed = mailAutoRollConsumedText(data?.totalConsumed);
        mapRollLog(`第 ${i + 1}/${batches.length} 批：达标 ${bMatched} 张，未达标 ${bUnmatched} 张，跳过 ${bSkipped} 张，未处理 ${bNotProcessed} 张`
          + `${data?.stoppedReason ? `（${data.stoppedReason}）` : ''}${consumed ? `；消耗：${consumed}` : ''}。`, 'info', {
          batch: i + 1, totalBatches: batches.length, matched: bMatched, unmatched: bUnmatched,
          skipped: bSkipped, notProcessed: bNotProcessed, stoppedReason: data?.stoppedReason,
          totalConsumed: data?.totalConsumed,
        });
        if (data?.stoppedReason) { stoppedReason = String(data.stoppedReason); break; }
        if (i < batches.length - 1) {
          await pause(Math.max(0, Number(settings.mail.reqDelayMs) || 0), controller.signal);
        }
      }
      const consumed = mailAutoRollConsumedText(consumedTotal);
      const message = `洗图完成：已处理 ${processed}/${eligible.length} 张，达标 ${matched} 张，未达标 ${unmatched} 张，跳过 ${skipped} 张，未处理 ${notProcessed} 张`
        + `${consumed ? `；总消耗：${consumed}` : ''}${stoppedReason ? `；提前停止：${stoppedReason}` : ''}。`;
      mapRollLog(message, stoppedReason ? 'warn' : 'info', {
        total: raw.length, eligible: eligible.length, processed, matched, unmatched, skipped,
        notProcessed, totalConsumed: consumedTotal, stoppedReason: stoppedReason || null,
      });
      state.textContent = message;
      });
    } catch (error) {
      if (controller.signal.aborted) {
        mapRollLog('洗图已停止。', 'warn');
        state.textContent = '已停止。';
      } else {
        mapRollLog('洗图出错：' + (error?.message || error), 'error', error?.stack ? { stack: error.stack.split('\n').slice(0, 8).join('\n') } : undefined);
        state.textContent = '洗图出错：' + (error?.message || error);
      }
    } finally {
      if (mapRollRun === current) mapRollRun = null;
      updateMapRollControls();
      if (!controller.signal.aborted) {
        void mapStats().catch((error) => logError('地图', '洗图后刷新地图统计失败', error));
      }
    }
  }

  function mavenMailRank(mail) {
    const title = String(mail?.title ?? '');
    if (/【其他地图】|【征服者地图】/.test(title)) return 0;
    if (/【瓦尔密殿】|【回忆影响】|【回忆丝缕】/.test(title)) return 1;
    if (/【梦魇图】|【塑界守卫】/.test(title)) return 2;
    if (/【传奇地图】|【菌潮】|【脑层】/.test(title)) return 4;
    return 3;
  }

  async function mavenClaimMail(current, { atlasAreas, atlasObjectives, witnessed, minimumTier }) {
    const { id, signal } = current;
    try {
      const { total, items } = await mailListAll(id, signal);
      const candidates = items
        .filter(mail => Number(mail?.mailStatus) !== 2 && (mail?.attachment?.atlasMapIds?.length ?? 0) > 0)
        .sort((a, b) => mavenMailRank(a) - mavenMailRank(b)
          || String(b?.createdAt ?? '').localeCompare(String(a?.createdAt ?? '')));
      if (!candidates.length) {
        log('debug', '贤主', '邮箱没有未领取的地图邮件', { total });
        current.mailClaimBlockedUntil = Date.now() + 60_000;
        return false;
      }
      const overrideTargets = mavenOverrideTargets(atlasObjectives, witnessed, new Set(), minimumTier);
      const start = Math.max(0, Number(current.mailScanOffset) || 0) % Math.max(1, candidates.length);
      const limit = Math.min(30, candidates.length);
      let scanned = 0;
      for (let i = 0; i < limit; i += 1) {
        const mail = candidates[(start + i) % candidates.length];
        if (signal?.aborted) throw new DOMException('已停止', 'AbortError');
        scanned += 1;
        let detail;
        try {
          detail = await mailApi(id, `/mail/${encodeURIComponent(String(mail.id))}`, { signal });
        } catch (error) {
          if (signal?.aborted) throw error;
          continue;
        }
        const maps = Array.isArray(detail?.attachment?.atlasMaps) ? detail.attachment.atlasMaps : [];
        if (!maps.length) continue;
        const directCount = maps.filter(map => mavenWitnessEligible(map, minimumTier, witnessed, atlasAreas)).length;
        const extraCount = maps.filter(map => mavenOverrideTicketEligible(map, minimumTier)).length;
        if (!directCount && !(overrideTargets.length > 0 && extraCount > 0)) continue;
        await mailApi(id, `/mail/${encodeURIComponent(String(mail.id))}/claim`, { method: 'POST', signal });
        requireCharacter(id);
        current.mailClaimBlockedUntil = 0;
        current.mailScanOffset = 0;
        log('info', '贤主', '从邮箱补充地图', {
          mailId: mail.id, title: mail.title, total: maps.length, directCount, extraCount, scanned,
        });
        mavenLog(current, `已从邮箱领取地图：${mail.title || mail.id}（${maps.length} 张，可直接见证 ${directCount} 张 / 可区域覆盖 ${extraCount} 张）`);
        return true;
      }
      log('debug', '贤主', '邮箱未找到可用于贤主的地图邮件', { total, candidates: candidates.length, scanned });
      current.mailScanOffset = candidates.length > limit ? (start + scanned) % candidates.length : 0;
      current.mailClaimBlockedUntil = Date.now() + 60_000;
      return false;
    } catch (error) {
      if (signal?.aborted) throw error;
      logError('贤主', '从邮箱补充地图失败', error);
      current.mailClaimBlockedUntil = Date.now() + 60_000;
      return false;
    }
  }

  async function bossClaimMail(current, { boss, tier, matcher, blockField = 'mailClaimBlockedUntil', scanField = 'mailScanOffset', errorField = 'mailClaimError' }) {
    const { id } = current;
    const signal = current.signal ?? current.controller?.signal;
    current[errorField] = '';
    try {
      const state = await session(id, signal);
      const { total, items } = await mailListAll(id, signal);
      const candidates = items
        .filter(mail => Number(mail?.mailStatus) !== 2 && (mail?.attachment?.atlasMapIds?.length ?? 0) > 0)
        .sort((a, b) => mavenMailRank(a) - mavenMailRank(b)
          || String(b?.createdAt ?? '').localeCompare(String(a?.createdAt ?? '')));
      if (!candidates.length) {
        log('debug', '补队', '邮箱没有未领取的地图邮件', { total });
        current[blockField] = Date.now() + 60_000;
        return false;
      }
      const start = Math.max(0, Number(current[scanField]) || 0) % Math.max(1, candidates.length);
      const limit = Math.min(30, candidates.length);
      let scanned = 0;
      for (let i = 0; i < limit; i += 1) {
        const mail = candidates[(start + i) % candidates.length];
        if (signal?.aborted) throw new DOMException('已停止', 'AbortError');
        scanned += 1;
        let detail;
        try {
          detail = await mailApi(id, `/mail/${encodeURIComponent(String(mail.id))}`, { signal });
        } catch (error) {
          if (signal?.aborted) throw error;
          continue;
        }
        const maps = Array.isArray(detail?.attachment?.atlasMaps) ? detail.attachment.atlasMaps : [];
        if (!maps.length) continue;
        const usable = matcher
          ? matcher(maps, state)
          : boss.kind === 'expedition'
            ? expeditionCandidates(maps, state)
            : ticketCandidates(maps, state, tier);
        if (!usable.length) continue;
        await mailApi(id, `/mail/${encodeURIComponent(String(mail.id))}/claim`, { method: 'POST', signal });
        requireCharacter(id);
        current[blockField] = 0;
        current[scanField] = 0;
        log('info', '补队', '从邮箱补充门票', {
          boss: boss?.name, bossId: boss?.id, mailId: mail.id, title: mail.title,
          total: maps.length, usable: usable.length, scanned,
        });
        $('refillState').textContent = `已从邮箱领取地图：${mail.title || mail.id}（${maps.length} 张，可用于补队 ${usable.length} 张）`;
        return { mail, maps: usable };
      }
      log('debug', '补队', '邮箱未找到可用于补队的门票邮件', { total, candidates: candidates.length, scanned });
      current[scanField] = candidates.length > limit ? (start + scanned) % candidates.length : 0;
      current[blockField] = Date.now() + 60_000;
      return false;
    } catch (error) {
      if (signal?.aborted) throw error;
      logError('补队', '从邮箱补充门票失败', error);
      current[errorField] = error?.message || String(error);
      current[blockField] = Date.now() + 60_000;
      return false;
    }
  }

  async function rollBossMaps(id, maps, signal, startLabel, progressLabel, doneLabel) {
    const eligible = maps.filter(mailAutoRollEligible);
    if (!eligible.length) return { eligible: 0, matched: 0, unmatched: 0, skipped: 0, notProcessed: 0, totalConsumed: {} };
    const batches = mailChunk(eligible, 50);
    const options = mailAutoRollOptions();
    const totals = { eligible: eligible.length, matched: 0, unmatched: 0, skipped: 0, notProcessed: 0, totalConsumed: {} };
    log('info', '补队', `${startLabel}：${eligible.length} 张（${mailAutoRollSummary()}）`, {
      options, mapIds: eligible.map(map => map.id),
    });
    for (let i = 0; i < batches.length; i += 1) {
      if (signal?.aborted) throw new DOMException('已停止', 'AbortError');
      const batch = batches[i];
      $('refillState').textContent = `${progressLabel}：第 ${i + 1}/${batches.length} 批……`;
      const data = await api(id, '/atlas/autoRollBatch', {
        signal, timeoutMs: 180_000,
        body: { mapIds: batch.map(map => map.id), ...options },
      });
      requireCharacter(id);
      const matched = Number(data?.matched) || 0;
      const unmatched = Number(data?.unmatched) || 0;
      const skipped = Number(data?.skipped) || 0;
      const notProcessed = Number(data?.notProcessed) || 0;
      totals.matched += matched;
      totals.unmatched += unmatched;
      totals.skipped += skipped;
      totals.notProcessed += notProcessed;
      for (const [key, amount] of Object.entries(data?.totalConsumed || {})) {
        totals.totalConsumed[key] = (Number(totals.totalConsumed[key]) || 0) + (Number(amount) || 0);
      }
      const consumed = mailAutoRollConsumedText(data?.totalConsumed);
      log('info', '补队', `洗图第 ${i + 1}/${batches.length} 批：达标 ${matched} 张，未达标 ${unmatched} 张，跳过 ${skipped} 张，未处理 ${notProcessed} 张`
        + `${data?.stoppedReason ? `（${data.stoppedReason}）` : ''}${consumed ? `；消耗：${consumed}` : ''}。`, {
        batch: i + 1, totalBatches: batches.length, matched, unmatched, skipped, notProcessed,
        stoppedReason: data?.stoppedReason, totalConsumed: data?.totalConsumed,
      });
      if (data?.stoppedReason) { totals.stoppedReason = String(data.stoppedReason); break; }
    }
    const consumed = mailAutoRollConsumedText(totals.totalConsumed);
    log('info', '补队', `${doneLabel}：共 ${eligible.length} 张，达标 ${totals.matched} 张，未达标 ${totals.unmatched} 张，跳过 ${totals.skipped} 张，未处理 ${totals.notProcessed} 张${consumed ? `；总消耗：${consumed}` : ''}${totals.stoppedReason ? `；提前停止：${totals.stoppedReason}` : ''}。`, totals);
    return totals;
  }

  async function rollBossMailMaps(id, maps, signal) {
    return rollBossMaps(id, maps, signal, '邮箱补图后自动洗图', '正在洗炼邮箱门票', '邮箱门票洗图完成');
  }

  async function rollBossBagMaps(id, maps, signal) {
    return rollBossMaps(id, maps, signal, '排图前自动洗图（背包）', '正在洗炼背包门票', '背包门票洗图完成');
  }

  async function mailDoSendInner({ previewOnly = false } = {}) {
    if (mailRun) { mailLog('正在发送中，请稍候。', 'warn'); return; }
    if (mapRollRun) { mailLog('自动洗图进行中，已跳过本次邮寄。', 'warn'); return; }
    if (!mailHasToken()) { mailLog('未找到登录 token，请先在游戏里登录。', 'error'); return; }
    let id;
    try { id = requireCharacter(); } catch (error) { mailLog(error.message, 'error'); return; }
    const mail = settings.mail;
    const controller = new AbortController();
    const current = { id, controller, signal: controller.signal };
    mailRun = current;
    mailNextAllowedAt = 0;
    updateMailControls();
    mailRefreshStats();
    try {
      if (!previewOnly) {
        try {
          await mailCleanupClaimed(id, controller.signal);
        } catch (error) {
          if (controller.signal.aborted) throw error;
          mailLog('清理已领取邮件失败：' + (error?.message || error), 'warn');
        }
      }
      if (!mail.tiers.length) {
        mailLog('未选择要邮寄的 T 级，本次跳过。', 'warn');
        mailLastResult = '未选 T 级'; mailRefreshStats(); return;
      }
      if (!mail.selectedCategories.length) {
        mailLog('未选择要邮寄的地图种类，本次跳过。', 'warn');
        mailLastResult = '未选种类'; mailRefreshStats(); return;
      }
      const tierLabel = mail.tiers.map((tier) => `T${tier}`).join('、');
      const categoryLabel = mail.selectedCategories.map((categoryId) => MAIL_CATEGORY_BY_ID[categoryId]?.label || categoryId).join('、');
      const modeLabel = mail.groupMode === 'merge' ? '合并寄出' : '按种类分开寄';
      const rollEnabled = mail.autoRoll.enabled === true;
      mailLog(`扫描异界地图背包……（T级：${tierLabel}；种类：${categoryLabel}；分组：${modeLabel}${rollEnabled ? '；邮寄前自动洗图：开启' : ''}）`, 'debug', {
        tiers: mail.tiers, categories: mail.selectedCategories, groupMode: mail.groupMode, autoRoll: rollEnabled,
      });
      let maps = await mailScanMaps(id, controller.signal);
      requireCharacter(id);
      let groups = mailGroupMaps(maps).filter((g) => g.maps.length > 0);
      if (!groups.length) {
        mailLog(`没有符合发送条件的地图（T级：${tierLabel}；种类：${categoryLabel}），本次跳过。`, 'warn');
        mailLastResult = '无符合地图'; mailRefreshStats(); return;
      }
      if (rollEnabled) {
        const candidates = groups.flatMap((g) => g.maps);
        if (previewOnly) {
          const eligible = candidates.filter(mailAutoRollEligible);
          mailLog(`预览：邮寄前会先自动洗图 ${eligible.length} 张（${mailAutoRollSummary()}）。`, 'info');
        } else {
          await mailAutoRollMaps(id, candidates, controller.signal);
          requireCharacter(id);
          maps = await mailScanMaps(id, controller.signal);
          requireCharacter(id);
          groups = mailGroupMaps(maps).filter((g) => g.maps.length > 0);
          if (!groups.length) {
            mailLog(`洗图后没有符合发送条件的地图（T级：${tierLabel}；种类：${categoryLabel}），本次跳过。`, 'warn');
            mailLastResult = '洗图后无符合地图'; mailRefreshStats(); return;
          }
        }
      }
      let totalMaps = 0;
      for (const g of groups) {
        totalMaps += g.maps.length;
        mailLog(`【${g.label}】${g.maps.length} 张（${mailGroupSummary(g.maps)}）。`, 'info', { group: g.label, count: g.maps.length, mapIds: g.maps.map((m) => m.id) });
      }
      mailLog(`合计 ${totalMaps} 张，将分为 ${groups.length} 组寄出。`, 'info', { groups: groups.length });
      if (previewOnly) {
        for (const g of groups) {
          const sample = g.maps.slice(0, 20).map((m) => `${m.name}(T${m.tier})`).join('、');
          mailLog(`预览【${g.label}】：${sample}${g.maps.length > 20 ? ` …共${g.maps.length}张` : ''}`, 'debug');
        }
        mailLastResult = '预览完成'; mailRefreshStats(); return;
      }
      const receiver = await mailResolveReceiver(id, controller.signal);
      if (!receiver) {
        mailLog('无法读取收件人角色名，请在「收件人」输入框手动填写后再发。', 'error');
        mailLastResult = '缺少收件人'; mailRefreshStats(); return;
      }
      mailLog(`收件人：${receiver}。`, 'info');
      let okMaps = 0; let okMails = 0;
      for (let gi = 0; gi < groups.length; gi += 1) {
        if (controller.signal.aborted) break;
        const group = groups[gi];
        const batches = mailChunk(group.maps.map((m) => m.id), Number(mail.perMail) || 0);
        mailLog(`→ 开始寄送分组【${group.label}】：${group.maps.length} 张 / ${batches.length} 封。`, 'info');
        for (let i = 0; i < batches.length; i += 1) {
          if (controller.signal.aborted) break;
          const ids = batches[i];
          const mailTitle = mailMakeTitle(group, group.maps.length, i + 1, batches.length);
          const mailContent = mailMakeContent(group, group.maps.length);
          try {
            await mailSendOne(id, receiver, ids, mailTitle, mailContent, controller.signal);
            okMaps += ids.length; okMails += 1;
            mailLog(`【${group.label}】第 ${i + 1}/${batches.length} 封已发送：${ids.length} 张（标题：${mailTitle}）。`, 'info', { group: group.label, mapIds: ids, title: mailTitle });
          } catch (error) {
            if (controller.signal.aborted) break;
            mailLog(`【${group.label}】第 ${i + 1} 封发送失败：${error?.message || error}（本封跳过）。`, 'error', error?.stack ? { stack: error.stack.split('\n').slice(0, 8).join('\n') } : undefined);
          }
          if (i < batches.length - 1 && !controller.signal.aborted) await pause(Math.max(0, Number(mail.batchDelayMs) || 0), controller.signal);
        }
        if (gi < groups.length - 1 && !controller.signal.aborted) await pause(Math.max(0, Number(mail.groupDelayMs) || 0), controller.signal);
      }
      mailSentMaps += okMaps; mailSentMails += okMails;
      if (okMails > 0) {
        const now = Date.now();
        mailLastSentAt = now; mailSaveLastSentAt(now);
        mailLastResult = `已发 ${okMaps} 张 / ${okMails} 封`;
        mailLog(`完成：本次发出 ${okMaps} 张地图（${okMails} 封）。`, 'info', { maps: okMaps, mails: okMails });
      } else if (controller.signal.aborted) {
        mailLastResult = '已停止';
        mailLog('邮寄已停止。', 'warn');
      } else {
        mailLastResult = '本轮发送失败';
      }
    } catch (error) {
      if (controller.signal.aborted) {
        mailLastResult = '已停止';
        mailLog('邮寄已停止。', 'warn');
      } else {
        const detail = error?.message ? `发送流程出错：${error.message}` : '发送流程出错';
        mailLog(detail, 'error', error?.stack ? { stack: error.stack.split('\n').slice(0, 8).join('\n') } : undefined);
        mailLastResult = '出错';
      }
    } finally {
      if (mailRun === current) mailRun = null;
      updateMailControls();
      mailRefreshStats();
    }
  }

  function mailDoSend(options = {}) {
    if (mailPending || mailRun) return Promise.resolve();
    const pending = { cancelled: false };
    mailPending = pending;
    updateMailControls();
    return withMailBossLock(async () => {
      if (pending.cancelled) return;
      await mailDoSendInner(options);
    }).finally(() => {
      if (mailPending === pending) mailPending = null;
      updateMailControls();
      mailRefreshStats();
    });
  }

  function mailArmTimer() {
    if (mailTimer) clearInterval(mailTimer);
    const minutes = Math.max(1, Number(settings.mail.intervalMin) || 30);
    mailTimer = setInterval(() => {
      if (mailRun || mailPending) return;
      void mailDoSend();
    }, minutes * 60_000);
    mailLog(`定时已开启：每 ${minutes} 分钟检查并发送一次。`, 'info');
    updateMailControls();
    mailRefreshStats();
  }

  function mailDisarmTimer() {
    if (mailTimer) { clearInterval(mailTimer); mailTimer = null; }
    if (mailPending) { mailPending.cancelled = true; mailPending = null; }
    mailRun?.controller.abort();
    mailLog('定时已关闭。', 'warn');
    updateMailControls();
    mailRefreshStats();
  }

  function updateMailControls() {
    if (!$('mailStart')) return;
    const running = Boolean(mailTimer);
    const sending = Boolean(mailRun || mailPending);
    const mavenActive = Boolean(mavenRun);
    $('mailStart').disabled = running || sending || mavenActive;
    $('mailStop').disabled = !running && !sending;
    $('mailSend').disabled = sending;
    $('mailPreview').disabled = sending;
    $('mailDetect').disabled = sending;
    const disabled = running || sending;
    for (const node of $('mailConfigFields').querySelectorAll('input, select, button')) {
      node.disabled = disabled;
    }
  }

  function buildMailChecks() {
    const tierBox = $('mailTiers');
    for (let tier = 1; tier <= MAIL_TIER_MAX; tier += 1) {
      const label = document.createElement('label');
      label.title = `T${tier}`;
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = String(tier);
      input.addEventListener('change', () => {
        const set = new Set(settings.mail.tiers);
        if (input.checked) set.add(tier); else set.delete(tier);
        settings.mail.tiers = [...set].sort((a, b) => a - b);
        save();
      });
      const span = document.createElement('span');
      span.textContent = `T${tier}`;
      label.append(input, span);
      tierBox.append(label);
      mailTierChecks.push(input);
    }
    const categoryBox = $('mailCategories');
    for (const def of MAIL_CATEGORY_DEFS) {
      const label = document.createElement('label');
      label.title = def.hint || '';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = def.id;
      input.addEventListener('change', () => {
        const set = new Set(settings.mail.selectedCategories);
        if (input.checked) set.add(def.id); else set.delete(def.id);
        settings.mail.selectedCategories = normalizeMailCategories([...set]);
        save();
      });
      const span = document.createElement('span');
      span.textContent = def.label;
      label.append(input, span);
      categoryBox.append(label);
      mailCategoryChecks.push(input);
    }
    buildMailRollFields();
  }

  function buildMailRollFields() {
    const avoidBox = $('mailRollAvoid');
    for (const def of MAIL_ROLL_AVOID_DEFS) {
      const label = document.createElement('label');
      label.title = def.label;
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = String(def.value);
      input.addEventListener('change', () => {
        const set = new Set(settings.mail.autoRoll.avoidMagicTypes);
        if (input.checked) set.add(def.value); else set.delete(def.value);
        settings.mail.autoRoll.avoidMagicTypes = MAIL_ROLL_AVOID_DEFS
          .map((item) => item.value).filter((value) => set.has(value));
        save();
      });
      const span = document.createElement('span');
      span.textContent = def.label;
      label.append(input, span);
      avoidBox.append(label);
      mailRollAvoidChecks.push(input);
    }
    const chisel = $('mailRollChisel');
    chisel.add(new Option('不使用贤主钉', ''));
    for (const def of MAIL_ROLL_CHISEL_DEFS) {
      chisel.add(new Option(`${def.name}（${def.label} +${def.bonus}%）`, String(def.value)));
    }
  }

  function bindTask(button, handler, waiting) {
    $(button).addEventListener('click', async () => {
      $(button).disabled = true;
      status(waiting);
      try { await handler(); } catch (error) { logError('操作', '操作失败', error); status(error.message, true); }
      finally {
        $(button).disabled = false;
        updateBossControls();
      }
    });
  }

  function loadFields() {
    for (const id of ['bag', 'storage', 'afterBoss', 'bossMailRoll', 'bossBagRoll']) $(id).checked = settings[id];
    for (const id of ['match', 'tier', 'target', 'arenaLimit']) $(id).value = settings[id];
    $('equipDetail').checked = settings.equipDetail === true;
    $('mapDestroyBelow').value = String(settings.mapDestroyBelow);
    $('mapDestroyKeepUnique').checked = settings.mapDestroyKeepUnique;
    $('mavenWitness').checked = settings.maven.witness;
    $('mavenInvite').checked = settings.maven.invite;
    $('mavenUber').checked = settings.maven.uber;
    $('bossInfluence').value = settings.bossInfluence;
    $('bossRollFilter').value = settings.bossRollFilter;
    $('bossExcludeFaction').checked = settings.bossExcludeMapTypes.includes('faction');
    $('bossExcludeGuardian').checked = settings.bossExcludeMapTypes.includes('guardian');
    $('bossExcludeConqueror').checked = settings.bossExcludeMapTypes.includes('conqueror');
    $('bossAutoEldritchBoss').checked = settings.bossAutoEldritchBoss === true;
    $('bossEldritchOnly84').checked = settings.bossEldritchOnly84 !== false;
    $('bossEldritchDiscardPrereq').checked = settings.bossEldritchDiscardPrereq === true;
    const mail = settings.mail;
    $('mailReceiver').value = mail.receiverName;
    $('mailInterval').value = String(mail.intervalMin);
    $('mailPerMail').value = String(mail.perMail);
    $('mailGroupMode').value = mail.groupMode === 'merge' ? 'merge' : 'split';
    $('mailSkipCorrupted').checked = mail.skipCorrupted;
    $('mailBrainKeyword').value = mail.brainKeyword;
    const roll = mail.autoRoll;
    $('mailRollEnabled').checked = roll.enabled;
    $('mailRollMinQuantity').value = roll.minQuantity == null ? '' : String(roll.minQuantity);
    $('mailRollMinPackSize').value = roll.minPackSize == null ? '' : String(roll.minPackSize);
    $('mailRollMethod').value = roll.rerollMethod;
    $('mailRollMax').value = String(roll.maxRerollsPerMap);
    $('mailRollChisel').value = roll.applyChisel == null ? '' : String(roll.applyChisel);
    $('mailRollUpgradeNormal').checked = roll.upgradeNormalWithAlchemy;
    $('mailRollVaal').checked = roll.applyVaalAfter;
    for (const check of mailRollAvoidChecks) check.checked = roll.avoidMagicTypes.includes(Number(check.value));
    for (const check of mailTierChecks) check.checked = mail.tiers.includes(Number(check.value));
    for (const check of mailCategoryChecks) check.checked = mail.selectedCategories.includes(check.value);
    renderNames();
    renderBossChoices();
    updateMavenControls();
    updateMailControls();
    mailRefreshStats();
  }

  function showPanel(open) {
    $('panel').hidden = !open;
    $('launcher').setAttribute('aria-expanded', String(open));
  }

  function attachDrag(handle, element, key, onTap) {
    let startPoint;
    const setPosition = (left, top) => {
      element.style.left = `${Math.max(0, Math.min(innerWidth - element.offsetWidth, left))}px`;
      element.style.top = `${Math.max(0, Math.min(innerHeight - element.offsetHeight, top))}px`;
      element.style.bottom = 'auto';
    };
    const positionKey = `${STORE}.${key}`;
    function restore() {
      const position = load(positionKey);
      if (position && !element.hidden) setPosition(position.left, position.top);
    }
    window.addEventListener('resize', restore);
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0 || (event.target !== handle && event.target.closest('button'))) return;
      const box = element.getBoundingClientRect();
      startPoint = { x: event.clientX, y: event.clientY, left: box.left, top: box.top, moved: false };
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', event => {
      if (!startPoint) return;
      const dx = event.clientX - startPoint.x;
      const dy = event.clientY - startPoint.y;
      if (Math.abs(dx) + Math.abs(dy) < 5 && !startPoint.moved) return;
      startPoint.moved = true;
      setPosition(startPoint.left + dx, startPoint.top + dy);
    });
    handle.addEventListener('pointerup', () => {
      if (startPoint?.moved) {
        const { left, top } = element.getBoundingClientRect();
        try { localStorage.setItem(positionKey, JSON.stringify({ left, top })); } catch { /* 拖动仍可使用 */ }
      } else if (startPoint && onTap) onTap();
      startPoint = undefined;
    });
    handle.addEventListener('pointercancel', () => { startPoint = undefined; });
    restore();
    return restore;
  }

  document.body.append(host);
  for (let tier = 1; tier <= 16; tier++) $('tier').add(new Option(`T${tier}`, String(tier)));
  for (let tier = 1; tier <= 17; tier++) $('mapDestroyBelow').add(new Option(`T${tier}`, String(tier)));
  const restorePanel = attachDrag($('panel').querySelector('header'), $('panel'), 'panel');
  function togglePanel() {
    showPanel($('panel').hidden);
    restorePanel();
  }
  attachDrag($('launcher'), $('launcher'), 'launcher', togglePanel);
  $('launcher').addEventListener('click', event => { if (event.detail === 0) togglePanel(); });
  $('close').addEventListener('click', () => { showPanel(false); $('launcher').focus(); });
  for (const button of root.querySelectorAll('[data-view]')) {
    button.addEventListener('click', () => {
      for (const tab of root.querySelectorAll('[data-view]')) {
        tab.setAttribute('aria-pressed', String(tab === button));
        $(tab.dataset.view).hidden = tab !== button;
      }
      if (button.dataset.view === 'logs') renderLogs();
    });
  }
  $('add').addEventListener('submit', event => {
    event.preventDefault();
    settings.names = splitNames([...settings.names, ...splitNames($('name').value)]);
    $('name').value = '';
    clearEquipmentResults();
    save();
    renderNames();
  });
  for (const id of ['bag', 'storage', 'match', 'tier', 'target', 'arenaLimit', 'afterBoss', 'bossMailRoll', 'bossBagRoll']) {
    $(id).addEventListener('change', () => {
      const input = $(id);
      if (!input.validity.valid) return;
      settings[id] = input.type === 'checkbox' ? input.checked : typeof defaults[id] === 'number' ? Number(input.value) : input.value;
      if (['bag', 'storage', 'match'].includes(id)) clearEquipmentResults();
      save();
    });
  }
  $('equipDetail').addEventListener('change', () => {
    settings.equipDetail = $('equipDetail').checked;
    save();
    renderEquipmentResults();
    syncEquipDetailPanes();
    refreshEquipDetailFormatter();
  });
  $('bossChoice').addEventListener('change', () => {
    settings.boss = $('bossChoice').value;
    $('refillState').textContent = '';
    save();
    updateBossControls();
  });
  $('stop').addEventListener('click', () => {
    if (mavenRun) {
      log('info', '贤主', '用户点击停止');
      mavenRun.controller.abort();
      mavenSetState(mavenRun, '正在停止，等待已发出的请求结束。');
    } else if (run) {
      log('info', '补队', '用户点击停止');
      run.controller.abort();
      $('refillState').textContent = '正在停止，等待已发出的入队请求结束。';
    }
    updateBossControls();
  });
  for (const [id, key] of [['mavenWitness', 'witness'], ['mavenInvite', 'invite'], ['mavenUber', 'uber']]) {
    $(id).addEventListener('change', () => {
    settings.maven[key] = $(id).checked;
    save();
    log('info', '配置', '自动贤主选项变更', { maven: settings.maven });
    const enabled = Boolean(settings.maven.witness || settings.maven.invite || settings.maven.uber);
      setMavenText(enabled ? '配置已更改，点「刷新进度」查看下一步。' : '请至少开启一项自动贤主功能。', !enabled);
      updateBossControls();
    });
  }
  $('bossInfluence').addEventListener('change', () => {
    settings.bossInfluence = $('bossInfluence').value;
    save();
    updateBossControls();
  });
  $('bossRollFilter').addEventListener('change', () => {
    settings.bossRollFilter = $('bossRollFilter').value;
    save();
  });
  for (const [id, key] of [['bossExcludeFaction', 'faction'], ['bossExcludeGuardian', 'guardian'], ['bossExcludeConqueror', 'conqueror']]) {
    $(id).addEventListener('change', () => {
      const set = new Set(settings.bossExcludeMapTypes);
      if ($(id).checked) set.add(key); else set.delete(key);
      settings.bossExcludeMapTypes = ['faction', 'guardian', 'conqueror'].filter(value => set.has(value));
      save();
    });
  }
  for (const id of ['bossAutoEldritchBoss', 'bossEldritchOnly84', 'bossEldritchDiscardPrereq']) {
    $(id).addEventListener('change', () => {
      settings[id] = $(id).checked;
      save();
    });
  }
  $('mailReceiver').addEventListener('change', () => {
    settings.mail.receiverName = $('mailReceiver').value.trim();
    save();
  });
  $('mailInterval').addEventListener('change', () => {
    const value = Math.max(1, Number($('mailInterval').value) || 30);
    settings.mail.intervalMin = value;
    $('mailInterval').value = String(value);
    save();
    if (mailTimer) mailArmTimer();
    mailRefreshStats();
  });
  $('mailPerMail').addEventListener('change', () => {
    const value = Math.max(0, Number($('mailPerMail').value) || 0);
    settings.mail.perMail = value;
    $('mailPerMail').value = String(value);
    save();
  });
  $('mailGroupMode').addEventListener('change', () => {
    settings.mail.groupMode = $('mailGroupMode').value === 'merge' ? 'merge' : 'split';
    save();
  });
  $('mailSkipCorrupted').addEventListener('change', () => {
    settings.mail.skipCorrupted = $('mailSkipCorrupted').checked;
    save();
  });
  $('mailBrainKeyword').addEventListener('change', () => {
    const value = $('mailBrainKeyword').value.trim() || MAIL_BRAIN_KEYWORD_DEFAULT;
    settings.mail.brainKeyword = value;
    $('mailBrainKeyword').value = value;
    save();
  });
  $('mailRollEnabled').addEventListener('change', () => {
    settings.mail.autoRoll.enabled = $('mailRollEnabled').checked;
    save();
  });
  $('mailRollMinQuantity').addEventListener('change', () => {
    settings.mail.autoRoll.minQuantity = mailReadRollNumber('mailRollMinQuantity', 0, 250);
    save();
  });
  $('mailRollMinPackSize').addEventListener('change', () => {
    settings.mail.autoRoll.minPackSize = mailReadRollNumber('mailRollMinPackSize', 0, 120);
    save();
  });
  $('mailRollMethod').addEventListener('change', () => {
    settings.mail.autoRoll.rerollMethod = $('mailRollMethod').value === 'scour_alch' ? 'scour_alch' : 'chaos';
    save();
  });
  $('mailRollMax').addEventListener('change', () => {
    const value = int($('mailRollMax').value, MAIL_ROLL_DEFAULTS.maxRerollsPerMap, 1, 50);
    settings.mail.autoRoll.maxRerollsPerMap = value;
    $('mailRollMax').value = String(value);
    save();
  });
  $('mailRollChisel').addEventListener('change', () => {
    const raw = $('mailRollChisel').value;
    const value = raw === '' ? null : Number(raw);
    settings.mail.autoRoll.applyChisel = MAIL_ROLL_CHISEL_VALUES.has(value) ? value : null;
    save();
  });
  $('mailRollUpgradeNormal').addEventListener('change', () => {
    settings.mail.autoRoll.upgradeNormalWithAlchemy = $('mailRollUpgradeNormal').checked;
    save();
  });
  $('mailRollVaal').addEventListener('change', () => {
    settings.mail.autoRoll.applyVaalAfter = $('mailRollVaal').checked;
    save();
  });
  $('mailTierAll').addEventListener('click', () => {
    settings.mail.tiers = Array.from({ length: MAIL_TIER_MAX }, (_, i) => i + 1);
    for (const check of mailTierChecks) check.checked = true;
    save();
  });
  $('mailTierClear').addEventListener('click', () => {
    settings.mail.tiers = [];
    for (const check of mailTierChecks) check.checked = false;
    save();
  });
  $('mailStart').addEventListener('click', () => {
    if (mavenRun) {
      mailLog('自动贤主运行中，已暂停邮寄定时；请先停止贤主再开启。', 'warn');
      updateMailControls();
      return;
    }
    save(); mailArmTimer();
  });
  $('mailStop').addEventListener('click', () => { mailDisarmTimer(); });
  $('mailSend').addEventListener('click', () => { save(); void mailDoSend(); });
  $('mailPreview').addEventListener('click', () => { save(); void mailDoSend({ previewOnly: true }); });
  $('mailDetect').addEventListener('click', async () => {
    if (mailRun) return;
    try {
      const id = requireCharacter();
      const name = await mailFetchCurrentName(id, undefined);
      if (name) {
        $('mailReceiver').value = name;
        settings.mail.receiverName = name;
        save();
        mailLog(`已读取当前角色名：${name}`, 'info');
      } else {
        mailLog('未能读取角色名，请手动填写。', 'error');
      }
    } catch (error) {
      mailLog('读取角色名失败：' + (error?.message || error), 'error', error?.stack ? { stack: error.stack.split('\n').slice(0, 8).join('\n') } : undefined);
    }
  });
  $('copy').addEventListener('click', () => void copyText(settings.names.join('，')));
  $('export').addEventListener('click', () => {
    $('backup').value = JSON.stringify({ version: 5, settings }, null, 2);
    $('backup').select();
    status('配置已导出到文本框。');
  });
  $('import').addEventListener('click', () => {
    try {
      if (run || mavenRun || previewing || mavenPreviewing || loadingTargets || mailRun || mailPending || mailTimer || mapRollRun) throw new Error('请等当前操作结束后再导入配置。');
      const value = JSON.parse($('backup').value);
      if (![2, 3, 4, 5].includes(value?.version) || !Array.isArray(value?.settings?.names)) {
        throw new Error('请选择本助手导出的第 2 至第 5 版配置。');
      }
      settings = preferences(value.settings);
      clearEquipmentResults();
      $('mavenLog').replaceChildren();
      $('mailLog').replaceChildren();
      loadFields();
      save();
      setMavenText('配置已导入，点「刷新进度」查看下一步。');
      status('配置已导入。');
    } catch (error) { status(error.message, true); }
  });
  $('logCopy').addEventListener('click', () => void copyText(logExportText()));
  $('logDownload').addEventListener('click', () => {
    const blob = new Blob([logExportText()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'idlepoe-helper-log-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '.txt';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status('日志已导出。');
  });
  $('logClear').addEventListener('click', () => {
    logEntries.length = 0;
    try { localStorage.removeItem(LOG_STORE); } catch { /* 忽略存储错误 */ }
    renderLogs();
    $('mailLog').replaceChildren();
    status('日志已清空。');
  });
  bindTask('scan', scanEquipment, '正在检查装备…');
  $('mapDestroyBelow').addEventListener('change', () => {
    settings.mapDestroyBelow = int($('mapDestroyBelow').value, 14, 1, 17);
    save();
  });
  $('mapDestroyKeepUnique').addEventListener('change', () => {
    settings.mapDestroyKeepUnique = $('mapDestroyKeepUnique').checked;
    save();
  });
  $('mapRollStart').addEventListener('click', () => {
    save();
    void runMapAutoRoll();
  });
  $('mapRollStop').addEventListener('click', () => {
    if (!mapRollRun) return;
    log('info', '洗图', '用户点击停止');
    mapRollRun.controller.abort();
    $('mapRollState').textContent = '正在停止，等待当前批次结束……';
  });
  bindTask('mapScan', mapStats, '正在读取地图库存…');
  bindTask('mapDestroy', destroyLowTierMaps, '正在读取地图背包…');
  bindTask('refreshBosses', refreshBosses, '正在读取异界与竞技场…');
  bindTask('preview', async () => {
    if (selectedBoss()?.kind === 'maven') await previewMaven();
    else await preview();
  }, '正在预览队列和库存…');
  $('start').addEventListener('click', () => {
    if (selectedBoss()?.kind === 'maven') {
      void startMaven().catch(error => {
        logError('贤主', '启动自动贤主失败', error);
        setMavenText(error.message, true);
        status(error.message, true);
      });
    } else {
      void start().catch(error => {
        logError('补队', '启动补队失败', error);
        status(error.message, true);
      });
    }
  });
  window.addEventListener('pagehide', () => {
    log('info', '页面', '页面正在卸载或刷新，脚本停止运行');
    run?.controller.abort();
    mavenRun?.controller.abort();
    if (mailTimer) { clearInterval(mailTimer); mailTimer = null; }
    mailRun?.controller.abort();
    mapRollRun?.controller.abort();
  });
  buildMailChecks();
  loadFields();
  startEquipDetailPaneSync();
  save();
  log('info', '启动', `脚本 v${SCRIPT_VERSION} 已加载`, {
    href: location.href, character: character() || '', maven: settings.maven, mail: settings.mail, savedLogs: logEntries.length,
  });
})();
