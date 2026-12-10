package com.local.claudeaccountmanager;

import android.accessibilityservice.AccessibilityService;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

// Mode Jawab: layanan Aksesibilitas yang (1) membaca teks di layar aplikasi lain, (2) menampilkan tombol ▶ kecil di pojok kiri atas,
// dan (3) menggambar gelembung di atas pilihan jawaban yang dipilih AI. Claude bekerja di sesi tak terlihat
// (MainActivity.AnswerOverlay); tombol 💬 membuka layar chat melayang yang bisa digeser dan diubah ukurannya. Tombol ▶: ketuk = jawab soal di layar, tahan 1 detik = keluar dari Mode Jawab.
// Layanan ini harus dinyalakan sendiri oleh pengguna di Pengaturan > Aksesibilitas.
public class AnswerA11y extends AccessibilityService {
    static volatile AnswerA11y sInstance;

    interface Host {
        void onTap();    // ▶ diketuk
        void onHold();   // ▶ ditahan 1 detik
        void onChat();   // 💬 diketuk: buka / tutup layar chat
        void onLost();   // layanan dimatikan pengguna
    }

    interface Cb<T> {
        void done(T v);   // selalu dipanggil di thread utama
    }

    // Satu potong teks di layar beserta kotaknya (koordinat layar)
    static final class Item {
        final String text;
        final Rect r;

        Item(String text, Rect r) {
            this.text = text;
            this.r = r;
        }
    }

    // Satu gelembung: pusat, jari-jari, huruf pilihan, dan teks pilihan yang ditandai (untuk dilacak saat layar bergeser)
    static final class Mark {
        String optText = "";
        Rect optRect = new Rect();
        int cx, cy, rad;
        String letter = "✓";
    }

    private static final Handler H = new Handler(Looper.getMainLooper());
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private static final String PREFS = "answer_mode";
    // Huruf pilihan berdiri sendiri ("B", "B.", "(B)") dan huruf di awal teks pilihan ("B. Balantidium coli")
    private static final Pattern SOLO = Pattern.compile("^\\(?([A-Ea-e])[.):]?$");
    private static final Pattern PRE = Pattern.compile("^\\(?([A-Ea-e])[.):]\\s+\\S");

    private static Host sHost;
    private static float sAlpha = 0.7f;
    private static WindowManager sWm;
    private static TextView sBtn;
    private static WindowManager.LayoutParams sBtnLp;
    private static TextView sChatBtn;                    // 💬 di samping ▶: buka / tutup layar chat Claude
    private static WindowManager.LayoutParams sChatLp;
    private static BubbleView sBubbles;
    private static ArrayList<Mark> sMarks = new ArrayList<>();
    private static String sStem = "";
    private static long sGen = 0;            // naik tiap gelembung diganti / dihapus: putaran pelacak lama dibuang
    private static Runnable sTrack;
    private static boolean sBusy = false;
    private static float sDensity = 3f;

