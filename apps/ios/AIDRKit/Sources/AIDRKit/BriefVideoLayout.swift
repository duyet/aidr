import CoreGraphics
import Foundation

/// How a vertical video sits in a full-screen page, like a Reel: it fills the
/// page height. A phone is taller than 9:16, so filling the height crops the
/// sides. The crop is capped, because the daily reel keeps its captions close
/// to the edges; past the cap the video narrows and the page's blurred
/// backdrop shows above and below it.
public enum BriefVideoLayout {
  /// Most of the video's width that may be cropped on each side.
  public static let maxCropPerSide: CGFloat = 0.05

  /// The size of the video frame for a page. The frame is centered in the page.
  public static func frame(in page: CGSize, aspect: CGFloat) -> CGSize {
    guard page.width > 0, page.height > 0, aspect > 0 else { return .zero }
    let filled = CGSize(width: page.height * aspect, height: page.height)
    if filled.width <= page.width { return filled }
    // Wider than the page: the sides are cropped. Keep the crop under the cap.
    let width = max(page.width, min(filled.width, page.width / (1 - 2 * maxCropPerSide)))
    return CGSize(width: width, height: width / aspect)
  }
}

/// The page the web view loads: YouTube's IFrame player, muted and inline,
/// with no controls (the app draws its own). The page talks to the app through
/// the `player` message handler: `ready`, `state` (YT.PlayerState) and `error`.
/// The app talks back through `window.ctl`.
public enum BriefPlayerHTML {
  public static func document(videoId id: String) -> String? {
    guard BriefVideo.isYoutubeId(id) else { return nil }
    return """
      <!doctype html><html><head>
      <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
      <style>html,body{margin:0;height:100%;overflow:hidden;background:#000}#p{position:fixed;inset:0;width:100%;height:100%;border:0}</style>
      </head><body><div id="p"></div><script>
      var player;
      function post(type,value){window.webkit.messageHandlers.player.postMessage({type:type,value:value===undefined?null:value})}
      var api=document.createElement('script');
      api.src='https://www.youtube.com/iframe_api';
      api.onerror=function(){post('error','api')};
      document.head.appendChild(api);
      function onYouTubeIframeAPIReady(){
        player=new YT.Player('p',{
          host:'https://www.youtube-nocookie.com',width:'100%',height:'100%',videoId:'\(id)',
          playerVars:{autoplay:1,mute:1,controls:0,playsinline:1,rel:0,modestbranding:1,iv_load_policy:3,fs:0,disablekb:1,loop:1,playlist:'\(id)',origin:'https://aidr.today'},
          events:{
            onReady:function(){post('ready');player.mute();player.playVideo()},
            onStateChange:function(e){post('state',e.data)},
            onError:function(e){post('error',e.data)}
          }
        });
      }
      window.ctl={
        mute:function(){if(player)player.mute()},
        unmute:function(){if(player){player.unMute();player.setVolume(100)}},
        play:function(){if(player)player.playVideo()},
        pause:function(){if(player)player.pauseVideo()}
      };
      </script></body></html>
      """
  }
}
