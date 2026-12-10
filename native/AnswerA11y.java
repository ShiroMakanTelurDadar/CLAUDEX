package com.local.claudeaccountmanager;

import android.accessibilityservice.AccessibilityService;
import android.app.*;
import android.content.*;
import android.graphics.PixelFormat;
import android.os.*;
import android.view.*;
import android.view.accessibility.*;
import android.widget.*;
import java.io.*;
import java.text.SimpleDateFormat;
import java.util.*;

// Mode Catat: mencatat teks layar ke file. Hanya mencatat setelah tombol Mulai ditekan.
public class AnswerA11y extends AccessibilityService {
    static volatile AnswerA11y sInstance;
    static final long MAX_SEC = 12 * 3600, MIN_SEC = 20;
    private static final String[] BLOCK = {"com.whatsapp", "com.bca", "id.bmri.livin", "src.com.bni", "id.co.bri.brimo",
            "id.dana", "ovo.id", "com.gojek", "com.shopeepay", "com.telkom.mwallet", "com.jago", "com.btpn",
            "com.bsm", "id.co.cimbniaga", "bank", "wallet"};
    private final Handler h = new Handler(Looper.getMainLooper());
    private final LinkedHashMap<String, Long> pending = new LinkedHashMap<>();
    private final LinkedHashSet<String> seen = new LinkedHashSet<>();
    private LinearLayout box, panel;
    private TextView icon;
    private File file;
    private PowerManager.WakeLock lock;
    private long seconds, endAt, cancelAt;
    private int count;
    private boolean recording, scanQueued;
    private String exclude = "", lastApp = "";

    @Override protected void onServiceConnected() { sInstance = this; }
    @Override public void onInterrupt() { }
    @Override public void onDestroy() { disarm(); sInstance = null; super.onDestroy(); }

    @Override public void onAccessibilityEvent(AccessibilityEvent e) {
        if (!recording || scanQueued) return;
        scanQueued = true;
        h.postDelayed(this::scan, 800);
    }

    static File dir(Context c) {
        File d = new File(c.getFilesDir(), "catatan");
        d.mkdirs();
        return d;
    }

