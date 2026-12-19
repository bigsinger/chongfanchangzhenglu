package org.cocos2dx.javascript;

/** 使用实际的摇杆解析器回放静止抖动、慢回中、斜推、转向和 HAT 十字轴。 */
public final class ControllerDirectionTest {
    private static String previous;

    private static void check(float x, float y, float hatX, float hatY, String expected) {
        previous = ControllerDirection.resolve(x, y, hatX, hatY, previous);
        if (!java.util.Objects.equals(previous, expected)) {
            throw new AssertionError("期望 " + expected + "，实际 " + previous);
        }
    }

    public static void main(String[] args) {
        check(.3f, -.25f, 0, 0, null);
        check(.95f, .12f, 0, 0, "right");
        check(.48f, 0, 0, 0, "right");
        check(.65f, -.7f, 0, 0, "right");
        check(.2f, -.8f, 0, 0, "up");
        check(.2f, -.18f, 0, 0, null);
        check(-1, 0, 0, 0, "left");
        check(-1, 0, 0, 1, "down");
        check(0, 0, 1, 0, "right");
        check(0, 0, 0, 0, null);
        System.out.println("ControllerDirection: OK");
    }
}
