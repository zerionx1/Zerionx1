package com.zerionx1.terminal

import android.content.Context
import android.graphics.*
import android.view.*
import java.time.Instant
import kotlin.math.*
import java.util.Locale

val rose=Color.parseColor("#EFDEDF")
val ivory=Color.parseColor("#FFF9F9")
val ink=Color.parseColor("#401B28")
val wine=Color.parseColor("#702B41")
val gold=Color.parseColor("#D6B678")
fun fmt(n:Double)=if(!n.isFinite())"—" else String.format(Locale.US,if(abs(n)<1)"%,.6f" else "%,.2f",n)
fun Int.dp(c:Context)=(this*c.resources.displayMetrics.density).roundToInt()
class Candles(ctx:Context,val minutes:Int):View(ctx){
 data class Bar(val t:Long,val o:Double,var h:Double,var l:Double,var c:Double)
 private val bars=sortedMapOf<Long,Bar>()
 private val step=minutes*60000L
 private val paint=Paint(Paint.ANTI_ALIAS_FLAG)
 private var count=42
 private var offset=0
 private var down=0f
 private val zoom=ScaleGestureDetector(ctx,object:ScaleGestureDetector.SimpleOnScaleGestureListener(){
  override fun onScale(d:ScaleGestureDetector):Boolean{
   count=(count/d.scaleFactor).roundToInt().coerceIn(12,120);invalidate();return true
  }
 })
 override fun onTouchEvent(e:MotionEvent):Boolean{
  zoom.onTouchEvent(e)
  if(e.actionMasked==0)down=e.x
  if(e.pointerCount>1)parent.requestDisallowInterceptTouchEvent(true)
  if(e.actionMasked==2&&!zoom.isInProgress){
   val delta=((e.x-down)*count/width.coerceAtLeast(1)).toInt()
   if(delta!=0){offset=(offset+delta).coerceIn(0,max(0,bars.size-count));down=e.x;invalidate()}
  }
  return true
 }
 fun history(rows:List<J>){
  val latest=bars.values.toList()
  bars.clear()
  for(r in rows)runCatching{
   val t=Instant.parse(r.str("time")).toEpochMilli()
   val bar=Bar(t,r.getDouble("open"),r.getDouble("high"),r.getDouble("low"),r.getDouble("close"))
   bars[t]?.let{bar.h=max(it.h,bar.h);bar.l=min(it.l,bar.l);bar.c=it.c}
   bars[t]=bar
  }
  latest.forEach{b->
   val t=b.t-Math.floorMod(b.t-(bars.lastEntryOrNull()?:0L),step)
   if(t>=(bars.lastEntryOrNull()?:0L)){
    val dest=bars.getOrPut(t){b.copy(t=t)}
    dest.h=max(dest.h,b.h);dest.l=min(dest.l,b.l);dest.c=b.c
   }
  }
  invalidate()
 }
 fun tick(q:Tick){
  val anchor=bars.lastEntryOrNull()?:0L
  val t=q.time-Math.floorMod(q.time-anchor,step)
  if(t<anchor)return
  val v=q.price
  val b=bars.getOrPut(t){Bar(t,v,v,v,v)}
  b.h=max(v,b.h);b.l=min(v,b.l);b.c=v
  if(bars.size>1500)bars.remove(bars.firstKey())
  postInvalidateOnAnimation()
 }
 private fun java.util.SortedMap<Long,Bar>.lastEntryOrNull()=if(isEmpty())null else lastKey()
 override fun onDraw(c:Canvas){
  val a=bars.values.toList().dropLast(offset).takeLast(count)
  if(a.isEmpty())return
  val d=resources.displayMetrics.density
  val top=a.maxOf{it.h};val bottom=a.minOf{it.l}
  val range=max(.000001,top-bottom)
  val w=width-74*d;val dx=w/count
  fun y(v:Double)=((top-v)/range*(height-40*d)+18*d).toFloat()
  paint.textSize=10*d
  for(i in 0..4){
   val n=top-range*i/4
   paint.color=rose;paint.strokeWidth=1f;c.drawLine(0f,y(n),w,y(n),paint)
   paint.color=ink;c.drawText(fmt(n),w+4*d,y(n)+3*d,paint)
  }
  a.forEachIndexed{i,b->
   val x=(i+.5f+count-a.size)*dx
   paint.color=if(b.c>=b.o)gold else wine
   paint.strokeWidth=max(1f,d*.7f);c.drawLine(x,y(b.h),x,y(b.l),paint)
   paint.strokeWidth=max(1f,dx*.7f);c.drawLine(x,y(b.o),x,y(b.c)+if(b.o==b.c)2f else 0f,paint)
  }
 }
}
