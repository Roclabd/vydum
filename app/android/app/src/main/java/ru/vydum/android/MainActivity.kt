package ru.vydum.android

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.TextView
import java.net.URI
import java.util.Locale
import kotlin.math.max

class MainActivity : Activity() {
    private lateinit var root: LinearLayout
    private lateinit var frame: FrameLayout
    private lateinit var web: WebView
    private var overlay: View? = null
    private var mainFrameUrl: Uri? = null
    private var navigationFailed = false
    private var selected: Uri? = null
    private var pendingMic: PermissionRequest? = null
    private var micDialog: AlertDialog? = null
    private var awaitingMicPermission = false
    private var grantMicOnResume = false
    private var activityResumed = false
    private var webPaused = false
    private enum class ProfileAction { EXIT, SWITCH }
    private var profileReset: ProfileAction? = null
    private var profileResetRunning = false
    private val preferences by lazy { getSharedPreferences("server", MODE_PRIVATE) }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (debuggable()) WebView.setWebContentsDebuggingEnabled(true)
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false)
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(250, 248, 255))
            if (Build.VERSION.SDK_INT >= 30) setOnApplyWindowInsetsListener { view, ins ->
                val bars = ins.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                val ime = ins.getInsets(WindowInsets.Type.ime())
                view.setPadding(bars.left, bars.top, bars.right, max(bars.bottom, ime.bottom))
                WindowInsets.CONSUMED
            } else fitsSystemWindows = true
        }
        val toolbar = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), 0, dp(8), 0)
            addView(TextView(this@MainActivity).apply { text = "Выдум"; textSize = 20f },
                LinearLayout.LayoutParams(0, -2, 1f))
            addView(Button(this@MainActivity).apply {
                text = "Профиль"
                setOnClickListener { showProfileMenu(it) }
            })
            addView(Button(this@MainActivity).apply {
                text = "Сервер"
                contentDescription = "Настроить адрес сервера"
                setOnClickListener { configure() }
            })
        }
        root.addView(toolbar, LinearLayout.LayoutParams(-1, -2))
        frame = FrameLayout(this)
        root.addView(frame, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)
        root.requestApplyInsets()
        selected = parseAddress(preferences.getString("url", null).orEmpty())
        createWebView()
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(
            android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, ::back
        )
        profileReset = ProfileAction.entries.firstOrNull {
            it.name == preferences.getString(PROFILE_RESET_KEY, null)
        }
        if (selected == null) panel("Укажите адрес сервера", "Добавьте HTTPS-адрес «Выдума», чтобы начать.")
        else if (profileReset != null) clearProfile()
        else if (state?.getBundle("web")?.let { web.restoreState(it) } == null) loadHome()
    }

    private fun createWebView() {
        web = WebView(this)
        webPaused = false
        val currentWeb = web
        mainFrameUrl = selected
        navigationFailed = false
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
            mediaPlaybackRequiresUserGesture = true
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (view !== web || navigationFailed) return true
                if (!request.isForMainFrame) return false
                if (!sameOrigin(request.url, selected)) return true
                mainFrameUrl = request.url
                return false
            }

            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                val started = Uri.parse(url)
                if (view === web && !navigationFailed && sameOrigin(started, selected)) mainFrameUrl = started
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) unavailable(view)
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
                if (request.isForMainFrame && response.statusCode >= 500) unavailable(view)
            }

            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
                handler.cancel()
                // This callback also covers subresources and has no isForMainFrame flag.
                // Always reject their certificates, but show the panel only for the top-level URL.
                if (view === web && samePage(error.url?.let(Uri::parse), mainFrameUrl)) {
                    debugEvent("TLS: top-level certificate rejected")
                    unavailable(view)
                }
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                if (currentWeb === web) promptMic(request) else request.deny()
            }
            override fun onPermissionRequestCanceled(request: PermissionRequest) {
                if (pendingMic === request) {
                    // Chromium already canceled this request. Do not grant or deny it again.
                    pendingMic = null
                    grantMicOnResume = false
                    micDialog?.dismiss()
                    micDialog = null
                    if (!activityResumed && !awaitingMicPermission) pauseWeb()
                }
            }
        }
        frame.addView(web, 0, FrameLayout.LayoutParams(-1, -1))
    }

    private fun showProfileMenu(anchor: View) {
        if (selected == null) {
            configure()
            return
        }
        if (profileReset != null) {
            clearProfile()
            return
        }
        PopupMenu(this, anchor).apply {
            menu.add("Выйти").setOnMenuItemClickListener { confirmProfileReset(ProfileAction.EXIT); true }
            menu.add("Сменить ник").setOnMenuItemClickListener { confirmProfileReset(ProfileAction.SWITCH); true }
            show()
        }
    }

    private fun confirmProfileReset(action: ProfileAction) {
        val switch = action == ProfileAction.SWITCH
        val title = if (switch) "Сменить ник?" else "Выйти?"
        val intro = if (switch) "Вы выберете ник для нового профиля. " else ""
        AlertDialog.Builder(this)
            .setTitle(title)
            .setMessage(intro + "Локальные сохранения на этом сервере будут очищены с устройства. " +
                "Опубликованные игры и черновики на сервере не удалятся, но вернуться в прежний профиль из приложения не получится.")
            .setNegativeButton("Отмена", null)
            .setPositiveButton(if (switch) "Продолжить" else "Выйти") { _, _ ->
                // If the activity is killed halfway through, finish the reset before showing the app.
                if (preferences.edit().putString(PROFILE_RESET_KEY, action.name).commit()) {
                    profileReset = action
                    clearProfile()
                } else {
                    AlertDialog.Builder(this)
                        .setMessage("Не удалось начать выход. Попробуйте ещё раз.")
                        .setPositiveButton("ОК", null)
                        .show()
                }
            }
            .show()
    }

    private fun clearProfile() {
        val action = profileReset ?: return
        val server = selected ?: return
        if (profileResetRunning) return
        profileResetRunning = true
        finishMic(false)
        clearPanel()
        frame.removeView(web)
        web.stopLoading()
        web.destroy()
        createWebView()
        val cleanView = web
        val origin = server.buildUpon().path("/").clearQuery().fragment(null).build()
        panel("Выходим из профиля…", "Очищаем данные этого сервера на устройстве.", action = null)
        fun active() = !isFinishing && !isDestroyed && profileResetRunning && web === cleanView

        fun failed() {
            if (!active()) return
            profileResetRunning = false
            panel("Не удалось завершить выход", "Профиль не открыт. Повторите выход.", retry = ::clearProfile)
        }

        // The server exposes GET/POST /api/session but no session revocation route. Expire only
        // its HttpOnly host cookie, with the original scope. Never call removeAllCookies().
        val cookies = CookieManager.getInstance()
        cookies.setCookie(origin.toString(),
            "$SESSION_COOKIE=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Strict") { ok ->
            if (!active()) return@setCookie
            if (!ok) {
                failed()
                return@setCookie
            }
            cookies.flush()
            if (cookies.getCookie(origin.toString()).orEmpty().split(';').any {
                it.trimStart().startsWith("$SESSION_COOKIE=")
            }) {
                failed()
                return@setCookie
            }

            // Valid HTTPS base gives this static, non-network page the exact origin. Its storage
            // can be cleared even offline without executing any script from the previous profile.
            cleanView.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

                override fun onPageFinished(view: WebView, url: String) {
                    if (!active() || !sameOrigin(Uri.parse(url), origin)) return
                    view.evaluateJavascript("""
                        (() => {
                            if (!document.getElementById('vydum-profile-reset')) return false;
                            try {
                                localStorage.clear();
                                sessionStorage.clear();
                                return localStorage.length === 0 && sessionStorage.length === 0;
                            } catch { return false; }
                        })()
                    """.trimIndent()) { result ->
                        if (!active()) return@evaluateJavascript
                        if (result != "true" || !preferences.edit().remove(PROFILE_RESET_KEY).commit()) {
                            failed()
                            return@evaluateJavascript
                        }
                        profileResetRunning = false
                        profileReset = null
                        clearPanel()
                        frame.removeView(cleanView)
                        cleanView.destroy()
                        createWebView()
                        if (action == ProfileAction.SWITCH) {
                            web.loadUrl(origin.toString())
                        } else {
                            panel("Вы вышли", "Чтобы продолжить, выберите новый псевдоним.",
                                action = "Войти", retry = { clearPanel(); web.loadUrl(origin.toString()) })
                        }
                    }
                }
            }
            cleanView.loadDataWithBaseURL(origin.toString(),
                "<!doctype html><meta charset=utf-8><title>Выход</title><div id=vydum-profile-reset></div>",
                "text/html", "UTF-8", origin.toString())
        }
        frame.postDelayed({ failed() }, 8000)
    }

    private fun configure() {
        if (profileReset != null && selected != null) {
            clearProfile()
            return
        }
        val field = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setSingleLine()
            hint = "https://сервер-игры.example"
            setText(selected?.toString().orEmpty())
        }
        val dialog = AlertDialog.Builder(this).setTitle("Адрес сервера")
            .setView(field)
            .setNegativeButton("Отмена", null)
            .setPositiveButton("Подключиться", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val url = parseAddress(field.text.toString())
                if (url == null) {
                    field.error = "Нужен корректный HTTPS-адрес"
                    return@setOnClickListener
                }
                if (url != selected) {
                    finishMic(false)
                    frame.removeView(web)
                    web.stopLoading()
                    web.destroy()
                    selected = url
                    preferences.edit().putString("url", url.toString()).apply()
                    createWebView()
                }
                dialog.dismiss()
                loadHome()
            }
        }
        dialog.show()
    }

    private fun loadHome() {
        val url = selected ?: return
        if (navigationFailed) {
            val failedView = web
            finishMic(false)
            // Change the active identity before stopping the old load. No callback from
            // that WebView can change the screen after the user retries the same URL.
            createWebView()
            frame.removeView(failedView)
            failedView.stopLoading()
            failedView.destroy()
        }
        mainFrameUrl = url
        clearPanel()
        web.loadUrl(url.toString())
    }

    private fun unavailable(view: WebView) {
        if (view !== web || navigationFailed) return
        navigationFailed = true
        panel("Сервер недоступен", "Проверьте адрес, подключение к Wi-Fi и действительность HTTPS-сертификата.")
    }

    private fun panel(title: String, message: String, action: String? = "Повторить",
                      retry: () -> Unit = ::loadHome) {
        clearPanel()
        web.visibility = View.INVISIBLE
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.rgb(250, 248, 255))
            setPadding(dp(24), dp(12), dp(24), dp(12))
            addView(TextView(this@MainActivity).apply {
                text = title
                textSize = 24f
                gravity = Gravity.CENTER
                if (Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
            })
            addView(TextView(this@MainActivity).apply {
                text = message
                gravity = Gravity.CENTER
                setPadding(0, dp(12), 0, dp(12))
            })
            if (selected != null && action != null) addView(Button(this@MainActivity).apply {
                text = action
                setOnClickListener { retry() }
            })
            if (profileReset == null) addView(Button(this@MainActivity).apply {
                text = "Изменить адрес"
                setOnClickListener { configure() }
            })
        }
        frame.addView(content, FrameLayout.LayoutParams(-1, -1))
        overlay = content
        content.announceForAccessibility(title)
    }

    private fun clearPanel() {
        overlay?.let(frame::removeView)
        overlay = null
        web.visibility = View.VISIBLE
    }

    private fun debuggable() = applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0

    private fun debugEvent(message: String) {
        if (debuggable()) Log.i("VydumAndroid", message)
    }

    private fun hasRecordAudio() =
        checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    private fun promptMic(request: PermissionRequest) {
        if (!activityResumed || isFinishing || isDestroyed ||
            pendingMic != null || awaitingMicPermission || !micAllowed(request)) {
            debugEvent("Mic: WebView request denied by current origin or activity state")
            request.deny()
            return
        }
        pendingMic = request
        // Android has already granted microphone permission. Grant just this WebView
        // request, not any other media resource, without showing a second dialog.
        if (hasRecordAudio()) {
            finishMic(true)
            return
        }
        micDialog = AlertDialog.Builder(this)
            .setTitle("Разрешить диктовку?")
            .setMessage("Сервер ${request.origin.host} запрашивает доступ к микрофону.")
            .setNegativeButton("Нет") { _, _ -> finishMic(false) }
            .setPositiveButton("Разрешить") { _, _ ->
                micDialog = null
                if (pendingMic !== request || !activityResumed || !micAllowed(request)) {
                    finishMic(false)
                } else if (hasRecordAudio()) {
                    finishMic(true)
                } else {
                    awaitingMicPermission = true
                    try {
                        requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), MIC_REQUEST)
                    } catch (_: IllegalStateException) {
                        awaitingMicPermission = false
                        finishMic(false)
                    }
                }
            }
            .setOnCancelListener { finishMic(false) }
            .show()
    }

    private fun micAllowed(request: PermissionRequest) =
        overlay == null && sameOrigin(request.origin, selected) &&
            sameOrigin(web.url?.let(Uri::parse), selected) &&
            request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)

    private fun finishMic(approved: Boolean) {
        val request = pendingMic
        pendingMic = null
        grantMicOnResume = false
        micDialog?.dismiss()
        micDialog = null
        if (request != null) {
            if (approved && activityResumed && !isFinishing && !isDestroyed &&
                hasRecordAudio() && micAllowed(request)) {
                request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                debugEvent("Mic: WebView audio resource granted")
            } else {
                request.deny()
                debugEvent("Mic: WebView audio resource denied")
            }
        }
    }

    override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, permissions, results)
        if (code != MIC_REQUEST || !awaitingMicPermission) return
        awaitingMicPermission = false
        val index = permissions.indexOf(Manifest.permission.RECORD_AUDIO)
        val approved = index >= 0 && results.getOrNull(index) == PackageManager.PERMISSION_GRANTED && hasRecordAudio()
        debugEvent(if (approved) "Mic: Android permission granted" else "Mic: Android permission denied")
        if (approved && !activityResumed && pendingMic != null) {
            grantMicOnResume = true
            return
        }
        finishMic(approved)
        if (!activityResumed) pauseWeb()
    }

    private fun back() {
        if (profileReset != null) {
            finish()
            return
        }
        if (!navigationFailed && web.canGoBack()) {
            clearPanel()
            web.goBack()
        } else finish()
    }

    @Deprecated("Compatibility below API 33")
    override fun onBackPressed() = back()

    private fun pauseWeb() {
        if (!webPaused) {
            web.onPause()
            webPaused = true
        }
    }

    override fun onPause() {
        activityResumed = false
        // The permission controller can pause this Activity. Keep the WebView
        // request alive until its result, but never grant while backgrounded.
        if (!awaitingMicPermission && !grantMicOnResume) {
            finishMic(false)
            pauseWeb()
        }
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        activityResumed = true
        if (webPaused) {
            web.onResume()
            webPaused = false
        }
        if (grantMicOnResume) finishMic(true)
    }
    override fun onSaveInstanceState(state: Bundle) {
        if (overlay == null) state.putBundle("web", Bundle().also { web.saveState(it) })
        super.onSaveInstanceState(state)
    }
    override fun onDestroy() {
        finishMic(false)
        frame.removeView(web)
        web.destroy()
        super.onDestroy()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density + 0.5f).toInt()

    companion object {
        private const val MIC_REQUEST = 101
        private const val PROFILE_RESET_KEY = "profileReset"
        private const val SESSION_COOKIE = "__Host-vydum"
        private fun parseAddress(value: String): Uri? = runCatching {
            val url = URI(value.trim())
            require(url.scheme.equals("https", ignoreCase = true) && !url.host.isNullOrBlank())
            require(url.rawUserInfo == null && url.port in -1..65535 && url.port != 0)
            val host = url.host.lowercase(Locale.ROOT)
            val port = if (url.port == -1) "" else ":${url.port}"
            val path = url.rawPath.orEmpty().ifEmpty { "/" }
            Uri.parse("https://$host$port$path" +
                (url.rawQuery?.let { "?$it" } ?: "") + (url.rawFragment?.let { "#$it" } ?: ""))
        }.getOrNull()

        private fun samePage(first: Uri?, second: Uri?): Boolean =
            sameOrigin(first, second) &&
                first?.encodedPath.orEmpty().ifEmpty { "/" } == second?.encodedPath.orEmpty().ifEmpty { "/" } &&
                first?.encodedQuery == second?.encodedQuery

        private fun sameOrigin(first: Uri?, second: Uri?): Boolean {
            if (first?.scheme != "https" || second?.scheme != "https") return false
            if (first.userInfo != null || second.userInfo != null) return false
            val host = first.host ?: return false
            return host.equals(second.host, ignoreCase = true) &&
                first.port.let { if (it == -1) 443 else it } == second.port.let { if (it == -1) 443 else it }
        }
    }
}
