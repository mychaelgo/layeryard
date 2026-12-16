import type { Activity, Filament, Job, PrinterReport, Temperature } from "@layeryard/core";

export function formatReport(report: PrinterReport): string[] {
  const slots = report.feeders.flatMap((feeder) => feeder.slots);
  const slotName = (id: string) => slots.find((slot) => slot.id === id)?.label ?? id;
  const toolName = (id: string) => report.tools.find((tool) => tool.id === id)?.label ?? id;

  return [
    `Firmware   ${report.firmware ?? "not reported"}`,
    `Activity   ${formatActivity(report.activity, slotName)}`,
    `Bed        ${formatTemperature(report.bed)}`,
    `Chamber    ${report.chamber ? formatTemperature(report.chamber) : "not reported"}`,
    "Tools",
    ...report.tools.map((tool) =>
      [
        `  ${tool.label}: ${formatTemperature(tool.temperature)}`,
        tool.nozzleDiameterMm === null ? "nozzle size not reported" : `${tool.nozzleDiameterMm} mm nozzle`,
        tool.loadedSlot === null ? "nothing loaded" : `loaded from ${slotName(tool.loadedSlot)}`,
      ].join(", "),
    ),
    "Slots",
    ...(report.feeders.length === 0 ? ["  not reported"] : []),
    ...report.feeders.flatMap((feeder) => [
      `  ${feeder.label}${feeder.humidityPct === null ? "" : `, humidity ${feeder.humidityPct}%`}`,
      ...feeder.slots.map(
        (slot) =>
          `    ${slot.label}: ${formatFilament(slot.filament)}, feeds ${slot.reaches.map(toolName).join(" or ")}`,
      ),
    ]),
  ];
}

function formatActivity(activity: Activity, slotName: (id: string) => string): string {
  switch (activity.kind) {
    case "idle":
      return "Idle";
    case "preparing":
      return `Preparing ${formatJob(activity.job, slotName)}`;
    case "printing":
      return `Printing ${formatJob(activity.job, slotName)}`;
    case "paused":
      return `Paused ${formatJob(activity.job, slotName)}. Reason: ${activity.reason ?? "not given"}`;
    case "finished":
      return `Finished ${activity.job.name}`;
    case "failed":
      return `Needs a look. ${activity.reason}${activity.job ? ` (${activity.job.name})` : ""}`;
  }
}

function formatJob(job: Job, slotName: (id: string) => string): string {
  return [
    job.name,
    `${Math.round(job.progressPct)}%`,
    job.layer && `layer ${job.layer.current} of ${job.layer.total}`,
    job.remainingSeconds !== null && `${formatDuration(job.remainingSeconds)} left`,
    job.usesSlots.length > 0 && `using ${job.usesSlots.map(slotName).join(", ")}`,
  ]
    .filter(Boolean)
    .join(", ");
}

const formatTemperature = ({ current, target }: Temperature): string =>
  `${Math.round(current)} °C, ${target > 0 ? `set to ${Math.round(target)} °C` : "no target set"}`;

function formatFilament(filament: Filament | null): string {
  if (!filament) return "no filament reported";
  return [
    filament.name ?? filament.material,
    filament.name?.includes(filament.material) === false && filament.material,
    filament.colors.join(" and "),
    filament.remainingPct === null ? "amount not reported" : `${Math.round(filament.remainingPct)}% left`,
  ]
    .filter(Boolean)
    .join(", ");
}

function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}