    // ---------- Overlay ----------
    void arm(long sec, String excl) {
        disarm();
        seconds = sec <= 0 ? 0 : Math.max(MIN_SEC, Math.min(MAX_SEC, sec));
        exclude = excl == null ? "" : excl.toLowerCase(Locale.ROOT);
        final WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        final WindowManager.LayoutParams lp = new WindowManager.LayoutParams(-2, -2,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.LEFT;
        lp.y = 120;
        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        icon = new TextView(this);
        icon.setTextSize(22);
        icon.setPadding(20, 12, 20, 12);
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setVisibility(View.GONE);
        button("Mulai", this::begin);
        button("Kirim", this::send);
        button("Batal", this::cancel);
        icon.setOnTouchListener(new View.OnTouchListener() {
            float x, y; int sx, sy; boolean moved;
            @Override public boolean onTouch(View v, MotionEvent e) {
                if (e.getAction() == MotionEvent.ACTION_DOWN) {
                    x = e.getRawX(); y = e.getRawY(); sx = lp.x; sy = lp.y; moved = false;
                } else if (e.getAction() == MotionEvent.ACTION_MOVE) {
                    float dx = e.getRawX() - x, dy = e.getRawY() - y;
                    if (Math.abs(dx) + Math.abs(dy) > 24) moved = true;
                    if (moved && box != null) { lp.x = sx + (int) dx; lp.y = sy + (int) dy; wm.updateViewLayout(box, lp); }
                } else if (e.getAction() == MotionEvent.ACTION_UP && !moved) {
                    panel.setVisibility(panel.getVisibility() == View.GONE ? View.VISIBLE : View.GONE);
                }
                return true;
            }
        });
        box.addView(icon);
        box.addView(panel);
        wm.addView(box, lp);
        mark("📝", 0xCC0E7490);
        note("Siap. Tekan Mulai untuk mencatat.");
    }

    private void button(String label, Runnable run) {
        Button b = new Button(this);
        b.setText(label);
        b.setOnClickListener(v -> run.run());
        panel.addView(b);
    }

    private void mark(String t, int color) {
        if (icon == null) return;
        icon.setText(t);
        icon.setBackgroundColor(color);
    }

    void disarm() {
        stopRecording();
        if (box != null) {
            try { ((WindowManager) getSystemService(WINDOW_SERVICE)).removeView(box); } catch (Throwable ignored) { }
        }
        box = null;
        icon = null;
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(7103);
    }

    void note(String text) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel("catat", "Mode Catat", NotificationManager.IMPORTANCE_LOW));
            b = new Notification.Builder(this, "catat");
        } else b = new Notification.Builder(this);
        nm.notify(7103, b.setSmallIcon(android.R.drawable.ic_menu_edit).setContentTitle("Claudex Mode Catat")
                .setContentText(text).setOnlyAlertOnce(true).setOngoing(recording).build());
    }

    private void say(String t) {
        Toast.makeText(this, t, Toast.LENGTH_LONG).show();
        note(t);
    }

    // ---------- Mulai, Kirim, Batal, timer ----------
    private void begin() {
        if (recording) return;
        pending.clear();
        seen.clear();
        count = 0;
        lastApp = "";
        file = new File(dir(this), "catatan_" + new SimpleDateFormat("yyyy-MM-dd_HHmmss", Locale.US).format(new Date()) + ".txt");
        recording = true;
        long dur = seconds > 0 ? seconds : MAX_SEC;
        endAt = SystemClock.elapsedRealtime() + dur * 1000;
        lock = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "claudex:catat");
        lock.acquire(dur * 1000 + 10000);
        panel.setVisibility(View.GONE);
        mark("●", 0xCCB91C1C);
        h.post(tick);
        scan();
    }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!recording) return;
            long left = (endAt - SystemClock.elapsedRealtime()) / 1000;
            if (left <= 0) {
                if (seconds > 0) send();
                else { stopRecording(); say("Batas 12 jam. File disimpan, tekan Kirim."); }
                return;
            }
            flush(false);
            note("Mencatat: " + count + " baris" + (seconds > 0
                    ? String.format(Locale.US, ", sisa %d:%02d:%02d", left / 3600, left / 60 % 60, left % 60) : ""));
            h.postDelayed(this, 1000);
        }
    };

    private void stopRecording() {
        if (!recording) return;
        flush(true);
        recording = false;
        h.removeCallbacks(tick);
        if (lock != null && lock.isHeld()) lock.release();
        mark("📝", 0xCC0E7490);
    }

    private void send() {
        stopRecording();
        File[] files = dir(this).listFiles(f -> f.isFile() && f.length() > 0);
        if (files == null || files.length == 0) { say("Catatan kosong, tidak ada yang dikirim."); return; }
        Arrays.sort(files);
        ArrayList<File> list = new ArrayList<>(Arrays.asList(files).subList(0, Math.min(5, files.length)));
        say(MainActivity.AnswerOverlay.send(getApplicationContext(), list));
    }

    private void cancel() {
        if (!recording) { say("Tidak sedang mencatat."); return; }
        if (SystemClock.elapsedRealtime() - cancelAt > 3000) {
            cancelAt = SystemClock.elapsedRealtime();
            say("Ketuk Batal sekali lagi untuk membuang catatan.");
            return;
        }
        stopRecording();
        file.delete();
        say("Catatan dibuang.");
    }

    // ---------- Membaca layar ----------
    private boolean blocked(String pkg, String label) {
        for (String b : BLOCK) if (pkg.contains(b)) return true;
        String l = label.toLowerCase(Locale.ROOT);
        if (l.contains("bank") || l.contains("whatsapp")) return true;
        for (String x : exclude.split("[,\n]")) {
            x = x.trim();
            if (!x.isEmpty() && (pkg.contains(x) || l.contains(x))) return true;
        }
        return false;
    }

    private void scan() {
        scanQueued = false;
        if (!recording) return;
        boolean paused = false;
        // Hanya jendela aplikasi: notifikasi, panel sistem, dan keyboard tidak dibaca
        for (AccessibilityWindowInfo w : getWindows()) {
            if (w.getType() != AccessibilityWindowInfo.TYPE_APPLICATION) continue;
            AccessibilityNodeInfo root = w.getRoot();
            if (root == null || root.getPackageName() == null) continue;
            String pkg = root.getPackageName().toString(), label = pkg;
            if (pkg.equals(getPackageName())) continue;
            try { label = getPackageManager().getApplicationLabel(getPackageManager().getApplicationInfo(pkg, 0)).toString(); } catch (Exception ignored) { }
            if (blocked(pkg.toLowerCase(Locale.ROOT), label)) paused = true;
            else walk(root, label, 0);
        }
        mark(paused ? "⏸" : "●", paused ? 0xCC475569 : 0xCCB91C1C);
    }

    private void walk(AccessibilityNodeInfo n, String app, int depth) {
        if (n == null || depth > 40 || n.isPassword() || n.isEditable()) return;
        if (n.isVisibleToUser() && n.getText() != null) add(n.getText().toString().trim(), app);
        for (int i = 0; i < n.getChildCount(); i++) walk(n.getChild(i), app, depth + 1);
    }

    // Caption yang bertambah per kata menggantikan versi pendeknya sebelum ditulis
    private void add(String text, String app) {
        if (text.length() < 3) return;
        String line = app + "\t" + text.replace('\n', ' ').replace('\t', ' ');
        if (seen.contains(line)) return;
        seen.add(line);
        if (seen.size() > 4000) seen.remove(seen.iterator().next());
        for (Iterator<String> it = pending.keySet().iterator(); it.hasNext(); ) {
            if (line.startsWith(it.next())) it.remove();
        }
        pending.put(line, SystemClock.elapsedRealtime());
    }

    private void flush(boolean all) {
        long old = SystemClock.elapsedRealtime() - 4000;
        try (Writer out = new OutputStreamWriter(new FileOutputStream(file, true), "UTF-8")) {
            for (Iterator<Map.Entry<String, Long>> it = pending.entrySet().iterator(); it.hasNext(); ) {
                Map.Entry<String, Long> e = it.next();
                if (!all && e.getValue() > old) continue;
                String[] p = e.getKey().split("\t", 2);
                if (!p[0].equals(lastApp)) {
                    lastApp = p[0];
                    out.write("\n[" + new SimpleDateFormat("HH:mm", Locale.US).format(new Date()) + " · " + lastApp + "]\n");
                }
                out.write(p[1] + "\n");
                count++;
                it.remove();
            }
        } catch (IOException ignored) { }
    }
}
