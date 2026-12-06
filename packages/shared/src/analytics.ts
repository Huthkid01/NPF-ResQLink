export const OPERATIONS_CSV_COLUMNS = [
  "reference",
  "createdAt",
  "category",
  "severity",
  "status",
  "stationCode",
  "jurisdiction",
  "simulated",
  "acknowledgementMinutes",
  "assignmentMinutes",
  "arrivalMinutes",
  "resolutionMinutes",
  "falseAlarm",
] as const;

export type OperationsCsvColumn = (typeof OPERATIONS_CSV_COLUMNS)[number];

export type IncidentFact = {
  reference: string;
  simulated: boolean;
  category: string;
  severity: string;
  status: string;
  stationCode: string | null;
  jurisdiction: string | null;
  createdAt: string;
  acknowledgedAt: string | null;
  assignedAt: string | null;
  onSceneAt: string | null;
  resolvedAt: string | null;
  falseAlarm: boolean;
};

export type CountBucket = { key: string; count: number };

export type DurationSummary = { meanMinutes: number | null; samples: number };

export type OperationsCohort = {
  total: number;
  byCategory: CountBucket[];
  bySeverity: CountBucket[];
  byStation: CountBucket[];
  byJurisdiction: CountBucket[];
  acknowledgement: DurationSummary;
  assignment: DurationSummary;
  arrival: DurationSummary;
  resolution: DurationSummary;
  falseAlarms: number;
  falseAlarmRate: number | null;
  cancelled: number;
};

export function minutesBetween(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const value = (Date.parse(end) - Date.parse(start)) / 60_000;
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 10) / 10;
}

export function meanMinutes(values: Array<number | null>): DurationSummary {
  const kept = values.filter((value): value is number => value != null);
  if (kept.length === 0) return { meanMinutes: null, samples: 0 };
  const average = kept.reduce((sum, value) => sum + value, 0) / kept.length;
  return { meanMinutes: Math.round(average * 10) / 10, samples: kept.length };
}

export function falseAlarmRate(total: number, falseAlarms: number): number | null {
  if (total <= 0) return null;
  return Math.round((falseAlarms / total) * 1000) / 10;
}

function buckets(rows: IncidentFact[], pick: (row: IncidentFact) => string | null): CountBucket[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = pick(row) ?? "Unassigned";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((left, right) => right.count - left.count || left.key.localeCompare(right.key));
}

export function cohortFromFacts(rows: IncidentFact[]): OperationsCohort {
  return {
    total: rows.length,
    byCategory: buckets(rows, (row) => row.category),
    bySeverity: buckets(rows, (row) => row.severity),
    byStation: buckets(rows, (row) => row.stationCode),
    byJurisdiction: buckets(rows, (row) => row.jurisdiction),
    acknowledgement: meanMinutes(rows.map((row) => minutesBetween(row.createdAt, row.acknowledgedAt))),
    assignment: meanMinutes(rows.map((row) => minutesBetween(row.createdAt, row.assignedAt))),
    arrival: meanMinutes(rows.map((row) => minutesBetween(row.createdAt, row.onSceneAt))),
    resolution: meanMinutes(rows.map((row) => minutesBetween(row.createdAt, row.resolvedAt))),
    falseAlarms: rows.filter((row) => row.falseAlarm).length,
    falseAlarmRate: falseAlarmRate(rows.length, rows.filter((row) => row.falseAlarm).length),
    cancelled: rows.filter((row) => row.status === "cancelled").length,
  };
}

export function splitOperationalFacts(rows: IncidentFact[]): { simulated: OperationsCohort; operational: OperationsCohort } {
  return {
    simulated: cohortFromFacts(rows.filter((row) => row.simulated)),
    operational: cohortFromFacts(rows.filter((row) => !row.simulated)),
  };
}

export type UnitUtilization = { total: number; utilized: number; rate: number | null };

export function unitUtilization(total: number, utilized: number): UnitUtilization {
  return {
    total,
    utilized,
    rate: total <= 0 ? null : Math.round((utilized / total) * 1000) / 10,
  };
}

function csvCell(value: string | number | boolean | null): string {
  const text = value == null ? "" : String(value);
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function toOperationsCsv(rows: IncidentFact[]): string {
  const header = OPERATIONS_CSV_COLUMNS.join(",");
  const lines = rows.map((row) =>
    [
      row.reference,
      row.createdAt,
      row.category,
      row.severity,
      row.status,
      row.stationCode,
      row.jurisdiction,
      row.simulated ? "simulated" : "operational",
      minutesBetween(row.createdAt, row.acknowledgedAt),
      minutesBetween(row.createdAt, row.assignedAt),
      minutesBetween(row.createdAt, row.onSceneAt),
      minutesBetween(row.createdAt, row.resolvedAt),
      row.falseAlarm ? "yes" : "no",
    ]
      .map(csvCell)
      .join(","),
  );
  return [header, ...lines].join("\n");
}
