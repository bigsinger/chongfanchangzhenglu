package org.cocos2dx.javascript;

/**
 * 把摇杆和 HAT 十字轴量化成一个方向。角色只能沿道路或梯子运动；
 * 对角线保持原轴，避免轻微抖动将左右走路误判为上键打开提示。
 * 独立于 Android，便于用同一段逻辑回放设备输入。
 */
final class ControllerDirection {
    static String resolve(float x, float y, float hatX, float hatY, String previous) {
        if (Math.max(Math.abs(hatX), Math.abs(hatY)) >= 0.5f) {
            x = hatX;
            y = hatY;
        }
        float ax = Math.abs(x);
        float ay = Math.abs(y);
        boolean wasHorizontal = "left".equals(previous) || "right".equals(previous);
        boolean horizontal = ax >= ay;
        if (previous != null && Math.abs(ax - ay) < 0.15f) horizontal = wasHorizontal;
        String next = horizontal ? (x < 0 ? "left" : "right") : (y < 0 ? "up" : "down");
        // 推开和回中采用不同阈值；回中一定发出抬起，不能靠下一次按键停止。
        return (horizontal ? ax : ay) >= (next.equals(previous) ? 0.28f : 0.52f) ? next : null;
    }

    private ControllerDirection() {}
}
