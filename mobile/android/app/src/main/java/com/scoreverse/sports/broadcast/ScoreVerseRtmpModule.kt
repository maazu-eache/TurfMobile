package com.scoreverse.sports.broadcast

import android.content.Context
import android.content.pm.ActivityInfo
import androidx.core.content.ContextCompat
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import android.os.Handler
import android.os.Looper
import android.view.SurfaceHolder
import android.view.WindowManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.pedro.common.ConnectChecker
import com.pedro.encoder.input.gl.render.filters.`object`.ImageObjectFilterRender
import com.pedro.encoder.utils.gl.TranslateTo
import com.pedro.library.rtmp.RtmpCamera2
import com.pedro.library.view.OpenGlView
import com.scoreverse.sports.R
import org.json.JSONObject

class ScoreVerseRtmpModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext), ConnectChecker {

  companion object {
    const val NAME = "ScoreVerseRtmp"
    private const val WIDTH = 1280
    private const val HEIGHT = 720
    private const val FPS = 30
    // Ultra-resilient adaptive 720p30 bitrate for BOTH Match & Auction broadcasts:
    // Starts at 1.2 Mbps, drops smoothly down to 120 kbps on weak mobile signal (never stalls to "No data"),
    // and ramps up to 2.5 Mbps when on fast 4G/Wi-Fi.
    private const val VIDEO_BITRATE = 1200 * 1024
    private const val MIN_VIDEO_BITRATE = 120 * 1024
    private const val MAX_VIDEO_BITRATE = 2500 * 1024
    private const val RECONNECT_SAFE_BITRATE = 500 * 1024
    private const val AUDIO_BITRATE = 64 * 1024
    private const val AUDIO_SAMPLE_RATE = 44100

    @Volatile
    var previewView: OpenGlView? = null
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private val logoCache = ConcurrentHashMap<String, Bitmap>()
  private val logoExecutor = Executors.newFixedThreadPool(2)
  private var scoreVerseLogoBmp: Bitmap? = null
  private var rtmpCamera: RtmpCamera2? = null
  private var boundPreviewView: OpenGlView? = null
  private var overlayFilter: ImageObjectFilterRender? = null
  private var lastOverlayJson: String? = null
  private var activeUrl: String? = null
  private var isMuted: Boolean = false
  private var isFrontCamera: Boolean = false
  private var isManuallyStopped: Boolean = false
  private var surfaceReady: Boolean = false
  private var currentTargetBitrate: Int = VIDEO_BITRATE
  private var lastBitrateAdjustMs: Long = 0L
  private var lastNonZeroBitrateMs: Long = 0L
  private var lastAnyBitrateEventMs: Long = 0L
  private var reconnectAttempts: Int = 0
  private var isReconnectingScheduled: Boolean = false
  private var isRebuilding: Boolean = false
  private var watchdogRunning: Boolean = false
  @Volatile
  private var connectionGeneration: Long = 0L

  // Per-camera generation proxy: ensures a late onDisconnect() / onConnectionFailed() from a
  // torn-down oldCam can NEVER kill or loop the newly rebuilt freshCam!
  private inner class BoundConnectChecker(private val gen: Long) : ConnectChecker {
    private fun isCurrent(): Boolean = gen == connectionGeneration && !isManuallyStopped
    override fun onConnectionStarted(url: String) {
      if (isCurrent()) this@ScoreVerseRtmpModule.onConnectionStarted(url)
    }
    override fun onConnectionSuccess() {
      if (isCurrent()) this@ScoreVerseRtmpModule.onConnectionSuccess()
    }
    override fun onConnectionFailed(reason: String) {
      if (isCurrent()) this@ScoreVerseRtmpModule.onConnectionFailed(reason)
    }
    override fun onNewBitrate(bitrate: Long) {
      if (isCurrent()) this@ScoreVerseRtmpModule.onNewBitrate(bitrate)
    }
    override fun onDisconnect() {
      if (isCurrent()) this@ScoreVerseRtmpModule.onDisconnect()
    }
    override fun onAuthError() {
      if (isCurrent()) this@ScoreVerseRtmpModule.onAuthError()
    }
    override fun onAuthSuccess() {
      if (isCurrent()) this@ScoreVerseRtmpModule.onAuthSuccess()
    }
  }

  // Independent 2s stall watchdog: catches FROZEN TCP sockets where RootEncoder stops calling
  // onNewBitrate() altogether (the UI would otherwise stay stuck at the last "0.9 Mbps" forever).
  private val stallWatchdogRunnable = object : Runnable {
    override fun run() {
      if (isManuallyStopped) {
        watchdogRunning = false
        return
      }
      val now = System.currentTimeMillis()
      val cam = rtmpCamera
      if (cam != null && cam.isStreaming && !isReconnectingScheduled && !isRebuilding) {
        val sinceAny = if (lastAnyBitrateEventMs > 0L) now - lastAnyBitrateEventMs else 0L
        val sinceNonZero = if (lastNonZeroBitrateMs > 0L) now - lastNonZeroBitrateMs else 0L
        if (sinceAny > 12000L || sinceNonZero > 12000L) {
          lastAnyBitrateEventMs = now
          lastNonZeroBitrateMs = now
          currentTargetBitrate = maxOf(MIN_VIDEO_BITRATE, currentTargetBitrate / 2)
          scheduleAdaptiveReconnect(1000L, forceReset = true)
        }
      }
      mainHandler.postDelayed(this, 2000L)
    }
  }

  private fun startStallWatchdog() {
    val now = System.currentTimeMillis()
    lastAnyBitrateEventMs = now
    lastNonZeroBitrateMs = now
    if (!watchdogRunning) {
      watchdogRunning = true
      mainHandler.postDelayed(stallWatchdogRunnable, 2000L)
    }
  }

  private fun stopStallWatchdog() {
    watchdogRunning = false
    mainHandler.removeCallbacks(stallWatchdogRunnable)
  }

  override fun getName(): String = NAME

  private fun emitEvent(type: String, message: String = "") {
    try {
      val map = Arguments.createMap().apply {
        putString("type", type)
        putString("message", message)
      }
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("onRtmpEvent", map)
    } catch (_: Exception) {
    }
  }

  private fun setKeepScreenOn(enabled: Boolean) {
    mainHandler.post {
      val activity = reactContext.currentActivity ?: return@post
      if (enabled) {
        activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      } else {
        activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      }
    }
  }

  @ReactMethod
  fun setLandscapeMode(enabled: Boolean) {
    mainHandler.post {
      val activity = reactContext.currentActivity ?: return@post
      activity.requestedOrientation = if (enabled) {
        ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
      } else {
        ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
      }
    }
  }

  private fun safeReplaceViewAndOverlay(cam: RtmpCamera2, glView: OpenGlView) {
    try {
      cam.replaceView(glView)
      if (!cam.isOnPreview) cam.startPreview(WIDTH, HEIGHT)
      // Let Camera2 pace frames steadily at 30fps (setForceRender(true) can flood/stall GL encoder!)
      cam.glInterface.setForceRender(false)
      // IMPORTANT: replaceView() resets the GlInterface filter chain in RootEncoder 2.6.0,
      // so we MUST reset and re-attach the ScoreVerse scoreboard overlay immediately!
      overlayFilter = null
      attachOverlayIfNeeded(cam)
    } catch (_: Throwable) {
    }
  }

  private fun ensureCamera(): RtmpCamera2? {
    val glView = previewView ?: return null
    // If React Native mounted a brand-new OpenGlView (e.g. switching between Match and Auction broadcaster
    // or re-entering after back), detach the old camera cleanly and bind to the live SurfaceView!
    if (rtmpCamera != null && boundPreviewView !== glView) {
      try { rtmpCamera?.stopStream() } catch (_: Throwable) {}
      try { rtmpCamera?.stopPreview() } catch (_: Throwable) {}
      rtmpCamera = null
      overlayFilter = null
      surfaceReady = false
    }
    if (rtmpCamera == null) {
      boundPreviewView = glView
      val gen = ++connectionGeneration
      rtmpCamera = RtmpCamera2(glView, BoundConnectChecker(gen))
      glView.holder.addCallback(object : SurfaceHolder.Callback {
        override fun surfaceCreated(holder: SurfaceHolder) {
          surfaceReady = true
          rtmpCamera?.let { cam ->
            if (!cam.isStreaming) safeReplaceViewAndOverlay(cam, glView)
          }
        }
        override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
          surfaceReady = true
          rtmpCamera?.let { cam ->
            if (!cam.isStreaming) safeReplaceViewAndOverlay(cam, glView)
          }
        }
        override fun surfaceDestroyed(holder: SurfaceHolder) {
          surfaceReady = false
          overlayFilter = null
        }
      })
    }
    return rtmpCamera
  }

  private fun attachOverlayIfNeeded(camera: RtmpCamera2) {
    try {
      if (overlayFilter == null) {
        val filter = ImageObjectFilterRender()
        camera.glInterface.setFilter(filter)
        filter.setScale(100f, 100f)
        filter.setPosition(0f, 0f)
        overlayFilter = filter
      }
      // Immediately render cached scoreboard (or default ScoreVerse ribbon) on frame 1!
      val jsonToRender = lastOverlayJson ?: JSONObject().apply {
        put("battingTeam", "LIVE")
        put("runs", 0)
        put("wickets", 0)
        put("overs", "0.0")
        put("crr", "0.00")
        put("watermark", "Powered by ScoreVerse")
      }.toString()
      val bmp = renderScoreOverlayBitmap(JSONObject(jsonToRender))
      overlayFilter?.setImage(bmp)
    } catch (e: Exception) {
      emitEvent("error", "Overlay init failed: ${e.message}")
    }
  }

