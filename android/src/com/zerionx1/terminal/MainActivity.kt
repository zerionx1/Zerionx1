package com.zerionx1.terminal

import android.app.*
import android.content.*
import android.graphics.*
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.*
import android.text.InputType
import android.view.*
import android.widget.*
import java.util.UUID
import kotlin.math.*

class MainActivity:Activity(){
 private val api by lazy{Api(applicationContext)}
 private val ui=Handler(Looper.getMainLooper())
 private val updates=mutableListOf<()->Unit>()
 private val feed by lazy{Feed(api){id,q->
  if(id==selected.id)chart?.tick(q)
  if(!pending){pending=true;window.decorView.postOnAnimation{pending=false;updates.toList().forEach{it()}}}
 }}
 private var pending=false
 private var chart:Candles?=null
 private var selected=watch.first()
 private var tf=5
 private var page="Home"
 private var mode="paper"
 private var signed=false
 private var rev=0
 private var busy=false
 private var extra=setOf<String>()
 private lateinit var list:LinearLayout
 private lateinit var notice:TextView
 private var image:String?=null
 private var prompt=""
 private val label get()=if(mode=="paper")"Paper" else "Real"
 private fun dp(i:Int)=i.dp(this)
 private fun surface(color:Int,r:Int=18)=GradientDrawable().apply{setColor(color);cornerRadius=dp(r).toFloat()}
 private fun LinearLayout.place(v:View,weight:Float=0f){
  val row=orientation==0
  val params=LinearLayout.LayoutParams(if(weight>0)0 else if(row)-2 else -1,-2,weight)
  if(childCount>0){if(row)params.marginStart=dp(6) else params.topMargin=dp(if(this===list)12 else 8)}
  addView(v,params)
 }
 private fun box(horizontal:Boolean=false)=LinearLayout(this).apply{orientation=if(horizontal)0 else 1;gravity=Gravity.CENTER_VERTICAL}
 private fun LinearLayout.row(block:LinearLayout.()->Unit){place(box(true).apply(block))}
 private fun LinearLayout.chips(block:LinearLayout.()->Unit){place(HorizontalScrollView(this@MainActivity).apply{isHorizontalScrollBarEnabled=false;addView(box(true).apply(block))})}
 private fun card(block:LinearLayout.()->Unit):LinearLayout{
  val v=box().apply{background=surface(ivory);setPadding(dp(16),dp(16),dp(16),dp(16));elevation=dp(1).toFloat()}
  list.place(v);v.block();return v
 }
 private fun LinearLayout.txt(s:String,size:Int=14,bold:Boolean=false,w:Float=0f):TextView{
  val v=TextView(this@MainActivity).apply{text=s;textSize=size.toFloat();setTextColor(ink);typeface=Typeface.create(if(bold)"sans-serif-medium" else "sans-serif",0);setLineSpacing(dp(2).toFloat(),1f)}
  place(v,w);return v
 }
 private fun LinearLayout.btn(s:String,on:Boolean=false,w:Float=0f,action:()->Unit)=txt(s,13,true,w).apply{
  minHeight=dp(44);gravity=Gravity.CENTER;setPadding(dp(10),dp(5),dp(10),dp(5));background=surface(if(on)wine else rose,14);setTextColor(if(on)ivory else ink);setOnClickListener{action()}
 }
 private fun LinearLayout.field(h:String,numeric:Boolean=false,secret:Boolean=false,w:Float=0f):EditText{
  val v=EditText(this@MainActivity).apply{
   hint=h;setSingleLine();textSize=15f;setTextColor(ink);setHintTextColor(wine);background=surface(rose,12);minHeight=dp(48);setPadding(dp(12),dp(8),dp(12),dp(8))
   inputType=when{numeric->8194;secret->129;else->InputType.TYPE_CLASS_TEXT}
  }
  place(v,w);return v
 }
 private fun message(s:String){notice.text=s;notice.visibility=View.VISIBLE;Toast.makeText(this,s,Toast.LENGTH_LONG).show()}
 private fun <T> task(work:()->T,error:(String)->Unit={message(it)},done:(T)->Unit){
  val v=rev
  Thread{
   val result=runCatching(work)
   ui.post{if(rev==v&&!isDestroyed)result.fold(done){e->
    if(e is Failure&&e.status==401&&signed){signed=false;feed.stop();render()}
    error((e as? Failure)?.reason?:"Connection unavailable. Try again.")
   }}
  }.start()
 }
 private fun open(url:String){runCatching{startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(url)))}.onFailure{message("No sign-in browser available")}}
 override fun onCreate(state:Bundle?){
  super.onCreate(state)
  setContentView(LaunchArt(this))
  ui.postDelayed({if(!isFinishing&&rev==0)begin(intent)},if(android.animation.ValueAnimator.areAnimatorsEnabled())1300 else 1)
 }
 override fun onNewIntent(i:Intent){super.onNewIntent(i);setIntent(i);begin(i)}
 private fun begin(i:Intent){
  page=when(i.action){"com.zerionx1.charts"->"Chart";"com.zerionx1.positions"->"P&L";"com.zerionx1.notifications"->"Alerts";else->"Home"}
  val code=i.data?.takeIf{it.scheme=="com.zerionx1.terminal"&&it.host=="auth"}?.getQueryParameter("code")
  if(signed){render();return}
  render()
  if(code!=null||api.hasSession())task({api.login(code)}){signed=true;render()}
 }
 override fun onStop(){super.onStop();feed.stop()}
 override fun onStart(){super.onStart();if(signed)subscribe()}
 override fun onDestroy(){rev++;ui.removeCallbacksAndMessages(null);feed.stop();super.onDestroy()}
 @Deprecated("Android back")
 override fun onBackPressed(){if(page!="Home"&&signed)go("Home") else moveTaskToBack(true)}
 private fun go(p:String){page=p;render()}
 private fun subscribe(){if(signed&&!isDestroyed)feed.start(watch.map{it.id}.toSet()+selected.id+extra)}
 private fun render(){
  rev++;updates.clear();chart=null;extra=emptySet()
  val root=box().apply{
   setBackgroundColor(rose)
   setOnApplyWindowInsetsListener{v,i->v.setPadding(i.systemWindowInsetLeft,i.systemWindowInsetTop,i.systemWindowInsetRight,i.systemWindowInsetBottom);i}
  }
  val head=box(true).apply{
   setPadding(dp(16),dp(10),dp(16),dp(10));setBackgroundColor(ivory)
   txt("Z  /  "+if(signed)page else "Zerion X1",19,true,1f)
   if(signed){btn("Paper",mode=="paper"){mode="paper";render()};btn("Real",mode=="live"){mode="live";render()}}
  }
  root.addView(head)
  val scroll=ScrollView(this)
  list=box().apply{gravity=Gravity.TOP;setPadding(dp(14),dp(12),dp(14),dp(26))}
  scroll.addView(list)
  root.addView(scroll,LinearLayout.LayoutParams(-1,0,1f))
  notice=list.txt("",14,true).apply{visibility=View.GONE}
  if(signed){
   root.addView(box(true).apply{
    setBackgroundColor(ivory);setPadding(dp(6),dp(8),dp(6),dp(8))
    for(p in listOf("Home","Chart","Ideas","P&L","More"))btn(p,p==page,1f){go(p)}.setPadding(0,0,0,0)
   })
  }
  setContentView(root)
  if(!signed){
   card{
    txt("Your trading desk",24,true)
    txt("Sign in with your Zerion account.")
    val email=field("Email")
    val pass=field("Password",secret=true)
    chips{for(s in listOf("terms","privacy","risk-disclosure"))btn(s){open(origin+"/legal/"+s)}}
    val consent=CheckBox(this@MainActivity).apply{text="I am 18+ and accept the terms, privacy policy and risk disclosure.";setTextColor(ink);buttonTintList=android.content.res.ColorStateList.valueOf(wine)}
    place(consent)
    btn("Sign in",true){if(!consent.isChecked)message("Please confirm consent first.")else{
     val e=email.text.toString().trim();val p=pass.text.toString()
     task({api.login(null,e,p)}){signed=true;render()}
    }}
    btn("Continue with Google"){if(consent.isChecked)task({api.authorize()}){open(it)} else message("Please confirm consent first.")}
   };return
  }
  subscribe()
  when(page){
   "Home"->{list.chips{for(p in listOf("Alerts","Zerion AI","Risk","Brokers"))btn(p){go(p)}};positions(true)
    list.txt("Markets",20,true)
    for(m in watch)card{row{txt(m.symbol,16,true,1f);price(m);btn("Chart"){selected=m;go("Chart")}}}
   }
   "Chart"->terminal()
   "P&L"->positions(false)
   "Ideas"->ideas()
   "Alerts"->alerts()
   "Risk"->risk()
   "Zerion AI"->ai()
   "Brokers"->brokers()
   else->{for(p in listOf("Zerion AI","Brokers","Risk","Alerts","History"))if(page=="More")list.btn(p){go(p)}
    if(page=="History")history() else list.btn("Sign out",true){signed=false;mode="paper";feed.stop();feed.ticks.clear();api.clear();image=null;prompt="";go("Home")}
   }
  }
  val v=rev
  fun clock(){if(v!=rev)return;updates.toList().forEach{it()};ui.postDelayed({clock()},1000)}
  clock()
  fun inbox(){if(v!=rev)return;pollAlerts(v);ui.postDelayed({inbox()},20000)}
  ui.postDelayed({inbox()},2000)
 }
 private fun watchValue(fn:()->Unit){updates.add(fn);fn()}
 private fun LinearLayout.price(m:Market){
  val value=txt("—",18,true)
  watchValue{val q=feed.ticks[m.id];val s=if(q==null)"—" else fmt(q.price)+if(q.fresh())"" else " · stale";if(value.text!=s)value.text=s}
 }
 private fun terminal(){
  list.chips{watch.forEach{btn(it.symbol,it==selected){selected=it;render()}}}
  val search=box()
  list.row{
   val term=field("Symbol or contract",w=1f)
   btn("Search",true){
    val text=term.text.toString().trim()
    task({api.call("/markets/search?q="+Uri.encode(text)).rows()}){rows->
     search.removeAllViews();if(rows.isEmpty())search.txt("No matching instrument")
     rows.take(10).forEach{r->search.btn(r.str("symbol")+" · "+r.str("market")){selected=Market(r.str("id"),r.str("symbol"),r.str("market"));render()}}
    }
   }
  }
  list.place(search)
  val m=selected
  card{
   row{txt(m.symbol,18,true,1f);price(m)}
   chips{for(i in listOf(1,3,5,15,30,60))btn(if(i==60)"1h" else i.toString()+"m",i==tf){tf=i;render()}}
   val plot=Candles(this@MainActivity,tf);chart=plot;feed.ticks[m.id]?.takeIf{it.fresh()}?.let{plot.tick(it)};addView(plot,-1,dp(265))
   task({(api.call("/markets/"+Uri.encode(m.id)+"/candles?timeframe="+if(tf==60)"1h" else tf.toString()+"m") as J).opt("candles").rows()}){plot.history(it);feed.ticks[m.id]?.let{q->plot.tick(q)}}
  }
  if(mode=="live"&&m.id.startsWith("coindcx:")){
   card{txt("Spot protection unavailable",17,true);txt("Search for a supported futures contract to review separately.")}
   return
  }
  if(mode=="live"&&m.kind=="indian-index"){
   card{txt("Choose a tradable contract",17,true);txt("Search for the exact future or option above. An index is a reference price.")};return
  }
  card{
   txt(label+" market order",17,true)
   val qty=field(if(mode=="live"&&m.kind=="forex")"Lots" else "Quantity",true)
   val stop=field("Stop loss",true);val target=field("Target",true)
   row{for(side in listOf("buy","sell"))btn(side.replaceFirstChar{it.uppercase()},side=="buy",1f){
    val q=feed.ticks[m.id]
    if(q==null||!q.fresh()){message("Waiting for a fresh provider price.");return@btn}
    val order=obj("instrumentId" to m.id,"market" to m.kind,"symbol" to m.symbol,"side" to side,"entry" to q.price)
    for((name,field) in listOf("quantity" to qty,"stopLoss" to stop,"takeProfit" to target)){
     if(field.text.isBlank()&&name!="quantity")continue
     val n=field.text.toString().toDoubleOrNull()
     if(n==null||!n.isFinite()||n<=0){message("Check "+field.hint);return@btn};order.put(name,n)
    }
    review("/chart/trade",order)
   }}
   row{btn("Positions",w=1f){go("P&L")};btn("Risk limits",w=1f){go("Risk")}}
  }
 }
 private fun confirm(title:String,summary:String,action:()->Unit){
  val v=rev
  AlertDialog.Builder(this,android.R.style.Theme_Material_Light_Dialog_Alert).setTitle(title).setMessage(summary).setNegativeButton("Cancel",null).setPositiveButton("Confirm"){_,_->if(v==rev&&!busy)action()}.show()
 }
 private fun review(path:String,b:J){
  b.put("confirmed",true).put("mode",mode).put("reviewedAt",System.currentTimeMillis()).put("clientOrderId",UUID.randomUUID().toString())
  val details=b.str("side").uppercase()+"  "+b.str("symbol")+" × "+b.str("quantity")+"\nReference "+b.str("entry")+"\nSL "+b.optString("stopLoss","—")+"   Target "+b.optString("takeProfit","—")
  confirm("Approve "+label+" order",details+if(mode=="live")"\nReal money. Check protection at the broker." else ""){submit(path,b)}
 }
 private fun submit(path:String,b:J){
  if(busy)return
  busy=true;val v=rev
  Thread{
   val result=runCatching{api.call(path,b) as J}
   ui.post{
    busy=false
    if(v==rev)result.fold({go("P&L");message(it.optString("message","Request submitted. Check positions."))},{e->
     if(e is Failure&&e.code=="RISK_CONFIRMATION_REQUIRED"&&mode=="paper")confirm("Paper risk limit",e.reason){submit(path,b.put("riskOverrideConfirmed",true))}
     else message((e as? Failure)?.reason?:"Status unknown. Check orders before retrying.")
    })
   }
  }.start()
 }
 private fun positions(compact:Boolean){
  list.row{txt(label+" portfolio",18,true,1f);btn("Refresh"){render()}}
  if(mode=="paper"){
   val kpi=card{txt("Open P&L  ·  INR",14,true)}
   val pnl=kpi.txt("—",28,true)
   task({api.call("/paper/account") as J}){a->kpi.txt("Cash  ₹"+fmt(a.optDouble("cashBalance"))+"     Day  ₹"+fmt(a.optDouble("dailyPnl")))}
   task({api.call("/paper/positions").rows().filter{it.optDouble("quantity",0.0)!=0.0}}){rows->
    extra=rows.map{it.str("instrumentId")}.filter{it.isNotEmpty()}.toSet();subscribe()
    fun mark(r:J)=feed.ticks[r.str("instrumentId")]?.takeIf{it.fresh()}?.price?.times(r.optDouble("paperRate",1.0))?:r.optDouble("markPrice")
    fun profit(r:J)=(mark(r)-r.optDouble("averagePrice"))*r.optDouble("quantity")
    watchValue{pnl.text="₹"+fmt(rows.sumOf{profit(it)})}
    kpi.txt(rows.size.toString()+" positions · last available marks")
    if(!compact)for(r in rows)card{
     val rate=r.optDouble("paperRate",1.0)
     txt(r.str("symbol")+"   × "+r.str("quantity"),17,true)
     val p=txt("",22,true);val quotes=txt("")
     watchValue{p.text="₹"+fmt(profit(r));quotes.text="Entry "+fmt(r.optDouble("averagePrice")/rate)+"    Mark "+fmt(mark(r)/rate)}
     txt("SL "+fmt(r.optDouble("stopLoss")/rate)+"   Target "+fmt(r.optDouble("targetPrice")/rate))
     btn("Exit paper position",true){confirm("Close "+r.str("symbol")+"?",r.str("quantity")+" units at market"){submit("/paper/positions/close",obj("positionId" to r.str("id")))}}
    }
   }
  }else for(broker in listOf("upstox","coindcx","exness-mt5")){
   val status=card{txt(broker.uppercase(),16,true)}
   task({api.call("/live/account?broker="+broker) as J},{status.txt(it)}){data->
    val mt=broker=="exness-mt5";val coin=broker=="coindcx"
    if(mt&&data.str("environment")!="real"){status.txt("Real MT5 account required");return@task}
    val rows=data.opt(if(coin)"futuresPositions" else "positions").rows()
    var count=0
    for(r in rows){
     val qty=r.optDouble(if(mt)"volume" else if(coin)"active_pos" else "quantity",0.0)
     if(qty==0.0||!qty.isFinite())continue
     count++
     val name=listOf("trading_symbol","tradingsymbol","pair","symbol").map{r.str(it)}.firstOrNull{it.isNotEmpty()}?:continue
     val key=r.str("instrument_token")
     val wire=if(mt)"forex:"+name else if(coin)"coindcx-futures:"+name else "upstox:"+key
     extra=extra+wire
     val entry=r.optDouble(if(mt)"price_open" else if(coin)"avg_price" else "average_price")
     val result=r.optDouble(if(mt)"profit" else if(coin)"unrealized_pnl" else "pnl")
     val exit=obj("broker" to broker)
     if(mt)exit.put("ticket",r.optLong("ticket")).put("volume",abs(qty))
     else if(coin)exit.put("positionId",r.str("id"))
     else exit.put("instrumentToken",key).put("quantity",qty).put("product",r.str("product"))
     card{
      txt(name+" × "+qty,17,true);txt("Entry "+fmt(entry))
      val value=txt("",19,true)
      watchValue{
       val tick=feed.ticks[wire]?.takeIf{it.fresh()}
       value.text=if(tick!=null&&!mt&&!coin)"Est. P&L "+fmt((tick.price-entry)*qty) else "Broker P&L "+fmt(result)
      }
      if(!compact)btn("Exit real position",true){confirm("Real exit · "+broker,name+" × "+qty){submit("/live/positions/exit",exit)}}
     }
    }
    subscribe();status.txt(count.toString()+" open positions")
    if(coin)data.opt("balances").rows().filter{it.optDouble("balance",0.0)>0}.forEach{status.txt(it.str("currency")+"  "+it.str("balance"))}
   }
  }
  list.btn("Order history"){go("History")}
 }
 private fun history(){
  task({if(mode=="paper")api.call("/paper/orders").rows() else (api.call("/live/activity") as J).opt("proposals").rows().filter{it.str("mode")=="live"}}){rows->
   if(rows.isEmpty())list.txt("No orders")
   for(r in rows.take(50))card{txt(r.str("symbol")+" · "+r.str("status"),17,true);val b=r.optJSONObject("order_payload")?:r;txt(b.str("side").uppercase()+" × "+b.str("quantity")+"  "+r.str("broker_key"))}
  }
 }
 private fun risk(){
  task({api.call("/risk/controls?mode="+mode) as J}){r->
   card{
    txt(label+" limits",19,true)
    val inputs=linkedMapOf<String,EditText>()
    for((k,t) in listOf("dailyMaxLoss" to "Daily loss limit","maxLossPerTrade" to "Max loss per trade","riskPerTradePct" to "Risk per trade (%)","maxOpenPositions" to "Open positions","maxTradesPerDay" to "Daily trades","minRiskReward" to "Manual minimum reward")){
     txt(t);inputs[k]=field(t,true).apply{setText(r.str(k))}
    }
    val enabled=CheckBox(this@MainActivity).apply{text="Stop at daily loss limit";isChecked=r.optBoolean("stopAfterDailyLoss");setTextColor(ink);buttonTintList=android.content.res.ColorStateList.valueOf(wine)}
    place(enabled)
    btn("Save limits",true){
     val body=J(r.toString()).put("mode",mode).put("stopAfterDailyLoss",enabled.isChecked).put("autoPaperExecution",false)
     for((key,v) in inputs){
      val num=v.text.toString().toDoubleOrNull()
      if(!v.text.isBlank()&&(num==null||!num.isFinite()||num<0)){message("Check "+v.hint);return@btn}
      body.put(key,num?:J.NULL)
     }
     task({api.call("/risk/controls",body,"PUT")}){message("Limits saved")}
    }
   }
  }
 }
 private fun brokers(){
  task({(api.call("/brokers") as J).opt("connections").rows()}){rows->
   for(b in listOf("upstox","coindcx","exness-mt5"))card{
    txt(b.uppercase(),17,true);txt(rows.find{it.str("broker_key")==b}?.str("status")?:"Disconnected")
    if(b=="upstox")btn("Authorize Upstox"){open(origin+"/dashboard/brokers")}
    else{
     val mt=b=="exness-mt5"
     val id=field(if(mt)"Login" else "API key")
     val secret=field(if(mt)"Trading password" else "API secret",secret=true)
     val server=if(mt)field("Exact MT5 server") else null
     val real=CheckBox(this@MainActivity).apply{text="Real MT5 account";setTextColor(ink);buttonTintList=android.content.res.ColorStateList.valueOf(wine)}
     if(mt)place(real)
     btn("Verify connection",true){
      val payload=obj("brokerKey" to b,(if(mt)"mt5Login" else "apiKey") to id.text.toString().trim(),(if(mt)"mt5Password" else "apiSecret") to secret.text.toString(),"mt5Server" to server?.text?.toString(),"mt5Environment" to if(real.isChecked)"real" else "demo")
      secret.text.clear()
      task({api.call("/brokers",payload)}){render()}
     }
    }
   }
  }
 }
 private fun pollAlerts(v:Int){
  if(v!=rev||!signed||!hasWindowFocus())return
  task({(api.call("/notifications/inbox") as J).opt("notifications").rows()},{}){rows->
   val seen=getSharedPreferences("seen",0)
   rows.take(10).forEach{r->
    val id=r.str("id")
    if(id.isNotBlank()&&r.str("read_at").isBlank()&&!seen.getBoolean(id,false)){
     seen.edit().putBoolean(id,true).apply()
     val age=runCatching{System.currentTimeMillis()-java.time.Instant.parse(r.str("created_at")).toEpochMilli()}.getOrDefault(Long.MAX_VALUE)
     if(age in 0..120000&& (Build.VERSION.SDK_INT<33||checkSelfPermission("android.permission.POST_NOTIFICATIONS")==0)){
      val nm=getSystemService(NotificationManager::class.java)
      nm.createNotificationChannel(NotificationChannel("trades","Trading alerts",NotificationManager.IMPORTANCE_HIGH))
      val tap=PendingIntent.getActivity(this,0,Intent(this,MainActivity::class.java).setAction("com.zerionx1.notifications"),PendingIntent.FLAG_IMMUTABLE)
      nm.notify(id.hashCode(),Notification.Builder(this,"trades").setSmallIcon(applicationInfo.icon).setContentTitle(r.str("title")).setContentText("Open Zerion to review").setContentIntent(tap).setAutoCancel(true).build())
     }
    }
   }
  }
 }
 private fun alerts(){
  if(Build.VERSION.SDK_INT>=33&&checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=0)list.btn("Enable device alerts"){requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"),1)}
  list.txt("Alerts refresh while Zerion is open.")
  list.btn("Trade ideas"){go("Ideas")}
  task({(api.call("/notifications/inbox") as J).opt("notifications").rows()}){rows->
   if(rows.isEmpty())list.txt("No recent alerts")
   rows.take(30).forEach{r->card{txt(r.str("title"),16,true);txt(r.str("body"))}}
  }
 }
 private fun scan(){
  if(busy)return
  val v=rev
  busy=true;notice.text="Scanning six markets…";notice.visibility=View.VISIBLE
  Thread{
   val r=runCatching{api.call("/agents/scan-now",J())}
   ui.post{busy=false;if(v==rev){go("Ideas");if(r.isFailure)message("Scan unavailable. Showing saved ideas.")}}
  }.start()
 }
 private fun ideas(){
  list.txt("NIFTY · BANKNIFTY · Gold · BTC · ETH · SOL",14,true)
  list.btn("Scan for 1:3 setups",true){scan()}
  task({(api.call("/agents/opportunities?mode="+mode) as J).opt("opportunities").rows()}){rows->
   val prefs=getSharedPreferences("declined",0)
   var n=0
   for(r in rows){
    val id=r.str("id")
    if(prefs.getBoolean(id,false))continue
    val p=r.optJSONObject("analysis")?.optJSONObject("tradePlan")?:continue
    val target=p.optJSONArray("targets")?.optDouble(0)?:continue
    val entry=p.optDouble("entry");val sl=p.optDouble("stopLoss")
    if(!(p.optDouble("riskReward")>=3&&p.optDouble("qualityScore")>=74&&r.optDouble("confidence")>=70&&target>0&&entry>0&&sl>0))continue
    n++
    val c=card{
     txt(r.str("symbol")+" · "+p.str("side").uppercase(),19,true)
     txt("Entry "+fmt(entry)+"   SL "+fmt(sl)+"\nTarget "+fmt(target)+"   R:R 1:"+fmt(p.optDouble("riskReward")))
     val q=field("Quantity",true)
     r.optJSONObject("sizing")?.let{s->q.setText(s.str("quantity"));txt("Estimated loss ₹"+fmt(s.optDouble("riskInr"))+" before fees")}
     if(mode=="live"&&(p.str("instrumentId").contains("NSE_INDEX")||p.str("instrumentId").startsWith("coindcx:")))txt("Choose a tradable contract in Chart")
     else btn("Review "+label+" order",true){
      val units=q.text.toString().toDoubleOrNull()
      if(units==null||units<=0||!units.isFinite()){message("Enter quantity");return@btn}
      review("/agents/opportunities/"+Uri.encode(id)+"/approve",obj("symbol" to r.str("symbol"),"quantity" to units,"entry" to entry,"side" to p.str("side"),"stopLoss" to sl,"takeProfit" to target))
     }
     btn("Decline"){prefs.edit().putBoolean(id,true).apply();render()}
    }
    val duration=runCatching{java.time.Instant.parse(r.str("expires_at")).toEpochMilli()-System.currentTimeMillis()}.getOrDefault(0L)
    ui.postDelayed({c.visibility=View.GONE},max(0L,duration))
   }
   if(n==0)list.txt("No active setup meets the entry rules.")
  }
 }
 private fun ai(){
  card{
   txt("Zerion AI",20,true)
   val input=field("Ask about a chart or market").apply{setText(prompt)}
   btn(if(image==null)"Attach chart" else "Replace attached chart"){
    prompt=input.text.toString()
    startActivityForResult(Intent(Intent.ACTION_GET_CONTENT).setType("image/*"),17)
   }
   val answer=txt("")
   btn("Analyze",true){
    prompt=input.text.toString().ifBlank{"Analyze this chart. Give entry, stop and target."}
    if(image==null&&Regex("execute|place.*trade|trade karo|trade lo",RegexOption.IGNORE_CASE).containsMatchIn(prompt)){scan();return@btn}
    val data=obj("message" to prompt,"image" to image)
    answer.text="Analyzing…"
    task({api.call("/ai/chat",data) as J},{answer.text=it}){answer.text=it.optJSONObject("result")?.str("message")?.replace("**","")}
   }
   btn("Review qualified trades"){go("Ideas")}
  }
 }
 @Deprecated("Android image picker")
 override fun onActivityResult(request:Int,result:Int,data:Intent?){
  super.onActivityResult(request,result,data)
  val uri=data?.data?:return
  if(request!=17||result!=RESULT_OK||uri.scheme!="content")return
  task({
   val opt=BitmapFactory.Options().apply{inJustDecodeBounds=true}
   contentResolver.openInputStream(uri)!!.use{BitmapFactory.decodeStream(it,null,opt)}
   while(max(opt.outHeight,opt.outWidth)/opt.inSampleSize.coerceAtLeast(1)>1800)opt.inSampleSize=opt.inSampleSize.coerceAtLeast(1)*2
   opt.inJustDecodeBounds=false
   val bmp=contentResolver.openInputStream(uri)!!.use{BitmapFactory.decodeStream(it,null,opt)}!!
   val out=java.io.ByteArrayOutputStream()
   bmp.compress(Bitmap.CompressFormat.JPEG,84,out);bmp.recycle()
   android.util.Base64.encodeToString(out.toByteArray(),android.util.Base64.NO_WRAP)
  }){image=it;render()}
 }
}
