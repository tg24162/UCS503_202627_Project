package expo.modules.receiptocr

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.net.Uri
import android.os.SystemClock
import androidx.exifinterface.media.ExifInterface
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.TimeUnit
import kotlin.math.atan2
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class OcrImageException(message: String, cause: Throwable? = null) :
  CodedException("ERR_OCR_IMAGE", message, cause)

class OcrFailedException(message: String, cause: Throwable? = null) :
  CodedException("ERR_OCR_FAILED", message, cause)

/**
 * Receipt OCR using Google ML Kit Text Recognition v2 (on-device, bundled Latin model).
 *
 * Pipeline:
 *  1. Decode the image (file:// or content:// URI) with subsampling so the long side
 *     is ≤ MAX_SIDE px – large enough for small receipt print, small enough to avoid
 *     out-of-memory on low-end phones.
 *  2. Apply the EXIF orientation so text is upright.
 *  3. Measure brightness, contrast and sharpness (variance of the Laplacian) to warn
 *     the user about dark, washed-out or blurry photos.
 *  4. Run ML Kit on the original image. If little text is found, or the photo is
 *     dark/low-contrast, run a second pass on a grayscale, contrast-stretched copy
 *     and keep whichever pass recognised more text.
 *  5. Return every line with its bounding box and skew angle so the JavaScript
 *     parser can rebuild receipt rows (item name … price) across ML Kit blocks.
 *
 * AsyncFunction bodies run on a background thread, so blocking on the ML Kit Task
 * with Tasks.await is safe here.
 */
class ReceiptOcrModule : Module() {
  private val recognizer by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

  private val context: Context
    get() = appContext.reactContext ?: throw OcrFailedException("React context is not available")

  override fun definition() = ModuleDefinition {
    Name("ReceiptOcr")

    AsyncFunction("recognizeAsync") { uri: String ->
      recognize(uri)
    }

    OnDestroy {
      try { recognizer.close() } catch (_: Throwable) {}
    }
  }

  private fun recognize(uriString: String): Map<String, Any?> {
    val started = SystemClock.elapsedRealtime()
    val uri = Uri.parse(uriString)
    val bitmap = decodeUpright(uri)
    val warnings = mutableListOf<String>()

    if (min(bitmap.width, bitmap.height) < 500) {
      warnings.add("The image resolution is low; small text may not be readable.")
    }
    val stats = imageStats(bitmap)
    if (stats.mean < 70) warnings.add("The photo looks dark. Try more light or the flash.")
    // A bright, clean scan of white paper also has a high mean; it is only overexposed
    // when even the darkest pixels (the print) have been washed out.
    if (stats.mean > 225 && stats.p1 > 140) warnings.add("The photo looks overexposed. Avoid glare on the receipt.")
    if (stats.sharpness < 60) warnings.add("The photo may be blurry. Hold the phone steady and refocus.")

    var best = runRecognition(bitmap)
    var enhanced = false
    val needsSecondPass = countChars(best) < 80 || stats.mean < 90 || stats.contrast < 40
    if (needsSecondPass) {
      val boosted = enhance(bitmap, stats)
      try {
        val second = runRecognition(boosted)
        if (countChars(second) > countChars(best) * 1.1) {
          best = second
          enhanced = true
        }
      } finally {
        boosted.recycle()
      }
    }

    val lines = ArrayList<Map<String, Any?>>()
    best.textBlocks.forEachIndexed { blockIndex, block ->
      for (line in block.lines) {
        val box = line.boundingBox ?: continue
        lines.add(
          mapOf(
            "text" to line.text,
            "left" to box.left,
            "top" to box.top,
            "right" to box.right,
            "bottom" to box.bottom,
            "angle" to lineAngle(line),
            "blockIndex" to blockIndex,
          ),
        )
      }
    }
    val result = mapOf(
      "text" to best.text,
      "lines" to lines,
      "width" to bitmap.width,
      "height" to bitmap.height,
      "warnings" to warnings,
      "enhanced" to enhanced,
      "durationMs" to (SystemClock.elapsedRealtime() - started).toInt(),
    )
    bitmap.recycle()
    return result
  }

  private fun runRecognition(bitmap: Bitmap): Text {
    try {
      return Tasks.await(recognizer.process(InputImage.fromBitmap(bitmap, 0)), 30, TimeUnit.SECONDS)
    } catch (e: Exception) {
      throw OcrFailedException("Text recognition failed: ${e.message}", e)
    }
  }

  private fun countChars(t: Text): Int = t.text.count { !it.isWhitespace() }

  /** Skew of a line in degrees, from its top-left and top-right corner points. */
  private fun lineAngle(line: Text.Line): Double {
    val pts = line.cornerPoints ?: return 0.0
    if (pts.size < 2) return 0.0
    val dx = (pts[1].x - pts[0].x).toDouble()
    val dy = (pts[1].y - pts[0].y).toDouble()
    if (dx == 0.0 && dy == 0.0) return 0.0
    return Math.toDegrees(atan2(dy, dx))
  }

