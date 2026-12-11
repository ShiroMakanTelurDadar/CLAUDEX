package com.local.claudeaccountmanager;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.BackgroundColorSpan;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

// Mode Jawab: tombol ▶ dan 💬 kecil di atas aplikasi lain. Jendela overlay biasa (izin "Tampil di atas aplikasi lain"),
// TANPA layanan Aksesibilitas. Teks layar dibaca dengan memotret layar (AnswerCapture) lalu OCR.
// ▶: ketuk = foto layar, OCR, kirim ke Claude sebagai file .md. Tahan 1 detik = keluar. 💬: buka / tutup layar chat.
// (Nama file dipertahankan dari versi lama supaya cukup menimpa file.)
public class AnswerA11y {
    interface Host {
        void onTap();    // ▶ diketuk
        void onHold();   // ▶ ditahan 1 detik
        void onChat();   // 💬 diketuk: buka / tutup layar chat
    }

    private static final Handler H = new Handler(Looper.getMainLooper());
    private static final String PREFS = "answer_mode";

    private static Host sHost;
    private static Context sCtx;
    private static float sAlpha = 0.7f;
    private static WindowManager sWm;
    private static TextView sBtn;
    private static WindowManager.LayoutParams sBtnLp;
    private static TextView sChatBtn;
    private static WindowManager.LayoutParams sChatLp;
    private static boolean sBusy = false;
    private static float sDensity = 3f;
    private static int sMinY = 0;   // batas atas: di bawah status bar (di area status bar sentuhan dicuri sistem)

    // Kartu jawaban: hanya highlight jawaban utama. Penjelasan muncul setelah tombol "Lihat penjelasan" ditekan.
    private static LinearLayout sCard;
    private static WindowManager.LayoutParams sCardLp;
    private static TextView sCardAnswers, sCardToggle, sCardInfo;
    private static ScrollView sCardScroll;
    private static boolean sCardOpen = false;        // penjelasan sedang terbuka
    private static boolean sCardInfoReady = false;   // penjelasan sudah diterima
    private static String sCardInfoText = "";

    // ---------- Tombol ----------
    // Tampilkan tombol di pojok kiri atas (posisi terakhir diingat). alpha 0.1..1 = keburaman tombol.
    static void showUi(final Context ctx, final Host host, final float alpha) {
        H.post(new Runnable() {
            @Override
            public void run() {
                try {
                    removeUiNow();
                    sCtx = ctx;
                    sHost = host;
                    sAlpha = clampAlpha(alpha);
                    sBusy = false;
                    buildButton(ctx);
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
                if (sCard != null) sCard.setAlpha(sAlpha);
            }
        });
    }

    // Sembunyikan tombol saat layar difoto supaya tidak ikut terbaca OCR (thread utama)
    static void hideForCapture(boolean hide) {
        int v = hide ? View.INVISIBLE : View.VISIBLE;
        if (sBtn != null) sBtn.setVisibility(v);
        if (sChatBtn != null) sChatBtn.setVisibility(v);
        if (sCard != null) sCard.setVisibility(v);
    }

    // ---------- Kartu jawaban ----------
    // lines = jawaban utama (satu baris per jawaban), info = penjelasan (boleh kosong), infoReady = penjelasan sudah lengkap.
    // Dipanggil dua kali per soal: pertama saat kode jawaban terbaca (infoReady=false, tombol penjelasan menunggu), lalu saat balasan lengkap.
    // Status buka/tutup penjelasan dipertahankan di antara dua panggilan itu.
    static void showResult(final String[] lines, final String info, final boolean infoReady) {
        H.post(new Runnable() {
            @Override
            public void run() {
                try {
                    if (sWm == null || sBtn == null || sBtnLp == null || sCtx == null) return;
                    if (sCard == null) buildCard();
                    sCardInfoText = info == null ? "" : info;
                    sCardInfoReady = infoReady && !sCardInfoText.isEmpty();
                    if (!sCardInfoReady) sCardOpen = false;
                    sCardAnswers.setText(highlighted(lines));
                    sCardInfo.setText(styled(sCardInfoText));
                    refreshCard();
                    if (!sCard.isAttachedToWindow()) sWm.addView(sCard, sCardLp);
                    sCard.setVisibility(View.VISIBLE);
                    placeCard();
                } catch (Throwable ex) {
                    toastNow("Kartu jawaban gagal tampil: " + ex);
                }
            }
        });
    }

    static void hideResult() {
        H.post(new Runnable() {
            @Override
            public void run() { removeCardNow(); }
        });
    }

    private static void buildCard() {
        final Context ctx = sCtx;
        DisplayMetrics dm = ctx.getResources().getDisplayMetrics();
        int cardW = Math.min(dm.widthPixels - dp(16), dp(380));

        LinearLayout card = new LinearLayout(ctx);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(12), dp(8), dp(12), dp(10));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xF2111827);
        bg.setCornerRadius(dp(14));
        bg.setStroke(Math.max(1, dp(1)), 0xFF7DD3FC);
        card.setBackground(bg);
        card.setAlpha(sAlpha);

