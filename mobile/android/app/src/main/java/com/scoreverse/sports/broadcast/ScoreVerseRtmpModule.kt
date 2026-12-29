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
    // Adaptive 720p30 bitrate: starts at 1.8 Mbps, drops as low as 250 kbps on weak turf 3G/4G, ramps to 2.5 Mbps on Wi-Fi
    private const val VIDEO_BITRATE = 1800 * 1024
    private const val MIN_VIDEO_BITRATE = 250 * 1024
    private const val MAX_VIDEO_BITRATE = 2500 * 1024
    private const val RECONNECT_SAFE_BITRATE = 1000 * 1024
    private const val AUDIO_BITRATE = 96 * 1024
    private const val AUDIO_SAMPLE_RATE = 44100

    @Volatile
    var previewView: OpenGlView? = null
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private val logoCache = ConcurrentHashMap<String, Bitmap>()
  private val logoExecutor = Executors.newFixedThreadPool(2)
  private var scoreVerseLogoBmp: Bitmap? = null
  private var rtmpCamera: RtmpCamera2? = null
  private var overlayFilter: ImageObjectFilterRender? = null
  private var lastOverlayJson: String? = null
  private var activeUrl: String? = null
  private var isMuted: Boolean = false
  private var isManuallyStopped: Boolean = false
  private var surfaceReady: Boolean = false
  private var currentTargetBitrate: Int = VIDEO_BITRATE
  private var lastBitrateAdjustMs: Long = 0L
  private var reconnectAttempts: Int = 0
  private var isReconnectingScheduled: Boolean = false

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
    if (rtmpCamera == null) {
      rtmpCamera = RtmpCamera2(glView, this)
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
    mainHandler.post {
      try {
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
        camera.startStream(fullUrl)
        promise.resolve(true)
      } catch (e: Exception) {
        emitEvent("error", e.message ?: "Failed to start RTMP stream")
        promise.reject("STREAM_ERROR", e.message, e)
      }
    }
  }

  @ReactMethod
  fun stopStream() {
    isManuallyStopped = true
    mainHandler.post {
      val cam = rtmpCamera
      rtmpCamera = null
      overlayFilter = null
      lastOverlayJson = null
      activeUrl = null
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

  private fun renderScoreOverlayBitmap(data: JSONObject): Bitmap {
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
      val parts = ballsCsv.split(",").takeLast(6)
      var bx = 872f
      for (label in parts) {
        val trimmed = label.trim()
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
        paint.color = bg
        canvas.drawRoundRect(RectF(bx, 680f, bx + 28f, 708f), 14f, 14f, paint)
        paint.color = fg
        paint.textSize = 13f
        paint.textAlign = Paint.Align.CENTER
        canvas.drawText(trimmed.take(3), bx + 14f, 699f, paint)
        paint.textAlign = Paint.Align.LEFT
        bx += 34f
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
    emitEvent("connected", "Live on YouTube!")
  }

  private fun scheduleAdaptiveReconnect(delayOverrideMs: Long? = null) {
    if (isManuallyStopped || isReconnectingScheduled) return
    val url = activeUrl ?: return
    isReconnectingScheduled = true
    reconnectAttempts = minOf(reconnectAttempts + 1, 6)
    val delayMs = delayOverrideMs ?: minOf(1500L * reconnectAttempts, 6000L)
    // Start reconnect at a safer lower bitrate so a weak network immediately locks back on!
    currentTargetBitrate = maxOf(MIN_VIDEO_BITRATE, minOf(currentTargetBitrate, RECONNECT_SAFE_BITRATE))
    mainHandler.postDelayed({
      isReconnectingScheduled = false
      if (isManuallyStopped) return@postDelayed
      try {
        rtmpCamera?.let { cam ->
          if (!cam.isStreaming) {
            cam.prepareAudio(AUDIO_BITRATE, AUDIO_SAMPLE_RATE, true, false, false)
            cam.prepareVideo(WIDTH, HEIGHT, FPS, currentTargetBitrate, 2, 0)
            attachOverlayIfNeeded(cam)
            if (isMuted) cam.disableAudio() else cam.enableAudio()
            cam.startStream(url)
          }
        }
      } catch (_: Throwable) {
        scheduleAdaptiveReconnect(4000L)
      }
    }, delayMs)
  }

  override fun onConnectionFailed(reason: String) {
    emitEvent("reconnecting", reason)
    scheduleAdaptiveReconnect(2500L)
  }

  override fun onNewBitrate(bitrate: Long) {
    emitEvent("bitrate", bitrate.toString())
    // TCP-friendly AIMD adaptive bitrate: fast step-down on slow networks, gentle ramp-up when healthy
    val now = System.currentTimeMillis()
    if (now - lastBitrateAdjustMs < 2000L) return
    val cam = rtmpCamera ?: return
    if (!cam.isStreaming) return
    try {
      if (bitrate > 0 && bitrate < (currentTargetBitrate * 0.78).toLong() && currentTargetBitrate > MIN_VIDEO_BITRATE) {
        currentTargetBitrate = maxOf(MIN_VIDEO_BITRATE, (currentTargetBitrate * 0.70).toInt())
        cam.setVideoBitrateOnFly(currentTargetBitrate)
        lastBitrateAdjustMs = now
      } else if (bitrate >= (currentTargetBitrate * 0.94).toLong() && currentTargetBitrate < MAX_VIDEO_BITRATE) {
        currentTargetBitrate = minOf(MAX_VIDEO_BITRATE, currentTargetBitrate + 150 * 1024)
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
