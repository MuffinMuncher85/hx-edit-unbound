// Banner that displays live-session status and offers recovery when the connection drops.

import { useEffect } from "react";
import { useHostBridge } from "../host/useHostBridge";
import { liveStatusText, useLiveStatus } from "../host/useLiveStatus";
import type { ServerMessage } from "../../../shared/protocol/messages";
import type { LiveStatus } from "../../../shared/types/app";

interface LiveBannerProps {
  liveStatus?: () => Promise<LiveStatus>;
  reloadBoot?: () => Promise<ServerMessage[]>;
  reload?: () => void;
  intervalMs?: number;
}

/** Implements the `LiveBanner` helper in the live banner module. */
export default function LiveBanner({ liveStatus, reloadBoot, reload, intervalMs }: LiveBannerProps = {}) {
  const bridge = useHostBridge();
  const { status } = useLiveStatus({
    receive: bridge.deliver,
    liveStatus: liveStatus ?? bridge.liveStatus,
    reloadBoot: reloadBoot ?? bridge.reloadBoot,
    reload,
    intervalMs,
  });
  useEffect(() => {
    document.documentElement.classList.add("hx-live");
    return () => document.documentElement.classList.remove("hx-live");
  }, []);
  const offline = !!(status && !status.live);
  return (
    <div className="live-banner">
      <span className={"live-label" + (offline ? " offline" : "")}>{liveStatusText(status)}</span>
    </div>
  );
}
