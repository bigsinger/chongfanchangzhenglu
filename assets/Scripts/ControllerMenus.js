'use strict';

/**
 * 模块职责：把遥控器与手柄的逻辑键映射到现有菜单、弹窗和过场操作。
 * 关键约束：只操作顶层窗口，焦点与按钮共用同一节点；方向预览不能提交选择。
 */

function step(key) {
    if (key === "up" || key === "left") return -1;
    if (key === "down" || key === "right") return 1;
    return 0;
}

function wrap(index, count) {
    return (index + count) % count;
}

// 明确列出可操作项，排除隐藏的开发入口、动画装饰和模板节点。
function findNode(root, name) {
    if (root.name === name) return root;
    for (var i = 0; i < root.children.length; i++) {
        var match = findNode(root.children[i], name);
        if (match) return match;
    }
    return null;
}

function buttons(view, names) {
    return names.map(function (name) { return findNode(view.node, name); })
        .filter(function (node) { return node && node.activeInHierarchy; });
}

function choices(view, nodes, initial, hint) {
    if (!nodes.length) return null;
    return {
        nodes: nodes,
        index: Math.min(nodes.length - 1, Math.max(0, initial)),
        hint: hint || "方向键选择    OK 确认    返回键返回",
        move: function (key) {
            this.index = wrap(this.index + step(key), this.nodes.length);
        },
        accept: function () {
            var node = this.nodes[this.index];
            var button = node && node.activeInHierarchy && node.getComponent(cc.Button);
            if (!button || !button.enabled || !button.interactable) return;
            // 保留 Creator 序列化的 handler 与 customEventData，例如答题序号和密码位。
            cc.Component.EventHandler.emitEvents(button.clickEvents, { target: node, currentTarget: node });
        },
        cancel: function () { view._onClose(); }
    };
}

function mainMenu(view, exit) {
    var menu = choices(view, buttons(view, ["btn_game", "btn_chapter", "btn_story", "btn_prop", "btn_menu"]),
        0, "方向键选择    OK 确认    返回键退出");
    menu.cancel = exit;
    // 左侧是纵向菜单，向右可随时回到居中的开始按钮。
    menu.move = function (key) {
        if (key === "left" && !this.index) this.index = 1;
        else if (key === "right" && this.index) this.index = 0;
        else this.index = wrap(this.index + step(key), this.nodes.length);
    };
    return menu;
}

function levels(view) {
    if (!view.levelTargets.length) return null;
    var menu = choices(view, view.levelTargets.map(function (_, index) {
        return view.chapterMap[index + 1];
    }), Math.max(0, view.touchChapter - 1), "方向键选关    OK 进入    返回键返回");
    view.focusLevel(menu.index);
    menu.move = function (key) {
        this.index = wrap(this.index + step(key), this.nodes.length);
        view.focusLevel(this.index);
    };
    menu.accept = function () { view.goGameCall(); };
    return menu;
}

function soundSettings(view) {
    if (!view.audioRows) return null;
    var nodes = view.audioRows.map(function (row) { return row.slider.node; });
    nodes.push(findNode(view.node, "btn_reset"));
    var menu = choices(view, nodes, 0, "上下选项    左右音量    OK 开关或选择    返回键返回");
    menu.move = function (key) {
        if (key === "up" || key === "down") {
            this.index = wrap(this.index + step(key), this.nodes.length);
            return;
        }
        var row = view.audioRows[this.index];
        if (!row || !row.slider.enabled) return;
        var value = Math.round(row.slider.progress * 10) + step(key);
        row.slider.progress = Math.max(0, Math.min(10, value)) / 10;
        view.sliderBack(row.slider, this.index);
    };
    menu.accept = function () {
        var row = view.audioRows[this.index];
        if (row) row.toggle.toggle({ target: row.toggle.node });
        else view.resetBack();
    };
    return menu;
}

