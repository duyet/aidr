import CoreGraphics
import Foundation

/// How a vertical video sits in its page. The daily reel prints its captions
/// close to the edges and runs a ticker along its foot, so it is never
/// cropped and never sits under the title band: it shows whole, as large as
/// fits between the top of the page and the band, over the page's blurred
/// backdrop.
public enum BriefVideoLayout {
  /// The largest frame of `aspect` that fits `area` whole.
  public static func frame(in area: CGSize, aspect: CGFloat) -> CGSize {
    guard area.width > 0, area.height > 0, aspect > 0 else { return .zero }
    let height = min(area.height, area.width / aspect)
    return CGSize(width: height * aspect, height: height)
  }

  /// Where the video sits in a page whose top `top` points hold the status
  /// bar and whose bottom `bottom` points hold the title and buttons:
  /// centered in the space between them.
  public static func stage(in page: CGSize, top: CGFloat, bottom: CGFloat, aspect: CGFloat) -> CGRect {
    let area = CGSize(width: page.width, height: max(0, page.height - top - bottom))
    let size = frame(in: area, aspect: aspect)
    return CGRect(
      x: (page.width - size.width) / 2, y: top + (area.height - size.height) / 2, width: size.width,
      height: size.height)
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