  private fun decodeUpright(uri: Uri): Bitmap {
    val resolver = context.contentResolver
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    try {
      // Note: with inJustDecodeBounds decodeStream() always returns null, so only the
      // stream itself is null-checked here; the size is read from `bounds`.
      val stream = resolver.openInputStream(uri) ?: throw OcrImageException("Could not open the image")
      stream.use { BitmapFactory.decodeStream(it, null, bounds) }
    } catch (e: OcrImageException) {
      throw e
    } catch (e: Exception) {
      throw OcrImageException("Could not read the image: ${e.message}", e)
    }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw OcrImageException("The file is not a supported image")

    var sample = 1
    while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_SIDE) sample *= 2
    val opts = BitmapFactory.Options().apply {
      inSampleSize = sample
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    val decoded = try {
      resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opts) }
    } catch (e: OutOfMemoryError) {
      throw OcrImageException("The image is too large to process", e)
    } ?: throw OcrImageException("The image could not be decoded")

    // Exact downscale to MAX_SIDE after power-of-two subsampling.
    val longSide = max(decoded.width, decoded.height)
    val scaled = if (longSide > MAX_SIDE) {
      val f = MAX_SIDE.toFloat() / longSide
      Bitmap.createScaledBitmap(decoded, (decoded.width * f).roundToInt(), (decoded.height * f).roundToInt(), true)
        .also { if (it != decoded) decoded.recycle() }
    } else decoded

    val orientation = try {
      resolver.openInputStream(uri)?.use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
        ?: ExifInterface.ORIENTATION_NORMAL
    } catch (_: Exception) {
      ExifInterface.ORIENTATION_NORMAL
    }
    val m = Matrix()
    when (orientation) {
      ExifInterface.ORIENTATION_ROTATE_90 -> m.postRotate(90f)
      ExifInterface.ORIENTATION_ROTATE_180 -> m.postRotate(180f)
      ExifInterface.ORIENTATION_ROTATE_270 -> m.postRotate(270f)
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> m.postScale(-1f, 1f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> m.postScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> { m.postRotate(90f); m.postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_TRANSVERSE -> { m.postRotate(270f); m.postScale(-1f, 1f) }
      else -> return scaled
    }
    val rotated = Bitmap.createBitmap(scaled, 0, 0, scaled.width, scaled.height, m, true)
    if (rotated != scaled) scaled.recycle()
    return rotated
  }

  private data class Stats(val mean: Double, val contrast: Double, val sharpness: Double, val p1: Int, val p5: Int, val p95: Int)

  /** Luma statistics on a small copy: mean, spread (p95-p5) and Laplacian variance. */
  private fun imageStats(src: Bitmap): Stats {
    val w = 400
    val h = max(1, (src.height * (w.toFloat() / src.width)).roundToInt())
    val small = Bitmap.createScaledBitmap(src, w, h, true)
    val px = IntArray(w * h)
    small.getPixels(px, 0, w, 0, 0, w, h)
    if (small != src) small.recycle()
    val luma = IntArray(px.size)
    val hist = IntArray(256)
    var sum = 0L
    for (i in px.indices) {
      val c = px[i]
      val y = ((c shr 16 and 0xff) * 299 + (c shr 8 and 0xff) * 587 + (c and 0xff) * 114) / 1000
      luma[i] = y
      hist[y]++
      sum += y
    }
    fun percentile(p: Double): Int {
      val target = (px.size * p).toLong()
      var acc = 0L
      for (i in 0..255) { acc += hist[i]; if (acc >= target) return i }
      return 255
    }
    var lapSum = 0.0
    var lapSq = 0.0
    var n = 0
    for (y in 1 until h - 1) for (x in 1 until w - 1) {
      val i = y * w + x
      val lap = (4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - w] - luma[i + w]).toDouble()
      lapSum += lap; lapSq += lap * lap; n++
    }
    val lapVar = if (n > 0) lapSq / n - (lapSum / n) * (lapSum / n) else 0.0
    val p5 = percentile(0.05)
    val p95 = percentile(0.95)
    return Stats(sum.toDouble() / px.size, (p95 - p5).toDouble(), lapVar, percentile(0.01), p5, p95)
  }

  /** Grayscale + linear contrast stretch mapping [p5, p95] to [0, 255]. */
  private fun enhance(src: Bitmap, s: Stats): Bitmap {
    val out = Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888)
    val range = max(1, s.p95 - s.p5).toFloat()
    val scale = min(3f, 255f / range)
    val offset = -s.p5 * scale
    val gray = ColorMatrix().apply { setSaturation(0f) }
    val stretch = ColorMatrix(
      floatArrayOf(
        scale, 0f, 0f, 0f, offset,
        0f, scale, 0f, 0f, offset,
        0f, 0f, scale, 0f, offset,
        0f, 0f, 0f, 1f, 0f,
      ),
    )
    gray.postConcat(stretch)
    Canvas(out).drawBitmap(src, 0f, 0f, Paint().apply { colorFilter = ColorMatrixColorFilter(gray) })
    return out
  }

  companion object {
    private const val MAX_SIDE = 2400
  }
}
