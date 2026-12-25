'use strict';
/**
 * 模块职责：从原始地图重建小学堂的旧档，并验证夜路两种结局、九种口令。
 * 关键约束：不伪造可交互距离，不把原作未发布的地图当成续关。
 */
const assert = require('node:assert/strict');
const scenes = require('../assets/resources/config/czconfig.json');
const repair = require('../assets/Scripts/ConfigRepair').default;
const saves = require('../assets/Scripts/SaveManager').default;
const night = require('../assets/Scripts/NightDispatch');
const items = JSON.parse(scenes.find(v => v.name === 'scenes_d3_3').content).confArr;
const item = index => items.find(v => v.index === index);
const event = (index, id) => item(index).eventTrigger.find(v => v.index === id);
event(3, 2).isFinish = true;
event(3, 12).isFinish = true; // 旧版误触
repair.repairSupply(items, []);
assert.equal(item(21).isHide, true);
assert.equal(event(3, 12).trigger, '0');
assert.equal(event(3, 12).isFinish, false);
assert.equal(item(20).isHide, true);
const authorized = [{cross: 3, param: '20|1'}];
repair.repairSupply(items, authorized);
assert.equal(item(18).isHide, true);
assert.equal(item(20).isHide, false);
assert.equal(item(21).isHide, true);
event(20, 2).isFinish = true;
repair.repairSupply(items, authorized);
assert.equal(item(21).isHide, false);
assert.equal(repair.repairSupply(items, authorized), 0);
assert.equal(event(21, 1).param, 'prop25');
assert.equal(event(21, 3).param, '18|1');
assert(item(21).x + 220 < item(20).x);
assert(item(20).x < item(3).x - item(3).box.width * item(3).sx / 2 - 58);
event(21, 1).isFinish = true;
repair.repairSupply(items, authorized);
assert.equal(item(21).isHide, true);
items.splice(items.indexOf(item(21)), 1);
repair.repairSupply(items, authorized);
assert(!item(21));

assert(saves.isPublishedLocation(3, 4));
assert(!saves.isPublishedLocation(3, 5));
const solutions = new Set();
for (let seed = 0; seed < 9; seed++) {
    const data = night.create(seed);
    assert(data.confArr.slice(1).every(item => typeof item.guide === 'string'));
    const s = data.confArr[0].dispatchProgress;
    assert(night.act(s, 'guard'));
    night.act(s, 'leader');
    night.act(s, 'scout');
    assert(night.act(s, 'guard'));
    night.act(s, 'guide');
    assert.equal(night.act(s, 'guard'), null);
    const restored = JSON.parse(JSON.stringify(s));
    const q = night.question(restored);
    assert.deepEqual(night.question(s), q);
    assert.equal(new Set([q.answer1, q.answer2, q.answer3]).size, 3);
    solutions.add(q['answer' + q.right]);
    night.act(restored, 'kit');
    assert(night.act(restored, 'guard'));
    night.act(restored, 'wounded');
    assert.equal(night.act(restored, 'guard'), null);
    assert.notEqual(night.ending(s), night.ending(restored));
}
assert.equal(solutions.size, 9);
console.log('小学堂申请、旧档、拾取与跨图链；夜路 9 种口令、读档和双结局通过');
