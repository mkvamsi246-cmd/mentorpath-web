"use client";

import { useSyncExternalStore } from "react";

const TODAY_FORMATTER = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

function subscribe(onStoreChange: () => void): () => void {
  const id = setInterval(onStoreChange, 60_000);
  return () => clearInterval(id);
}

function getSnapshot(): string {
  return TODAY_FORMATTER.format(new Date());
}

function getServerSnapshot(): string {
  return "";
}

export function useToday(): string {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
