import {
  Activity, CircleAlert, Clock3, Gauge, LoaderCircle, Pause, Radio,
  SlidersHorizontal, TimerOff, Unplug, WifiOff,
} from "lucide-react";
import type { Subscription } from "./api";
import "./engine-header.css";

const states = {
  running: ["Connected", "green", Radio],
  starting: ["Starting", "blue", LoaderCircle],
  ramping: ["Connecting", "blue", LoaderCircle],
  paused: ["Paused", "amber", Pause],
  waiting_for_live: ["Waiting for live", "purple", Clock3],
  capacity_limit: ["Capacity reached", "amber", Gauge],
  worker_offline: ["Worker offline", "red", WifiOff],
  lookup_error: ["Channel error", "red", CircleAlert],
  connection_error: ["Connection error", "red", Unplug],
  expired: ["Expired", "red", TimerOff],
} as const;

export function SettingsHeader() {
  return <header className="engine-header">
    <h2><SlidersHorizontal size={18} aria-hidden/>Viewer settings</h2>
  </header>;
}

export function EngineHeader({sub,online}:{
  sub:Subscription; online:boolean;
}) {
  const state = sub.status==="expired" ? "expired"
    : sub.desired_state==="paused" ? "paused"
    : !online ? "worker_offline"
    : sub.status==="paused" ? "starting" : sub.status;
  const [label,tone,Icon] = Object.hasOwn(states,state)
    ? states[state as keyof typeof states]
    : ["Checking","purple",Clock3] as const;
  return <header className="engine-header">
    <h2><Activity size={18} aria-hidden/>Session health</h2>
    <span className="engine-status" data-tone={tone} role="status">
      <Icon size={15} strokeWidth={2.3} aria-hidden/>{label}
    </span>
  </header>;
}
