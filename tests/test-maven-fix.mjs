import fs from 'node:fs';
const file = new URL('../IdlePOE-装备和地图助手.user.js', import.meta.url);
const src = fs.readFileSync(file, 'utf8');
const start = src.indexOf('// 自动贤主决策核心：只读输入，不访问页面或网络。');
const end = src.indexOf('// 自动贤主决策核心结束。');
if (start < 0 || end < 0) throw new Error('core markers not found');
const core = src.slice(start, end);
const prelude = `
${src.slice(src.indexOf("const FIXED_AREAS ="), src.indexOf("const INFLUENCES ="))}
const MAVEN_UBER_KIND = 'uber_maven_pinnacle';
const int = (value, fallback, min, max) => { const n = Number(value); return Number.isInteger(n) && n >= min && n <= max ? n : fallback; };
const queueLimit = state => int(state.queueMax, 20, 1, 1000);
`;
const planMavenAction = new Function(prelude + core + '; return planMavenAction;')();
const mk = (id, base, tier, over = {}) => ({ id, mapKind: 'regular', rarity: 1, tier, baseMap: { id: base }, displayName: id, ...over });
const witnessed = ['port_map','haunted_mansion_map','phantasmagoria_map','primordial_pool_map','arid_lake_map','thicket_map','park_map'];
const baseInfluence = { reclaimable: false, targets: { maven: { current: 7, required: 10, minimumTier: 14 } }, progress: { maven: { witnessed } } };
const options = { witness: true, invite: false, uber: false };
const baseState = { queue: [], active: null, queueMax: 20, queuePaused: false, strategy: {} };
const ATLAS = new Set(['port_map','haunted_mansion_map','phantasmagoria_map','primordial_pool_map','arid_lake_map','thicket_map','park_map','desert_map','museum_map','vaal_temple_map','sanctuary_map']);
const plan = (args) => planMavenAction({ atlasAreas: ATLAS, atlasObjectives: [], ...args });
let failures = 0;
function check(name, cond, detail) { if (cond) console.log('PASS', name); else { failures++; console.log('FAIL', name, JSON.stringify(detail)); } }

let p = plan({ session: baseState, influence: baseInfluence, options, maps: [mk('m_port','port_map',16), mk('m_desert','desert_map',14)] });
check('skip witnessed atlas base', p.type === 'queue' && p.category === 'witness' && p.map.baseMap.id === 'desert_map', p);

p = plan({ session: baseState, influence: baseInfluence, options, maps: [mk('m_shaper','shaper_guardian_minotaur_map',16,{ mapKind: 'shaper_guardian', rarity: 2 })] });
check('shaper guardian excluded from direct atlas witness', p.type === 'wait' && /缺少未见证的异界区域/.test(p.reason), p);

p = plan({ session: baseState, influence: baseInfluence, options, maps: [mk('m_nightkey','nightmare_map_key',16,{ mapKind: 'nightmare', rarity: 2 })] });
check('nightmare key excluded from direct atlas witness', p.type === 'wait' && /缺少未见证的异界区域/.test(p.reason), p);

p = plan({ session: baseState, influence: baseInfluence, options, maps: [mk('m_sanct','sanctuary_map',16,{ mapKind: 'nightmare', rarity: 2 })] });
check('nightmare atlas area counted direct', p.type === 'queue' && p.map.baseMap.id === 'sanctuary_map', p);

p = plan({ session: baseState, influence: baseInfluence, options, maps: [mk('m_trace','museum_map',16,{ mapKind: 'memory_trace', rarity: 1 })] });
check('memory_trace atlas base counted direct', p.type === 'queue' && p.map.baseMap.id === 'museum_map', p);

p = plan({ session: baseState, influence: baseInfluence, options, maps: [mk('m_vaal','vaal_temple_map',16,{ rarity: 2 })] });
check('vaal temple atlas area counted direct', p.type === 'queue' && p.map.baseMap.id === 'vaal_temple_map', p);

