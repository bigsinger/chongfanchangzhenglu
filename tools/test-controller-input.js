'use strict';

/**
 * 模块职责：回放电视遥控器和手柄的菜单、弹窗和场景切换，使用实际预制体的按钮事件。
 * 关键约束：不依赖设备、不修改存档；保持按钮名称、焦点次序与序列化回调一致。
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert').strict;
const menus = require('../assets/Scripts/ControllerMenus');
const events = [];
const ui = (file) => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets', file)));
  const nodes = data.filter(n => n.__type__ === 'cc.Node').map(n => ({
    name: n._name, children: [], activeInHierarchy: n._active !== false,
    getComponent: () => {
      const button = (n._components || []).find(c => c.__type__ === 'cc.Button');
      return button && { enabled: true, interactable: true, clickEvents: button.clickEvents };
    }
  }));
  return { name: 'root', children: nodes, activeInHierarchy: true };
};
const dialog = name => ui('resources/prefabs/dialog/' + name + '.prefab');
const button = (root, name) => root.children.find(n => n.name === name);
global.cc = {
  Button: 'cc.Button',
  Component: { EventHandler: { emitEvents(handlers, event) {
    assert.ok(event.target.activeInHierarchy);
    assert.equal(handlers.length, 1);
    events.push(handlers[0].handler + (handlers[0].customEventData || ''));
  } } }
};

const main = { node: ui('Scene/mainScene.fire') };
const home = menus.create(main, 'menu', () => events.push('exit'));
for (let i = 0; i < 5; i++) {
  home.accept();
  home.move('down');
}
home.cancel();
assert.deepEqual(events.splice(0), ['btn_gameBack', 'btn_chapter', 'btn_story', 'btn_prop', 'btn_menu', 'exit']);

const levels = require('../tests/manual/android-game/published-maps.json').concat(require('../assets/Scripts/NightDispatch').level);
const cards = dialog('chapterDialog');
const levelView = {
  levelTargets: levels, touchChapter: 1, chapterMap: {},
  focusLevel(index) { this.selectedTarget = this.levelTargets[index]; },
  goGameCall() { events.push(this.selectedTarget.scene); }
};
levels.forEach((_, i) => { levelView.chapterMap[i + 1] = button(cards, 'node_chapter' + (i + 1)); });
const selection = menus.create(levelView, 'chapterDialog');
selection.move('left');
assert.equal(selection.index, 7);
assert.deepEqual(events, []);
selection.accept();
assert.deepEqual(events.splice(0), ['night_dispatch']);
for (const level of levels) {
  selection.move('right');
  assert.equal(selection.nodes[selection.index].name, 'node_chapter' + (selection.index + 1));
  assert.equal(levelView.selectedTarget.scene, level.scene);
}
assert.deepEqual(events, []);

const tips = dialog('tipsDialog');
const confirmation = menus.create({
  suer_node: button(tips, 'btn_sure'), canel_node: button(tips, 'btn_close'),
  m_data: ['是否重置游戏进度？', '请慎重选择']
}, 'tipsDialog');
confirmation.accept();
assert.deepEqual(events.splice(0), ['cancelBack']);

const quiz = menus.create({ node: dialog('answerDialog'), m_nowData: {} },
  'answerDialog', null, () => events.push('pause'));
quiz.move('right');
quiz.accept();
quiz.cancel();
const paused = menus.create({ node: dialog('passDialog') }, 'passDialog');
paused.accept();
assert.deepEqual(events.splice(0), ['btnBack2', 'pause', 'cancelBack']);

const settings = menus.create({
  audioRows: [0, 1, 2].map(() => ({ slider: { node: {}, progress: 1, enabled: true } })),
  node: dialog('setDialog'),
  sliderBack(slider, i) { events.push([i, slider.progress]); }
}, 'setDialog');
settings.move('down');
settings.move('left');
assert.deepEqual(events.splice(0), [[1, .9]]);
console.log('电视操作：主菜单、八关选关、重置默认取消、答题、暂停、音量通过');
