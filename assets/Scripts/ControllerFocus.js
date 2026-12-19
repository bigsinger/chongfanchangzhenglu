'use strict';

/**
 * 模块职责：在固定 UI 镜头中绘制电视焦点和当前可用操作。
 * 关键约束：只读按钮的实时几何，不改变原节点大小、布局和触摸命中范围。
 */

function child(parent, name) {
    var node = new cc.Node(name);
    node.group = "ui";
    parent.addChild(node);
    return node;
}

function ControllerFocus(canvas) {
    this.root = child(canvas, "controllerOverlay");
    this.root.zIndex = cc.macro.MAX_ZINDEX;
    this.ring = child(this.root, "controllerFocus").addComponent(cc.Graphics);
    this.strip = child(this.root, "controllerHelp");
    this.background = this.strip.addComponent(cc.Graphics);
    var caption = child(this.strip, "controllerCaption");
    var text = this.label = caption.addComponent(cc.Label);
    text.fontSize = 23;
    text.lineHeight = 30;
    text.overflow = cc.Label.Overflow.SHRINK;
    text.enableWrapText = false;
    text.horizontalAlign = cc.Label.HorizontalAlign.CENTER;
    text.verticalAlign = cc.Label.VerticalAlign.CENTER;
    caption.color = cc.color(255, 238, 189);
    caption.height = 34;
}

ControllerFocus.prototype.show = function (target, hint) {
    this.root.active = true;
    var frame = this.ring;
    frame.node.active = !!(target && cc.isValid(target, true) && target.activeInHierarchy);
    if (frame.node.active) {
        // getBoundingBoxToWorld 会包含装饰子节点，导致焦点过大；只使用控件本身的矩形。
        var rect = target.getBoundingBox();
        var corner = this.root.convertToNodeSpaceAR(target.parent.convertToWorldSpaceAR(cc.v2(rect.x, rect.y)));
        var end = this.root.convertToNodeSpaceAR(target.parent.convertToWorldSpaceAR(cc.v2(rect.xMax, rect.yMax)));
        var w = Math.round(Math.abs(end.x - corner.x)) + 16;
        var h = Math.round(Math.abs(end.y - corner.y)) + 16;
        frame.node.setPosition((corner.x + end.x) / 2, (corner.y + end.y) / 2);
        if (this.width !== w || this.height !== h) {
            this.width = w;
            this.height = h;
            frame.clear();
            // 深色衬边与金色内线，浅色纸张和暗色背景都能看清。
            for (var i = 0; i < 2; i++) {
                frame.lineWidth = i ? 4 : 9;
                frame.strokeColor = i ? cc.color(255, 217, 91) : cc.color(70, 22, 15);
                frame.roundRect(-w / 2, -h / 2, w, h, 13);
                frame.stroke();
            }
            frame.fillColor = cc.color(255, 217, 91);
            frame.moveTo(-w / 2 - 23, -11);
            frame.lineTo(-w / 2 - 9, 0);
            frame.lineTo(-w / 2 - 23, 11);
            frame.close();
            frame.fill();
        }
    }
    this.strip.active = !!hint;
    if (!hint) return;
    var size = cc.view.getVisibleSize();
    this.strip.y = -size.height / 2 + 58;
    if (hint === this.lastHint && this.viewport === size.width) return;
    this.lastHint = hint;
    this.viewport = size.width;
    var width = Math.min(size.width - 180, Math.max(280, 56 + 23 * hint.replace(/[ -~]{2}/g, "x").length));
    this.label.node.width = width - 28;
    this.label.string = hint;
    var bg = this.background;
    bg.clear();
    bg.fillColor = cc.color(44, 19, 17, 222);
    bg.roundRect(-width / 2, -21, width, 42, 15);
    bg.fill();
};

module.exports = ControllerFocus;
