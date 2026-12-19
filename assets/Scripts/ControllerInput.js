'use strict';

/**
 * 模块职责：将 Android 遥控器、摇杆、手柄映射到当前场景或最上层弹窗。
 * 关键约束：不产生模拟触摸；换页、失焦、断开与触屏接管时取消尚未完成的动作。
 */

var dialogs = require("./DialogManager").default;
var menus = require("./ControllerMenus");
var ControllerFocus = require("./ControllerFocus");
var bridge = "org/cocos2dx/javascript/ControllerActivity";
var owner, page, overlay, enabled, installed;

function valid() {
    return owner && cc.isValid(owner, true) && owner.node && owner.node.activeInHierarchy;
}

function stop() {
    if (valid() && page === "game") owner.cancelPadInput();
}

function exit() {
    if (valid() && page === "menu") jsb.reflection.callStaticMethod(bridge, "leaveGame", "()V");
}

function pause() {
    if (valid() && page === "game") owner.passBack();
}

function isCurrent(view) {
    return view && cc.isValid(view, true) && !view.m_navigationPending;
}

function menuFor(view, name) {
    if (!isCurrent(view)) return null;
    if (!view.padMenu) view.padMenu = menus.create(view, name, exit, pause);
    return view.padMenu;
}

function gameHelp(scene) {
    if (!scene.m_gameReady || scene.m_chapterTransitionPending) return "";
    if (scene.padItem) {
        if (Number(scene.padItem.isthrow) === 3) return "OK 放下" + scene.padItem.name + "    返回键取消";
        return "左右调远近    上下调高度    OK 投掷    返回键取消";
    }
    if (scene.padTiming()) return "进入绿色区间后按 OK    返回键暂停";
    if (scene.isCheck || scene.isToucheLong) return "";
    if (scene.hero_ts.ladderState) return "上下爬梯    返回键暂停";
    var action = scene.btn_climb.activeInHierarchy ? "攀爬" : scene.btn_user.activeInHierarchy ?
        scene.m_actionTargetNode && scene.m_actionTargetNode.activeInHierarchy &&
        scene.m_actionTargetLabel.string || "互动" : "靠近后互动";
    var goods = scene.hero_ts.goods;
    var item = goods && Number(goods.isthrow) === 3 ? "    ↓ 放下" : goods && Number(goods.isthrow) === 1 ? "    ↓ 瞄准" : "";
    return "左右移动    OK " + action + "    ↑ 提示" + item + "    返回键暂停";
}

// 焦点在布局和滚动更新之后定位。非手柄模式不创建图形、不扫描场景树。
function draw() {
    if (!enabled || !valid()) return;
    var top = dialogs.controllerTarget();
    var menu, hint = "", target = null;
    if (top) {
        if (!top.pending) menu = menuFor(top.view, top.pop.name);
    } else if (page === "menu") menu = menuFor(owner, page);
    else if (page === "game") hint = gameHelp(owner);
    else if (page === "loading" && !owner.m_openingGateDone) hint = "OK 跳过片头";
    else if (page === "transition" && owner.m_canSkipAnimation) hint = "OK 跳过动画";
    if (menu) {
        target = menu.nodes[menu.index];
        hint = menu.hint;
    }
    if (!overlay) overlay = new ControllerFocus(owner.node);
    overlay.show(target, hint);
}

function receive(key, pressed) {
    if (!valid()) return;
    if (key === "reset" || key === "touch") {
        stop();
        if (key === "touch") {
            enabled = false;
            if (overlay) overlay.root.active = false;
            var popup = dialogs.controllerTarget();
            if (popup && popup.view) popup.view.padMenu = null;
            owner.padMenu = null;
        }
        return;
    }
    if (pressed) enabled = true;
    var top = dialogs.controllerTarget();
    if (top && top.pending || owner.m_navigationPending) return;
    if (top || page === "menu") {
        if (!pressed) return;
        var view = top ? top.view : owner;
        var name = top ? top.pop.name : page;
        var menu = menuFor(view, name);
        if (!menu || view.isRotate || name === "answerDialog" && view.m_isChick) return;
        if (key === "ok") menu.accept();
        else if (key === "back" || key === "pause" && name === "passDialog") menu.cancel();
        else if (menus.step(key) && menu.move) menu.move(key);
        return;
    }
    if (page === "game") return owner.padAction(key, pressed);
    if (!pressed || key !== "ok" && key !== "back") return;
    if (page === "loading" && !owner.m_openingGateDone) owner.skipBack();
    if (page === "transition" && !owner.isGoGame) {
        if (owner.m_controllerContinue) owner.continueChapter();
        else if (owner.m_canSkipAnimation) owner.jumpBack();
    }
}

function bind(scene, name) {
    if (!cc.sys.isNative || cc.sys.os !== cc.sys.OS_ANDROID || typeof jsb === "undefined") return;
    owner = scene;
    page = name;
    overlay = null;
    if (installed) return;
    installed = true;
    window.longMarchPad = receive;
    dialogs.onModalOpening = stop;
    cc.director.on(cc.Director.EVENT_BEFORE_DRAW, draw);
    cc.game.on(cc.game.EVENT_HIDE, stop);
    enabled = jsb.reflection.callStaticMethod(bridge, "connectController", "()Z");
}

module.exports = { bind: bind };