  @ReactMethod
  fun startStream(rtmpUrl: String, streamKey: String, promise: Promise) {
    startStreamInternal(rtmpUrl, streamKey, promise, 0)
  }

  private fun startStreamInternal(rtmpUrl: String, streamKey: String, promise: Promise, attempt: Int) {
    mainHandler.post {
      try {
        val glView = previewView
        if (glView == null || glView.holder?.surface?.isValid != true) {
          if (attempt < 8) {
            mainHandler.postDelayed({ startStreamInternal(rtmpUrl, streamKey, promise, attempt + 1) }, 350L)
            return@post
          }
          promise.reject("NO_PREVIEW", "Camera preview Surface is not ready yet. Please retry.")
          return@post
        }

        val camera = ensureCamera()
        if (camera == null) {
          promise.reject("NO_PREVIEW", "Camera preview is not attached yet. Please retry.")
          return@post
        }
        val cleanBase = rtmpUrl.trimEnd('/')
        val fullUrl = "$cleanBase/$streamKey"
        activeUrl = fullUrl
        isManuallyStopped = false

        if (camera.isStreaming) {
          camera.stopStream()
        }

        val audioReady = camera.prepareAudio(AUDIO_BITRATE, AUDIO_SAMPLE_RATE, true, false, false)
        // Explicit 2-second keyframe interval (iFrameInterval=2) required by YouTube Live to prevent buffering/drops
        val videoReady = camera.prepareVideo(WIDTH, HEIGHT, FPS, VIDEO_BITRATE, 2, 0)

        if (!audioReady || !videoReady) {
          promise.reject("PREPARE_FAILED", "Could not initialize camera/microphone encoder (720p30).")
          return@post
        }

        if (!camera.isOnPreview) {
          camera.startPreview(WIDTH, HEIGHT)
        }
        camera.glInterface.setForceRender(false)
        attachOverlayIfNeeded(camera)
        if (isMuted) camera.disableAudio() else camera.enableAudio()
        setKeepScreenOn(true)
        startStallWatchdog()
        camera.startStream(fullUrl)
        promise.resolve(true)
      } catch (e: Exception) {
        val msg = e.message ?: "Failed to start RTMP stream"
        if (attempt < 5 && msg.contains("Surface", ignoreCase = true)) {
          mainHandler.postDelayed({ startStreamInternal(rtmpUrl, streamKey, promise, attempt + 1) }, 400L)
          return@post
        }
        emitEvent("error", msg)
        promise.reject("STREAM_ERROR", msg, e)
      }
    }
  }

  @ReactMethod
  fun stopStream() {
    isManuallyStopped = true
    isReconnectingScheduled = false
    isRebuilding = false
    connectionGeneration++
    stopStallWatchdog()
    mainHandler.post {
      val cam = rtmpCamera
      rtmpCamera = null
      boundPreviewView = null
      overlayFilter = null
      lastOverlayJson = null
      activeUrl = null
      isFrontCamera = false
      if (cam != null) {
        try {
          if (cam.isStreaming) cam.stopStream()
        } catch (_: Throwable) {
        }
        try {
          if (cam.isOnPreview) cam.stopPreview()
        } catch (_: Throwable) {
        }
      }
      try {
        setKeepScreenOn(false)
      } catch (_: Throwable) {
      }
    }
  }

  @ReactMethod
  fun switchCamera() {
    mainHandler.post {
      try {
        rtmpCamera?.switchCamera()
        isFrontCamera = !isFrontCamera
      } catch (e: Exception) {
        emitEvent("error", "Camera flip failed: ${e.message}")
      }
    }
  }

  @ReactMethod
  fun setMuted(muted: Boolean) {
    isMuted = muted
    mainHandler.post {
      try {
        rtmpCamera?.let { cam ->
          if (muted) cam.disableAudio() else cam.enableAudio()
        }
      } catch (_: Exception) {
      }
    }
  }

  /**
   * Renders the live ScoreVerse TV scoreboard overlay (1280x720 transparent ARGB bitmap)
   * directly into the outgoing YouTube RTMP video frames.
   * Always caches lastOverlayJson so it renders immediately once the GL filter attaches!
   */
  @ReactMethod
  fun updateOverlay(jsonString: String) {
    if (jsonString == lastOverlayJson && overlayFilter != null) return
    lastOverlayJson = jsonString
    mainHandler.post {
      val filter = overlayFilter ?: return@post
      try {
        val data = JSONObject(jsonString)
        val bmp = renderScoreOverlayBitmap(data)
        filter.setImage(bmp)
      } catch (_: Throwable) {
      }
    }
  }

  private fun fetchLogoIfNeeded(url: String) {
    if (url.isBlank() || logoCache.containsKey(url)) return
    logoExecutor.execute {
      try {
        val stream = URL(url).openStream()
        val decoded = BitmapFactory.decodeStream(stream)
        stream.close()
        if (decoded != null) {
          logoCache[url] = Bitmap.createScaledBitmap(decoded, 160, 160, true)
          // Re-render overlay immediately once logo/photo downloads
          val cached = lastOverlayJson ?: return@execute
          mainHandler.post {
            overlayFilter?.setImage(renderScoreOverlayBitmap(JSONObject(cached)))
          }
        }
      } catch (_: Exception) {
      }
    }
  }