p = plan({ session: baseState, influence: baseInfluence, options, maps: [mk('m_unique','museum_map',14,{ uniqueMapId: 'unique1', rarity: 4 })] });
check('unique map excluded', p.type === 'wait' && /缺少未见证的异界区域/.test(p.reason), p);

p = plan({ session: baseState, influence: baseInfluence, options, maps: [mk('m_blight','museum_map',14,{ mapKind: 'blighted' })] });
check('blighted map excluded', p.type === 'wait', p);

p = plan({ session: baseState, influence: baseInfluence, options, maps: [mk('m_port','port_map',16), mk('m_park','park_map',14)] });
check('only witnessed atlas maps -> wait without override targets', p.type === 'wait' && /缺少未见证的异界区域/.test(p.reason) && !/后备|升阶/.test(p.reason), p);

const queuedState = { ...baseState, queue: [{ map: { id: 'q1', baseMap: { id: 'museum_map' } }, influence: 'maven' }] };
p = plan({ session: queuedState, influence: baseInfluence, options, maps: [mk('m_museum','museum_map',14), mk('m_desert','desert_map',14)] });
check('dedupe queued atlas witness base', p.type === 'queue' && p.map.baseMap.id === 'desert_map', p);

const staleState = { ...baseState, queue: [{ map: { id: 'q2', baseMap: { id: 'port_map' } }, influence: 'maven' }] };
p = plan({ session: staleState, influence: baseInfluence, options, maps: [mk('m_port2','port_map',16), mk('m_desert','desert_map',14)] });
check('stale queued witnessed base ignored', p.type === 'queue' && p.map.baseMap.id === 'desert_map', p);

const specialQueue = { ...baseState, queue: [{ map: { id: 'q3', baseMap: { id: 'shaper_guardian_hydra_map' } }, influence: 'maven' }] };
p = plan({ session: specialQueue, influence: baseInfluence, options, maps: [mk('m_desert','desert_map',14)] });
check('queued shaper witness does not reduce atlas pending', p.type === 'queue' && p.map.baseMap.id === 'desert_map' && p.remaining === 3, p);

const freshInfluence = { reclaimable: false, targets: { maven: { current: 0, required: 3, minimumTier: 6 } }, progress: { maven: { witnessed: [] } } };
p = plan({ session: baseState, influence: freshInfluence, options, maps: [mk('m1','port_map',16), mk('m2','desert_map',14)] });
check('fresh cycle picks atlas map', p.type === 'queue' && p.map.baseMap.id === 'desert_map', p);

// ---- 区域覆盖后备 ----
const objectives = [
  { baseMapId: 'desert_map', name: '贫瘠之地', tier: 14, reachable: true, requirement: 'rareCorrupted' },
  { baseMapId: 'museum_map', name: '古博物馆', tier: 14, reachable: true, requirement: 'rareCorrupted' },
  { baseMapId: 'dungeon_map', name: '禁魂炎狱', tier: 15, reachable: true, requirement: 'rareCorrupted' },
  { baseMapId: 'sanctuary_map', name: '没落圣所', tier: 16, reachable: true, requirement: 'nightmare' },
];
p = plan({ session: baseState, influence: baseInfluence, options, atlasObjectives: objectives, maps: [mk('m_port','port_map',16)] });
check('area override used when no direct unwitnessed ticket', p.type === 'queue' && p.category === 'override' && p.map.baseMap.id === 'port_map' && p.areaOverride === 'desert_map' && p.targetTier === 14, p);

p = plan({ session: baseState, influence: baseInfluence, options, atlasObjectives: objectives, maps: [mk('m_desert','desert_map',14), mk('m_port','port_map',16)] });
check('direct unwitnessed ticket preferred over area override', p.type === 'queue' && p.category === 'witness' && p.map.baseMap.id === 'desert_map', p);

