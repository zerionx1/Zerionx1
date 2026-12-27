package com.zerionx1.terminal

import android.animation.ValueAnimator
import android.app.Activity
import android.content.*
import android.graphics.*
import android.net.*
import android.os.*
import android.view.*
import android.widget.*
import androidx.browser.customtabs.*
import androidx.browser.trusted.TrustedWebActivityIntentBuilder
import kotlin.math.*

private const val origin = "https://zerionx1.vercel.app"

class MainActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private var bound = false
    private var launched = false
    private var session: CustomTabsSession? = null
    private val destination by lazy {
        val route = when (intent.action) {
            "com.zerionx1.charts" -> "/charts"
            "com.zerionx1.positions" -> "/positions"
            "com.zerionx1.notifications" -> "/notifications"
            else -> ""
        }
        Uri.parse("$origin/dashboard$route")
    }
    private val connection = object : CustomTabsServiceConnection() {
        override fun onCustomTabsServiceConnected(name: ComponentName, client: CustomTabsClient) {
            if (isFinishing || isDestroyed) return
            client.warmup(0L)
            session = client.newSession(null)
        }
        override fun onServiceDisconnected(name: ComponentName) { session = null }
    }
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        setContentView(LaunchArt(this))
        val browser = CustomTabsClient.getPackageName(this, listOf("com.android.chrome"))
        if (browser != null) {
            bound = runCatching { CustomTabsClient.bindCustomTabsService(this,browser,connection) }.getOrDefault(false)
        }
    }
    override fun onResume() {
        super.onResume()
        if (!launched) main.postDelayed({ openTerminal() }, if (ValueAnimator.areAnimatorsEnabled()) 1150L else 150L)
    }
    override fun onPause() {
        main.removeCallbacksAndMessages(null)
        super.onPause()
    }
    override fun onDestroy() {
        if (bound) unbindService(connection)
        super.onDestroy()
    }
    private fun openTerminal() {
        if (launched || isFinishing || isDestroyed) return
        val network = getSystemService(ConnectivityManager::class.java)
        if (network.getNetworkCapabilities(network.activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) != true) {
            retry("You’re offline. Reconnect to check your positions.")
            return
        }
        launched = true
        val tab = session
        val opened = tab != null && runCatching {
            TrustedWebActivityIntentBuilder(destination).build(tab).launchTrustedWebActivity(this)
        }.isSuccess
        if (!opened && runCatching { startActivity(Intent(Intent.ACTION_VIEW, destination)) }.isFailure) {
            launched = false
            retry("A compatible browser is needed to sign in.")
            return
        }
        finish()
    }
    private fun retry(reason: String) {
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(60,60,60,60)
        }
        panel.addView(TextView(this).apply { text="ZERION X1";textSize=25f;letterSpacing=.15f;setTextColor(0xffddba7d.toInt()) })
        panel.addView(TextView(this).apply { text=reason;textSize=17f;gravity=Gravity.CENTER;setPadding(0,42,0,42) })
        panel.addView(Button(this).apply { text="Try again";setOnClickListener { openTerminal() } })
        setContentView(panel)
    }
}

private class LaunchArt(ctx: Context): View(ctx) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val born = SystemClock.uptimeMillis()
    private val gold = 0xffddba7d.toInt()
    private val ivory = 0xfffff2e4.toInt()
    private val mark = listOf(
        androidx.core.graphics.PathParser.createPathFromPathData("M24,26 H76 L68,35 H17 Z"),
        androidx.core.graphics.PathParser.createPathFromPathData("M66,39 L37,65 H83 L76,74 H17 L56,39 Z"),
        androidx.core.graphics.PathParser.createPathFromPathData("M55,55 L76,37 V50 L69,50 L69,46 L59,59 Z")
    )
    override fun onDraw(c: Canvas) {
        val t = if (ValueAnimator.areAnimatorsEnabled()) min(1f,(SystemClock.uptimeMillis()-born)/1080f) else 1f
        fun phase(start: Float, duration: Float): Float {
            val v=((t-start)/duration).coerceIn(0f,1f)
            return v*v*(3-2*v)
        }
        val x=width*.5f
        val y=height*.46f
        val unit=min(width,height)/280f
        paint.shader=RadialGradient(x,y,width*.88f,0xff69273d.toInt(),0xff260e19.toInt(),Shader.TileMode.CLAMP)
        c.drawPaint(paint)
        paint.shader=null
        c.save()
        c.translate(x,y)
        c.scale(unit,unit)
        paint.strokeCap=Paint.Cap.ROUND
        for (i in -10..10) {
            val px=i*14f
            val py=sin(i*.83f)*13-i*3f
            val h=(6+abs(cos(i*.67f))*16)*phase(.018f*(i+10),.24f)
            paint.color=gold
            paint.alpha=(100*phase(.018f*(i+10),.22f)*(1-phase(.4f,.45f))).toInt()
            paint.strokeWidth=1f
            c.drawLine(px,py-h,px,py+h,paint)
            paint.strokeWidth=5f
            c.drawLine(px,py-h*.5f,px,py+h*.5f,paint)
        }
        c.save()
        val scale=.85f+.24f*phase(.18f,.6f)
        c.scale(scale,scale)
        c.translate(-50f,-50f)
        c.clipRect(0f,0f,100f*phase(.19f,.5f),100f)
        mark.forEachIndexed { index,path -> paint.color=if(index==2)gold else ivory;c.drawPath(path,paint) }
        c.restore()
        paint.textAlign=Paint.Align.CENTER
        paint.typeface=Typeface.create("sans-serif-medium",Typeface.NORMAL)
        paint.color=ivory
        paint.alpha=(255*phase(.48f,.4f)).toInt()
        paint.textSize=13f
        paint.letterSpacing=.25f
        c.drawText("ZERION X1",0f,62f-6f*phase(.48f,.4f),paint)
        c.restore()
        if(t<1f)postInvalidateOnAnimation()
    }
}
