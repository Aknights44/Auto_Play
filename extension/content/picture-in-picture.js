function pipReason(video) {
  if(document.pictureInPictureElement === video) return "";
  if(!video.requestPictureInPicture) return "浏览器不支持原生画中画";
  if(!document.pictureInPictureEnabled) return "浏览器或嵌入页面策略禁止画中画";
  if(video.disablePictureInPicture) return "播放器已禁用画中画";
  if(video.error) return "媒体加载失败";
  if (!video.readyState || !video.videoWidth) return "等待视频轨道加载";
  return "";
}

async function changePip(video, exit) {
  if(!video?.isConnected) return "播放器已更换，请重试";
  if (exit !== (document.pictureInPictureElement === video)) return "画中画状态已变化，请重试";
  const reason = pipReason(video);
  if (reason) return reason;
  try {
    if(exit) await document.exitPictureInPicture();
    else await video.requestPictureInPicture();
    return "";
  } catch (e) {
    return ({
      NotAllowedError: "浏览器要求页面内点击，请使用播放器原生画中画菜单",
      NotSupportedError: "系统或浏览器不支持画中画",
      InvalidStateError: "视频轨道未就绪或已被禁用",
      SecurityError: "页面权限策略禁止画中画",
      AbortError: "画中画请求被中断"
    })[e.name] || "画中画操作失败，请检查视频状态";
  }
}
