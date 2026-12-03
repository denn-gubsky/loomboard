import { useEffect, useState } from "react";
import { bridgeStatus, type BridgeStatus } from "../bridge/status";
import { useAppI18n } from "../i18n";

// A thin status line under the toolbar showing whether the client-tool
// WebSocket is connected. Surfaces the connection state + detail (the principal
// it runs under, the last tool run) so a broken bridge is visible without devtools.
export default function BridgeStatusBar() {
  const { t } = useAppI18n();
  const [s, setS] = useState<BridgeStatus>({ state: "off", detail: "" });
  useEffect(() => bridgeStatus.subscribe(setS), []);

  const label =
    s.state === "connected"
      ? t.ext.bridgeConnected
      : s.state === "connecting"
        ? t.ext.bridgeConnecting
        : s.state === "error"
          ? t.ext.bridgeDisconnected
          : t.ext.bridgeOff;

  return (
    <div className={`bridge-status ${s.state}`} title={s.detail}>
      <span className="bridge-dot" />
      <span className="bridge-label">{label}</span>
      {s.detail && <span className="bridge-detail">· {s.detail}</span>}
    </div>
  );
}
