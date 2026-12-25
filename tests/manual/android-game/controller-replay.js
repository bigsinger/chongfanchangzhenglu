'use strict';

/**
 * 模块职责：在不连接设备的情况下回放电视输入。复用场景脚本和弹窗管理器，
 * 仅替代 Cocos 生命周期、贴图加载、原生回调与物理移动。
 * 关键约束：对话框、场景过渡、失焦、触屏接管不能向玩法泄漏确认或持续移动。
 */

const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const noop = () => {};
const signals = [];
const context = vm.createContext({
  window: {}, sp: {}, console,
  jsb: { reflection: { callStaticMethod: () => true } },
  cc: {
    _RF: { push: noop, pop: noop },
    Component: function Component() {}, v2: (x, y) => ({ x, y }),
    _decorator: { ccclass: c => c, property: () => noop },
    sys: { isNative: true, os: 'Android', OS_ANDROID: 'Android' },
    Node: { EventType: { TOUCH_START: 'start' } },
    Director: {}, director: { on: noop }, game: { on: noop },
    isValid: obj => !!obj && !obj.destroyed
  }
});
const state = { goodsConf: {}, chapterName: ['第一节'], chapterData: { 2: [{ id: 1 }] }, chapterMax: { 1: { plotname: '先锋' } } };
// 验证本机生成的 Creator 2.4.15 正式包时，只提取模块表，不启动整个游戏。
// 常规 npm test 直接读取源码，不依赖生成目录或 Android 工具链。
let bundle;
if (process.argv[2] === '--bundle-stdin') {
  const source = fs.readFileSync(0, 'utf8');
  const start = source.indexOf('}({\n');
  const end = source.lastIndexOf('}, {}, [');
  assert(start > 0 && end > start, '无法识别 Creator 主包的模块表');
  bundle = vm.runInContext('(' + source.slice(start + 2, end + 1) + ')', context);
}
const modules = {
  BaseView: { default: function BaseView() {} },
  PopupView: { default: function PopupView() {} },
  Logger: { default: { setContext: noop } },
  TimingEvent: { default: function TimingEvent() {} }
};
function load(name) {
  name = name.replace(/^\.\//, '');
  if (modules[name]) return modules[name];
  if (!['ControllerInput', 'ControllerMenus', 'ControllerFocus', 'ChapterTransitionController',
    'GameplaySceneController', 'ItemCollectionDialog', 'DialogManager', 'GameState', 'PlayerController',
    'GameplayEventController', 'GameplayInteractionQuery', 'InteractiveObject', 'PickupDialog'].includes(name)) return {};
  const mod = { exports: {} };
  modules[name] = mod.exports;
  const register = bundle ? bundle[name][0] : vm.runInContext('(function(require, module, exports){' +
    fs.readFileSync(path.join(__dirname, '../../../assets/Scripts', name + '.js'), 'utf8') + '\n})', context);
  register(load, mod, mod.exports);
  return modules[name] = mod.exports;
}
const pad = load('ControllerInput');
const dialogs = load('DialogManager').default;
const scene = new (load('GameplaySceneController').default)();
Object.assign(scene, {
  node: { activeInHierarchy: true }, hero: {}, hero_ts: { stopMove: noop },
  m_gameReady: true, btnShield: 0, texture_sp: { node: { parent: { parent: { active: false } } } },
  btn_user: { activeInHierarchy: false }, btn_climb: { activeInHierarchy: false },
  alignCamera: noop, revalidateInteractionStack: noop,
  dirCall: d => signals.push('go ' + d), dirEndCall: d => signals.push('stop ' + d),
  startBack: () => signals.push('interact'), startClimbBack: () => signals.push('climb'),
  passBack: () => signals.push('pause'), tipsBack: () => signals.push('hint'),
  instatThrow: () => signals.push('drop')
});
pad.bind(scene, 'game');
const key = (action, pressed = true) => context.window.longMarchPad(action, pressed);
key('right');
key('right', false);
for (let i = 0; i < 3; i++) scene.upGame();
assert.deepEqual(signals, ['go 4']);
scene.upGame();
key('left');
key('reset');
key('left', false);
key('right');
key('touch');
assert.deepEqual(signals.splice(0), ['go 4', 'stop 4', 'go 3', 'stop 3', 'go 4', 'stop 4']);

key('ok');
assert.deepEqual(signals, []);
scene.btn_user.activeInHierarchy = true;
key('left');
dialogs.onModalOpening();
dialogs._pendingMap.story = 1;
key('ok');
delete dialogs._pendingMap.story;
dialogs._popupMap.story = {
  pop: { name: 'plotDialog', activeInHierarchy: true, zIndex: 1 },
  view: { advance: () => signals.push('line'), jumpCall: () => signals.push('skip') }
};
key('ok');
key('back');
dialogs._popupMap.story.pop.destroyed = true;
key('ok');
key('up');
key('back');
assert.deepEqual(signals.splice(0), ['go 3', 'stop 3', 'line', 'skip', 'interact', 'hint', 'pause']);

scene.btn_user.activeInHierarchy = false;
scene.btn_climb.activeInHierarchy = true;
key('ok');
scene.btn_climb.activeInHierarchy = false;
scene.hero_ts.goods = { isthrow: '3', name: '空桶' };
key('down');
key('back');
assert.equal(scene.padItem, null);
key('down');
key('ok');
assert.deepEqual(signals.splice(0), ['climb', 'drop']);

const chapter = new (load('ChapterTransitionController').default)();
chapter.node = { activeInHierarchy: true };
chapter.img_bg = { off: noop, on: noop };
pad.bind(chapter, 'transition');
key('ok');
chapter.awaitContinue(() => signals.push('continue'));
key('ok');
chapter.continueChapter();
key('ok');
assert.deepEqual(signals.splice(0), ['continue']);

// 图鉴单独使用空存档；移动和交互回放均加载游戏本身的状态定义。
const gameState = modules.GameState;
modules.GameState = { default: state };
const book = new (load('ItemCollectionDialog').default)();
modules.GameState = gameState;
Object.assign(book, {
  m_maxId: 2, m_xzChapterId: 1, node_bg2: {}, node_bg: {}, label_tag: {}, label_chapterName: {},
  itemcontent: { children: [], removeAllChildren: noop }, magnify_sp: { opacity: 255 },
  magnify_name: {}, magnify_ms: { string: '上一页' }, magnify_where: { string: '上一页' }
});
book.start();
assert.equal(book.magnify_name.string, '本节暂无收藏道具');
assert.equal(book.magnify_sp.opacity, 0);
assert.equal(book.magnify_ms.string + book.magnify_where.string, '');
console.log('电视输入回放：短按、重置、触屏、模态拦截、对话、攀爬、放下、过场、空页通过');

// 直接执行每帧移动函数，不以静态常量或动画播放速度代替实际位移。
const game = load('GameState').default;
const events = load('GameplayEventController').default;
const Player = load('PlayerController').default;
const Item = load('InteractiveObject').default;
game.loadCom(require('../../../assets/resources/config/comConf.json'));
const player = Object.assign(new Player(), {
  node: { x: 0, y: 0 }, node_mount: {}, node_run: {}, m_body: {},
  setBrightness: noop, setState: noop, setFootstepSound: noop, schedule: noop
});
for (const [mode, speed, goods] of [
  ['walk', 5.8], ['run', 11.6], ['shield', 4.2], ['squat', 3.6],
  ['run', 8, '20'], ['run', 4.2, '21'], ['shield', 4.2, '20']
]) {
  player.node.x = 0;
  player.hero_state = goods ? game.STATE_LOAD : game.STATE_NORMAL;
  player.m_goods = goods ? { id: goods } : null;
  player.setWalkingMode(mode);
  player.posMove(10000, 0);
  for (let frame = 0; frame < 60; frame++) player.moveAct();
  assert(Math.abs(player.node.x - speed * 60) < 0.001, mode + ':' + goods);
  player.stopMove();
}
player.node.x = 0;
player.m_goods = null;
player.hero_state = game.STATE_NORMAL;
player.setWalkingMode('run');
player.posMove(11, 0);
player.moveAct();
assert.equal(player.node.x, 11);
player.stopMove();
const field = Object.assign(new (load('GameplaySceneController').default)(), {
  node: scene.node, hero: player.node, hero_ts: player, btnShield: 420, m_gameReady: true,
  btn_user: {}, btn_climb: {}, alignCamera: noop, tryDeadTreeDescent: () => false,
  camera_master_ts: { initTrack: noop, restoreHeroTracking: noop }, cameraTargetForHero: noop,
  setInteract(op) {
    this.interactMod = op || game.OP_USE;
    this.btn_climb.activeInHierarchy = op === game.OP_CLIMB;
    this.btn_user.activeInHierarchy = !!op && !this.btn_climb.activeInHierarchy;
  }
});
pad.bind(field, 'game');
Object.assign(events, { gameManager: field, hero: player.node, hero_ts: player });
key('left');
key('left', false);
for (let i = 0; i < 5; i++) { player.moveAct(); field.upGame(); }
assert(Math.abs(player.node.x - (11 - 4 * 11.6)) < 0.001);
assert.equal(player.targetX, null);

// 每个手动事件都要能从碰撞、选取、OK 路由到与提示一致的那一条。
// 只替代后续剧情副作用，保留锁、距离和真实的事件顺序。
const maps = require('../../../assets/resources/config/czconfig.json');
const called = [];
// 用空结果表截断剧情副作用，在实际 triggerEvent 完成事件解析时取样。
game.eventMap = {};
context.console = { log: noop };
modules.Logger.default.setContext = data => called.push(data.event);
let count = 0;
const dispatch = require('../../../assets/Scripts/NightDispatch');
for (const map of require('./published-maps.json').concat(dispatch.level)) {
  const data = map === dispatch.level ? dispatch.create() : JSON.parse(maps.find(row => row.name === map.scene).content);
  require('../../../assets/Scripts/ConfigRepair').default.repairScene(map.scene, data);
  const rows = data.confArr;
  for (const conf of rows) {
    const item = Object.assign(new Item(), { itemConf: conf, eventArr: conf.eventTrigger });
    const node = { x: 0, y: 0, activeInHierarchy: true, getComponent: type => type === 'InteractiveObject' ? item : null };
    for (const action of (conf.eventTrigger || []).filter(event => Number(event.trigger) > 1)) {
      conf.lockCount = 1;
      events.addStack(node);
      key('ok');
      assert.equal(called.length, 0);
      conf.lockCount = 0;
      field.startBack({ type: 'touch' });
      assert.equal(called.length, 0);
      key('ok');
      assert.equal(called.shift(), conf.index + '|' + action.index + ':' + action.key, map.scene + ':' + conf.name);
      action.isFinish = true;
      events.outStack(node);
      key('ok');
      assert.equal(called.length, 0);
      count++;
    }
  }
}
assert.equal(count, 94); // 原始 88 条，移除手动让路，新增红星报、六个夜路交互。
const far = { activeInHierarchy: true, x: player.node.x + 301, y: 0,
  getComponent: () => ({ getOpType: () => game.OP_PICK }) };
events.addStack(far);
key('ok');
assert.equal(events.itemStack.length, 0);
assert.equal(called.length, 0);
// 火堆边缘已经有物理接触，OK 尚不可用；等 12 帧后继续靠近不再产生 beginContact。
const fireConf = JSON.parse(maps.find(row => row.name === 'scenes_d1_1').content)
  .confArr.find(row => row.name === '火堆');
const fire = Object.assign(new Item(), { itemConf: fireConf, eventArr: fireConf.eventTrigger,
  m_collider: { size: fireConf.box, offset: { x: 0, y: 0 } } });
player.m_collider = { radius: 58, offset: { x: 0, y: 58 } };
const fireNode = { x: player.node.x + 330, y: 80, activeInHierarchy: true,
  getComponent: type => type === 'InteractiveObject' ? fire : null };
events.addStack(fireNode);
field.revalidateInteractionStack();
key('ok');
assert.equal(called.length, 0);
assert.equal(events.itemStack.length, 1);
player.node.x += 60;
key('ok');
assert.equal(called.shift(), '13|15:29');
events.outStack(fireNode);
key('ok');
assert.equal(called.length, 0);
// 第二章长梯的两个入口都在中心 300 以外，必须有实际接触才能从入口上下。
const ladderConf = JSON.parse(maps.find(row => row.name === 'scenes_d2_2').content)
  .confArr.find(row => row.name === '楼梯2');
const ladder = Object.assign(new Item(), { itemConf: ladderConf, eventArr: ladderConf.eventTrigger,
  m_collider: { size: ladderConf.box, offset: { x: 0, y: 0 } } });
const ladderNode = ladder.node = { x: ladderConf.x, y: ladderConf.y, activeInHierarchy: true,
  getComponent: type => type === 'InteractiveObject' ? ladder : null };
player.node.x = ladderNode.x;
for (const y of [ladder.getColliderBottom() - 12, ladder.getColliderTop()]) {
  player.node.y = y;
  key('ok');
  assert.equal(called.length, 0);
  events.addStack(ladderNode);
  key('ok');
  assert.equal(called.shift(), '7|1:8');
  events.outStack(ladderNode);
}
const timed = { getComponent: () => ({ isTiming: true }) };
events.cItem = timed;
events.analysisEvent = op => called.push(op);
field.isCheck = true;
key('ok');
events.cItem = null;
key('ok');
assert.deepEqual(called, [game.OP_COOKING_POTATO]);
// 在物品卡入场阶段按 OK，两次按下仍只允许一次结算。
const card = new (load('PickupDialog').default)();
const popup = dialogs._popupMap.pickup = { pop: { activeInHierarchy: true, name: 'pickupDialog', zIndex: 2 }, view: card };
key('ok');
assert.equal(card.confirmPending, true);
let collected = 0;
Object.assign(context.cc, { sequence: (...steps) => steps, spawn: noop, scaleTo: noop, moveTo: noop, callFunc: noop });
field.mask_goods = { x: 0, y: 0 };
Object.assign(card, { isReady: true, node_black: {}, sp_pickup: { node: { runAction: () => collected++ } } });
card.chickOver();
key('ok');
assert.equal(collected, 1);
popup.pop.destroyed = true;
// 离场后的物理回调不能再读取已释放的主角，也不应干扰下一关。
events.resetTransientState();
events.leaveCollision({ tag: game.CO_ITEM, node: {} });
events.checkCollision({ tag: game.CO_ITEM, node: {} });
const emptyGuide = Object.assign(new Item(), { itemConf: {} });
emptyGuide.hideTopGuide();
console.log('实测帧位移、短按换向、原地解锁、触摸保护、计时确认与离场清理通过；八关手动事件：' + count);