    // ---------- Daur hidup layanan ----------
    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        sInstance = this;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // Tidak dipakai: layar hanya dibaca saat ▶ diketuk
    }

    @Override
    public void onInterrupt() {
    }

    @Override
    public boolean onUnbind(Intent intent) {
        lost();
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        lost();
        super.onDestroy();
    }

    private static void lost() {
        Host h = sHost;
        sInstance = null;
        try { removeUiNow(); } catch (Throwable ignored) { }
        sHost = null;
        if (h != null) {
            try { h.onLost(); } catch (Throwable ignored) { }
        }
    }

    // ---------- Tombol ▶ ----------
    // Tampilkan tombol di pojok kiri atas (posisi terakhir diingat). alpha 0.1..1 = keburaman tombol dan gelembung.
    static void showUi(final Host host, final float alpha) {
        H.post(new Runnable() {
            @Override
            public void run() {
                AnswerA11y s = sInstance;
                if (s == null) return;
                try {
                    removeUiNow();
                    sHost = host;
                    sAlpha = clampAlpha(alpha);
                    sBusy = false;
                    buildButton(s);
                } catch (Throwable ex) {
                    removeUiNow();
                    toastNow("Tombol Mode Jawab gagal dipasang: " + ex);
                }
            }
        });
    }

    static void hideUi() {
        H.post(new Runnable() {
            @Override
            public void run() {
                sHost = null;
                removeUiNow();
            }
        });
    }

    static void setAlpha(final float a) {
        H.post(new Runnable() {
            @Override
            public void run() {
                sAlpha = clampAlpha(a);
                if (sBtn != null) sBtn.setAlpha(sAlpha);
                if (sChatBtn != null) sChatBtn.setAlpha(sAlpha);
                if (sBubbles != null) sBubbles.setAlpha(sAlpha);
            }
        });
    }

    private static float clampAlpha(float a) {
        return Math.max(0.1f, Math.min(1f, a));
    }

    private static int dp(float v) {
        return (int) (v * sDensity + 0.5f);
    }

    private static void buildButton(final AnswerA11y s) {
        DisplayMetrics dm = s.getResources().getDisplayMetrics();
        sDensity = dm.density;
        final SharedPreferences sp = s.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        sWm = (WindowManager) s.getSystemService(Context.WINDOW_SERVICE);
        if (sWm == null) throw new IllegalStateException("WindowManager tidak ada");

        final int size = dp(32);
        TextView b = new TextView(s);
        b.setText("▶︎");
        b.setTextColor(Color.WHITE);
        b.setTextSize(13f);
        b.setGravity(Gravity.CENTER);
        b.setBackground(circle(0xFF0E7490, 0xFF7DD3FC));
        b.setAlpha(sAlpha);

        int sbId = s.getResources().getIdentifier("status_bar_height", "dimen", "android");
        int sb = sbId > 0 ? s.getResources().getDimensionPixelSize(sbId) : dp(24);
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                size, size,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.LEFT;
        lp.x = clampI(sp.getInt("bx", dp(4)), 0, Math.max(0, dm.widthPixels - size));
        lp.y = clampI(sp.getInt("by", Math.max(0, (sb - size) / 2)), 0, Math.max(0, dm.heightPixels - size));
        sBtnLp = lp;
        sBtn = b;

        final int slop = ViewConfiguration.get(s).getScaledTouchSlop();
        b.setOnTouchListener(new View.OnTouchListener() {
            private float downX, downY;
            private int startX, startY;
            private boolean moved, held;
            private final Runnable hold = new Runnable() {
                @Override
                public void run() {
                    held = true;
                    try { sBtn.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS); } catch (Throwable ignored) { }
                    Host h = sHost;
                    if (h != null) h.onHold();
                }
            };

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                if (sBtnLp == null || sWm == null) return false;
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = e.getRawX();
                        downY = e.getRawY();
                        startX = sBtnLp.x;
                        startY = sBtnLp.y;
                        moved = false;
                        held = false;
                        H.postDelayed(hold, 1000L);   // tahan 1 detik = keluar
                        return true;
                    case MotionEvent.ACTION_MOVE: {
                        float dx = e.getRawX() - downX, dy = e.getRawY() - downY;
                        if (!moved && Math.abs(dx) < slop * 2 && Math.abs(dy) < slop * 2) return true;
                        moved = true;
                        H.removeCallbacks(hold);
                        DisplayMetrics m = v.getResources().getDisplayMetrics();
                        sBtnLp.x = clampI(startX + (int) dx, 0, Math.max(0, m.widthPixels - sBtnLp.width));
                        sBtnLp.y = clampI(startY + (int) dy, 0, Math.max(0, m.heightPixels - sBtnLp.height));
                        try { sWm.updateViewLayout(sBtn, sBtnLp); } catch (Throwable ignored) { }
                        placeChat();
                        return true;
                    }
                    case MotionEvent.ACTION_UP:
                        H.removeCallbacks(hold);
                        if (held) return true;
                        if (moved) {
                            sp.edit().putInt("bx", sBtnLp.x).putInt("by", sBtnLp.y).apply();
                        } else {
                            Host h = sHost;
                            if (h != null) h.onTap();
                        }
                        return true;
                    case MotionEvent.ACTION_CANCEL:
                        H.removeCallbacks(hold);
                        return true;
                    default:
                        return true;
                }
            }
        });
        sWm.addView(b, lp);
        buildChatButton(s, size);
        placeChat();
    }

    // Tombol 💬 kecil di kanan ▶ (atau di kiri kalau tidak muat). Ketuk = buka / tutup layar chat.
    private static void buildChatButton(AnswerA11y s, int size) {
        TextView c = new TextView(s);
        c.setText("💬");
        c.setTextSize(13f);
        c.setGravity(Gravity.CENTER);
        c.setBackground(circle(0xFF475569, 0xFF7DD3FC));
        c.setAlpha(sAlpha);
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                size, size,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.LEFT;
        sChatLp = lp;
        sChatBtn = c;
        c.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                Host h = sHost;
                if (h != null) h.onChat();
            }
        });
        placeChat();
        sWm.addView(c, lp);
    }

    // 💬 di kanan ▶ (atau di kiri kalau tidak muat), mengikuti ▶ saat digeser
    private static void placeChat() {
        if (sBtnLp == null || sBtn == null || sChatLp == null || sChatBtn == null) return;
        int sw = sBtn.getResources().getDisplayMetrics().widthPixels;
        int gap = dp(4);
        int w = sBtnLp.width;
        int x = sBtnLp.x + w + gap;
        if (x + w > sw) x = sBtnLp.x - gap - w;
        sChatLp.x = clampI(x, 0, Math.max(0, sw - w));
        sChatLp.y = sBtnLp.y;
        try { if (sChatBtn.isAttachedToWindow()) sWm.updateViewLayout(sChatBtn, sChatLp); } catch (Throwable ignored) { }
    }

    // 💬 menyala (biru) saat layar chat terbuka
    static void setChatOn(final boolean on) {
        H.post(new Runnable() {
            @Override
            public void run() {
                if (sChatBtn != null) sChatBtn.setBackground(circle(on ? 0xFF0E7490 : 0xFF475569, 0xFF7DD3FC));
            }
        });
    }

    private static GradientDrawable circle(int fill, int stroke) {
        GradientDrawable g = new GradientDrawable();
        g.setShape(GradientDrawable.OVAL);
        g.setColor(fill);
        g.setStroke(Math.max(1, dp(1)), stroke);
        return g;
    }

    private static int clampI(int v, int lo, int hi) {
        return Math.max(lo, Math.min(hi, v));
    }

    // ▶ (siap) atau … (AI sedang bekerja)
    static void setBusy(final boolean busy) {
        H.post(new Runnable() {
            @Override
            public void run() {
                sBusy = busy;
                if (sBtn != null) {
                    sBtn.setText(busy ? "…" : "▶︎");
                    sBtn.setBackground(circle(busy ? 0xFF475569 : 0xFF0E7490, 0xFF7DD3FC));
                }
            }
        });
    }

    // Tombol berubah merah "!" sebentar: ada yang gagal
    static void flashError() {
        H.post(new Runnable() {
            @Override
            public void run() {
                if (sBtn == null) return;
                sBtn.setText("!");
                sBtn.setBackground(circle(0xFFB91C1C, 0xFFFCA5A5));
                H.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        if (sBtn != null && !sBusy) {
                            sBtn.setText("▶︎");
                            sBtn.setBackground(circle(0xFF0E7490, 0xFF7DD3FC));
                        }
                    }
                }, 1500L);
            }
        });
    }

    static void toast(final String t) {
        H.post(new Runnable() {
            @Override
            public void run() {
                toastNow(t);
            }
        });
    }

    private static void toastNow(String t) {
        try {
            AnswerA11y s = sInstance;
            if (s != null) Toast.makeText(s, t, Toast.LENGTH_SHORT).show();
        } catch (Throwable ignored) { }
    }

    private static void removeUiNow() {
        clearMarksNow();
        try { if (sWm != null && sBtn != null) sWm.removeViewImmediate(sBtn); } catch (Throwable ignored) { }
        try { if (sWm != null && sChatBtn != null) sWm.removeViewImmediate(sChatBtn); } catch (Throwable ignored) { }
        sChatBtn = null;
        sChatLp = null;
        sBtn = null;
        sBtnLp = null;
        sBusy = false;
    }

    // ---------- Membaca layar ----------
    // Teks semua elemen yang terlihat di jendela aplikasi di depan (urutan baca), tiap elemen dengan kotaknya. Jalan di thread latar.
    static void snapshotAsync(final Cb<ArrayList<Item>> cb) {
        final AnswerA11y s = sInstance;
        if (s == null) {
            cb.done(new ArrayList<Item>());
            return;
        }
        IO.execute(new Runnable() {
            @Override
            public void run() {
                final ArrayList<Item> r = s.readScreen();
                H.post(new Runnable() {
                    @Override
                    public void run() {
                        cb.done(r);
                    }
                });
            }
        });
    }

    private ArrayList<Item> readScreen() {
        ArrayList<Item> out = new ArrayList<>();
        AccessibilityNodeInfo root = null;
        try {
            root = pickRoot();
            if (root == null) return out;
            DisplayMetrics dm = getResources().getDisplayMetrics();
            walk(root, out, new int[]{2500}, 0, true, dm);
            if (out.size() < 3) {   // sebagian aplikasi salah melapor "tidak terlihat": ulangi tanpa memangkas, hanya yang kotaknya di dalam layar
                out.clear();
                walk(root, out, new int[]{2500}, 0, false, dm);
            }
        } catch (Throwable ignored) {
        } finally {
            try { if (root != null) root.recycle(); } catch (Throwable ignored) { }
        }
        return dedup(out);
    }

    // Jendela aplikasi di depan. Kalau yang aktif justru aplikasi ini sendiri, cari jendela aplikasi lain yang paling luas.
    private AccessibilityNodeInfo pickRoot() {
        String self = getPackageName();
        AccessibilityNodeInfo r = getRootInActiveWindow();
        if (r != null) {
            CharSequence pk = r.getPackageName();
            if (pk == null || !self.equals(pk.toString())) return r;
            try { r.recycle(); } catch (Throwable ignored) { }
        }
        List<AccessibilityWindowInfo> ws = getWindows();
        if (ws == null) return null;
        AccessibilityNodeInfo best = null;
        int bestArea = 0;
        for (AccessibilityWindowInfo w : ws) {
            if (w.getType() != AccessibilityWindowInfo.TYPE_APPLICATION) continue;
            AccessibilityNodeInfo n = w.getRoot();
            if (n == null) continue;
            CharSequence p = n.getPackageName();
            if (p != null && self.equals(p.toString())) {
                try { n.recycle(); } catch (Throwable ignored) { }
                continue;
            }
            Rect b = new Rect();
            w.getBoundsInScreen(b);
            int area = b.width() * b.height();
            if (area > bestArea) {
                if (best != null) {
                    try { best.recycle(); } catch (Throwable ignored) { }
                }
                best = n;
                bestArea = area;
            } else {
                try { n.recycle(); } catch (Throwable ignored) { }
            }
        }
        return best;
    }

    private void walk(AccessibilityNodeInfo n, ArrayList<Item> out, int[] budget, int depth, boolean prune, DisplayMetrics dm) {
        if (n == null || budget[0] <= 0 || depth > 60) return;
        budget[0]--;
        boolean seen = n.isVisibleToUser();
        if (prune && !seen) return;
        if (!n.isPassword()) {
            CharSequence t = n.getText();
            if (t == null || t.toString().trim().isEmpty()) t = n.getContentDescription();
            if (t != null) {
                String s = t.toString().replaceAll("\\s+", " ").trim();
                if (!s.isEmpty()) {
                    Rect r = new Rect();
                    n.getBoundsInScreen(r);
                    boolean inside = r.right > 0 && r.bottom > 0 && r.left < dm.widthPixels && r.top < dm.heightPixels;
                    if (r.width() > 0 && r.height() > 0 && (prune || inside)) out.add(new Item(s.length() > 500 ? s.substring(0, 500) : s, r));
                }
            }
        }
        int c = n.getChildCount();
        for (int i = 0; i < c; i++) {
            AccessibilityNodeInfo ch = n.getChild(i);
            if (ch == null) continue;
            walk(ch, out, budget, depth + 1, prune, dm);
            try { ch.recycle(); } catch (Throwable ignored) { }
        }
    }

    private static ArrayList<Item> dedup(ArrayList<Item> in) {
        ArrayList<Item> out = new ArrayList<>();
        HashSet<String> seen = new HashSet<>();
        int chars = 0;
        for (Item it : in) {
            String key = it.text + "|" + it.r.flattenToString();
            if (!seen.add(key)) continue;
            chars += it.text.length();
            if (chars > 9000) break;
            out.add(it);
        }
        return out;
    }

    // ---------- Gelembung ----------
    // Elemen terpanjang di layar = isi soal. Dipakai sebagai tanda "soal masih sama" selama gelembung tampil.
    static String stemOf(List<Item> all) {
        String best = "";
        for (Item it : all) if (it.text.length() > best.length()) best = it.text;
        return best;
    }

    // Gelembung untuk satu pilihan: di atas penanda huruf (A/B/C...) di baris yang sama kalau ada, kalau tidak di kiri teks pilihan
    static Mark markFor(List<Item> all, Item o, float d) {
        Mark m = new Mark();
        m.optText = o.text;
        m.optRect = new Rect(o.r);
        Matcher solo = SOLO.matcher(o.text);
        if (solo.matches()) {
            m.cx = o.r.centerX();
            m.cy = o.r.centerY();
            m.rad = radiusFor(o.r, d);
            m.letter = solo.group(1).toUpperCase(Locale.ROOT);
            return m;
        }
        Item mk = null;
        int bestDx = Integer.MAX_VALUE;
        int h = o.r.height();
        for (Item x : all) {
            if (x == o || !SOLO.matcher(x.text).matches()) continue;
            int cy = x.r.centerY();
            if (cy < o.r.top - h / 2 || cy > o.r.bottom + h / 2) continue;   // harus sebaris
            if (x.r.centerX() > o.r.left + (int) (2 * d)) continue;           // harus di kiri teks pilihan
            int dx = Math.max(0, o.r.left - x.r.right);
            if (dx < bestDx) {
                bestDx = dx;
                mk = x;
            }
        }
        if (mk != null && bestDx < (int) (120 * d)) {
            Matcher lm = SOLO.matcher(mk.text);
            lm.matches();
            m.cx = mk.r.centerX();
            m.cy = mk.r.centerY();
            m.rad = radiusFor(mk.r, d);
            m.letter = lm.group(1).toUpperCase(Locale.ROOT);
            return m;
        }
        Matcher pre = PRE.matcher(o.text);
        m.letter = pre.find() ? pre.group(1).toUpperCase(Locale.ROOT) : "✓";
        m.rad = (int) (14 * d);
        m.cy = o.r.centerY();
        m.cx = o.r.left - m.rad - (int) (4 * d);
        if (m.cx - m.rad < 0) m.cx = o.r.left + m.rad;
        return m;
    }

    private static int radiusFor(Rect r, float d) {
        int v = (int) (Math.max(r.width(), r.height()) * 0.5f);
        return Math.max((int) (13 * d), Math.min((int) (20 * d), v));
    }

    // Cadangan kalau AI hanya menyebut huruf: indeks elemen pilihan untuk huruf itu, atau -1
    static int indexForLetter(List<Item> all, String k, float d) {
        if (k == null || k.length() != 1) return -1;
        String K = k.toUpperCase(Locale.ROOT);
        for (int i = 0; i < all.size(); i++) {
            Matcher pm = PRE.matcher(all.get(i).text);
            if (pm.find() && pm.group(1).toUpperCase(Locale.ROOT).equals(K)) return i;
        }
        for (Item x : all) {
            Matcher sm = SOLO.matcher(x.text);
            if (!sm.matches() || !sm.group(1).toUpperCase(Locale.ROOT).equals(K)) continue;
            int best = -1, bestDx = Integer.MAX_VALUE;
            for (int i = 0; i < all.size(); i++) {
                Item o = all.get(i);
                if (o == x || SOLO.matcher(o.text).matches()) continue;
                int cy = x.r.centerY();
                if (cy < o.r.top - o.r.height() / 2 || cy > o.r.bottom + o.r.height() / 2) continue;
                int dx = o.r.left - x.r.right;
                if (dx < -(int) (4 * d) || dx > (int) (200 * d)) continue;
                if (dx < bestDx) {
                    bestDx = dx;
                    best = i;
                }
            }
            if (best >= 0) return best;
        }
        return -1;
    }

    static void showMarks(final ArrayList<Mark> marks, final String stem) {
        H.post(new Runnable() {
            @Override
            public void run() {
                AnswerA11y s = sInstance;
                if (s == null || sWm == null || marks.isEmpty()) return;
                try {
                    sGen++;
                    sMarks = marks;
                    sStem = stem == null ? "" : stem;
                    if (sBubbles == null) {
                        BubbleView v = new BubbleView(s);
                        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                                WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
                                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                                        | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                                PixelFormat.TRANSLUCENT);
                        lp.gravity = Gravity.TOP | Gravity.LEFT;
                        if (Build.VERSION.SDK_INT >= 28) lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                        sWm.addView(v, lp);
                        sBubbles = v;
                    }
                    sBubbles.setAlpha(sAlpha);
                    sBubbles.setMarks(marks);
                    startTrack();
                } catch (Throwable ex) {
                    clearMarksNow();
                    toastNow("Gelembung gagal ditampilkan: " + ex);
                }
            }
        });
    }

    static void clearMarks() {
        H.post(new Runnable() {
            @Override
            public void run() {
                clearMarksNow();
            }
        });
    }

    private static void clearMarksNow() {
        sGen++;
        sMarks = new ArrayList<>();
        if (sTrack != null) H.removeCallbacks(sTrack);
        sTrack = null;
        try { if (sWm != null && sBubbles != null) sWm.removeViewImmediate(sBubbles); } catch (Throwable ignored) { }
        sBubbles = null;
    }

    // Selama gelembung tampil, layar dibaca ulang tiap detik: gelembung ikut bergeser kalau halaman digulir,
    // dan hilang kalau soal berganti atau aplikasi soal ditinggalkan.
    private static void startTrack() {
        if (sTrack != null) H.removeCallbacks(sTrack);
        final long gen = sGen;
        sTrack = new Runnable() {
            @Override
            public void run() {
                final AnswerA11y s = sInstance;
                if (s == null || gen != sGen || sMarks.isEmpty()) return;
                final ArrayList<Mark> cur = new ArrayList<>(sMarks);
                final String stem = sStem;
                IO.execute(new Runnable() {
                    @Override
                    public void run() {
                        final ArrayList<Item> now = s.readScreen();
                        H.post(new Runnable() {
                            @Override
                            public void run() {
                                if (gen != sGen) return;
                                applyTrack(now, cur, stem);
                                if (gen == sGen && !sMarks.isEmpty() && sTrack != null) H.postDelayed(sTrack, 1000L);
                            }
                        });
                    }
                });
            }
        };
        H.postDelayed(sTrack, 600L);
    }

    private static void applyTrack(ArrayList<Item> now, ArrayList<Mark> cur, String stem) {
        boolean stemOk = false;
        for (Item it : now) {
            if (it.text.equals(stem)) {
                stemOk = true;
                break;
            }
        }
        if (!stemOk) {
            clearMarksNow();
            return;
        }
        ArrayList<Mark> nm = new ArrayList<>();
        for (Mark m : cur) {
            Item best = null;
            long bd = Long.MAX_VALUE;
            for (Item it : now) {
                if (!it.text.equals(m.optText)) continue;
                long dx = it.r.centerX() - m.optRect.centerX(), dy = it.r.centerY() - m.optRect.centerY();
                long dd = dx * dx + dy * dy;
                if (dd < bd) {
                    bd = dd;
                    best = it;
                }
            }
            if (best != null) nm.add(markFor(now, best, sDensity));
        }
        if (nm.isEmpty()) {
            clearMarksNow();
            return;
        }
        sMarks = nm;
        if (sBubbles != null) sBubbles.setMarks(nm);
    }

    // Jendela layar penuh yang tidak menangkap sentuhan: hanya menggambar gelembung
    private static final class BubbleView extends View {
        private ArrayList<Mark> marks = new ArrayList<>();
        private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint txt = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final int[] loc = new int[2];

        BubbleView(Context c) {
            super(c);
            fill.setStyle(Paint.Style.FILL);
            fill.setColor(0xFF2F6FD0);
            ring.setStyle(Paint.Style.STROKE);
            ring.setColor(0xFF2F6FD0);
            ring.setStrokeWidth(Math.max(1f, 1.6f * sDensity));
            txt.setColor(Color.WHITE);
            txt.setTextAlign(Paint.Align.CENTER);
            txt.setTypeface(Typeface.DEFAULT_BOLD);
        }

        void setMarks(ArrayList<Mark> m) {
            marks = m;
            invalidate();
        }

        @Override
        protected void onDraw(Canvas c) {
            getLocationOnScreen(loc);
            for (Mark m : marks) {
                float x = m.cx - loc[0], y = m.cy - loc[1], r = m.rad;
                c.drawCircle(x, y, r + 4f * sDensity, ring);
                c.drawCircle(x, y, r, fill);
                txt.setTextSize(r * 1.1f);
                c.drawText(m.letter, x, y - (txt.ascent() + txt.descent()) / 2f, txt);
            }
        }
    }
}
