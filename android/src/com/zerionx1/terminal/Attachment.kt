package com.zerionx1.terminal

import android.content.Context
import android.graphics.*
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.util.Base64
import java.io.ByteArrayOutputStream

data class Attachment(val label: String, val note: String? = null, val jpeg: String? = null)

fun attachment(ctx: Context, uri: Uri): Attachment {
  val resolver = ctx.contentResolver
  val type = resolver.getType(uri).orEmpty()
  if (type in listOf("text/plain", "text/csv")) {
    val buffer = CharArray(16001)
    var n = 0
    resolver.openInputStream(uri)!!.bufferedReader().use { reader ->
      while (n < buffer.size) {
        val size = reader.read(buffer, n, buffer.size - n)
        if (size <= 0) break
        n += size
      }
    }
    if (n > 16000) throw Failure("Choose a file under 16,000 characters.")
    val text = String(buffer, 0, n)
    if (text.isBlank() || text.contains(0.toChar()))
      throw Failure("Choose a readable trading file.")
    return Attachment(if (type == "text/csv") "Trading CSV" else "Trading note", text)
  }
  val pdf = type == "application/pdf"
  val bitmap =
    if (pdf) {
      resolver.openFileDescriptor(uri, "r")!!.use { fd ->
        if (fd.statSize > 12000000) throw Failure("Choose a PDF under 12 MB.")
        PdfRenderer(fd).use { doc ->
          doc.openPage(0).use { page ->
            val scale = 1600f / maxOf(page.width, page.height)
            Bitmap.createBitmap(
                maxOf(1, (page.width * scale).toInt()),
                maxOf(1, (page.height * scale).toInt()),
                Bitmap.Config.ARGB_8888,
              )
              .also {
                it.eraseColor(Color.WHITE)
                page.render(it, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
              }
          }
        }
      }
    } else {
      if (!type.startsWith("image/")) throw Failure("Choose a chart image, PDF, TXT or CSV.")
      val opt = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      resolver.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it, null, opt) }
      if (opt.outWidth < 1 || opt.outHeight < 1) throw Failure("Unreadable image.")
      opt.inSampleSize = 1
      while (maxOf(opt.outHeight, opt.outWidth) / opt.inSampleSize > 1800) opt.inSampleSize *= 2
      opt.inJustDecodeBounds = false
      resolver.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it, null, opt) }
        ?: throw Failure("Unreadable image.")
    }
  val out = ByteArrayOutputStream()
  try {
    bitmap.compress(Bitmap.CompressFormat.JPEG, 83, out)
  } finally {
    bitmap.recycle()
  }
  if (out.size() > 2100000) throw Failure("Crop the image and try again.")
  return Attachment(
    if (pdf) "PDF · page 1 only" else "Chart image",
    jpeg = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP),
  )
}
