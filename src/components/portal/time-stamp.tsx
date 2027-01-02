"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

function format(value: string) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Date and time in the viewer's own time zone -- left blank in the server render, which would otherwise show the server's (UTC). */
export function TimeStamp({ value }: { value: string }) {
  const text = useSyncExternalStore(never, () => format(value), () => "");
  return <span style={{ whiteSpace: "nowrap" }}>{text}</span>;
}
