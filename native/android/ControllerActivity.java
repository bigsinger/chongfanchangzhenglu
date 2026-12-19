package org.cocos2dx.javascript;

import android.annotation.TargetApi;
import android.app.Activity;
import android.content.res.Configuration;
import android.hardware.input.InputManager;
import android.os.Build;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.window.OnBackInvokedDispatcher;

import org.cocos2dx.lib.Cocos2dxActivity;
import org.cocos2dx.lib.Cocos2dxHelper;
import org.cocos2dx.lib.Cocos2dxJavascriptJavaBridge;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Android TV 与手机共用的输入入口。只接管游戏实际使用的键，系统音量、主页、
 * 鼠标滚轮等仍走 Android。设备状态留在 UI 线程，游戏动作只在 GL 线程分发。
 */
public class ControllerActivity extends Cocos2dxActivity implements InputManager.InputDeviceListener {
    private final Map<Integer, String> keys = new LinkedHashMap<>();
    private int deviceId = Integer.MIN_VALUE;
    private String axis;
    private String direction;
    private volatile boolean ready;
    private volatile boolean usingKeys;
    private boolean registeredBack;

    /** JS 场景绑定完毕才允许调用脚本引擎；电视开机后直接显示操作提示。 */
    public static boolean connectController() {
        ControllerActivity activity = (ControllerActivity) Cocos2dxHelper.getActivity();
        activity.ready = true;
        int type = activity.getResources().getConfiguration().uiMode & Configuration.UI_MODE_TYPE_MASK;
        if (type == Configuration.UI_MODE_TYPE_TELEVISION ||
                activity.getPackageManager().hasSystemFeature("android.software.leanback")) {
            activity.usingKeys = true;
        }
        return activity.usingKeys;
    }

    public static void leaveGame() {
        Activity activity = Cocos2dxHelper.getActivity();
        activity.runOnUiThread(activity::finish);
    }