  private fun drawCircularBadge(
    canvas: Canvas,
    cx: Float,
    cy: Float,
    radius: Float,
    logoUrl: String,
    fallbackChar: String,
    bgHex: String,
    textHex: String
  ) {
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    val bmp = if (logoUrl.isNotBlank()) logoCache[logoUrl] else null
    if (logoUrl.isNotBlank() && bmp == null) {
      fetchLogoIfNeeded(logoUrl)
    }
    if (bmp != null) {
      val shader = BitmapShader(bmp, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
      paint.shader = shader
      canvas.save()
      canvas.translate(cx - radius, cy - radius)
      val scale = (radius * 2f) / bmp.width.toFloat()
      canvas.scale(scale, scale)
      canvas.drawCircle(bmp.width / 2f, bmp.height / 2f, bmp.width / 2f, paint)
      canvas.restore()
      paint.shader = null
    } else {
      paint.color = Color.parseColor(bgHex)
      canvas.drawCircle(cx, cy, radius, paint)
      paint.color = Color.parseColor(textHex)
      paint.textSize = radius * 1.15f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      paint.textAlign = Paint.Align.CENTER
      val baseline = cy - (paint.descent() + paint.ascent()) / 2f
      canvas.drawText(fallbackChar.take(1).uppercase(), cx, baseline, paint)
      paint.textAlign = Paint.Align.LEFT
    }
  }

  private fun drawPortraitCard(
    canvas: Canvas,
    left: Float,
    bottom: Float,
    card: JSONObject
  ) {
    val cardW = 200f
    val cardH = 266f
    val top = bottom - cardH
    val navy = Color.parseColor("#07193B")
    val crimson = Color.parseColor("#D91E36")
    val sky = Color.parseColor("#7DD3FC")
    val slateLine = Color.parseColor("#E2E8F0")
    val kind = card.optString("kind", "BATTER")
    val isBowler = kind.equals("BOWLER", true)
    val badge = card.optString("badge", if (isBowler) "NEW BOWLER" else "NEW BATTER")
    val team = card.optString("team", "TEAM").uppercase().take(6)
    val name = card.optString("name", if (isBowler) "Bowler" else "Batter")
    val role = card.optString("role", if (isBowler) "Bowler" else "Batter")
    val photoUrl = card.optString("photo", "")
    val s1v = card.optString("s1v", "0")
    val s1l = card.optString("s1l", "MAT")
    val s2v = card.optString("s2v", "0")
    val s2l = card.optString("s2l", if (isBowler) "WKTS" else "RUNS")
    val s3v = card.optString("s3v", "0")
    val s3l = card.optString("s3l", if (isBowler) "ECON" else "AVG")
    val s4v = card.optString("s4v", "0")
    val s4l = card.optString("s4l", if (isBowler) "BEST" else "SR")

    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    val rect = RectF(left, top, left + cardW, bottom)

    // Crisp White card body
    paint.color = Color.WHITE
    canvas.drawRoundRect(rect, 14f, 14f, paint)

    // Royal Navy header strip + Crimson bottom accent rule
    paint.color = navy
    canvas.drawRoundRect(RectF(left, top, left + cardW, top + 30f), 12f, 12f, paint)
    canvas.drawRect(RectF(left, top + 16f, left + cardW, top + 30f), paint)
    paint.color = crimson
    canvas.drawRect(RectF(left, top + 28f, left + cardW, top + 32f), paint)
    paint.color = Color.WHITE
    paint.textSize = 11f
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    canvas.drawText(badge, left + 10f, top + 20f, paint)
    paint.textAlign = Paint.Align.RIGHT
    canvas.drawText(team, left + cardW - 10f, top + 20f, paint)
    paint.textAlign = Paint.Align.LEFT

    // Clean light-slate portrait photo area
    val photoTop = top + 32f
    val photoH = 134f
    val photoBmp = if (photoUrl.isNotBlank()) logoCache[photoUrl] else null
    if (photoUrl.isNotBlank() && photoBmp == null) {
      fetchLogoIfNeeded(photoUrl)
    }
    paint.color = Color.parseColor("#CBD5E1")
    canvas.drawRect(RectF(left + 2f, photoTop, left + cardW - 2f, photoTop + photoH), paint)
    if (photoBmp != null) {
      val dst = RectF(left + 2f, photoTop, left + cardW - 2f, photoTop + photoH)
      canvas.drawBitmap(photoBmp, null, dst, paint)
    } else {
      paint.color = Color.parseColor("#475569")
      paint.textSize = 54f
      paint.textAlign = Paint.Align.CENTER
      canvas.drawText(name.take(1).uppercase(), left + cardW / 2f, photoTop + 82f, paint)
      paint.textAlign = Paint.Align.LEFT
    }

    // Navy bottom gradient plate for player name & role
    paint.color = Color.argb(232, 7, 25, 59)
    canvas.drawRect(RectF(left + 2f, photoTop + 86f, left + cardW - 2f, photoTop + photoH), paint)
    paint.color = Color.WHITE
    paint.textSize = 15f
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    canvas.drawText(name.take(18), left + 10f, photoTop + 109f, paint)
    paint.color = sky
    paint.textSize = 11f
    canvas.drawText(role.take(20), left + 10f, photoTop + 126f, paint)

    // Clean hairline-divided 2x2 Career Stats Grid
    val gridTop = photoTop + photoH
    val cellW = cardW / 2f
    val cellH = (bottom - gridTop) / 2f
    paint.color = slateLine
    canvas.drawRect(RectF(left, gridTop, left + cardW, gridTop + 1.5f), paint)
    canvas.drawRect(RectF(left, gridTop + cellH, left + cardW, gridTop + cellH + 1.5f), paint)
    canvas.drawRect(RectF(left + cellW, gridTop, left + cellW + 1.5f, bottom), paint)

    val items = listOf(
      Triple(0, 0, Pair(s1v, s1l)),
      Triple(1, 0, Pair(s2v, s2l)),
      Triple(0, 1, Pair(s3v, s3l)),
      Triple(1, 1, Pair(s4v, s4l))
    )
    for ((col, row, pair) in items) {
      val cx = left + col * cellW + cellW / 2f
      val cy = gridTop + row * cellH
      paint.textAlign = Paint.Align.CENTER
      paint.color = navy
      paint.textSize = 19f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText(pair.first, cx, cy + 25f, paint)
      paint.color = Color.parseColor("#64748B")
      paint.textSize = 10f
      canvas.drawText(pair.second, cx, cy + 41f, paint)
    }
    paint.textAlign = Paint.Align.LEFT

    // Outer Royal Navy border
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 3f
    paint.color = navy
    canvas.drawRoundRect(rect, 14f, 14f, paint)
    paint.style = Paint.Style.FILL
  }

  private fun drawInningsBreakCard(canvas: Canvas, ib: JSONObject) {
    val navy = Color.parseColor("#07193B")
    val crimson = Color.parseColor("#D91E36")
    val sky = Color.parseColor("#7DD3FC")
    val gold = Color.parseColor("#FFCC00")
    val muted = Color.parseColor("#64748B")
    val rowLine = Color.parseColor("#E2E8F0")

    val cardW = 1080f
    val cardH = 490f
    val l = (WIDTH - cardW) / 2f
    val t = 96f
    val rect = RectF(l, t, l + cardW, t + cardH)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)

    // Subtle dark backdrop tint behind full scorecard
    paint.color = Color.argb(110, 4, 9, 20)
    canvas.drawRect(RectF(0f, 0f, WIDTH.toFloat(), HEIGHT.toFloat()), paint)

    // White rounded card body
    paint.color = Color.WHITE
    canvas.drawRoundRect(rect, 14f, 14f, paint)

    // Top crimson rule + Royal Navy header
    paint.color = navy
    canvas.drawRoundRect(RectF(l, t, l + cardW, t + 92f), 14f, 14f, paint)
    canvas.drawRect(RectF(l, t + 46f, l + cardW, t + 92f), paint)
    paint.color = crimson
    canvas.drawRoundRect(RectF(l, t, l + cardW, t + 10f), 10f, 10f, paint)
    canvas.drawRect(RectF(l, t + 5f, l + cardW, t + 10f), paint)

    val batTeam = ib.optString("battingTeam", "TEAM").uppercase()
    val batShort = ib.optString("battingShort", batTeam.take(3))
    val batLogo = ib.optString("battingLogo", "")
    val oppTeam = ib.optString("bowlingTeam", "OPPONENT").uppercase()
    val scoreText = ib.optString("score", "0-0")
    val oversText = ib.optString("overs", "0.0")
    val targetText = ib.optString("target", "0")
    val totalBalls = ib.optString("totalBalls", "0")
    val extrasText = ib.optString("extras", "0")
    val crrText = ib.optString("crr", "0.00")
    val rrrText = ib.optString("rrr", "0.00")

    // Team circular badge with crimson ring
    drawCircularBadge(canvas, l + 46f, t + 50f, 26f, batLogo, batShort, "#FFFFFF", "#07193B")
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 3f
    paint.color = crimson
    canvas.drawCircle(l + 46f, t + 50f, 26f, paint)
    paint.style = Paint.Style.FILL

    paint.color = sky
    paint.textSize = 13f
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    canvas.drawText("INNINGS BREAK  •  1ST INNINGS", l + 88f, t + 36f, paint)

    paint.color = Color.WHITE
    paint.textSize = 30f
    canvas.drawText(batTeam.take(18), l + 88f, t + 72f, paint)
    val batWidth = paint.measureText(batTeam.take(18) + " ")
    paint.color = gold
    canvas.drawText(scoreText, l + 88f + batWidth, t + 72f, paint)
    val scWidth = paint.measureText("$scoreText ")
    paint.color = Color.argb(200, 255, 255, 255)
    paint.textSize = 18f
    canvas.drawText("($oversText ov)", l + 88f + batWidth + scWidth, t + 70f, paint)

    // Right target equation
    paint.textAlign = Paint.Align.RIGHT
    paint.color = Color.parseColor("#CBD5E1")
    paint.textSize = 12f
    canvas.drawText("${oppTeam.take(14)} NEED", l + cardW - 28f, t + 36f, paint)
    paint.color = gold
    paint.textSize = 32f
    canvas.drawText(targetText, l + cardW - 102f, t + 72f, paint)
    paint.color = Color.WHITE
    paint.textSize = 15f
    canvas.drawText("OFF $totalBalls", l + cardW - 28f, t + 70f, paint)
    paint.textAlign = Paint.Align.LEFT

    // Two-column split divider
    val splitX = l + cardW * 0.58f
    val bodyTop = t + 92f
    val footTop = t + cardH - 50f
    paint.color = rowLine
    canvas.drawRect(RectF(splitX, bodyTop + 12f, splitX + 1.5f, footTop - 10f), paint)

    // === LEFT COLUMN: BATTING ===
    val bL = l + 24f
    val bR = splitX - 24f
    paint.color = muted
    paint.textSize = 13f
    canvas.drawText("BATTING", bL, bodyTop + 34f, paint)
    paint.textAlign = Paint.Align.RIGHT
    canvas.drawText("R", bR - 180f, bodyTop + 34f, paint)
    canvas.drawText("B", bR - 135f, bodyTop + 34f, paint)
    canvas.drawText("4S", bR - 92f, bodyTop + 34f, paint)
    canvas.drawText("6S", bR - 50f, bodyTop + 34f, paint)
    canvas.drawText("SR", bR, bodyTop + 34f, paint)
    paint.textAlign = Paint.Align.LEFT
    paint.color = navy
    canvas.drawRect(RectF(bL, bodyTop + 44f, bR, bodyTop + 46.5f), paint)

    val batters = ib.optJSONArray("batters")
    var rowY = bodyTop + 48f
    val maxBatRows = minOf(batters?.length() ?: 0, 5)
    for (i in 0 until maxBatRows) {
      val b = batters!!.optJSONObject(i) ?: continue
      paint.color = navy
      paint.textSize = 16f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText(b.optString("name", "Batter").take(22), bL, rowY + 24f, paint)
      paint.color = muted
      paint.textSize = 12f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.NORMAL)
      canvas.drawText(b.optString("dism", "not out").take(30), bL, rowY + 42f, paint)
      paint.color = navy
      paint.textSize = 16f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      paint.textAlign = Paint.Align.RIGHT
      canvas.drawText(b.optString("r", "0"), bR - 180f, rowY + 30f, paint)
      canvas.drawText(b.optString("b", "0"), bR - 135f, rowY + 30f, paint)
      canvas.drawText(b.optString("fours", "0"), bR - 92f, rowY + 30f, paint)
      canvas.drawText(b.optString("sixes", "0"), bR - 50f, rowY + 30f, paint)
      canvas.drawText(b.optString("sr", "0.0"), bR, rowY + 30f, paint)
      paint.textAlign = Paint.Align.LEFT
      paint.color = Color.parseColor("#F1F5F9")
      canvas.drawRect(RectF(bL, rowY + 54f, bR, rowY + 55.5f), paint)
      rowY += 56f
    }

