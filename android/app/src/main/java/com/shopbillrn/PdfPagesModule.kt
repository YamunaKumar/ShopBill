package com.shopbillrn

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileOutputStream
import kotlin.math.min

/**
 * Renders every page of a PDF (content:// or file:// uri) to a PNG in the cache folder,
 * large enough for ML Kit to read small invoice text. Returns [{ uri, width, height }] in page order.
 * Uses Android's built-in PdfRenderer, so no extra library is needed.
 */
class PdfPagesModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "PdfPages"

  @ReactMethod
  fun render(uriString: String, scale: Double, maxPages: Int, promise: Promise) {
    Thread {
      var pfd: ParcelFileDescriptor? = null
      var renderer: PdfRenderer? = null
      try {
        val uri = Uri.parse(uriString)
        pfd = if (uri.scheme == "content") ctx.contentResolver.openFileDescriptor(uri, "r")
              else ParcelFileDescriptor.open(File(uri.path ?: uriString), ParcelFileDescriptor.MODE_READ_ONLY)
        if (pfd == null) throw Exception("Could not open the PDF")
        renderer = PdfRenderer(pfd)
        val dir = File(ctx.cacheDir, "pdf-pages").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
        val out = Arguments.createArray()
        val pages = min(renderer.pageCount, maxPages)
        for (i in 0 until pages) {
          val page = renderer.openPage(i)
          // Cap the long side at 3500 px so a large page cannot run the phone out of memory.
          val s = min(scale.toFloat(), 3500f / maxOf(page.width, page.height))
          val w = (page.width * s).toInt()
          val h = (page.height * s).toInt()
          val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
          bmp.eraseColor(Color.WHITE) // PDF pages render onto transparent pixels; OCR needs white paper
          page.render(bmp, null, Matrix().apply { setScale(s, s) }, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
          page.close()
          val f = File(dir, "page-${i + 1}.png")
          FileOutputStream(f).use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
          bmp.recycle()
          out.pushMap(Arguments.createMap().apply {
            putString("uri", "file://${f.absolutePath}")
            putInt("width", w)
            putInt("height", h)
          })
        }
        promise.resolve(out)
      } catch (e: SecurityException) {
        promise.reject("PDF_PASSWORD", "This PDF is password protected. Remove the password and try again.", e)
      } catch (e: Exception) {
        promise.reject("PDF_ERROR", e.message ?: "Could not read the PDF", e)
      } finally {
        try { renderer?.close() } catch (_: Exception) {}
        try { pfd?.close() } catch (_: Exception) {}
      }
    }.start()
  }
}