    private static String actionFor(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_LEFT:
            case KeyEvent.KEYCODE_A: return "left";
            case KeyEvent.KEYCODE_DPAD_RIGHT:
            case KeyEvent.KEYCODE_D: return "right";
            case KeyEvent.KEYCODE_DPAD_UP:
            case KeyEvent.KEYCODE_W: return "up";
            case KeyEvent.KEYCODE_DPAD_DOWN:
            case KeyEvent.KEYCODE_S: return "down";
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
            case KeyEvent.KEYCODE_SPACE:
            case KeyEvent.KEYCODE_T:
            case KeyEvent.KEYCODE_BUTTON_A: return "ok";
            case KeyEvent.KEYCODE_ESCAPE:
            case KeyEvent.KEYCODE_BACK:
            case KeyEvent.KEYCODE_BUTTON_B: return "back";
            case KeyEvent.KEYCODE_BUTTON_START:
            case KeyEvent.KEYCODE_MENU: return "pause";
            case KeyEvent.KEYCODE_BUTTON_Y: return "hint";
            case KeyEvent.KEYCODE_BUTTON_X:
            case KeyEvent.KEYCODE_R: return "item";
            default: return null;
        }
    }

    private static boolean isDirection(String action) {
        return "left".equals(action) || "right".equals(action) ||
                "up".equals(action) || "down".equals(action);
    }

    private void emit(String action, boolean pressed) {
        if (!ready || getGLSurfaceView() == null) return;
        // 参数仅来自上面的固定动作表，不接收设备名称或任意外部文本。
        final String script = "typeof window!=='undefined'&&window.longMarchPad&&" +
                "window.longMarchPad('" + action + "'," + pressed + ")";
        runOnGLThread(() -> {
            if (ready) Cocos2dxJavascriptJavaBridge.evalString(script);
        });
    }

    private void selectDevice(int id) {
        if (deviceId != id) {
            resetController();
            deviceId = id;
        }
        usingKeys = true;
    }

    // 有些手柄同时通过按键与 HAT 报告方向，合并后只分发一次逻辑边沿。
    private void updateDirection() {
        String next = axis;
        for (String key : keys.values()) if (isDirection(key)) next = key;
        if (next == null ? direction == null : next.equals(direction)) return;
        if (direction != null) emit(direction, false);
        direction = next;
        if (direction != null) emit(direction, true);
    }

    @Override public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        String action = actionFor(code);
        if (action == null || !ready || event.getAction() == KeyEvent.ACTION_MULTIPLE) {
            return super.dispatchKeyEvent(event);
        }
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            if (event.getRepeatCount() != 0) return true;
            selectDevice(event.getDeviceId());
            if (keys.containsKey(code)) return true;
            boolean first = !keys.containsValue(action);
            keys.put(code, action);
            if (isDirection(action)) updateDirection();
            else if (first) emit(action, true);
        } else if (deviceId == event.getDeviceId() && keys.remove(code) != null) {
            if (isDirection(action)) updateDirection();
        }
        return true;
    }

    @Override public boolean dispatchGenericMotionEvent(MotionEvent event) {
        if (!ready || !(event.isFromSource(InputDevice.SOURCE_JOYSTICK) ||
                event.isFromSource(InputDevice.SOURCE_GAMEPAD))) {
            return super.dispatchGenericMotionEvent(event);
        }
        if (event.getActionMasked() == MotionEvent.ACTION_CANCEL) {
            if (deviceId == event.getDeviceId()) resetController();
            return true;
        }
        if (event.getActionMasked() != MotionEvent.ACTION_MOVE) return super.dispatchGenericMotionEvent(event);
        String next = ControllerDirection.resolve(event.getAxisValue(MotionEvent.AXIS_X),
                event.getAxisValue(MotionEvent.AXIS_Y), event.getAxisValue(MotionEvent.AXIS_HAT_X),
                event.getAxisValue(MotionEvent.AXIS_HAT_Y), deviceId == event.getDeviceId() ? axis : null);
        if (next == null && (deviceId != event.getDeviceId() || axis == null)) return true;
        selectDevice(event.getDeviceId());
        axis = next;
        updateDirection();
        return true;
    }

    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        if (usingKeys && event.getActionMasked() == MotionEvent.ACTION_DOWN) {
            resetController();
            usingKeys = false;
            emit("touch", true);
        }
        return super.dispatchTouchEvent(event);
    }

    private void resetController() {
        if (deviceId != Integer.MIN_VALUE) emit("reset", true);
        keys.clear();
        direction = axis = null;
        deviceId = Integer.MIN_VALUE;
    }

    @Override public void onBackPressed() {
        if (!ready) {
            super.onBackPressed();
            return;
        }
        usingKeys = true;
        emit("back", true);
    }

    // 旧电视验证 Activity 字节码时不能解析 Android 13 才提供的回调类型。
    @TargetApi(33)
    public static final class SystemBack {
        static void enable(ControllerActivity activity) {
            activity.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, activity::onBackPressed);
        }
    }

    @Override protected void onResume() {
        super.onResume();
        if (Build.VERSION.SDK_INT >= 33 && !registeredBack) {
            SystemBack.enable(this);
            registeredBack = true;
        }
        ((InputManager) getSystemService(INPUT_SERVICE)).registerInputDeviceListener(this, null);
    }

    @Override protected void onPause() {
        ((InputManager) getSystemService(INPUT_SERVICE)).unregisterInputDeviceListener(this);
        resetController();
        super.onPause();
    }

    @Override protected void onDestroy() {
        ready = false;
        super.onDestroy();
    }

    @Override public void onWindowFocusChanged(boolean focus) {
        if (!focus) resetController();
        super.onWindowFocusChanged(focus);
    }

    @Override public void onInputDeviceRemoved(int id) {
        if (deviceId == id) resetController();
    }
    @Override public void onInputDeviceAdded(int id) {}
    @Override public void onInputDeviceChanged(int id) {}
}