p = plan({ session: baseState, influence: baseInfluence, options, atlasObjectives: [objectives[3]], maps: [mk('m_port','port_map',16)] });
check('nightmare target not used for auto override', p.type === 'wait', p);

const overrideQueued = { ...baseState, queue: [{ map: { id: 'q4', baseMap: { id: 'port_map' } }, influence: 'maven', areaOverride: { mode: 'area', baseMapId: 'desert_map' } }] };
p = plan({ session: overrideQueued, influence: baseInfluence, options, atlasObjectives: objectives, maps: [mk('m_port2','port_map',16)] });
check('queued override target excluded and next target chosen', p.type === 'queue' && p.category === 'override' && p.areaOverride === 'museum_map', p);

p = plan({ session: baseState, influence: baseInfluence, options, atlasObjectives: objectives, maps: [mk('low','port_map',13)] });
check('no ticket eligible for override -> wait with reason', p.type === 'wait' && /区域覆盖/.test(p.reason) && p.collectMail === true, p);

const doneInfluence = { ...baseInfluence, targets: { maven: { current: 10, required: 10, minimumTier: 14 } } };
p = plan({ session: baseState, influence: doneInfluence, options, atlasObjectives: objectives, maps: [] });
check('completed target does not request mail', p.type === 'wait' && p.collectMail === false, p);

p = plan({ session: baseState, influence: baseInfluence, options, atlasObjectives: objectives, maps: [mk('m_port','port_map',16)] });
check('override queue does not set collectMail', p.type === 'queue' && p.category === 'override' && !p.collectMail, p);

p = plan({ session: baseState, influence: baseInfluence, options, atlasObjectives: objectives, maps: [] });
check('no ticket -> wait requests mail supplement', p.type === 'wait' && p.collectMail === true, p);

import { rejects } from 'node:assert/strict';
const fn = name => {
  const start = src.search(new RegExp(`^  (?:async )?function ${name}\\(`, "m"));
  if (start < 0) throw Error(name);
  return src.slice(start, src.indexOf("\n  }", start) + 4);
};
const build = new Function('env', prelude + ['influenceLabel','targetCount','enqueueTicket','mavenQueued','refill'].map(fn).join('\n') + `
  const session = () => env.state, readMapBag = () => [{id:'ticket'}], ticketCandidates = maps => maps;
  const publishUpdates = () => {}, log = () => {}, $ = () => ({});
  const api = (_, path, {body}) => {
    env.calls.push(body);
    env.state.queue.push({map:{id:body.mapId}, influence:env.actual ?? body.influence, areaOverride:body.areaOverride});
    return env.state;
  };
  return {refill, targetCount};`);
for (const influence of ['searing_exarch','eater_of_worlds']) {
  const boss = {kind:'map',id:'vaal_pyramid_map'};
  const old = {map:{id:'old'}, influence:'maven',areaOverride:{mode:'area',baseMapId:boss.id}};
  const env = {state:{queue:[old]}, calls:[]};
  const {refill,targetCount} = build(env);
  const run = {controller:new AbortController(),added:0,options:{boss,influence,target:1}};
  check(influence+' excludes old area',targetCount(env.state,boss,influence)===0);
  await refill(run);
  env.state.active = env.state.queue.pop();
  await refill(run);
  check(influence+' waits for queued and active Maven',!env.calls.length);
  env.state.active = null;
  await refill(run);
  check(influence+' resumes with correct area',env.calls.length===1 && env.calls[0].influence===influence && env.calls[0].areaOverride.baseMapId===boss.id);
  env.state.queue = []; env.actual = 'maven'; run.options.boss = {kind:'influence'};
  await rejects(refill(run),/队列返回贤主见证/);
  check(influence+' rejects wrong receipt without override',!env.calls[1].areaOverride && run.added===1);
  run.controller.abort();
  await rejects(refill(run),{name:'AbortError'});
  check(influence+' stop prevents submissions',env.calls.length===2);
}
process.exit(failures ? 1 : 0);