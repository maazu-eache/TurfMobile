package com.scoreverse.sports.broadcast

import android.util.Log
import android.view.View
import android.widget.FrameLayout
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.pedro.library.view.OpenGlView

class ScoreVerseRtmpPreviewViewManager : SimpleViewManager<FrameLayout>() {
  companion object {
    const val REACT_CLASS = "ScoreVerseRtmpPreview"
    private const val TAG = "ScoreVerseRtmp"
  }

  override fun getName(): String = REACT_CLASS

  override fun createViewInstance(reactContext: ThemedReactContext): FrameLayout {
    val container = FrameLayout(reactContext)
    val glView = OpenGlView(reactContext).apply {
      layoutParams = FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT
      )
      setZOrderMediaOverlay(true)
      setZOrderOnTop(false)
    }

    container.addView(glView)

    // Ensure OpenGlView always receives exact pixel dimensions under RN New Architecture (Fabric)
    container.addOnLayoutChangeListener { _, left, top, right, bottom, _, _, _, _ ->
      val w = right - left
      val h = bottom - top
      if (w > 0 && h > 0) {
        glView.measure(
          View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
          View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY)
        )
        glView.layout(0, 0, w, h)
        Log.d(TAG, "Preview laid out: ${w}x${h}")
      }
    }

    ScoreVerseRtmpModule.previewView = glView
    Log.d(TAG, "ScoreVerseRtmpPreview created")
    return container
  }

  override fun onDropViewInstance(view: FrameLayout) {
    if (view.childCount > 0) {
      val child = view.getChildAt(0)
      if (ScoreVerseRtmpModule.previewView === child) {
        ScoreVerseRtmpModule.previewView = null
      }
    }
    super.onDropViewInstance(view)
  }
}
