package com.claudex.app;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

// Padanan Android untuk windows/src/unzip.js + asetpasang.js: menulis ulang zip proyek Claudex vid menjadi zip
// "siap render", dengan file aset ASLI dipasang ke public/ (menimpa versi ringan). Hanya java.util, bisa diuji di PC.
final class VidZip {
    static final class Result {
        final List<String> done = new ArrayList<>();
        final List<String> missed = new ArrayList<>();
        int files = 0;
        int skipped = 0;
        boolean render = false;
    }

    // Jalur relatif aman berpemisah "/", atau null (mutlak, "..", huruf drive)
    static String cleanName(String raw) {
        String n = raw == null ? "" : raw.replace('\\', '/');
        if (n.isEmpty() || n.startsWith("/") || n.matches("^[A-Za-z]:.*")) return null;
        StringBuilder b = new StringBuilder();
        for (String s : n.split("/")) {
            if (s.isEmpty() || s.equals(".")) continue;
            if (s.equals("..")) return null;
            if (b.length() > 0) b.append('/');
            b.append(s);
        }
        return b.length() == 0 ? null : b.toString();
    }

    // Isi satu file teks di akar proyek (mis. aset_peta.json). "" kalau tidak ada.
    static String rootText(File zip, String name) throws IOException {
        try (ZipFile z = new ZipFile(zip)) {
            Map<String, ZipEntry> items = entries(z, new Result());
            ZipEntry e = items.get(prefixOf(items) + name);
            return e == null ? "" : text(z, e);
        }
    }

    static Result build(File zip, List<File> sources, Map<String, String> peta, OutputStream out) throws IOException {
        Result r = new Result();
        try (ZipFile z = new ZipFile(zip); ZipOutputStream os = new ZipOutputStream(out)) {
            Map<String, ZipEntry> items = entries(z, r);
            if (items.isEmpty()) throw new IOException("zip kosong");
            String prefix = prefixOf(items);

            StringBuilder needs = new StringBuilder();
            for (Map.Entry<String, ZipEntry> it : items.entrySet()) {
                String rel = it.getKey().substring(prefix.length());
                if (rel.matches("(?i)KEBUTUHAN_ASET[^/]*\\.txt")) needs.append(text(z, it.getValue())).append('\n');
            }
            List<String> needPaths = new ArrayList<>();
            Matcher m = Pattern.compile("public/[^\\s\"'`<>|\\])]+\\.[A-Za-z0-9]{2,4}").matcher(needs);
            while (m.find()) needPaths.add(m.group());

            // tujuan (relatif akar proyek) -> file asli
            Map<String, File> put = new LinkedHashMap<>();
            for (File src : sources) {
                String name = src.getName(), low = name.toLowerCase(Locale.ROOT), ext = extOf(low);
                if (!src.isFile()) {
                    r.missed.add(name);
                    continue;
                }
                String dst = null;
                for (Map.Entry<String, String> p : peta.entrySet())
                    if (p.getKey().toLowerCase(Locale.ROOT).equals(low)) dst = inPublic(p.getValue());
                if (dst == null)
                    for (String p : needPaths)
                        if (p.substring(p.lastIndexOf('/') + 1).toLowerCase(Locale.ROOT).equals(low)) {
                            dst = inPublic(p);
                            break;
                        }
                if (dst == null)
                    for (String k : items.keySet()) {
                        String rel = k.substring(prefix.length());
                        if (rel.startsWith("public/") && rel.substring(rel.lastIndexOf('/') + 1).toLowerCase(Locale.ROOT).equals(low)) {
                            dst = rel;
                            break;
                        }
                    }
                if (dst == null) dst = inPublic(byKind(name, ext, count(sources, ext)));
                if (dst == null) {
                    r.missed.add(name);
                    continue;
                }
                put.put(dst, src);
                r.done.add(dst);
            }

            for (Map.Entry<String, ZipEntry> it : items.entrySet()) {
                String rel = it.getKey().substring(prefix.length());
                if (put.containsKey(rel)) continue;   // diganti file asli
                os.putNextEntry(new ZipEntry(it.getKey()));
                if (rel.matches("(?i).*\\.(bat|cmd)")) {
                    // cmd.exe butuh CRLF
                    String s = new String(bytes(z.getInputStream(it.getValue())), StandardCharsets.ISO_8859_1);
                    os.write(s.replaceAll("\r?\n", "\r\n").getBytes(StandardCharsets.ISO_8859_1));
                } else {
                    try (InputStream in = z.getInputStream(it.getValue())) {
                        copy(in, os);
                    }
                }
                os.closeEntry();
                r.files++;
                if (rel.equals("render.bat")) r.render = true;
            }
            for (Map.Entry<String, File> p : put.entrySet()) {
                os.putNextEntry(new ZipEntry(prefix + p.getKey()));
                try (InputStream in = new FileInputStream(p.getValue())) {
                    copy(in, os);
                }
                os.closeEntry();
                r.files++;
            }
        }
        return r;
    }

    private static Map<String, ZipEntry> entries(ZipFile z, Result r) {
        Map<String, ZipEntry> m = new LinkedHashMap<>();
        for (Enumeration<? extends ZipEntry> en = z.entries(); en.hasMoreElements(); ) {
            ZipEntry e = en.nextElement();
            if (e.isDirectory()) continue;
            String n = cleanName(e.getName());
            if (n == null) r.skipped++;
            else m.put(n, e);
        }
        return m;
    }

    // Satu folder teratas yang dipakai semua entri ("<slug>/"), atau ""
    private static String prefixOf(Map<String, ZipEntry> items) {
        String top = null;
        for (String k : items.keySet()) {
            int i = k.indexOf('/');
            if (i < 0) return "";
            String t = k.substring(0, i + 1);
            if (top == null) top = t;
            else if (!top.equals(t)) return "";
        }
        // zip yang hanya berisi public/... : akar proyek tetap akar zip
        return top == null || top.equals("public/") ? "" : top;
    }

    private static String inPublic(String rel) {
        String n = rel == null ? null : cleanName(rel);
        return n != null && n.startsWith("public/") ? n : null;
    }

    private static String byKind(String name, String ext, int sameExt) {
        if (name.matches("(?i)latar\\d*\\.glb")) return "public/env/" + name;
        if (ext.matches("glb|gltf|vrm|pmx")) return "public/model/" + name;
        if (ext.matches("fbx|bvh")) return "public/anim/" + name;
        if ((ext.equals("mp3") || ext.equals("srt")) && sameExt == 1) return "public/narration." + ext;
        return "public/" + name;
    }

    private static String extOf(String n) {
        int i = n.lastIndexOf('.');
        return i < 0 ? "" : n.substring(i + 1).toLowerCase(Locale.ROOT);
    }

    private static int count(List<File> l, String ext) {
        int n = 0;
        for (File f : l) if (extOf(f.getName()).equals(ext)) n++;
        return n;
    }

    private static String text(ZipFile z, ZipEntry e) throws IOException {
        return new String(bytes(z.getInputStream(e)), StandardCharsets.UTF_8);
    }

    private static byte[] bytes(InputStream in) throws IOException {
        try (InputStream i = in) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            copy(i, bo);
            return bo.toByteArray();
        }
    }

    private static void copy(InputStream in, OutputStream os) throws IOException {
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
    }
}
