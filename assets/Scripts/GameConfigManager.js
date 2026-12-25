'use strict';

/**
 * 模块职责：加载、修复并持久化章节配置与玩家进度。
 * 关键约束：损坏键局部恢复，不能因单项异常清空全部收藏和解锁。
 */

var e = module;
var o = exports;

var i, n = this && this.__extends || (i = function (t, e) {
            return (i = Object.setPrototypeOf || {
                __proto__: []
            } instanceof Array && function (t, e) {
                t.__proto__ = e;
            } || function (t, e) {
                for (var o in e) e.hasOwnProperty(o) && (t[o] = e[o]);
            })(t, e);
        }, function (t, e) {
            i(t, e);
            function o() {
                this.constructor = t;
            }
            t.prototype = null === e ? Object.create(e) : (o.prototype = e.prototype, new o());
        });
        Object.defineProperty(o, "__esModule", {
            value: !0
        });
        var a = require("./GameState"), s = require("./SaveManager"), c = require("./ConfigRepair"), r = function (t) {
            n(e, t);
            function e() {
                return null !== t && t.apply(this, arguments) || this;
            }
            e.readJSON = function (t, e) {
                var o = cc.sys.localStorage.getItem(t);
                if (null == o || "" == o) return e;
                try {
                    var i = JSON.parse(o);
                    return null == i ? e : i;
                } catch (n) {
                    // 截断或旧存档不能让整个游戏无法启动，只移除损坏键并保留其他章节进度。
                    console.warn("------------ 存档损坏，已忽略 " + t, n);
                    cc.sys.localStorage.removeItem(t);
                    return e;
                }
            };
            e.loadMapConf = function (t) {
                var n = 0;
                for (var e = 0, o = t; e < o.length; e++) {
                    var i = o[e];
                    this.confData[i.name] = JSON.parse(i.content);
                    n += c.default.repairScene(i.name, this.confData[i.name]);
                }
                n && console.warn("------------ 已应用兼容配置修复 " + n + " 处");
                console.log("------------ loadMapConf ", this.confData);
            };
            e.setPointConf = function (t, e) {
                console.log("---------- 保存关卡数据 " + t);
                console.log("---------- 保存关卡数据 ", e);
                this.confData[t] = e;
                cc.sys.localStorage.setItem(t, JSON.stringify(e));
            };
            e.getPointConf = function (t) {
                console.log("---------- 读取关卡数据 " + t);
                // 游戏运行时会原地标记事件完成、删除物品。重选同一关必须取干净的模板副本。
                if (a.default.isTest) return this.confData[t] && JSON.parse(JSON.stringify(this.confData[t]));
                var e = cc.sys.localStorage.getItem(t);
                console.log("---------- 读取关卡数据 ", e);
                return this.readJSON(t, this.confData[t] || null);
            };
            e.loadTempData = function () {
                var t = cc.sys.localStorage.getItem("tempData");
                console.log("-------- loadTempData ", t);
                this.tempData = this.readJSON("tempData", {});
                "object" != typeof this.tempData && (this.tempData = {});
            };
            e.saveTempData = function (t, e, o, i) {
                void 0 === o && (o = null);
                void 0 === i && (i = "walk");
                this.tempData[t] || (this.tempData[t] = {});
                this.tempData[t].itemArr = e;
                null != o && (this.tempData[t].heroPos = o);
                this.tempData[t].gomod = i;
                s.default.writeIfChanged("tempData", JSON.stringify(this.tempData));
                s.default.scheduleCommit("temp-data", a.default.playData);
            };
            e.getTempData = function (t) {
                var e = this.readJSON("tempData", {});
                if (e && "object" == typeof e && e[t]) {
                    this.tempData[t] = e[t];
                    if (Array.isArray(this.tempData[t].itemArr)) {
                        var o = {
                            confArr: this.tempData[t].itemArr
                        }, i = c.default.repairScene(t, o, a.default.itemData || {});
                        if (i) {
                            this.tempData[t].itemArr = o.confArr;
                            e[t] = this.tempData[t];
                            s.default.writeIfChanged("tempData", JSON.stringify(e));
                            s.default.scheduleCommit("temp-data-migration", a.default.playData);
                            console.warn("------------ 已迁移旧关卡存档 " + t + "，修复 " + i + " 处");
                        }
                    }
                    return this.tempData[t];
                }
                return "";
            };
            e.saveCrossData = function (t) {
                s.default.writeIfChanged("cross", JSON.stringify(t));
                s.default.scheduleCommit("cross-data", a.default.playData);
            };
            e.getCorssData = function () {
                return this.readJSON("cross", null);
            };
            e.cleanCorssData = function () {
                s.default.removeIfPresent("cross");
                s.default.scheduleCommit("clear-cross", a.default.playData);
            };
            e.saveHeroItem = function (t) {
                s.default.writeIfChanged("heroItem", JSON.stringify(t));
                s.default.scheduleCommit("hero-item", a.default.playData);
            };
            e.getHeroItem = function () {
                return this.readJSON("heroItem", null);
            };
            e.cleanHeroItem = function () {
                s.default.removeIfPresent("heroItem");
                s.default.scheduleCommit("clear-hero-item", a.default.playData);
            };
            e.saveHeroFollow = function (t) {
                s.default.writeIfChanged("heroFollow", JSON.stringify(t));
                s.default.scheduleCommit("hero-follow", a.default.playData);
            };
            e.getHeroFollow = function () {
                return this.readJSON("heroFollow", null);
            };
            e.cleanHeroFollow = function () {
                s.default.removeIfPresent("heroFollow");
                s.default.scheduleCommit("clear-hero-follow", a.default.playData);
            };
            e.saveHeroSpine = function (t) {
                s.default.writeIfChanged("heroSpine", t);
                s.default.scheduleCommit("hero-spine", a.default.playData);
            };
            e.getHeroSpine = function () {
                return cc.sys.localStorage.getItem("heroSpine");
            };
            e.cleanHeroSpine = function () {
                s.default.removeIfPresent("heroSpine");
                s.default.scheduleCommit("clear-hero-spine", a.default.playData);
            };
            e.clearRunState = function () {
                s.default.writeIfChanged("tempData", "");
                this.tempData = {};
                s.default.removeIfPresent("cross");
                this.cleanHeroItem();
                this.cleanHeroFollow();
                this.cleanHeroSpine();
                s.default.scheduleCommit("clear-run-state", a.default.playData);
            };
            e.cleanAllSave = function () {
                this.clearRunState();
                // 只有明确执行“重置全部进度”才能清除永久收藏、剧情记录和解锁。
                s.default.removeIfPresent("longmarch");
                s.default.clearSnapshots();
            };
            e.getLoadDragonBones = function (t) {
                for (var e = "scenes_d" + t + "_", o = 1, i = {}, n = []; ;) {
                    var a = this.confData[e + o];
                    if (!a) break;
                    for (var s = 0, r = a.confArr; s < r.length; s++) {
                        var c = r[s].ani;
                        null != c && "" != c && (i[c] = 1);
                    }
                    o++;
                }
                for (var l in i) n.push(l);
                console.log("--------- getLoadDragonBones ", n);
                return n;
            };
            e.confData = {};
            e.tempData = {};
            return e;
        }(cc.Component);
        o.default = r;
