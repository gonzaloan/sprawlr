// What the scan measured on a resource: metrics, alarms, error patterns from logs.
import type { Alarm, ArchNode, LogErrors, Metric } from "./types";

export const metricsOf = (n: ArchNode): Metric[] => ((n.attrs?.metrics as Metric[] | undefined) ?? []).filter((m) => Array.isArray(m.values));

/** How a metric names a total over the day read; the others give the latest value. */
export const DAY_TOTAL = "last 24 h";

const moved = (m: Metric) => !!m.alert || !!m.summary || m.values.some((v) => !!v);

/** What to say of a day of zeros, instead of a row for each: "No write units or read units." Null when something happened. */
export function nothingHappened(metrics: Metric[]): string | null {
  const zero = metrics.filter((m) => m.summary === 0 && m.summary_label === DAY_TOTAL && m.unit !== "%");
  if (!zero.length || metrics.some(moved)) return null;
  const names = zero.map((m) => (/^[A-Z][a-z]/.test(m.label) ? m.label.charAt(0).toLowerCase() + m.label.slice(1) : m.label));
  return `No ${names.length < 2 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`}.`;
}

export const alarmsOf = (n: ArchNode): Alarm[] => (n.attrs?.alarms as Alarm[] | undefined) ?? [];

/** Error patterns read from the resource's logs, if the scan read them. */
export function logErrorsOf(n: ArchNode): LogErrors | undefined {
  const l = (n.attrs as Record<string, unknown> | undefined)?.log_errors as LogErrors | undefined;
  return l && Array.isArray(l.patterns) ? l : undefined;
}
