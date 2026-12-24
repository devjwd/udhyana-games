package com.udhyanagames.desk;
import android.app.*;
import android.os.Bundle;
import android.webkit.*;
import android.widget.*;
import android.view.*;
import android.print.PrintManager;


public final class Desk extends Activity {
  WebView web;
  static final String origin="https://udhyana.com";
  LinearLayout root;
  public void onCreate(Bundle state){
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    root=new LinearLayout(this);
    root.setOrientation(LinearLayout.VERTICAL);
    root.setBackgroundColor(0xff0c1016);
    root.setFitsSystemWindows(true);
    setContentView(root);
    open();
  }
  void open(){
    root.removeAllViews();
    web=new WebView(this);
    root.addView(web,new LinearLayout.LayoutParams(-1,-1));
    WebSettings settings=web.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(false);
    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
    web.setWebViewClient(new WebViewClient(){
      public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){
        String url=r.getUrl().toString();
        if("udhyana://print".equals(url)&&r.isForMainFrame()&&w.getUrl()!=null&&w.getUrl().startsWith(origin+"/staff-mobile")){
          ((PrintManager)getSystemService(PRINT_SERVICE)).print("Udhyana receipt",w.createPrintDocumentAdapter("Receipt"),null);
        }
        return !url.startsWith(origin+"/");
      }
      public void onPageFinished(WebView w,String url){
        if(url.startsWith(origin+"/staff-mobile")){
          w.evaluateJavascript("if(document.querySelector('main')) window.print=()=>location.href='udhyana://print'",null);
        }
      }
      public void onReceivedError(WebView w,WebResourceRequest r,WebResourceError error){
        if(r.isForMainFrame())retry();
      }
      public void onReceivedHttpError(WebView w,WebResourceRequest r,WebResourceResponse response){
        if(r.isForMainFrame())retry();
      }
    });
    web.loadUrl(origin+"/staff-mobile");
  }
  void retry(){
    if(isFinishing())return;
    new AlertDialog.Builder(this).setMessage("Cannot reach the staff app. Check your connection to udhyana.com. Use Reception for offline sales.")
      .setPositiveButton("Retry",(d,i)->web.loadUrl(origin+"/staff-mobile"))
      .setNegativeButton("Close",(d,i)->finish()).show();
  }
  public void onBackPressed(){
    if(web==null){finish();return;}
    web.evaluateJavascript("(()=>{let b=document.querySelector('button[aria-label=Back]');if(b)b.click();return !!b})()",v->{if("false".equals(v))moveTaskToBack(true);});
  }
}
