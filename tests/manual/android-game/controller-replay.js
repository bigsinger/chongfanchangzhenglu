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
  GameState: { default: state },
  GameplayEventController: { default: {} },
  TimingEvent: { default: function TimingEvent() {} }
};
function load(name) {
  name = name.replace(/^\.\//, '');
  if (modules[name]) return modules[name];
  if (!['ControllerInput', 'ControllerMenus', 'ControllerFocus', 'ChapterTransitionController',
        'GameplaySceneController', 'ItemCollectionDialog', 'DialogManager'].includes(name)) return {};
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
  alignCamera: noop, dirCall: d => signals.push('go ' + d), dirEndCall: d => signals.push('stop ' + d),
  startBack: () => signals.push('interact'), startClimbBack: () => signals.push('climb'),
  passBack: () => signals.push('pause'), tipsBack: () => signals.push('hint'),
  instatThrow: () => signals.push('drop')
});
pad.bind(scene, 'game');
const key = (action, pressed = true) => context.window.longMarchPad(action, pressed);
key('right');
key('right', false);
for (let i = 0; i < 7; i++) scene.upGame();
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

const book = new (load('ItemCollectionDialog').default)();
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
