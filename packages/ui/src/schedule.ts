export type ResolvedSchedule = {
  iso: string;
  utcPreview: string;
  localPreview: string;
  epochMs: number;
  dstAdjusted: boolean;
};

const fallbackTimeZones = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Australia/Sydney",
] as const;

export function availableTimeZones(current: string): Array<string> {
  let supported: Array<string>;

  try {
    supported = Intl.supportedValuesOf("timeZone");
  } catch {
    supported = [...fallbackTimeZones];
  }

  return supported.includes(current) ? supported : [current, ...supported];
}

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

function formatOffset(offsetMinutes: number) {
  if (offsetMinutes === 0) {
    return "Z";
  }

  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absolute = Math.abs(offsetMinutes);
  const hours = Math.floor(absolute / 60);
  const minutes = absolute % 60;

  return `${sign}${pad2(hours)}:${pad2(minutes)}`;
}

function zonedParts(epochMs: number, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = new Map(formatter.formatToParts(new Date(epochMs)).map((p) => [p.type, p.value]));

  return {
    year: Number(parts.get("year")),
    month: Number(parts.get("month")),
    day: Number(parts.get("day")),
    hour: Number(parts.get("hour")) % 24,
    minute: Number(parts.get("minute")),
    second: Number(parts.get("second")),
  };
}

function offsetMinutesAt(epochMs: number, timeZone: string) {
  const parts = zonedParts(epochMs, timeZone);

  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );

  return Math.round((asUtc - epochMs) / 60_000);
}

type WallTime = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function matchesWallTime(actual: WallTime, expected: WallTime) {
  return (
    actual.year === expected.year &&
    actual.month === expected.month &&
    actual.day === expected.day &&
    actual.hour === expected.hour &&
    actual.minute === expected.minute &&
    actual.second === expected.second
  );
}

function isValidCalendarTime(naiveUtc: number, expected: WallTime) {
  if (!Number.isFinite(naiveUtc)) {
    return false;
  }

  const date = new Date(naiveUtc);

  return (
    date.getUTCFullYear() === expected.year &&
    date.getUTCMonth() + 1 === expected.month &&
    date.getUTCDate() === expected.day &&
    date.getUTCHours() === expected.hour &&
    date.getUTCMinutes() === expected.minute &&
    date.getUTCSeconds() === expected.second
  );
}

function resolveZonedEpoch(naiveUtc: number, expected: WallTime, timeZone: string) {
  const firstOffset = offsetMinutesAt(naiveUtc, timeZone);
  const candidateMs = naiveUtc - firstOffset * 60_000;
  const refinedOffset = offsetMinutesAt(candidateMs, timeZone);
  const refinedMs = naiveUtc - refinedOffset * 60_000;

  if (matchesWallTime(zonedParts(refinedMs, timeZone), expected)) {
    return { epochMs: refinedMs, dstAdjusted: false };
  }

  if (matchesWallTime(zonedParts(candidateMs, timeZone), expected)) {
    return { epochMs: candidateMs, dstAdjusted: false };
  }

  return { epochMs: Math.max(candidateMs, refinedMs), dstAdjusted: true };
}

export function resolveScheduledTimestamp(
  localDateTime: string,
  timeZone: string,
): ResolvedSchedule | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(localDateTime.trim());

  if (!match) {
    return null;
  }

  const expected: WallTime = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: Number(match[6] ?? "0"),
  };

  const naiveUtc = Date.UTC(
    expected.year,
    expected.month - 1,
    expected.day,
    expected.hour,
    expected.minute,
    expected.second,
  );

  if (!isValidCalendarTime(naiveUtc, expected)) {
    return null;
  }

  try {
    const { epochMs, dstAdjusted } = resolveZonedEpoch(naiveUtc, expected, timeZone);
    const finalOffset = offsetMinutesAt(epochMs, timeZone);
    const actual = zonedParts(epochMs, timeZone);

    const iso = `${actual.year}-${pad2(actual.month)}-${pad2(actual.day)}T${pad2(actual.hour)}:${pad2(actual.minute)}:${pad2(actual.second)}${formatOffset(finalOffset)}`;

    const utcDate = new Date(epochMs);

    const utcPreview = `${utcDate.getUTCFullYear()}-${pad2(utcDate.getUTCMonth() + 1)}-${pad2(utcDate.getUTCDate())} ${pad2(utcDate.getUTCHours())}:${pad2(utcDate.getUTCMinutes())} UTC`;

    const localPreview = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(utcDate);

    return { iso, utcPreview, localPreview, epochMs, dstAdjusted };
  } catch {
    return null;
  }
}