function collection(view, inventory) {
    // start() 才会生成槽位；过早缓存会让第一屏只能选择章节和翻页。
    if (!view.label_tag.string || inventory && !view.m_nowData) return null;
    var tabs = [view.node_chapter1, view.node_chapter2, view.node_chapter3];
    var pages = buttons(view, [inventory ? "New Node" : "button_left", "button_right"]);
    var slots = inventory ? view.itemcontent.children.slice() :
        [view.node_item1, view.node_item2, view.node_item3, view.node_item4, view.node_item5];
    slots = slots.filter(function (node) {
        return node && node.activeInHierarchy && (inventory || node.getComponent(cc.Button).interactable);
    });
    var menu = choices(view, tabs.concat(pages, slots), Number(view.m_maxId) - 1,
        "方向键选择章节、页码或藏品    OK 查看    返回键返回");
    var next = menu.move;
    menu.move = function (key) {
        next.call(this, key);
        var slot = this.index - tabs.length - pages.length;
        if (!inventory || slot < 0 || !view.scrollview_item) return;
        var scroll = view.scrollview_item;
        scroll.stopAutoScroll();
        var y = view.itemcontent.height - (view.itemcontent.height * (1 - view.itemcontent.anchorY) + slots[slot].y);
        scroll.scrollToOffset(cc.v2(0, Math.max(0, Math.min(scroll.getMaxScrollOffset().y,
            y - view.itemcontent.parent.height / 2))), 0);
    };
    menu.accept = function () {
        var index = this.index;
        if (index < tabs.length) view.selectedChapter(null, index + 1);
        else if (pages.indexOf(this.nodes[index]) >= 0) {
            if (this.nodes[index].name === "button_right") view.rightBack();
            else view.leftBack();
        } else {
            view.itemCallBack({ target: this.nodes[index] });
            return;
        }
        // 切页会重建收藏槽位，不能继续持有上一页节点。
        var updated = collection(view, inventory);
        updated.index = index;
        view.padMenu = updated;
    };
    return menu;
}

function single(hint, accept, cancel) {
    return { nodes: [], index: 0, hint: hint, accept: accept, cancel: cancel || accept };
}

function create(view, name, exit, pause) {
    var menu;
    switch (name) {
        case "menu": return mainMenu(view, exit);
        case "chapterDialog": return levels(view);
        case "passDialog":
            menu = choices(view, buttons(view, ["btn_gomain", "btn_story", "btn_prop", "btn_set", "btn_continue"]), 4);
            menu.cancel = function () { view.cancelBack(); };
            return menu;
        case "tipsDialog":
            if (view.m_onceSuer) {
                menu = choices(view, [view.suer1_node], 0, "OK 继续");
                menu.cancel = function () { view.sureBack(); };
            } else {
                // 载入关卡已有一次明确选择；清档、返回主页等有损操作默认选中取消。
                menu = choices(view, [view.suer_node, view.canel_node], view.m_data[1] ? 1 : 0);
                menu.cancel = function () { view.cancelBack(); };
            }
            return menu;
        case "setDialog": return soundSettings(view);
        case "showhistoryDialog": return collection(view, false);
        case "showpropDialog": return collection(view, true);
        case "answerDialog":
            if (!view.m_nowData) return null;
            menu = choices(view, buttons(view, ["btn_1", "btn_2", "btn_3"]), 0,
                "方向键选择答案    OK 作答    返回键暂停");
            menu.cancel = pause;
            return menu;
        case "unlockDialog":
            menu = choices(view, buttons(view, ["btn_add0", "btn_add1", "btn_add2", "btn_sure"]), 0,
                "方向键选位    OK 转动或确认    返回键关闭");
            menu.cancel = function () { if (!view.isRotate) view._onClose(); };
            return menu;
        case "gameendDialog":
            return single("OK 返回主菜单", function () { view.sureBack(); });
        case "plotDialog":
            return single("OK 继续    返回键跳过对白", function () { view.advance(); }, function () { view.jumpCall(); });
        case "cgDialog": return single("", function () { view.skipAnimation(); });
        case "pickupDialog": return single("OK 收下", function () { view.chickOver(true); });
        case "showstoryDialog":
        case "gametipsDialog":
        case "checkDialog": return single("OK 或返回键关闭", function () { view._onClose(); });
        // 黑场、自动演出和未知弹窗绝不能把确认转交给玩法。
        default: return null;
    }
}

module.exports = { create: create, step: step };