        LinearLayout head = new LinearLayout(ctx);
        head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = new TextView(ctx);
        title.setText("🎯 JAWABAN UTAMA");
        title.setTextColor(0xFF94A3B8);
        title.setTextSize(11f);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        head.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        TextView close = new TextView(ctx);
        close.setText("✕");
        close.setTextColor(0xFFCBD5E1);
        close.setTextSize(15f);
        close.setGravity(Gravity.CENTER);
        close.setPadding(dp(10), dp(2), 0, dp(2));
        close.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) { removeCardNow(); }
        });
        head.addView(close, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        card.addView(head, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        sCardAnswers = new TextView(ctx);
        sCardAnswers.setTextSize(17f);
        sCardAnswers.setLineSpacing(dp(4), 1f);
        sCardAnswers.setPadding(0, dp(4), 0, dp(6));
        card.addView(sCardAnswers, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        sCardToggle = new TextView(ctx);
        sCardToggle.setTextColor(Color.WHITE);
        sCardToggle.setTextSize(13f);
        sCardToggle.setGravity(Gravity.CENTER);
        sCardToggle.setPadding(dp(12), dp(8), dp(12), dp(8));
        sCardToggle.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (!sCardInfoReady) return;
                sCardOpen = !sCardOpen;
                refreshCard();
                placeCard();
            }
        });
        card.addView(sCardToggle, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        sCardInfo = new TextView(ctx);
        sCardInfo.setTextColor(0xFFE2E8F0);
        sCardInfo.setTextSize(13.5f);
        sCardInfo.setLineSpacing(dp(2), 1f);
        sCardInfo.setPadding(dp(2), dp(8), dp(2), dp(2));
        sCardScroll = new ScrollView(ctx);
        sCardScroll.addView(sCardInfo, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        sCardScroll.setVisibility(View.GONE);
        card.addView(sCardScroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(120)));

        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                cardW, ViewGroup.LayoutParams.WRAP_CONTENT, overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.LEFT;
        sCardLp = lp;
        sCard = card;
    }

    // Tombol penjelasan dan area penjelasan mengikuti status (menunggu / siap / terbuka)
    private static void refreshCard() {
        if (sCard == null) return;
        GradientDrawable pill = new GradientDrawable();
        pill.setCornerRadius(dp(10));
        if (!sCardInfoReady) {
            sCardToggle.setText("Penjelasan menyusul…");
            sCardToggle.setTextColor(0xFF94A3B8);
            pill.setColor(0x33475569);
            sCardToggle.setClickable(false);
        } else {
            sCardToggle.setText(sCardOpen ? "Sembunyikan penjelasan ▴" : "Lihat penjelasan ▾");
            sCardToggle.setTextColor(Color.WHITE);
            pill.setColor(0xFF0E7490);
            sCardToggle.setClickable(true);
        }
        sCardToggle.setBackground(pill);
        sCardScroll.setVisibility(sCardInfoReady && sCardOpen ? View.VISIBLE : View.GONE);
        if (sCardInfoReady && sCardOpen) {
            // Tinggi area penjelasan = tinggi isinya, paling banyak 42% layar (lebih dari itu bisa digulir)
            DisplayMetrics dm = sCard.getResources().getDisplayMetrics();
            int w = sCardLp.width - dp(24) - dp(4);
            sCardInfo.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED));
            int h = Math.min(sCardInfo.getMeasuredHeight() + dp(4), (int) (dm.heightPixels * 0.42f));
            ViewGroup.LayoutParams sl = sCardScroll.getLayoutParams();
            sl.height = Math.max(dp(48), h);
            sCardScroll.setLayoutParams(sl);
            sCardScroll.scrollTo(0, 0);
        }
    }

    // Kartu di bawah tombol ▶; kalau tidak muat di bawah, pindah ke atasnya
    private static void placeCard() {
        if (sCard == null || sCardLp == null || sBtnLp == null || sWm == null || !sCard.isAttachedToWindow()) return;
        DisplayMetrics dm = sCard.getResources().getDisplayMetrics();
        sCard.measure(View.MeasureSpec.makeMeasureSpec(sCardLp.width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED));
        int h = sCard.getMeasuredHeight();
        int gap = dp(6);
        int x = clampI(sBtnLp.x, dp(8), Math.max(dp(8), dm.widthPixels - sCardLp.width - dp(8)));
        int y = sBtnLp.y + sBtnLp.height + gap;
        if (y + h > dm.heightPixels - dp(8)) {
            int above = sBtnLp.y - gap - h;
            y = above >= sMinY ? above : Math.max(sMinY, dm.heightPixels - dp(8) - h);
        }
        sCardLp.x = x;
        sCardLp.y = y;
        try { sWm.updateViewLayout(sCard, sCardLp); } catch (Throwable ignored) { }
    }

    // Tiap jawaban utama: huruf tebal gelap di atas latar kuning (highlight)
    private static CharSequence highlighted(String[] lines) {
        SpannableStringBuilder sb = new SpannableStringBuilder();
        for (int i = 0; i < lines.length; i++) {
            if (i > 0) sb.append('\n');
            int s = sb.length();
            sb.append(' ').append(lines[i] == null ? "" : lines[i]).append(' ');
            int e = sb.length();
            sb.setSpan(new BackgroundColorSpan(0xFFFACC15), s, e, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            sb.setSpan(new ForegroundColorSpan(0xFF111827), s, e, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            sb.setSpan(new StyleSpan(Typeface.BOLD), s, e, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        return sb;
    }

    // **tebal** jadi huruf tebal, penanda dibuang
    private static CharSequence styled(String s) {
        SpannableStringBuilder sb = new SpannableStringBuilder();
        boolean bold = false;
        int start = 0;
        int i = 0;
        while (i < s.length()) {
            if (s.startsWith("**", i)) {
                if (bold) sb.setSpan(new StyleSpan(Typeface.BOLD), start, sb.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                else start = sb.length();
                bold = !bold;
                i += 2;
                continue;
            }
            sb.append(s.charAt(i));
            i++;
        }
        return sb;
    }

    private static void removeCardNow() {
        try { if (sWm != null && sCard != null && sCard.isAttachedToWindow()) sWm.removeViewImmediate(sCard); } catch (Throwable ignored) { }
        sCard = null;
        sCardLp = null;
        sCardAnswers = null;
        sCardToggle = null;
        sCardInfo = null;
        sCardScroll = null;
        sCardOpen = false;
        sCardInfoReady = false;
        sCardInfoText = "";
    }

    private static float clampAlpha(float a) {
        return Math.max(0.1f, Math.min(1f, a));
    }

    private static int dp(float v) {
        return (int) (v * sDensity + 0.5f);
    }

    private static int clampI(int v, int lo, int hi) {
        return Math.max(lo, Math.min(hi, v));
    }

    private static int overlayType() {
        return Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
    }

    private static WindowManager.LayoutParams smallParams(int size) {
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                size, size, overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.LEFT;
        return lp;
    }

    private static void buildButton(final Context ctx) {
        DisplayMetrics dm = ctx.getResources().getDisplayMetrics();
        sDensity = dm.density;
        final SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        sWm = (WindowManager) ctx.getSystemService(Context.WINDOW_SERVICE);
        if (sWm == null) throw new IllegalStateException("WindowManager tidak ada");

        final int size = dp(44);
        TextView b = new TextView(ctx);
        b.setText("▶︎");
        b.setTextColor(Color.WHITE);
        b.setTextSize(18f);
        b.setGravity(Gravity.CENTER);
        b.setBackground(circle(0xFF0E7490, 0xFF7DD3FC));
        b.setAlpha(sAlpha);

        int sbId = ctx.getResources().getIdentifier("status_bar_height", "dimen", "android");
        int sb = sbId > 0 ? ctx.getResources().getDimensionPixelSize(sbId) : dp(24);
        WindowManager.LayoutParams lp = smallParams(size);
        sMinY = sb + dp(8);
        // Default: tepi kiri, sepertiga tinggi layar. Kunci baru bx2/by2 supaya posisi lama di status bar tidak dipakai lagi.
        lp.x = clampI(sp.getInt("bx2", 0), 0, Math.max(0, dm.widthPixels - size));
        lp.y = clampI(sp.getInt("by2", dm.heightPixels / 3), sMinY, Math.max(sMinY, dm.heightPixels - size));
        sBtnLp = lp;
        sBtn = b;

        final int slop = ViewConfiguration.get(ctx).getScaledTouchSlop();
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
                        sBtnLp.y = clampI(startY + (int) dy, sMinY, Math.max(sMinY, m.heightPixels - sBtnLp.height));
                        try { sWm.updateViewLayout(sBtn, sBtnLp); } catch (Throwable ignored) { }
                        placeChat();
                        return true;
                    }
                    case MotionEvent.ACTION_UP:
                        H.removeCallbacks(hold);
                        if (held) return true;
                        if (moved) {
                            sp.edit().putInt("bx2", sBtnLp.x).putInt("by2", sBtnLp.y).apply();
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
        buildChatButton(ctx, size);
        placeChat();
    }

    // Tombol 💬 kecil di kanan ▶ (atau di kiri kalau tidak muat). Ketuk = buka / tutup layar chat.
    private static void buildChatButton(Context ctx, int size) {
        TextView c = new TextView(ctx);
        c.setText("💬");
        c.setTextSize(18f);
        c.setGravity(Gravity.CENTER);
        c.setBackground(circle(0xFF475569, 0xFF7DD3FC));
        c.setAlpha(sAlpha);
        sChatLp = smallParams(size);
        sChatBtn = c;
        c.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                Host h = sHost;
                if (h != null) h.onChat();
            }
        });
        placeChat();
        sWm.addView(c, sChatLp);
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
        placeCard();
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
            if (sCtx != null) Toast.makeText(sCtx, t, Toast.LENGTH_SHORT).show();
        } catch (Throwable ignored) { }
    }

    private static void removeUiNow() {
        try { if (sWm != null && sBtn != null) sWm.removeViewImmediate(sBtn); } catch (Throwable ignored) { }
        try { if (sWm != null && sChatBtn != null) sWm.removeViewImmediate(sChatBtn); } catch (Throwable ignored) { }
        removeCardNow();
        sChatBtn = null;
        sChatLp = null;
        sBtn = null;
        sBtnLp = null;
        sBusy = false;
    }
}
