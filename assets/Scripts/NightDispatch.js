'use strict';

/**
 * 模块职责：白石渡原创续关「夜路递信」的布景、任务与暗号。
 * 关键约束：进度只挂在本关主角配置上，重进不换暗号；救护是支线，不能卡住主线。
 */
var posts = [
    ["leader", "王守仓", -1500, "sp_role_wang"],
    ["guide", "引路老乡", -940, "sp_role_npc_man_3"],
    ["wounded", "负伤战士", -420, "sp_role_hongjun2"],
    ["kit", "救护箱", 40, "box1"],
    ["scout", "二虎", 570, "sp_role_erhu1"],
    ["guard", "渡口哨兵", 1150, "sp_role_hongjun1"]
];
var routes = ["上游", "下游", "老码头"];
var signals = ["一长两短", "两短一长", "一短一长"];

exports.level = {chapter: 3, map: 4, scene: "night_dispatch", title: "夜路递信"};

exports.create = function (seed) {
    if (seed == null) seed = Math.floor(Math.random() * 9);
    var hero = {
        index: 1, key: "initPos", name: "初始位置", url: "role/role_1", heroAni: "role_erwa2",
        x: -1560, y: -302, z: 302, sx: .85, sy: .85, r: 0, width: 155, height: 215,
        heroGo: "run", initLeft: false, heroface: "", eventTrigger: [], lockCount: 0, ani: null,
        dispatchProgress: {route: seed % 3, signal: Math.floor(seed / 3)}
    };
    var items = posts.map(function (p, i) {
        var kit = p[0] === "kit";
        return {
            index: i + 2, dispatchRole: p[0], name: p[1], x: p[2], y: kit ? -272 : -245, guide: "",
            key: kit ? "goods" : "trigger", url: kit ? "public/goods/box1" : "", ani: p[3],
            width: kit ? 116 : 100, height: kit ? 55 : 100, z: kit ? 310 : 230,
            sx: kit ? 1 : .85, sy: kit ? 1 : .85, r: 0, lockCount: 0, isOb: false,
            box: {width: 145, height: 105, x: 0, y: 0}, button: {x: 0, y: kit ? 175 : 265},
            eventTrigger: [{index: 1, key: "1", trigger: kit ? "6" : "2", isLoop: true,
                param: "", next: "", last: 0, delay: 0, heroTigger: true}]
        };
    });
    return {confArr: [hero].concat(items), initCamera: null};
};

// 只染原有背景精灵，不碰骨骼、交互气泡和 HUD。
exports.tint = function tint(node) {
    if (node.name === "node_obj") return;
    if (node.getComponent(cc.Sprite)) node.color = cc.color(142, 163, 211);
    node.children.forEach(tint);
};

exports.objective = function (s, x) {
    var index = !s.started ? 0 : !s.guide ? 1 : s.bandage ? 2 : !s.scout ? 4 : 5;
    var message = ["向王守仓领信", "向老乡打听渡口", "给负伤战士送绷带", "", "找二虎核对灯号", "向哨兵递交急信"][index];
    var dx = posts[index][2] - x;
    if (Math.abs(dx) > 110) message += dx > 0 ? " →" : " ←";
    if (s.started && !s.helped && !s.bandage && x > -740 && x < 300) message += "  ·  可选：取绷带救人";
    return message;
};

// 两个干扰项分别只错一条线索，所以只知道渡口或只记灯号都不足以判定。
exports.question = function (s) {
    function pair(r, l) { return routes[r % 3] + " · " + signals[l % 3]; }
    var slot = (s.route + 2 * s.signal) % 3;
    var q = {question: "哨兵：伤员从哪儿过河？以什么灯号接应？",
        right: String(slot + 1), explanation: "老乡指渡口，二虎认灯号。再核对一遍。"};
    q["answer" + (slot + 1)] = pair(s.route, s.signal);
    q["answer" + ((slot + 1) % 3 + 1)] = pair(s.route + 1, s.signal);
    q["answer" + ((slot + 2) % 3 + 1)] = pair(s.route, s.signal + 1);
    return q;
};

exports.act = function (s, role) {
    if (role === "leader") {
        s.started = true;
        return "王守仓：担架队还在等船。这封信交给右边的哨兵。先问老乡在哪儿渡河，再找二虎对灯号。";
    }
    if (!s.started) return "还没领信。往左走，王守仓在等你。";
    switch (role) {
      case "guide":
        s.guide = true;
        return "老乡：浅滩涨水了。记准喽，今晚船靠【" + routes[s.route] + "】。灯号问二虎。";
      case "scout":
        s.scout = true;
        return "二虎：我看清了！河对岸的灯闪了【" + signals[s.signal] + "】。你去告诉哨兵，我在这里等担架。";
      case "kit":
        if (s.helped) return "剩下的绷带留给后面的担架队吧。";
        s.bandage = true;
        return "取到一卷绷带。左边那位战士一直按着胳膊，快去看看他！";
      case "wounded":
        if (!s.bandage && !s.helped) return "战士：小同志，右边救护箱里还有绷带吗？";
        s.bandage = false;
        s.helped = true;
        return "战士：谢谢你！你叫小二娃？胡启东教我打的这个结。他说弟弟一眼就认得。";
      case "guard":
        if (!s.guide) return "哨兵：先向左边的老乡问清船靠哪儿。";
        if (!s.scout) return "哨兵：还差灯号。往左找二虎，他刚从河边回来。";
        if (s.bandage) return "担架还没到。先把绷带送给左边的伤员，再来递信。";
        return null;
    }
};

exports.ending = function (s) {
    return "信送到了。河对岸亮起接应的灯。" + (s.helped ?
        "船头系着哥哥教过的绳结。雾里传来一声“小二娃”……" :
        "哨兵翻开渡河名册：胡启东。可他的名字，为什么被划掉了？");
};