    // === RIGHT COLUMN: BOWLING ===
    val bwL = splitX + 24f
    val bwR = l + cardW - 24f
    paint.color = muted
    paint.textSize = 13f
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    canvas.drawText("BOWLING", bwL, bodyTop + 34f, paint)
    paint.textAlign = Paint.Align.RIGHT
    canvas.drawText("O", bwR - 150f, bodyTop + 34f, paint)
    canvas.drawText("R", bwR - 102f, bodyTop + 34f, paint)
    canvas.drawText("W", bwR - 58f, bodyTop + 34f, paint)
    canvas.drawText("ECON", bwR, bodyTop + 34f, paint)
    paint.textAlign = Paint.Align.LEFT
    paint.color = navy
    canvas.drawRect(RectF(bwL, bodyTop + 44f, bwR, bodyTop + 46.5f), paint)

    val bowlers = ib.optJSONArray("bowlers")
    rowY = bodyTop + 48f
    val maxBowlRows = minOf(bowlers?.length() ?: 0, 5)
    for (i in 0 until maxBowlRows) {
      val bw = bowlers!!.optJSONObject(i) ?: continue
      paint.color = navy
      paint.textSize = 16f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText(bw.optString("name", "Bowler").take(18), bwL, rowY + 32f, paint)
      paint.textAlign = Paint.Align.RIGHT
      canvas.drawText(bw.optString("o", "0.0"), bwR - 150f, rowY + 32f, paint)
      canvas.drawText(bw.optString("r", "0"), bwR - 102f, rowY + 32f, paint)
      paint.color = crimson
      canvas.drawText(bw.optString("w", "0"), bwR - 58f, rowY + 32f, paint)
      paint.color = navy
      canvas.drawText(bw.optString("econ", "0.00"), bwR, rowY + 32f, paint)
      paint.textAlign = Paint.Align.LEFT
      paint.color = Color.parseColor("#F1F5F9")
      canvas.drawRect(RectF(bwL, rowY + 54f, bwR, rowY + 55.5f), paint)
      rowY += 56f
    }

    // Footer bar
    paint.color = Color.parseColor("#F1F5F9")
    canvas.drawRoundRect(RectF(l, footTop, l + cardW, t + cardH), 14f, 14f, paint)
    canvas.drawRect(RectF(l, footTop, l + cardW, footTop + 20f), paint)
    paint.color = Color.parseColor("#CBD5E1")
    canvas.drawRect(RectF(l, footTop, l + cardW, footTop + 1.5f), paint)

    paint.color = navy
    paint.textSize = 14f
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    canvas.drawText("Extras: $extrasText", l + 24f, footTop + 31f, paint)
    paint.textAlign = Paint.Align.CENTER
    canvas.drawText("CRR: $crrText  •  Required RR: $rrrText", WIDTH / 2f, footTop + 31f, paint)
    paint.textAlign = Paint.Align.RIGHT
    canvas.drawText("Powered by ScoreVerse", l + cardW - 24f, footTop + 31f, paint)
    paint.textAlign = Paint.Align.LEFT

