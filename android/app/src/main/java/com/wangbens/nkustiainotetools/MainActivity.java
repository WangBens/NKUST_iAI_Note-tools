package com.wangbens.nkustiainotetools;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

public class MainActivity extends Activity {
    private static final String APP_HOST = "studynotes.wangbens.com";
    private static final String APP_URL = "https://" + APP_HOST + "/";
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final int MAX_DOWNLOAD_TEXT_CHARS = 10 * 1024 * 1024;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private volatile boolean isTrustedOrigin = false;

    private static boolean isTrustedAppUrl(String url) {
        if (url == null || url.isEmpty()) return false;
        Uri uri = Uri.parse(url);
        return uri != null
            && "https".equalsIgnoreCase(uri.getScheme())
            && APP_HOST.equalsIgnoreCase(uri.getHost());
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        // Restrict local file/content URI access to prevent XSS from reading device files
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.addJavascriptInterface(new AndroidDownloadBridge(), "AndroidDownload");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && isTrustedAppUrl(uri.toString())) {
                    return false;
                }
                if (uri != null && ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {
                    }
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                isTrustedOrigin = isTrustedAppUrl(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                isTrustedOrigin = isTrustedAppUrl(url);
                if (!isTrustedOrigin) {
                    return;
                }
                // Only inject blob download hook on our own trusted HTTPS origin
                String js = "(function(){"
                    + "if(window.location.origin !== 'https://" + APP_HOST + "') return;"
                    + "if(window.__androidDownloadHooked) return;"
                    + "window.__androidDownloadHooked = true;"
                    + "var origClick = HTMLAnchorElement.prototype.click;"
                    + "HTMLAnchorElement.prototype.click = function(){"
                    + "  if(this.download && this.href && this.href.indexOf('blob:') === 0 && window.AndroidDownload){"
                    + "    var fname = this.download;"
                    + "    fetch(this.href).then(function(r){ return r.text(); }).then(function(txt){"
                    + "      window.AndroidDownload.saveTextFile(fname, txt);"
                    + "    });"
                    + "    return;"
                    + "  }"
                    + "  return origClick.apply(this, arguments);"
                    + "};"
                    + "})();";
                view.evaluateJavascript(js, null);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                WebView webView,
                ValueCallback<Uri[]> callback,
                FileChooserParams params
            ) {
                if (!isTrustedOrigin) {
                    return false;
                }
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                try {
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    String[] mimeTypes = new String[]{
                        "audio/*",
                        "application/json",
                        "application/octet-stream"
                    };
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes);
                    startActivityForResult(Intent.createChooser(intent, "選擇課堂錄音檔或復原檔"), FILE_CHOOSER_REQUEST);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });

        webView.loadUrl(APP_URL);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST) {
            if (filePathCallback == null) return;
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    private class AndroidDownloadBridge {
        @JavascriptInterface
        public void saveTextFile(String filename, String content) {
            if (!isTrustedOrigin || content == null || content.length() > MAX_DOWNLOAD_TEXT_CHARS) {
                return;
            }
            String baseName = (filename == null || filename.trim().isEmpty())
                ? "study_notes.md"
                : new File(filename).getName().replaceAll("[\\\\/:*?\"<>|]+", "_");
            String lower = baseName.toLowerCase(Locale.ROOT);
            if (!lower.endsWith(".md") && !lower.endsWith(".json") && !lower.endsWith(".txt")) {
                baseName = baseName + ".md";
            }
            String safeName = baseName;
            String mime = safeName.toLowerCase(Locale.ROOT).endsWith(".json")
                ? "application/json"
                : "text/markdown";
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, mime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri != null) {
                        try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                            if (out != null) {
                                out.write(content.getBytes(StandardCharsets.UTF_8));
                            }
                        }
                    }
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir != null && !dir.exists()) dir.mkdirs();
                    File outFile = new File(dir, safeName);
                    try (FileOutputStream out = new FileOutputStream(outFile)) {
                        out.write(content.getBytes(StandardCharsets.UTF_8));
                    }
                }
                runOnUiThread(() ->
                    Toast.makeText(MainActivity.this, "已儲存至下載資料夾：" + safeName, Toast.LENGTH_LONG).show()
                );
            } catch (Exception e) {
                runOnUiThread(() ->
                    Toast.makeText(MainActivity.this, "儲存失敗：" + e.getMessage(), Toast.LENGTH_LONG).show()
                );
            }
        }
    }
}