    // Outer navy hairline border
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 2.5f
    paint.color = navy
    canvas.drawRoundRect(rect, 14f, 14f, paint)
    paint.style = Paint.Style.FILL
  }

  private fun drawSocialPromoPill(canvas: Canvas, paint: Paint, left: Float, top: Float, right: Float) {
    val bottom = top + 28f
    val rect = RectF(left, top, right, bottom)
    paint.color = Color.argb(215, 7, 25, 59)
    canvas.drawRoundRect(rect, 14f, 14f, paint)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 1.2f
    paint.color = Color.argb(120, 255, 204, 0)
    canvas.drawRoundRect(rect, 14f, 14f, paint)
    paint.style = Paint.Style.FILL

    val cy = (top + bottom) / 2f
    // Tiny YouTube red badge + white play triangle
    val ytRect = RectF(left + 10f, cy - 6.5f, left + 28f, cy + 6.5f)
    paint.color = Color.parseColor("#FF0000")
    canvas.drawRoundRect(ytRect, 3.5f, 3.5f, paint)
    val playPath = android.graphics.Path().apply {
      moveTo(left + 16.5f, cy - 3.6f)
      lineTo(left + 23f, cy)
      lineTo(left + 16.5f, cy + 3.6f)
      close()
    }
    paint.color = Color.WHITE
    canvas.drawPath(playPath, paint)

    paint.textSize = 11.5f
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    paint.textAlign = Paint.Align.LEFT
    canvas.drawText("Subscribe", left + 33f, cy + 4f, paint)

    // Separator dot
    paint.color = Color.parseColor("#FFCC00")
    canvas.drawCircle(left + 99f, cy, 2f, paint)

    // Tiny Instagram icon (magenta rounded square + white ring)
    val igRect = RectF(left + 108f, cy - 6.5f, left + 121f, cy + 6.5f)
    paint.color = Color.parseColor("#E1306C")
    canvas.drawRoundRect(igRect, 3.5f, 3.5f, paint)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 1.3f
    paint.color = Color.WHITE
    canvas.drawCircle(left + 114.5f, cy, 3.2f, paint)
    paint.style = Paint.Style.FILL
    canvas.drawCircle(left + 118.2f, cy - 3.3f, 0.9f, paint)

    paint.color = Color.WHITE
    paint.textSize = 11.5f
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    canvas.drawText("@scoreverse.in", left + 126f, cy + 4f, paint)
  }

  private fun renderAuctionOverlayBitmap(data: JSONObject): Bitmap {
    val bmp = Bitmap.createBitmap(WIDTH, HEIGHT, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bmp)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)

    val navy = Color.parseColor("#07193B")
    val navyLight = Color.parseColor("#0F2957")
    val white = Color.WHITE
    val gold = Color.parseColor("#FFCC00")
    val crimson = Color.parseColor("#D91E36")
    val emerald = Color.parseColor("#16A34A")
    val amber = Color.parseColor("#D97706")
    val slate = Color.parseColor("#94A3B8")
    val darkText = Color.parseColor("#0F172A")

    val tournamentName = data.optString("tournamentName", "LIVE AUCTION").uppercase().take(28)
    val setName = data.optString("setName", "").uppercase().take(22)
    val totalSold = data.optInt("totalSold", 0)
    val totalUnsold = data.optInt("totalUnsold", 0)
    val totalSkipped = data.optInt("totalSkipped", 0)
    val totalUpcoming = data.optInt("totalUpcoming", 0)
    val prevBidText = data.optString("prevBidText", "").take(28)
    val watermark = data.optString("watermark", "Powered by ScoreVerse")

    val playerObj = data.optJSONObject("player")
    val playerName = playerObj?.optString("name", "")?.take(26) ?: ""
    val playerRole = playerObj?.optString("role", "")?.uppercase()?.take(18) ?: ""
    val playerStyle = playerObj?.optString("style", "")?.take(28) ?: ""
    val playerPhoto = playerObj?.optString("photo", "") ?: ""
    val basePrice = playerObj?.optInt("basePrice", 0) ?: 0
    val highestBid = data.optInt("highestBid", 0)
    val leadingTeam = data.optString("leadingTeam", "").uppercase().take(18)
    val leadingTeamShort = data.optString("leadingTeamShort", "").uppercase().take(5)
    val leadingTeamLogo = data.optString("leadingTeamLogo", "")
    val statsLine = playerObj?.optString("statsLine", "")?.take(46) ?: ""

    val teamsArray = data.optJSONArray("teams")
    val bidTrail = data.optString("bidTrail", "").take(64)
    val eventType = data.optString("eventType", "").uppercase() // SOLD | UNSOLD | SKIPPED | COMPLETED
    val eventTitle = data.optString("eventTitle", "").take(34)
    val eventSub = data.optString("eventSub", "").take(44)

    // Pre-fetch logos asynchronously without blocking frame render
    if (playerPhoto.isNotEmpty()) fetchLogoIfNeeded(playerPhoto)
    if (leadingTeamLogo.isNotEmpty()) fetchLogoIfNeeded(leadingTeamLogo)

    // 1. Top-right ScoreVerse watermark pill (compact)
    if (watermark.isNotEmpty()) {
      val pillRect = RectF(1010f, 16f, 1260f, 52f)
      paint.color = Color.argb(215, 7, 25, 59)
      canvas.drawRoundRect(pillRect, 18f, 18f, paint)
      paint.style = Paint.Style.STROKE
      paint.strokeWidth = 1.2f
      paint.color = Color.argb(140, 255, 204, 0)
      canvas.drawRoundRect(pillRect, 18f, 18f, paint)
      paint.style = Paint.Style.FILL

      val appIcon = scoreVerseLogoBmp ?: try {
        val drawable = ContextCompat.getDrawable(reactContext, R.mipmap.ic_launcher_round)
          ?: ContextCompat.getDrawable(reactContext, R.mipmap.ic_launcher)
        if (drawable != null) {
          val bmpOut = Bitmap.createBitmap(26, 26, Bitmap.Config.ARGB_8888)
          val cOut = Canvas(bmpOut)
          drawable.setBounds(0, 0, 26, 26)
          drawable.draw(cOut)
          scoreVerseLogoBmp = bmpOut
          bmpOut
        } else null
      } catch (_: Throwable) { null }
      if (appIcon != null) {
        val iconDest = RectF(1019f, 21f, 1045f, 47f)
        canvas.drawBitmap(appIcon, null, iconDest, paint)
      }
      paint.color = white
      paint.textSize = 14f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      paint.textAlign = Paint.Align.LEFT
      canvas.drawText(watermark, 1052f, 39f, paint)
      drawSocialPromoPill(canvas, paint, 1010f, 58f, 1260f)
    }

    // 2. Top-left Compact Auction Header + SOLD / UNSOLD / SKIPPED / UPCOMING pills
    val hdrRect = RectF(20f, 16f, 650f, 58f)
    paint.color = Color.argb(228, 7, 25, 59)
    canvas.drawRoundRect(hdrRect, 10f, 10f, paint)
    paint.color = gold
    canvas.drawRoundRect(RectF(20f, 16f, 26f, 58f), 3f, 3f, paint)

    paint.color = crimson
    canvas.drawCircle(42f, 37f, 5f, paint)
    paint.color = white
    paint.textSize = 15f
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    paint.textAlign = Paint.Align.LEFT
    canvas.drawText(tournamentName.take(20), 54f, 34f, paint)
    paint.color = slate
    paint.textSize = 10f
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.NORMAL)
    canvas.drawText(if (setName.isNotEmpty()) setName else "LIVE AUCTION", 54f, 48f, paint)

    fun drawCountPill(x: Float, label: String, count: Int, bg: Int) {
      val r = RectF(x, 22f, x + 70f, 52f)
      paint.color = bg
      canvas.drawRoundRect(r, 7f, 7f, paint)
      paint.color = white
      paint.textSize = 13f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      paint.textAlign = Paint.Align.CENTER
      canvas.drawText(count.toString(), r.centerX(), 37f, paint)
      paint.textSize = 7.5f
      canvas.drawText(label, r.centerX(), 47f, paint)
      paint.textAlign = Paint.Align.LEFT
    }
    drawCountPill(338f, "SOLD", totalSold, emerald)
    drawCountPill(414f, "UNSOLD", totalUnsold, crimson)
    drawCountPill(490f, "SKIPPED", totalSkipped, amber)
    drawCountPill(566f, "UPCOMING", totalUpcoming, Color.parseColor("#2563EB"))

    // 3. MINIMAL LEFT-SIDE PLAYER CARD (Compact 236x326 so video breathes!)
    if (playerName.isNotEmpty()) {
      val cardLeft = 20f
      val cardTop = 68f
      val cardRight = 256f
      val cardBottom = 398f
      val cardW = cardRight - cardLeft
      val cardCenterX = (cardLeft + cardRight) / 2f

      val pCardRect = RectF(cardLeft, cardTop, cardRight, cardBottom)
      paint.color = Color.argb(228, 7, 25, 59)
      canvas.drawRoundRect(pCardRect, 14f, 14f, paint)
      paint.style = Paint.Style.STROKE
      paint.strokeWidth = 1.6f
      paint.color = Color.argb(190, 255, 204, 0)
      canvas.drawRoundRect(pCardRect, 14f, 14f, paint)
      paint.style = Paint.Style.FILL

      // Compact Gold header strip
      val topStrip = RectF(cardLeft, cardTop, cardRight, cardTop + 26f)
      paint.color = gold
      canvas.drawRoundRect(topStrip, 14f, 14f, paint)
      canvas.drawRect(RectF(cardLeft, cardTop + 14f, cardRight, cardTop + 26f), paint)
      paint.color = navy
      paint.textSize = 11f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      paint.textAlign = Paint.Align.CENTER
      canvas.drawText(if (playerRole.isNotEmpty()) playerRole else "ON THE BLOCK", cardCenterX, cardTop + 17f, paint)

      // Compact Portrait Photo (92x92)
      val photoSize = 92f
      val photoLeft = cardCenterX - photoSize / 2f
      val photoTop = cardTop + 36f
      val photoRect = RectF(photoLeft, photoTop, photoLeft + photoSize, photoTop + photoSize)
      val photoBmp = if (playerPhoto.isNotEmpty()) logoCache[playerPhoto] else null
      if (photoBmp != null) {
        val clipPath = android.graphics.Path().apply {
          addRoundRect(photoRect, 12f, 12f, android.graphics.Path.Direction.CW)
        }
        canvas.save()
        canvas.clipPath(clipPath)
        val scale = maxOf(photoSize / photoBmp.width.toFloat(), photoSize / photoBmp.height.toFloat())
        val dw = photoBmp.width * scale
        val dh = photoBmp.height * scale
        val dst = RectF(
          cardCenterX - dw / 2f,
          photoTop + photoSize / 2f - dh / 2f,
          cardCenterX + dw / 2f,
          photoTop + photoSize / 2f + dh / 2f
        )
        canvas.drawBitmap(photoBmp, null, dst, paint)
        canvas.restore()
      } else {
        paint.color = navyLight
        canvas.drawRoundRect(photoRect, 12f, 12f, paint)
        paint.color = gold
        paint.textSize = 32f
        paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        canvas.drawText(playerName.take(2).uppercase(), cardCenterX, photoTop + 56f, paint)
      }
      paint.style = Paint.Style.STROKE
      paint.strokeWidth = 2f
      paint.color = gold
      canvas.drawRoundRect(photoRect, 12f, 12f, paint)
      paint.style = Paint.Style.FILL

      // Player Name & Style
      paint.color = white
      paint.textSize = 18f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText(playerName.take(18), cardCenterX, photoTop + photoSize + 22f, paint)

      if (playerStyle.isNotEmpty()) {
        paint.color = Color.parseColor("#CBD5E1")
        paint.textSize = 9.5f
        paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.NORMAL)
        canvas.drawText(playerStyle.take(30), cardCenterX, photoTop + photoSize + 36f, paint)
      }

      // Compact 2x3 Career Stats Grid
      val statsObj = playerObj?.optJSONObject("stats")
      val matVal = statsObj?.optString("matches", "0") ?: "0"
      val runVal = statsObj?.optString("runs", "0") ?: "0"
      val srVal = statsObj?.optString("sr", "-") ?: "-"
      val avgVal = statsObj?.optString("avg", "-") ?: "-"
      val wktVal = statsObj?.optString("wickets", "0") ?: "0"
      val ecoVal = statsObj?.optString("economy", "-") ?: "-"

      val statLabels = arrayOf("MAT", "RUNS", "SR", "AVG", "WKTS", "ECON")
      val statValues = arrayOf(matVal, runVal, srVal, avgVal, wktVal, ecoVal)
      val gridTop = photoTop + photoSize + 48f
      val cellGap = 5f
      val gridPad = 10f
      val cellW = (cardW - gridPad * 2 - cellGap * 2) / 3f
      val cellH = 38f

      for (idx in 0 until 6) {
        val r = idx / 3
        val c = idx % 3
        val cxLeft = cardLeft + gridPad + c * (cellW + cellGap)
        val cyTop = gridTop + r * (cellH + cellGap)
        val cellRect = RectF(cxLeft, cyTop, cxLeft + cellW, cyTop + cellH)
        paint.color = Color.argb(185, 15, 41, 87)
        canvas.drawRoundRect(cellRect, 6f, 6f, paint)
        paint.color = slate
        paint.textSize = 8.5f
        paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        canvas.drawText(statLabels[idx], cellRect.centerX(), cyTop + 13f, paint)
        paint.color = white
        paint.textSize = 14f
        canvas.drawText(statValues[idx], cellRect.centerX(), cyTop + 30f, paint)
      }

      // Base Price Footer Pill
      val footerRect = RectF(cardLeft + 10f, cardBottom - 34f, cardRight - 10f, cardBottom - 10f)
      paint.color = Color.argb(42, 255, 204, 0)
      canvas.drawRoundRect(footerRect, 7f, 7f, paint)
      paint.color = gold
      paint.textSize = 12f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText("BASE: $basePrice PTS", cardCenterX, footerRect.centerY() + 4f, paint)
      paint.textAlign = Paint.Align.LEFT
    }

    // 4. Compact Team Purse Strip (y = 576..618)
    if (teamsArray != null && teamsArray.length() > 0) {
      val maxTeams = minOf(teamsArray.length(), 8)
      val stripTop = 576f
      val stripBottom = 618f
      val gap = 7f
      val totalW = WIDTH - 40f
      val cardW = (totalW - gap * (maxTeams - 1)) / maxTeams

      for (i in 0 until maxTeams) {
        val t = teamsArray.optJSONObject(i) ?: continue
        val shortName = t.optString("shortName", "TM").uppercase().take(6)
        val remaining = t.optInt("remaining", 0)
        val squad = t.optInt("squad", 0)
        val maxSquad = t.optInt("maxSquad", 15)
        val isLeading = t.optBoolean("isLeading", false)

        val left = 20f + i * (cardW + gap)
        val rect = RectF(left, stripTop, left + cardW, stripBottom)
        val teamLogoUrl = t.optString("logo", "")
        if (teamLogoUrl.isNotEmpty()) fetchLogoIfNeeded(teamLogoUrl)

        paint.color = if (isLeading) gold else Color.argb(225, 7, 25, 59)
        canvas.drawRoundRect(rect, 8f, 8f, paint)
        if (!isLeading) {
          paint.style = Paint.Style.STROKE
          paint.strokeWidth = 1f
          paint.color = Color.argb(85, 255, 255, 255)
          canvas.drawRoundRect(rect, 8f, 8f, paint)
          paint.style = Paint.Style.FILL
        }

        val showLogo = cardW >= 150f
        if (showLogo) {
          drawCircularBadge(
            canvas,
            left + 22f,
            (stripTop + stripBottom) / 2f,
            14f,
            teamLogoUrl,
            shortName.take(2),
            if (isLeading) "#07193B" else "#FFCC00",
            if (isLeading) "#FFFFFF" else "#07193B"
          )
        }
        val textCenterX = if (showLogo) left + 40f + (cardW - 44f) / 2f else rect.centerX()

        paint.textAlign = Paint.Align.CENTER
        paint.color = if (isLeading) navy else white
        paint.textSize = 11.5f
        paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        canvas.drawText(shortName, textCenterX, stripTop + 15f, paint)

        paint.color = if (isLeading) darkText else gold
        paint.textSize = 12.5f
        canvas.drawText("${remaining} PTS", textCenterX, stripTop + 29f, paint)

        paint.color = if (isLeading) navyLight else slate
        paint.textSize = 8.5f
        paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.NORMAL)
        canvas.drawText("SQ $squad/$maxSquad", textCenterX, stripTop + 39f, paint)
      }
      paint.textAlign = Paint.Align.LEFT
    }

    // 5. Sleek Minimal Bottom Bidding Ribbon (y = 626..704, height 78px)
    val barRect = RectF(20f, 626f, 1260f, 704f)
    paint.color = white
    canvas.drawRoundRect(barRect, 12f, 12f, paint)

    val leftRect = RectF(20f, 626f, 610f, 704f)
    paint.color = navy
    canvas.drawRoundRect(leftRect, 12f, 12f, paint)
    canvas.drawRect(RectF(590f, 626f, 610f, 704f), paint)

    if (playerName.isNotEmpty()) {
      paint.color = gold
      paint.textSize = 10.5f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText("LIVE BIDDING TRAIL", 40f, 648f, paint)

      paint.color = white
      paint.textSize = 19f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText(if (bidTrail.isNotEmpty()) bidTrail else "OPENING AT $basePrice PTS", 40f, 675f, paint)

      paint.color = Color.parseColor("#CBD5E1")
      paint.textSize = 10.5f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.NORMAL)
      val subLine = if (setName.isNotEmpty()) "$setName • $playerName" else playerName
      canvas.drawText(subLine.take(44), 40f, 694f, paint)
    } else {
      paint.color = gold
      paint.textSize = 20f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText("WAITING FOR NEXT PLAYER...", 40f, 672f, paint)
    }

    // Center-right: Current Highest Bid + Previous Bid
    val bidBg = RectF(624f, 634f, 996f, 696f)
    paint.color = if (highestBid > 0) Color.parseColor("#EFF6FF") else Color.parseColor("#F1F5F9")
    canvas.drawRoundRect(bidBg, 9f, 9f, paint)
    paint.color = if (highestBid > 0) crimson else slate
    paint.textSize = 9.5f
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    canvas.drawText(if (highestBid > 0) "CURRENT HIGHEST BID" else "OPENING BID", 640f, 650f, paint)

    paint.color = navy
    paint.textSize = 30f
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    canvas.drawText(if (highestBid > 0) "$highestBid PTS" else "$basePrice PTS", 640f, 680f, paint)

    if (prevBidText.isNotEmpty()) {
      paint.color = Color.parseColor("#475569")
      paint.textSize = 10.5f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText("PREV: $prevBidText", 640f, 692f, paint)
    }

    // Far-right: Leading Team Badge (with circular logo + fallback!)
    val teamRect = RectF(1008f, 634f, 1248f, 696f)
    paint.color = if (leadingTeam.isNotEmpty()) gold else Color.parseColor("#E2E8F0")
    canvas.drawRoundRect(teamRect, 9f, 9f, paint)

    if (leadingTeam.isNotEmpty()) {
      drawCircularBadge(
        canvas,
        1044f,
        665f,
        22f,
        leadingTeamLogo,
        leadingTeamShort.ifEmpty { leadingTeam.take(2) },
        "#07193B",
        "#FFFFFF"
      )
      paint.color = navy
      paint.textSize = 9.5f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText("LEADING TEAM", 1076f, 653f, paint)
      paint.textSize = 17f
      canvas.drawText(leadingTeam.take(12), 1076f, 674f, paint)
      if (leadingTeamShort.isNotEmpty()) {
        paint.color = navyLight
        paint.textSize = 10f
        canvas.drawText(leadingTeamShort, 1076f, 689f, paint)
      }
    } else {
      paint.color = Color.parseColor("#64748B")
      paint.textSize = 14f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      paint.textAlign = Paint.Align.CENTER
      canvas.drawText("NO BIDS YET", teamRect.centerX(), 670f, paint)
      paint.textAlign = Paint.Align.LEFT
    }

    // Crisp outer border
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 2f
    paint.color = navy
    canvas.drawRoundRect(barRect, 14f, 14f, paint)
    paint.style = Paint.Style.FILL

    // 5. Event Flash Banner (SOLD! / UNSOLD / SKIPPED / COMPLETED)
    if (eventType.isNotEmpty() && eventTitle.isNotEmpty()) {
      val bannerColor = when (eventType) {
        "SOLD" -> emerald
        "UNSOLD" -> crimson
        "SKIPPED" -> amber
        "COMPLETED" -> navy
        else -> gold
      }
      val banRect = RectF(260f, 340f, 1020f, 474f)
      paint.color = bannerColor
      canvas.drawRoundRect(banRect, 18f, 18f, paint)
      paint.style = Paint.Style.STROKE
      paint.strokeWidth = 4f
      paint.color = gold
      canvas.drawRoundRect(banRect, 18f, 18f, paint)
      paint.style = Paint.Style.FILL

      paint.textAlign = Paint.Align.CENTER
      paint.color = gold
      paint.textSize = 20f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText(
        when (eventType) {
          "SOLD" -> "★  SOLD!  ★"
          "UNSOLD" -> "UNSOLD"
          "SKIPPED" -> "SKIPPED"
          "COMPLETED" -> "★  AUCTION COMPLETE  ★"
          else -> eventType
        },
        banRect.centerX(),
        376f,
        paint
      )

      paint.color = white
      paint.textSize = 36f
      canvas.drawText(eventTitle, banRect.centerX(), 422f, paint)

      if (eventSub.isNotEmpty()) {
        paint.color = Color.parseColor("#F1F5F9")
        paint.textSize = 20f
        paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.NORMAL)
        canvas.drawText(eventSub, banRect.centerX(), 456f, paint)
      }
      paint.textAlign = Paint.Align.LEFT
    }

    return bmp
  }

  private fun renderScoreOverlayBitmap(data: JSONObject): Bitmap {
    if (data.optString("overlayMode") == "auction") {
      return renderAuctionOverlayBitmap(data)
    }
    val bmp = Bitmap.createBitmap(WIDTH, HEIGHT, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bmp)

    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    val teamCode = data.optString("battingTeam", "TEAM").uppercase().take(6)
    val oppCode = data.optString("bowlingTeam", "OPP").uppercase().take(5)
    val battingLogo = data.optString("battingLogo", "")
    val bowlingLogo = data.optString("bowlingLogo", "")
    val runs = data.optInt("runs", 0)
    val wickets = data.optInt("wickets", 0)
    val overs = data.optString("overs", "0.0")
    val crr = data.optString("crr", "0.00")
    val projectedScore = data.optString("projectedScore", "")
    val target = data.optString("target", "")
    val toWin = data.optString("toWin", "")
    val ballsRemaining = data.optString("ballsRemaining", "")
    val rrr = data.optString("rrr", "")
    val striker = data.optString("striker", "")
    val nonStriker = data.optString("nonStriker", "")
    val bowler = data.optString("bowler", "")
    val ballsCsv = data.optString("balls", "")
    val watermark = data.optString("watermark", "Powered by ScoreVerse")
    val popupType = data.optString("popupType", "")
    val popupTitle = data.optString("popupTitle", "")
    val popupSub = data.optString("popupSub", "")
    val popupColor = data.optString("popupColor", "#FFCC00")
    val cardsArray = data.optJSONArray("cards")

    // Top-right subtle ScoreVerse watermark pill with circular ScoreVerse logo
    if (watermark.isNotEmpty()) {
      val pillLeft = 970f
      val pillTop = 22f
      val pillRight = 1254f
      val pillBottom = 64f
      paint.color = Color.argb(195, 10, 14, 22)
      canvas.drawRoundRect(RectF(pillLeft, pillTop, pillRight, pillBottom), 21f, 21f, paint)
      paint.style = Paint.Style.STROKE
      paint.strokeWidth = 1.5f
      paint.color = Color.argb(110, 255, 204, 0)
      canvas.drawRoundRect(RectF(pillLeft, pillTop, pillRight, pillBottom), 21f, 21f, paint)
      paint.style = Paint.Style.FILL

      val logoBmp = scoreVerseLogoBmp ?: try {
        val drawable = ContextCompat.getDrawable(reactContext, R.mipmap.ic_launcher_round)
          ?: ContextCompat.getDrawable(reactContext, R.mipmap.ic_launcher)
        if (drawable != null) {
          val bmpOut = Bitmap.createBitmap(32, 32, Bitmap.Config.ARGB_8888)
          val cOut = Canvas(bmpOut)
          drawable.setBounds(0, 0, 32, 32)
          drawable.draw(cOut)
          scoreVerseLogoBmp = bmpOut
          bmpOut
        } else null
      } catch (_: Throwable) { null }

      val cxLogo = pillLeft + 24f
      val cyLogo = (pillTop + pillBottom) / 2f
      if (logoBmp != null) {
        val shader = BitmapShader(logoBmp, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
        paint.shader = shader
        canvas.save()
        canvas.translate(cxLogo - 15f, cyLogo - 15f)
        canvas.drawCircle(15f, 15f, 15f, paint)
        canvas.restore()
        paint.shader = null
      } else {
        paint.color = Color.parseColor("#FFCC00")
        canvas.drawCircle(cxLogo, cyLogo, 7f, paint)
      }

      paint.color = Color.WHITE
      paint.textSize = 18f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText(watermark, pillLeft + 46f, 50f, paint)
      drawSocialPromoPill(canvas, paint, 1004f, 70f, 1254f)
    }

    // Sky Sports style Championship Winner Banner: "CONGRATULATIONS {WINNER TEAM NAME}" (6s)
    if (popupType == "WINNER" && popupSub.isNotEmpty()) {
      val navy = Color.parseColor("#07193B")
      val crimson = Color.parseColor("#D91E36")
      val w = 700f
      val h = 132f
      val l = (WIDTH - w) / 2f
      val t = 258f
      val rect = RectF(l, t, l + w, t + h)

      paint.color = Color.WHITE
      canvas.drawRect(rect, paint)
      // Crimson top bar
      paint.color = crimson
      canvas.drawRect(RectF(l, t, l + w, t + 10f), paint)
      // Navy outer border
      paint.style = Paint.Style.STROKE
      paint.strokeWidth = 4f
      paint.color = navy
      canvas.drawRect(rect, paint)
      paint.style = Paint.Style.FILL

      paint.color = navy
      paint.textAlign = Paint.Align.CENTER
      paint.textSize = 16f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText(
        if (popupTitle.isNotEmpty()) popupTitle else "CONGRATULATIONS",
        WIDTH / 2f,
        t + 44f,
        paint
      )

      val teamText = popupSub.uppercase().take(30)
      paint.textSize = when {
        teamText.length > 22 -> 30f
        teamText.length > 15 -> 38f
        else -> 44f
      }
      canvas.drawText(teamText, WIDTH / 2f, t + 92f, paint)

      paint.color = crimson
      paint.textSize = 12f
      canvas.drawText("MATCH WINNER  •  SCOREVERSE", WIDTH / 2f, t + 116f, paint)
      paint.textAlign = Paint.Align.LEFT
    }

    // Sky Sports Geometric Event Bars for FOUR! / SIX! / WICKET! (clean, zero clutter)
    if (popupType == "CENTER" && popupTitle.isNotEmpty()) {
      val navy = Color.parseColor("#07193B")
      val crimson = Color.parseColor("#D91E36")
      val sky = Color.parseColor("#7DD3FC")
      val emerald = Color.parseColor("#16A34A")
      val isSix = popupTitle.startsWith("SIX", true)
      val isFour = popupTitle.startsWith("FOUR", true)

      val w = 360f
      val h = 104f
      val l = (WIDTH - w) / 2f
      val t = 310f

      val bgColor = when {
        isSix -> navy
        isFour -> Color.WHITE
        else -> crimson
      }
      val leftBarColor = when {
        isSix -> crimson
        isFour -> emerald
        else -> navy
      }
      val bottomBarColor = when {
        isSix -> sky
        isFour -> navy
        else -> Color.WHITE
      }
      val titleColor = when {
        isSix -> sky
        isFour -> navy
        else -> Color.WHITE
      }
      val subColor = when {
        isSix -> Color.WHITE
        isFour -> Color.parseColor("#475569")
        else -> Color.WHITE
      }

      paint.color = bgColor
      canvas.drawRect(RectF(l, t, l + w, t + h), paint)
      // Left bold accent stripe
      paint.color = leftBarColor
      canvas.drawRect(RectF(l, t, l + 12f, t + h), paint)
      // Bottom crisp accent bar
      paint.color = bottomBarColor
      canvas.drawRect(RectF(l, t + h - 5f, l + w, t + h), paint)

      paint.textAlign = Paint.Align.CENTER
      paint.color = titleColor
      paint.textSize = if (isSix || isFour) 46f else 42f
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText(
        popupTitle,
        WIDTH / 2f + 6f,
        if (isSix || isFour) t + 58f else t + 65f,
        paint
      )
      if (isSix || isFour) {
        paint.color = subColor
        paint.textSize = 13f
        canvas.drawText(if (isSix) "MAXIMUM  •  6" else "BOUNDARY  •  4", WIDTH / 2f + 6f, t + 82f, paint)
      }
      paint.textAlign = Paint.Align.LEFT
    }

    // Innings Break Full Scorecard (Sky Sports White + Navy + Crimson)
    val inningsBreakObj = data.optJSONObject("inningsBreak")
    if (inningsBreakObj != null) {
      drawInningsBreakCard(canvas, inningsBreakObj)
      return bmp
    }

    // Portrait Career Cards (Innings Start Openers + Bowler, OR New Batter / New Bowler)
    if (cardsArray != null && cardsArray.length() > 0) {
      var leftX = 24f
      for (i in 0 until cardsArray.length()) {
        val c = cardsArray.optJSONObject(i) ?: continue
        val align = c.optString("align", "left")
        if (align.equals("right", true)) {
          drawPortraitCard(canvas, WIDTH - 224f, 622f, c)
        } else {
          drawPortraitCard(canvas, leftX, 622f, c)
          leftX += 216f
        }
      }
    }

    // === England / Sky Sports Cricket Lower-Third Scorecard (White + Royal Navy + Crimson) ===
    val navy = Color.parseColor("#07193B")
    val navyMid = Color.parseColor("#0F2B5C")
    val crimson = Color.parseColor("#D91E36")
    val sky = Color.parseColor("#7DD3FC")
    val emerald = Color.parseColor("#16A34A")

    // Main Crisp White Ribbon
    paint.color = Color.WHITE
    canvas.drawRect(RectF(0f, 640f, WIDTH.toFloat(), HEIGHT.toFloat()), paint)
    // Crimson Top Accent Rule
    paint.color = crimson
    canvas.drawRect(RectF(0f, 635f, WIDTH.toFloat(), 640f), paint)

    // Block 1: Slanted Royal Navy Score Block
    val scorePath = android.graphics.Path().apply {
      moveTo(0f, 640f)
      lineTo(340f, 640f)
      lineTo(318f, HEIGHT.toFloat())
      lineTo(0f, HEIGHT.toFloat())
      close()
    }
    paint.color = navy
    canvas.drawPath(scorePath, paint)

    drawCircularBadge(canvas, 38f, 680f, 22f, battingLogo, teamCode, "#FFFFFF", "#07193B")
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 2.5f
    paint.color = crimson
    canvas.drawCircle(38f, 680f, 22f, paint)
    paint.style = Paint.Style.FILL

    paint.color = Color.WHITE
    paint.textSize = 20f
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    canvas.drawText(teamCode, 72f, 675f, paint)
    paint.color = Color.argb(215, 255, 255, 255)
    paint.textSize = 15f
    canvas.drawText("$overs ov", 72f, 699f, paint)
    paint.color = Color.WHITE
    paint.textSize = 36f
    canvas.drawText("$runs-$wickets", 174f, 692f, paint)

    // Block 2: Two active batters (crisp navy text on white)
    paint.textSize = 19f
    if (striker.isNotEmpty()) {
      paint.color = crimson
      canvas.drawText("▸", 336f, 671f, paint)
      paint.color = navy
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      canvas.drawText(striker.take(23), 358f, 671f, paint)
    }
    if (nonStriker.isNotEmpty()) {
      paint.color = Color.parseColor("#64748B")
      paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.NORMAL)
      canvas.drawText(nonStriker.take(23), 358f, 703f, paint)
    }

    // Block 3: Diagonal Navy Center Wedge (NEED / PROJ / CRR)
    val midPath = android.graphics.Path().apply {
      moveTo(656f, 640f)
      lineTo(860f, 640f)
      lineTo(840f, HEIGHT.toFloat())
      lineTo(636f, HEIGHT.toFloat())
      close()
    }
    paint.color = navyMid
    canvas.drawPath(midPath, paint)
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    paint.textAlign = Paint.Align.CENTER
    if (target.isNotEmpty() && toWin.isNotEmpty() && ballsRemaining.isNotEmpty()) {
      paint.color = sky
      paint.textSize = 15f
      canvas.drawText("NEED $toWin OFF $ballsRemaining", 748f, 670f, paint)
      paint.color = Color.WHITE
      paint.textSize = 13f
      val subLine = if (rrr.isNotEmpty()) "TGT $target • RRR $rrr" else "TGT $target"
      canvas.drawText(subLine, 748f, 700f, paint)
    } else if (target.isNotEmpty()) {
      paint.color = sky
      paint.textSize = 16f
      canvas.drawText("TGT $target", 748f, 670f, paint)
      paint.color = Color.WHITE
      paint.textSize = 14f
      canvas.drawText("CRR $crr", 748f, 700f, paint)
    } else if (projectedScore.isNotEmpty()) {
      paint.color = sky
      paint.textSize = 15f
      canvas.drawText("PROJ $projectedScore", 748f, 670f, paint)
      paint.color = Color.WHITE
      paint.textSize = 14f
      canvas.drawText("CRR $crr", 748f, 700f, paint)
    } else {
      paint.color = sky
      paint.textSize = 16f
      canvas.drawText("CRR $crr", 748f, 670f, paint)
      paint.color = Color.WHITE
      paint.textSize = 15f
      canvas.drawText("v $oppCode", 748f, 700f, paint)
    }
    paint.textAlign = Paint.Align.LEFT

    // Block 4: Current Bowler & figures + Crisp Sky Sports Over Ball Chips
    paint.color = navy
    paint.textSize = 18f
    paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    if (bowler.isNotEmpty()) {
      canvas.drawText(bowler.take(32), 872f, 669f, paint)
    }
    if (ballsCsv.isNotBlank()) {
      val parts = ballsCsv.split(",").map { it.trim() }.filter { it.isNotEmpty() }
      val maxWidth = 366f // 872..1238
      val count = parts.size
      val stride = if (count > 0) minOf(34f, maxWidth / count) else 34f
      val bubbleSize = maxOf(18f, minOf(28f, stride - 4f))
      val ballTextSize = if (bubbleSize >= 24f) 11.5f else 9.5f
      var bx = 872f
      for (trimmed in parts) {
        val bg = when {
          trimmed.equals("W", true) -> crimson
          trimmed == "6" -> navy
          trimmed == "4" -> emerald
          trimmed.contains("wd", true) -> Color.parseColor("#FF8F00")
          trimmed.contains("nb", true) -> Color.parseColor("#EF4444")
          else -> Color.parseColor("#E2E8F0")
        }
        val fg = when {
          trimmed == "6" -> sky
          trimmed.equals("W", true) || trimmed == "4" || trimmed.contains("wd", true) || trimmed.contains("nb", true) -> Color.WHITE
          else -> navy
        }
        val byTop = 680f + (28f - bubbleSize) / 2f
        paint.color = bg
        canvas.drawRoundRect(RectF(bx, byTop, bx + bubbleSize, byTop + bubbleSize), bubbleSize / 2f, bubbleSize / 2f, paint)
        paint.color = fg
        paint.textSize = ballTextSize
        paint.textAlign = Paint.Align.CENTER
        canvas.drawText(trimmed.take(3), bx + bubbleSize / 2f, byTop + bubbleSize / 2f + ballTextSize * 0.36f, paint)
        paint.textAlign = Paint.Align.LEFT
        bx += stride
      }
    }

    return bmp
  }

  // Required for NativeEventEmitter compatibility
  @ReactMethod
  fun addListener(eventName: String) {}

  @ReactMethod
  fun removeListeners(count: Int) {}

  // ConnectChecker callbacks
  override fun onConnectionStarted(url: String) {
    emitEvent("connecting", url)
  }

  override fun onConnectionSuccess() {
    reconnectAttempts = 0
    isReconnectingScheduled = false
    startStallWatchdog()
    emitEvent("connected", "Live on YouTube!")
  }

  private fun scheduleAdaptiveReconnect(delayOverrideMs: Long? = null, forceReset: Boolean = false) {
    if (isManuallyStopped || isReconnectingScheduled || isRebuilding) return
    val url = activeUrl ?: return
    isReconnectingScheduled = true
    reconnectAttempts = minOf(reconnectAttempts + 1, 6)
    val delayMs = delayOverrideMs ?: minOf(1500L * reconnectAttempts, 5000L)
    // Start reconnect at a safer lower bitrate so a weak network immediately locks back on!
    currentTargetBitrate = maxOf(MIN_VIDEO_BITRATE, minOf(currentTargetBitrate, RECONNECT_SAFE_BITRATE))
    emitEvent("reconnecting", "Auto-reconnecting (${currentTargetBitrate / 1024} kbps)...")
    mainHandler.postDelayed({
      isReconnectingScheduled = false
      if (isManuallyStopped) return@postDelayed
      try {
        val glView = previewView
        if (glView == null || glView.holder?.surface?.isValid != true) {
          scheduleAdaptiveReconnect(1500L)
          return@postDelayed
        }

        // Bump generation FIRST so any late onDisconnect() from oldCam is completely ignored!
        isRebuilding = true
        connectionGeneration++
        val oldCam = rtmpCamera
        rtmpCamera = null
        boundPreviewView = null
        overlayFilter = null
        if (oldCam != null) {
          try { if (oldCam.isStreaming) oldCam.stopStream() } catch (_: Throwable) {}
          try { if (oldCam.isOnPreview) oldCam.stopPreview() } catch (_: Throwable) {}
        }

        // Brief 450ms pause so Android MediaCodec + Camera2 release cleanly before fresh rebuild
        mainHandler.postDelayed({
          isRebuilding = false
          if (isManuallyStopped) return@postDelayed
          try {
            val liveView = previewView
            if (liveView == null || liveView.holder?.surface?.isValid != true) {
              scheduleAdaptiveReconnect(1500L)
              return@postDelayed
            }
            val freshCam = ensureCamera()
            if (freshCam == null) {
              scheduleAdaptiveReconnect(1500L)
              return@postDelayed
            }
            val audioOk = freshCam.prepareAudio(AUDIO_BITRATE, AUDIO_SAMPLE_RATE, true, false, false)
            val videoOk = freshCam.prepareVideo(WIDTH, HEIGHT, FPS, currentTargetBitrate, 2, 0)
            if (!audioOk || !videoOk) {
              scheduleAdaptiveReconnect(2500L)
              return@postDelayed
            }
            if (!freshCam.isOnPreview) freshCam.startPreview(WIDTH, HEIGHT)
            // Preserve user's camera facing (front vs rear) across auto-reconnects!
            if (isFrontCamera) {
              try { freshCam.switchCamera() } catch (_: Throwable) {}
            }
            freshCam.glInterface.setForceRender(false)
            attachOverlayIfNeeded(freshCam)
            if (isMuted) freshCam.disableAudio() else freshCam.enableAudio()
            val now = System.currentTimeMillis()
            lastAnyBitrateEventMs = now
            lastNonZeroBitrateMs = now
            freshCam.startStream(url)
          } catch (_: Throwable) {
            scheduleAdaptiveReconnect(2500L)
          }
        }, 450L)
      } catch (_: Throwable) {
        isRebuilding = false
        scheduleAdaptiveReconnect(3000L)
      }
    }, delayMs)
  }

  override fun onConnectionFailed(reason: String) {
    emitEvent("reconnecting", reason)
    scheduleAdaptiveReconnect(2000L)
  }

  override fun onNewBitrate(bitrate: Long) {
    emitEvent("bitrate", bitrate.toString())
    val now = System.currentTimeMillis()
    lastAnyBitrateEventMs = now
    val cam = rtmpCamera ?: return
    if (!cam.isStreaming) return

    // Dead/stalled socket watchdog: if 0 kbps flows for 12+ seconds while supposedly streaming,
    // force a clean stop + lower-bitrate auto-reconnect automatically (zero user action needed!)
    if (bitrate > 0) {
      lastNonZeroBitrateMs = now
    } else if (lastNonZeroBitrateMs > 0L && now - lastNonZeroBitrateMs > 12000L) {
      lastNonZeroBitrateMs = now
      currentTargetBitrate = maxOf(MIN_VIDEO_BITRATE, (currentTargetBitrate * 0.5).toInt())
      scheduleAdaptiveReconnect(1000L, forceReset = true)
      return
    }

    // Fast-reacting AIMD adaptive bitrate: drops aggressively within 1.2s on weak kbps links
    // so TCP send buffers never stall YouTube Studio into "No data"; ramps up gently when healthy.
    if (now - lastBitrateAdjustMs < 1200L) return
    try {
      if (bitrate > 0 && bitrate < (currentTargetBitrate * 0.80).toLong() && currentTargetBitrate > MIN_VIDEO_BITRATE) {
        currentTargetBitrate = maxOf(MIN_VIDEO_BITRATE, minOf((bitrate * 0.85).toInt(), (currentTargetBitrate * 0.60).toInt()))
        cam.setVideoBitrateOnFly(currentTargetBitrate)
        lastBitrateAdjustMs = now
      } else if (bitrate >= (currentTargetBitrate * 0.92).toLong() && currentTargetBitrate < MAX_VIDEO_BITRATE) {
        currentTargetBitrate = minOf(MAX_VIDEO_BITRATE, currentTargetBitrate + 120 * 1024)
        cam.setVideoBitrateOnFly(currentTargetBitrate)
        lastBitrateAdjustMs = now
      }
    } catch (_: Throwable) {
    }
  }

  override fun onDisconnect() {
    emitEvent("disconnected", "Stream disconnected")
    scheduleAdaptiveReconnect(1500L)
  }

  override fun onAuthError() {
    emitEvent("auth_error", "YouTube stream authentication failed")
  }

  override fun onAuthSuccess() {}
}
